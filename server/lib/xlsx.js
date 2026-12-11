'use strict';
// Minimal Excel (.xlsx) writer: styled header row, wrapped text, frozen header, filters and optional row colours.
const { readZip, writeZip } = require('./zip');
const { escape } = require('./xml');

const col = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
// Cell styles: 0 default, 1 header, 2 body, 3 body green, 4 body red, 5 body amber, 6 body grey
const TONE = { ok: 3, bad: 4, warn: 5, muted: 6 };

function sheetXml({ columns, rows, tone }) {
  const width = columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 18}" customWidth="1"/>`).join('');
  const cell = (v, r, c, s) => {
    const ref = `${col(c)}${r}`;
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${escape(String(v ?? '').slice(0, 32000))}</t></is></c>`;
  };
  const head = `<row r="1" ht="22" customHeight="1">${columns.map((c, i) => cell(c.label, 1, i, 1)).join('')}</row>`;
  const body = rows.map((row, ri) => {
    const s = TONE[tone ? tone(row, ri) : ''] || 2;
    return `<row r="${ri + 2}">${columns.map((c, ci) => cell(typeof c.get === 'function' ? c.get(row, ri) : row[ci], ri + 2, ci, s)).join('')}</row>`;
  }).join('');
  const last = `${col(columns.length - 1)}${rows.length + 1}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${width}</cols><sheetData>${head}${body}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F2A44"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCF5E7"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDE2E1"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF6D6"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F7"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFD9DEE7"/></left><right style="thin"><color rgb="FFD9DEE7"/></right><top style="thin"><color rgb="FFD9DEE7"/></top><bottom style="thin"><color rgb="FFD9DEE7"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="7"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>${[0, 3, 4, 5, 6].map((f) => `<xf fontId="0" fillId="${f}" borderId="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`).join('')}</cellXfs>
</styleSheet>`;

/** `sheets`: [{ name, columns: [{ label, width, get(row) }], rows, tone(row) => 'ok'|'bad'|'warn'|'muted' }]. Returns a Buffer. */
function workbook(sheets) {
  const names = sheets.map((s, i) => String(s.name || `Sheet${i + 1}`).replace(/[[\]*?/\\:]/g, ' ').slice(0, 31));
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${escape(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${names.map((n, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${escape(n.replace(/'/g, "''"))}'!$A$1:$${col(sheets[i].columns.length - 1)}$${sheets[i].rows.length + 1}</definedName>`).join('')}</definedNames></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ];
  return writeZip(files);
}

// ---------- a growing sheet: create it from the first entry, then only add rows ----------

const WIDTHS = { Date: 19, When: 22, Name: 22, Email: 32, How: 12, Profile: 14, Category: 16, Suggestion: 80, Page: 22 };
const cleanKeys = (records) => {
  const keys = [];
  for (const r of records) for (const k of Object.keys(r)) if (r[k] !== undefined && !keys.includes(k)) keys.push(k);
  return keys;
};

/** A new one-sheet workbook whose columns are the values found in `records` (an array of plain objects). */
function createSheet(records, name = 'Suggestions') {
  const keys = cleanKeys(records);
  return workbook([{ name, columns: keys.map((k) => ({ label: k, width: WIDTHS[k] || 20 })), rows: records.map((r) => keys.map((k) => (r[k] === null ? '' : r[k]))) }]);
}

const attr = (tag, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag); return m ? m[1] : null; };

function firstSheetPart(zip) {
  const sheet = /<sheet\b[^>]*>/.exec(zip.text('xl/workbook.xml') || '');
  const rid = sheet && (/\br:id="([^"]+)"/.exec(sheet[0]) || [])[1];
  if (!rid) throw new Error('The workbook has no sheet.');
  for (const rel of (zip.text('xl/_rels/workbook.xml.rels') || '').match(/<Relationship\b[^>]*>/g) || []) {
    if (attr(rel, 'Id') === rid) { const t = attr(rel, 'Target'); return t.startsWith('/') ? t.slice(1) : `xl/${t}`; }
  }
  throw new Error('The first sheet could not be found.');
}

/**
 * Adds `records` as rows at the bottom of the first sheet of an existing workbook, matching values to columns by the
 * header names. A value with no column yet gets a new column at the end of the header. The header itself is never
 * repeated, and the rest of the workbook (other sheets, formats, formulas) is left exactly as it was.
 */
