'use strict';
// The time a person would spend on the same work without Stratos, used for "effort saved".
// The numbers are not guessed in code: Cursor is asked, once, how long each kind of work really takes a developer who
// uses Cursor / AI chat and the Salesforce Setup pages. Its answer is kept in data/system/effort-model.json and used for
// every report from then on. Until Cursor has answered (or when it cannot be reached) the built-in values below apply.
const fs = require('fs');
const path = require('path');

// Per kind: minutes per item (low, high), fixed minutes (set-up, reading, write-up), `knee` items at full time and
// `tail` of the time for the items after that (batched prompts, repeated patterns). `perDiff` is the time to read each
// difference or changed file, for the two compare kinds.
const DEFAULTS = {
  readiness: { unit: 'automated readiness check', task: 'Look up each automated prerequisite of a Salesforce cloud readiness list in Setup (a setting, license or feature in the org), then write the findings up.', per: [1.5, 4], fixed: [10, 20], knee: 40, tail: 0.3 },
  health: { unit: 'org health check', task: 'Check one org health item in Setup (limits, security settings, unused or risky configuration, storage), then write up the health of the org.', per: [2, 5], fixed: [10, 20], knee: 25, tail: 0.3 },
  pmd: { unit: 'Apex / LWC file', task: 'Review one Apex class, trigger or Lightning component for PMD issues, governor limit risks and best-practice problems, using Cursor to read it and suggest what to fix; plus setting up the rules once.', per: [1, 2.5], fixed: [5, 10], knee: 25, tail: 0.25 },
  sizing: { unit: 'user story', task: 'Read one user story, size it in story points and justify the estimate, with AI help.', per: [2, 5], fixed: [0, 0], knee: 10, tail: 0.5 },
  'compare-orgs': { unit: 'metadata component', task: 'Compare two Salesforce orgs: retrieve both, list what exists in each, and compare the content of shared components with a diff tool. Per item is one component; per difference is reading and understanding one difference.', per: [0.1, 0.3], fixed: [15, 30], knee: 200, tail: 0.3, perDiff: [0.5, 1.5] },
  'compare-package': { unit: 'package.xml member', task: 'Check that each member of a package.xml exists in an org by looking it up in Setup, then write the result up.', per: [0.3, 0.8], fixed: [10, 15], knee: 100, tail: 0.3 },
  'pd-steps': { unit: 'post-deployment step', task: 'Confirm one manual post-deployment step from a deployment document in the org (a setting, a permission, a record), then write up what was verified.', per: [2, 5], fixed: [10, 20], knee: 20, tail: 0.4 },
  'compare-files': { unit: 'file entry', task: 'Compare two zip files or folders of metadata with a diff tool and list what was added, removed or changed. Per item is one file entry; per difference is reading one changed file.', per: [0.03, 0.1], fixed: [5, 10], knee: 300, tail: 0.3, perDiff: [0.5, 1.5] },
  deploy: { unit: 'change applied', task: 'Apply one metadata change to an org through Setup or a deployment, and confirm it.', per: [2, 6], fixed: [5, 10], knee: 20, tail: 0.4 },
  gate: { unit: 'component', task: 'Run a deployment gate by hand: validate a package against an org, scan the code, run the tests and read the outcome. Per item is one component in the package.', per: [0.2, 0.5], fixed: [25, 45], knee: 200, tail: 0.3 },
  testcases: { unit: 'test case', task: 'Write one test case with steps and expected results for a Jira story, drafting with Cursor and editing the result; plus reading the story once.', per: [3, 6], fixed: [10, 15], knee: 15, tail: 0.5 },
  uat: { unit: 'test case checked', task: 'Run one test case in the org by hand and record the result; plus writing the outcome up.', per: [4, 10], fixed: [10, 15], knee: 20, tail: 0.5 },
};

const file = () => path.join(require('./store').DATA, 'system', 'effort-model.json');
const read = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch { return {}; } };
const write = (data) => { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(data, null, 2)); };

const pair = (v, maxHigh) => {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [lo, hi] = v.map(Number);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi < lo || hi > maxHigh) return null;
  return [Math.round(lo * 100) / 100, Math.round(hi * 100) / 100];
};

