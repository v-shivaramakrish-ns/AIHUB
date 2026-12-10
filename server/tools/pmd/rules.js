'use strict';
// Stratos rules: governor limits, best practices, naming and formatting checks that run without PMD or Java.
// Findings use the same shape as PMD rows so both appear in one list.

const LIMITS_URL = 'https://developer.salesforce.com/docs/atlas.en-us.salesforce_app_limits_cheatsheet.meta/salesforce_app_limits_cheatsheet/salesforce_app_limits_platform_apexgov.htm';
const RULESETS = {
  limits: 'Stratos: governor limits', practices: 'Stratos: best practices', naming: 'Stratos: naming', format: 'Stratos: formatting',
};
const CATEGORIES = [
  { id: 'stratos-limits', key: 'limits', label: 'Governor limits (SOQL, DML, callouts and emails in loops, unbounded queries)', language: 'Apex · built in, no Java needed' },
  { id: 'stratos-practices', key: 'practices', label: 'Best practices (sharing, hardcoded ids, empty catch, asserts in tests, trigger logic, debug)', language: 'Apex + LWC · built in' },
  { id: 'stratos-naming', key: 'naming', label: 'Naming conventions (classes, methods, constants, test classes)', language: 'Apex · built in' },
  { id: 'stratos-format', key: 'format', label: 'Spacing and formatting (tabs and spaces, trailing spaces, long lines, keyword spacing)', language: 'Apex + LWC · built in' },
];

/** Blanks comments and string literals (keeping line breaks and length), so code checks do not trip on text. */
function clean(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); const end = e === -1 ? n : e + 2; out += src.slice(i, end).replace(/[^\n]/g, ' '); i = end; continue; }
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); const end = e === -1 ? n : e; out += ' '.repeat(end - i); i = end; continue; }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      out += c + ' '.repeat(Math.max(0, Math.min(j, n) - i - 1)) + (j < n && src[j] === c ? c : '');
      i = j < n && src[j] === c ? j + 1 : j;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

const lineAt = (text, idx) => { let l = 1; for (let k = 0; k < idx; k++) if (text.charCodeAt(k) === 10) l += 1; return l; };
function matchParen(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') { depth -= 1; if (!depth) return i; }
  }
  return -1;
}
function matchBrace(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') { depth -= 1; if (!depth) return i; }
  }
  return text.length - 1;
}

