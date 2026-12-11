'use strict';
// Localization: turns an Excel of API names, labels and translations into a Salesforce translation file (.stf, type
// Source) that is imported in Setup > Translation Workbench > Import. A row with no translation can be translated by
// Cursor (the signed-in person's own account); those rows are marked for review in a second Excel. Nothing is sent to
// Salesforce, and nothing is sent to Cursor unless the person chooses it.

const xlsx = require('../../lib/xlsx');

const bad = (m) => Object.assign(new Error(m), { status: 400 });

// Salesforce language codes for translatable customizations. Any other code that looks like one is accepted too.
const LANGUAGES = [
  ['ar', 'Arabic'], ['bg', 'Bulgarian'], ['ca', 'Catalan'], ['zh_CN', 'Chinese (Simplified)'], ['zh_TW', 'Chinese (Traditional)'],
  ['hr', 'Croatian'], ['cs', 'Czech'], ['da', 'Danish'], ['nl_NL', 'Dutch'], ['en_GB', 'English (UK)'], ['en_US', 'English (US)'],
  ['et', 'Estonian'], ['fi', 'Finnish'], ['fr', 'French'], ['fr_CA', 'French (Canada)'], ['de', 'German'], ['el', 'Greek'],
  ['iw', 'Hebrew'], ['hi', 'Hindi'], ['hu', 'Hungarian'], ['is', 'Icelandic'], ['in', 'Indonesian'], ['it', 'Italian'],
  ['ja', 'Japanese'], ['ko', 'Korean'], ['lv', 'Latvian'], ['lt', 'Lithuanian'], ['ms', 'Malay'], ['no', 'Norwegian'],
  ['pl', 'Polish'], ['pt_BR', 'Portuguese (Brazil)'], ['pt_PT', 'Portuguese (Portugal)'], ['ro', 'Romanian'], ['ru', 'Russian'],
  ['sr', 'Serbian (Cyrillic)'], ['sh', 'Serbian (Latin)'], ['sk', 'Slovak'], ['sl', 'Slovenian'], ['es', 'Spanish'],
  ['es_MX', 'Spanish (Mexico)'], ['sv', 'Swedish'], ['th', 'Thai'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['vi', 'Vietnamese'],
];
const BY_CODE = new Map(LANGUAGES.map(([c, n]) => [c.toLowerCase(), [c, n]]));
const CODE_RE = /^[a-z]{2,3}(_[A-Za-z]{2,4})?$/;
const HEADER_NAME = { en_US: 'English' }; // the name Salesforce writes in its own English source files

function languageOf(code, name) {
  const c = String(code || '').trim();
  if (!c) return null;
  const hit = BY_CODE.get(c.toLowerCase());
  if (hit) return { code: hit[0], name: hit[1] };
  if (!CODE_RE.test(c)) return null;
  return { code: c, name: String(name || '').trim().slice(0, 60) || c };
}

// ---------- the Excel template ----------

const COLUMNS = [
  { field: 'type', label: 'Metadata Type', width: 18, what: 'The kind of metadata. It is the first part of the key.', example: 'CustomField' },
  { field: 'api', label: 'API Name', width: 38, what: 'The API name of the component, without the type and without the label type. For a field it is Object.Field.', example: 'iQuoteCustomSettings__c.ProfileName' },
  { field: 'attr', label: 'Label Type', width: 16, what: 'Which text of the component is translated. It is the last part of the key. Leave it empty when the key has no such part, as with custom labels.', example: 'FieldLabel' },
  { field: 'source', label: 'Label', width: 34, what: 'The text in your org\'s default language. It is not written to the file. It shows what is being translated, and it is what Cursor translates.', example: 'Profile Name' },
  { field: 'target', label: 'Localized Text', width: 34, what: 'The translation, in the language you choose when you localize. Leave it blank to let Cursor translate it, or to leave the row out of the file.', example: 'Nombre de perfil' },
  { field: 'key', label: 'Full Key (optional)', width: 50, what: 'Use this instead of the first three columns when you already have the whole key, for example copied from a Source file exported from Translation Workbench.', example: 'CustomField.iQuoteCustomSettings__c.ProfileName.FieldLabel' },
  { field: 'notes', label: 'Notes', width: 30, what: 'Not used for the file. A row whose note starts with "Example" is skipped. The three dummy rows in the template are not skipped: they are there for testing, so delete them before a real run.', example: '' },
];

// Dummy rows for trying the tool. They are real rows: they go into the file (the first two are translated into Spanish, the
// third has no translation so Cursor can be tried). Delete them before a real run.
const EXAMPLES = [
  ['CustomField', 'iQuoteCustomSettings__c.ProfileName', 'FieldLabel', 'Profile Name', 'Nombre de perfil', '', 'Dummy test row: a field label. Delete it before a real run'],
  ['CustomLabel', 'Welcome_Message', '', 'Welcome to our store', 'Bienvenido a nuestra tienda', '', 'Dummy test row: a custom label has no label type'],
  ['', '', '', 'Order Status', '', 'CustomField.Order__c.Status__c.FieldLabel', 'Dummy test row: a whole key in Full Key, and no translation yet'],
];

const GUIDE_ROWS = [
  ...COLUMNS.map((c) => [c.label, c.what, c.example]),
  ['How the key is built', 'Metadata Type, API Name and Label Type are joined with dots: CustomField.iQuoteCustomSettings__c.ProfileName.FieldLabel. When Full Key is filled, it is used as it is.', ''],
  ['Getting exact keys', 'Keys must match Salesforce exactly. The safest way is to export a Source file from Setup > Translation Workbench > Export, then copy its KEY column into Full Key and its LABEL column into Label.', ''],
  ['Then', 'Open Localization in Stratos, upload this Excel, choose the language and create the file. Import the .stf file in Setup > Translation Workbench > Import.', ''],
];

function templateBuffer() {
  return xlsx.workbook([
    { name: 'Localization', columns: COLUMNS.map((c) => ({ label: c.label, width: c.width })), rows: EXAMPLES, tone: () => 'muted' },
    { name: 'Guide', columns: [{ label: 'Column', width: 26 }, { label: 'What to put there', width: 100 }, { label: 'Example', width: 56 }], rows: GUIDE_ROWS },
  ]);
}

// ---------- reading the Excel ----------

const norm = (s) => String(s ?? '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const HEADERS = {
  type: ['metadata type', 'type'],
  api: ['api name', 'api', 'component', 'component name', 'component api name'],
  attr: ['label type', 'attribute', 'key suffix'],
  source: ['label', 'source label', 'source', 'english', 'english label', 'default label', 'default text'],
  target: ['localized text', 'localised text', 'translation', 'translated', 'translated label', 'translated text', 'localized label', 'localized'],
  key: ['full key', 'key'],
  notes: ['notes', 'note', 'comment', 'comments'],
};

function columnsOf(row) {
  const at = {};
  const used = new Set();
  (row || []).forEach((cell, i) => {
    const n = norm(cell);
    if (!n) return;
    for (const [field, names] of Object.entries(HEADERS)) {
      if (at[field] === undefined && !used.has(i) && names.includes(n)) { at[field] = i; used.add(i); break; }
    }
  });
  return at;
}

/** Finds the header row (the Localization sheet first), then reads every row below it. */
function readTable(sheets) {
  const order = [...sheets].sort((a, b) => (norm(b.name) === 'localization') - (norm(a.name) === 'localization'));
  let found = null;
  for (const sh of order) {
    for (let i = 0; i < Math.min(sh.rows.length, 15) && !found; i++) {
      const cols = columnsOf(sh.rows[i]);
      if ((cols.key !== undefined || cols.api !== undefined) && (cols.target !== undefined || cols.source !== undefined)) found = { sheet: sh, header: i, cols };
    }
    if (found) break;
  }
  if (!found) throw bad('Stratos could not find the columns. The first row needs API Name (or Full Key) and Localized Text, as in the template. Download the template to see them.');

  const { sheet, header, cols } = found;
  const out = { sheet: sheet.name, items: [], skipped: [], warnings: [], examples: 0, duplicates: [] };
  const get = (r, f) => (cols[f] === undefined ? '' : String(r[cols[f]] ?? ''));
  const byKey = new Map();
  for (let i = header + 1; i < sheet.rows.length; i++) {
    const r = sheet.rows[i];
    if (/^\s*example/i.test(get(r, 'notes'))) { out.examples++; continue; }
    const parts = [get(r, 'type').trim(), get(r, 'api').trim(), get(r, 'attr').trim()];
    const full = get(r, 'key').trim();
    const key = full || parts.filter(Boolean).join('.');
    const source = get(r, 'source');
    const text = get(r, 'target');
    if (!key && !source && !text) continue;
    if (!key) { out.skipped.push({ key: '', reason: `"${(source || text).slice(0, 40)}" has no key. Fill API Name (with Metadata Type) or Full Key.` }); continue; }
    if (/[\t\r\n]/.test(key)) { out.skipped.push({ key: key.replace(/\s+/g, ' ').slice(0, 80), reason: 'The key contains a tab or a line break.' }); continue; }
    if (!key.includes('.')) out.warnings.push(`"${key.slice(0, 60)}" does not look like a Salesforce key (Type.Name...). Check it against a Source file from your org.`);
    const prev = byKey.get(key);
    if (prev) {
      if (!out.duplicates.includes(key)) out.duplicates.push(key);
      if (text) { prev.text = text; prev.from = 'excel'; }
      if (!prev.source) prev.source = source;
      continue;
    }
    const item = { key, parts, fullKey: full, source, text, from: text ? 'excel' : 'none' };
    byKey.set(key, item);
    out.items.push(item);
  }
  if (out.duplicates.length) out.warnings.push(`${out.duplicates.length} key${out.duplicates.length === 1 ? ' appears' : 's appear'} more than once (${out.duplicates.slice(0, 3).join(', ')}${out.duplicates.length > 3 ? ', ...' : ''}). One line is written for each, using the last translation given.`);
  if (cols.target === undefined) out.warnings.push('There is no Localized Text column, so every label is treated as untranslated.');
  return out;
}

// ---------- the .stf file ----------

const esc = (s) => String(s ?? '').replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/\n/g, '\\n');

