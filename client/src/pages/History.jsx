import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, fmtDate, navigate, orgLabel, runHeadline } from '../lib.js';
import { Badge, Button, Card, Empty, Loading, Modal, SearchBox, matches } from '../ui.jsx';
import ReadinessResults from '../components/ReadinessResults.jsx';
import CompareResults from '../components/CompareResults.jsx';
import DeployResults from '../components/DeployResults.jsx';
import ReportActions from '../components/ReportActions.jsx';
import { PmdResults } from './PmdScan.jsx';
import { SizingResults } from './StorySizing.jsx';
import { HealthResults } from './OrgHealth.jsx';
import { GateResults } from './Gate.jsx';
import { TestCaseResults } from './TestCases.jsx';
import { ValidationResults } from './ValidateFeature.jsx';
import { ImpactResults } from './ImpactAnalysis.jsx';
import { OrgProfileResults } from './KnowYourOrg.jsx';
import { OrgDeployResults } from '../components/DeployToOrg.jsx';

const KIND = {
  readiness: ['Readiness', 'accent'], deploy: ['Deployment', 'bad'], 'compare-orgs': ['Org compare', 'info'], 'compare-package': ['Post-deploy', 'ok'], 'pd-steps': ['Post-deploy steps', 'ok'], 'compare-files': ['File diff', 'gold'],
  pmd: ['Code review', 'block'], sizing: ['Effort estimation', 'warn'], health: ['Org health', 'ok'],
  gate: ['Deployment gate', 'info'], testcases: ['Test cases', 'accent'], uat: ['Feature validation', 'ok'],
  impact: ['Impact analysis', 'bad'], 'org-profile': ['Know your org', 'info'], 'org-deploy': ['Deploy to org', 'accent'],
};
const OWN_ACTIONS = ['pmd', 'sizing', 'health', 'gate', 'testcases', 'uat', 'impact', 'org-profile', 'org-deploy'];

function RunView({ id }) {
  const { toast } = useApp();
  const [run, setRun] = useState(null);
  const [catalog, setCatalog] = useState(null);
  useEffect(() => {
    setRun(null);
    api.get(`/api/runs/${id}`).then((r) => {
      setRun(r);
      if (r.kind === 'readiness') api.get(`/api/clouds/${r.cloud}/catalog${r.catalogId ? `?catalog=${encodeURIComponent(r.catalogId)}` : ''}`).then(setCatalog).catch(() => api.get(`/api/clouds/${r.cloud}/catalog`).then(setCatalog).catch(() => {}));
    }).catch((e) => toast(e.message, 'bad'));
  }, [id, toast]);
  if (!run) return <Loading />;
  return (
    <>
      <div className="row" style={{ marginBottom: 16 }}>
        <Button icon="arrowLeft" onClick={() => navigate('/history')}>All runs</Button>
        <div className="grow" />
        {!OWN_ACTIONS.includes(run.kind) && <ReportActions run={run} />}
      </div>
      {run.kind === 'readiness' ? <ReadinessResults run={run} catalog={catalog} />
        : run.kind === 'deploy' ? <DeployResults run={run} />
          : run.kind === 'pmd' ? <PmdResults run={run} />
            : run.kind === 'sizing' ? <SizingResults run={run} />
              : run.kind === 'health' ? <HealthResults run={run} />
                : run.kind === 'gate' ? <GateResults run={run} />
                  : run.kind === 'testcases' ? <TestCaseResults run={run} />
                    : run.kind === 'uat' ? <ValidationResults run={run} />
                    : run.kind === 'impact' ? <ImpactResults run={run} />
                    : run.kind === 'org-profile' ? <OrgProfileResults run={run} />
                    : run.kind === 'org-deploy' ? <OrgDeployResults run={run} />
                      : <CompareResults run={run} />}
    </>
  );
}

