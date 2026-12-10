'use strict';
// Story sizing kit: extracts user stories from documents/spreadsheets/text, sizes them with a transparent
// driver model (Fibonacci points + justification), and optionally refines estimates with the AI assistant.
const FIB = [1, 2, 3, 5, 8, 13, 21];

// Each driver adds effort when its pattern appears. `includes` explains what the estimate covers.
const DRIVERS = [
  { id: 'integration', label: 'Integration', weight: 3, type: 'Integration', re: /\b(integrat\w*|api|rest|soap|callouts?|webhooks?|mulesoft|middleware|external system|sap|erp|platform events?|sync\w*|outbound message)\b/i, includes: 'Integration design, Named Credential/auth set-up, error handling and retries, callout mocks in tests' },
  { id: 'migration', label: 'Data migration', weight: 3, type: 'Data', re: /\b(migrat\w*|data ?load\w*|import\w*|legacy data|backfill|bulk (load|update)|data loader)\b/i, includes: 'Field mapping, transformation rules, trial loads and reconciliation' },
  { id: 'ui', label: 'Custom UI (LWC/Aura/VF)', weight: 2, type: 'Development', re: /\b(lwc|lightning web component|custom (ui|component|page|screen)|visualforce|aura|wizard|drag and drop|modal|datatable)\b/i, includes: 'Component build, Jest tests, responsive and accessibility checks' },
  { id: 'apex', label: 'Apex code', weight: 2, type: 'Development', re: /\b(apex|triggers?|batch( job)?|queueable|scheduled? (job|apex)|future method|custom code)\b/i, includes: 'Bulk-safe Apex with test classes (85%+ coverage) and code review' },
  { id: 'flow', label: 'Automation (Flow/approvals)', weight: 1.5, type: 'Configuration', re: /\b(flows?|automat\w*|approval( process)?|auto-?assign\w*|assignment rules?|escalat\w*|when (a|an|the) .{0,40}(created|updated|changes?))\b/i, includes: 'Flow build with fault paths, entry criteria and test scenarios' },
  { id: 'logic', label: 'Complex business rules', weight: 2, type: 'Development', re: /\b(calculat\w*|complex|rules? engine|matching|de-?dup\w*|pricing|discount\w*|territor\w*|multi-currency|round robin|scoring|eligibility)\b/i, includes: 'Rule analysis, edge-case design and additional test permutations' },
  { id: 'security', label: 'Security & access', weight: 1, type: 'Configuration', re: /\b(permission( set)?s?|profiles?|sharing|roles?|visibility|restrict\w*|field[- ]level|fls|encrypt\w*|access to)\b/i, includes: 'Permission sets, sharing rules and field-level security verification' },
  { id: 'reporting', label: 'Reporting', weight: 1, type: 'Reporting', re: /\b(reports?|dashboards?|analytics|tableau|kpis?|charts?|metrics)\b/i, includes: 'Report types, reports and dashboard components' },
  { id: 'mobile', label: 'Mobile/offline', weight: 2, type: 'Development', re: /\b(mobile|offline|tablet|field app|salesforce app)\b/i, includes: 'Mobile layout/actions and device testing' },
  { id: 'notify', label: 'Notifications & templates', weight: 1, type: 'Configuration', re: /\b(e-?mails?|notifications?|alerts?|sms|templates?|bell)\b/i, includes: 'Email templates/alerts or custom notifications and their triggers' },
  { id: 'docgen', label: 'Document generation / e-sign', weight: 2, type: 'Development', re: /\b(document generation|generate (a )?pdf|pdf|docusign|e-?signature|omnistudio doc)\b/i, includes: 'Template design, merge fields and output testing' },
  { id: 'datamodel', label: 'Data model changes', weight: 1, type: 'Configuration', re: /\b(new (custom )?object|custom objects?|new fields?|record types?|picklists?|page layouts?|lookups?|master-detail|lightning record page)\b/i, includes: 'Objects/fields, record types, layouts and Lightning pages' },
  { id: 'package', label: 'Managed package / AppExchange', weight: 1, type: 'Configuration', re: /\b(managed package|appexchange|third[- ]party|isv|install(ed)? package)\b/i, includes: 'Package configuration and vendor documentation review' },
  { id: 'unknowns', label: 'Open questions', weight: 2, type: null, re: /\b(tbd|tbc|to be (confirmed|decided|defined)|unclear|investigate|spike|unknown|assum\w*|not sure|clarif\w*)\b|\?\s*$/im, includes: 'Contingency for clarifying open questions' },
];

