import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, stream } from '../lib.js';
import { Icon } from '../ui.jsx';
import ActionDock from './ActionDock.jsx';
import Markdown from './Markdown.jsx';
import MicButton from './MicButton.jsx';
import Pal from './Pal.jsx';
import './aipanel.css';

const PROVIDERS = [
  { id: 'cursor', name: 'Cursor', mark: 'C', bg: 'linear-gradient(140deg, #111827, #4f46e5)' },
  { id: 'chatgpt', name: 'ChatGPT', mark: 'G', bg: 'linear-gradient(140deg, #0d8a6a, #10a37f)', soon: true },
  { id: 'claude', name: 'Claude', mark: 'A', bg: 'linear-gradient(140deg, #b8583a, #d97757)', soon: true },
];
const HUES = ['#6d5bff', '#ff7a45', '#e8478b', '#12a37f', '#2f80ed', '#d98a06'];
const QUICK = [
  { icon: 'rocket', text: 'What should I check before a deployment?' },
  { icon: 'code', text: 'Show me a bulkified Apex trigger pattern' },
  { icon: 'compare', text: 'When should I use Flow instead of Apex?' },
];

const tokensOf = (u) => (u ? u.totalTokens || (u.inputTokens || 0) + (u.outputTokens || 0) : 0);

