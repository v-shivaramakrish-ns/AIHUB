import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../store.jsx';
import { api, downloadUrl, fmtDate, fmtMin, navigate, openApiPage, orgLabel, slug, useDismiss } from '../lib.js';
import { Button, Donut, DonutLegend, Icon, Overlay } from '../ui.jsx';

const EXCEL = new Set(['testcases', 'uat', 'pd-steps']);
const hex = (c) => (String(c || '').startsWith('#') ? c : `#${c || '64748B'}`);

/** Draws the run's summary card (donut, legend, stats, effort saved) to a PNG. */
async function cardImage(id) {
  const c = await api.get(`/api/runs/${id}/card`);
  const W = 1200;
  const H = 630;
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = cv.getContext('2d');
  const font = (w, s) => `${w} ${s}px 'Segoe UI', Inter, system-ui, sans-serif`;
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0f1629'); bg.addColorStop(1, '#1b1f4a');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W, 0, 10, W, 0, 600);
  glow.addColorStop(0, 'rgba(99,102,241,0.35)'); glow.addColorStop(1, 'rgba(99,102,241,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  g.fillStyle = '#93a4ff'; g.font = font(700, 22); g.fillText('STRATOS', 60, 70);
  g.fillStyle = '#ffffff'; g.font = font(700, 40); g.fillText(String(c.title || '').slice(0, 52), 60, 125);
  g.fillStyle = '#a7b1c8'; g.font = font(500, 22);
  g.fillText([c.headline, fmtDate(c.createdAt)].filter(Boolean).join('  ·  ').slice(0, 90), 60, 162);
  // donut
  const cx = 250; const cy = 380; const r = 140; const lw = 42;
  g.lineWidth = lw; g.strokeStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  const segs = (c.segments || []).filter((s) => s.value > 0);
  const total = segs.reduce((n, s) => n + s.value, 0);
  let a = -Math.PI / 2;
  if (total) for (const s of segs) { const da = (s.value / total) * Math.PI * 2; g.strokeStyle = hex(s.color); g.beginPath(); g.arc(cx, cy, r, a + 0.015, a + da - 0.015); g.stroke(); a += da; }
  else { g.strokeStyle = hex(c.color); g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * (c.score || 0)) / 100); g.stroke(); }
  g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = font(800, 64); g.fillText(`${c.score ?? 0}%`, cx, cy + 16);
  g.fillStyle = '#a7b1c8'; g.font = font(500, 18); g.fillText(String(c.scoreLabel || '').slice(0, 30), cx, cy + 48);
  g.textAlign = 'left';
  // legend + stats
  let y = 255;
  g.font = font(600, 24);
  for (const s of (c.segments || []).slice(0, 6)) {
    g.fillStyle = hex(s.color); g.beginPath(); g.roundRect(480, y - 18, 20, 20, 5); g.fill();
    g.fillStyle = '#e5e9f5'; g.fillText(s.label, 516, y);
    g.textAlign = 'right'; g.fillText(String(s.value ?? 0), 820, y); g.textAlign = 'left';
    y += 44;
  }
  y = 255;
  g.font = font(500, 20);
  for (const [k, v] of (c.stats || []).slice(0, 5)) {
    g.fillStyle = '#8f9bb8'; g.fillText(k, 880, y);
    g.fillStyle = '#fff'; g.font = font(700, 24); g.fillText(String(v).slice(0, 18), 880, y + 30); g.font = font(500, 20);
    y += 70;
  }
  if (c.savings) {
    g.fillStyle = 'rgba(63,214,154,0.14)'; g.beginPath(); g.roundRect(60, 560, W - 120, 46, 12); g.fill();
    g.fillStyle = '#3fd69a'; g.font = font(700, 21);
    g.fillText(`Effort saved ≈ ${c.savings.pct}%  ·  without Stratos ${fmtMin(c.savings.manualMin[0])}–${fmtMin(c.savings.manualMin[1])}, with Stratos ${fmtMin(c.savings.autoMin)}`, 80, 590);
  }
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: `${slug(c.title || c.kind)}.png` });
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Word, PDF, image and CSV export for any saved run. `compact` renders a single icon button (for list rows). */
/** Retrieves the compared components from the org as a zip, like a Workbench or sf retrieve result. */
function RetrieveZip({ run, up }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const orgs = run.kind === 'compare-orgs';
  const get = async (side) => {
    setOpen(false); setBusy(true);
    toast('Retrieving from the org. This can take a minute or two.');
    try {
      await downloadUrl(`/api/runs/${run.id}/retrieve.zip?side=${side}`);
      toast('Metadata zip downloaded', 'ok');
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  if (!orgs) return <Button icon="download" loading={busy} title="Retrieve the components found in the org as a zip, like Workbench" onClick={() => get('source')}>{busy ? 'Retrieving…' : 'Metadata zip'}</Button>;
  return (
    <span className="menu-anchor" ref={ref}>
      <Button icon="download" iconRight="chevDown" loading={busy} title="Retrieve the compared components as a zip, like Workbench" onClick={() => setOpen((v) => !v)}>{busy ? 'Retrieving…' : 'Metadata zip'}</Button>
      {open && (
        <div className={`export-menu ${up ? 'up' : ''}`} style={{ width: 270 }}>
          <div className="small faint" style={{ padding: '6px 10px 4px' }}>Retrieve the compared components from</div>
          <button className="menu-item" onClick={() => get('source')}><Icon name="arrowRight" size={16} />{orgLabel(run.org)} (source)</button>
          <button className="menu-item" onClick={() => get('target')}><Icon name="arrowLeft" size={16} />{orgLabel(run.target)} (target)</button>
          <button className="menu-item" onClick={() => get('both')}><Icon name="layers" size={16} />Both orgs, one zip</button>
        </div>
      )}
    </span>
  );
}

export default function ReportActions({ run, csv = true, compact = false, up = false }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const get = async (kind) => {
    setBusy(kind); setOpen(false);
    try {
      if (kind === 'pdf') {
        const w = await openApiPage(`/api/runs/${run.id}/report.html?print=1`);
        if (!w) throw new Error('Allow pop-ups for this page to save the PDF');
        toast('Report opened. Choose "Save as PDF" in the print dialog.', 'ok');
      } else if (kind === 'png') {
        await cardImage(run.id);
        toast('Summary image downloaded', 'ok');
      } else {
        await downloadUrl(`/api/runs/${run.id}/${{ docx: 'report.docx', xlsx: 'export.xlsx' }[kind] || 'export.csv'}`);
        toast({ docx: 'Word report downloaded', xlsx: 'Excel workbook downloaded' }[kind] || 'CSV downloaded', 'ok');
      }
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); }
  };
  const items = [
    ...(EXCEL.has(run.kind) ? [['xlsx', 'download', 'Excel workbook (.xlsx)']] : []),
    ['docx', 'file', 'Word report (.docx)'],
    ['pdf', 'printer', 'PDF (print to PDF)'],
    ['png', 'image', 'Summary image (.png)'],
    ...(csv ? [['csv', 'download', 'Spreadsheet (.csv)']] : []),
  ];
  const menu = open && (
    <div className={`export-menu ${up ? 'up' : ''}`} onClick={(e) => e.stopPropagation()}>
      {items.map(([k, ic, label]) => <button key={k} className="menu-item" onClick={() => get(k)}><Icon name={ic} size={16} />{label}</button>)}
    </div>
  );
  if (compact) {
    return (
      <span className="menu-anchor" ref={ref} onClick={(e) => e.stopPropagation()}>
        <Button size="sm" variant="ghost" icon="download" title="Export" loading={!!busy} onClick={() => setOpen((v) => !v)} />
        {menu}
      </span>
    );
  }
  return (
    <>
      <Button variant="primary" icon="file" loading={busy === 'docx'} onClick={() => get('docx')}>Word report</Button>
      <span className="menu-anchor" ref={ref}>
        <Button icon="download" iconRight="chevDown" loading={!!busy && busy !== 'docx'} onClick={() => setOpen((v) => !v)}>Export</Button>
        {menu}
      </span>
      {(run.kind === 'compare-orgs' || run.kind === 'compare-package') && <RetrieveZip run={run} up={up} />}
    </>
  );
}

/** Summary of a finished run in a modal: donut, legend, stats, effort saved and every export. */
export function ResultModal({ runId, onClose }) {
  const { toast } = useApp();
  const [c, setC] = useState(null);
  useEffect(() => { api.get(`/api/runs/${runId}/card`).then(setC).catch((e) => { toast(e.message, 'bad'); onClose(); }); }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps
  const tone = c ? hex(c.color) : '#4F6BED';
  const word = !c ? '' : c.score >= 80 ? 'Looking good' : c.score >= 50 ? 'Needs a look' : 'Needs attention';
  return (
    <Overlay center onClose={onClose}>
      <div className="result-modal rm" style={{ '--rm': tone }}>
        <div className="rm-head">
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="rm-chip"><Icon name={c && c.score >= 80 ? 'checkCircle' : 'alert'} size={13} />{c ? `${word} · ${c.score ?? 0}% ${c.scoreLabel || ''}` : 'Loading…'}</span>
              {c && <span className="small muted">{fmtDate(c.createdAt)}</span>}
            </div>
            <h2>{c ? c.title : 'Opening the result…'}</h2>
            {c && c.headline && <p className="muted small" style={{ margin: 0 }}>{c.headline}</p>}
          </div>
          <Button variant="ghost" icon="x" onClick={onClose} title="Close" />
        </div>
        {!c ? <div className="rm-body"><div className="loading-block"><span className="spin" /> <span className="pulse">Loading…</span></div></div> : (
          <>
            <div className="rm-body">
              <div className="rm-hero">
                <Donut segments={c.segments} value={c.score} label={c.scoreLabel} size={190} stroke={20} />
                <div className="legend-col">
                  <DonutLegend segments={c.segments} />
                  {(c.stats || []).length > 0 && (
                    <div className="rm-tiles">
                      {(c.stats || []).map(([k, v]) => <div key={k} className="rm-tile"><div className="k">{k}</div><div className="v">{v}</div></div>)}
                    </div>
                  )}
                </div>
              </div>
              {c.savings && (
                <div className="rm-save">
                  <Donut segments={[{ label: 'saved', value: c.savings.pct, color: 'var(--ok)' }, { label: 'rest', value: 100 - c.savings.pct, color: 'var(--track)' }]} value={c.savings.pct} size={64} stroke={8} />
                  <div className="grow small"><b>Effort saved ≈ {c.savings.pct}%</b><div className="muted">Without Stratos ~{fmtMin(c.savings.manualMin[0])}–{fmtMin(c.savings.manualMin[1])}; with Stratos ~{fmtMin(c.savings.autoMin)} including review.</div></div>
                </div>
              )}
            </div>
            <div className="rm-foot">
              <Button variant="primary" icon="eye" onClick={() => { onClose(); navigate(`/history/${runId}`); }}>Open full result</Button>
              <div className="grow" />
              <ReportActions run={{ id: runId }} up />
            </div>
          </>
        )}
      </div>
    </Overlay>
  );
}

/** "Show result" button that appears once a run has finished. */
export function ShowResult({ runId, label = 'Show result' }) {
  const [open, setOpen] = useState(false);
  if (!runId) return null;
  return (
    <>
      <Button icon="chart" onClick={() => setOpen(true)}>{label}</Button>
      {open && <ResultModal runId={runId} onClose={() => setOpen(false)} />}
    </>
  );
}
