'use strict';
// Quality tools driven by Cursor:
//   Test cases     a Jira story (or pasted text) becomes test cases written by Cursor, exported to Excel.
//   Validate       uploaded test cases are checked against an org: Cursor plans read-only checks for each case,
//                  Stratos runs them in the org as the chosen user, Cursor judges the evidence and recommends fixes.
// Both run as resumable jobs. Jira credentials are kept per person, encrypted, in their own workspace.
const dns = require('dns').promises;
const net = require('net');
const fs = require('fs');
const jobs = require('../../lib/jobs');
const secret = require('../../lib/secret');
const netca = require('../../lib/netca');
const xlsx = require('../../lib/xlsx');
const { config } = require('../../lib/auth');

// ---------- Jira ----------
const PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^0\./, /^::1$/, /^f[cd]/i, /^fe80/i, /^::ffff:(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./i];
/** On a hosted server, Jira must be a public https address (or listed in STRATOS_JIRA_HOSTS), so nobody can make the server call internal systems. */
async function safeBase(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { throw Object.assign(new Error('Enter the Jira address, for example https://yourcompany.atlassian.net'), { status: 400 }); }
  if (u.protocol !== 'https:') throw Object.assign(new Error('Jira must be an https:// address.'), { status: 400 });
  const base = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  if (!config.hosted) return base;
  const allowed = String(process.env.STRATOS_JIRA_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allowed.includes(u.hostname.toLowerCase())) return base;
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw Object.assign(new Error(`Cannot find ${u.hostname}.`), { status: 400 });
  if (/^localhost$/i.test(u.hostname) || addrs.some((a) => PRIVATE.some((re) => re.test(a.address)))) throw Object.assign(new Error('This server only connects to public Jira addresses. The administrator can allow an internal Jira with STRATOS_JIRA_HOSTS.'), { status: 400 });
  return base;
}

function jiraConf(store) {
  const j = store.getSettings().jira;
  return j && j.base ? { ...j, token: secret.open(j.token) } : null;
}

async function jiraGet(conf, pathname) {
  if (!conf || !conf.token) throw Object.assign(new Error('Connect Jira first (Test cases page, Jira card).'), { status: 400 });
  const base = await safeBase(conf.base);
  const auth = conf.authType === 'server' ? `Bearer ${conf.token}` : `Basic ${Buffer.from(`${conf.email}:${conf.token}`).toString('base64')}`;
  let res;
  try { res = await fetch(`${base}${pathname}`, { headers: { Accept: 'application/json', Authorization: auth }, redirect: 'error', signal: AbortSignal.timeout(20000) }); } catch (e) { throw new Error(netca.explain(e) || `Cannot reach Jira: ${e.message}`); }
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Jira refused the sign-in. Check the email and API token (Jira Cloud) or the personal access token (Jira Server).'), { status: 400 });
  if (res.status === 404) throw Object.assign(new Error('Jira says this was not found. Check the issue key and that you can open it in Jira.'), { status: 404 });
  if (!res.ok) throw new Error(`Jira answered ${res.status}`);
  return res.json();
}

/** Atlassian Document Format (Jira Cloud rich text) to plain text. */
function adfText(n) {
  if (n == null) return '';
  if (typeof n === 'string') return n;
  if (Array.isArray(n)) return n.map(adfText).join('');
  if (n.type === 'text') return n.text || '';
  const inner = adfText(n.content || []);
  if (['paragraph', 'heading'].includes(n.type)) return `${inner}\n`;
  if (n.type === 'listItem') return `- ${inner.trim()}\n`;
  if (n.type === 'hardBreak') return '\n';
  return inner;
}
const textOf = (v) => (v == null ? '' : typeof v === 'string' ? v : typeof v === 'object' && v.type === 'doc' ? adfText(v) : typeof v === 'object' && v.value ? String(v.value) : Array.isArray(v) ? v.map(textOf).join(', ') : '');

const KEY = /^[A-Z][A-Z0-9_]+-\d+$/i;
async function readIssue(store, key) {
  if (!KEY.test(String(key || '').trim())) throw Object.assign(new Error('That does not look like a Jira key. Use the form ABC-123.'), { status: 400 });
  const conf = jiraConf(store);
  const k = String(key).trim().toUpperCase();
  const r = await jiraGet(conf, `/rest/api/2/issue/${encodeURIComponent(k)}?expand=names&fields=*all`);
  const f = r.fields || {};
  const names = r.names || {};
  const accId = Object.keys(names).find((id) => /acceptance/i.test(names[id]));
  return {
    key: r.key || k, url: `${conf.base}/browse/${r.key || k}`, title: f.summary || '', type: f.issuetype && f.issuetype.name, status: f.status && f.status.name, priority: f.priority && f.priority.name,
    labels: f.labels || [], components: (f.components || []).map((c) => c.name), description: textOf(f.description).slice(0, 12000), acceptance: accId ? textOf(f[accId]).slice(0, 8000) : '',
  };
}

