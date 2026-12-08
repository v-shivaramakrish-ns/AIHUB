import { Fragment, useState } from 'react';
import { fmtDate, orgLabel } from '../lib.js';
import { Badge, Card, Donut, DonutLegend, Icon, ScoreRing, Stat, StatusPill } from '../ui.jsx';
import ReportActions from './ReportActions.jsx';
import { ErrorsPanel } from './ReadinessResults.jsx';
import StepsResults from './StepsResults.jsx';

const CONTENT = {
  same: <Badge tone="ok"><Icon name="check" size={12} stroke={2.4} />Identical</Badge>,
  different: <Badge tone="warn"><Icon name="alert" size={12} />Different</Badge>,
  unavailable: <Badge tone="manual">Not compared</Badge>,
};
const ORG_STATUS = {
  onlySource: (run) => <Badge tone="info"><Icon name="arrowRight" size={12} />Only in {orgLabel(run.org)}</Badge>,
  onlyTarget: (run) => <Badge tone="gold"><Icon name="arrowLeft" size={12} />Only in {orgLabel(run.target)}</Badge>,
  both: () => <Badge tone="ok"><Icon name="check" size={12} />In both</Badge>,
  missingBoth: () => <Badge tone="bad"><Icon name="xCircle" size={12} />In neither org</Badge>,
};

