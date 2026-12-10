import { useEffect, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, navigate, timeAgo, runHeadline, ACTIVITY_ICON, ACTIVITY_HUE, ACTIVITY_LABEL } from '../lib.js';
import { Card, Empty, Icon, IconTile } from '../ui.jsx';

const KINDS = ['pmd', 'sizing', 'health', 'impact', 'org-profile', 'org-deploy'];
const ROLES = ['Everyone', 'Developer', 'Architect', 'Manager', 'Director'];

export default function Practices() {
  const { registry } = useApp();
  const [runs, setRuns] = useState(null);
  const [role, setRole] = useState('Everyone');
  const [conn, setConn] = useState(null);
  useEffect(() => { api.get('/api/connections').then(setConn).catch(() => {}); }, []);
  const needsSetup = (t) => t.id === 'pmd' && !!(conn?.missing || []).some((m) => m.id === 'pmd' || m.id === 'java');
  useEffect(() => { api.get('/api/runs').then((r) => setRuns(r.filter((x) => KINDS.includes(x.kind)).slice(0, 8))).catch(() => setRuns([])); }, []);
  const tools = (registry?.bestPractices || []).filter((t) => role === 'Everyone' || (t.audience || []).includes(role));

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Code &amp; health</div>
          <h1>Code &amp; health</h1>
          <p>Tools that turn Salesforce standards into evidence: code review with fixes you can deploy, impact analysis, package.xml generation, effort estimates, org health and a full picture of your org. Each gives you a report to share with the team, clients or leadership.</p>
        </div>
        <div className="seg">{ROLES.map((r) => <button key={r} className={role === r ? 'on' : ''} onClick={() => setRole(r)}>{r}</button>)}</div>
      </div>

      <div className="grid g3">
        {tools.map((t) => {
          const body = (
            <>
              <div className="row"><IconTile icon={t.icon} hue={t.hue} size={46} /><div className="grow" />{t.status !== 'active' && <span className="pill">Coming soon</span>}{needsSetup(t) && <span className="pill hue-amber" title="PMD or Java was not found on this computer, so only the Stratos rules run. Open Connections to set it up."><Icon name="alert" size={12} />PMD off</span>}</div>
              <div><h3>{t.name}</h3><p style={{ marginTop: 4 }}>{t.description}</p></div>
              <div className="foot">
                {(t.audience || []).map((a) => <span key={a} className="aud">{a}</span>)}
                <div className="grow" />
                {t.status === 'active' && <span className="small" style={{ color: 'var(--hue)', fontWeight: 650 }}>Open <Icon name="arrowRight" size={13} /></span>}
              </div>
            </>
          );
          return t.status === 'active'
            ? <a key={t.id} href={`#/${t.route}`} className={`tool-card hue-${t.hue}`}>{body}</a>
            : <div key={t.id} className={`tool-card soon hue-${t.hue}`}>{body}</div>;
        })}
      </div>

      <div className="grid g2 mt" style={{ alignItems: 'start' }}>
        <Card title="Recent best-practice runs" subtitle="Open any run to see results and download its report">
          {!runs ? null : !runs.length ? <Empty icon="sparkles" title="Nothing yet" text="Run a code review, an impact analysis, an effort estimate or an org report to see it here." /> : runs.map((r) => (
            <div key={r.id} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => navigate(`/history/${r.id}`)}>
              <IconTile icon={ACTIVITY_ICON[r.kind]} hue={ACTIVITY_HUE[r.kind]} size={34} />
              <div className="grow" style={{ minWidth: 0 }}><div className="wrap-all" style={{ fontWeight: 600 }}>{r.title}</div><div className="small muted">{ACTIVITY_LABEL[r.kind]} · {timeAgo(r.createdAt)}</div></div>
              <span className="small" style={{ fontWeight: 600 }}>{runHeadline(r)}</span>
            </div>
          ))}
        </Card>
        <Card title="Add your own tool" subtitle="Stratos is extensible">
          <p className="small muted">Drop a folder in <span className="mono">server/tools/&lt;id&gt;</span> with an <span className="mono">index.js</span> that registers API routes and a Word report builder, then add a tile to <span className="mono">clouds/registry.json</span> under <span className="mono">bestPractices</span>. The README has a step-by-step guide.</p>
          <div className="row wrap mt">
            {['Naming conventions', 'Access audit', 'Release checklist', 'Tech-debt register'].map((x) => <span key={x} className="pill"><Icon name="plus" size={12} />{x}</span>)}
          </div>
        </Card>
      </div>
    </>
  );
}
