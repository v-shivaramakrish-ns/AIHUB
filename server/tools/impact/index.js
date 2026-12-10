'use strict';
// Impact analysis: for every component in a package.xml, every place in the org that uses it. Two independent methods
// are combined: Salesforce's dependency API (MetadataComponentDependency) and a full text search of everything Stratos
// can read (code, flows, layouts, pages, objects split into fields and rules, workflows, reports...), plus field, object
// and class access from SOQL. Feature headers in comments (/* SF-323 Account Switch */) name the features, and AI
// explains the impact. Runs as a resumable job; nothing in the org is changed.
const fs = require('fs');
const jobs = require('../../lib/jobs');
const pkgxml = require('../../lib/pkgxml');
const S = require('./scan');

const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const readJson = (id, name, fallback) => { try { return JSON.parse(fs.readFileSync(jobs.attachment(id, name), 'utf8')); } catch { return fallback; } };
const writeJson = (id, name, v) => fs.writeFileSync(jobs.attachment(id, name), JSON.stringify(v));
const chunks = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

/** Every page of a query, handed over one batch at a time so large code bodies are never all in memory. */
async function eachPage(sf, c, soql, tooling, fn) {
  let r = await sf.request(c, `/services/data/v${c.apiVersion}${tooling ? '/tooling' : ''}/query?q=${encodeURIComponent(soql)}`);
  await fn(r.records || []);
  while (!r.done && r.nextRecordsUrl) { r = await sf.request(c, r.nextRecordsUrl); await fn(r.records || []); }
}

// ---------- step 1: read the package and find each component in the org ----------
const RESOLVE = {
  ApexClass: { soql: (l) => `SELECT Id, Name FROM ApexClass WHERE Name IN ${l}`, key: (r) => r.Name },
  ApexTrigger: { soql: (l) => `SELECT Id, Name FROM ApexTrigger WHERE Name IN ${l}`, key: (r) => r.Name },
  ApexPage: { soql: (l) => `SELECT Id, Name FROM ApexPage WHERE Name IN ${l}`, key: (r) => r.Name },
  ApexComponent: { soql: (l) => `SELECT Id, Name FROM ApexComponent WHERE Name IN ${l}`, key: (r) => r.Name },
  StaticResource: { soql: (l) => `SELECT Id, Name FROM StaticResource WHERE Name IN ${l}`, key: (r) => r.Name },
  PermissionSet: { soql: (l) => `SELECT Id, Name FROM PermissionSet WHERE Name IN ${l}`, key: (r) => r.Name },
  CustomPermission: { soql: (l) => `SELECT Id, DeveloperName FROM CustomPermission WHERE DeveloperName IN ${l}`, key: (r) => r.DeveloperName },
  CustomLabel: { tooling: true, soql: (l) => `SELECT Id, Name FROM ExternalString WHERE Name IN ${l}`, key: (r) => r.Name },
  LightningComponentBundle: { tooling: true, soql: (l) => `SELECT Id, DeveloperName FROM LightningComponentBundle WHERE DeveloperName IN ${l}`, key: (r) => r.DeveloperName },
  AuraDefinitionBundle: { tooling: true, soql: (l) => `SELECT Id, DeveloperName FROM AuraDefinitionBundle WHERE DeveloperName IN ${l}`, key: (r) => r.DeveloperName },
  Flow: { tooling: true, soql: (l) => `SELECT Id, Definition.DeveloperName FROM Flow WHERE Definition.DeveloperName IN ${l}`, key: (r) => r.Definition && r.Definition.DeveloperName, many: true },
  CustomObject: { tooling: true, names: (n) => n.filter((x) => /__(c|mdt|e|b|x)$/i.test(x)).map((x) => x.replace(/__(c|mdt|e|b|x)$/i, '')), soql: (l) => `SELECT Id, DeveloperName FROM CustomObject WHERE DeveloperName IN ${l}`, key: (r) => r.DeveloperName, match: (n) => n.replace(/__(c|mdt|e|b|x)$/i, '') },
};

async function resolve(sf, c, comps, h) {
  const byType = new Map();
  comps.forEach((x) => { if (!byType.has(x.type)) byType.set(x.type, []); byType.get(x.type).push(x); });
  for (const [type, list] of byType) {
    const def = RESOLVE[type];
    if (type === 'CustomField') {
      const leafs = [...new Set(list.map((x) => x.name.split('.').pop().replace(/__c$/i, '')))];
      const objs = [...new Set(list.map((x) => x.name.split('.')[0]).filter((o) => /__c$/i.test(o)).map((o) => o.replace(/__c$/i, '')))];
      const objIds = new Map();
      for (const part of chunks(objs, 200)) for (const r of await sf.query(c, `SELECT Id, DeveloperName FROM CustomObject WHERE DeveloperName IN (${sf.soqlList(part)})`, { tooling: true }).catch(() => [])) objIds.set(r.Id.slice(0, 15), `${r.DeveloperName}__c`);
      const found = new Map();
      for (const part of chunks(leafs, 200)) {
        for (const r of await sf.query(c, `SELECT Id, DeveloperName, TableEnumOrId FROM CustomField WHERE DeveloperName IN (${sf.soqlList(part)})`, { tooling: true }).catch(() => [])) {
          const obj = objIds.get(String(r.TableEnumOrId).slice(0, 15)) || r.TableEnumOrId;
          found.set(`${obj}.${r.DeveloperName}__c`.toLowerCase(), r.Id);
        }
      }
      for (const x of list) { const id = found.get(x.name.toLowerCase()); x.exists = /__c$/i.test(x.name) ? !!id : null; x.ids = id ? [id] : []; }
      continue;
    }
    if (!def) { for (const x of list) { x.exists = null; x.ids = []; } continue; }
    const names = def.names ? def.names(list.map((x) => x.name)) : list.map((x) => x.name);
    const found = new Map();
    for (const part of chunks(names.filter((n) => n !== '*'), 200)) {
      try {
        for (const r of await sf.query(c, def.soql(`(${sf.soqlList(part)})`), { tooling: !!def.tooling, max: 20000 })) {
          const k = String(def.key(r) || '').toLowerCase();
          if (!found.has(k)) found.set(k, []);
          found.get(k).push(r.Id);
        }
      } catch (e) { h.log(`Could not look up ${type}: ${e.message}`); }
    }
    for (const x of list) {
      const k = (def.match ? def.match(x.name) : x.name).toLowerCase();
      const ids = found.get(k) || [];
      x.exists = type === 'CustomObject' && !/__(c|mdt|e|b|x)$/i.test(x.name) ? true : ids.length > 0;
      x.ids = ids;
    }
  }
}

