import { useMemo, useState } from 'react';
import '../pages/tools.css';

const MAX_CELLS = 4_000_000;

/** Line diff: common start and end are trimmed, the middle is compared with an LCS table. Returns [{ t: '=', '-', '+', a, b }]. */
export function lineDiff(oldText, newText) {
  const a = String(oldText || '').replace(/\r\n/g, '\n').split('\n');
  const b = String(newText || '').replace(/\r\n/g, '\n').split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  const out = [];
  for (let i = 0; i < start; i++) out.push({ t: '=', a: i, b: i });
  const n = endA - start;
  const m = endB - start;
  if (n * m > MAX_CELLS) {
    for (let i = 0; i < n; i++) out.push({ t: '-', a: start + i });
    for (let j = 0; j < m; j++) out.push({ t: '+', b: start + j });
  } else {
    const w = m + 1;
    const T = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i * w + j] = a[start + i] === b[start + j] ? T[(i + 1) * w + j + 1] + 1 : Math.max(T[(i + 1) * w + j], T[i * w + j + 1]);
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[start + i] === b[start + j]) { out.push({ t: '=', a: start + i, b: start + j }); i += 1; j += 1; } else if (T[(i + 1) * w + j] >= T[i * w + j + 1]) { out.push({ t: '-', a: start + i }); i += 1; } else { out.push({ t: '+', b: start + j }); j += 1; }
    }
    for (; i < n; i++) out.push({ t: '-', a: start + i });
    for (; j < m; j++) out.push({ t: '+', b: start + j });
  }
  for (let k = 0; k < a.length - endA; k++) out.push({ t: '=', a: endA + k, b: endB + k });
  return { ops: out, a, b };
}

/** Pairs removed and added lines side by side, so a changed line sits next to its new version. */
function rowsOf(ops) {
  const rows = [];
  let dels = [];
  let adds = [];
  const flush = () => {
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push({ t: 'chg', a: dels[k], b: adds[k] });
    dels = []; adds = [];
  };
  for (const o of ops) {
    if (o.t === '-') dels.push(o.a);
    else if (o.t === '+') adds.push(o.b);
    else { flush(); rows.push({ t: 'eq', a: o.a, b: o.b }); }
  }
  flush();
  return rows;
}

/** Old on the left, new on the right. Unchanged runs longer than the context fold away. */
export default function CodeDiff({ before, after, context = 3, labels = ['Before', 'After'] }) {
  const [open, setOpen] = useState(false);
  const { rows, a, b, added, removed } = useMemo(() => {
    const d = lineDiff(before, after);
    return { rows: rowsOf(d.ops), a: d.a, b: d.b, added: d.ops.filter((o) => o.t === '+').length, removed: d.ops.filter((o) => o.t === '-').length };
  }, [before, after]);
  const shown = useMemo(() => {
    if (open) return rows.map((r) => ({ ...r }));
    const near = new Set();
    rows.forEach((r, i) => { if (r.t === 'chg') for (let k = Math.max(0, i - context); k <= Math.min(rows.length - 1, i + context); k++) near.add(k); });
    const out = [];
    let skipped = 0;
    rows.forEach((r, i) => {
      if (near.has(i)) { if (skipped) { out.push({ t: 'gap', n: skipped }); skipped = 0; } out.push(r); } else skipped += 1;
    });
    if (skipped) out.push({ t: 'gap', n: skipped });
    return out;
  }, [rows, open, context]);
  if (!added && !removed) return <div className="small muted">No changes.</div>;
  return (
    <div className="sbs">
      <div className="sbs-head"><span>{labels[0]} <b className="bad-t">−{removed}</b></span><span>{labels[1]} <b className="ok-t">+{added}</b></span></div>
      <div className="sbs-body">
        {shown.map((r, i) => (r.t === 'gap'
          ? <button key={i} type="button" className="sbs-gap" onClick={() => setOpen(true)}>… {r.n} unchanged line{r.n === 1 ? '' : 's'} · show all</button>
          : (
            <div key={i} className={`sbs-row ${r.t}`}>
              <span className={`n ${r.t === 'chg' && r.a != null ? 'del' : ''}`}>{r.a != null ? r.a + 1 : ''}</span>
              <span className={`c ${r.t === 'chg' && r.a != null ? 'del' : ''} ${r.a == null ? 'none' : ''}`}>{r.a != null ? a[r.a] : ''}</span>
              <span className={`n ${r.t === 'chg' && r.b != null ? 'add' : ''}`}>{r.b != null ? r.b + 1 : ''}</span>
              <span className={`c ${r.t === 'chg' && r.b != null ? 'add' : ''} ${r.b == null ? 'none' : ''}`}>{r.b != null ? b[r.b] : ''}</span>
            </div>
          )))}
      </div>
    </div>
  );
}
