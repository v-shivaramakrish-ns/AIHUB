'use strict';
// Post-deployment steps check. People upload the Excel or Word document that lists the manual steps of a
// deployment (create this field, activate that flow, assign a permission set, ...). Stratos reads every step, works out
// what it can look up in the org, looks it up, and reports three things honestly: what it confirmed, what is missing,
// and what it could not confirm and so needs a person. It never guesses a pass.
const sf = require('../lib/sf');
const store = require('../lib/store');
const xlsx = require('../lib/xlsx');
const { parseFile } = require('../lib/parsers');

const lc = (s) => String(s ?? '').toLowerCase().trim();
const key = (s) => lc(s).replace(/[^a-z0-9]/g, '');
const norm = (s) => lc(s).replace(/[^a-z0-9# ]+/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- reading the document ----------

/** What a table column means, judged by its heading. The first match wins. */
const ROLES = [
  ['no', /^(no|#|sr|s no|sl no|sno|step no|step number|step id|step #|seq|sequence|id|ref)$/],
  ['section', /^(phase|section|module|area|team|stage|group|category of work)$/],
  ['type', /^(component type|metadata type|type|object type|item type|category)$/],
  ['object', /^(object|sobject|object name|object api name|object api)$/],
  ['field', /^(field|field name|field api name|field api)$/],
  ['expected', /(expected|outcome|acceptance|verification|how to verify|validate)/],
  ['text', /(step|description|action|task|activit|instruction|detail|what to do|manual|configuration|requirement|summary)/],
  ['name', /(name|api|label|component|item|element)/],
];
const roleOf = (h) => { const t = norm(h); if (!t) return null; const hit = ROLES.find(([, re]) => re.test(t)); return hit ? hit[0] : null; };

function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const cells = rows[i] || [];
    if (cells.filter((c) => /^\d+$/.test(String(c).trim())).length) continue;
    const roles = cells.map(roleOf);
    if (roles.filter(Boolean).length >= 2 && (roles.includes('text') || roles.includes('name'))) return { index: i, roles, cells };
  }
  return null;
}

const ACTION_START = /^(step\s*\d+[:.)-]?\s*)?(create|add|enable|disable|activate|deactivate|assign|run|execute|schedule|configure|update|set|verify|check|confirm|install|import|load|deploy|publish|remove|delete|map|grant|invite|turn|upload|migrate|reset|rebuild|refresh|test|review|validate|ensure|make sure)\b/i;

/** Every step in the document, with the section it sits under. */
function readSteps(doc) {
  const steps = [];
  let section = '';
  const add = (s) => { if (s.text || s.name) steps.push({ ...s, section: s.section || section, n: steps.length + 1 }); };
  for (const b of doc.blocks || []) {
    if (b.type === 'heading') { section = b.text; continue; }
    if (b.type === 'paragraph') {
      const t = b.text.replace(/^(step\s*)?\d+\s*[.):-]\s*/i, '').trim();
      if (t.length >= 6 && (b.list || /^(step\s*)?\d+\s*[.):-]/i.test(b.text) || ACTION_START.test(t))) add({ text: t });
      continue;
    }
    if (b.type !== 'table') continue;
    const rows = b.rows.filter((r) => r.some((c) => String(c).trim()));
    const head = findHeader(rows);
    if (head) {
      const col = (role) => head.roles.map((r, i) => (r === role ? i : -1)).filter((i) => i >= 0);
      const pick = (r, role) => col(role).map((i) => String(r[i] ?? '').trim()).filter(Boolean).join(' ');
      const textCols = col('text');
      let rowSection = '';
      for (const r of rows.slice(head.index + 1)) {
        const filled = r.filter((c) => String(c).trim());
        if (filled.length === 1 && r.length > 1 && !pick(r, 'text')) { rowSection = String(filled[0]).trim(); continue; } // a lone cell is a sub-heading
        const text = textCols.map((i) => String(r[i] ?? '').trim()).filter(Boolean).join(' - ');
        const name = pick(r, 'name');
        if (!text && !name) continue;
        add({ text: text || [pick(r, 'type'), name].filter(Boolean).join(' '), name, type: pick(r, 'type'), object: pick(r, 'object'), field: pick(r, 'field'), expected: pick(r, 'expected'), section: pick(r, 'section') || rowSection, ref: pick(r, 'no') });
      }
    } else {
      for (const r of rows) {
        const cells = r.map((c) => String(c).trim()).filter(Boolean);
        const text = cells.slice().sort((a, c) => c.length - a.length)[0];
        if (text && text.length >= 6) add({ text, ref: /^\d+$/.test(cells[0]) ? cells[0] : '' });
      }
    }
  }
  return steps;
}

