import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, stream } from '../lib.js';
import { Button, Icon } from '../ui.jsx';

const PROVIDERS = [
  { id: 'cursor', name: 'Cursor', mark: 'C', color: '#4f46e5', bg: 'linear-gradient(140deg, #111827, #4f46e5)' },
  { id: 'chatgpt', name: 'ChatGPT', mark: 'G', color: '#10a37f', bg: 'linear-gradient(140deg, #0d8a6a, #10a37f)', soon: true },
  { id: 'claude', name: 'Claude', mark: 'A', color: '#d97757', bg: 'linear-gradient(140deg, #b8583a, #d97757)', soon: true },
];

const tokensOf = (u) => (u ? u.totalTokens || (u.inputTokens || 0) + (u.outputTokens || 0) : 0);

/** Tiny markdown: fenced code, inline code and **bold**. Everything else stays plain text. */
function Rich({ text }) {
  const parts = String(text).split(/```(?:\w+)?\n?([\s\S]*?)```/g);
  return parts.map((p, i) => (i % 2 ? <pre key={i}><code>{p.replace(/\n$/, '')}</code></pre> : (
    <Fragment key={i}>
      {p.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((s, j) => (
        s.startsWith('`') && s.endsWith('`') && s.length > 2 ? <code key={j}>{s.slice(1, -1)}</code>
          : s.startsWith('**') && s.endsWith('**') && s.length > 4 ? <b key={j}>{s.slice(2, -2)}</b>
            : <Fragment key={j}>{s}</Fragment>
      ))}
    </Fragment>
  )));
}