const STF_HEADER = [
  '# Use the Source file to translate labels for the first time.',
  '# - Change the language code in the header from the organization\'s default language to the translation language. See "Supported Languages for Translatable Customizations" in the Salesforce.com online help for a list of supported languages and their associated language codes.',
  '# - Replace the untranslated values in the LABEL column with translated values.',
  '',
  '# Notes:',
  '# Don\'t add columns to or remove columns from this file.',
  '# Tabs (\\t), new lines (\\n) and carriage returns (\\r) are represented by special characters in this file. These characters should be preserved in the import file to maintain formatting.',
  '# Lines that begin with the # symbol are ignored during import.',
  '# Salesforce translation files are exported in the UTF-8 encoding to support extended and double-byte characters. This encoding cannot be changed.',
  '',
];

/** The text of a Source translation file in `language`, with one line for each row that has a translation. */
function buildStf(language, rows) {
  const lines = [
    ...STF_HEADER,
    `# Language: ${HEADER_NAME[language.code] || language.name}`,
    `Language code: ${language.code}`,
    'Type: Source',
    'Translation type: Metadata',
    '',
    '# KEY\tLABEL',
    '',
    ...rows.filter((r) => r.text).map((r) => `${esc(r.key)}\t${esc(r.text)}`),
  ];
  return `${lines.join('\n')}\n`;
}

