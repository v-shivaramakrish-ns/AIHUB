'use strict';
// Dependency-free PDF text reader. Turns a text-based PDF into the same block list the Word reader produces
// (headings, paragraphs, list items, tables) so the readiness, post-deployment steps, sizing and compare tools can use it.
// Scanned (image only) and password-protected PDFs cannot be read, and say so clearly.
const zlib = require('zlib');

// ---------- low-level PDF syntax ----------

class Name { constructor(n) { this.n = n; } }
class Str { constructor(s) { this.s = s; } }
class Ref { constructor(n) { this.n = n; } }
class Kw { constructor(k) { this.k = k; } }

const isWs = (c) => c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\0';
const isDelim = (c) => c === '(' || c === ')' || c === '<' || c === '>' || c === '[' || c === ']' || c === '{' || c === '}' || c === '/' || c === '%';
const isDict = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === null;
const nameOf = (v) => (v instanceof Name ? v.n : '');
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const REF = /\s+(\d+)\s+R(?![^\s[\]<>/()%])/y;

function skipWs(s, i) {
  for (;;) {
    const c = s[i];
    if (c === '%') { while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; } else if (c !== undefined && isWs(c)) i++; else return i;
  }
}

function readLiteral(s, i) {
  let j = i + 1;
  let depth = 1;
  let out = '';
  while (j < s.length) {
    const c = s[j];
    if (c === '\\') {
      const n = s[j + 1];
      j += 2;
      if (n === 'n') out += '\n';
      else if (n === 'r') out += '\r';
      else if (n === 't') out += '\t';
      else if (n === 'b') out += '\b';
      else if (n === 'f') out += '\f';
      else if (n === '\r') { if (s[j] === '\n') j++; } else if (n === '\n') { /* line continuation */ } else if (n >= '0' && n <= '7') {
        let oct = n;
        for (let k = 0; k < 2 && s[j] >= '0' && s[j] <= '7'; k++) oct += s[j++];
        out += String.fromCharCode(parseInt(oct, 8) & 255);
      } else if (n !== undefined) out += n;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (!depth) { j++; break; } }
    out += c;
    j++;
  }
  return { v: new Str(out), i: j };
}

function readValue(s, i, depth = 0) {
  i = skipWs(s, i);
  if (i >= s.length || depth > 60) return null;
  const c = s[i];
  if (c === '/') {
    let j = i + 1;
    while (j < s.length && !isWs(s[j]) && !isDelim(s[j])) j++;
    return { v: new Name(s.slice(i + 1, j).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))), i: j };
  }
  if (c === '(') return readLiteral(s, i);
  if (c === '<') {
    if (s[i + 1] === '<') {
      const d = Object.create(null);
      let j = i + 2;
      for (;;) {
        j = skipWs(s, j);
        if (j >= s.length) break;
        if (s[j] === '>' && s[j + 1] === '>') { j += 2; break; }
        const k = readValue(s, j, depth + 1);
        if (!k) break;
        j = k.i;
        if (!(k.v instanceof Name)) continue;
        const v = readValue(s, j, depth + 1);
        if (!v) break;
        j = v.i;
        d[k.v.n] = v.v;
      }
      return { v: d, i: j };
    }
    const e = s.indexOf('>', i);
    let hex = s.slice(i + 1, e < 0 ? s.length : e).replace(/[^0-9a-fA-F]/g, '');
    if (hex.length % 2) hex += '0';
    let out = '';
    for (let k = 0; k < hex.length; k += 2) out += String.fromCharCode(parseInt(hex.slice(k, k + 2), 16));
    return { v: new Str(out), i: e < 0 ? s.length : e + 1 };
  }
  if (c === '[') {
    const arr = [];
    let j = i + 1;
    for (;;) {
      j = skipWs(s, j);
      if (j >= s.length) break;
      if (s[j] === ']') { j++; break; }
      const x = readValue(s, j, depth + 1);
      if (!x) break;
      arr.push(x.v);
      j = x.i;
    }
    return { v: arr, i: j };
  }
  if (c === ']' || c === '>' || c === '{' || c === '}' || c === ')') return { v: new Kw(c), i: i + 1 };
  let j = i;
  while (j < s.length && !isWs(s[j]) && !isDelim(s[j])) j++;
  if (j === i) j = i + 1;
  const tok = s.slice(i, j);
  if (NUM.test(tok)) {
    const n = parseFloat(tok);
    if (/^\d+$/.test(tok)) {
      REF.lastIndex = j;
      const m = REF.exec(s);
      if (m) return { v: new Ref(n), i: REF.lastIndex };
    }
    return { v: n, i: j };
  }
  if (tok === 'true') return { v: true, i: j };
  if (tok === 'false') return { v: false, i: j };
  if (tok === 'null') return { v: null, i: j };
  return { v: new Kw(tok), i: j };
}

