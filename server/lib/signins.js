'use strict';
// The sign-in record is the workbook named in server/signin-sheet.json, which ships with the repo so every
// copy of Stratos writes the same SharePoint file. OneDrive must be syncing that folder on the computer;
// Stratos updates Users.xlsx and OneDrive uploads it. A row is one email plus one login type. A later
// sign-in updates LastLoginDateTime only. Nothing here blocks the sign-in.

const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('./store');
const { readZip, writeZip } = require('./zip');
const { escape, decode } = require('./xml');

const SHEET_CONFIG = path.join(__dirname, '..', 'signin-sheet.json');
const FALLBACK_RELS = [
  ['AI Hub', 'Login Users', 'Users.xlsx'],
  ['Login Users', 'Users.xlsx'],
];
function relativePaths() {
  try {
    const cfg = JSON.parse(fs.readFileSync(SHEET_CONFIG, 'utf8'));
    const list = Array.isArray(cfg.relativePaths) ? cfg.relativePaths : [];
    const parsed = list.map((p) => String(p).split(/[\\/]+/).filter(Boolean)).filter((p) => p.length);
    if (parsed.length) return parsed;
  } catch { /* the fallback paths still point at the same workbook */ }
  return FALLBACK_RELS;
}
const HEAD = {
  sno: 's.no',
  name: 'name',
  email: 'email',
  type: 'logintype (cursor or email)',
  first: 'firstlogindatetime',
  last: 'lastlogindatetime',
  profile: 'profile',
  status: 'status',
};

const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

function sharedStrings(xml) {
  const out = [];
  for (const si of String(xml || '').match(/<si\b[\s\S]*?<\/si>/g) || []) {
    out.push(decode([...si.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join('')));
  }
  return out;
}

function sheetPart(zip) {
  const sheet = /<sheet\b[^>]*>/.exec(zip.text('xl/workbook.xml') || '');
  const rid = sheet && (/\br:id="([^"]+)"/.exec(sheet[0]) || [])[1];
  if (!rid) throw new Error('The workbook has no sheet.');
  for (const rel of (zip.text('xl/_rels/workbook.xml.rels') || '').match(/<Relationship\b[^>]*>/g) || []) {
    if ((/\bId="([^"]+)"/.exec(rel) || [])[1] === rid) {
      const t = (/\bTarget="([^"]+)"/.exec(rel) || [])[1];
      return t.startsWith('/') ? t.slice(1) : `xl/${t}`;
    }
  }
  throw new Error('The first sheet could not be found.');
}

/** Each cell of a row, split on the tag so a self-closing cell cannot swallow the next one. */
function cellsIn(rowXml) {
  const out = [];
  let i = 0;
  while (i < rowXml.length) {
    const start = rowXml.indexOf('<c', i);
    if (start < 0 || rowXml[start + 2] !== ' ' && rowXml[start + 2] !== '>') break;
    const tagEnd = rowXml.indexOf('>', start);
    if (tagEnd < 0) break;
    const tag = rowXml.slice(start, tagEnd + 1);
    const self = /\/\s*>$/.test(tag);
    let end = tagEnd + 1;
    let inner = '';
    if (!self) {
      const close = rowXml.indexOf('</c>', tagEnd);
      if (close < 0) break;
      inner = rowXml.slice(tagEnd + 1, close);
      end = close + '</c>'.length;
    }
    const ref = (/\br="([A-Z]+)(\d+)"/.exec(tag) || []);
    out.push({ start, end, tag, inner, letter: ref[1] || '', raw: rowXml.slice(start, end) });
    i = end;
  }
  return out;
}