// ---------- translating blank rows with Cursor ----------

const BATCH = 50;
const MAX_AI = 250;

function promptFor(language, batch) {
  return `You translate the user-interface labels of a Salesforce org from English into ${language.name} (language code ${language.code}). `
    + 'Use the wording Salesforce itself uses in that language where you know it, and keep each translation about as short as the original. '
    + 'Keep merge fields and placeholders such as {0}, {!Account.Name} and %s, HTML tags, line breaks and the capitalisation style exactly as they are. Do not translate API names or brand names. '
    + '"k" is the end of the metadata key, which hints at what the text is (for example a field label or its help text). '
    + 'Reply with ONLY a JSON array with one {"i": number, "t": "translation"} for every item, with no other text.\n'
    + JSON.stringify(batch.map((r, n) => ({ i: n, t: r.source, k: r.key.split('.').slice(-2).join('.') })));
}

/** Fills `text` (and `from: 'ai'`) on rows that have a label and no translation. Never throws: problems become warnings. */
async function translateBlanks(ai, items, language, model, warnings) {
  if (!ai || typeof ai.ask !== 'function') { warnings.push('Cursor is not available here, so rows without a translation were left out.'); return { asked: 0, done: 0 }; }
  const todo = items.filter((r) => !r.text && r.source.trim());
  const take = todo.slice(0, MAX_AI);
  if (todo.length > take.length) warnings.push(`Cursor translated the first ${take.length} of ${todo.length} blank rows. Download the review sheet, then upload it again to translate the rest.`);
  let done = 0;
  let failed = '';
  for (let b = 0; b < take.length && !failed; b += BATCH) {
    const batch = take.slice(b, b + BATCH);
    const prompt = promptFor(language, batch);
    let list = null;
    for (let attempt = 0; attempt < 2 && !list; attempt++) {
      let reply;
      try {
        reply = await ai.ask(attempt ? `${prompt}\n\nYour previous answer was not valid JSON. Reply with the JSON array only.` : prompt, { model });
      } catch (e) { failed = String(e.message || e).slice(0, 200); break; }
      try { const m = /\[[\s\S]*\]/.exec(reply.text || ''); const parsed = m ? JSON.parse(m[0]) : null; list = Array.isArray(parsed) ? parsed : null; } catch { list = null; }
    }
    if (!list && !failed) failed = 'Cursor did not answer with translations in the expected form.';
    for (const x of list || []) {
      const row = x && batch[Number(x.i)];
      const t = x && typeof x.t === 'string' ? x.t.trim() : '';
      if (row && t && t.length <= 1000) { row.text = t; row.from = 'ai'; done++; }
    }
  }
  if (failed) warnings.push(`Cursor could not translate every row: ${failed} Those rows were left out.`);
  return { asked: take.length, done };
}