// ---------- understanding a step ----------

const TYPE_NAMES = {
  apexclass: 'Apex class', apextrigger: 'Apex trigger', flow: 'Flow', permissionset: 'Permission set', permissionsetgroup: 'Permission set group', profile: 'Profile', queue: 'Queue', group: 'Public group',
  role: 'Role', emailtemplate: 'Email template', report: 'Report', dashboard: 'Dashboard', recordtype: 'Record type', validationrule: 'Validation rule', customlabel: 'Custom label',
  custompermission: 'Custom permission', namedcredential: 'Named credential', remotesite: 'Remote site', scheduledjob: 'Scheduled job', custommetadata: 'Custom metadata type', field: 'Field', object: 'Object',
};
const TYPE_ALIASES = {
  apexclass: 'apexclass', class: 'apexclass', apextrigger: 'apextrigger', trigger: 'apextrigger', flow: 'flow', flowdefinition: 'flow', processbuilder: 'flow', permissionset: 'permissionset', ps: 'permissionset',
  permissionsetgroup: 'permissionsetgroup', profile: 'profile', queue: 'queue', group: 'group', publicgroup: 'group', role: 'role', userrole: 'role', emailtemplate: 'emailtemplate', report: 'report', dashboard: 'dashboard',
  recordtype: 'recordtype', validationrule: 'validationrule', customlabel: 'customlabel', customlabels: 'customlabel', custompermission: 'custompermission', namedcredential: 'namedcredential',
  remotesitesetting: 'remotesite', remotesite: 'remotesite', scheduledjob: 'scheduledjob', scheduledapex: 'scheduledjob', custommetadata: 'custommetadata', custommetadatatype: 'custommetadata',
  customfield: 'field', field: 'field', customobject: 'object', object: 'object', sobject: 'object',
};
const TYPE_PATTERNS = [
  ['permissionsetgroup', /permission set group/i],
  ['permissionset', /permission ?sets?\b|\bPS\b/i],
  ['validationrule', /validation rules?/i],
  ['scheduledjob', /scheduled (apex|job|batch)|schedule (the |a )?(apex |batch )?(job|batch)|\bcron\b/i],
  ['flow', /\bflows?\b|process builder|screen flow|record-?triggered/i],
  ['apextrigger', /\btriggers?\b/i],
  ['apexclass', /apex class(es)?|\bclass(es)?\b|batch class|queueable|schedulable/i],
  ['profile', /\bprofiles?\b/i],
  ['queue', /\bqueues?\b/i],
  ['group', /public groups?/i],
  ['role', /\broles?\b|role hierarchy/i],
  ['emailtemplate', /email templates?/i],
  ['dashboard', /\bdashboards?\b/i],
  ['report', /\breports?\b/i],
  ['recordtype', /record ?types?/i],
  ['customlabel', /custom labels?/i],
  ['custompermission', /custom permissions?/i],
  ['namedcredential', /named credentials?/i],
  ['remotesite', /remote sites?/i],
  ['custommetadata', /custom metadata/i],
  ['field', /\bfields?\b/i],
  ['object', /\bobjects?\b/i],
];
const typeFromColumn = (t) => TYPE_ALIASES[key(t)] || null;
const typeFromText = (t) => { const hit = TYPE_PATTERNS.find(([, re]) => re.test(t)); return hit ? hit[0] : null; };