/** Line-level diff for code, key/value table for XML, presence for files only in one org. */
function DiffView({ row, labels }) {
  return (
    <div className="col" style={{ gap: 12, padding: '4px 0 8px' }}>
      {(row.files || []).map((f) => (
        <div key={f.file}>
          <div className="row small" style={{ marginBottom: 6 }}>
            <Icon name="file" size={14} /><b className="mono grow">{f.file}</b>
            {f.kind === 'text' && <span><b style={{ color: 'var(--ok)' }}>+{f.added}</b> / <b style={{ color: 'var(--bad)' }}>-{f.removed}</b> lines{f.approx ? ' (approx.)' : ''}</span>}
            {f.kind === 'xml' && <span>{f.changes} setting(s) differ</span>}
            {f.kind === 'file' && <span>{f.status === 'onlySource' ? `only in ${labels[0]}` : `only in ${labels[1]}`}</span>}
            {f.kind === 'binary' && <span>Binary file differs ({(f.sizeA ?? 0).toLocaleString()} vs {(f.sizeB ?? 0).toLocaleString()} bytes)</span>}
          </div>
          {f.kind === 'text' && (
            <div className="diff">
              {(f.hunk || []).map((l, i) => (
                <div key={i} className={`ln ${l.t === '+' ? 'add' : 'del'}`}><span className="s">{l.t}</span><span className="n">{l.n ?? ''}</span><span>{l.s}</span></div>
              ))}
              {(f.added + f.removed) > (f.hunk || []).length && <div className="gap">… {f.added + f.removed - f.hunk.length} more changed line(s). Export the Word report for the full summary.</div>}
            </div>
          )}
          {f.kind === 'xml' && (
            <div className="table-wrap" style={{ maxHeight: 280 }}>
              <table className="t">
                <thead><tr><th>Setting</th><th>{labels[0]}</th><th>{labels[1]}</th></tr></thead>
                <tbody>{(f.sample || []).map((x) => (
                  <tr key={x.key}>
                    <td className="mono small break">{x.key}</td>
                    <td className="small break" style={{ background: x.status === 'onlyB' ? 'color-mix(in srgb, var(--bad) 7%, transparent)' : undefined }}>{x.a ?? <span className="faint">missing</span>}</td>
                    <td className="small break" style={{ background: x.status === 'onlyA' ? 'color-mix(in srgb, var(--bad) 7%, transparent)' : undefined }}>{x.b ?? <span className="faint">missing</span>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function OrgsResults({ run }) {
  const s = run.summary;
  const hasContent = s.same != null;
  const [filter, setFilter] = useState(s.onlySource ? 'onlySource' : s.different ? 'different' : 'all');
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const segments = hasContent
    ? [{ label: 'Identical', value: s.same, color: '16A34A' }, { label: 'Different content', value: s.different, color: 'D97706' }, { label: `Only in ${orgLabel(run.org)}`, value: s.onlySource, color: '2563EB' }, { label: `Only in ${orgLabel(run.target)}`, value: s.onlyTarget, color: 'CA8A04' }, { label: 'In neither org', value: s.missingBoth || 0, color: 'DC2626' }, { label: 'Not compared', value: Math.max(0, s.both - s.same - s.different), color: '64748B' }]
    : [{ label: 'In both', value: s.both, color: '16A34A' }, { label: `Only in ${orgLabel(run.org)}`, value: s.onlySource, color: '2563EB' }, { label: `Only in ${orgLabel(run.target)}`, value: s.onlyTarget, color: 'CA8A04' }, { label: 'In neither org', value: s.missingBoth || 0, color: 'DC2626' }];
  const FILTERS = [['all', 'All'], ['onlySource', `Only in ${orgLabel(run.org)}`], ['onlyTarget', `Only in ${orgLabel(run.target)}`], ...(s.missingBoth ? [['missingBoth', 'In neither']] : []), ...(hasContent ? [['different', 'Different content'], ['same', 'Identical']] : [['both', 'In both']])];
  const match = (r, f) => (f === 'all' ? true : f === 'different' || f === 'same' ? r.content === f : r.status === f);
  const rows = run.rows.filter((r) => match(r, filter) && (!type || r.type === type) && (!q || `${r.type} ${r.fullName}`.toLowerCase().includes(q.toLowerCase())));
  const toggle = (k) => setOpen((cur) => { const n = new Set(cur); n.has(k) ? n.delete(k) : n.add(k); return n; });

  return (
    <>
      <div className="card glow" style={{ padding: 24 }}>
        <div className="donut-wrap">
          <Donut segments={segments} value={s.score} label={hasContent ? 'identical' : 'in both'} size={170} />
          <div className="grow" style={{ minWidth: 280 }}>
            <div className="eyebrow">Org comparison{run.fileName ? ` · ${run.fileName}` : ''}</div>
            <h2>{orgLabel(run.org)} <Icon name="arrowRight" size={16} /> {orgLabel(run.target)}</h2>
            <div className="small muted" style={{ marginTop: 4 }}>{fmtDate(run.createdAt)} · {(run.durationMs / 1000).toFixed(1)} s · {run.apiCalls} API calls</div>
            <p className="mt">
              {s.onlySource + s.onlyTarget + (s.missingBoth || 0) + (s.different || 0) === 0
                ? <b style={{ color: 'var(--ok)' }}>Both orgs match{hasContent ? ', including content' : ''}.</b>
                : <><b>{s.onlySource + s.onlyTarget}</b> component(s) exist in only one org{hasContent ? <>, <b>{s.different}</b> differ in content ({s.mismatches} individual difference{s.mismatches === 1 ? '' : 's'})</> : ''}{s.missingBoth ? <>, and <b style={{ color: 'var(--bad)' }}>{s.missingBoth}</b> listed in the package.xml are in neither org</> : ''}.</>}
            </p>
            <div className="mt"><DonutLegend segments={segments} /></div>
          </div>
          <div className="col" style={{ alignItems: 'flex-end' }}><ReportActions run={run} /></div>
        </div>
        {run.content && run.content.skipped > 0 && <p className="small muted mt"><Icon name="info" size={13} style={{ verticalAlign: -2 }} /> Content compared for the first {run.content.compared} shared components; {run.content.skipped} more were compared by presence only. Use a package.xml to focus on what matters.</p>}
        <ErrorsPanel errors={run.errors} title="Some parts could not be compared" />
        <div className="grid g4 mt2">
          <Stat label="Components" value={s.total} icon="layers" onClick={() => setFilter('all')} active={filter === 'all'} />
          <Stat label={`Only in ${orgLabel(run.org)}`} value={s.onlySource} tone="info" icon="arrowRight" onClick={() => setFilter('onlySource')} active={filter === 'onlySource'} />
          <Stat label={`Only in ${orgLabel(run.target)}`} value={s.onlyTarget} tone="gold" icon="arrowLeft" onClick={() => setFilter('onlyTarget')} active={filter === 'onlyTarget'} />
          {hasContent
            ? <Stat label="Different content" value={s.different} tone="warn" icon="alert" onClick={() => setFilter('different')} active={filter === 'different'} />
            : <Stat label="In both" value={s.both} tone="ok" icon="check" onClick={() => setFilter('both')} active={filter === 'both'} />}
        </div>
      </div>

      <Card className="mt" title="By metadata type" subtitle="Click a type to filter the list">
        <div className="table-wrap" style={{ maxHeight: 300 }}>
          <table className="t">
            <thead><tr><th>Type</th><th>Only in source</th><th>Only in target</th><th>In both</th>{hasContent && <><th>Identical</th><th>Different</th></>}{s.missingBoth ? <th>In neither</th> : null}<th>Note</th></tr></thead>
            <tbody>{run.byType.map((t) => (
              <tr key={t.type} style={{ cursor: 'pointer' }} onClick={() => setType(type === t.type ? '' : t.type)}>
                <td><b style={{ fontWeight: 550, color: type === t.type ? 'var(--accent)' : undefined }}>{t.type}</b></td>
                <td style={{ color: t.onlySource ? 'var(--info)' : undefined }}>{t.onlySource}</td>
                <td style={{ color: t.onlyTarget ? 'var(--gold)' : undefined }}>{t.onlyTarget}</td>
                <td>{t.both}</td>
                {hasContent && <><td>{t.same}</td><td style={{ color: t.different ? 'var(--warn)' : undefined, fontWeight: t.different ? 700 : undefined }}>{t.different}</td></>}
                {s.missingBoth ? <td style={{ color: t.missingBoth ? 'var(--bad)' : undefined }}>{t.missingBoth}</td> : null}
                <td className="small" style={{ color: 'var(--warn)' }}>{t.error || ''}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>

      <div className="row wrap mt2" style={{ marginBottom: 12 }}>
        <div className="chip-filter grow">
          {FILTERS.map(([id, label]) => <button key={id} className={`chip ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{label}<span className="n">{run.rows.filter((r) => match(r, id)).length}</span></button>)}
          {type && <button className="chip on" onClick={() => setType('')}>{type}<Icon name="x" size={12} /></button>}
        </div>
        <div className="search" style={{ width: 300 }}><Icon name="search" size={16} /><input className="input" placeholder="Filter components…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th style={{ width: 28 }} /><th>Where</th>{hasContent && <th>Content</th>}<th>Type</th><th>Component</th><th>{orgLabel(run.org)} modified</th><th>{orgLabel(run.target)} modified</th></tr></thead>
          <tbody>
            {rows.slice(0, 2000).map((r) => {
              const k = `${r.type}:${r.fullName}`;
              const can = r.content === 'different' && r.files?.length;
              return (
                <Fragment key={k}>
                  <tr style={{ cursor: can ? 'pointer' : 'default' }} onClick={() => can && toggle(k)}>
                    <td>{can ? <Icon name={open.has(k) ? 'chevDown' : 'chevRight'} size={14} style={{ color: 'var(--faint)' }} /> : null}</td>
                    <td>{(ORG_STATUS[r.status] || (() => r.status))(run)}</td>
                    {hasContent && <td>{r.content ? <>{CONTENT[r.content]}{r.changes ? <span className="small muted"> {r.changes}</span> : null}</> : <span className="faint small">-</span>}</td>}
                    <td className="small">{r.type}</td>
                    <td className="break">{r.fullName}</td>
                    <td className="small muted">{fmtDate(r.source?.lastModifiedDate)}<br />{r.source?.lastModifiedByName}</td>
                    <td className="small muted">{fmtDate(r.target?.lastModifiedDate)}<br />{r.target?.lastModifiedByName}</td>
                  </tr>
                  {open.has(k) && <tr><td /><td colSpan={hasContent ? 6 : 5} style={{ background: 'var(--surface-2)' }}><DiffView row={r} labels={[orgLabel(run.org), orgLabel(run.target)]} /></td></tr>}
                </Fragment>
              );
            })}
            {!rows.length && <tr><td colSpan={hasContent ? 7 : 6} className="muted" style={{ textAlign: 'center', padding: 30 }}>No components match the current filter.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > 2000 && <p className="small muted mt">Showing the first 2,000 of {rows.length} rows. Export CSV for the full list.</p>}
    </>
  );
}

const VIEWS = {
  'compare-package': {
    filters: [['all', 'All'], ['present', 'Present'], ['missing', 'Missing'], ['error', 'Errors']],
    key: (r) => `${r.type} ${r.member}`,
    cols: () => [
      { label: 'Status', render: (r) => <StatusPill status={r.status} /> },
      { label: 'Type', render: (r) => r.type },
      { label: 'Member', cls: 'break', render: (r) => <>{r.member}{r.note && <div className="small faint">{r.note}</div>}</> },
      { label: 'Last modified', render: (r) => <span className="small muted">{fmtDate(r.lastModifiedDate)}</span> },
      { label: 'By', render: (r) => <span className="small muted">{r.lastModifiedByName}</span> },
    ],
  },
  'compare-files': {
    filters: [['all', 'All'], ['changed', 'Changed'], ['onlyA', 'Only in A'], ['onlyB', 'Only in B']],
    key: (r) => r.key,
    cols: (run) => [
      { label: 'Status', render: (r) => <StatusPill status={r.status} /> },
      { label: 'Path', cls: 'break mono', render: (r) => r.key },
      { label: `A: ${run.files.a.name}`, cls: 'break', render: (r) => r.a ?? '' },
      { label: `B: ${run.files.b.name}`, cls: 'break', render: (r) => r.b ?? '' },
    ],
  },
};

export default function CompareResults({ run }) {
  if (run.kind === 'pd-steps') return <StepsResults run={run} />;
  if (run.kind === 'compare-orgs') return <OrgsResults run={run} />;
  if (run.kind === 'compare-files' && run.mode === 'zip') return <ZipResults run={run} />;
  return <SimpleResults run={run} />;
}

/** Zip vs zip: every file that changed, was added or was removed, with its diff. */
function ZipResults({ run }) {
  const s = run.summary;
  const [filter, setFilter] = useState(s.changed ? 'changed' : 'all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const A = run.files.a.name;
  const B = run.files.b.name;
  const segments = [{ label: 'Identical', value: s.same, color: '16A34A' }, { label: 'Changed', value: s.changed, color: 'D97706' }, { label: `Only in ${A}`, value: s.onlyA, color: '2563EB' }, { label: `Only in ${B}`, value: s.onlyB, color: 'CA8A04' }];
  const FILTERS = [['all', 'All'], ['changed', 'Changed'], ['onlyA', `Only in ${A}`], ['onlyB', `Only in ${B}`]];
  const match = (r, f) => f === 'all' || r.status === f;
  const rows = run.rows.filter((r) => match(r, filter) && (!q || r.key.toLowerCase().includes(q.toLowerCase())));
  const toggle = (k) => setOpen((cur) => { const n = new Set(cur); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const diffs = s.changed + s.onlyA + s.onlyB;
  return (
    <>
      <div className="card glow" style={{ padding: 24 }}>
        <div className="donut-wrap">
          <Donut segments={segments} value={s.total ? Math.round((s.same / s.total) * 100) : 0} label="identical" size={170} />
          <div className="grow" style={{ minWidth: 280 }}>
            <div className="eyebrow">Zip comparison</div>
            <h2>{A} <Icon name="arrowRight" size={16} /> {B}</h2>
            <div className="small muted" style={{ marginTop: 4 }}>{fmtDate(run.createdAt)} · {run.files.a.entries} and {run.files.b.entries} files</div>
            <p className="mt">
              {diffs === 0 ? <b style={{ color: 'var(--ok)' }}>Both zips match, file for file.</b>
                : <><b>{s.changed}</b> file(s) changed with <b>{s.mismatches}</b> individual difference(s). <b>{s.onlyA}</b> only in A and <b>{s.onlyB}</b> only in B.</>}
            </p>
            <div className="mt"><DonutLegend segments={segments} /></div>
          </div>
          <div className="col" style={{ alignItems: 'flex-end' }}><ReportActions run={run} /></div>
        </div>
        {run.truncated && <p className="small muted mt"><Icon name="info" size={13} style={{ verticalAlign: -2 }} /> Only the first 5,000 differences are listed.</p>}
        <div className="grid g4 mt2">
          <Stat label="Files compared" value={s.total} icon="layers" onClick={() => setFilter('all')} active={filter === 'all'} />
          <Stat label="Changed" value={s.changed} tone="warn" icon="alert" onClick={() => setFilter('changed')} active={filter === 'changed'} />
          <Stat label="Only in A" value={s.onlyA} tone="info" icon="arrowRight" onClick={() => setFilter('onlyA')} active={filter === 'onlyA'} />
          <Stat label="Only in B" value={s.onlyB} tone="gold" icon="arrowLeft" onClick={() => setFilter('onlyB')} active={filter === 'onlyB'} />
        </div>
      </div>
      <div className="row wrap mt2" style={{ marginBottom: 12 }}>
        <div className="chip-filter grow">{FILTERS.map(([id, label]) => <button key={id} className={`chip ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{label}<span className="n">{id === 'all' ? run.rows.length : run.rows.filter((r) => match(r, id)).length}</span></button>)}</div>
        <div className="search" style={{ width: 300 }}><Icon name="search" size={16} /><input className="input" placeholder="Filter files…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th style={{ width: 28 }} /><th>Status</th><th>File</th><th>What changed</th></tr></thead>
          <tbody>
            {rows.slice(0, 2000).map((r) => (
              <Fragment key={r.key}>
                <tr style={{ cursor: r.diff ? 'pointer' : 'default' }} onClick={() => r.diff && toggle(r.key)}>
                  <td>{r.diff ? <Icon name={open.has(r.key) ? 'chevDown' : 'chevRight'} size={14} style={{ color: 'var(--faint)' }} /> : null}</td>
                  <td><StatusPill status={r.status} /></td>
                  <td className="break mono small">{r.key}</td>
                  <td className="small muted">{r.detail}</td>
                </tr>
                {open.has(r.key) && r.diff && <tr><td /><td colSpan={3} style={{ background: 'var(--surface-2)' }}><DiffView row={{ files: [r.diff] }} labels={[A, B]} /></td></tr>}
              </Fragment>
            ))}
            {!rows.length && <tr><td colSpan={4} className="muted" style={{ textAlign: 'center', padding: 30 }}>No files match the current filter.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > 2000 && <p className="small muted mt">Showing the first 2,000 of {rows.length} rows. Export CSV for the full list.</p>}
    </>
  );
}

function SimpleResults({ run }) {
  const view = VIEWS[run.kind];
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const s = run.summary;
  const cols = view.cols(run);
  const rows = run.rows.filter((r) => (filter === 'all' || r.status === filter) && (!type || r.type === type) && (!q || view.key(r).toLowerCase().includes(q.toLowerCase())));
  const count = (f) => (f === 'all' ? run.rows.length : run.rows.filter((r) => r.status === f).length);
  const pkg = run.kind === 'compare-package';

  return (
    <>
      <div className="card glow" style={{ padding: 24 }}>
        <div className="score-wrap" style={{ flexWrap: 'wrap' }}>
          {pkg ? <ScoreRing value={s.score} label="Deployed" />
            : <Donut size={140} value={s.total ? Math.round((s.same / s.total) * 100) : 0} label="same" segments={[{ label: 'Same', value: s.same, color: '16A34A' }, { label: 'Changed', value: s.changed, color: 'D97706' }, { label: 'Only in A', value: s.onlyA, color: '2563EB' }, { label: 'Only in B', value: s.onlyB, color: 'CA8A04' }]} />}
          <div className="grow" style={{ minWidth: 300 }}>
            <div className="eyebrow">{pkg ? 'Post-deployment validation' : 'File comparison'}</div>
            <h2>{run.title}</h2>
            <div className="small muted" style={{ marginTop: 6 }}>{fmtDate(run.createdAt)}</div>
            <div className="row wrap mt"><ReportActions run={run} /></div>
          </div>
        </div>
        <div className="grid g4 mt2">
          {pkg ? <>
            <Stat label="Components" value={s.total} icon="layers" />
            <Stat label="Present in org" value={s.present} tone="ok" icon="checkCircle" onClick={() => setFilter('present')} active={filter === 'present'} />
            <Stat label="Missing" value={s.missing} tone="bad" icon="xCircle" onClick={() => setFilter('missing')} active={filter === 'missing'} />
            <Stat label="Could not check" value={s.errors} tone="warn" icon="alert" onClick={() => setFilter('error')} active={filter === 'error'} />
          </> : <>
            <Stat label="Identical entries" value={s.same} tone="ok" icon="check" />
            <Stat label="Changed" value={s.changed} tone="warn" icon="alert" onClick={() => setFilter('changed')} active={filter === 'changed'} />
            <Stat label="Only in A" value={s.onlyA} tone="info" icon="arrowRight" onClick={() => setFilter('onlyA')} active={filter === 'onlyA'} />
            <Stat label="Only in B" value={s.onlyB} tone="gold" icon="arrowLeft" onClick={() => setFilter('onlyB')} active={filter === 'onlyB'} />
          </>}
        </div>
      </div>

      {run.byType && (
        <Card className="mt" title="By metadata type">
          <div className="table-wrap" style={{ maxHeight: 300 }}>
            <table className="t">
              <thead><tr><th>Type</th><th>Present</th><th>Missing</th><th>Note</th></tr></thead>
              <tbody>{run.byType.map((t) => (
                <tr key={t.type} style={{ cursor: 'pointer' }} onClick={() => setType(type === t.type ? '' : t.type)}>
                  <td><b style={{ fontWeight: 500, color: type === t.type ? 'var(--accent)' : undefined }}>{t.type}</b></td>
                  <td>{t.present}</td><td style={{ color: t.missing ? 'var(--bad)' : undefined }}>{t.missing}</td>
                  <td className="small" style={{ color: 'var(--warn)' }}>{t.error || (t.wildcard ? 'wildcard (*)' : '')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="row wrap mt2" style={{ marginBottom: 12 }}>
        <div className="chip-filter grow">
          {view.filters.map(([id, label]) => <button key={id} className={`chip ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{label}<span className="n">{count(id)}</span></button>)}
          {type && <button className="chip on" onClick={() => setType('')}>{type}<Icon name="x" size={12} /></button>}
        </div>
        <div className="search" style={{ width: 300 }}><Icon name="search" size={16} /><input className="input" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead><tr>{cols.map((c) => <th key={c.label}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows.slice(0, 2000).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.label} className={c.cls}>{c.render(r)}</td>)}</tr>)}
            {!rows.length && <tr><td colSpan={cols.length} className="muted" style={{ textAlign: 'center', padding: 30 }}>No rows match the current filter.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > 2000 && <p className="small muted mt">Showing the first 2,000 of {rows.length} rows. Export CSV for the full list.</p>}
    </>
  );
}