function appendRecords(buf, records) {
  const zip = readZip(buf);
  const part = firstSheetPart(zip);
  let xml = zip.text(part);
  if (!xml || !xml.includes('</sheetData>')) throw new Error('The sheet has no header row to add to.');
  const rows = require('./parsers').parseFile('sheet.xlsx', buf).sheets[0].rows;
  const labels = (rows[0] || []).map((s) => String(s || '').trim());
  while (labels.length && !labels[labels.length - 1]) labels.pop();
  if (!labels.length) throw new Error('The sheet has no header row to add to.');

  const at = new Map();
  labels.forEach((l, i) => { if (l && !at.has(l.toLowerCase())) at.set(l.toLowerCase(), i); });
  const fresh = [];
  for (const k of cleanKeys(records)) if (!at.has(k.toLowerCase())) { at.set(k.toLowerCase(), labels.length); labels.push(k); fresh.push(k); }

  const cellXml = (v, ref, s) => {
    const style = s ? ` s="${s}"` : '';
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${escape(String(v ?? '').slice(0, 32000))}</t></is></c>`;
  };

  if (fresh.length) {
    const head = /(<row\b[^>]*\br="1"[^>]*>)([\s\S]*?)(<\/row>)/.exec(xml);
    if (!head) throw new Error('The header row is not the first row of the sheet.');
    const styles = [...head[2].matchAll(/<c\b[^>]*\bs="(\d+)"/g)];
    const hs = styles.length ? styles[styles.length - 1][1] : null;
    const cells = fresh.map((k) => cellXml(k, `${col(at.get(k.toLowerCase()))}1`, hs)).join('');
    xml = xml.slice(0, head.index) + head[1] + head[2] + cells + head[3] + xml.slice(head.index + head[0].length);
    const cols = /<\/cols>/.exec(xml);
    if (cols) xml = xml.slice(0, cols.index) + fresh.map((k) => `<col min="${at.get(k.toLowerCase()) + 1}" max="${at.get(k.toLowerCase()) + 1}" width="${WIDTHS[k] || 20}" customWidth="1"/>`).join('') + xml.slice(cols.index);
  }

  const numbers = [...xml.matchAll(/<row\b[^>]*\br="(\d+)"/g)].map((m) => Number(m[1]));
  let last = Math.max(1, ...numbers);
  const lastRow = new RegExp(`<row\\b[^>]*\\br="${last}"[^>]*>([\\s\\S]*?)</row>`).exec(xml);
  const bodyStyle = last > 1 && lastRow ? ((/<c\b[^>]*\bs="(\d+)"/.exec(lastRow[1]) || [])[1] || null) : (/<c\b[^>]*\bs="1"/.test(xml) ? '2' : null);
  const body = records.map((r) => {
    const byKey = new Map(Object.keys(r).filter((k) => r[k] !== undefined).map((k) => [k.toLowerCase(), r[k]]));
    last += 1;
    const cells = labels.map((l, i) => (l && byKey.has(l.toLowerCase()) && at.get(l.toLowerCase()) === i ? cellXml(byKey.get(l.toLowerCase()) === null ? '' : byKey.get(l.toLowerCase()), `${col(i)}${last}`, bodyStyle) : '')).join('');
    return `<row r="${last}">${cells}</row>`;
  }).join('');
  const end = xml.lastIndexOf('</sheetData>');
  xml = xml.slice(0, end) + body + xml.slice(end);

  const area = `A1:${col(labels.length - 1)}${last}`;
  xml = xml.replace(/(<dimension\b[^>]*\bref=")[^"]*"/, (_, a) => `${a}${area}"`).replace(/(<autoFilter\b[^>]*\bref=")[^"]*"/, (_, a) => `${a}${area}"`);
  let wb = zip.text('xl/workbook.xml');
  wb = wb.replace(/(_xlnm\._FilterDatabase[^>]*>)([^<]*)(<)/, (m, a, b, c) => `${a}${b.split('!')[0]}!$A$1:$${col(labels.length - 1)}$${last}${c}`);

  return writeZip(zip.names().map((name) => ({ name, data: name === part ? xml : name === 'xl/workbook.xml' ? wb : zip.read(name) })));
}

module.exports = { workbook, createSheet, appendRecords };