// Words that look like component names (PascalCase, names with underscores) but are not.
const STOP = new Set(['salesforce', 'sharepoint', 'javascript', 'lightning', 'healthcloud', 'lifesciences', 'microsoft', 'powershell', 'workbench', 'servicenow', 'excel', 'sandbox', 'production', 'github', 'gitlab', 'devops',
  'postdeployment', 'predeployment', 'userstory', 'testclass', 'setup', 'apexclass', 'apextrigger', 'permissionset', 'recordtype', 'customlabel', 'customfield', 'customobject', 'validationrule', 'emailtemplate']);

/** Names a step talks about: quoted text, API names (with underscores or __c) and, as a weaker hint, PascalCase words. */
function namesIn(text) {
  const out = [];
  const seen = new Set();
  const push = (name, how) => { const k = key(name); if (k.length >= 3 && !seen.has(k) && !STOP.has(k)) { seen.add(k); out.push({ name: name.trim(), how }); } };
  for (const m of text.matchAll(/["\u201c`]([^"\u201d`\n]{2,80})["\u201d`]/g)) push(m[1], 'quoted');
  for (const m of text.matchAll(/(?<![A-Za-z0-9])'([^'\n]{2,60})'(?![A-Za-z0-9])/g)) push(m[1], 'quoted');
  for (const m of text.matchAll(/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+(?:__[a-z]+)?\b|\b[A-Za-z][A-Za-z0-9]*__[a-z]{1,3}\b/g)) push(m[0], 'api');
  for (const m of text.matchAll(/\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+\b/g)) push(m[0], 'guess');
  return out;
}

const splitNames = (s) => String(s || '').split(/[\n;,]+/).map((x) => x.trim()).filter((x) => x.length >= 2);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

/**
 * Turns a step into the things Stratos can look up. Each target says what to look up and how sure the document was about
 * the name (`how`): a name from a column, quotes or an API name is firm, a guess from a PascalCase word is not.
 */
function plan(step) {
  const text = step.text || '';
  const type = typeFromColumn(step.type) || typeFromText(`${step.type || ''} ${text}`);
  const expectInactive = /\b(deactivate|disable|turn off|inactive)\b/i.test(text);
  const expectActive = !expectInactive && /\b(activate|activated|enable|enabled|turn on|active)\b/i.test(text);
  const targets = [];
  const used = new Set();

  // Fields: Object.Field__c written in the step, or an Object column plus a Field column.
  for (const m of text.matchAll(/\b([A-Za-z][A-Za-z0-9_]*)\.([A-Za-z][A-Za-z0-9_]*__c)\b/g)) { targets.push({ kind: 'field', object: m[1], field: m[2], how: 'api' }); used.add(key(m[1])); used.add(key(m[2])); used.add(key(m[0])); }
  if (step.field && (step.object || /\./.test(step.field))) {
    const [o, f] = /\./.test(step.field) ? step.field.split('.') : [step.object, step.field];
    for (const one of splitNames(f)) targets.push({ kind: 'field', object: o, field: one, how: 'column' });
    used.add(key(step.field));
  }

  const explicit = splitNames(step.name).map((name) => ({ name, how: 'column' }));
  const found = namesIn(text).filter((n) => !used.has(key(n.name)));
  const names = (explicit.length ? explicit : found);
  const kind = type && type !== 'field' ? type : null;

  for (const n of names) {
    if (used.has(key(n.name))) continue;
    if (/__mdt$/i.test(n.name)) { targets.push({ kind: 'custommetadata', name: n.name, how: n.how }); continue; }
    if (type === 'field') { targets.push(step.object ? { kind: 'field', object: step.object, field: n.name, how: n.how } : { kind: 'fieldNoObject', name: n.name, how: n.how }); continue; }
    if (/__(c|e|x|b)$/i.test(n.name)) { targets.push({ kind: 'object', name: n.name, how: n.how }); continue; }
    if (kind) targets.push({ kind, name: n.name, how: n.how });
  }

  // Assigning a permission set to a named person adds a second thing to confirm.
  const email = (text.match(EMAIL) || [])[0];
  if (email && targets.some((t) => t.kind === 'permissionset') && /\bassign/i.test(text)) targets.push({ kind: 'assignment', email, names: targets.filter((t) => t.kind === 'permissionset').map((t) => t.name), how: 'api' });

  const unique = [];
  const seen = new Set();
  for (const t of targets) { const k = `${t.kind}:${key(t.name || '')}:${key(t.object || '')}${key(t.field || '')}`; if (!seen.has(k)) { seen.add(k); unique.push(t); } }
  return { type, targets: unique, expectActive, expectInactive, hadNames: names.length > 0 };
}