// ---------- stream filters ----------

function inflate(data) {
  const tries = [
    () => zlib.inflateSync(data),
    () => zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }),
    () => zlib.inflateRawSync(data.subarray(2), { finishFlush: zlib.constants.Z_SYNC_FLUSH }),
  ];
  for (const t of tries) { try { return t(); } catch { /* try the next way */ } }
  return null;
}

function pngPredictor(data, cols, colors, bpc) {
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const row = Math.ceil((cols * colors * bpc) / 8);
  const n = Math.floor(data.length / (row + 1));
  const out = Buffer.alloc(n * row);
  for (let r = 0; r < n; r++) {
    const ft = data[r * (row + 1)];
    for (let i = 0; i < row; i++) {
      const x = data[r * (row + 1) + 1 + i];
      const a = i >= bpp ? out[r * row + i - bpp] : 0;
      const b = r > 0 ? out[(r - 1) * row + i] : 0;
      const c = r > 0 && i >= bpp ? out[(r - 1) * row + i - bpp] : 0;
      let v = x;
      if (ft === 1) v = x + a;
      else if (ft === 2) v = x + b;
      else if (ft === 3) v = x + ((a + b) >> 1);
      else if (ft === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a);
        const pb = Math.abs(pp - b);
        const pc = Math.abs(pp - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      out[r * row + i] = v & 255;
    }
  }
  return out;
}

function ascii85(str) {
  let s = str.replace(/\s+/g, '');
  if (s.startsWith('<~')) s = s.slice(2);
  const end = s.indexOf('~>');
  if (end >= 0) s = s.slice(0, end);
  const out = [];
  let grp = [];
  const flush = (keep) => {
    const pad = 5 - grp.length;
    while (grp.length < 5) grp.push(84);
    let v = 0;
    for (const g of grp) v = v * 85 + g;
    const bytes = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...bytes.slice(0, keep === undefined ? 4 : 4 - pad));
    grp = [];
  };
  for (const ch of s) {
    if (ch === 'z' && !grp.length) { out.push(0, 0, 0, 0); continue; }
    const code = ch.charCodeAt(0) - 33;
    if (code < 0 || code > 84) continue;
    grp.push(code);
    if (grp.length === 5) flush();
  }
  if (grp.length > 1) flush(true);
  return Buffer.from(out);
}

// ---------- document structure ----------

function openPdf(buf) {
  const s = buf.toString('latin1');
  if (!s.slice(0, 1024).includes('%PDF-')) throw new Error('This file is not a valid PDF.');
  const objs = new Map();
  const trailers = [];
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    let r;
    try { r = readValue(s, re.lastIndex); } catch { r = null; }
    if (!r) continue;
    const entry = { v: r.v, start: -1, end: -1, dec: undefined };
    const j = skipWs(s, r.i);
    if (isDict(r.v) && s.startsWith('stream', j)) {
      let start = j + 6;
      if (s[start] === '\r' && s[start + 1] === '\n') start += 2;
      else if (s[start] === '\n' || s[start] === '\r') start += 1;
      let end = -1;
      const len = typeof r.v.Length === 'number' ? r.v.Length : -1;
      if (len >= 0 && s.startsWith('endstream', skipWs(s, start + len))) end = start + len;
      if (end < 0) {
        end = s.indexOf('endstream', start);
        if (end < 0) end = s.length;
        else { if (s[end - 1] === '\n') end--; if (s[end - 1] === '\r') end--; }
      }
      entry.start = start;
      entry.end = end;
      re.lastIndex = Math.max(re.lastIndex, end);
    }
    objs.set(Number(m[1]), entry);
  }
  for (const t of s.matchAll(/trailer\s*(?=<<)/g)) {
    try { const r = readValue(s, t.index + t[0].length); if (r && isDict(r.v)) trailers.push(r.v); } catch { /* ignore */ }
  }
  const doc = { s, buf, objs, trailers };
  doc.val = (v) => {
    for (let n = 0; v instanceof Ref && n < 16; n++) { const e = objs.get(v.n); v = e ? e.v : null; }
    return v instanceof Ref ? null : v;
  };
  doc.entry = (v) => {
    let e = null;
    for (let n = 0; v instanceof Ref && n < 16; n++) { e = objs.get(v.n) || null; v = e ? e.v : null; }
    return e;
  };
  doc.bytes = (e) => {
    if (!e || e.start < 0) return null;
    if (e.dec !== undefined) return e.dec;
    e.dec = null;
    try { e.dec = decodeStream(doc, e); } catch { e.dec = null; }
    return e.dec;
  };
  doc.text = (v) => { const b = doc.bytes(doc.entry(v)); return b ? b.toString('latin1') : ''; };

  // Objects packed inside object streams (PDF 1.5+).
  for (const [, e] of [...objs]) {
    if (!isDict(e.v) || nameOf(e.v.Type) !== 'ObjStm' || e.start < 0) continue;
    const data = doc.bytes(e);
    if (!data) continue;
    const text = data.toString('latin1');
    const n = doc.val(e.v.N);
    const first = doc.val(e.v.First);
    if (typeof n !== 'number' || typeof first !== 'number') continue;
    const nums = (text.slice(0, first).match(/\d+/g) || []).map(Number);
    for (let k = 0; k < n && k * 2 + 1 < nums.length; k++) {
      const num = nums[k * 2];
      if (objs.has(num)) continue;
      try { const r = readValue(text, first + nums[k * 2 + 1]); if (r) objs.set(num, { v: r.v, start: -1, end: -1 }); } catch { /* skip */ }
    }
  }
  for (const [, e] of objs) if (isDict(e.v) && nameOf(e.v.Type) === 'XRef') trailers.push(e.v);
  if (trailers.some((t) => t.Encrypt !== undefined)) throw new Error('This PDF is password protected. Remove the protection (or print it to a new PDF) and upload it again.');
  return doc;
}

