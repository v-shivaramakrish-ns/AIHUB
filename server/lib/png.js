'use strict';
// Dependency-free PNG renderer for report charts: an anti-aliased donut with the percentage in the middle.
const zlib = require('zlib');

const rgb = (hex) => { const h = String(hex).replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; };

// Stroke glyphs on a 1 x 2 box (y down), drawn as round-capped lines.
const GLYPHS = {
  0: [[[0, 0], [1, 0], [1, 2], [0, 2], [0, 0]]],
  1: [[[0.25, 0.35], [0.6, 0], [0.6, 2]]],
  2: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 2], [1, 2]]],
  3: [[[0, 0], [1, 0], [1, 2], [0, 2]], [[0.15, 1], [1, 1]]],
  4: [[[0, 0], [0, 1], [1, 1]], [[1, 0], [1, 2]]],
  5: [[[1, 0], [0, 0], [0, 1], [1, 1], [1, 2], [0, 2]]],
  6: [[[1, 0], [0, 0], [0, 2], [1, 2], [1, 1], [0, 1]]],
  7: [[[0, 0], [1, 0], [1, 2]]],
  8: [[[0, 0], [1, 0], [1, 2], [0, 2], [0, 0]], [[0, 1], [1, 1]]],
  9: [[[1, 1], [0, 1], [0, 0], [1, 0], [1, 2], [0, 2]]],
  '%': [[[0, 0], [0.32, 0], [0.32, 0.55], [0, 0.55], [0, 0]], [[0.68, 1.45], [1, 1.45], [1, 2], [0.68, 2], [0.68, 1.45]], [[1, 0.05], [0, 1.95]]],
};

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function encode(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * donut({ value, segments: [{ value, color }], size, text, color })
 * Without segments, draws `value`% in `color` over a light track.
 */
function donut({ value = 0, segments, size = 280, text, color = '#2f4db8', track = '#E6E9EF', textColor = '#1F2A44' } = {}) {
  const segs = (segments && segments.some((s) => s.value > 0) ? segments.filter((s) => s.value > 0) : [{ value: Math.max(0, Math.min(100, value)), color }, { value: Math.max(0, 100 - value), color: track }]);
  const total = segs.reduce((n, s) => n + s.value, 0) || 1;
  let acc = 0;
  const stops = segs.map((s) => { const from = acc; acc += s.value / total; return { from, to: acc, c: rgb(s.color) }; });
  const trackRgb = rgb(track);
  const ink = rgb(textColor);
  const px = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const R = size / 2 - 4;
  const r = R * 0.72;
  const label = String(text ?? `${Math.round(value)}%`);
  const gh = size * 0.2;
  const gw = gh * 0.5;
  const gap = gw * 0.42;
  const widths = [...label].map((ch) => (ch === '1' ? gw * 0.75 : gw));
  const totalW = widths.reduce((n, x) => n + x, 0) + gap * (label.length - 1);
  const strokes = [];
  let x0 = cx - totalW / 2;
  [...label].forEach((ch, i) => {
    for (const line of GLYPHS[ch] || []) for (let k = 0; k < line.length - 1; k++) strokes.push([x0 + line[k][0] * widths[i], cx - gh / 2 + line[k][1] * (gh / 2), x0 + line[k + 1][0] * widths[i], cx - gh / 2 + line[k + 1][1] * (gh / 2)]);
    x0 += widths[i] + gap;
  });
  const sw = gh * 0.075;
  const box = { x1: cx - totalW / 2 - sw - 2, x2: cx + totalW / 2 + sw + 2, y1: cx - gh / 2 - sw - 2, y2: cx + gh / 2 + sw + 2 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cx;
      const d = Math.hypot(dx, dy);
      const o = (y * size + x) * 4;
      const cover = Math.max(0, Math.min(1, R - d + 0.5)) * Math.max(0, Math.min(1, d - r + 0.5));
      if (cover > 0) {
        const ang = (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1;
        const st = stops.find((s) => ang >= s.from && ang < s.to) || stops[stops.length - 1];
        const c = st ? st.c : trackRgb;
        px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = Math.round(cover * 255);
      }
      if (x >= box.x1 && x <= box.x2 && y >= box.y1 && y <= box.y2) {
        let md = Infinity;
        for (const s of strokes) { const sd = segDist(x + 0.5, y + 0.5, s[0], s[1], s[2], s[3]); if (sd < md) md = sd; }
        const a = Math.max(0, Math.min(1, sw - md + 0.5));
        if (a > 0) { px[o] = ink[0]; px[o + 1] = ink[1]; px[o + 2] = ink[2]; px[o + 3] = Math.max(px[o + 3], Math.round(a * 255)); }
      }
    }
  }
  return encode(size, size, px);
}

module.exports = { donut };