// ---------- looking things up in the org ----------

const LOOKUPS = {
  flow: { soql: (l) => `SELECT ApiName, Label, IsActive FROM FlowDefinitionView WHERE ApiName IN (${l}) OR Label IN (${l})`, keys: ['ApiName', 'Label'], active: (r) => !!r.IsActive },
  apexclass: { soql: (l) => `SELECT Name, Status FROM ApexClass WHERE Name IN (${l})`, keys: ['Name'], active: (r) => r.Status === 'Active' },
  apextrigger: { soql: (l) => `SELECT Name, Status FROM ApexTrigger WHERE Name IN (${l})`, keys: ['Name'], active: (r) => r.Status === 'Active' },
  permissionset: { soql: (l) => `SELECT Name, Label FROM PermissionSet WHERE IsOwnedByProfile = false AND (Name IN (${l}) OR Label IN (${l}))`, keys: ['Name', 'Label'] },
  permissionsetgroup: { soql: (l) => `SELECT DeveloperName, MasterLabel, Status FROM PermissionSetGroup WHERE DeveloperName IN (${l}) OR MasterLabel IN (${l})`, keys: ['DeveloperName', 'MasterLabel'] },
  profile: { soql: (l) => `SELECT Name FROM Profile WHERE Name IN (${l})`, keys: ['Name'] },
  queue: { soql: (l) => `SELECT Name, DeveloperName FROM Group WHERE Type = 'Queue' AND (Name IN (${l}) OR DeveloperName IN (${l}))`, keys: ['Name', 'DeveloperName'] },
  group: { soql: (l) => `SELECT Name, DeveloperName FROM Group WHERE Type = 'Regular' AND (Name IN (${l}) OR DeveloperName IN (${l}))`, keys: ['Name', 'DeveloperName'] },
  role: { soql: (l) => `SELECT Name, DeveloperName FROM UserRole WHERE Name IN (${l}) OR DeveloperName IN (${l})`, keys: ['Name', 'DeveloperName'] },
  emailtemplate: { soql: (l) => `SELECT Name, DeveloperName, IsActive FROM EmailTemplate WHERE Name IN (${l}) OR DeveloperName IN (${l})`, keys: ['Name', 'DeveloperName'], active: (r) => !!r.IsActive },
  report: { soql: (l) => `SELECT Name, DeveloperName FROM Report WHERE Name IN (${l}) OR DeveloperName IN (${l})`, keys: ['Name', 'DeveloperName'] },
  dashboard: { soql: (l) => `SELECT Title, DeveloperName FROM Dashboard WHERE Title IN (${l}) OR DeveloperName IN (${l})`, keys: ['Title', 'DeveloperName'] },
  recordtype: { soql: (l) => `SELECT Name, DeveloperName, SobjectType, IsActive FROM RecordType WHERE Name IN (${l}) OR DeveloperName IN (${l})`, keys: ['Name', 'DeveloperName'], active: (r) => !!r.IsActive },
  validationrule: { tooling: true, soql: (l) => `SELECT ValidationName, Active FROM ValidationRule WHERE ValidationName IN (${l})`, keys: ['ValidationName'], active: (r) => !!r.Active },
  customlabel: { tooling: true, soql: (l) => `SELECT Name FROM ExternalString WHERE Name IN (${l})`, keys: ['Name'] },
  custompermission: { soql: (l) => `SELECT DeveloperName, MasterLabel FROM CustomPermission WHERE DeveloperName IN (${l}) OR MasterLabel IN (${l})`, keys: ['DeveloperName', 'MasterLabel'] },
  namedcredential: { soql: (l) => `SELECT DeveloperName, MasterLabel FROM NamedCredential WHERE DeveloperName IN (${l}) OR MasterLabel IN (${l})`, keys: ['DeveloperName', 'MasterLabel'] },
  remotesite: { tooling: true, soql: (l) => `SELECT SiteName, IsActive FROM RemoteProxy WHERE SiteName IN (${l})`, keys: ['SiteName'], active: (r) => !!r.IsActive },
  scheduledjob: { soql: (l) => `SELECT CronJobDetail.Name, State FROM CronTrigger WHERE CronJobDetail.Name IN (${l})`, keys: [(r) => r.CronJobDetail && r.CronJobDetail.Name], active: (r) => ['WAITING', 'ACQUIRED', 'EXECUTING', 'PAUSED', 'BLOCKED', 'PAUSED_BLOCKED'].includes(r.State) },
};