function decodeStream(doc, e) {
  const d = e.v;
  let data = doc.buf.subarray(e.start, e.end);
  let filters = doc.val(d.Filter !== undefined ? d.Filter : d.F);
  filters = filters == null ? [] : Array.isArray(filters) ? filters : [filters];
  let parms = doc.val(d.DecodeParms !== undefined ? d.DecodeParms : d.DP);
  parms = parms == null ? [] : Array.isArray(parms) ? parms : [parms];
  for (let i = 0; i < filters.length; i++) {
    const f = nameOf(doc.val(filters[i]));
    const p = doc.val(parms[i]);
    if (f === 'FlateDecode' || f === 'Fl') {
      data = inflate(data);
      if (!data) return null;
      if (isDict(p)) {
        const pred = doc.val(p.Predictor);
        if (typeof pred === 'number' && pred >= 10) data = pngPredictor(data, doc.val(p.Columns) || 1, doc.val(p.Colors) || 1, doc.val(p.BitsPerComponent) || 8);
      }
    } else if (f === 'ASCIIHexDecode' || f === 'AHx') {
      const hex = data.toString('latin1').replace(/>.*$/s, '').replace(/[^0-9a-fA-F]/g, '');
      data = Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex');
    } else if (f === 'ASCII85Decode' || f === 'A85') data = ascii85(data.toString('latin1'));
    else if (f === 'Crypt') continue;
    else return null; // images (DCT, JPX, CCITT) and LZW are not text
  }
  return data;
}

function collectPages(doc) {
  const pages = [];
  const seen = new Set();
  const walk = (node, inherited, depth) => {
    node = doc.val(node);
    if (!isDict(node) || depth > 40 || seen.has(node)) return;
    seen.add(node);
    const resources = node.Resources !== undefined ? node.Resources : inherited;
    if (nameOf(node.Type) === 'Pages' || node.Kids !== undefined) {
      const kids = doc.val(node.Kids);
      for (const k of Array.isArray(kids) ? kids : []) walk(k, resources, depth + 1);
    } else pages.push({ node, resources });
  };
  let rootRef;
  for (const t of doc.trailers) if (t.Root !== undefined) rootRef = t.Root;
  const catalog = doc.val(rootRef);
  if (isDict(catalog)) walk(catalog.Pages, null, 0);
  if (!pages.length) {
    const found = [...doc.objs.entries()].filter(([, e]) => isDict(e.v) && nameOf(e.v.Type) === 'Page').sort((a, b) => a[0] - b[0]);
    for (const [, e] of found) pages.push({ node: e.v, resources: e.v.Resources });
  }
  return pages;
}

// ---------- fonts ----------

const CP1252 = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' };
const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const GLYPHS = {
  space: ' ', nbspace: ' ', nonbreakingspace: ' ', bullet: '•', hyphen: '-', minus: '−', endash: '–', emdash: '—', quoteleft: '‘', quoteright: '’', quotedblleft: '“', quotedblright: '”',
  quotesingle: "'", quotedbl: '"', period: '.', comma: ',', colon: ':', semicolon: ';', slash: '/', backslash: '\\', underscore: '_', ampersand: '&', at: '@', numbersign: '#', percent: '%',
  asterisk: '*', plus: '+', equal: '=', less: '<', greater: '>', question: '?', exclam: '!', parenleft: '(', parenright: ')', bracketleft: '[', bracketright: ']', braceleft: '{', braceright: '}',
  dollar: '$', ellipsis: '…', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', copyright: '©', registered: '®', trademark: '™', degree: '°', arrowright: '→', checkmark: '✓', asciitilde: '~',
  asciicircum: '^', bar: '|', grave: '`', circumflex: 'ˆ', tilde: '˜', section: '§', paragraph: '¶', multiply: '×', divide: '÷', plusminus: '±', Euro: '€', sterling: '£', yen: '¥', cent: '¢',
};
DIGITS.forEach((w, i) => { GLYPHS[w] = String(i); });

