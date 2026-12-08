import { useEffect, useState } from 'react';
import { ACTIVITY_HUE, ACTIVITY_ICON, ACTIVITY_LABEL, OUTCOME, api, navigate, runHeadline, runOutcome, timeAgo } from '../lib.js';
import { Badge, Card, Empty, Icon, IconTile } from '../ui.jsx';

const KINDS = ['testcases', 'uat'];
const TOOLS = [
  { route: 'quality/testcases', icon: 'clipboard', hue: 'blue', name: 'Test Case Generator', description: 'Give a Jira story number and Cursor writes structured test cases: positive, negative, boundary and security. Download them as an Excel sheet.', tags: ['Jira', 'Cursor', 'Excel'], audience: ['Tester', 'Developer'] },
  { route: 'quality/validate', icon: 'userCheck', hue: 'green', name: 'Validate feature', description: 'Upload test cases, or reuse the ones Stratos wrote. Stratos checks them in an org as a chosen user, Cursor judges each result and recommends fixes.', tags: ['Run as user', 'Report', 'AI advice'], audience: ['Tester', 'Manager'] },
];
const FLOW = [
  ['file', 'Jira story', 'A story with a description and acceptance criteria'],
  ['clipboard', 'Test cases', 'Cursor writes them, you download the Excel'],
  ['userCheck', 'Validate in the org', 'Run as a real user, read-only checks'],
  ['award', 'Report', 'Passed, failed and missing, with recommendations'],
];

/** The single Quality entry in the menu. The two tools open from here. */
export default function Quality() {
  const [runs, setRuns] = useState(null);
  useEffect(() => { api.get('/api/runs').then((r) => setRuns(r.filter((x) => KINDS.includes(x.kind)).slice(0, 8))).catch(() => setRuns([])); }, []);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Quality and testing</div>
          <h1>Quality</h1>
          <p>From a Jira story to a validated feature. Write the test cases, then prove the feature works in the org as a real user.</p>
        </div>
      </div>

      <div className="grid g2">
        {TOOLS.map((t) => (
          <a key={t.route} href={`#/${t.route}`} className={`tool-card hue-${t.hue}`}>
            <div className="row"><IconTile icon={t.icon} hue={t.hue} size={46} /><div className="grow" /></div>
            <div><h3>{t.name}</h3><p style={{ marginTop: 4 }}>{t.description}</p></div>
            <div className="foot">
              {t.tags.map((a) => <span key={a} className="aud">{a}</span>)}
              <div className="grow" />
              <span className="small" style={{ color: 'var(--hue)', fontWeight: 650 }}>Open <Icon name="arrowRight" size={13} /></span>
            </div>
          </a>
        ))}
      </div>

      <section className="q-flow" aria-label="How it fits together">
        {FLOW.map(([ic, title, text], i) => (
          <div key={title} className="q-step" style={{ '--i': i }}>
            <span className="q-node"><Icon name={ic} size={17} /></span>
            <b>{title}</b>
            <small>{text}</small>
          </div>
        ))}
      </section>

      <Card title="Recent quality runs" subtitle="Open any run to see results and download its report" className="mt">
        {!runs ? null : !runs.length ? <Empty icon="clipboard" title="Nothing yet" text="Write test cases from a Jira story or validate a feature to see it here." /> : runs.map((r) => {
          const o = OUTCOME[runOutcome(r)];
          return (
            <div key={r.id} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => navigate(`/history/${r.id}`)}>
              <IconTile icon={ACTIVITY_ICON[r.kind]} hue={ACTIVITY_HUE[r.kind]} size={34} />
              <div className="grow" style={{ minWidth: 0 }}><div className="ellipsis" style={{ fontWeight: 600 }}>{r.title}</div><div className="small muted">{ACTIVITY_LABEL[r.kind]} · {timeAgo(r.createdAt)}</div></div>
              <span className="small" style={{ fontWeight: 600 }}>{runHeadline(r)}</span>
              <Badge tone={o.tone}>{o.label}</Badge>
            </div>
          );
        })}
      </Card>
    </>
  );
}