// ---------- step 2: Salesforce dependency API ----------
async function dependencies(sf, c, comps, h) {
  const refs = [];
  const idTo = new Map();
  comps.forEach((x, i) => (x.ids || []).forEach((id) => idTo.set(id.slice(0, 15), i)));
  const ids = [...new Set(comps.flatMap((x) => x.ids || []))];
  let failed = null;
  for (const [n, part] of chunks(ids, 100).entries()) {
    h.progress((n / Math.max(1, Math.ceil(ids.length / 100))) * 100, `Asking Salesforce for dependencies (${Math.min(ids.length, (n + 1) * 100)} of ${ids.length})`);
    try {
      const recs = await sf.query(c, `SELECT MetadataComponentId, MetadataComponentName, MetadataComponentType, MetadataComponentNamespace, RefMetadataComponentId FROM MetadataComponentDependency WHERE RefMetadataComponentId IN (${sf.soqlList(part)})`, { tooling: true, max: 50000 });
      for (const r of recs) {
        const comp = idTo.get(String(r.RefMetadataComponentId).slice(0, 15));
        if (comp == null) continue;
        refs.push({ comp, refType: r.MetadataComponentType, refName: r.MetadataComponentNamespace ? `${r.MetadataComponentNamespace}__${r.MetadataComponentName}` : r.MetadataComponentName, managed: !!r.MetadataComponentNamespace });
      }
    } catch (e) { failed = e.message; break; }
  }
  return { refs, idCount: ids.length, failed };
}

// ---------- step 3: read the org and search it ----------
const RETRIEVE_WILD = ['Flow', 'Layout', 'FlexiPage', 'QuickAction', 'CustomTab', 'CustomApplication', 'Workflow', 'ApprovalProcess', 'AssignmentRules', 'AutoResponseRules',
  'EscalationRules', 'DuplicateRule', 'MatchingRules', 'PathAssistant', 'GlobalValueSet', 'CustomMetadata', 'ReportType', 'SharingRules', 'EntitlementProcess', 'LightningMessageChannel'];
const COMMON_OBJECTS = ['Account', 'Contact', 'Lead', 'Opportunity', 'OpportunityLineItem', 'Case', 'Campaign', 'CampaignMember', 'Task', 'Event', 'User', 'Product2', 'Pricebook2', 'PricebookEntry', 'Quote', 'Order', 'OrderItem', 'Contract', 'Asset', 'Individual', 'WorkOrder', 'ServiceAppointment'];
const FOLDER_TYPE = { flows: 'Flow', layouts: 'Layout', flexipages: 'FlexiPage', quickActions: 'QuickAction', tabs: 'CustomTab', applications: 'CustomApplication', workflows: 'Workflow',
  approvalProcesses: 'ApprovalProcess', assignmentRules: 'AssignmentRules', autoResponseRules: 'AutoResponseRules', escalationRules: 'EscalationRules', duplicateRules: 'DuplicateRule',
  matchingRules: 'MatchingRules', pathAssistants: 'PathAssistant', globalValueSets: 'GlobalValueSet', customMetadata: 'CustomMetadata', reportTypes: 'ReportType', sharingRules: 'SharingRules',
  entitlementProcesses: 'EntitlementProcess', messageChannels: 'LightningMessageChannel', objects: 'CustomObject', reports: 'Report', dashboards: 'Dashboard' };