function glyphChar(name) {
  if (GLYPHS[name] !== undefined) return GLYPHS[name];
  if (name.length === 1) return name;
  let m = /^uni([0-9A-Fa-f]{4})/.exec(name) || /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  return '';
}

function hexUnits(h) {
  if (h.length <= 2) return String.fromCharCode(parseInt(h || '0', 16));
  let out = '';
  for (let i = 0; i + 4 <= h.length; i += 4) out += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
  return out;
}

function parseCMap(text) {
  const map = new Map();
  const ranges = [];
  let bytes = 0;
  for (const sec of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) {
    for (const r of sec[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) bytes = Math.max(bytes, Math.ceil(r[1].length / 2));
  }
  for (const sec of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const r of sec[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) map.set(parseInt(r[1], 16), hexUnits(r[2]));
  }
  for (const sec of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const r of sec[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(\[[^\]]*\]|<[0-9A-Fa-f]*>)/g)) {
      const lo = parseInt(r[1], 16);
      const hi = parseInt(r[2], 16);
      if (r[3][0] === '[') {
        const list = [...r[3].matchAll(/<([0-9A-Fa-f]*)>/g)].map((x) => hexUnits(x[1]));
        list.forEach((u, k) => { if (lo + k <= hi) map.set(lo + k, u); });
      } else ranges.push({ lo, hi, dst: hexUnits(r[3].slice(1, -1)) });
    }
  }
  return { map, ranges, bytes };
}

function cmapLookup(cm, code) {
  const u = cm.map.get(code);
  if (u !== undefined) return u;
  for (const r of cm.ranges) {
    if (code >= r.lo && code <= r.hi) {
      if (!r.dst) return '';
      return r.dst.slice(0, -1) + String.fromCharCode(r.dst.charCodeAt(r.dst.length - 1) + (code - r.lo));
    }
  }
  return undefined;
}

function makeFont(doc, fobj) {
  const f = doc.val(fobj);
  if (!isDict(f)) return DEFAULT_FONT;
  const base = nameOf(doc.val(f.BaseFont));
  const subtype = nameOf(doc.val(f.Subtype));
  const type0 = subtype === 'Type0';
  const df = type0 ? doc.val((doc.val(f.DescendantFonts) || [])[0]) : f;
  const desc = doc.val(df && df.FontDescriptor);
  const weight = isDict(desc) ? doc.val(desc.FontWeight) : 0;
  const bold = /bold|black|heavy|semibold|demibold/i.test(base) || (typeof weight === 'number' && weight >= 600);
  const cmap = f.ToUnicode !== undefined ? parseCMap(doc.text(f.ToUnicode)) : null;
  const font = { bold, type0, cmap, bytes: 1, undecodable: false, widthOf: () => 500, enc: null, ucs2: false };

  if (type0) {
    font.bytes = cmap && cmap.bytes ? cmap.bytes : 2;
    const dw = typeof doc.val(df && df.DW) === 'number' ? doc.val(df.DW) : 1000;
    const wmap = new Map();
    const w = doc.val(df && df.W);
    if (Array.isArray(w)) {
      for (let i = 0; i < w.length;) {
        const c1 = doc.val(w[i]);
        const nxt = doc.val(w[i + 1]);
        if (Array.isArray(nxt)) { nxt.forEach((x, k) => wmap.set(c1 + k, doc.val(x))); i += 2; } else {
          const wv = doc.val(w[i + 2]);
          for (let c = c1; c <= nxt && c - c1 < 70000; c++) wmap.set(c, wv);
          i += 3;
        }
      }
    }
    font.widthOf = (code) => (wmap.has(code) ? wmap.get(code) : dw);
    const enc = doc.val(f.Encoding);
    const encName = enc instanceof Name ? enc.n : '';
    if (!cmap) { if (/^Uni.*(UCS2|UTF16)/i.test(encName)) font.ucs2 = true; else font.undecodable = true; }
    return font;
  }

  // simple fonts: encoding table, then widths
  const table = [];
  for (let c = 0; c < 256; c++) table[c] = c >= 0x80 && c <= 0x9f ? CP1252[c] || '' : String.fromCharCode(c);
  const enc = doc.val(f.Encoding);
  if (isDict(enc)) {
    const diff = doc.val(enc.Differences);
    if (Array.isArray(diff)) {
      let code = 0;
      for (const d of diff) {
        const v = doc.val(d);
        if (typeof v === 'number') code = v;
        else if (v instanceof Name) { const ch = glyphChar(v.n); if (ch !== '' || GLYPHS[v.n] !== undefined) table[code] = ch; code++; }
      }
    }
  }
  font.enc = table;
  const first = doc.val(f.FirstChar);
  const ws = doc.val(f.Widths);
  const missing = isDict(desc) && typeof doc.val(desc.MissingWidth) === 'number' ? doc.val(desc.MissingWidth) : 500;
  font.widthOf = (code) => {
    if (Array.isArray(ws) && typeof first === 'number') { const w = doc.val(ws[code - first]); if (typeof w === 'number') return w; }
    return code === 32 ? 278 : missing;
  };
  return font;
}