// ---------- Cursor helpers ----------
function parseJson(text) {
  const s = String(text || '');
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  const body = fence ? fence[1] : s;
  const start = body.search(/[[{]/);
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  if (start < 0 || end < start) throw new Error('Cursor did not answer with JSON');
  return JSON.parse(body.slice(start, end + 1));
}
async function askJson(ai, store, prompt) {
  const model = store.getSettings().aiModel || ai.DEFAULT_MODEL;
  let last;
  for (let i = 0; i < 2; i++) {
    const r = await ai.ask(i ? `${prompt}\n\nYour previous answer was not valid JSON. Reply with the JSON object only, nothing else.` : prompt, { model });
    try { return parseJson(r.text); } catch (e) { last = e; }
  }
  throw last;
}
const str = (v, n = 2000) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n);

// ---------- test cases from a story ----------
const TC_TYPES = ['Positive', 'Negative', 'Boundary', 'Security', 'Regression', 'Integration'];
function cleanCase(t, i) {
  const steps = Array.isArray(t.steps) ? t.steps.map((s) => str(s, 500)).filter(Boolean) : str(t.steps).split(/\n+/).map((s) => s.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
  return {
    id: str(t.id, 20) || `TC-${String(i + 1).padStart(3, '0')}`, title: str(t.title, 300), type: TC_TYPES.find((x) => x.toLowerCase() === String(t.type || '').toLowerCase()) || str(t.type, 30) || 'Positive',
    priority: /high/i.test(t.priority) ? 'High' : /low/i.test(t.priority) ? 'Low' : 'Medium', persona: str(t.persona, 120), preconditions: str(t.preconditions, 1500),
    steps: steps.slice(0, 25), expected: str(t.expected, 1500), area: str(t.area, 120), automatable: /^y/i.test(t.automatable) ? 'Yes' : /^n/i.test(t.automatable) ? 'No' : '',
  };
}

function testcaseSteps(ctx) {
  const { sf, store, ai } = ctx;
  return [
    {
      id: 'story', label: 'Read the story', stopOnFail: true,
      async run(job, step, h) {
        if (job.input.jiraKey) {
          h.progress(30, `Reading ${job.input.jiraKey} from Jira`);
          const story = await readIssue(store, job.input.jiraKey);
          h.keep({ story });
          return { status: 'passed', detail: `${story.key}: ${story.title}${story.acceptance ? ' · acceptance criteria found' : ''}` };
        }
        const story = { key: null, title: str(job.input.story && job.input.story.title, 300) || 'Pasted story', description: str(job.input.story && job.input.story.text, 12000), acceptance: '' };
        if (!story.description) return { status: 'failed', detail: 'The story is empty.' };
        h.keep({ story });
        return { status: 'passed', detail: story.title };
      },
    },
    {
      id: 'org', label: 'Look at the org',
      async run(job, step, h) {
        if (!job.input.org) return { status: 'skipped', detail: 'No org chosen. Test cases use general Salesforce terms.' };
        h.progress(40, `Reading objects in ${job.input.org}`);
        const c = await sf.getConn(job.input.org);
        const objs = (await sf.describeGlobal(c)).filter((o) => o.custom).map((o) => o.name).slice(0, 200);
        h.keep({ orgObjects: objs });
        return { status: 'passed', detail: `${objs.length} custom object(s) found to make the cases specific` };
      },
    },
    {
      id: 'write', label: 'Write test cases with Cursor', stopOnFail: true,
      async run(job, step, h) {
        const s = job.state.story;
        const count = Math.min(40, Math.max(3, Number(job.input.count) || 12));
        h.progress(30, 'Cursor is writing the test cases');
        const out = await askJson(ai, store, [
          'You are a senior Salesforce QA engineer. Write test cases for the user story below.',
          `Write about ${count} cases. Cover every acceptance criterion with at least one positive case and, where it makes sense, a negative case. Include field validation, who can and cannot do it (profiles or permission sets), boundary values and regression risks.${job.input.focus ? ` Focus especially on: ${str(job.input.focus, 400)}.` : ''}`,
          'Return ONLY JSON in this shape: {"summary":"one paragraph on what is covered and what is out of scope","testCases":[{"id":"TC-001","title":"","type":"Positive|Negative|Boundary|Security|Regression|Integration","priority":"High|Medium|Low","persona":"profile, role or permission set that runs it","preconditions":"","steps":["step 1","step 2"],"expected":"","area":"object or feature","automatable":"Yes|No"}]}',
          `Story${s.key ? ` ${s.key}` : ''}: ${s.title}`,
          s.type ? `Type: ${s.type}. Priority: ${s.priority || 'n/a'}. Components: ${(s.components || []).join(', ') || 'n/a'}.` : '',
          `Description:\n${s.description || '(none)'}`,
          s.acceptance ? `Acceptance criteria:\n${s.acceptance}` : '',
          job.state.orgObjects ? `Custom objects in the target org: ${job.state.orgObjects.join(', ')}` : '',
        ].filter(Boolean).join('\n\n'));
        const cases = (Array.isArray(out) ? out : out.testCases || []).map(cleanCase).filter((t) => t.title);
        if (!cases.length) return { status: 'failed', detail: 'Cursor returned no test cases. Try again or add more detail to the story.' };
        h.keep({ testCases: cases, coverage: str(out.summary, 2000) });
        return { status: 'passed', detail: `${cases.length} test case(s) written` };
      },
    },
  ];
}

function testcaseFinish({ store }) {
  return async (job) => {
    const st = job.state;
    const by = (k) => st.testCases.filter((t) => t.type === k).length;
    const run = store.saveRun({
      kind: 'testcases', title: `Test cases: ${st.story.key ? `${st.story.key} ` : ''}${st.story.title}`.slice(0, 160), jobId: job.id, story: st.story, coverage: st.coverage,
      org: job.input.org ? { username: job.input.org, alias: null } : null, durationMs: Date.now() - new Date(job.createdAt).getTime(), testCases: st.testCases,
      summary: { total: st.testCases.length, jiraKey: st.story.key || null, positive: by('Positive'), negative: by('Negative'), boundary: by('Boundary'), security: by('Security'), other: st.testCases.length - by('Positive') - by('Negative') - by('Boundary') - by('Security'), high: st.testCases.filter((t) => t.priority === 'High').length },
    });
    return { runId: run.id, outcome: { label: `${st.testCases.length} test cases ready`, tone: 'ok', text: 'Download them as Excel, or validate them against an org.' } };
  };
}

// ---------- reading uploaded test cases ----------
function csvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim()));
}
const COLS = { id: /^(id|#|tc|test\s*(case)?\s*(id|no|number|#))$/i, title: /title|summary|scenario|name|test\s*case$|description/i, steps: /step/i, expected: /expected|result/i, preconditions: /pre.?cond|setup|given/i, persona: /persona|run\s*as|profile|role|user/i, type: /^type$|category/i, priority: /priority/i };
function casesFromTable(rows) {
  const hi = rows.findIndex((r) => r.some((c) => COLS.title.test(c)) && r.some((c) => COLS.steps.test(c) || COLS.expected.test(c)));
  if (hi < 0) return [];
  const head = rows[hi];
  const at = {};
  for (const [k, re] of Object.entries(COLS)) { const i = head.findIndex((c, ci) => re.test(String(c).trim()) && !Object.values(at).includes(ci)); if (i >= 0) at[k] = i; }
  return rows.slice(hi + 1).map((r, i) => cleanCase({
    id: r[at.id], title: r[at.title], steps: r[at.steps], expected: r[at.expected], preconditions: r[at.preconditions], persona: r[at.persona], type: r[at.type], priority: r[at.priority],
  }, i)).filter((t) => t.title);
}
function readCases(parsers, name, buf) {
  if (/\.csv$/i.test(name)) return casesFromTable(csvRows(buf.toString('utf8').replace(/^\ufeff/, '')));
  const doc = parsers.parseFile(name, buf);
  const tables = [...(doc.sheets || []).map((s) => s.rows), ...(doc.blocks || []).filter((b) => b.type === 'table' && !doc.sheets).map((b) => b.rows)];
  for (const t of tables) { const c = casesFromTable(t); if (c.length) return c; }
  return [];
}

// ---------- read-only org checks planned by Cursor ----------
const NAME = /^[\w.]{1,120}$/;
const ACCESS = { read: 'PermissionsRead', create: 'PermissionsCreate', edit: 'PermissionsEdit', delete: 'PermissionsDelete' };
const stripAttrs = (r) => { if (!r || typeof r !== 'object') return r; const o = {}; for (const [k, v] of Object.entries(r)) if (k !== 'attributes') o[k] = v && typeof v === 'object' ? stripAttrs(v) : v; return o; };

async function runCheck(sf, c, user, chk) {
  const t = chk.type;
  const q = (s) => sf.soqlEscape(s);
  const must = (v, what) => { if (!NAME.test(String(v || ''))) throw new Error(`Invalid ${what}: ${v}`); return String(v); };
  if (t === 'object') {
    const o = must(chk.object, 'object');
    try { const d = await sf.describe(c, o); return { ok: true, result: `${d.label} exists (createable ${d.createable}, updateable ${d.updateable})` }; } catch { return { ok: false, result: `Object ${o} does not exist or is not visible` }; }
  }
  if (t === 'field') {
    const o = must(chk.object, 'object');
    const fName = must(chk.field, 'field');
    let d;
    try { d = await sf.describe(c, o); } catch { return { ok: false, result: `Object ${o} does not exist` }; }
    const f = d.fields.find((x) => x.name.toLowerCase() === fName.toLowerCase());
    if (!f) return { ok: false, result: `Field ${o}.${fName} does not exist` };
    const pick = (f.picklistValues || []).filter((p) => p.active).map((p) => p.value).slice(0, 25);
    return { ok: true, result: `${o}.${f.name} is ${f.type}${f.length ? `(${f.length})` : ''}${!f.nillable && !f.defaultedOnCreate && f.createable ? ', required' : ''}${f.calculated ? ', formula' : ''}${pick.length ? `, values: ${pick.join(' | ')}` : ''}` };
  }
  if (t === 'objectAccess') {
    const o = must(chk.object, 'object');
    const col = ACCESS[String(chk.access || 'read').toLowerCase()] || ACCESS.read;
    const rows = await sf.query(c, `SELECT Parent.Label, Parent.IsOwnedByProfile FROM ObjectPermissions WHERE SobjectType = '${q(o)}' AND ${col} = true AND ParentId IN (SELECT PermissionSetId FROM PermissionSetAssignment WHERE AssigneeId = '${q(user.Id)}')`, { max: 50 });
    return { ok: rows.length > 0, result: rows.length ? `${user.Username} has ${chk.access || 'read'} on ${o} through ${rows.map((r) => (r.Parent.IsOwnedByProfile ? 'the profile' : r.Parent.Label)).join(', ')}` : `${user.Username} does NOT have ${chk.access || 'read'} access on ${o}` };
  }
  if (t === 'fieldAccess') {
    const o = must(chk.object, 'object');
    const fName = must(chk.field, 'field');
    const col = String(chk.access).toLowerCase() === 'edit' ? 'PermissionsEdit' : 'PermissionsRead';
    const rows = await sf.query(c, `SELECT Parent.Label, Parent.IsOwnedByProfile FROM FieldPermissions WHERE SobjectType = '${q(o)}' AND Field = '${q(`${o}.${fName}`)}' AND ${col} = true AND ParentId IN (SELECT PermissionSetId FROM PermissionSetAssignment WHERE AssigneeId = '${q(user.Id)}')`, { max: 50 });
    return { ok: rows.length > 0, result: rows.length ? `${user.Username} can ${col === 'PermissionsEdit' ? 'edit' : 'read'} ${o}.${fName}` : `${user.Username} can NOT ${col === 'PermissionsEdit' ? 'edit' : 'read'} ${o}.${fName} (or it is a required field, which permissions do not list)` };
  }
  if (t === 'recordType') {
    const o = must(chk.object, 'object');
    const rows = await sf.query(c, `SELECT DeveloperName, Name, IsActive FROM RecordType WHERE SobjectType = '${q(o)}' AND (DeveloperName = '${q(chk.name)}' OR Name = '${q(chk.name)}')`, { max: 5 });
    return { ok: rows.some((r) => r.IsActive), result: rows.length ? `Record type ${rows[0].Name} on ${o} is ${rows[0].IsActive ? 'active' : 'inactive'}` : `No record type "${chk.name}" on ${o}` };
  }
  if (t === 'automation') {
    const n = must(chk.name, 'name');
    const kind = String(chk.kind || '').toLowerCase();
    if (kind === 'flow') {
      const rows = await sf.query(c, `SELECT ApiName, Label, ActiveVersionId, ProcessType, TriggerType FROM FlowDefinitionView WHERE ApiName = '${q(n)}'`, { max: 2 });
      return { ok: !!(rows[0] && rows[0].ActiveVersionId), result: rows.length ? `Flow ${rows[0].Label} is ${rows[0].ActiveVersionId ? 'active' : 'not active'} (${rows[0].ProcessType}${rows[0].TriggerType ? `, ${rows[0].TriggerType}` : ''})` : `Flow ${n} does not exist` };
    }
    if (kind === 'trigger' || kind === 'apexclass') {
      const obj = kind === 'trigger' ? 'ApexTrigger' : 'ApexClass';
      const rows = await sf.query(c, `SELECT Name, Status FROM ${obj} WHERE Name = '${q(n)}'`, { max: 2 });
      return { ok: rows.some((r) => r.Status === 'Active'), result: rows.length ? `${obj} ${n} is ${rows[0].Status}` : `${obj} ${n} does not exist` };
    }
    if (kind === 'validationrule') {
      const rows = await sf.query(c, `SELECT ValidationName, Active, ErrorMessage, EntityDefinition.QualifiedApiName FROM ValidationRule WHERE ValidationName = '${q(n)}'`, { tooling: true, max: 5 });
      return { ok: rows.some((r) => r.Active), result: rows.length ? `Validation rule ${n} on ${rows[0].EntityDefinition && rows[0].EntityDefinition.QualifiedApiName} is ${rows[0].Active ? 'active' : 'inactive'}: "${str(rows[0].ErrorMessage, 200)}"` : `Validation rule ${n} does not exist` };
    }
    throw new Error(`Unknown automation kind ${chk.kind}`);
  }
  if (t === 'permission') {
    const n = must(chk.name, 'permission');
    const custom = await sf.query(c, `SELECT Id FROM CustomPermission WHERE DeveloperName = '${q(n)}'`, { max: 1 }).catch(() => []);
    if (custom.length) {
      const rows = await sf.query(c, `SELECT Parent.Label FROM SetupEntityAccess WHERE SetupEntityId = '${custom[0].Id}' AND ParentId IN (SELECT PermissionSetId FROM PermissionSetAssignment WHERE AssigneeId = '${q(user.Id)}')`, { max: 20 });
      return { ok: rows.length > 0, result: rows.length ? `${user.Username} has custom permission ${n}` : `${user.Username} does NOT have custom permission ${n}` };
    }
    const field = `Permissions${n.replace(/^Permissions/i, '')}`;
    const rows = await sf.query(c, `SELECT PermissionSet.Label FROM PermissionSetAssignment WHERE AssigneeId = '${q(user.Id)}' AND PermissionSet.${field} = true`, { max: 20 });
    return { ok: rows.length > 0, result: rows.length ? `${user.Username} has ${n}` : `${user.Username} does NOT have ${n}` };
  }
  if (t === 'soql') {
    let query = str(chk.query, 1500);
    if (!/^select\s/i.test(query) || /;|\b(insert|update|delete|upsert|merge)\b\s+\w/i.test(query.replace(/'[^']*'/g, ''))) throw new Error('Only SELECT queries are allowed');
    if (!/\blimit\s+\d+\s*$/i.test(query)) query += ' LIMIT 20';
    const rows = await sf.query(c, query, { tooling: !!chk.tooling, max: 20 });
    const want = String(chk.expect || 'rows').toLowerCase();
    return { ok: want === 'none' ? rows.length === 0 : rows.length > 0, result: `${rows.length} row(s)${rows.length ? `: ${JSON.stringify(rows.slice(0, 3).map(stripAttrs)).slice(0, 600)}` : ''}` };
  }
  throw new Error(`Unknown check type ${t}`);
}

const BATCH = 8;
const CHECK_HELP = [
  '{"type":"object","object":"Case"} the object exists',
  '{"type":"field","object":"Case","field":"Priority"} the field exists (shows type, required, picklist values)',
  '{"type":"objectAccess","object":"Case","access":"read|create|edit|delete"} the run-as user has this object permission',
  '{"type":"fieldAccess","object":"Case","field":"Priority","access":"read|edit"} the run-as user can read or edit the field',
  '{"type":"recordType","object":"Case","name":"Support"} the record type exists and is active',
  '{"type":"automation","kind":"flow|trigger|validationRule|apexClass","name":"API name"} it exists and is active',
  '{"type":"permission","name":"ApiEnabled or a custom permission API name"} the run-as user has the permission',
  '{"type":"soql","query":"SELECT ... read-only","expect":"rows|none"} data or configuration exists (add "tooling":true for Tooling API objects)',
];

function uatSteps(ctx) {
  const { sf, store, ai, parsers } = ctx;
  const batches = (list) => Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, (i + 1) * BATCH));
  const caseText = (t) => ({ id: t.id, title: t.title, persona: t.persona, preconditions: t.preconditions, steps: t.steps, expected: t.expected });
  return [
    {
      id: 'read', label: 'Read test cases', stopOnFail: true,
      async run(job, step, h) {
        let cases;
        if (job.input.fromRun) cases = (store.getRun(job.input.fromRun).testCases || []).map(cleanCase);
        else cases = readCases(parsers, job.input.fileName || 'cases.xlsx', fs.readFileSync(jobs.attachment(job.id, 'cases')));
        if (!cases.length) return { status: 'failed', detail: 'No test cases found. The sheet needs a header row with a title column and a steps or expected result column.' };
        const max = 80;
        h.keep({ cases: cases.slice(0, max) });
        return { status: 'passed', detail: `${Math.min(max, cases.length)} test case(s)${cases.length > max ? ` (first ${max} of ${cases.length})` : ''}` };
      },
    },
    {
      id: 'context', label: 'Connect as the user', stopOnFail: true,
      async run(job, step, h) {
        const c = await sf.getConn(job.input.org);
        const who = job.input.runAs || c.username;
        const [user] = await sf.query(c, `SELECT Id, Name, Username, IsActive, Profile.Name, UserRole.Name FROM User WHERE Username = '${sf.soqlEscape(who)}' LIMIT 1`);
        if (!user) return { status: 'failed', detail: `User ${who} was not found in ${job.input.org}.` };
        const ps = await sf.query(c, `SELECT PermissionSet.Label FROM PermissionSetAssignment WHERE AssigneeId = '${user.Id}' AND PermissionSet.IsOwnedByProfile = false`, { max: 200 });
        const objects = (await sf.describeGlobal(c)).filter((o) => o.custom).map((o) => o.name).slice(0, 250);
        const u = { Id: user.Id, Name: user.Name, Username: user.Username, IsActive: user.IsActive, profile: user.Profile && user.Profile.Name, role: user.UserRole && user.UserRole.Name, permissionSets: ps.map((p) => p.PermissionSet.Label) };
        h.keep({ user: u, objects });
        return { status: user.IsActive ? 'passed' : 'warn', detail: `${u.Name} (${u.profile || 'no profile'}${u.role ? `, ${u.role}` : ''}) with ${u.permissionSets.length} permission set(s)${user.IsActive ? '' : ' · this user is inactive'}` };
      },
    },
    {
      id: 'plan', label: 'Plan checks with Cursor',
      async run(job, step, h) {
        const st = job.state;
        const plans = { ...(st.plans || {}) };
        const todo = batches(st.cases.filter((t) => !plans[t.id]));
        let done = st.cases.length - todo.flat().length;
        for (const b of todo) {
          if (h.cancelled()) throw new Error('Cancelled');
          h.progress((done / st.cases.length) * 100, `Cursor is planning checks for ${done + 1}-${done + b.length} of ${st.cases.length}`);
          const out = await askJson(ai, store, [
            'You check whether a Salesforce org is set up so that test cases will pass, without changing anything in the org.',
            'For each test case choose up to 5 read-only checks that prove or disprove it. Available checks:',
            ...CHECK_HELP.map((x) => `- ${x}`),
            'Use exact API names (Custom__c). If a case can only be verified by clicking through the UI, give an empty checks list and say why.',
            'Return ONLY JSON: {"plans":[{"id":"TC-001","checks":[...],"why":"one line on what the checks prove"}]}',
            `Run-as user: ${st.user.Name}, profile ${st.user.profile}, role ${st.user.role || 'none'}, permission sets: ${st.user.permissionSets.join(', ') || 'none'}.`,
            `Custom objects in the org: ${st.objects.join(', ') || 'none'}.`,
            `Test cases:\n${JSON.stringify(b.map(caseText))}`,
          ].join('\n'));
          for (const p of out.plans || []) if (p && p.id) plans[String(p.id)] = { checks: (Array.isArray(p.checks) ? p.checks : []).slice(0, 5), why: str(p.why, 300) };
          for (const t of b) plans[t.id] ||= { checks: [], why: 'Cursor gave no plan for this case' };
          done += b.length;
          h.keep({ plans });
        }
        const n = Object.values(plans).reduce((x, p) => x + p.checks.length, 0);
        return { status: 'passed', detail: `${n} check(s) planned for ${st.cases.length} case(s)` };
      },
    },
    {
      id: 'run', label: 'Run checks in the org',
      async run(job, step, h) {
        const st = job.state;
        const c = await sf.getConn(job.input.org);
        const results = { ...(st.results || {}) };
        let i = 0;
        for (const t of st.cases) {
          i += 1;
          if (results[t.id]) continue;
          if (h.cancelled()) throw new Error('Cancelled');
          h.progress((i / st.cases.length) * 100, `Checking ${t.id} (${i} of ${st.cases.length})`);
          const out = [];
          for (const chk of st.plans[t.id].checks) {
            try { out.push({ check: chk, ...(await runCheck(sf, c, st.user, chk)) }); } catch (e) { out.push({ check: chk, ok: false, error: e.message, result: `Could not run: ${e.message}` }); }
          }
          results[t.id] = out;
          if (i % 3 === 0) h.keep({ results });
        }
        h.keep({ results });
        const all = Object.values(results).flat();
        return { status: 'passed', detail: `${all.length} check(s) run · ${all.filter((r) => r.ok).length} confirmed · ${all.filter((r) => r.error).length} could not run` };
      },
    },
    {
      id: 'judge', label: 'Judge results with Cursor',
      async run(job, step, h) {
        const st = job.state;
        const verdicts = { ...(st.verdicts || {}) };
        const todo = batches(st.cases.filter((t) => !verdicts[t.id]));
        let done = st.cases.length - todo.flat().length;
        for (const b of todo) {
          if (h.cancelled()) throw new Error('Cancelled');
          h.progress((done / st.cases.length) * 100, `Cursor is judging ${done + 1}-${done + b.length} of ${st.cases.length}`);
          const out = await askJson(ai, store, [
            'Decide for each Salesforce test case whether the org supports it, using only the evidence from the checks.',
            'status: "passed" when the evidence shows it will work, "failed" when something is missing or wrong, "blocked" when the checks cannot prove it either way (needs a manual run in the UI).',
            'Return ONLY JSON: {"results":[{"id":"TC-001","status":"passed|failed|blocked","reason":"one or two sentences","missing":"what is missing or wrong, empty when passed","fix":"how to fix it, empty when passed","confidence":"high|medium|low"}]}',
            `Run as ${st.user.Name} (${st.user.profile}).`,
            JSON.stringify(b.map((t) => ({ ...caseText(t), evidence: (st.results[t.id] || []).map((r) => ({ check: r.check, confirmed: r.ok, result: r.result })) }))),
          ].join('\n'));
          for (const v of out.results || []) if (v && v.id) verdicts[String(v.id)] = { status: ['passed', 'failed', 'blocked'].includes(v.status) ? v.status : 'blocked', reason: str(v.reason, 600), missing: str(v.missing, 600), fix: str(v.fix, 600), confidence: ['high', 'medium', 'low'].includes(v.confidence) ? v.confidence : 'medium' };
          for (const t of b) verdicts[t.id] ||= { status: 'blocked', reason: 'Cursor gave no verdict for this case', missing: '', fix: '', confidence: 'low' };
          done += b.length;
          h.keep({ verdicts });
        }
        const v = Object.values(verdicts);
        return { status: 'passed', detail: `${v.filter((x) => x.status === 'passed').length} passed · ${v.filter((x) => x.status === 'failed').length} failed · ${v.filter((x) => x.status === 'blocked').length} need a manual run` };
      },
    },
    {
      id: 'advise', label: 'AI recommendations',
      async run(job, step, h) {
        const st = job.state;
        if (st.advice) return { status: 'passed', detail: `${st.advice.recommendations.length} recommendation(s)` };
        h.progress(30, 'Cursor is reviewing the overall result');
        const failed = st.cases.filter((t) => st.verdicts[t.id].status !== 'passed').map((t) => ({ id: t.id, title: t.title, ...st.verdicts[t.id] }));
        const out = await askJson(ai, store, [
          'You are a Salesforce delivery lead. Review the validation result of a feature and give practical recommendations: what to fix first, missing configuration or access, test gaps and release risk.',
          'Return ONLY JSON: {"summary":"two or three sentences on readiness","recommendations":[{"title":"","detail":"","priority":"High|Medium|Low"}]} with at most 8 recommendations.',
          `${st.cases.length} case(s), ${st.cases.length - failed.length} passed. Run as ${st.user.Name} (${st.user.profile}).`,
          `Cases that did not pass:\n${JSON.stringify(failed).slice(0, 12000)}`,
        ].join('\n'));
        const advice = { summary: str(out.summary, 1200), recommendations: (out.recommendations || []).slice(0, 8).map((r) => ({ title: str(r.title, 160), detail: str(r.detail, 800), priority: /high/i.test(r.priority) ? 'High' : /low/i.test(r.priority) ? 'Low' : 'Medium' })) };
        h.keep({ advice });
        return { status: 'passed', detail: `${advice.recommendations.length} recommendation(s)` };
      },
    },
  ];
}

function uatFinish({ sf, store }) {
  return async (job) => {
    const st = job.state;
    const rows = st.cases.map((t) => ({ ...t, ...(st.verdicts[t.id] || { status: 'blocked', reason: 'Not judged' }), why: st.plans[t.id] && st.plans[t.id].why, checks: (st.results[t.id] || []).map((r) => ({ label: describe(r.check), ok: r.ok, result: r.result, error: r.error || null })) }));
    const n = (s) => rows.filter((r) => r.status === s).length;
    let org = { username: job.input.org, alias: null };
    try { org = sf.orgInfo(await sf.getConn(job.input.org)); } catch { /* keep the key */ }
    const run = store.saveRun({
      kind: 'uat', title: `Feature validation: ${job.input.label || job.input.fileName || 'test cases'} in ${org.alias || org.username}`.slice(0, 160), org, jobId: job.id, runAs: st.user,
      durationMs: Date.now() - new Date(job.createdAt).getTime(), rows, advice: st.advice || null, sourceRunId: job.input.fromRun || null,
      summary: { total: rows.length, passed: n('passed'), failed: n('failed'), blocked: n('blocked'), score: rows.length ? Math.round((n('passed') / rows.length) * 100) : 0, checks: rows.reduce((x, r) => x + r.checks.length, 0) },
    });
    const ok = !n('failed') && !n('blocked');
    return { runId: run.id, outcome: { label: ok ? 'Feature validated' : `${n('passed')} of ${rows.length} passed`, tone: ok ? 'ok' : n('failed') ? 'bad' : 'warn', text: st.advice ? st.advice.summary : '' } };
  };
}
function describe(chk) {
  if (!chk) return '';
  const t = chk.type;
  if (t === 'object') return `Object ${chk.object} exists`;
  if (t === 'field') return `Field ${chk.object}.${chk.field}`;
  if (t === 'objectAccess') return `${chk.access || 'read'} access on ${chk.object}`;
  if (t === 'fieldAccess') return `${chk.access || 'read'} access on ${chk.object}.${chk.field}`;
  if (t === 'recordType') return `Record type ${chk.name} on ${chk.object}`;
  if (t === 'automation') return `${chk.kind} ${chk.name} is active`;
  if (t === 'permission') return `Permission ${chk.name}`;
  if (t === 'soql') return `Query: ${str(chk.query, 160)}`;
  return t;
}

// ---------- reports ----------
const STATUS_FILL = { passed: 'DCF5E7', failed: 'FDE2E1', blocked: 'FFF6D6' };
const STATUS_LABEL = { passed: 'Passed', failed: 'Failed', blocked: 'Needs manual run' };
const PRIO_FILL = { High: 'FDE2E1', Medium: 'FFF6D6', Low: 'EEF2F7' };

function report(run, docx) {
  if (run.kind === 'testcases') {
    const d = docx.create({ title: 'Test cases', subtitle: `${run.story.key ? `${run.story.key} · ` : ''}${run.story.title} · ${new Date(run.createdAt).toLocaleString()}` });
    d.heading('Story').kv([['Story', `${run.story.key ? `${run.story.key} ` : ''}${run.story.title}`], ['Type', run.story.type || 'n/a'], ['Test cases', String(run.summary.total)], ['High priority', String(run.summary.high)]]);
    if (run.coverage) d.paragraph({ text: run.coverage });
    for (const t of run.testCases) {
      d.heading(`${t.id} · ${t.title}`, 2).kv([['Type', t.type], ['Priority', t.priority], ['Run as', t.persona || '-'], ['Preconditions', t.preconditions || '-'], ['Expected result', t.expected || '-']]);
      if (t.steps.length) d.bullets(t.steps.map((s, i) => `${i + 1}. ${s}`));
    }
    return d;
  }
  const s = run.summary;
  const d = docx.create({ title: 'Feature validation report', subtitle: `${run.org.alias || run.org.username} · run as ${run.runAs ? run.runAs.Name : ''} · ${new Date(run.createdAt).toLocaleString()}` });
  d.heading('Summary').kv([['Result', `${s.passed} of ${s.total} passed (${s.score}%)`], ['Failed', String(s.failed)], ['Need a manual run', String(s.blocked)], ['Run as', run.runAs ? `${run.runAs.Name} · ${run.runAs.profile}` : ''], ['Checks run in the org', String(s.checks)]]);
  if (run.advice) {
    d.heading('AI recommendations');
    if (run.advice.summary) d.paragraph({ text: run.advice.summary });
    d.table([{ label: 'Priority', width: 1200, get: (r) => r.priority, fill: (r) => PRIO_FILL[r.priority] }, { label: 'Recommendation', width: 2800, get: (r) => r.title }, { label: 'Detail', width: 5000, get: (r) => r.detail }], run.advice.recommendations);
  }
  d.heading('Test cases').table([
    { label: 'ID', width: 900, get: (r) => r.id }, { label: 'Test case', width: 2600, get: (r) => r.title },
    { label: 'Result', width: 1300, get: (r) => STATUS_LABEL[r.status], fill: (r) => STATUS_FILL[r.status] },
    { label: 'Why', width: 2400, get: (r) => r.reason }, { label: 'Missing / fix', width: 1800, get: (r) => [r.missing, r.fix].filter(Boolean).join(' · ') },
  ], run.rows);
  d.heading('Evidence from the org');
  for (const r of run.rows) {
    if (!r.checks.length) continue;
    d.heading(`${r.id} · ${r.title}`, 2).bullets(r.checks.map((c) => `${c.ok ? 'Confirmed' : 'Not confirmed'}: ${c.label}. ${c.result}`));
  }
  return d;
}

function card(run) {
  const s = run.summary;
  if (run.kind === 'testcases') {
    return { headline: `${s.total} test case(s) for ${run.story.key || run.story.title}`, score: 100, scoreLabel: 'written', color: '2563EB',
      segments: [{ label: 'Positive', value: s.positive, color: '16A34A' }, { label: 'Negative', value: s.negative, color: 'DC2626' }, { label: 'Boundary', value: s.boundary, color: 'D97706' }, { label: 'Security', value: s.security, color: '7C3AED' }, { label: 'Other', value: s.other, color: '64748B' }],
      stats: [['Test cases', s.total], ['High priority', s.high]] };
  }
  return { headline: `${s.passed} of ${s.total} passed in ${run.org.alias || run.org.username}`, score: s.score, scoreLabel: 'passed', color: s.score >= 80 ? '16A34A' : s.score >= 50 ? 'D97706' : 'DC2626',
    segments: [{ label: 'Passed', value: s.passed, color: '16A34A' }, { label: 'Failed', value: s.failed, color: 'DC2626' }, { label: 'Manual run needed', value: s.blocked, color: 'D97706' }],
    stats: [['Test cases', s.total], ['Checks run', s.checks], ['Run as', run.runAs ? run.runAs.Name : '']] };
}

function excel(run) {
  if (run.kind === 'testcases') {
    return xlsx.workbook([{
      name: 'Test cases',
      columns: [
        { label: 'ID', width: 10, get: (t) => t.id }, { label: 'Title', width: 42, get: (t) => t.title }, { label: 'Type', width: 13, get: (t) => t.type }, { label: 'Priority', width: 10, get: (t) => t.priority },
        { label: 'Run as', width: 22, get: (t) => t.persona }, { label: 'Preconditions', width: 34, get: (t) => t.preconditions }, { label: 'Steps', width: 60, get: (t) => t.steps.map((s, i) => `${i + 1}. ${s}`).join('\n') },
        { label: 'Expected result', width: 42, get: (t) => t.expected }, { label: 'Area', width: 18, get: (t) => t.area }, { label: 'Automatable', width: 12, get: (t) => t.automatable }, { label: 'Status', width: 12, get: () => '' }, { label: 'Notes', width: 30, get: () => '' },
      ],
      rows: run.testCases,
      tone: (t) => (t.priority === 'High' ? 'warn' : ''),
    }, { name: 'Story', columns: [{ label: 'Field', width: 20, get: (r) => r[0] }, { label: 'Value', width: 120, get: (r) => r[1] }], rows: [['Key', run.story.key || ''], ['Title', run.story.title], ['Link', run.story.url || ''], ['Description', run.story.description], ['Acceptance criteria', run.story.acceptance || ''], ['Coverage', run.coverage || '']] }]);
  }
  return xlsx.workbook([
    { name: 'Results', columns: [
      { label: 'ID', width: 10, get: (r) => r.id }, { label: 'Test case', width: 42, get: (r) => r.title }, { label: 'Result', width: 16, get: (r) => STATUS_LABEL[r.status] }, { label: 'Confidence', width: 11, get: (r) => r.confidence },
      { label: 'Why', width: 50, get: (r) => r.reason }, { label: 'What is missing', width: 40, get: (r) => r.missing }, { label: 'How to fix', width: 40, get: (r) => r.fix },
      { label: 'Evidence', width: 70, get: (r) => r.checks.map((c) => `${c.ok ? '✔' : '✖'} ${c.label}: ${c.result}`).join('\n') },
    ], rows: run.rows, tone: (r) => ({ passed: 'ok', failed: 'bad', blocked: 'warn' }[r.status]) },
    { name: 'Recommendations', columns: [{ label: 'Priority', width: 10, get: (r) => r.priority }, { label: 'Recommendation', width: 40, get: (r) => r.title }, { label: 'Detail', width: 90, get: (r) => r.detail }], rows: (run.advice && run.advice.recommendations) || [], tone: (r) => (r.priority === 'High' ? 'bad' : r.priority === 'Medium' ? 'warn' : '') },
  ]);
}

function csv(run) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  if (run.kind === 'testcases') return [['ID', 'Title', 'Type', 'Priority', 'Run as', 'Preconditions', 'Steps', 'Expected'], ...run.testCases.map((t) => [t.id, t.title, t.type, t.priority, t.persona, t.preconditions, t.steps.join(' | '), t.expected])].map((r) => r.map(esc).join(',')).join('\r\n');
  return [['ID', 'Test case', 'Result', 'Why', 'Missing', 'Fix'], ...run.rows.map((r) => [r.id, r.title, STATUS_LABEL[r.status], r.reason, r.missing, r.fix])].map((r) => r.map(esc).join(',')).join('\r\n');
}

module.exports = {
  id: 'qa',
  kinds: ['testcases', 'uat'],
  card, report, csv, xlsx: excel, readCases, cleanCase, parseJson, safeBase,
  register({ route }, ctx) {
    const { store, sf } = ctx;
    jobs.register('testcases', { steps: testcaseSteps(ctx), finish: testcaseFinish(ctx), needsUser: true });
    jobs.register('uat', { steps: uatSteps(ctx), finish: uatFinish(ctx), needsUser: true });

    route('GET', '/api/jira', async () => {
      const j = store.getSettings().jira;
      return j && j.base ? { connected: true, base: j.base, authType: j.authType, email: j.email, displayName: j.displayName || null, at: j.at } : { connected: false };
    });
    route('POST', '/api/jira', async ({ body }) => {
      const base = await safeBase(body.base);
      const authType = body.authType === 'server' ? 'server' : 'cloud';
      const token = String(body.token || '').trim();
      if (!token) throw Object.assign(new Error(authType === 'server' ? 'Paste your personal access token.' : 'Paste your Jira API token.'), { status: 400 });
      if (authType === 'cloud' && !/@/.test(body.email || '')) throw Object.assign(new Error('Enter the email of your Jira account.'), { status: 400 });
      const me = await jiraGet({ base, authType, email: body.email, token }, '/rest/api/2/myself');
      store.saveSettings({ jira: { base, authType, email: authType === 'cloud' ? String(body.email).trim() : null, token: secret.seal(token), displayName: me.displayName || me.name || null, at: new Date().toISOString() } });
      store.log('jira-connected', { base });
      return { connected: true, base, authType, displayName: me.displayName || me.name || null };
    });
    route('DELETE', '/api/jira', async () => { store.saveSettings({ jira: null }); store.log('jira-disconnected'); return { connected: false }; });
    route('GET', '/api/jira/issue/:key', async ({ params }) => readIssue(store, decodeURIComponent(params.key)));

    route('POST', '/api/qa/testcases', async ({ body }) => {
      const jiraKey = String(body.jiraKey || '').trim().toUpperCase();
      if (!jiraKey && !(body.story && String(body.story.text || '').trim())) throw Object.assign(new Error('Enter a Jira key or paste the story.'), { status: 400 });
      if (jiraKey && !KEY.test(jiraKey)) throw Object.assign(new Error('That does not look like a Jira key. Use the form ABC-123.'), { status: 400 });
      if (jiraKey) jiraConf(store) || (() => { throw Object.assign(new Error('Connect Jira first.'), { status: 400 }); })();
      if (body.org) await sf.getConn(body.org);
      return jobs.create('testcases', { title: jiraKey || str(body.story.title, 80) || 'Pasted story', input: { jiraKey: jiraKey || null, story: jiraKey ? null : { title: str(body.story.title, 300), text: str(body.story.text, 12000) }, org: body.org || null, count: body.count, focus: str(body.focus, 400) } });
    });
    route('POST', '/api/qa/validate', async ({ body }) => {
      if (!body.org) throw Object.assign(new Error('Choose the org to validate in.'), { status: 400 });
      await sf.getConn(body.org);
      const runAs = String(body.runAs || '').trim();
      if (runAs && !/^[\w.@+-]+$/.test(runAs)) throw Object.assign(new Error('Enter the username to run as, for example qa.user@company.com.sandbox'), { status: 400 });
      const files = {};
      let label;
      if (body.fromRun) { const r = store.getRun(body.fromRun); if (r.kind !== 'testcases') throw Object.assign(new Error('Pick a test case run'), { status: 400 }); label = r.story.key || r.story.title; }
      else {
        if (!body.cases || !body.cases.content) throw Object.assign(new Error('Upload the test cases (Excel or CSV).'), { status: 400 });
        files.cases = Buffer.from(body.cases.content, 'base64');
        if (!readCases(ctx.parsers, body.cases.name, files.cases).length) throw Object.assign(new Error('No test cases found in that file. It needs a header row with a title column and a steps or expected result column.'), { status: 400 });
        label = body.cases.name;
      }
      return jobs.create('uat', { title: `${label} in ${body.org}`, input: { org: body.org, runAs: runAs || null, fromRun: body.fromRun || null, fileName: body.cases && body.cases.name, label }, files });
    });
  },
};