const isActiveWord = (flag) => (flag ? 'active' : 'not active');

/** Looks up a named component of one type. Names found in the org are matched on API name or label, ignoring case. */
async function lookup(c, kind, name, ctx) {
  const def = LOOKUPS[kind];
  const label = TYPE_NAMES[kind] || kind;
  const rows = await sf.query(c, def.soql(sf.soqlList([name])), { tooling: !!def.tooling });
  const hit = rows.find((r) => def.keys.some((k) => key(typeof k === 'function' ? k(r) : r[k]) === key(name)));
  if (!hit) return { status: 'missing', detail: `${label} "${name}" was not found in the org.` };
  if (def.active && (ctx.expectActive || ctx.expectInactive)) {
    const on = def.active(hit);
    if (ctx.expectActive && !on) return { status: 'fail', detail: `${label} "${name}" exists but is ${isActiveWord(false)}, and the step says to activate it.` };
    if (ctx.expectInactive && on) return { status: 'fail', detail: `${label} "${name}" exists but is still ${isActiveWord(true)}, and the step says to deactivate it.` };
    return { status: 'pass', detail: `${label} "${name}" exists and is ${isActiveWord(on)}, as the step says.` };
  }
  if (def.active) return { status: 'pass', detail: `${label} "${name}" exists (${isActiveWord(def.active(hit))}).` };
  return { status: 'pass', detail: `${label} "${name}" exists.` };
}

async function checkTarget(c, t, ctx) {
  try {
    if (t.kind === 'object' || t.kind === 'custommetadata') {
      const all = await sf.describeGlobal(c);
      const hit = all.find((o) => key(o.name) === key(t.name) || key(o.label) === key(t.name));
      if (!hit) return { status: 'missing', detail: `${t.kind === 'custommetadata' ? 'Custom metadata type' : 'Object'} "${t.name}" was not found in the org.` };
      return { status: 'pass', detail: `${t.kind === 'custommetadata' ? 'Custom metadata type' : 'Object'} "${hit.name}" exists.` };
    }
    if (t.kind === 'field') {
      const all = await sf.describeGlobal(c);
      const obj = all.find((o) => key(o.name) === key(t.object) || key(o.label) === key(t.object));
      if (!obj) return { status: 'missing', detail: `Object "${t.object}" was not found, so field ${t.field} cannot exist.` };
      const d = await sf.describe(c, obj.name);
      const f = d.fields.find((x) => key(x.name) === key(t.field) || key(x.label) === key(t.field));
      return f ? { status: 'pass', detail: `Field ${obj.name}.${f.name} exists (${f.type}).` } : { status: 'missing', detail: `Field "${t.field}" was not found on ${obj.name}.` };
    }
    if (t.kind === 'fieldNoObject') return { status: 'manual', detail: `Field "${t.name}": the step does not say which object it is on. Add the object (Object.Field) to check it automatically.` };
    if (t.kind === 'assignment') {
      const names = t.names.map((n) => n.trim());
      const l = sf.soqlList(names);
      const rows = await sf.query(c, `SELECT PermissionSet.Name, PermissionSet.Label, Assignee.Username FROM PermissionSetAssignment WHERE (PermissionSet.Name IN (${l}) OR PermissionSet.Label IN (${l})) AND (Assignee.Username = '${sf.soqlEscape(t.email)}' OR Assignee.Email = '${sf.soqlEscape(t.email)}')`);
      const have = rows.map((r) => r.PermissionSet);
      const missing = names.filter((n) => !have.some((p) => key(p.Name) === key(n) || key(p.Label) === key(n)));
      return missing.length ? { status: 'missing', detail: `${t.email} does not have: ${missing.join(', ')}.` } : { status: 'pass', detail: `${t.email} has ${names.join(', ')}.` };
    }
    if (LOOKUPS[t.kind]) return await lookup(c, t.kind, t.name, ctx);
    return { status: 'manual', detail: `${t.name || t.kind}: this kind of item cannot be looked up automatically.` };
  } catch (e) {
    const m = /INVALID_TYPE|sObject type '(\w+)' is not supported|not supported/i.test(e.message);
    return { status: 'error', detail: `${TYPE_NAMES[t.kind] || t.kind} "${t.name || t.field}" could not be checked: ${m ? 'this org does not support looking that up' : e.message}` };
  }
}