const DEFAULT_FONT = { bold: false, type0: false, cmap: null, bytes: 1, undecodable: false, widthOf: (c) => (c === 32 ? 278 : 500), enc: Array.from({ length: 256 }, (_, c) => String.fromCharCode(c)), ucs2: false };

function readCodes(font, str) {
  const out = [];
  if (font.type0) {
    const n = font.bytes;
    for (let i = 0; i + n <= str.length; i += n) {
      let code = 0;
      for (let k = 0; k < n; k++) code = code * 256 + str.charCodeAt(i + k);
      let u = font.cmap ? cmapLookup(font.cmap, code) : undefined;
      if (u === undefined) u = font.ucs2 ? String.fromCharCode(code) : '';
      out.push({ u, w: font.widthOf(code), space: false });
    }
    return out;
  }
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i) & 255;
    let u = font.cmap ? cmapLookup(font.cmap, code) : undefined;
    if (u === undefined) u = font.enc ? font.enc[code] : String.fromCharCode(code);
    out.push({ u, w: font.widthOf(code), space: code === 32 });
  }
  return out;
}

// ---------- content stream interpreter ----------

const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const IDENT = [1, 0, 0, 1, 0, 0];

function runContent(doc, data, resources, ctx, depth) {
  const res = doc.val(resources);
  const fonts = isDict(res) ? doc.val(res.Font) : null;
  const xobjs = isDict(res) ? doc.val(res.XObject) : null;
  let st = ctx.st;
  const stack = [];
  const fontFor = (name) => {
    if (!isDict(fonts)) return DEFAULT_FONT;
    const ref = fonts[name];
    const dict = doc.val(ref);
    if (!isDict(dict)) return DEFAULT_FONT;
    let f = ctx.fonts.get(dict);
    if (!f) { f = makeFont(doc, ref); ctx.fonts.set(dict, f); }
    return f;
  };
  const show = (str) => {
    const font = st.font;
    const codes = readCodes(font, str);
    if (!codes.length) return;
    const m0 = mul(st.tm, st.ctm);
    let adv = 0;
    let text = '';
    for (const c of codes) {
      text += c.u;
      adv += ((c.w / 1000) * st.fs + st.tc + (c.space ? st.tw : 0)) * st.tz;
    }
    const size = st.fs * Math.hypot(m0[0], m0[1]);
    st.tm = mul([1, 0, 0, 1, adv, 0], st.tm);
    const m1 = mul(st.tm, st.ctm);
    if (font.undecodable) ctx.undecodable += codes.length;
    else if (text.trim() && size > 0.5 && Math.abs(m0[1]) <= 0.3 * Math.abs(m0[0])) ctx.items.push({ x0: m0[4], x1: m1[4], y: m0[5], size, text, bold: font.bold });
  };
  const nextLine = (tx, ty) => { st.tlm = mul([1, 0, 0, 1, tx, ty], st.tlm); st.tm = st.tlm; };
  let i = 0;
  let args = [];
  const s = data;
  for (let guard = 0; guard < 4000000; guard++) {
    const r = readValue(s, i);
    if (!r) break;
    i = r.i;
    if (!(r.v instanceof Kw)) { args.push(r.v); if (args.length > 64) args.shift(); continue; }
    const op = r.v.k;
    const num = (k) => (typeof args[k] === 'number' ? args[k] : 0);
    switch (op) {
      case 'q': stack.push({ ...st }); break;
      case 'Q': if (stack.length) st = stack.pop(); break;
      case 'cm': st.ctm = mul([num(0), num(1), num(2), num(3), num(4), num(5)], st.ctm); break;
      case 'BT': st.tm = IDENT; st.tlm = IDENT; break;
      case 'Tf': st.font = fontFor(nameOf(args[0])); st.fs = num(1); break;
      case 'Tc': st.tc = num(0); break;
      case 'Tw': st.tw = num(0); break;
      case 'Tz': st.tz = num(0) / 100; break;
      case 'TL': st.tl = num(0); break;
      case 'Td': nextLine(num(0), num(1)); break;
      case 'TD': st.tl = -num(1); nextLine(num(0), num(1)); break;
      case 'Tm': st.tm = [num(0), num(1), num(2), num(3), num(4), num(5)]; st.tlm = st.tm; break;
      case 'T*': nextLine(0, -st.tl); break;
      case 'Tj': if (args[0] instanceof Str) show(args[0].s); break;
      case "'": nextLine(0, -st.tl); if (args[0] instanceof Str) show(args[0].s); break;
      case '"': st.tw = num(0); st.tc = num(1); nextLine(0, -st.tl); if (args[2] instanceof Str) show(args[2].s); break;
      case 'TJ':
        if (Array.isArray(args[0])) {
          for (const el of args[0]) {
            if (el instanceof Str) show(el.s);
            else if (typeof el === 'number') st.tm = mul([1, 0, 0, 1, (-el / 1000) * st.fs * st.tz, 0], st.tm);
          }
        }
        break;
      case 'Do': {
        const x = isDict(xobjs) ? xobjs[nameOf(args[0])] : null;
        const e = doc.entry(x);
        if (e && isDict(e.v) && nameOf(doc.val(e.v.Subtype)) === 'Form' && depth < 4 && !ctx.visiting.has(e)) {
          const bytes = doc.bytes(e);
          if (bytes) {
            ctx.visiting.add(e);
            const mat = doc.val(e.v.Matrix);
            const saved = { ...st };
            if (Array.isArray(mat) && mat.length === 6) st.ctm = mul(mat.map((n) => doc.val(n) || 0), st.ctm);
            ctx.st = st;
            runContent(doc, bytes.toString('latin1'), e.v.Resources !== undefined ? e.v.Resources : resources, ctx, depth + 1);
            st = saved;
            ctx.visiting.delete(e);
          }
        }
        break;
      }
      case 'BI': {
        const m = /\sEI(?=[\s)]|$)/.exec(s.slice(i));
        i = m ? i + m.index + m[0].length : s.length;
        break;
      }
      default: break;
    }
    args = [];
  }
}

