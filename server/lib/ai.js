'use strict';
// Cursor-powered assistant. Uses the Cursor SDK (optional dependency) with no built-in tools,
// so the model can only answer in text: it never reads files or runs commands on this machine.
// Each signed-in person talks to Cursor with their own key (taken from their Cursor sign-in), so usage and
// conversations never mix between people. The key lives in the sign-in session in memory only.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const ctx = require('./context');

const WORKSPACE = path.join(store.DATA, 'ai-workspace');
const usageFile = () => store.userPath('ai-usage.json');
const SKILLS = path.join(__dirname, '..', '..', 'ai', 'skills');
const IDLE_MS = 30 * 60 * 1000;
const DEFAULT_MODEL = 'composer-2.5';

let sdk;
let sdkError = null;
function loadSdk() {
  if (sdk !== undefined) return sdk;
  try { sdk = require('@cursor/sdk'); } catch (e) { sdk = null; sdkError = e.message; }
  return sdk;
}
/** Forget a failed load, so the SDK is picked up right after it was installed. */
function resetSdk() { sdk = undefined; sdkError = null; }
function sdkVersion() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'node_modules', '@cursor', 'sdk', 'package.json'), 'utf8')).version; } catch { return null; }
}

/** The key for the current user, or an empty object to let the SDK use the sign-in stored on this computer (local use). */
function keyOpt(session) { return session && session.apiKey ? { apiKey: session.apiKey } : {}; }

function requireUser() {
  const u = ctx.user();
  if (!u) throw Object.assign(new Error('Sign in with Cursor to use the assistant.'), { status: 401, code: 'auth' });
  return u;
}

/** Assistant state for the signed-in user. Being signed in to Stratos means being signed in to Cursor. */
async function status() {
  const s = loadSdk();
  if (!s) return { sdk: false, reason: 'The Cursor SDK is not installed. Run: npm install', detail: sdkError };
  const u = ctx.user();
  return {
    sdk: true,
    version: sdkVersion(),
    connected: !!u,
    admin: !!(u && u.admin),
    via: u ? (u.admin ? 'Admin sign-in (uses the Cursor sign-in stored on this computer, if any)' : 'Cursor sign-in') : null,
    email: u ? u.email : null,
    expiresAt: u ? u.expiresAt || null : null,
  };
}

const modelCache = new Map();
async function models() {
  const s = loadSdk();
  const u = ctx.user();
  if (!s || !u) return [];
  const hit = modelCache.get(u.id);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.list;
  const list = (await s.Cursor.models.list(keyOpt(u)).catch((e) => { throw expired(e); })).map((m) => ({ id: m.id, name: m.displayName || m.name || m.id }));
  modelCache.set(u.id, { at: Date.now(), list });
  return list;
}

