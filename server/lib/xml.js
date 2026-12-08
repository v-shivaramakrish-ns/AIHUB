'use strict';
// Minimal dependency-free XML parser. Good enough for Salesforce metadata files,
// Metadata API SOAP responses and Office Open XML (docx/xlsx) parts.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(s) {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

function escape(s) {
  return String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
}

function findTagEnd(xml, from) {
  let quote = null;
  for (let i = from + 1; i < xml.length; i++) {
    const ch = xml[i];
    if (quote) { if (ch === quote) quote = null; }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return i;
  }
  return xml.length - 1;
}

function parseAttrs(s) {
  const attrs = {};
  const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) attrs[m[1]] = decode(m[3] ?? m[4] ?? '');
  return attrs;
}

/** Parse an XML string into { name, attrs, children, text } nodes. Returns the document element. */
function parse(xml) {
  if (xml.charCodeAt(0) === 0xfeff) xml = xml.slice(1);
  const root = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [root];
  const n = xml.length;
  let i = 0;
  const top = () => stack[stack.length - 1];
  while (i < n) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) { top().text += decode(xml.slice(i)); break; }
    if (lt > i) top().text += decode(xml.slice(i, lt));
    if (xml.startsWith('<!--', lt)) { const e = xml.indexOf('-->', lt); i = e === -1 ? n : e + 3; continue; }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt);
      top().text += xml.slice(lt + 9, e === -1 ? n : e);
      i = e === -1 ? n : e + 3;
      continue;
    }
    if (xml[lt + 1] === '?' || xml[lt + 1] === '!') { i = findTagEnd(xml, lt) + 1; continue; }
    const gt = findTagEnd(xml, lt);
    const raw = xml.slice(lt + 1, gt);
    i = gt + 1;
    if (raw[0] === '/') { if (stack.length > 1) stack.pop(); continue; }
    const selfClose = raw.endsWith('/');
    const body = selfClose ? raw.slice(0, -1) : raw;
    const m = /^([^\s/>]+)/.exec(body);
    if (!m) continue;
    const node = { name: m[1], attrs: parseAttrs(body.slice(m[1].length)), children: [], text: '' };
    top().children.push(node);
    if (!selfClose) stack.push(node);
  }
  const doc = root.children[0];
  if (!doc) throw new Error('Empty or invalid XML document');
  return doc;
}

const local = (name) => name.slice(name.indexOf(':') + 1);

function children(node, name) {
  return node.children.filter((c) => local(c.name) === name);
}

function child(node, name) {
  return node.children.find((c) => local(c.name) === name) || null;
}

function findAll(node, name, out = []) {
  for (const c of node.children) {
    if (local(c.name) === name) out.push(c);
    findAll(c, name, out);
  }
  return out;
}

/** Concatenated text of a node and all descendants. */
function textOf(node) {
  let s = node.text || '';
  for (const c of node.children) s += textOf(c);
  return s;
}

/** Convert a node to a plain JS object; leaf nodes become strings, repeated tags become arrays. */
function toObject(node) {
  if (!node.children.length) return node.text.trim();
  const obj = {};
  for (const c of node.children) {
    const key = local(c.name);
    const val = toObject(c);
    if (key in obj) obj[key] = [].concat(obj[key], val);
    else obj[key] = val;
  }
  const xsiType = Object.entries(node.attrs).find(([k]) => local(k) === 'type');
  if (xsiType) obj['@type'] = local(xsiType[1]);
  return obj;
}

module.exports = { parse, escape, decode, local, child, children, findAll, textOf, toObject };
