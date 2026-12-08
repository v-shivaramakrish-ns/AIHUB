import { useState } from 'react';
import { useApp } from '../store.jsx';
import { api } from '../lib.js';
import { Button, Icon, IconTile, Modal } from '../ui.jsx';

const CATEGORIES = [
  ['High Value', 'Would significantly improve productivity or efficiency.'],
  ['Good to Have', 'Would provide meaningful benefits to day-to-day activities.'],
  ['Nice to Have', 'Would improve convenience or user experience.'],
  ['Exploratory Idea', 'An innovative suggestion worth exploring.'],
];

function IdeaModal({ onClose }) {
  const { health, auth, toast } = useApp();
  const name = health?.user || auth?.user?.name || 'Cursor user';
  const email = health?.email || auth?.user?.email || '';
  const [category, setCategory] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const desc = (CATEGORIES.find(([c]) => c === category) || [])[1];
  const send = async () => {
    setBusy(true);
    try { const r = await api.post('/api/feedback', { category, text, page: window.location.hash.replace(/^#/, '') || '/' }); setDone(r.sheet || true); } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  if (done) {
    return (
      <Modal title="Thank you" onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Close</Button>}>
        <div className="idea-done"><IconTile icon="checkCircle" hue="green" size={48} /><div><p>Your idea was saved with your name. We read every one of them.</p>
          {done.saved > 0 && <p className="small muted" style={{ marginTop: 6 }}>It was also added as a new row in the Suggestions sheet.</p>}
          {done.queued > 0 && <p className="small" style={{ marginTop: 6, color: 'var(--warn)' }}>{done.error || 'The Suggestions sheet could not be updated right now.'}</p>}
        </div></div>
      </Modal>
    );
  }
  return (
    <Modal title="Share an idea or feedback" onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon="send" loading={busy} disabled={!category || text.trim().length < 5} onClick={send}>Send</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <div className="field">
          <label>From</label>
          <div className="idea-from"><IconTile icon="user" hue="blue" size={30} /><div><b>{name}</b>{email && <div className="small muted">{email}</div>}</div></div>
        </div>
        <div className="field">
          <label>Category</label>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Choose a category</option>
            {CATEGORIES.map(([c]) => <option key={c} value={c}>{c}</option>)}
          </select>
          <div className="idea-desc small">
            {desc ? <><b>{category}.</b> {desc}</> : <span className="muted">Pick one to see what it means.</span>}
          </div>
          <details className="small muted idea-legend">
            <summary>What do the categories mean?</summary>
            <table className="t"><tbody>{CATEGORIES.map(([c, d]) => <tr key={c}><td><b>{c}</b></td><td>{d}</td></tr>)}</tbody></table>
          </details>
        </div>
        <div className="field">
          <label>Your idea, suggestion or feedback</label>
          <textarea className="input" rows={6} maxLength={3000} placeholder="What would you like Stratos to do, or do better?" value={text} onChange={(e) => setText(e.target.value)} />
          <span className="small faint">{text.length} / 3000</span>
        </div>
      </div>
    </Modal>
  );
}

const STOPS = [
  { title: 'GitHub feature-branch comparison', icon: 'gitBranch', hue: 'violet', phase: 'Next', text: 'Connect GitHub, pick a feature branch and compare it with main, another branch or an org. See every changed component, then send the difference straight to the deployment gate.', tags: ['GitHub', 'Branches', 'Gate'] },
  { title: 'End-to-end UI tests as a user', icon: 'monitor', hue: 'blue', phase: 'Next', text: 'A browser robot signs in as the test user and clicks through each test case step by step, with screenshots as evidence. Covers the cases Validate feature marks as needing a manual run today.', tags: ['Browser automation', 'Evidence'] },
  { title: 'Quick deploy and Copado automation', icon: 'rocket', hue: 'rose', phase: 'Next', text: 'Once the gate says approved, deploy the exact validated package in one click without running the tests again. With Copado, Stratos also automates the pipeline work: create the user story, promote it to the next environment, update its status and run the validation.', tags: ['Copado', 'User stories', 'Promotion', 'Validation'] },
  { title: 'Jira write-back', icon: 'grid', hue: 'teal', phase: 'Later', text: 'Attach the test cases and the validation report to the Jira story, comment the result and move the status when everything passed.', tags: ['Jira', 'Traceability'] },
];

const H = 230;

export default function Roadmap() {
  const [ideaOpen, setIdeaOpen] = useState(false);
  const n = STOPS.length;
  // The road is drawn in a 1000-wide viewBox, so x 420 is 42% across.
  const xs = STOPS.map((_, i) => (i % 2 ? 580 : 420));
  const ys = STOPS.map((_, i) => i * H + H / 2 + 40);
  let d = `M 500 0 C 500 ${ys[0] / 2}, ${xs[0]} ${ys[0] / 2}, ${xs[0]} ${ys[0]}`;
  for (let i = 1; i < n; i++) d += ` C ${xs[i - 1]} ${ys[i - 1] + H / 2}, ${xs[i]} ${ys[i] - H / 2}, ${xs[i]} ${ys[i]}`;
  const end = n * H + 80;
  d += ` C ${xs[n - 1]} ${ys[n - 1] + H / 2}, 500 ${end - 60}, 500 ${end}`;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Insights</div>
          <h1>Roadmap</h1>
          <p>What is coming to Stratos, in the order it is planned. Have an idea of your own? Share it at the end of the road.</p>
        </div>
      </div>

      <div className="rm" style={{ height: end }}>
        <svg className="rm-road" viewBox={`0 0 1000 ${end}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={d} className="edge" vectorEffect="non-scaling-stroke" />
          <path d={d} className="lane" vectorEffect="non-scaling-stroke" />
        </svg>
        {STOPS.map((s, i) => (
          <div key={s.title} className={`rm-stop ${i % 2 ? 'right' : 'left'}`} style={{ top: ys[i], '--x': `${xs[i] / 10}%`, animationDelay: `${i * 90}ms` }}>
            <span className={`rm-pin hue-${s.hue}`}><Icon name={s.icon} size={18} stroke={2.2} /></span>
            <div className="rm-card">
              <div className="row" style={{ gap: 10 }}>
                <IconTile icon={s.icon} hue={s.hue} size={34} />
                <div className="grow"><span className={`rm-phase ${s.phase.toLowerCase()}`}>{s.phase}</span><h3>{s.title}</h3></div>
              </div>
              <p className="small muted">{s.text}</p>
              <div className="row wrap" style={{ gap: 6 }}>{s.tags.map((t) => <span key={t} className="pill small">{t}</span>)}</div>
            </div>
          </div>
        ))}
        <button className="rm-end" onClick={() => setIdeaOpen(true)}><Icon name="star" size={16} />More ideas welcome. Share yours<Icon name="arrowRight" size={14} /></button>
      </div>
      {ideaOpen && <IdeaModal onClose={() => setIdeaOpen(false)} />}
    </>
  );
}