function pageItems(doc, page, fonts) {
  const contents = doc.val(page.node.Contents);
  const list = Array.isArray(contents) ? contents : contents ? [page.node.Contents] : [];
  const parts = [];
  for (const c of list) { const t = doc.text(c); if (t) parts.push(t); }
  const ctx = {
    items: [], fonts, visiting: new Set(), undecodable: 0,
    st: { ctm: IDENT, tm: IDENT, tlm: IDENT, font: DEFAULT_FONT, fs: 12, tc: 0, tw: 0, tz: 1, tl: 0 },
  };
  runContent(doc, parts.join('\n'), page.resources, ctx, 0);
  return { items: ctx.items, undecodable: ctx.undecodable };
}

// ---------- layout: items -> lines -> blocks ----------

const LIGATURES = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st' };
const clean = (t) => t
  .replace(/[\uFB00-\uFB06]/g, (c) => LIGATURES[c])
  .replace(/[\uF0B7\uF0A7\uF076\uF06E\uF0FC\uF0D8\uF02D]/g, '•')
  .replace(/[\uE000-\uF8FF]/g, '')
  .replace(/[\u00A0\u2000-\u200B\u202F\u2060\uFEFF]/g, ' ')
  .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const BULLETS = '•●▪◦■□▫○·‣⁃▶►➢✓✔–—-';
const MARK = new RegExp(`^(?:[${BULLETS.replace('-', '\\-')}]|\\*|\\(?\\d{1,3}[.)]|\\(?[a-zA-Z][.)](?=\\s))(?=\\s|$)`);
const MARK_ONLY = new RegExp(`^(?:[${BULLETS.replace('-', '\\-')}]|\\*|\\(?\\d{1,3}[.)]|\\(?[a-zA-Z][.)])$`);
const BULLET_ONLY = new RegExp(`^[${BULLETS.replace('-', '\\-')}*]\\s*`);