function cellText(cell, strings) {
  const t = (/\bt="([^"]+)"/.exec(cell.tag) || [])[1] || '';
  if (t === 'inlineStr') return decode([...cell.inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
  const v = (cell.inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
  if (v == null) return '';
  if (t === 's') return strings[Number(v)] ?? '';
  return decode(v);
}

function cellXml(ref, value, style, number) {
  const s = style ? ` s="${style}"` : '';
  if (number) return `<c r="${ref}"${s}><v>${value}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escape(String(value ?? ''))}</t></is></c>`;
}

function putCell(rowXml, ref, value, number) {
  const letter = ref.replace(/\d+$/, '');
  const found = cellsIn(rowXml).find((c) => c.letter === letter);
  const style = found ? ((/\bs="(\d+)"/.exec(found.tag) || [])[1] || null) : null;
  const cell = cellXml(ref, value, style, number);
  if (!found) return rowXml.replace(/<\/row>/, `${cell}</row>`);
  return rowXml.slice(0, found.start) + cell + rowXml.slice(found.end);
}

/**
 * Updates `buf` (an .xlsx). `entry` is { name, email, loginType, profile, when }.
 * Email + login type already present: LastLoginDateTime becomes `when`. Otherwise a new row is added.
 */
function upsertWorkbook(buf, entry) {
  const email = String(entry.email || '').trim().toLowerCase();
  const loginType = /^email$/i.test(entry.loginType) ? 'Email' : 'Cursor';
  if (!email) throw new Error('A sign-in with no email is not written to the sheet.');
  const when = entry.when || stamp();
  const zip = readZip(buf);
  const part = sheetPart(zip);
  let xml = zip.text(part);
  const strings = sharedStrings(zip.text('xl/sharedStrings.xml'));
  const rowRe = /<row\b[^>]*\br="(\d+)"[^>]*>[\s\S]*?<\/row>/g;
  const rows = [...xml.matchAll(rowRe)];
  const header = rows.find((m) => m[1] === '1');
  if (!header) throw new Error('Users.xlsx has no header row.');
  const cols = new Map();
  for (const block of cellsIn(header[0])) {
    const label = cellText(block, strings).trim().toLowerCase();
    if (label) cols.set(label, block.letter);
  }
  for (const key of Object.values(HEAD)) if (!cols.has(key)) throw new Error(`Users.xlsx is missing the ${key} column.`);
  const textAt = (rowXml, letter) => {
    const block = cellsIn(rowXml).find((b) => b.letter === letter);
    return block ? cellText(block, strings).trim() : '';
  };
  let maxSno = 0;
  let maxRow = 1;
  let found = null;
  for (const row of rows) {
    const n = Number(row[1]);
    if (n > maxRow) maxRow = n;
    if (n === 1) continue;
    const sno = Number(textAt(row[0], cols.get(HEAD.sno)));
    if (Number.isFinite(sno) && sno > maxSno) maxSno = sno;
    const sameEmail = textAt(row[0], cols.get(HEAD.email)).toLowerCase() === email;
    const sameType = textAt(row[0], cols.get(HEAD.type)).toLowerCase() === loginType.toLowerCase();
    if (sameEmail && sameType) found = row;
  }
  const ref = (letter, n) => `${letter}${n}`;
  if (found) {
    const n = found[1];
    const next = putCell(found[0], ref(cols.get(HEAD.last), n), when, false);
    xml = xml.slice(0, found.index) + next + xml.slice(found.index + found[0].length);
  } else {
    const n = maxRow + 1;
    const cells = [
      cellXml(ref(cols.get(HEAD.sno), n), maxSno + 1, null, true),
      cellXml(ref(cols.get(HEAD.name), n), entry.name || '', null, false),
      cellXml(ref(cols.get(HEAD.email), n), email, null, false),
      cellXml(ref(cols.get(HEAD.type), n), loginType, null, false),
      cellXml(ref(cols.get(HEAD.first), n), when, null, false),
      cellXml(ref(cols.get(HEAD.last), n), when, null, false),
      cellXml(ref(cols.get(HEAD.profile), n), entry.profile || 'Developer', null, false),
      cellXml(ref(cols.get(HEAD.status), n), 'Active', null, false),
    ].join('');
    const end = xml.lastIndexOf('</sheetData>');
    xml = xml.slice(0, end) + `<row r="${n}" spans="1:8">${cells}</row>` + xml.slice(end);
    const area = `A1:${cols.get(HEAD.status)}${n}`;
    xml = xml.replace(/(<dimension\b[^>]*\bref=")[^"]*"/, `$1${area}"`);
  }
  return writeZip(zip.names().map((name) => ({ name, data: name === part ? xml : zip.read(name) })));
}

/** The Profile cell of the first row with this email ('Admin', 'Developer', ...), or '' when there is none. */
function profileIn(buf, emailText) {
  const email = String(emailText || '').trim().toLowerCase();
  if (!email) return '';
  const zip = readZip(buf);
  const xml = zip.text(sheetPart(zip)) || '';
  const strings = sharedStrings(zip.text('xl/sharedStrings.xml'));
  const rows = [...xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*>[\s\S]*?<\/row>/g)];
  const header = rows.find((m) => m[1] === '1');
  if (!header) return '';
  const cols = new Map();
  for (const block of cellsIn(header[0])) {
    const label = cellText(block, strings).trim().toLowerCase();
    if (label) cols.set(label, block.letter);
  }
  const emailCol = cols.get(HEAD.email);
  const profileCol = cols.get(HEAD.profile);
  if (!emailCol || !profileCol) return '';
  for (const row of rows) {
    if (row[1] === '1') continue;
    const cells = cellsIn(row[0]);
    const at = (letter) => { const b = cells.find((c) => c.letter === letter); return b ? cellText(b, strings).trim() : ''; };
    if (at(emailCol).toLowerCase() === email) return at(profileCol);
  }
  return '';
}

/** The profile the OneDrive copy of the sheet gives this email: { profile, file } or null when it cannot be read. */
function profileOf(email) {
  for (const file of workbookPaths()) {
    try {
      const profile = profileIn(fs.readFileSync(file), email);
      if (profile) return { profile, file };
    } catch { /* the next copy, or no answer */ }
  }
  return null;
}

function workbookPaths() {
  const override = String(process.env.STRATOS_USERS_SHEET || '').trim();
  if (override) return [path.resolve(override)];
  const roots = new Set();
  for (const key of ['OneDriveCommercial', 'OneDrive', 'OneDriveConsumer']) if (process.env[key]) roots.add(process.env[key]);
  try {
    for (const name of fs.readdirSync(os.homedir())) if (/^OneDrive/i.test(name)) roots.add(path.join(os.homedir(), name));
  } catch { /* no home directory */ }
  // A path saved in the Admin Console (or applied by a generated setup file) is tried before the shipped ones.
  let saved = '';
  try { saved = require('./hosting').sheetFolderSaved(); } catch { /* the shipped paths still work */ }
  const rels = [...(saved ? [saved.split('\\').filter(Boolean)] : []), ...relativePaths()];
  const seen = new Set();
  const hits = [];
  for (const root of roots) {
    for (const rel of rels) {
      const full = path.join(root, ...rel);
      try {
        if (!fs.statSync(full).isFile()) continue;
        const real = fs.realpathSync(full);
        const id = real.toLowerCase();
        if (seen.has(id)) continue;
        seen.add(id);
        hits.push(real);
      } catch { /* this root does not have the workbook */ }
    }
  }
  return hits;
}

function writeFile(file, entry) {
  const next = upsertWorkbook(fs.readFileSync(file), entry);
  const tmp = `${file}.stratos-tmp`;
  fs.writeFileSync(tmp, next);
  try {
    fs.copyFileSync(tmp, file);
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* the copy is already in place */ }
  }
}

/** Writes this sign-in into the synced Users.xlsx. Never throws. */
function record(entry = {}) {
  if (!entry.email) return { saved: false, files: [] };
  const files = workbookPaths();
  if (!files.length) {
    try { store.log('sign-in-sheet-missing', { message: 'Users.xlsx from server/signin-sheet.json is not in this computer\'s OneDrive. Sync the AI Hub / Login Users folder, then sign in again.' }); } catch { /* still signed in */ }
    return { saved: false, files: [] };
  }
  let saved = 0;
  for (const file of files) {
    try {
      writeFile(file, entry);
      saved += 1;
    } catch (e) {
      try { store.log('sign-in-sheet-failed', { message: String(e.message || e).slice(0, 200) }); } catch { /* still signed in */ }
    }
  }
  return { saved: saved > 0, files };
}

module.exports = { record, upsertWorkbook, profileIn, profileOf, workbookPaths, relativePaths, stamp, writeFile };