const ID_RE = /^\s*((?:US|STORY|REQ|FR|BR)[-_ ]?\d+|[A-Z][A-Z0-9]{1,9}-\d+)\b[\s:.\-–]*/i;
const AS_A = /^\s*as an? \b/i;
const AC_HEAD = /^\s*(acceptance criteria|ac\b|criteria|definition of done)/i;
const GWT = /^\s*(given|when|then|and)\b/i;

function storiesFromTable(rows) {
  const headerIdx = rows.findIndex((r) => r.some((c) => /story|title|summary|requirement|description|feature/i.test(String(c))));
  if (headerIdx < 0) return [];
  const head = rows[headerIdx].map((c) => String(c).toLowerCase());
  const col = (re) => head.findIndex((h) => re.test(h));
  const iId = col(/^(id|key|#|story id|issue key|ref)/);
  const iTitle = col(/title|summary|story name|user story|requirement|feature|name/);
  const iDesc = col(/description|details|story$|narrative/);
  const iAc = col(/acceptance|criteria/);
  const iEpic = col(/epic|module|area|theme/);
  const iPts = col(/points|estimate|sp\b/);
  const out = [];
  for (const r of rows.slice(headerIdx + 1)) {
    const title = String(r[iTitle >= 0 ? iTitle : iDesc] || '').trim();
    if (!title) continue;
    out.push({
      ref: iId >= 0 ? String(r[iId] || '').trim() : '',
      title: title.slice(0, 200),
      description: iDesc >= 0 && iDesc !== iTitle ? String(r[iDesc] || '') : title,
      acceptance: iAc >= 0 ? String(r[iAc] || '').split(/\r?\n|;|•/).map((x) => x.trim()).filter(Boolean) : [],
      epic: iEpic >= 0 ? String(r[iEpic] || '') : '',
      original: iPts >= 0 ? Number(r[iPts]) || null : null,
    });
  }
  return out;
}

function storiesFromBlocks(blocks) {
  const tables = blocks.filter((b) => b.type === 'table').flatMap((b) => storiesFromTable(b.rows));
  if (tables.length) return tables;
  const out = [];
  let cur = null;
  let epic = '';
  let inAc = false;
  const start = (title, ref = '') => { cur = { ref, title: title.slice(0, 200), description: '', acceptance: [], epic }; out.push(cur); inAc = false; };
  for (const b of blocks) {
    const text = (b.text || '').trim();
    if (!text) continue;
    const id = ID_RE.exec(text);
    if (b.type === 'heading' && !id && !AS_A.test(text) && b.level <= 1 && text.split(/\s+/).length <= 8) { epic = text; cur = null; continue; }
    if (id || AS_A.test(text) || (b.type === 'heading' && !AC_HEAD.test(text))) {
      const rest = id ? text.slice(id[0].length) : text;
      start(rest || text, id ? id[1].toUpperCase() : '');
      if (AS_A.test(rest)) cur.description = rest;
      continue;
    }
    if (!cur) { if (text.split(/\s+/).length >= 8) start(text); continue; }
    if (AC_HEAD.test(text)) { inAc = true; const tail = text.replace(AC_HEAD, '').replace(/^[\s:–-]+/, ''); if (tail) cur.acceptance.push(tail); continue; }
    if (inAc || GWT.test(text) || b.list) cur.acceptance.push(text);
    else cur.description += (cur.description ? '\n' : '') + text;
  }
  return out;
}

function toFib(raw) { return FIB.find((f, i) => raw <= (f + (FIB[i + 1] || f * 2)) / 2) || 21; }

function sizeStory(s, i) {
  const text = `${s.title}\n${s.description}\n${s.acceptance.join('\n')}`;
  const words = text.split(/\s+/).filter(Boolean).length;
  const hits = DRIVERS.filter((d) => d.re.test(text));
  let raw = 1;
  const factors = hits.map((d) => { raw += d.weight; return { id: d.id, label: d.label, weight: d.weight }; });
  const ac = s.acceptance.length;
  if (ac >= 6) { const w = ac >= 9 ? 2 : 1; raw += w; factors.push({ id: 'ac', label: `${ac} acceptance criteria`, weight: w }); }
  if (words > 160) { const w = words > 320 ? 2 : 1; raw += w; factors.push({ id: 'scope', label: 'Large description', weight: w }); }
  const configOnly = hits.length > 0 && hits.every((d) => ['datamodel', 'security', 'reporting', 'notify'].includes(d.id));
  if (!hits.length) factors.push({ id: 'base', label: 'Standard configuration', weight: 0 });
  const capped = configOnly && raw > 3;
  if (capped) raw = 3;
  const points = toFib(raw);
  const uncertain = hits.some((d) => d.id === 'unknowns');
  const confidence = uncertain || words < 12 ? 'Low' : words >= 30 && ac >= 2 ? 'High' : 'Medium';
  const typeCount = {};
  for (const d of hits) if (d.type) typeCount[d.type] = (typeCount[d.type] || 0) + d.weight;
  const type = Object.entries(typeCount).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Configuration';
  const includes = ['Refinement and solution design walkthrough', ...hits.filter((d) => d.id !== 'unknowns').map((d) => d.includes), 'Unit testing, QA support and deployment to the next environment'];
  if (uncertain) includes.push(DRIVERS.find((d) => d.id === 'unknowns').includes);
  const excludes = ['UAT execution and end-user training', 'Production data fixes'];
  if (!hits.some((d) => d.id === 'integration')) excludes.push('Changes in external systems');
  if (!hits.some((d) => d.id === 'migration')) excludes.push('Data migration');
  const why = factors.filter((f) => f.weight).map((f) => `${f.label} (+${f.weight})`).join(', ') || 'standard configuration only';
  const note = `${points} pts: ${why}.${capped ? ' Configuration-only, capped at 3.' : ''}${points >= 13 ? ' Consider splitting this story.' : ''} ${confidence} confidence${confidence === 'Low' ? ', clarify before committing' : ''}.`;
  return {
    id: `S${String(i + 1).padStart(3, '0')}`, ref: s.ref || '', title: s.title, epic: s.epic || '',
    description: s.description.slice(0, 1500), acceptance: s.acceptance.slice(0, 20), original: s.original ?? null,
    points, suggested: points, raw: Math.round(raw * 10) / 10, confidence, type, factors, includes, excludes, note,
    split: points >= 13,
  };
}

function summarize(stories, velocity) {
  const total = stories.reduce((n, s) => n + (Number(s.points) || 0), 0);
  const byPoints = Object.fromEntries(FIB.map((f) => [f, stories.filter((s) => s.points === f).length]));
  const byType = {};
  for (const s of stories) byType[s.type] = (byType[s.type] || 0) + s.points;
  const byEpic = {};
  for (const s of stories) if (s.epic) byEpic[s.epic] = (byEpic[s.epic] || 0) + s.points;
  return {
    count: stories.length, totalPoints: total, velocity, sprints: velocity ? Math.ceil(total / velocity) : null,
    byPoints, byType, byEpic, split: stories.filter((s) => s.points >= 13).length,
    lowConfidence: stories.filter((s) => s.confidence === 'Low').length,
    avg: stories.length ? Math.round((total / stories.length) * 10) / 10 : 0,
  };
}

function analyze(ctx, body) {
  const started = Date.now();
  const { parsers, store } = ctx;
  const sources = [];
  let raw = [];
  for (const f of body.files || []) {
    const buf = Buffer.from(f.content, 'base64');
    if (/\.csv$/i.test(f.name)) {
      const rows = buf.toString('utf8').split(/\r?\n/).filter(Boolean).map((l) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) || []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
      raw.push(...storiesFromTable(rows));
    } else {
      const doc = parsers.parseFile(f.name, buf);
      if (doc.kind !== 'document') throw new Error(`${f.name}: upload a Word, Excel, CSV or text file`);
      raw.push(...storiesFromBlocks(doc.blocks));
    }
    sources.push(f.name);
  }
  if (body.text && body.text.trim()) {
    raw.push(...storiesFromBlocks(body.text.split(/\r?\n/).map((t) => ({ type: /^#+\s/.test(t) ? 'heading' : 'paragraph', level: (t.match(/^#+/) || [''])[0].length || 0, text: t.replace(/^#+\s*|^\s*[-*•]\s+/g, ''), list: /^\s*[-*•]\s+/.test(t) }))));
    sources.push('pasted text');
  }
  raw = raw.filter((s) => s.title && s.title.length > 3).slice(0, 500);
  if (!raw.length) throw new Error('No stories found. Use one story per row (with a Title/Summary column), or start each story with an ID like US-101 or "As a ...".');
  const velocity = Math.max(1, Number(body.velocity) || 30);
  const stories = raw.map(sizeStory);
  return store.saveRun({ kind: 'sizing', title: `Effort estimation: ${sources.join(', ')}`, source: sources.join(', '), velocity, model: 'Stratos driver model v1', durationMs: Date.now() - started, stories, summary: summarize(stories, velocity) });
}

function update(ctx, id, body) {
  const run = ctx.store.getRun(id);
  if (run.kind !== 'sizing') throw new Error('Not a sizing run');
  const edits = new Map((body.stories || []).map((s) => [s.id, s]));
  const stories = run.stories.map((s) => {
    const e = edits.get(s.id);
    if (!e) return s;
    const points = FIB.includes(Number(e.points)) ? Number(e.points) : s.points;
    return { ...s, points, comment: e.comment != null ? String(e.comment).slice(0, 500) : s.comment, edited: points !== s.suggested || !!e.comment };
  });
  const velocity = Math.max(1, Number(body.velocity) || run.velocity);
  return ctx.store.updateRun(id, { stories, velocity, summary: summarize(stories, velocity) });
}

async function refine(ctx, id, body) {
  const run = ctx.store.getRun(id);
  const pick = new Set(body.ids || []);
  const targets = run.stories.filter((s) => !pick.size || pick.has(s.id)).slice(0, 25);
  const compact = targets.map((s) => ({ id: s.id, t: s.title.slice(0, 120), d: s.description.slice(0, 280), ac: s.acceptance.length, pts: s.points, f: s.factors.map((f) => f.id) }));
  const prompt = 'You are a Salesforce delivery lead estimating user stories in Fibonacci points (1,2,3,5,8,13,21). '
    + 'For each story return a refined estimate. Reply with ONLY a JSON array of {"id","points","reason"} where reason is at most 20 words.\n'
    + JSON.stringify(compact);
  const r = await ctx.ai.ask(prompt, { model: body.model });
  const m = /\[[\s\S]*\]/.exec(r.text || '');
  if (!m) throw new Error('The AI reply did not contain estimates. Try again.');
  let list;
  try { list = JSON.parse(m[0]); } catch { throw new Error('The AI reply was not valid JSON. Try again.'); }
  const byId = new Map(list.filter((x) => x && FIB.includes(Number(x.points))).map((x) => [x.id, x]));
  const stories = run.stories.map((s) => (byId.has(s.id) ? { ...s, ai: { points: Number(byId.get(s.id).points), reason: String(byId.get(s.id).reason || '').slice(0, 200) } } : s));
  const updated = ctx.store.updateRun(id, { stories, aiUsage: r.usage, aiModel: r.model });
  return { run: updated, refined: byId.size, usage: r.usage };
}

const CONF_FILL = { High: 'DCF5E7', Medium: 'FFF6D6', Low: 'FDE2E1' };
function report(run, docx) {
  const s = run.summary;
  const d = docx.create({ title: 'Effort estimation', subtitle: `${run.source} · ${new Date(run.updatedAt || run.createdAt).toLocaleString()}` });
  d.heading('Summary').kv([
    ['Stories', String(s.count)],
    ['Total points', String(s.totalPoints)],
    ['Average', `${s.avg} points per story`],
    ['Velocity', `${s.velocity} points per sprint, about ${s.sprints} sprint(s)`],
    ['Split recommended', `${s.split} story(ies) at 13+ points`],
    ['Low confidence', `${s.lowConfidence} story(ies) need clarification`],
    ['Method', 'Fibonacci points from a weighted driver model (integration, custom code, automation, data, security, UI, open questions), adjusted by acceptance criteria and scope. Reviewed estimates are marked as edited.'],
  ]);
  d.heading('Effort by type').table([{ label: 'Type', width: 6000, get: (r) => r[0] }, { label: 'Points', width: 3000, get: (r) => r[1] }], Object.entries(s.byType).sort((a, b) => b[1] - a[1]));
  d.heading('Estimates').table([
    { label: 'ID', width: 900, get: (r) => r.ref || r.id },
    { label: 'Story', width: 3300, get: (r) => r.title },
    { label: 'Points', width: 800, get: (r) => r.points + (r.edited ? '*' : ''), bold: () => true },
    { label: 'Type', width: 1300, get: (r) => r.type },
    { label: 'Confidence', width: 1100, get: (r) => r.confidence, fill: (r) => CONF_FILL[r.confidence] },
    { label: 'Justification', width: 2600, get: (r) => r.comment || r.note },
  ], run.stories);
  d.paragraph({ text: '* adjusted after review', italic: true, color: '5B6475' });
  d.pageBreak().heading('Story details');
  for (const st of run.stories) {
    d.heading(`${st.ref || st.id}: ${st.title} (${st.points} pts)`, 2);
    if (st.description && st.description !== st.title) d.paragraph(st.description.slice(0, 800));
    d.paragraph({ text: 'Includes', bold: true }).bullets(st.includes);
    d.paragraph({ text: 'Excludes', bold: true }).bullets(st.excludes);
    if (st.ai) d.paragraph({ text: `AI suggestion: ${st.ai.points} pts. ${st.ai.reason}`, italic: true });
  }
  return d;
}

function csv(run) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['ID', 'Ref', 'Epic', 'Title', 'Points', 'Suggested', 'AI points', 'Type', 'Confidence', 'Drivers', 'Justification'];
  return [head.join(','), ...run.stories.map((s) => [s.id, s.ref, s.epic, s.title, s.points, s.suggested, s.ai ? s.ai.points : '', s.type, s.confidence, s.factors.map((f) => f.label).join('; '), s.comment || s.note].map(esc).join(','))].join('\r\n');
}

function card(run) {
  const s = run.summary;
  const st = run.stories || [];
  const n = (c) => st.filter((x) => x.confidence === c).length;
  const high = st.length ? Math.round((n('High') / st.length) * 100) : 0;
  return {
    headline: `${s.count} stories · ${s.totalPoints} points`, score: high, scoreLabel: 'estimated with high confidence', color: '2563EB',
    segments: [{ label: 'High confidence', value: n('High'), color: '16A34A' }, { label: 'Medium', value: n('Medium'), color: 'D97706' }, { label: 'Low', value: n('Low'), color: 'DC2626' }],
    stats: [['Average', `${s.avg} pts`], ['Sprints', s.sprints ?? '-'], ['To split (13+)', s.split]],
  };
}

module.exports = {
  id: 'sizing',
  kinds: ['sizing'],
  card,
  register({ route }, ctx) {
    route('GET', '/api/tools/sizing/model', () => ({ fibonacci: FIB, drivers: DRIVERS.map(({ id, label, weight, includes }) => ({ id, label, weight, includes })) }));
    route('POST', '/api/tools/sizing/analyze', ({ body }) => analyze(ctx, body));
    route('POST', '/api/tools/sizing/:id', ({ params, body }) => update(ctx, params.id, body));
    route('POST', '/api/tools/sizing/:id/refine', ({ params, body }) => refine(ctx, params.id, body));
  },
  report,
  csv,
  analyze,
};