async function scanOrg(ctx, job, comps, h) {
  const { sf } = ctx;
  const c = await sf.getConn(job.input.org);
  const matcher = S.buildMatcher(comps);
  const hits = [];
  const features = {};
  const coverage = [];
  const notes = [];
  let units = 0;
  const visit = (type, rawName, file, text) => {
    if (!text) return;
    let name = rawName;
    try { name = decodeURIComponent(rawName); } catch { /* not encoded */ }
    const feats = /\.(cls|trigger|page|component|js|html|cmp|app|evt|flow|object|workflow)$/i.test(file) || ['ApexClass', 'ApexTrigger', 'ApexPage', 'ApexComponent', 'LightningComponentBundle', 'AuraDefinitionBundle', 'Flow'].includes(type) ? S.featuresOf(text) : { features: [], description: '' };
    for (const u of S.unitsOf(type, name, text, file)) {
      units += 1;
      const found = S.search(matcher, comps, u, feats.features);
      if (!found.length) continue;
      const cat = S.categoryOf(u);
      for (const f of found) hits.push({ ...f, refType: u.type, refName: u.name, file, category: cat, level: S.LEVEL[cat] });
      const fileKey = `${u.type}:${u.name}`;
      if (feats.features.length || feats.description) features[fileKey] = { features: [...new Map(feats.features.map((x) => [x.key, { key: x.key, title: x.title }])).values()].slice(0, 12), description: feats.description };
    }
  };
  const step = async (label, pct, fn) => {
    h.progress(pct, label);
    const before = units;
    try { const n = await fn(); coverage.push({ label, count: n ?? units - before }); } catch (e) { notes.push(`${label}: ${e.message}`); coverage.push({ label, count: 0, error: e.message }); }
  };

  let hidden = 0;
  await step('Apex classes', 4, async () => {
    let n = 0;
    await eachPage(sf, c, 'SELECT Name, NamespacePrefix, Body FROM ApexClass', false, (recs) => { for (const r of recs) { if (r.NamespacePrefix || !r.Body || r.Body === '(hidden)') { hidden += 1; continue; } n += 1; visit('ApexClass', r.Name, `classes/${r.Name}.cls`, r.Body); } });
    return n;
  });
  await step('Apex triggers', 12, async () => {
    let n = 0;
    await eachPage(sf, c, 'SELECT Name, NamespacePrefix, Body FROM ApexTrigger', false, (recs) => { for (const r of recs) { if (r.NamespacePrefix || !r.Body || r.Body === '(hidden)') { hidden += 1; continue; } n += 1; visit('ApexTrigger', r.Name, `triggers/${r.Name}.trigger`, r.Body); } });
    return n;
  });
  await step('Visualforce pages', 16, async () => { let n = 0; await eachPage(sf, c, 'SELECT Name, Markup FROM ApexPage WHERE NamespacePrefix = null', false, (recs) => { for (const r of recs) { n += 1; visit('ApexPage', r.Name, `pages/${r.Name}.page`, r.Markup); } }); return n; });
  await step('Visualforce components', 18, async () => { let n = 0; await eachPage(sf, c, 'SELECT Name, Markup FROM ApexComponent WHERE NamespacePrefix = null', false, (recs) => { for (const r of recs) { n += 1; visit('ApexComponent', r.Name, `components/${r.Name}.component`, r.Markup); } }); return n; });
  await step('Lightning web components', 22, async () => {
    const bundles = new Set();
    await eachPage(sf, c, 'SELECT FilePath, Source, LightningComponentBundle.DeveloperName, LightningComponentBundle.NamespacePrefix FROM LightningComponentResource', true, (recs) => {
      for (const r of recs) {
        const b = r.LightningComponentBundle || {};
        if (b.NamespacePrefix) continue;
        const name = b.DeveloperName || String(r.FilePath).split('/')[1];
        bundles.add(name);
        visit('LightningComponentBundle', name, r.FilePath, r.Source);
      }
    });
    return bundles.size;
  });
  await step('Aura components', 30, async () => {
    const bundles = new Set();
    await eachPage(sf, c, 'SELECT AuraDefinitionBundle.DeveloperName, AuraDefinitionBundle.NamespacePrefix, DefType, Format, Source FROM AuraDefinition', true, (recs) => {
      for (const r of recs) {
        const b = r.AuraDefinitionBundle || {};
        if (b.NamespacePrefix) continue;
        bundles.add(b.DeveloperName);
        visit('AuraDefinitionBundle', b.DeveloperName, `aura/${b.DeveloperName}/${b.DeveloperName}${String(r.DefType || '').toLowerCase()}.${String(r.Format || 'xml').toLowerCase()}`, r.Source);
      }
    });
    return bundles.size;
  });
  await step('Email templates', 36, async () => { let n = 0; await eachPage(sf, c, 'SELECT DeveloperName, Subject, Body, HtmlValue FROM EmailTemplate WHERE NamespacePrefix = null', false, (recs) => { for (const r of recs) { n += 1; visit('EmailTemplate', r.DeveloperName, `email/${r.DeveloperName}`, [r.Subject, r.Body, r.HtmlValue].filter(Boolean).join('\n')); } }); return n; });

  // Configuration comes from the Metadata API. Objects: every custom one, plus standard ones that carry custom fields or rules.
  const retrieveInto = async (types, pctLabel) => {
    const r = await sf.retrieve(c, types, { timeoutMs: 15 * 60 * 1000 });
    let n = 0;
    for (const [file, data] of r.files) {
      const parts = file.split('/');
      const type = FOLDER_TYPE[parts[0]];
      if (!type || file.endsWith('package.xml') || /-meta\.xml$/.test(file)) continue;
      const name = parts.slice(1).join('/').replace(/\.[^.]+$/, '');
      n += 1;
      visit(type, name, file, data.toString('utf8'));
    }
    if (r.messages && r.messages.length) notes.push(...[].concat(r.messages).slice(0, 5).map((m) => `${pctLabel}: ${m.problem || m.fileName || JSON.stringify(m)}`));
    return n;
  };
  await step('Flows', 42, () => retrieveInto([{ name: 'Flow', members: ['*'] }], 'Flows'));
  await step('Page layouts and Lightning pages', 52, () => retrieveInto([{ name: 'Layout', members: ['*'] }, { name: 'FlexiPage', members: ['*'] }], 'Layouts'));
  await step('Objects, fields, validation rules, list views, buttons', 62, async () => {
    const extra = new Set(COMMON_OBJECTS);
    const custom = await sf.query(c, 'SELECT TableEnumOrId FROM CustomField WHERE NamespacePrefix = null', { tooling: true, max: 50000 }).catch(() => []);
    for (const r of custom) if (r.TableEnumOrId && !/^[a-zA-Z0-9]{15,18}$/.test(r.TableEnumOrId)) extra.add(r.TableEnumOrId);
    for (const x of comps) if (/^(CustomField|ValidationRule|RecordType|ListView|WebLink|FieldSet|CompactLayout)$/.test(x.type)) extra.add(x.name.split('.')[0]);
    let n = await retrieveInto([{ name: 'CustomObject', members: ['*'] }], 'Custom objects');
    const inOrg = new Set((await sf.describeGlobal(c).catch(() => [])).map((o) => o.name.toLowerCase()));
    for (const part of chunks([...extra].filter((o) => !/__/.test(o) && (!inOrg.size || inOrg.has(o.toLowerCase()))), 40)) n += await retrieveInto([{ name: 'CustomObject', members: part }], 'Standard objects').catch((e) => { notes.push(`Standard objects ${part.slice(0, 3).join(', ')}…: ${e.message}`); return 0; });
    return n;
  });
  await step('Actions, apps, tabs, workflow, approvals, rules, custom metadata and more', 72, () => retrieveInto(RETRIEVE_WILD.filter((t) => !['Flow', 'Layout', 'FlexiPage'].includes(t)).map((t) => ({ name: t, members: ['*'] })), 'Configuration'));
  if (job.input.reports !== false) {
    await step('Reports and dashboards', 80, async () => {
      let n = 0;
      for (const [type, folderType] of [['Report', 'ReportFolder'], ['Dashboard', 'DashboardFolder']]) {
        const folders = (await sf.listMetadata(c, [{ type: folderType }])).map((f) => f.fullName).filter(Boolean);
        const members = [];
        for (const part of chunks(folders, 3)) members.push(...(await sf.listMetadata(c, part.map((f) => ({ type, folder: f })))).map((x) => x.fullName));
        if (type === 'Report') members.push(...(await sf.listMetadata(c, [{ type, folder: 'unfiled$public' }]).catch(() => [])).map((x) => x.fullName));
        const unique = [...new Set(members)];
        const capped = unique.slice(0, 5000);
        if (unique.length > capped.length) notes.push(`${unique.length - capped.length} ${type.toLowerCase()}s beyond the first 5,000 were not read.`);
        for (const part of chunks(capped, 400)) n += await retrieveInto([{ name: type, members: part }], `${type}s`);
      }
      return n;
    });
  } else coverage.push({ label: 'Reports and dashboards', count: 0, skipped: true });

  // Access from SOQL: who can see a field or object, and which permission sets and profiles open a class or page.
  const access = [];
  await step('Field, object and Apex access in permission sets and profiles', 90, async () => {
    let n = 0;
    const parent = (r) => (r.Parent && r.Parent.IsOwnedByProfile ? { refType: 'Profile', refName: (r.Parent.Profile && r.Parent.Profile.Name) || r.Parent.Name } : { refType: 'PermissionSet', refName: r.Parent ? r.Parent.Name : '?' });
    const fields = comps.map((x, i) => [x, i]).filter(([x]) => x.type === 'CustomField');
    for (const part of chunks(fields, 150)) {
      const recs = await sf.query(c, `SELECT Field, PermissionsRead, PermissionsEdit, Parent.Name, Parent.IsOwnedByProfile, Parent.Profile.Name FROM FieldPermissions WHERE Field IN (${sf.soqlList(part.map(([x]) => x.name))})`, { max: 50000 });
      for (const r of recs) { const i = part.find(([x]) => x.name.toLowerCase() === String(r.Field).toLowerCase()); if (i) { access.push({ comp: i[1], ...parent(r), snippet: `Field access: ${r.PermissionsEdit ? 'read and edit' : 'read only'}` }); n += 1; } }
    }
    const objs = comps.map((x, i) => [x, i]).filter(([x]) => x.type === 'CustomObject');
    for (const part of chunks(objs, 150)) {
      const recs = await sf.query(c, `SELECT SobjectType, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete, Parent.Name, Parent.IsOwnedByProfile, Parent.Profile.Name FROM ObjectPermissions WHERE SobjectType IN (${sf.soqlList(part.map(([x]) => x.name))})`, { max: 50000 });
      for (const r of recs) { const i = part.find(([x]) => x.name.toLowerCase() === String(r.SobjectType).toLowerCase()); if (i) { access.push({ comp: i[1], ...parent(r), snippet: `Object access: ${['Read', 'Create', 'Edit', 'Delete'].filter((p) => r[`Permissions${p}`]).join(', ') || 'none'}` }); n += 1; } }
    }
    const entities = [];
    comps.forEach((x, i) => { if (['ApexClass', 'ApexPage', 'CustomPermission'].includes(x.type)) for (const id of x.ids || []) entities.push([id, i]); });
    for (const part of chunks(entities, 150)) {
      const recs = await sf.query(c, `SELECT SetupEntityId, Parent.Name, Parent.IsOwnedByProfile, Parent.Profile.Name FROM SetupEntityAccess WHERE SetupEntityId IN (${sf.soqlList(part.map(([id]) => id))})`, { max: 50000 });
      for (const r of recs) { const i = part.find(([id]) => id.slice(0, 15) === String(r.SetupEntityId).slice(0, 15)); if (i) { access.push({ comp: i[1], ...parent(r), snippet: 'Enabled for this permission set or profile' }); n += 1; } }
    }
    const psets = comps.map((x, i) => [x, i]).filter(([x]) => x.type === 'PermissionSet');
    for (const [x, i] of psets) {
      const users = await sf.count(c, `SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name = '${sf.soqlEscape(x.name)}' AND Assignee.IsActive = true`).catch(() => null);
      if (users) { access.push({ comp: i, refType: 'User', refName: `${users} active user(s)`, snippet: 'Assigned to these users' }); n += 1; }
    }
    return n;
  });
  const byHolder = new Map();
  for (const a of access) { const k = `${a.comp}|${a.refType}|${a.snippet.split(':')[0]}`; if (!byHolder.has(k)) byHolder.set(k, []); byHolder.get(k).push(a); }
  const accessHit = (a, extra = {}) => ({ ...a, file: `${a.refType}: ${a.refName}`, line: null, confidence: 'exact', category: 'Access', level: S.LEVEL.Access, feature: null, count: 1, ...extra });
  for (const list of byHolder.values()) {
    if (list.length <= 3 || list[0].refType === 'User') { for (const a of list) hits.push(accessHit(a)); continue; }
    const names = list.map((a) => a.refName).sort((x, y) => x.localeCompare(y));
    const what = list[0].snippet.split(':')[0];
    hits.push(accessHit({ ...list[0], refName: `${list.length} ${list[0].refType === 'Profile' ? 'profiles' : 'permission sets'}` }, { file: `${what}: ${names.slice(0, 3).join(', ')} and ${names.length - 3} more`, snippet: `${what} in ${names.join(', ')}`.slice(0, 900), count: list.length }));
  }
  h.progress(100, `Searched ${units.toLocaleString()} part(s) of the org`);
  return { hits, features, coverage, notes, hidden, units };
}