export default function AiAssistant() {
  const { aiOpen, setAiOpen, aiDraft, setAiDraft, aiContext, health, saveSettings, toast } = useApp();
  const [status, setStatus] = useState(null);
  const [skills, setSkills] = useState([]);
  const [models, setModels] = useState([]);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [skill, setSkill] = useState(null);
  const [busy, setBusy] = useState(false);
  const [withContext, setWithContext] = useState(false);
  const [wide, setWide] = useState(false);
  const [provider, setProvider] = useState('cursor');
  const conv = useRef(null);
  const body = useRef(null);
  const input = useRef(null);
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

  useEffect(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight; }, [msgs, busy]);

  const send = useCallback(async (raw, useSkill = skill) => {
    const message = String(raw || '').trim();
    if (!message || busy) return;
    const prompt = useSkill ? useSkill.prompt.replace('{{input}}', message) : message;
    const context = withContext ? aiContext.current : null;
    setMsgs((m) => [...m, { role: 'user', text: message, skill: useSkill && useSkill.name, context: !!context }, { role: 'bot', text: '', pending: true }]);
    setText('');
    setSkill(null);
    setBusy(true);
    const patch = (fn) => setMsgs((m) => { const c = [...m]; c[c.length - 1] = fn(c[c.length - 1]); return c; });
    try {
      await stream('/api/ai/chat', { conversationId: conv.current, message: prompt, context, model }, (ev) => {
        if (ev.type === 'text') patch((b) => ({ ...b, text: b.text + ev.text }));
        else if (ev.type === 'done') { conv.current = ev.conversationId; patch((b) => ({ ...b, text: ev.text || b.text, pending: false, tokens: tokensOf(ev.usage), ms: ev.durationMs, model: ev.model })); }
        else if (ev.type === 'error') patch(() => ({ role: 'err', text: ev.error }));
      });
    } catch (e) {
      patch(() => ({ role: 'err', text: e.message }));
    } finally {
      setBusy(false);
      window.dispatchEvent(new Event('hub:ai'));
    }
  }, [busy, skill, withContext, aiContext, model]);

  useEffect(() => {
    if (!aiDraft || !aiOpen || !status) return;
    if (status.connected) send(aiDraft.text, null); else setText(aiDraft.text);
    setAiDraft(null);
  }, [aiDraft, aiOpen, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const newChat = () => {
    if (conv.current) api.del(`/api/ai/chat/${conv.current}`).catch(() => {});
    conv.current = null;
    setMsgs([]);
  };
  const used = msgs.reduce((n, m) => n + (m.tokens || 0), 0);

  if (!aiOpen) {
    return <button className="ai-orb" data-tour="ai" onClick={() => setAiOpen(true)} title="Ask AI" aria-label="Ask AI"><Icon name="sparkles" size={24} stroke={2} /></button>;
  }
  const providers = (
    <div>
      <div className="row small" style={{ marginBottom: 8 }}><b className="grow">Assistant</b>{provider !== 'cursor' && <a href="#" className="small" onClick={(e) => { e.preventDefault(); setProvider('cursor'); }}>Back to Cursor</a>}</div>
      <div className="prov-grid">
        {PROVIDERS.map((p) => (
          <button key={p.id} className={`prov ${provider === p.id ? 'on' : ''} ${p.soon ? 'soon' : ''}`} style={{ '--hue': p.color }} onClick={() => setProvider(p.id)}>
            <span className="prov-logo" style={{ background: p.bg }}>{p.mark}</span>
            <b>{p.name}</b>
            <span className="tag">{p.soon ? 'Coming soon' : status?.connected ? 'Connected' : 'Available'}</span>
          </button>
        ))}
      </div>
      {provider !== 'cursor' && (
        <p className="small muted" style={{ marginTop: 10 }}>{PROVIDERS.find((p) => p.id === provider).name} is great for general questions, but only Cursor can answer about this app's own data and workflows, so Stratos uses Cursor today. Support for {PROVIDERS.find((p) => p.id === provider).name} is planned.</p>
      )}
    </div>
  );

  return (
    <div className={`ai-panel ${wide ? 'wide' : ''}`} role="dialog" aria-label="AI assistant">
      <div className="ai-head">
        <span className="ai-orb-mini"><Icon name="sparkles" size={16} stroke={2.2} /></span>
        <div className="grow" style={{ lineHeight: 1.25 }}>
          <b>Stratos AI</b>
          <div style={{ fontSize: 11.5, opacity: 0.85 }}>{status && status.connected ? `via Cursor · ${model}${used ? ` · ${used.toLocaleString()} tokens this chat` : ''}` : 'Powered by Cursor'}</div>
        </div>
        <button className="icon-btn" title="New chat" onClick={newChat}><Icon name="plus" size={17} /></button>
        <button className="icon-btn" title={wide ? 'Smaller' : 'Larger'} onClick={() => setWide((w) => !w)}><Icon name={wide ? 'chevsRight' : 'chevsLeft'} size={17} /></button>
        <button className="icon-btn" title="Close" onClick={() => setAiOpen(false)}><Icon name="x" size={17} /></button>
      </div>

      <div className="ai-body" ref={body}>
        {!msgs.length && providers}
        {!status && <div className="muted small">Checking Cursor connection…</div>}
        {status && !status.sdk && (
          <div className="ai-msg err">The Cursor SDK is not installed. In the Stratos folder run <code>npm install</code>, then restart the server.</div>
        )}
        {status && status.sdk && !status.connected && (
          <div className="ai-msg err">Your Cursor sign-in is no longer active. Use Sign out in the profile menu, then sign in again.</div>
        )}
        {status && status.connected && !msgs.length && (
          <>
            <div>
              <h3>Hi {health?.user ? health.user.split(/\s/)[0] : 'there'}, how can I help?</h3>
              <p className="muted small" style={{ marginTop: 4 }}>Ask about Apex, Flow, SOQL, architecture or delivery. Pick a skill for a ready-made prompt.</p>
            </div>
            <div className="ai-skills">
              {skills.map((s) => (
                <button key={s.id} className="ai-skill" onClick={() => { setSkill(s); input.current && input.current.focus(); }}>
                  <Icon name={s.icon} size={16} />
                  <div><b>{s.name}</b><span>{s.description}</span></div>
                </button>
              ))}
            </div>
          </>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`ai-msg ${m.role}`}>
            {m.role === 'user' && (m.skill || m.context) && <div style={{ fontSize: 11, opacity: 0.85, marginBottom: 3 }}>{[m.skill, m.context && 'with page context'].filter(Boolean).join(' · ')}</div>}
            {m.pending && !m.text ? <span className="typing"><i /><i /><i /></span> : <Rich text={m.text} />}
            {m.role === 'bot' && !m.pending && (
              <div className="meta">
                {m.tokens ? <span>{m.tokens.toLocaleString()} tokens</span> : null}
                {m.ms ? <span>{(m.ms / 1000).toFixed(1)} s</span> : null}
                <a href="#" onClick={(e) => { e.preventDefault(); navigator.clipboard.writeText(m.text); toast('Copied', 'ok'); }}>Copy</a>
              </div>
            )}
          </div>
        ))}
      </div>

      {status && status.connected && (
        <div className="ai-foot">
          {skill && <div className="row"><span className="pill hue-violet"><Icon name={skill.icon} size={13} />{skill.name}</span><button className="btn ghost sm" onClick={() => setSkill(null)}>Clear</button></div>}
          <textarea ref={input} rows={2} value={text} placeholder={skill ? skill.placeholder || 'Add details…' : 'Ask anything about Salesforce… (Enter to send, Shift+Enter for a new line)'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text); } }} />
          <div className="row">
            <label className="row small muted" style={{ gap: 6, cursor: 'pointer' }} title="Adds a short summary of the page you are on">
              <input type="checkbox" checked={withContext} onChange={(e) => setWithContext(e.target.checked)} style={{ accentColor: 'var(--accent)' }} />Include page context
            </label>
            <div className="grow" />
            {models.length > 0 && (
              <select className="select" style={{ height: 30, maxWidth: 150, fontSize: 12 }} value={model} onChange={(e) => saveSettings({ aiModel: e.target.value }).catch((er) => toast(er.message, 'bad'))}>
                {!models.some((m) => m.id === model) && <option value={model}>{model}</option>}
                {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            <Button variant="primary" size="sm" icon="send" loading={busy} disabled={!text.trim()} onClick={() => send(text)}>Send</Button>
          </div>
        </div>
      )}
    </div>
  );
}
