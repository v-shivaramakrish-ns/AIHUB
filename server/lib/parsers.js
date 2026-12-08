'use strict';
// Document parsers: Word (.docx), Excel (.xlsx), PDF (text based), package.xml, any metadata XML, plain text.
const path = require('path');
const xml = require('./xml');
const { readZip } = require('./zip');
const { extractPdf } = require('./pdf');

function parseDocx(buf) {
  const zip = readZip(buf);
  const docXml = zip.text('word/document.xml');
  if (!docXml) throw new Error('word/document.xml not found: is this a Word document?');
  const body = xml.child(xml.parse(docXml), 'body');
  const blocks = [];
  const paraText = (p) => xml.findAll(p, 't').map((t) => t.text).join('').replace(/\s+/g, ' ').trim();
  for (const node of body ? body.children : []) {
    const name = xml.local(node.name);
    if (name === 'p') {
      const text = paraText(node);
      if (!text) continue;
      const pPr = xml.child(node, 'pPr');
      const style = pPr && xml.child(pPr, 'pStyle');
      const styleVal = style ? Object.values(style.attrs)[0] || '' : '';
      const h = /heading\s*(\d)/i.exec(styleVal) || (/^title$/i.test(styleVal) ? [0, '1'] : null);
      if (h) blocks.push({ type: 'heading', level: Number(h[1]), text });
      else blocks.push({ type: 'paragraph', list: !!(pPr && xml.child(pPr, 'numPr')), text });
    } else if (name === 'tbl') {
      const rows = xml.children(node, 'tr').map((tr) => xml.children(tr, 'tc').map((tc) => xml.children(tc, 'p').map(paraText).filter(Boolean).join(' ')));
      if (rows.length) blocks.push({ type: 'table', rows });
    }
  }
  return { kind: 'document', format: 'docx', blocks };
}

function parseXlsx(buf) {
  const zip = readZip(buf);
  const shared = [];
  const ss = zip.text('xl/sharedStrings.xml');
  if (ss) for (const si of xml.children(xml.parse(ss), 'si')) shared.push(xml.findAll(si, 't').map((t) => t.text).join(''));
  const wb = xml.parse(zip.text('xl/workbook.xml') || '<workbook/>');
  const rels = xml.parse(zip.text('xl/_rels/workbook.xml.rels') || '<Relationships/>');
  const relMap = Object.fromEntries(xml.children(rels, 'Relationship').map((r) => [r.attrs.Id, r.attrs.Target]));
  const sheetsNode = xml.child(wb, 'sheets');
  const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const sheets = [];
  for (const s of sheetsNode ? xml.children(sheetsNode, 'sheet') : []) {
    const rid = Object.entries(s.attrs).find(([k]) => xml.local(k) === 'id');
    let target = rid && relMap[rid[1]];
    if (!target) continue;
    target = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    const sx = zip.text(target);
    if (!sx) continue;
    const rows = [];
    for (const row of xml.findAll(xml.parse(sx), 'row')) {
      const cells = [];
      for (const cell of xml.children(row, 'c')) {
        const v = xml.child(cell, 'v');
        let val = v ? v.text : '';
        if (cell.attrs.t === 's') val = shared[Number(val)] ?? '';
        else if (cell.attrs.t === 'inlineStr') val = xml.textOf(cell);
        cells[cell.attrs.r ? colIndex(cell.attrs.r) : cells.length] = String(val).trim();
      }
      if (cells.some(Boolean)) rows.push(Array.from(cells, (x) => x ?? ''));
    }
    sheets.push({ name: s.attrs.name, rows });
  }
  const blocks = sheets.flatMap((s) => [{ type: 'heading', level: 1, text: s.name }, { type: 'table', rows: s.rows }]);
  return { kind: 'document', format: 'xlsx', sheets, blocks };
}

function parsePackageXml(root) {
  const types = xml.children(root, 'types').map((t) => ({
    name: (xml.child(t, 'name') || { text: '' }).text.trim(),
    members: xml.children(t, 'members').map((m) => m.text.trim()).filter(Boolean),
  })).filter((t) => t.name);
  const v = xml.child(root, 'version');
  return { kind: 'package', types, version: v ? v.text.trim() : null, componentCount: types.reduce((n, t) => n + t.members.length, 0) };
}

const IDENTITY_KEYS = ['fullName', 'name', 'field', 'object', 'apexClass', 'apexPage', 'recordType', 'layout', 'tab', 'application', 'flow',
  'customPermission', 'customMetadataType', 'customSettings', 'externalDataSource', 'developerName', 'masterLabel', 'label', 'member', 'value'];

/** Flatten a metadata XML tree into stable path => value pairs (repeated elements keyed by their identity child). */
function flatten(root) {
  const out = {};
  const walk = (node, prefix) => {
    const groups = new Map();
    for (const c of node.children) {
      const k = xml.local(c.name);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    }
    if (!groups.size) { out[prefix] = node.text.trim(); return; }
    for (const [k, list] of groups) {
      list.forEach((c, i) => {
        let seg = k;
        if (!c.children.length && list.length > 1) seg = `${k}[${c.text.trim()}]`;
        else if (list.length > 1 || c.children.length) {
          const idKey = IDENTITY_KEYS.find((ik) => xml.child(c, ik) && !xml.child(c, ik).children.length);
          if (idKey) seg = `${k}[${xml.child(c, idKey).text.trim()}]`;
          else if (list.length > 1) seg = `${k}[${i + 1}]`;
        }
        walk(c, prefix ? `${prefix}.${seg}` : seg);
      });
    }
  };
  walk(root, '');
  return out;
}

function parseXml(text) {
  const root = xml.parse(text);
  const rootName = xml.local(root.name);
  if (rootName === 'Package') return { ...parsePackageXml(root), rootName };
  return { kind: 'metadata', rootName, entries: flatten(root) };
}

function parseText(text) {
  const blocks = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const h = /^(#{1,6})\s+(.*)/.exec(l);
    if (h) return { type: 'heading', level: h[1].length, text: h[2] };
    const li = /^([-*\u2022o]|\d+[.)])\s+(.*)/.exec(l);
    return li ? { type: 'paragraph', list: true, text: li[2] } : { type: 'paragraph', text: l };
  });
  return { kind: 'document', format: 'text', blocks };
}

/** Parse an uploaded file by extension. `data` is a Buffer. */
function parseFile(name, data) {
  const ext = path.extname(name || '').toLowerCase();
  let parsed;
  if (ext === '.docx') parsed = parseDocx(data);
  else if (ext === '.xlsx' || ext === '.xlsm') parsed = parseXlsx(data);
  else if (ext === '.xml' || name.endsWith('-meta.xml')) parsed = parseXml(data.toString('utf8'));
  else if (['.txt', '.md', '.csv'].includes(ext)) parsed = parseText(data.toString('utf8'));
  else if (ext === '.doc' || ext === '.xls') throw new Error('Legacy Office formats are not supported. Save the file as .docx / .xlsx.');
  else if (ext === '.pdf') parsed = { kind: 'document', format: 'pdf', ...extractPdf(data) };
  else throw new Error(`Unsupported file type "${ext || name}"`);
  return { name, ...parsed };
}

module.exports = { parseFile, parseXml, parsePackageXml, flatten };