// ---------- merge, AI, run ----------
function merge(comps, hits, deps) {
  const refs = new Map();
  const norm = (t, n) => `${t}:${String(n).toLowerCase().split('.').pop().replace(/__c$/, '')}`;
  for (const hit of hits) {
    const key = `${hit.comp}|${hit.refType}|${String(hit.refName).toLowerCase()}`;
    const ex = refs.get(key);
    if (ex) { ex.lines.push(...(hit.line ? [{ line: hit.line, snippet: hit.snippet }] : [])); ex.count += hit.count || 1; if (hit.confidence === 'exact') ex.confidence = 'exact'; if (!ex.feature && hit.feature) ex.feature = hit.feature; continue; }
    refs.set(key, { comp: hit.comp, refType: hit.refType, refName: hit.refName, file: hit.file, category: hit.category, level: hit.level, confidence: hit.confidence, feature: hit.feature, via: ['search'],
      lines: hit.line ? [{ line: hit.line, snippet: hit.snippet }] : [], snippet: hit.line ? '' : hit.snippet, count: hit.count || 1, n: norm(hit.refType, hit.refName) });
  }
  const byNorm = new Map([...refs.values()].map((r) => [`${r.comp}|${r.n}`, r]));
  for (const d of deps) {
    const n = norm(d.refType, d.refName);
    const ex = byNorm.get(`${d.comp}|${n}`);
    if (ex) { if (!ex.via.includes('dependency')) ex.via.push('dependency'); ex.confidence = 'exact'; continue; }
    const cat = d.refType === 'ApexClass' ? 'Logic' : S.CATEGORY[d.refType] || 'Other';
    const r = { comp: d.comp, refType: d.refType, refName: d.refName, file: d.managed ? 'Managed package (code hidden)' : `${d.refType}: ${d.refName}`, category: cat, level: S.LEVEL[cat], confidence: 'exact', feature: null, via: ['dependency'], lines: [], snippet: d.managed ? 'Reported by Salesforce; managed package code cannot be read' : 'Reported by Salesforce dependency API', count: 1, n };
    refs.set(`${d.comp}|${d.refType}|${String(d.refName).toLowerCase()}`, r);
    byNorm.set(`${d.comp}|${n}`, r);
  }
  return [...refs.values()].map(({ n, ...r }) => ({ ...r, lines: r.lines.slice(0, 5) }));
}