/** Splits a reply into the text to show and the follow-up ideas the assistant ends with: [[next: a | b | c]]. */
function splitReply(raw) {
  const text = String(raw || '');
  const at = text.search(/\[\[/);
  if (at < 0) return { body: text, next: [] };
  const tail = text.slice(at);
  const closed = /^\[\[\s*next\s*:([\s\S]*?)\]\]/i.exec(tail);
  if (closed) return { body: text.slice(0, at).trimEnd(), next: closed[1].split('|').map((s) => s.trim()).filter(Boolean).slice(0, 4) };
  // still streaming in (or never closed): keep the marker out of the reading area
  return /^\[\[\s*(n(e(x(t)?)?)?)?\s*:?/i.test(tail) ? { body: text.slice(0, at).trimEnd(), next: [] } : { body: text, next: [] };
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const Avatar = () => <span className="aip-avatar"><Pal name="einstein" face size={28} fallback={<Icon name="sparkles" size={14} stroke={2.2} />} /></span>;

export default function AiAssistant() {
  const { aiOpen, setAiOpen, aiDraft, setAiDraft, aiContext, health, saveSettings, toast, org, signOut } = useApp();
  const [status, setStatus] = useState(null);
  const [skills, setSkills] = useState([]);
  const [models, setModels] = useState([]);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [skill, setSkill] = useState(null);
  const [busy, setBusy] = useState(false);
  const [withContext, setWithContext] = useState(false);
  const [wide, setWide] = useState(false);
  const [mini, setMini] = useState(false); // collapsed to a bar; the chat and its messages stay alive
  const [note, setNote] = useState('');
  const conv = useRef(null);
  const body = useRef(null);
  const input = useRef(null);
  const stick = useRef(true);
  const model = health?.aiModel || 'composer-2.5';

  const loadStatus = useCallback(() => api.get('/api/ai/status').then((s) => { setStatus(s); return s; }).catch((e) => setStatus({ sdk: false, reason: e.message })), []);

  useEffect(() => {
    if (!aiOpen) return;
    loadStatus().then((s) => {
      if (s && s.connected && !models.length) api.get('/api/ai/models').then(setModels).catch(() => {});
    });
    if (!skills.length) api.get('/api/ai/skills').then(setSkills).catch(() => {});
    setTimeout(() => input.current && input.current.focus(), 50);
  }, [aiOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (aiOpen) setMini(false); }, [aiOpen]); // opening from anywhere always shows the full panel
  useEffect(() => { if (body.current && stick.current) body.current.scrollTop = body.current.scrollHeight; }, [msgs, busy]);
  useEffect(() => { // grow the box with what is typed
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 130)}px`;
  }, [text, aiOpen]);

  const send = useCallback(async (raw, useSkill = skill) => {
    const message = String(raw || '').trim();
    if (!message || busy) return;
    const prompt = useSkill ? useSkill.prompt.replace('{{input}}', message) : message;
    const context = withContext ? aiContext.current : null;
    stick.current = true;
    setMsgs((m) => [...m, { role: 'user', text: message, skill: useSkill && useSkill.name, skillObj: useSkill, context: !!context }, { role: 'bot', text: '', pending: true }]);
    setText('');
    setSkill(null);
    setBusy(true);
    const patch = (fn) => setMsgs((m) => { const c = [...m]; c[c.length - 1] = fn(c[c.length - 1]); return c; });
    try {
      await stream('/api/ai/chat', { conversationId: conv.current, message: prompt, context, model, org }, (ev) => {
        if (ev.type === 'status') patch((b) => ({ ...b, status: ev.text }));
        else if (ev.type === 'text') patch((b) => ({ ...b, text: b.text + ev.text }));
        else if (ev.type === 'done') { conv.current = ev.conversationId; patch((b) => ({ ...b, text: ev.text || b.text, pending: false, tokens: tokensOf(ev.usage), ms: ev.durationMs, model: ev.model })); }
        else if (ev.type === 'error') patch(() => ({ role: 'err', text: ev.error }));
      });
    } catch (e) {
      patch(() => ({ role: 'err', text: e.message }));
    } finally {
      setBusy(false);
      window.dispatchEvent(new Event('hub:ai'));
    }
  }, [busy, skill, withContext, aiContext, model, org]);

  useEffect(() => {
    if (!aiDraft || !aiOpen || !status) return;
    if (status.connected) send(aiDraft.text, null); else setText(aiDraft.text);
    setAiDraft(null);
  }, [aiDraft, aiOpen, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const newChat = () => {
    if (conv.current) api.del(`/api/ai/chat/${conv.current}`).catch(() => {});
    conv.current = null;
    setMsgs([]);
    setNote('');
  };
  const regenerate = () => {
    if (busy || msgs.length < 2) return;
    const u = msgs[msgs.length - 2];
    setMsgs((m) => m.slice(0, -2));
    send(u.text, u.skillObj || null);
  };
  const used = msgs.reduce((n, m) => n + (m.tokens || 0), 0);
  const onScroll = (e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90; };
  const pick = (s) => { setSkill(s); setNote(''); input.current && input.current.focus(); };

  if (!aiOpen) return <ActionDock />;

  if (mini) {
    const count = msgs.filter((m) => m.role === 'user').length;
    return (
      <div className="aip-mini" role="region" aria-label="Stratos AI, minimized">
        <button type="button" className="aip-mini-open" onClick={() => setMini(false)} title="Open Stratos AI">
          <span className="aip-mini-av"><Pal name="einstein" face size={34} fallback={<Icon name="sparkles" size={16} stroke={2.2} />} /></span>
          <span className="aip-mini-t">
            <b>Stratos AI</b>
            <small>{busy ? 'Working on your answer…' : count ? `${count} ${count === 1 ? 'question' : 'questions'} in this chat` : 'Ready when you are'}</small>
          </span>
          <Icon name="chevsLeft" size={15} />
        </button>
        <button type="button" className="aip-mini-x" onClick={() => setAiOpen(false)} title="Close" aria-label="Close Stratos AI"><Icon name="x" size={15} /></button>
      </div>
    );
  }

  const connected = !!(status && status.connected);
  const first = health?.user ? health.user.split(/\s/)[0] : '';
  const lastBot = msgs.length - 1;

  return (
    <div className={`ai-panel aip ${wide ? 'wide' : ''}`} role="dialog" aria-label="AI assistant" onKeyDown={(e) => { if (e.key === 'Escape') setAiOpen(false); }}>
      <div className="aip-head">
        <span className="aip-head-pal"><Pal name="einstein" face size={38} fallback={<Icon name="sparkles" size={18} stroke={2.2} />} /></span>
        <div className="aip-title">
          <b>Stratos AI</b>
          <span title={connected ? `Cursor · ${model}${used ? ` · ${used.toLocaleString()} tokens used in this chat` : ''}` : undefined}>
            <i className={connected ? 'on' : ''} />
            <em className="aip-sub">{connected ? `Cursor · ${model}` : status && status.guest ? 'Email sign-in · AI is off' : 'Powered by Cursor'}</em>
            {used ? <em className="aip-tok">{used >= 10000 ? `${(used / 1000).toFixed(1)}k` : used.toLocaleString()} tokens</em> : null}
          </span>
        </div>
        <button className="aip-ib" title="New chat" onClick={newChat}><Icon name="plus" size={17} /></button>
        <button className="aip-ib" title={wide ? 'Smaller' : 'Larger'} onClick={() => setWide((w) => !w)}><Icon name={wide ? 'chevsRight' : 'chevsLeft'} size={17} /></button>
        <button className="aip-ib" title="Minimize (keeps this chat)" aria-label="Minimize" onClick={() => setMini(true)}><Icon name="chevDown" size={17} /></button>
        <button className="aip-ib" title="Close" onClick={() => setAiOpen(false)}><Icon name="x" size={17} /></button>
      </div>

      <div className="aip-body" ref={body} onScroll={onScroll}>
        {!status && <div className="aip-status">Checking your Cursor connection…</div>}
        {status && status.guest && (
          <div className="aip-guest">
            <Pal name="einstein" size={92} fallback={<span className="aip-hero-ic"><Icon name="sparkles" size={34} /></span>} />
            <h3>Sign in with Cursor to use AI</h3>
            <p>You signed in with your company email, and the assistant runs on a Cursor account. Everything else keeps working. Sign in with Cursor whenever you want the AI features.</p>
            <button type="button" className="aip-guest-btn" onClick={() => { setAiOpen(false); signOut(); }}><Icon name="logout" size={15} />Sign out and sign in with Cursor</button>
          </div>
        )}
        {status && !status.guest && !status.sdk && <div className="aip-alert">The Cursor SDK is not installed. In the Stratos folder run <code>npm install</code>, then restart the server.</div>}
        {status && !status.guest && status.sdk && !status.connected && <div className="aip-alert">Your Cursor sign-in is no longer active. Use Sign out in the profile menu, then sign in again.</div>}

        {connected && !msgs.length && (
          <div className="aip-empty">
            <div className="aip-hero"><Pal name="einstein" size={98} fallback={<span className="aip-hero-ic"><Icon name="sparkles" size={34} /></span>} /></div>
            <h3>{greeting()}{first ? `, ${first}` : ''}</h3>
            <p>What are we working on? I answer in short steps and tables, and I can look at the page you have open.</p>

            {skills.length > 0 && (
              <>
                <div className="aip-label">Skills</div>
                <div className="aip-chips">
                  {skills.map((s, i) => (
                    <button key={s.id} className="aip-chip" style={{ '--h': HUES[i % HUES.length] }} title={s.description} onClick={() => pick(s)}>
                      <span><Icon name={s.icon} size={14} stroke={2} /></span>{s.name}
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="aip-label">Quick questions</div>
            <div className="aip-quick">
              {QUICK.map((q) => (
                <button key={q.text} onClick={() => send(q.text, null)}>
                  <span><Icon name={q.icon} size={15} stroke={2} /></span>{q.text}<Icon name="arrowRight" size={14} />
                </button>
              ))}
            </div>

            <div className="aip-label">Assistant</div>
            <div className="aip-prov" role="group" aria-label="Assistant provider">
              {PROVIDERS.map((p) => (
                <button key={p.id} type="button" className={p.soon ? 'soon' : 'on'} disabled={!!p.soon} title={p.soon ? `${p.name} is planned. Stratos uses Cursor today.` : 'Connected'} onClick={() => setNote('')}>
                  <span style={{ background: p.bg }}>{p.mark}</span>{p.name}<em>{p.soon ? 'Soon' : 'Connected'}</em>
                </button>
              ))}
            </div>
          </div>
        )}

        {msgs.map((m, i) => {
          if (m.role === 'user') {
            return (
              <div key={i} className="aip-row user">
                <div className="aip-bubble user">
                  {(m.skill || m.context) && <div className="aip-tag">{[m.skill, m.context && 'with page context'].filter(Boolean).join(' · ')}</div>}
                  {m.text}
                </div>
              </div>
            );
          }
          if (m.role === 'err') return <div key={i} className="aip-alert">{m.text}</div>;
          const { body: shown, next } = splitReply(m.text);
          return (
            <div key={i} className="aip-row bot">
              <Avatar />
              <div className="aip-col">
                <div className="aip-bubble bot">
                  {m.pending && !shown ? <span className="aip-typing"><i /><i /><i /><em>{m.status || 'Thinking'}</em></span> : <Markdown text={shown} />}
                  {m.pending && shown && <span className="aip-caret" />}
                </div>
                {!m.pending && (
                  <div className="aip-meta">
                    <button type="button" onClick={() => { navigator.clipboard.writeText(shown); toast('Copied', 'ok'); }}><Icon name="copy" size={13} />Copy</button>
                    {i === lastBot && <button type="button" disabled={busy} onClick={regenerate}><Icon name="refresh" size={13} />Try again</button>}
                    {m.ms ? <span>{(m.ms / 1000).toFixed(1)} s</span> : null}
                    {m.tokens ? <span>{m.tokens.toLocaleString()} tokens</span> : null}
                  </div>
                )}
                {!m.pending && i === lastBot && next.length > 0 && (
                  <div className="aip-next">
                    {next.map((n) => <button key={n} type="button" disabled={busy} onClick={() => send(n, null)}>{n}<Icon name="arrowRight" size={13} /></button>)}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {note && <div className="aip-status">{note}</div>}
      </div>

      {connected && (
        <div className="aip-foot">
          {skill && (
            <div className="aip-skill-on">
              <span style={{ '--h': HUES[Math.max(0, skills.findIndex((s) => s.id === skill.id)) % HUES.length] }}><Icon name={skill.icon} size={13} stroke={2} /></span>
              <div><b>{skill.name}</b><em>{skill.description}</em></div>
              <button type="button" onClick={() => setSkill(null)} title="Clear skill"><Icon name="x" size={14} /></button>
            </div>
          )}
          <div className="aip-composer">
            <textarea ref={input} rows={1} value={text} placeholder={skill ? skill.placeholder || 'Add details…' : 'Ask anything about Salesforce…'}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }} />
            <MicButton get={() => text} set={setText} disabled={busy} />
            <button type="button" className="aip-send" disabled={!text.trim() || busy} onClick={() => send(text)} title="Send (Enter)" aria-label="Send">
              {busy ? <span className="aip-spin" /> : <Icon name="send" size={16} stroke={2.1} />}
            </button>
          </div>
          <div className="aip-tools">
            <button type="button" className={`aip-toggle ${withContext ? 'on' : ''}`} aria-pressed={withContext} title="Adds a short summary of the page you are on" onClick={() => setWithContext((v) => !v)}>
              <Icon name={withContext ? 'check' : 'eye'} size={13} stroke={2.1} />Page context
            </button>
            <span className="aip-hint">Shift+Enter for a new line</span>
            <div className="grow" />
            {models.length > 0 && (
              <select className="aip-model" aria-label="Model" value={model} onChange={(e) => saveSettings({ aiModel: e.target.value }).catch((er) => toast(er.message, 'bad'))}>
                {!models.some((m) => m.id === model) && <option value={model}>{model}</option>}
                {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