/** A step that names nothing to look up still gets a clear reason, so the person knows why it is manual. */
function manualReason(step, p) {
  const t = step.text || '';
  if (/\b(load|import|migrate|upload)\b.*\b(data|records?|csv|file)\b|\bdata (load|migration)\b/i.test(t)) return 'A data load cannot be confirmed from the document alone. Check the record counts in the org.';
  if (/\b(notify|inform|email|send|communicate|sign.?off|approve|approval|handover|announce|document|raise|log a)\b/i.test(t) && !p.hadNames) return 'This is an action by a person (a notification, approval or sign-off), not a setting in the org.';
  if (/\b(user|users|login|log in|access|test)\b/i.test(t) && !p.hadNames) return 'This needs someone to try it in the org. Stratos cannot confirm it from settings.';
  if (!p.type && p.hadNames) return 'A name was found in this step, but not what kind of component it is. Add a "Type" column (for example Flow or Apex class), or say it in the step, and Stratos can check it.';
  if (!p.type && !p.hadNames) return 'No component name was found in this step. Add the API name in a "Name" column, or put the name in quotes, and Stratos can check it next time.';
  if (p.type && !p.hadNames) return `The step mentions a ${(TYPE_NAMES[p.type] || p.type).toLowerCase()} but does not name it. Put the name in quotes, or add a "Name" column, and Stratos can check it.`;
  return 'Stratos could not tell what to look up for this step. Confirm it by hand.';
}