function featuresFrom(refs, fileFeatures, comps) {
  const map = new Map();
  for (const r of refs) {
    const ff = fileFeatures[`${r.refType}:${r.refName}`];
    const keys = r.feature ? [r.feature] : ff ? ff.features.map((f) => f.key).slice(0, 3) : [];
    for (const k of keys) {
      const title = ff && (ff.features.find((f) => f.key === k) || {}).title;
      const f = map.get(k) || { key: k, title: '', files: new Set(), components: new Set(), refs: 0, level: 'Low', source: 'header' };
      if (!f.title && title) f.title = title;
      f.files.add(`${r.refType} ${r.refName}`);
      f.components.add(`${comps[r.comp].type} ${comps[r.comp].name}`);
      f.refs += 1;
      if (S.RANK[r.level] > S.RANK[f.level]) f.level = r.level;
      map.set(k, f);
    }
  }
  return [...map.values()].map((f) => ({ ...f, files: [...f.files].slice(0, 30), components: [...f.components] })).sort((a, b) => S.RANK[b.level] - S.RANK[a.level] || b.refs - a.refs);
}

async function explain(ctx, run) {
  const comps = run.components.map((c) => {
    const refs = run.references.filter((r) => r.comp === c.index).slice(0, 25);
    return `${c.type} ${c.name} (${c.exists === false ? 'not in the org yet' : `${c.refs} reference(s)`}):\n${refs.map((r) => `  - ${r.refType} ${r.refName} [${r.category}${r.feature ? `, feature ${r.feature}` : ''}]${r.lines[0] ? `: ${r.lines[0].snippet}` : r.snippet ? `: ${r.snippet}` : ''}`).join('\n')}`;
  }).join('\n').slice(0, 14000);
  const heads = run.features.slice(0, 30).map((f) => `${f.key}${f.title ? ` ${f.title}` : ''}: ${f.files.slice(0, 6).join(', ')}`).join('\n');
  const prompt = `You are a Salesforce architect writing an impact analysis for a deployment. These components are about to change, with every place in the org that uses them:\n\n${comps}\n\nFeature headers found in the code comments:\n${heads || '(none)'}\n\nReply with JSON only, no prose, in this shape:\n{"summary":"3-4 sentences for a release manager","features":[{"feature":"short business feature name","key":"ticket key from the headers or empty","impact":"High|Medium|Low","components":["Type Name"],"why":"one sentence: what could break for users","test":"one sentence: what to retest"}],"risks":["short risk"]}\nInfer features from class, component, flow and page names and the code when there is no header. Group related references into one feature. At most 12 features.`;
  const r = await ctx.ai.ask(prompt);
  const text = String(r.text || '');
  const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  return {
    summary: String(json.summary || ''), model: r.model,
    features: (json.features || []).slice(0, 12).map((f) => ({ feature: String(f.feature || ''), key: String(f.key || ''), impact: ['High', 'Medium', 'Low'].includes(f.impact) ? f.impact : 'Medium', components: [].concat(f.components || []).map(String).slice(0, 12), why: String(f.why || ''), test: String(f.test || '') })),
    risks: [].concat(json.risks || []).map(String).slice(0, 10),
  };
}

