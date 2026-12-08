'use strict';
// Same builder API as docx.js, rendered as a standalone printable HTML page (used for PDF via the browser).
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hex = (c) => `#${String(c || '1F2A37').replace('#', '')}`;

function runHtml(r) {
  const o = typeof r === 'string' || typeof r === 'number' ? { text: r } : r || {};
  const style = [o.bold && 'font-weight:700', o.italic && 'font-style:italic', o.color && `color:${hex(o.color)}`, o.mono && 'font-family:Consolas,monospace'].filter(Boolean).join(';');
  const text = esc(o.text ?? '').replace(/\n/g, '<br>');
  return style ? `<span style="${style}">${text}</span>` : text;
}
const content = (c) => (Array.isArray(c) ? c : [c]).map(runHtml).join('');

function donutSvg({ score = 0, segments, color = '#2f4db8', text }) {
  const R = 54;
  const C = 2 * Math.PI * R;
  const segs = segments && segments.some((s) => s.value > 0) ? segments.filter((s) => s.value > 0) : [{ value: score, color }, { value: 100 - score, color: '#E6E9EF' }];
  const total = segs.reduce((n, s) => n + s.value, 0) || 1;
  let off = 0;
  const arcs = segs.map((s) => {
    const len = (s.value / total) * C;
    const el = `<circle cx="64" cy="64" r="${R}" fill="none" stroke="${hex(s.color)}" stroke-width="16" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 64 64)"/>`;
    off += len;
    return el;
  }).join('');
  return `<svg width="150" height="150" viewBox="0 0 128 128"><circle cx="64" cy="64" r="${R}" fill="none" stroke="#E6E9EF" stroke-width="16"/>${arcs}<text x="64" y="71" text-anchor="middle" font-size="22" font-weight="800" fill="#1F2A44" font-family="Segoe UI, sans-serif">${esc(text ?? `${Math.round(score)}%`)}</text></svg>`;
}

function create({ title, subtitle, card } = {}) {
  const body = [];
  const api = {
    title(text, sub) { body.push(`<header><h1>${esc(text)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</header>`); return api; },
    heading(text, level = 1) { body.push(`<h${level + 1}>${esc(text)}</h${level + 1}>`); return api; },
    paragraph(c) { body.push(`<p>${content(c)}</p>`); return api; },
    bullets(items) { body.push(`<ul>${items.map((i) => `<li>${content(i)}</li>`).join('')}</ul>`); return api; },
    kv(pairs) { body.push(`<table class="kv">${pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${content(v)}</td></tr>`).join('')}</table>`); return api; },
    table(columns, rows) {
      body.push(`<table><thead><tr>${columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${columns.map((c) => {
        const fill = c.fill && c.fill(r);
        return `<td${fill ? ` style="background:${hex(fill)}"` : ''}>${content(c.get(r))}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table>`);
      return api;
    },
    image() { return api; },
    card(c) {
      if (!c) return api;
      const legend = (c.segments || []).filter((s) => s.value > 0).map((s) => `<span class="lg"><i style="background:${hex(s.color)}"></i>${esc(s.label)} <b>${esc(s.value)}</b></span>`).join('');
      const stats = (c.stats || []).map(([k, v]) => `<div class="st"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('');
      body.push(`<section class="card">${donutSvg(c)}<div class="side"><div class="hl">${esc(c.headline || '')}</div>${c.scoreLabel ? `<div class="sl" style="color:${hex(c.color)}">${esc(`${c.score}% ${c.scoreLabel}`)}</div>` : ''}<div class="legend">${legend}</div><div class="stats">${stats}</div></div></section>`);
      return api;
    },
    pageBreak() { body.push('<div style="page-break-after:always"></div>'); return api; },
    toHtml({ print } = {}) {
      return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title || 'Stratos report')}</title><style>
body{font-family:'Segoe UI',Inter,system-ui,sans-serif;color:#0f172a;margin:0;background:#f4f6fa;font-size:13.5px}
.wrap{max-width:1040px;margin:0 auto;padding:32px}
header{background:linear-gradient(120deg,#312e81,#2563eb 55%,#0891b2);color:#fff;border-radius:16px;padding:26px 30px;margin-bottom:18px}
header h1{margin:0 0 6px;font-size:24px} header p{margin:0;opacity:.85}
h2{font-size:17px;margin:26px 0 10px;color:#2f4db8;border-bottom:1px solid #d3d8e2;padding-bottom:4px} h3{font-size:14.5px;margin:18px 0 8px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #d9dde5;font-size:12.5px;margin-bottom:10px}
th{background:#2f4db8;color:#fff;text-align:left;padding:7px 10px;font-weight:600} td{padding:7px 10px;border-top:1px solid #e4e7ec;vertical-align:top}
tbody tr:nth-child(even) td{background:#f8f9fb}
table.kv th{background:#f3f5f9;color:#1f2a44;width:28%} 
.card{display:flex;gap:24px;align-items:center;background:#fff;border:1px solid #d9dde5;border-radius:16px;padding:18px 22px;margin:10px 0 18px;box-shadow:0 4px 14px -6px rgba(15,23,42,.15)}
.card .side{flex:1}.card .hl{font-size:16px;font-weight:700}.card .sl{font-weight:700;margin-top:2px}
.legend{display:flex;flex-wrap:wrap;gap:8px 16px;margin:10px 0}.lg{display:inline-flex;align-items:center;gap:6px;font-size:12.5px}.lg i{width:10px;height:10px;border-radius:3px;display:inline-block}
.stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}.st{border:1px solid #e4e7ec;border-radius:10px;padding:8px 10px}.st b{display:block;font-size:16px}.st span{font-size:11.5px;color:#5b6475}
ul{margin:4px 0 10px;padding-left:18px} footer{margin-top:28px;color:#94a3b8;font-size:12px;text-align:center}
@media print{body{background:#fff}.wrap{padding:0}header,th,.lg i,td{-webkit-print-color-adjust:exact;print-color-adjust:exact}tr,.card{page-break-inside:avoid}}
</style></head><body><div class="wrap">${body.join('')}<footer>Generated by Stratos · ${esc(new Date().toLocaleString())}</footer></div>${print ? '<script>window.addEventListener("load",()=>setTimeout(()=>print(),400))</script>' : ''}</body></html>`;
    },
    toBuffer(opts) { return Buffer.from(api.toHtml(opts), 'utf8'); },
  };
  if (title) api.title(title, subtitle);
  if (card) api.card(card);
  return api;
}

module.exports = { create };