/** Folds the answers for a step's targets into one result for the step. */
function judge(targets) {
  const bad = targets.filter((t) => t.status === 'fail' || t.status === 'missing' && t.how !== 'guess');
  const guessMissing = targets.filter((t) => t.status === 'missing' && t.how === 'guess');
  const pass = targets.filter((t) => t.status === 'pass');
  const manual = targets.filter((t) => t.status === 'manual' || t.status === 'error' || guessMissing.includes(t));
  // A guessed name that is not in the org is more likely a word than a component: ask a person instead of failing.
  for (const t of guessMissing) { t.status = 'manual'; t.detail = `${t.detail} It was picked out of the step text, so confirm it is a real component name.`; }
  if (bad.length) return 'failed';
  if (pass.length && manual.length) return 'partial';
  if (pass.length) return 'verified';
  if (targets.some((t) => t.status === 'error')) return 'error';
  return 'manual';
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

const STATUS_TEXT = { verified: 'Verified', failed: 'Not found', partial: 'Partly verified', manual: 'Verify manually', error: 'Could not check' };

async function checkSteps({ org, fileName, content }) {
  const buf = Buffer.from(content, 'base64');
  const doc = parseFile(fileName, buf);
  if (doc.kind !== 'document') throw Object.assign(new Error(`${fileName} is not a Word, Excel or PDF document. Upload the file that lists the manual post-deployment steps (.xlsx, .docx or .pdf).`), { status: 400 });
  const steps = readSteps(doc);
  if (!steps.length) throw Object.assign(new Error(`No steps were found in ${fileName}. Use one row per step in Excel, or a numbered or bulleted list in Word.`), { status: 400 });
  const c = await sf.getConn(org);
  c.cache = new Map();
  const started = Date.now();
  const before = c.calls || 0;

  const results = await pool(steps, 4, async (step) => {
    const p = plan(step);
    const targets = [];
    for (const t of p.targets) {
      const r = await checkTarget(c, t, p);
      targets.push({ kind: t.kind, label: TYPE_NAMES[t.kind] || (t.kind === 'assignment' ? 'Assignment' : t.kind), name: t.name || (t.object ? `${t.object}.${t.field}` : t.field), how: t.how, ...r });
    }
    const status = targets.length ? judge(targets) : 'manual';
    const manual = status === 'manual' && !targets.length ? manualReason(step, p) : '';
    const needs = targets.filter((t) => t.status === 'manual' || t.status === 'error').map((t) => t.detail);
    return {
      n: step.n, ref: step.ref || '', section: step.section || '', text: step.text, status, statusLabel: STATUS_TEXT[status],
      type: p.type ? TYPE_NAMES[p.type] : '', targets, manualNote: manual || (needs.length ? needs.join(' ') : ''),
    };
  });

  const count = (s) => results.filter((r) => r.status === s).length;
  const summary = {
    total: results.length, verified: count('verified'), failed: count('failed'), partial: count('partial'), manual: count('manual'), error: count('error'),
  };
  summary.needsManual = summary.manual + summary.partial + summary.error;
  summary.score = summary.total ? Math.round((summary.verified / summary.total) * 100) : 0;
  summary.checked = summary.total - summary.manual;
  const rows = results.map((r) => ({
    step: r.n, ref: r.ref, section: r.section, instruction: r.text, result: r.statusLabel,
    confirmed: r.targets.filter((t) => t.status === 'pass').map((t) => t.detail).join(' | '),
    notFound: r.targets.filter((t) => t.status === 'fail' || t.status === 'missing').map((t) => t.detail).join(' | '),
    verifyManually: r.manualNote,
  }));
  const run = store.saveRun({
    kind: 'pd-steps', title: `${fileName} vs ${c.alias || c.username}`, org: sf.orgInfo(c), fileName, durationMs: Date.now() - started, apiCalls: (c.calls || 0) - before,
    summary, steps: results, rows,
  });
  return run;
}

/** Excel workbook of a finished check: one sheet for the steps and one with only what still needs a person. */
function excel(run) {
  const tone = (r) => ({ verified: 'ok', failed: 'bad', partial: 'warn', manual: 'muted', error: 'warn' }[r.status]);
  const detail = (r) => r.targets.map((t) => `${t.status === 'pass' ? '✔' : t.status === 'fail' || t.status === 'missing' ? '✖' : '•'} ${t.detail}`).join('\n');
  const cols = [
    { label: '#', width: 6, get: (r) => r.n }, { label: 'Section', width: 20, get: (r) => r.section }, { label: 'Step in the document', width: 60, get: (r) => r.text },
    { label: 'Result', width: 16, get: (r) => r.statusLabel }, { label: 'What Stratos found in the org', width: 70, get: detail }, { label: 'Verify manually', width: 55, get: (r) => r.manualNote },
  ];
  const todo = run.steps.filter((r) => r.status !== 'verified');
  return xlsx.workbook([
    { name: 'Steps', columns: cols, rows: run.steps, tone },
    { name: 'Needs attention', columns: cols, rows: todo.length ? todo : [{ n: '', section: '', text: 'Every step was verified in the org.', statusLabel: '', targets: [], manualNote: '' }], tone },
  ]);
}

module.exports = { checkSteps, readSteps, plan, excel, STATUS_TEXT };