function makeSteps(ctx) {
  const { sf } = ctx;
  return [
    {
      id: 'read', label: 'Read package and find components', stopOnFail: true,
      async run(job, step, h) {
        const c = await sf.getConn(job.input.org);
        const text = fs.readFileSync(jobs.attachment(job.id, 'package.xml'), 'utf8');
        const p = pkgxml.repair(text, { apiVersion: c.apiVersion });
        if (!p.componentCount) return { status: 'failed', detail: 'No components could be read from the package.xml.' };
        const comps = p.types.flatMap((t) => t.members.filter((m) => m !== '*').map((m) => ({ type: t.name, name: m })));
        const wild = p.types.filter((t) => t.members.includes('*')).map((t) => t.name);
        h.progress(30, `Looking up ${comps.length} component(s) in ${c.alias || c.username}`);
        await resolve(sf, c, comps, h);
        comps.forEach((x, i) => { x.index = i; });
        writeJson(job.id, 'components.json', comps);
        h.keep({ xmlStatus: p.status, xmlChanges: [...p.syntaxErrors, ...p.changes].slice(0, 20), wildcards: wild });
        const missing = comps.filter((x) => x.exists === false).length;
        return { status: 'passed', detail: `${comps.length} component(s) in ${p.types.length} type(s)${p.status === 'fixed' ? ' · the package.xml had problems that Stratos fixed' : ''}${missing ? ` · ${missing} not in the org yet` : ''}${wild.length ? ` · wildcards (*) in ${wild.join(', ')} are not searched` : ''}` };
      },
    },
    {
      id: 'deps', label: 'Salesforce dependency API',
      async run(job, step, h) {
        const c = await sf.getConn(job.input.org);
        const comps = readJson(job.id, 'components.json', []);
        const d = await dependencies(sf, c, comps, h);
        writeJson(job.id, 'deps.json', d.refs);
        h.keep({ depsFailed: d.failed });
        if (d.failed) return { status: 'warn', detail: `Salesforce did not answer the dependency query (${d.failed}). The full search still runs.` };
        return { status: 'passed', detail: `${d.refs.length} dependency record(s) for ${d.idCount} component id(s)` };
      },
    },
    {
      id: 'scan', label: 'Search the whole org',
      async run(job, step, h) {
        const comps = readJson(job.id, 'components.json', []);
        const r = await scanOrg(ctx, job, comps, h);
        writeJson(job.id, 'scan.json', r);
        return { status: r.notes.length ? 'warn' : 'passed', detail: `${r.units.toLocaleString()} part(s) searched · ${r.hits.length} match(es)${r.hidden ? ` · ${r.hidden} managed class(es) hidden by their package` : ''}${r.notes.length ? ` · ${r.notes.length} note(s)` : ''}` };
      },
    },
    {
      id: 'explain', label: 'Explain the impact with AI',
      async run(job, step, h) {
        if (job.input.ai === false) return { status: 'skipped', detail: 'Turned off for this run.' };
        h.progress(20, 'AI is reading the references and feature headers');
        const run = build(job, ctx);
        if (!run.references.length) return { status: 'skipped', detail: 'Nothing references these components, so there is nothing to explain.' };
        try {
          const ai = await explain(ctx, run);
          writeJson(job.id, 'ai.json', ai);
          return { status: 'passed', detail: `${ai.features.length} feature(s) explained` };
        } catch (e) { return { status: 'skipped', detail: `AI was not available (${e.message.slice(0, 160)}). The report has everything else.` }; }
      },
    },
  ];
}