// ---------- the review sheet ----------

function reviewWorkbook(items) {
  const note = (r) => (r.from === 'ai' ? 'Translated by Cursor. Please review.' : r.from === 'none' ? 'No translation yet' : '');
  const cell = { type: (r) => r.parts[0], api: (r) => r.parts[1], attr: (r) => r.parts[2], source: (r) => r.source, target: (r) => r.text, key: (r) => r.fullKey, notes: note };
  return xlsx.workbook([{
    name: 'Localization',
    columns: COLUMNS.map((c) => ({ label: c.label, width: c.width, get: cell[c.field] })),
    rows: items,
    tone: (r) => (r.from === 'ai' ? 'warn' : r.from === 'none' ? 'muted' : ''),
  }]);
}

// ---------- the request ----------

async function generate(ctx, body) {
  const file = body.file;
  if (!file || !file.content) throw bad('Choose the Excel file to localize.');
  const language = languageOf(body.language, body.languageName);
  if (!language) throw bad('Choose a language, or type its Salesforce language code, for example de or fr_CA.');
  let parsed;
  try { parsed = ctx.parsers.parseFile(file.name || 'file.xlsx', Buffer.from(file.content, 'base64')); } catch (e) { throw bad(`The file could not be read: ${e.message}`); }
  if (!parsed.sheets || !parsed.sheets.length) throw bad('This needs an Excel file (.xlsx). Download the template to see what it looks like.');

  const t = readTable(parsed.sheets);
  if (!t.items.length) throw bad(t.examples ? 'Only the example rows were found. Add your own rows under them, or clear the Notes of an example row to use it.' : 'No rows with a key were found in the file.');
  const warnings = [...t.warnings];
  const ai = body.ai ? await translateBlanks(ctx.ai, t.items, language, body.model, warnings) : { asked: 0, done: 0 };

  const stf = buildStf(language, t.items);
  const written = t.items.filter((r) => r.text);
  const left = t.items.filter((r) => !r.text);
  if (!body.ai && left.length) warnings.push(`${left.length} row${left.length === 1 ? ' has' : 's have'} no Localized Text and ${left.length === 1 ? 'was' : 'were'} left out. Fill ${left.length === 1 ? 'it' : 'them'} in, or choose to let Cursor translate.`);
  if (t.examples) warnings.push(`${t.examples} example row${t.examples === 1 ? ' was' : 's were'} skipped.`);
  if (!written.length) warnings.push('No row has a translation, so the file has no translated lines yet.');

  const fromAi = written.filter((r) => r.from === 'ai').length;
  return {
    language,
    filename: `Translations-${language.code}.stf`,
    stf,
    total: t.items.length,
    written: written.length,
    fromExcel: written.length - fromAi,
    fromAi,
    left: left.length,
    skipped: t.skipped,
    warnings,
    sheet: t.sheet,
    preview: t.items.slice(0, 1000).map((r) => ({ key: r.key, source: r.source, text: r.text, from: r.from })),
    review: fromAi || left.length ? { name: `Localization-${language.code}-review.xlsx`, base64: reviewWorkbook(t.items).toString('base64') } : null,
  };
}

module.exports = {
  id: 'localization',
  kinds: [],
  register({ route }, ctx) {
    route('GET', '/api/tools/localization/info', () => ({ languages: LANGUAGES.map(([code, name]) => ({ code, name })), columns: COLUMNS.map(({ label, what, example }) => ({ label, what, example })) }));
    route('GET', '/api/tools/localization/template', () => ({ name: 'Stratos-Localization-Template.xlsx', base64: templateBuffer().toString('base64') }));
    route('POST', '/api/tools/localization/generate', ({ body }) => generate(ctx, body || {}));
  },
  LANGUAGES, languageOf, templateBuffer, readTable, buildStf, esc, generate,
};