/** Positions of loop bodies: [{ start, end }] for for/while/do blocks with braces. */
function loopBodies(code) {
  const out = [];
  const re = /\b(for|while)\s*\(|\bdo\s*\{/g;
  let m;
  while ((m = re.exec(code))) {
    let brace;
    if (m[1]) {
      const close = matchParen(code, code.indexOf('(', m.index));
      if (close < 0) continue;
      const after = /^\s*\{/.exec(code.slice(close + 1, close + 40));
      if (!after) continue;
      brace = close + after[0].length;
    } else brace = m.index + m[0].length - 1;
    out.push({ start: brace, end: matchBrace(code, brace) });
  }
  return out;
}

function apex(file, src, enabled) {
  const rows = [];
  const code = clean(src);
  const isTestFile = /@istest\b|\btestmethod\b/i.test(code);
  const isTrigger = /\.trigger$/i.test(file);
  const add = (key, rule, priority, idx, message, url) => rows.push({ file, line: typeof idx === 'number' ? lineAt(code, idx) : idx.line, rule, ruleset: RULESETS[key], priority, message, url: url || null, stratos: true });

  if (enabled.limits) {
    const loops = loopBodies(code);
    const inLoop = (i) => loops.some((l) => i > l.start && i < l.end);
    const checks = [
      [/\[\s*select\b/gi, 'SoqlInLoop', 1, 'SOQL query inside a loop. Salesforce allows 100 queries per transaction; query once before the loop and use a Map.'],
      [/\bDatabase\.(query|countQuery|getQueryLocator)\s*\(/gi, 'SoqlInLoop', 1, 'Dynamic SOQL inside a loop. Query once before the loop and use a Map.'],
      [/(?<![\w.])(insert|update|upsert|delete|undelete|merge)\s+(?=[\w(\[])/gi, 'DmlInLoop', 1, 'DML statement inside a loop. Salesforce allows 150 DML statements per transaction; collect the records in a List and save them once after the loop.'],
      [/\bDatabase\.(insert|update|upsert|delete|undelete|merge|convertLead)\s*\(/gi, 'DmlInLoop', 1, 'Database DML call inside a loop. Collect the records and call it once after the loop.'],
      [/\bEventBus\.publish\s*\(/gi, 'PublishInLoop', 2, 'Platform event published inside a loop. Publish the whole list once after the loop.'],
      [/\bMessaging\.sendEmail\s*\(/gi, 'EmailInLoop', 2, 'Email sent inside a loop. Salesforce allows 10 sendEmail calls per transaction; build the messages in a list and send once.'],
      [/\bnew\s+Http\s*\(\s*\)\s*\.send\s*\(|\bhttp\w*\.send\s*\(/gi, 'CalloutInLoop', 2, 'HTTP callout inside a loop. Salesforce allows 100 callouts per transaction; batch the requests or move them to a Queueable.'],
    ];
    for (const [re, rule, p, msg] of checks) {
      let m;
      while ((m = re.exec(code))) if (inLoop(m.index)) add('limits', rule, p, m.index, msg, LIMITS_URL);
    }
    const soql = /\[\s*(select\b[\s\S]*?)\]/gi;
    let m;
    while ((m = soql.exec(src))) {
      const q = m[1];
      if (!/\b(where|limit)\b/i.test(q) && !/count\s*\(\s*\)/i.test(q) && !/\bfrom\s+\w+__mdt\b/i.test(q)) add('limits', 'UnboundedSoql', 3, m.index, 'SOQL without WHERE or LIMIT. It can return more than 50,000 rows and fail as the data grows.', LIMITS_URL);
    }
  }

  if (enabled.practices) {
    let m;
    const idRe = /'((?:0[0-9a-zA-Z]{2}|a[0-9a-zA-Z]{2})[0-9a-zA-Z]{12}(?:[0-9a-zA-Z]{3})?)'/g;
    while ((m = idRe.exec(src))) if (/\d/.test(m[1]) && /[a-zA-Z]/.test(m[1].slice(3))) add('practices', 'HardcodedId', 2, m.index, `Hardcoded record id ${m[1]}. Ids differ between orgs; use a query, Custom Metadata or a Custom Label.`);
    const catchRe = /\bcatch\s*\([^)]*\)\s*\{\s*\}/gi;
    while ((m = catchRe.exec(code))) add('practices', 'EmptyCatchBlock', 2, m.index, 'Empty catch block hides errors. Log the exception or rethrow it.');
    if (/seealldata\s*=\s*true/i.test(src)) add('practices', 'SeeAllDataTrue', 2, src.search(/seealldata\s*=\s*true/i), 'Test uses SeeAllData=true and depends on org data. Create test data in the test instead.');
    const cls = /\b((?:public|global|private)\s+)?((?:with|without|inherited)\s+sharing\s+)?((?:virtual|abstract)\s+)?class\s+(\w+)/i.exec(code);
    if (cls && !isTrigger && !isTestFile) {
      if (/without\s+sharing/i.test(cls[2] || '')) add('practices', 'WithoutSharing', 3, cls.index, `${cls[4]} runs without sharing and ignores record access. Make sure that is intended and documented.`);
      else if (!cls[2] && /\[\s*select\b|\bDatabase\.|(?<![\w.])(insert|update|upsert|delete)\s+\w/i.test(code)) add('practices', 'MissingSharing', 3, cls.index, `${cls[4]} reads or writes data but does not say "with sharing", "without sharing" or "inherited sharing".`);
    }
    if (!isTestFile) {
      const dbg = /\bSystem\.debug\s*\(/g;
      let count = 0;
      while ((m = dbg.exec(code)) && count < 15) { count += 1; add('practices', 'DebugStatement', 4, m.index, 'System.debug in production code uses CPU time and can expose data in logs. Remove it or guard it.'); }
    }
    if (isTestFile) {
      const tm = /(@istest\b[\s\S]{0,80}?|\btestmethod\s+)(?:static\s+)?(?:public\s+|private\s+)?(?:static\s+)?void\s+(\w+)\s*\([^)]*\)\s*\{/gi;
      while ((m = tm.exec(code))) {
        const open = m.index + m[0].length - 1;
        const body = code.slice(open, matchBrace(code, open));
        if (!/\b(system\.)?assert\w*\s*\(|\bAssert\.\w+\s*\(/i.test(body)) add('practices', 'TestWithoutAssert', 3, m.index, `Test method ${m[2]} has no assert, so it passes whatever the code does.`);
      }
    }
    if (isTrigger) {
      const body = code.slice(code.indexOf('{'));
      if (/\[\s*select\b|\bDatabase\./i.test(body) || body.split('\n').length > 40) add('practices', 'LogicInTrigger', 3, Math.max(0, code.indexOf('{')), 'The trigger holds logic. Move it to a handler class so it can be tested, ordered and reused.');
    }
  }

  if (enabled.naming) {
    let m;
    const clsRe = /\b(class|interface|enum)\s+(\w+)/gi;
    const classNames = new Set();
    while ((m = clsRe.exec(code))) {
      classNames.add(m[2].toLowerCase());
      if (!/^[A-Z][A-Za-z0-9]*$/.test(m[2])) add('naming', 'TypeNaming', 3, m.index, `${m[1]} ${m[2]} should be PascalCase (start with a capital letter, no underscores).`);
    }
    if (isTestFile && cls0(code) && !/test/i.test(cls0(code))) add('naming', 'TestClassNaming', 5, code.search(/\bclass\s+/i), `Test class ${cls0(code)} should end with "Test" so it is easy to find.`);
    const meth = /\b(?:public|private|protected|global)\s+(?:static\s+|override\s+|virtual\s+|abstract\s+|webservice\s+|testmethod\s+)*[\w.<>,\s[\]]+?\s+(\w+)\s*\([^)]*\)\s*\{/gi;
    while ((m = meth.exec(code))) {
      const name = m[1];
      if (classNames.has(name.toLowerCase()) || ['if', 'for', 'while', 'switch', 'catch'].includes(name.toLowerCase())) continue;
      if (!/^[a-z][A-Za-z0-9]*$/.test(name)) add('naming', 'MethodNaming', 4, m.index, `Method ${name} should be camelCase (start with a lowercase letter, no underscores).`);
    }
    const constRe = /\bstatic\s+final\s+[\w.<>,\s[\]]+?\s+(\w+)\s*=/gi;
    while ((m = constRe.exec(code))) if (!/^[A-Z][A-Z0-9_]*$/.test(m[1])) add('naming', 'ConstantNaming', 5, m.index, `Constant ${m[1]} should be UPPER_CASE.`);
  }
  if (enabled.format) rows.push(...format(file, src, code, RULESETS.format));
  return rows;
}
const cls0 = (code) => { const m = /\bclass\s+(\w+)/i.exec(code); return m ? m[1] : ''; };

function format(file, src, code, ruleset) {
  const rows = [];
  const lines = src.split('\n');
  const add = (rule, p, line, message) => rows.push({ file, line, rule, ruleset, priority: p, message, url: null, stratos: true });
  let tabs = 0;
  let spaces = 0;
  let firstMixed = 0;
  let trailing = 0;
  let firstTrailing = 0;
  let long = 0;
  lines.forEach((l, i) => {
    const ind = /^[ \t]*/.exec(l)[0];
    if (ind.includes('\t')) tabs += 1; else if (ind.length) spaces += 1;
    if (ind.includes('\t') && ind.includes(' ') && !firstMixed) firstMixed = i + 1;
    if (/[ \t]+\r?$/.test(l) && l.trim()) { trailing += 1; firstTrailing = firstTrailing || i + 1; }
    if (l.replace(/\r$/, '').length > 160 && long < 10) { long += 1; add('LongLine', 5, i + 1, `Line is ${l.length} characters long. Keep lines under 160 so they are easy to review.`); }
  });
  if ((tabs && spaces) || firstMixed) add('MixedIndentation', 5, firstMixed || 1, `Indentation mixes tabs (${tabs} line(s)) and spaces (${spaces} line(s)). Use one style in the whole file.`);
  if (trailing) add('TrailingWhitespace', 5, firstTrailing, `${trailing} line(s) end with spaces or tabs.`);
  const kw = /\b(if|for|while|catch|switch on)\(/g;
  let m;
  let n = 0;
  while ((m = kw.exec(code)) && n < 10) { n += 1; add('KeywordSpacing', 5, lineAt(code, m.index), `Put a space between "${m[1]}" and "(".`); }
  const brace = /\)\{/g;
  n = 0;
  while ((m = brace.exec(code)) && n < 10) { n += 1; add('BraceSpacing', 5, lineAt(code, m.index), 'Put a space before "{".'); }
  return rows;
}

function javascript(file, src, enabled) {
  const rows = [];
  const code = clean(src);
  const add = (key, rule, p, idx, message) => rows.push({ file, line: lineAt(code, idx), rule, ruleset: RULESETS[key], priority: p, message, url: null, stratos: true });
  if (enabled.practices) {
    let m;
    const log = /\bconsole\.(log|debug)\s*\(/g;
    let n = 0;
    while ((m = log.exec(code)) && n < 15) { n += 1; add('practices', 'ConsoleLog', 4, m.index, 'console.log left in the component. Remove it before release.'); }
    const ev = /\beval\s*\(/g;
    while ((m = ev.exec(code))) add('practices', 'NoEval', 2, m.index, 'eval runs any text as code and is blocked by Lightning Locker and LWS. Remove it.');
    const idRe = /['"`]((?:0[0-9a-zA-Z]{2}|a[0-9a-zA-Z]{2})[0-9a-zA-Z]{12}(?:[0-9a-zA-Z]{3})?)['"`]/g;
    while ((m = idRe.exec(src))) if (/\d/.test(m[1]) && /[a-zA-Z]/.test(m[1].slice(3))) add('practices', 'HardcodedId', 2, m.index, `Hardcoded record id ${m[1]}. Ids differ between orgs.`);
  }
  if (enabled.format) rows.push(...format(file, src, code, RULESETS.format));
  return rows;
}

/** Runs the chosen Stratos rules over one file. `picked` is a list of category ids such as 'stratos-limits'. */
function check(file, src, picked) {
  const enabled = Object.fromEntries(CATEGORIES.map((c) => [c.key, picked.includes(c.id)]));
  if (!Object.values(enabled).some(Boolean)) return [];
  if (/\.(cls|trigger)$/i.test(file)) return apex(file, src, enabled);
  if (/\.js$/i.test(file) && !/(^|\/)__tests__\//.test(file)) return javascript(file, src, enabled);
  return [];
}

/** Braces that do not pair up after comments and strings are removed: a quick sign an edit broke the file. */
const braceBalance = (src) => { const c = clean(src); return (c.match(/\{/g) || []).length - (c.match(/\}/g) || []).length; };

module.exports = { CATEGORIES, RULESETS, check, clean, braceBalance, loopBodies };