function build(job) {
  const comps = readJson(job.id, 'components.json', []);
  const deps = readJson(job.id, 'deps.json', []);
  const scan = readJson(job.id, 'scan.json', { hits: [], features: {}, coverage: [], notes: [], hidden: 0, units: 0 });
  const references = merge(comps, scan.hits, deps).sort((a, b) => a.comp - b.comp || S.RANK[b.level] - S.RANK[a.level] || a.refType.localeCompare(b.refType) || String(a.refName).localeCompare(String(b.refName)));
  const components = comps.map((x) => {
    const mine = references.filter((r) => r.comp === x.index);
    const cats = {};
    for (const r of mine) cats[r.category] = (cats[r.category] || 0) + 1;
    return { index: x.index, type: x.type, name: x.name, exists: x.exists, refs: mine.length, level: mine.length ? S.levelOf(mine) : x.exists === false ? 'New' : 'None', categories: cats,
      high: mine.filter((r) => r.level === 'High').length, medium: mine.filter((r) => r.level === 'Medium').length, low: mine.filter((r) => r.level === 'Low').length };
  });
  const features = featuresFrom(references, scan.features, comps);
  const byCategory = Object.fromEntries(S.CATEGORIES.map((k) => [k, references.filter((r) => r.category === k).length]));
  const places = new Set(references.map((r) => `${r.refType}:${r.refName}`));
  return {
    components, references, features, byCategory,
    coverage: { scanned: scan.coverage, notes: scan.notes, hidden: scan.hidden, units: scan.units, depsFailed: job.state.depsFailed || null, wildcards: job.state.wildcards || [], xmlStatus: job.state.xmlStatus, xmlChanges: job.state.xmlChanges || [] },
    summary: {
      components: components.length, references: references.length, referencedBy: places.size, features: features.length,
      high: references.filter((r) => r.level === 'High').length, medium: references.filter((r) => r.level === 'Medium').length, low: references.filter((r) => r.level === 'Low').length,
      notInOrg: components.filter((x) => x.exists === false).length, unreferenced: components.filter((x) => !x.refs && x.exists !== false).length,
      possible: references.filter((r) => r.confidence === 'possible').length,
      score: references.length ? Math.round((references.filter((r) => r.level === 'High').length / references.length) * 100) : 0,
    },
  };
}

const finish = (ctx) => async (job) => {
  const c = await ctx.sf.getConn(job.input.org);
  const b = build(job);
  const ai = readJson(job.id, 'ai.json', null);
  const run = ctx.store.saveRun({
    kind: 'impact', title: `Impact analysis: ${job.input.fileName || 'package.xml'} in ${c.alias || c.username}`, org: ctx.sf.orgInfo(c), source: job.input.fileName || 'pasted package.xml',
    durationMs: Date.now() - new Date(job.createdAt).getTime(), ...b, ai, references: b.references.slice(0, 20000), truncated: b.references.length > 20000,
  });
  for (const n of ['package.xml', 'components.json', 'deps.json', 'scan.json', 'ai.json']) fs.rmSync(jobs.attachment(job.id, n), { force: true });
  const s = b.summary;
  return { runId: run.id, outcome: { label: s.high ? `${s.high} high-impact reference(s)` : 'Analysis ready', tone: s.high ? 'warn' : 'ok', text: `${s.references} reference(s) in ${s.referencedBy} place(s) for ${s.components} component(s)` } };
};

// ---------- report, card, csv ----------
const L_FILL = { High: 'FDE2E1', Medium: 'FFF6D6', Low: 'EEF2F7', New: 'DCF5E7', None: 'F4F5F7' };
const CAT_COLOR = { Logic: 'DC2626', 'User interface': '7C3AED', Access: '0EA5E9', 'Data model': 'D97706', Reports: '16A34A', Configuration: '64748B', Tests: '94A3B8', Other: 'CBD5E1' };

function report(run, docx) {
  const s = run.summary;
  const d = docx.create({ title: 'Impact analysis', subtitle: `${run.org.alias || run.org.username} · ${run.source} · ${new Date(run.createdAt).toLocaleString()}` });
  d.heading('Summary').kv([
    ['Components in the package', String(s.components)],
    ['References found', `${s.references} in ${s.referencedBy} place(s)`],
    ['Impact', `${s.high} high · ${s.medium} medium · ${s.low} low`],
    ['Features touched', String(s.features + (run.ai ? run.ai.features.length : 0))],
    ['Not in the org yet', String(s.notInOrg)],
    ['Not used anywhere', String(s.unreferenced)],
    ['How it was found', `Salesforce dependency API${run.coverage.depsFailed ? ' (not available this time)' : ''} and a full search of ${run.coverage.units.toLocaleString()} part(s) of the org`],
  ]);
  if (run.ai && run.ai.summary) d.heading('What this change means').paragraph({ text: run.ai.summary });
  if (run.ai && run.ai.features.length) {
    d.heading('Features at risk (AI)').table([
      { label: 'Feature', width: 2200, get: (f) => `${f.feature}${f.key ? ` (${f.key})` : ''}` },
      { label: 'Impact', width: 900, get: (f) => f.impact, fill: (f) => L_FILL[f.impact] },
      { label: 'Why', width: 3200, get: (f) => f.why },
      { label: 'Retest', width: 2700, get: (f) => f.test },
    ], run.ai.features);
  }
  if (run.features.length) {
    d.heading('Features named in code headers').table([
      { label: 'Feature', width: 2600, get: (f) => `${f.key}${f.title ? ` ${f.title}` : ''}` },
      { label: 'Impact', width: 900, get: (f) => f.level, fill: (f) => L_FILL[f.level] },
      { label: 'Where', width: 5500, get: (f) => f.files.slice(0, 8).join(', ') },
    ], run.features);
  }
  d.heading('Components').table([
    { label: 'Component', width: 3600, get: (x) => `${x.type} ${x.name}` },
    { label: 'Impact', width: 1000, get: (x) => x.level, fill: (x) => L_FILL[x.level] },
    { label: 'References', width: 1100, get: (x) => x.refs },
    { label: 'Where', width: 3300, get: (x) => Object.entries(x.categories).map(([k, v]) => `${k} ${v}`).join(', ') || (x.exists === false ? 'New component' : 'Not used') },
  ], run.components);
  d.heading('Every reference');
  d.table([
    { label: 'Component', width: 2200, get: (r) => `${run.components[r.comp].type} ${run.components[r.comp].name}` },
    { label: 'Used in', width: 2600, get: (r) => `${r.refType} ${r.refName}` },
    { label: 'Impact', width: 900, get: (r) => r.level, fill: (r) => L_FILL[r.level] },
    { label: 'Line and code', width: 3300, get: (r) => (r.lines.length ? r.lines.map((l) => `L${l.line}: ${l.snippet}`).join('\n') : r.snippet || '') + (r.confidence === 'possible' ? '\n(possible: same name, object not confirmed)' : '') },
  ], run.references.slice(0, 3000));
  if (run.references.length > 3000) d.paragraph({ text: `${run.references.length - 3000} more references are in the CSV export.`, italic: true, color: '5B6475' });
  d.heading('What was searched').bullets([
    ...run.coverage.scanned.map((x) => `${x.label}: ${x.skipped ? 'skipped' : x.error ? `could not be read (${x.error})` : `${x.count.toLocaleString()}`}`),
    ...(run.coverage.hidden ? [`${run.coverage.hidden} Apex class(es) and trigger(s) from managed packages hide their code; the dependency API still reports their references.`] : []),
    ...run.coverage.notes,
  ]);
  return d;
}