function buildLines(items, page) {
  const seen = new Set();
  const list = items.filter((it) => {
    const key = `${it.text}|${Math.round(it.x0 / 1.5)}|${Math.round(it.y / 1.5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const groups = [];
  for (const it of list) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g.y - it.y) <= Math.max(1.5, 0.45 * Math.min(g.size, it.size))) g.items.push(it);
    else groups.push({ y: it.y, size: it.size, items: [it] });
  }
  const lines = [];
  for (const g of groups) {
    g.items.sort((a, b) => a.x0 - b.x0);
    const cells = [];
    let cur = null;
    for (const it of g.items) {
      if (!cur) { cur = { x0: it.x0, x1: it.x1, text: it.text, size: it.size, len: it.text.length }; continue; }
      const sz = Math.max(it.size, cur.size);
      const gap = it.x0 - cur.x1;
      if (gap > 0.8 * sz) { cells.push(cur); cur = { x0: it.x0, x1: it.x1, text: it.text, size: it.size, len: it.text.length }; continue; }
      const space = gap >= 0.18 * sz && !/\s$/.test(cur.text) && !/^\s/.test(it.text) ? ' ' : '';
      cur.text += space + it.text;
      cur.x1 = Math.max(cur.x1, it.x1);
      if (it.text.length > cur.len) { cur.size = it.size; cur.len = it.text.length; }
    }
    if (cur) cells.push(cur);
    const out = cells.map((c) => ({ ...c, text: clean(c.text) })).filter((c) => c.text);
    if (!out.length) continue;
    lines.push({
      y: g.y, page, cells: out, size: out.reduce((a, c) => (c.len > a.len ? c : a), out[0]).size,
      bold: g.items.every((it) => it.bold), x0: out[0].x0, x1: out[out.length - 1].x1,
    });
  }
  return lines;
}

function dropRunningText(pages) {
  if (pages.length < 2) return;
  const norm = (l) => l.cells.map((c) => c.text).join(' ').toLowerCase().replace(/\d+/g, '#');
  const edge = (lines) => [...lines.slice(0, 2), ...lines.slice(-2)];
  const seen = new Map();
  for (const lines of pages) for (const l of new Set(edge(lines))) { const k = norm(l); seen.set(k, (seen.get(k) || 0) + 1); }
  const need = Math.max(3, Math.ceil(pages.length * 0.6));
  const pageNo = /^(page\s+)?\d+(\s*(of|\/)\s*\d+)?$/i;
  pages.forEach((lines, pi) => {
    const drop = new Set(edge(lines).filter((l) => {
      const t = l.cells.map((c) => c.text).join(' ');
      return pageNo.test(t) || ((seen.get(norm(l)) || 0) >= need && pages.length >= 3);
    }));
    pages[pi] = lines.filter((l) => !drop.has(l));
  });
}

function toBlocks(pages) {
  const all = pages.flat();
  if (!all.length) return [];
  const weights = new Map();
  for (const l of all) { const k = Math.round(l.size * 2) / 2; weights.set(k, (weights.get(k) || 0) + l.cells.reduce((n, c) => n + c.text.length, 0)); }
  const body = [...weights.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const edges = pages.map((lines) => (lines.length ? { lo: Math.min(...lines.map((l) => l.x0)), hi: Math.max(...lines.map((l) => l.x1)) } : { lo: 0, hi: 0 }));
  const pageIndex = new Map();
  pages.forEach((lines, pi) => lines.forEach((l) => pageIndex.set(l, pi)));
  // the usual left margin: the most common leftmost position of a page's text
  const minLefts = new Map();
  for (const lines of pages) if (lines.length) { const k = Math.round(Math.min(...lines.map((l) => l.x0)) / 2) * 2; minLefts.set(k, (minLefts.get(k) || 0) + 1); }
  const margin = [...minLefts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const isFull = (l) => { const e = edges[pageIndex.get(l)]; return l.x1 >= e.hi - 0.08 * (e.hi - e.lo); };

  const blocks = [];
  let table = null;
  let last = null; // { line, block } of the previous text line
  const sameSize = (a, b) => Math.abs(a - b) <= 0.1 * Math.max(a, b);

  // Table lines are collected first; the columns are then found from where the text of every row overlaps
  // (so centred headers and vertically centred cells still line up), and rows are split by the vertical gaps.
  const flushTable = () => {
    if (!table) return;
    const t = table;
    table = null;
    const cells = t.lines.filter((l) => l.cells.length >= 2).flatMap((l) => l.cells).sort((a, b) => a.x0 - b.x0);
    const cols = [];
    for (const c of cells) {
      const k = cols[cols.length - 1];
      if (k && c.x0 <= k.hi + 1) k.hi = Math.max(k.hi, c.x1);
      else cols.push({ lo: c.x0, hi: c.x1 });
    }
    const colOf = (c) => {
      let best = 0;
      let bd = Infinity;
      cols.forEach((k, q) => { const d = c.x1 < k.lo ? k.lo - c.x1 : c.x0 > k.hi ? c.x0 - k.hi : 0; if (d < bd) { bd = d; best = q; } });
      return best;
    };
    const rows = [];
    let prev = null;
    for (const l of t.lines) {
      const idx = l.cells.map(colOf);
      const gap = prev && prev.page === l.page ? prev.y - l.y : Infinity;
      const size = Math.max(l.size, prev ? prev.size : 0);
      const cont = rows.length > 0 && gap <= 1.45 * size && !(idx.includes(0) && gap >= 0.85 * size);
      const row = cont ? rows[rows.length - 1] : new Array(cols.length).fill('');
      l.cells.forEach((c, k) => { row[idx[k]] = `${row[idx[k]]} ${c.text}`.trim(); });
      if (!cont) rows.push(row);
      prev = l;
    }
    if (rows.length >= 2) blocks.push({ type: 'table', rows });
    else for (const r of rows) { const text = r.filter(Boolean).join(' '); if (text) blocks.push({ type: 'paragraph', text }); }
  };
  const tight = (prev, ln) => prev && prev.page === ln.page && prev.y - ln.y <= 1.5 * Math.max(ln.size, prev.size);
  const overlapsTable = (ln) => table.lines.some((l) => l.cells.some((c) => ln.x0 <= c.x1 && ln.x1 >= c.x0));

  for (let li = 0; li < all.length; li++) {
    const ln = all[li];
    const c0 = ln.cells[0].text;
    const asRow = ln.cells.length >= 2 && !(MARK_ONLY.test(c0) && ln.cells.length === 2 && !table);
    if (asRow) {
      if (!table) table = { lines: [] };
      table.lines.push(ln);
      last = null;
      continue;
    }

    // a lone line that belongs to the table above: a wrapped cell, or the first line of a vertically centred row
    if (table && ln.cells.length === 1 && overlapsTable(ln)) {
      const prevLine = table.lines[table.lines.length - 1];
      const next = all[li + 1];
      const startsRow = next && next.page === ln.page && next.cells.length >= 2 && ln.y - next.y <= 0.9 * Math.max(ln.size, next.size);
      if (tight(prevLine, ln) || startsRow) { table.lines.push(ln); continue; }
    }
    flushTable();

    let text = ln.cells.map((c) => c.text).join(' ');
    let list = false;
    if (ln.cells.length === 2 && MARK_ONLY.test(c0)) { list = true; text = ln.cells[1].text; if (/^\d|^\(?\d/.test(c0)) text = `${c0} ${text}`; } else if (MARK.test(text)) { list = true; text = text.replace(BULLET_ONLY, ''); }
    const ratio = ln.size / body;
    const startsLower = /^[a-z]/.test(text);
    const prevText = last && last.block.text;

    // continue the previous paragraph / list item when the line is a wrapped continuation
    if (!list && last && last.block.type === 'paragraph' && sameSize(last.line.size, ln.size) && ratio < 1.15) {
      const endsSentence = /[.:;!?]$/.test(prevText);
      const samePage = last.line.page === ln.page;
      const wraps = samePage ? (tight(last.line, ln) ? startsLower || (isFull(last.line) && !endsSentence) : startsLower && !endsSentence)
        : !endsSentence && (startsLower || isFull(last.line)); // a paragraph that runs over a page break
      if (wraps) {
        last.block.text = /[A-Za-z]-$/.test(prevText) && startsLower ? prevText + text : `${prevText} ${text}`;
        last.line = ln;
        continue;
      }
    }

    // list bullets drawn as shapes leave no character behind, so a clearly indented short line is treated as a list item
    if (!list && ln.cells.length === 1 && ratio < 1.15 && text.length <= 220 && ln.x0 - margin >= 1.5 * ln.size) list = true;

    let block;
    const shortLine = text.length <= 160;
    if (ratio >= 1.15 && shortLine) {
      const level = ratio >= 1.7 ? 1 : ratio >= 1.35 ? 2 : 3;
      const prev = blocks[blocks.length - 1];
      if (last && prev && prev.type === 'heading' && prev.level === level && tight(last.line, ln) && sameSize(last.line.size, ln.size)) { prev.text = `${prev.text} ${text}`; last.line = ln; continue; }
      block = { type: 'heading', level, text };
    } else if (!list && ln.bold && ratio >= 0.95 && text.length <= 90 && text.split(' ').length <= 12 && !/[.,;]$/.test(text)) block = { type: 'heading', level: 3, text };
    else block = list ? { type: 'paragraph', list: true, text } : { type: 'paragraph', text };
    blocks.push(block);
    last = { line: ln, block };
  }
  flushTable();
  return blocks;
}

/** Read the text of a PDF. Returns { blocks, pages }. */
function extractPdf(buf) {
  const doc = openPdf(buf);
  const pages = collectPages(doc);
  if (!pages.length) throw new Error('No pages could be read from this PDF. It may be damaged.');
  const fonts = new Map();
  let undecodable = 0;
  let total = 0;
  const perPage = [];
  pages.slice(0, 400).forEach((p, pi) => {
    let r;
    try { r = pageItems(doc, p, fonts); } catch { r = { items: [], undecodable: 0 }; }
    undecodable += r.undecodable;
    total += r.items.length;
    perPage.push(buildLines(r.items, pi));
  });
  if (!total) {
    throw new Error(undecodable
      ? 'The text in this PDF uses embedded fonts that cannot be read. Export it again from the original document (Save as PDF, not Print to image), or upload the Word or Excel version.'
      : 'No text was found in this PDF. It looks like a scanned image. Upload a text-based PDF, or the Word or Excel version.');
  }
  dropRunningText(perPage);
  return { blocks: toBlocks(perPage), pages: pages.length };
}

module.exports = { extractPdf };