// ---- skills: ai/skills/*.md with a small front matter block ----
function skills() {
  if (!fs.existsSync(SKILLS)) return [];
  return fs.readdirSync(SKILLS).filter((f) => f.endsWith('.md')).map((f) => {
    const raw = fs.readFileSync(path.join(SKILLS, f), 'utf8');
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
    const meta = {};
    if (m) for (const line of m[1].split(/\r?\n/)) { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    return { id: f.replace(/\.md$/, ''), name: meta.name || f, description: meta.description || '', icon: meta.icon || 'sparkles', placeholder: meta.placeholder || '', prompt: (m ? m[2] : raw).trim() };
  });
}

// ---- usage log ----
function readUsage() { try { return JSON.parse(fs.readFileSync(usageFile(), 'utf8')); } catch { return []; } }
function recordUsage(entry) {
  const list = [entry, ...readUsage()].slice(0, 500);
  fs.writeFileSync(usageFile(), JSON.stringify(list, null, 2));
  const u = entry.usage || {};
  store.log('ai-request', { model: entry.model, tokens: u.totalTokens || (u.inputTokens || 0) + (u.outputTokens || 0), ms: entry.durationMs, preview: entry.preview });
}

// ---- chats (keyed by user + conversation id, so one person can never reach another person's chat) ----
const chats = new Map();
const chatKey = (uid, id) => `${uid}:${id}`;
async function closeChat(id) {
  const u = ctx.user();
  const key = u ? chatKey(u.id, id) : id;
  const c = chats.get(key);
  chats.delete(key);
  if (c) { try { await c.agent[Symbol.asyncDispose](); } catch { /* already closed */ } }
}
/** Ends every chat of a user, used when they sign out. */
async function closeAllChats(uid) {
  for (const [key, c] of [...chats]) {
    if (!key.startsWith(`${uid}:`)) continue;
    chats.delete(key);
    try { await c.agent[Symbol.asyncDispose](); } catch { /* already closed */ }
  }
}
setInterval(async () => {
  for (const [key, c] of [...chats]) {
    if (Date.now() - c.last <= IDLE_MS) continue;
    chats.delete(key);
    try { await c.agent[Symbol.asyncDispose](); } catch { /* already closed */ }
  }
}, 5 * 60 * 1000).unref();

// Replies are shown as rich Markdown (headings, bold, lists, tables, code) with clickable follow-up ideas.
const PREAMBLE = [
  'You are Stratos AI, a friendly, sharp Salesforce delivery assistant inside Stratos, used by developers, admins, architects, managers and directors. You have no tools: answer from knowledge and the context given.',
  'Write Markdown that is quick to scan.',
  'Open with a short, direct answer or a warm one-line acknowledgement, and talk like a helpful colleague (say "you"), never like a manual.',
  'Put **bold** titles on their own line for each part of the answer (or ## headings for longer answers), and bold the key terms that must not be missed.',
  'Use short paragraphs, bullet lists for options, numbered lists for steps, and a Markdown table whenever you compare options, list components, fields, risks or limits (at most 5 columns, short cells).',
  'Put code, SOQL, Apex and Flow formulas in fenced code blocks with the language name.',
  'Use an emoji only when it adds meaning (for example ✅ ⚠️ 💡), at most a few per reply. Keep replies under 250 words unless asked for more.',
  'Prefer Salesforce best practice (bulkified Apex, Flow over legacy automation, least-privilege access) and say so when you are unsure.',
  'Close with one short, friendly question when it helps, and then on the very last line offer 2 or 3 next steps in exactly this form: [[next: first idea | second idea | third idea]]. Write each idea as the user would say it (under 60 characters). Leave the line out when the question is fully answered and no follow-up makes sense.',
].join(' ');
// For tools that need a clean machine-readable answer (for example JSON): no formatting or follow-up rules.
const PREAMBLE_PLAIN = [
  'You are the Stratos assistant, embedded in a local Salesforce delivery hub used by developers, admins, architects, managers and directors.',
  'You have no tools: answer from knowledge and the context given. Be concise and practical, and follow the output format the request asks for exactly.',
  'Prefer Salesforce best practice (bulkified Apex, Flow over legacy automation, least-privilege access). Say so when you are unsure.',
].join(' ');

/** Turns an authentication failure into a message people can act on. */
function expired(e) {
  if (!/unauthor|unauthenticated|401|api key|expired|invalid token|permission denied/i.test(e.message)) return e;
  const u = ctx.user();
  // An admin session has no Cursor key of its own, so a refusal must not throw it back to the login page.
  if (u && u.admin) return Object.assign(new Error('Admin sign-in has no Cursor account. Sign out and continue with Cursor to use AI features.'), { status: 400 });
  return Object.assign(new Error('Your Cursor sign-in has expired or was revoked. Sign out and sign in again.'), { status: 401, code: 'auth' });
}

/**
 * Sends a message and streams text back through `onText`. Resolves with { text, usage, durationMs, model }.
 */
async function chat({ conversationId, message, context, model, plain }, onText) {
  const s = loadSdk();
  if (!s) throw new Error('The Cursor SDK is not installed. Run: npm install');
  const user = requireUser();
  if (!message || !String(message).trim()) throw new Error('Message is empty');
  fs.mkdirSync(WORKSPACE, { recursive: true });
  const id = String(conversationId || `c${Date.now().toString(36)}`).replace(/[^\w-]/g, '').slice(0, 40) || `c${Date.now().toString(36)}`;
  const key = chatKey(user.id, id);
  let c = chats.get(key);
  const modelId = model || DEFAULT_MODEL;
  if (!c || c.model !== modelId) {
    if (c) await closeChat(id);
    const agent = await s.Agent.create({ ...keyOpt(user), model: { id: modelId }, name: 'Stratos assistant', tools: [], local: { cwd: WORKSPACE, settingSources: [] } });
    c = { agent, model: modelId, turns: 0, last: Date.now() };
    chats.set(key, c);
  }
  c.last = Date.now();
  const parts = [];
  if (c.turns === 0) parts.push(plain ? PREAMBLE_PLAIN : PREAMBLE);
  if (context) parts.push(`Context from the hub:\n${String(context).slice(0, 4000)}`);
  parts.push(c.turns === 0 || context ? `User: ${message}` : message);
  c.turns += 1;

  const started = Date.now();
  let streamed = '';
  let result;
  try {
    const run = await c.agent.send(parts.join('\n\n'));
    for await (const ev of run.stream()) {
      if (ev.type === 'assistant') {
        for (const b of ev.message.content) if (b.type === 'text' && b.text) { streamed += b.text; onText(b.text); }
      }
    }
    result = await run.wait();
  } catch (e) {
    throw expired(e);
  }
  if (result.status === 'error') throw expired(new Error((result.error && result.error.message) || 'The assistant run failed'));
  const usage = result.usage || null;
  const entry = { at: new Date().toISOString(), conversationId: id, model: modelId, durationMs: result.durationMs || Date.now() - started, usage, preview: String(message).slice(0, 80) };
  recordUsage(entry);
  return { conversationId: id, text: result.result || streamed, usage, durationMs: entry.durationMs, model: modelId };
}

/** One-shot JSON helper for tools (e.g. story sizing refinement). */
async function ask(prompt, { model } = {}) {
  let text = '';
  const r = await chat({ message: prompt, model, plain: true, conversationId: `tool-${Date.now().toString(36)}` }, (t) => { text += t; });
  await closeChat(r.conversationId);
  return { ...r, text: r.text || text };
}

module.exports = { status, models, skills, chat, ask, closeChat, closeAllChats, readUsage, recordUsage, loadSdk, resetSdk, keyOpt, DEFAULT_MODEL };