function card(run) {
  const s = run.summary;
  return {
    headline: `${s.references} reference(s) in ${s.referencedBy} place(s)`, score: s.score, scoreLabel: 'high impact', color: s.high ? 'DC2626' : s.medium ? 'D97706' : '16A34A',
    segments: S.CATEGORIES.map((k) => ({ label: k, value: run.byCategory[k] || 0, color: CAT_COLOR[k] })).filter((x) => x.value),
    stats: [['Components', s.components], ['High impact', s.high], ['Features', s.features + (run.ai ? run.ai.features.length : 0)], ['Not in org yet', s.notInOrg]],
  };
}

function csv(run) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Component type', 'Component', 'Used in type', 'Used in', 'Category', 'Impact', 'Confidence', 'Found by', 'Feature', 'Line', 'Code'],
    ...run.references.map((r) => [run.components[r.comp].type, run.components[r.comp].name, r.refType, r.refName, r.category, r.level, r.confidence, r.via.join('+'), r.feature || '', r.lines[0] ? r.lines[0].line : '', r.lines[0] ? r.lines[0].snippet : r.snippet])];
  return rows.map((r) => r.map(esc).join(',')).join('\r\n');
}

module.exports = {
  id: 'impact',
  kinds: ['impact'],
  card, report, csv,
  register({ route }, ctx) {
    jobs.register('impact', { steps: makeSteps(ctx), finish: finish(ctx), needsUser: true });
    route('POST', '/api/tools/impact/run', async ({ body }) => {
      if (!body.org) throw bad('Choose the org to analyse.');
      const text = String(body.xml || '');
      if (!text.trim()) throw bad('Paste or upload a package.xml.');
      const p = pkgxml.repair(text);
      if (!p.componentCount) throw bad('No components could be read from this package.xml. Try the XML generator to build or fix it.');
      if (p.componentCount > 2000) throw bad(`This package lists ${p.componentCount} components. Split it into packages of 2,000 or fewer.`);
      await ctx.sf.getConn(body.org);
      return jobs.create('impact', {
        title: `${body.fileName || 'package.xml'} in ${body.org}`,
        input: { org: body.org, fileName: body.fileName || null, ai: body.ai !== false, reports: body.reports !== false },
        files: { 'package.xml': Buffer.from(text, 'utf8') },
      });
    });
    // The code of one place that uses a component, read from the org now, so its lines can be shown highlighted.
    route('GET', '/api/tools/impact/source', async ({ query }) => {
      const run = ctx.store.getRun(String(query.get('run') || ''));
      if (!run || run.kind !== 'impact') throw bad('This analysis could not be found.');
      const type = String(query.get('type') || '');
      const name = String(query.get('name') || '');
      const field = { ApexClass: 'Body', ApexTrigger: 'Body', ApexPage: 'Markup', ApexComponent: 'Markup' }[type];
      if (!field || !/^[A-Za-z0-9_]+$/.test(name)) throw bad('Only Apex classes and triggers, and Visualforce pages and components, can be opened here.');
      const c = await ctx.sf.getConn(run.org.alias || run.org.username);
      const r = await ctx.sf.request(c, `/services/data/v${c.apiVersion}/query?q=${encodeURIComponent(`SELECT ${field} FROM ${type} WHERE Name = '${ctx.sf.soqlEscape(name)}' AND NamespacePrefix = null LIMIT 1`)}`);
      const rec = (r.records || [])[0];
      if (!rec || !rec[field] || rec[field] === '(hidden)') throw Object.assign(new Error(`${type} ${name} was not found in the org any more, or its code is hidden.`), { status: 404 });
      return { file: `${type}:${name}`, content: rec[field], live: true };
    });
  },
};