/** Keeps only the answers that are sensible; anything else stays at the built-in value. */
function sanitize(raw) {
  const out = {};
  for (const [kind, base] of Object.entries(DEFAULTS)) {
    const a = raw && raw[kind];
    if (!a || typeof a !== 'object') continue;
    const per = pair(a.perItem ?? a.per, 30);
    const fixed = pair(a.fixed, 120);
    if (!per || !fixed || per[1] === 0) continue;
    const entry = { per, fixed, knee: base.knee, tail: base.tail };
    const knee = Math.round(Number(a.knee));
    if (Number.isFinite(knee) && knee >= 3 && knee <= 500) entry.knee = knee;
    const tail = Number(a.tail);
    if (Number.isFinite(tail) && tail >= 0.1 && tail <= 1) entry.tail = Math.round(tail * 100) / 100;
    if (base.perDiff) entry.perDiff = pair(a.perDiff, 15) || base.perDiff;
    if (typeof a.note === 'string' && a.note.trim()) entry.note = a.note.trim().slice(0, 140);
    out[kind] = entry;
  }
  return out;
}

/** The numbers for one kind: Cursor's answer when there is one, otherwise the built-in values. */
function params(kind) {
  const base = DEFAULTS[kind];
  if (!base) return null;
  const saved = (read().kinds || {})[kind];
  return { ...base, ...(saved || {}), fromCursor: !!saved };
}

/** Where the numbers come from, for the Usage page. */
function info() {
  const d = read();
  const kinds = d.kinds ? Object.keys(d.kinds).length : 0;
  return { source: kinds ? 'cursor' : 'defaults', model: d.model || '', at: d.at || null, kinds, total: Object.keys(DEFAULTS).length, triedAt: d.triedAt || null, error: d.error || '' };
}

function promptText() {
  const list = Object.entries(DEFAULTS).map(([id, k]) => `- ${id} (per item: ${k.unit}${k.perDiff ? '; also perDiff: reading one difference' : ''}): ${k.task}`).join('\n');
  return 'You are an experienced Salesforce delivery lead who uses Cursor (the AI code editor) and Salesforce Setup every day. '
    + 'For each task below, estimate how long ONE developer really takes, in minutes, WITHOUT any automation tool: only Cursor / AI chat, Salesforce Setup, the Salesforce CLI and normal diff tools. '
    + 'Give typical working times for a normal job, not worst cases and not best cases, as a low and a high number. '
    + 'perItem is the minutes for one item. fixed is the minutes of set-up, reading and write-up for the whole job, whatever its size. '
    + 'knee is how many items are done at full time before the person speeds up (batched prompts, repeated patterns); tail is the share of the per-item time the items after that take (0.1 to 1). '
    + 'Reply with ONLY a JSON object keyed by the task id, each value shaped like {"perItem":[low,high],"fixed":[low,high],"knee":number,"tail":number,"note":"at most 15 words on why"}; add "perDiff":[low,high] where the task lists it. No other text.\n\nTasks:\n'
    + list;
}

/** Asks Cursor (the signed-in person's own account) and keeps the answer. Throws when Cursor cannot answer. */
async function calibrate({ model } = {}) {
  const ai = require('./ai');
  let r;
  try {
    r = await ai.ask(promptText(), { model });
  } catch (e) {
    const d = read(); d.triedAt = new Date().toISOString(); d.error = String(e.message || e).slice(0, 200); write(d);
    throw e;
  }
  const m = /\{[\s\S]*\}/.exec(r.text || '');
  let parsed = null;
  try { parsed = m ? JSON.parse(m[0]) : null; } catch { parsed = null; }
  const kinds = sanitize(parsed);
  if (!Object.keys(kinds).length) {
    const d = read(); d.triedAt = new Date().toISOString(); d.error = 'Cursor answered, but not with usable numbers.'; write(d);
    throw new Error('Cursor answered, but not with usable numbers. Try again.');
  }
  const data = { source: 'cursor', model: r.model || model || '', at: new Date().toISOString(), triedAt: new Date().toISOString(), error: '', kinds };
  write(data);
  return info();
}

/** Done once in the background after a Cursor sign-in, when Cursor has not been asked yet. Never throws. */
async function ensureCalibrated() {
  try {
    const d = read();
    if (d.kinds && Object.keys(d.kinds).length) return;
    if (d.triedAt && Date.now() - new Date(d.triedAt).getTime() < 24 * 60 * 60 * 1000) return;
    await calibrate();
  } catch { /* the built-in values stay; the Usage page offers a button to try again */ }
}

module.exports = { DEFAULTS, params, info, calibrate, ensureCalibrated, sanitize, promptText };