export default function History({ id }) {
  const { toast } = useApp();
  const [runs, setRuns] = useState(null);
  const [kind, setKind] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [q, setQ] = useState('');
  const load = () => api.get('/api/runs').then(setRuns).catch((e) => toast(e.message, 'bad'));
  useEffect(() => { if (!id) load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const kinds = useMemo(() => [...new Set((runs || []).map((r) => r.kind))], [runs]);
  if (id) return <RunView id={id} />;

  const remove = async (rid) => { await api.del(`/api/runs/${rid}`); setConfirm(null); toast('Run deleted', 'ok'); load(); };
  const list = (runs || []).filter((r) => (!kind || r.kind === kind) && matches(q, r.title, r.cloudName, r.catalogName, (KIND[r.kind] || [r.kind])[0], orgLabel(r.org), orgLabel(r.target), runHeadline(r), fmtDate(r.createdAt)));

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Insights</div>
          <h1>Reports</h1>
          <p>Every check, comparison, deployment, scan and estimate you run is saved here, in your own workspace. Open one to see it again, or export it as Word, PDF, image or CSV.</p>
        </div>
        <Button icon="rows" onClick={() => navigate('/logs')}>Logs</Button>
      </div>
      <Card>
        {runs && runs.length > 0 && <div className="list-tools"><SearchBox value={q} onChange={setQ} placeholder="Search reports by name, org, type or result" width={380} shown={list.length} total={runs.length} /></div>}
        {kinds.length > 1 && (
          <div className="chip-filter" style={{ marginBottom: 12 }}>
            <button className={`chip ${!kind ? 'on' : ''}`} onClick={() => setKind('')}>All <span className="n">{runs.length}</span></button>
            {kinds.map((k) => <button key={k} className={`chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{(KIND[k] || [k])[0]} <span className="n">{runs.filter((r) => r.kind === k).length}</span></button>)}
          </div>
        )}
        {!runs ? <Loading /> : !runs.length ? <Empty icon="clock" title="No runs yet" text="Run a readiness check or a comparison to see it here." /> : (
          <div className="table-wrap" style={{ maxHeight: 'none', border: 0, overflow: 'visible' }}>
            <table className="t">
              <thead><tr><th>When</th><th>Type</th><th>Subject</th><th>Org</th><th>Result</th><th style={{ width: 84 }} /></tr></thead>
              <tbody>
                {!list.length && <tr><td colSpan={6}><Empty icon="search" title="Nothing matches" text="Try fewer words or clear the search." /></td></tr>}
                {list.map((r) => {
                  const [label, tone] = KIND[r.kind] || [r.kind, 'manual'];
                  const s = r.summary || {};
                  const result = r.kind === 'readiness' ? `${s.score}% ready · ${s.ready}/${s.evaluable}${s.errors ? ` · ${s.errors} error(s)` : ''}` : r.kind === 'compare-package' ? `${s.score}% present · ${s.missing} missing`
                    : r.kind === 'compare-files' ? `${s.changed} changed · ${s.onlyA + s.onlyB} added/removed` : runHeadline(r);
                  return (
                    <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/history/${r.id}`)}>
                      <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.createdAt)}</td>
                      <td><Badge tone={tone}>{label}</Badge>{r.deployments && r.deployments.length ? <div className="faint small" style={{ marginTop: 4 }}>deployed {r.deployments.length}×</div> : null}</td>
                      <td>{r.title || r.cloudName}{r.catalogName && <div className="faint small">{r.catalogName}</div>}</td>
                      <td className="small">{orgLabel(r.org)}{r.target ? ` → ${orgLabel(r.target)}` : ''}</td>
                      <td className="small">{result}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <ReportActions run={r} compact />
                        <Button size="sm" variant="ghost" icon="trash" title="Delete" onClick={(e) => { e.stopPropagation(); setConfirm(r); }} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {confirm && (
        <Modal title="Delete this run?" onClose={() => setConfirm(null)} footer={<><Button onClick={() => setConfirm(null)}>Cancel</Button><Button variant="primary" className="danger" icon="trash" onClick={() => remove(confirm.id)}>Delete</Button></>}>
          <p className="muted">{confirm.title || confirm.cloudName} · {fmtDate(confirm.createdAt)}. Export it first if you need it for tracking. Deleting cannot be undone.</p>
        </Modal>
      )}
    </>
  );
}
