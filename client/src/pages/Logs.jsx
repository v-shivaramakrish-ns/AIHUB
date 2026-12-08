import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../store.jsx';
import { ACTIVITY_LABEL, OUTCOME, api, download, fmtDate, navigate, orgLabel, runHeadline, runOutcome, timeAgo, toCsv } from '../lib.js';
import { Badge, Button, Card, Empty, Icon, Loading, Modal } from '../ui.jsx';

const SOURCES = { server: 'Server', browser: 'Browser', compare: 'Comparison', validate: 'Validation', deploy: 'Deployment', app: 'App', fix: 'Fix', readiness: 'Readiness', gate: 'Deployment gate', testcases: 'Test cases', uat: 'Feature validation' };
const WINDOWS = [['', 'All time'], ['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days']];
const PAGE = 100;

/**
 * One log of everything Stratos did: every run with its result, plus the errors and warnings that did not make a report.
 * Filter by passed, failed or warnings, by type, by time and by text.
 */
export default function Logs() {
  const { toast } = useApp();
  const [runs, setRuns] = useState(null);
  const [errors, setErrors] = useState(null);
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [win, setWin] = useState('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState(null);
  const [confirm, setConfirm] = useState(false);

  const load = () => {
    api.get('/api/runs').then(setRuns).catch((e) => { setRuns([]); toast(e.message, 'bad'); });
    api.get('/api/errors').then(setErrors).catch((e) => { setErrors([]); toast(e.message, 'bad'); });
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => {
    if (!runs || !errors) return null;
    const fromRuns = runs.map((r) => ({
      id: `run-${r.id}`, at: r.createdAt, status: runOutcome(r), type: ACTIVITY_LABEL[r.kind] || r.kind, title: r.title || r.cloudName || ACTIVITY_LABEL[r.kind] || r.kind,
      detail: runHeadline(r), org: r.org ? `${orgLabel(r.org)}${r.target ? ` → ${orgLabel(r.target)}` : ''}` : '', run: r,
    }));
    const fromErrors = errors.map((e) => ({
      id: `err-${e.id}`, at: e.at, status: e.level === 'warn' ? 'warn' : 'failed', type: SOURCES[e.source] || e.source || 'App', title: e.message,
      detail: [e.route].filter(Boolean).join(' · '), org: e.org || '', err: e,
    }));
    return [...fromRuns, ...fromErrors].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }, [runs, errors]);

  if (!all) return <Loading />;

  const types = [...new Set(all.map((x) => x.type))].sort((a, b) => a.localeCompare(b));
  const cutoff = win ? Date.now() - Number(win) * 86400000 : 0;
  const needle = q.trim().toLowerCase();
  const base = all.filter((x) => (!type || x.type === type) && (!cutoff || new Date(x.at).getTime() >= cutoff) && (!needle || `${x.title} ${x.detail} ${x.org} ${x.type}`.toLowerCase().includes(needle)));
  const list = base.filter((x) => !status || x.status === status);
  const count = (s) => base.filter((x) => !s || x.status === s).length;
  const clear = async () => { setErrors(await api.del('/api/errors')); setConfirm(false); toast('Errors and warnings cleared. Runs are kept under Reports.', 'ok'); };
  const exportCsv = () => download(`stratos-log-${new Date().toISOString().slice(0, 10)}.csv`, `\ufeff${toCsv(list, [
    { label: 'When', get: (x) => x.at }, { label: 'Result', get: (x) => OUTCOME[x.status].label }, { label: 'Type', get: (x) => x.type },
    { label: 'What happened', get: (x) => x.title }, { label: 'Details', get: (x) => x.detail }, { label: 'Org', get: (x) => x.org },
  ])}`, 'text/csv;charset=utf-8');

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Reports</div>
          <h1>Logs</h1>
          <p>Everything Stratos did, in one place: every run with its result, plus the errors and warnings that did not make a report. Filter to what passed, what failed or what needs a look. Secrets are removed before anything is saved.</p>
        </div>
        <div className="row wrap">
          <Button icon="refresh" onClick={load}>Refresh</Button>
          <Button icon="download" disabled={!list.length} onClick={exportCsv}>Export CSV</Button>
          <Button icon="trash" className="danger" disabled={!errors.length} onClick={() => setConfirm(true)}>Clear errors</Button>
        </div>
      </div>

      <Card className="list-card">
        <div className="log-bar">
          <div className="chip-filter">
            {[['', 'All'], ['passed', 'Passed'], ['failed', 'Failed'], ['warn', 'Warnings']].map(([k, l]) => (
              <button key={k} className={`chip log-chip s-${k || 'all'} ${status === k ? 'on' : ''}`} onClick={() => { setStatus(k); setLimit(PAGE); }}>{l} <span className="n">{count(k)}</span></button>
            ))}
          </div>
          <div className="log-tools">
            <label className="log-search"><Icon name="search" size={14} /><input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="Search the log" aria-label="Search the log" />{q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><Icon name="x" size={12} /></button>}</label>
            <select className="select" value={type} onChange={(e) => { setType(e.target.value); setLimit(PAGE); }} aria-label="Type"><option value="">All types</option>{types.map((t) => <option key={t} value={t}>{t}</option>)}</select>
            <select className="select" value={win} onChange={(e) => { setWin(e.target.value); setLimit(PAGE); }} aria-label="Time">{WINDOWS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
        </div>

        {!list.length ? (
          <Empty icon={all.length ? 'search' : 'checkCircle'} title={all.length ? 'Nothing matches these filters' : 'Nothing logged yet'} text={all.length ? 'Try a different result, type or time range.' : 'Runs and problems will appear here as you use Stratos.'} />
        ) : (
          <div className="table-wrap" style={{ maxHeight: 'none', border: 0, overflow: 'visible' }}>
            <table className="t log-table">
              <thead><tr><th style={{ width: 150 }}>When</th><th style={{ width: 120 }}>Result</th><th style={{ width: 170 }}>Type</th><th>What happened</th><th style={{ width: 200 }}>Org</th></tr></thead>
              <tbody>
                {list.slice(0, limit).map((x) => (
                  <tr key={x.id} className="log-row" style={{ cursor: 'pointer' }} onClick={() => (x.run ? navigate(`/history/${x.run.id}`) : setOpen(x))}>
                    <td className="small" style={{ whiteSpace: 'nowrap' }}><div>{fmtDate(x.at)}</div><div className="faint">{timeAgo(x.at)}</div></td>
                    <td><Badge tone={OUTCOME[x.status].tone} dot>{OUTCOME[x.status].label}</Badge></td>
                    <td className="small">{x.type}<div className="faint">{x.run ? 'Run' : 'Problem'}</div></td>
                    <td style={{ minWidth: 0 }}><div style={{ fontWeight: 600 }}>{x.title}</div><div className="small muted">{x.detail}</div></td>
                    <td className="small">{x.org}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.length > limit && <div className="row" style={{ justifyContent: 'center', paddingTop: 12 }}><Button onClick={() => setLimit((n) => n + PAGE)}>Show more ({list.length - limit} left)</Button></div>}
      </Card>

      {open && (
        <Modal title={open.status === 'warn' ? 'Warning' : 'Error'} onClose={() => setOpen(null)}>
          <div className="kv">
            <dt>When</dt><dd>{fmtDate(open.at)}</dd>
            <dt>Source</dt><dd>{open.type}</dd>
            {open.err.route && <><dt>Where</dt><dd className="mono">{open.err.route}</dd></>}
            {open.err.org && <><dt>Org</dt><dd>{open.err.org}</dd></>}
            {open.err.runId && <><dt>Run</dt><dd><a href={`#/history/${open.err.runId}`}>Open run</a></dd></>}
          </div>
          <p className="mt" style={{ fontWeight: 600 }}>{open.title}</p>
          {open.err.detail && <div className="code mt" style={{ maxHeight: 260, overflow: 'auto' }}>{open.err.detail}</div>}
        </Modal>
      )}
      {confirm && (
        <Modal title="Clear errors and warnings?" onClose={() => setConfirm(false)} footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" className="danger" onClick={clear}>Clear</Button></>}>
          <p className="muted">This removes the {errors.length} logged error{errors.length === 1 ? '' : 's'} and warning{errors.length === 1 ? '' : 's'}. Your runs stay under Reports. Export the log first if you need it for tracking.</p>
        </Modal>
      )}
    </>
  );
}
