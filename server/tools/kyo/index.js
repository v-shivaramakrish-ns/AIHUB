'use strict';
// Know your org: what an org is and how much room it has left. Edition, clouds and features, licenses, installed
// packages, every limit Salesforce reports, storage, data volumes and metadata counts against their allowances, with
// cautions and an overall headroom rating. Read only. Allowances that Salesforce does not report through the API are
// the published defaults for the edition and are labelled as such.

const fs = require('fs');
const jobs = require('../../lib/jobs');

const LIMIT_LABEL = {
  DailyApiRequests: 'API requests (24 h)', DataStorageMB: 'Data storage (MB)', FileStorageMB: 'File storage (MB)', DailyAsyncApexExecutions: 'Async Apex executions (24 h)',
  DailyBulkApiBatches: 'Bulk API batches (24 h)', DailyBulkV2QueryJobs: 'Bulk API 2.0 query jobs (24 h)', DailyBulkV2QueryFileStorageMB: 'Bulk API 2.0 query storage (MB)',
  DailyStreamingApiEvents: 'Streaming API events (24 h)', DailyDurableStreamingApiEvents: 'Durable streaming events (24 h)', HourlyPublishedPlatformEvents: 'Platform events published (hour)',
  DailyDeliveredPlatformEvents: 'Platform events delivered (24 h)', HourlyPublishedStandardVolumePlatformEvents: 'Standard-volume events published (hour)',
  MassEmail: 'Mass email (24 h)', SingleEmail: 'Single email (24 h)', DailyWorkflowEmails: 'Workflow emails (24 h)', HourlyTimeBasedWorkflow: 'Time-based workflow (hour)',
  ConcurrentAsyncGetReportInstances: 'Async report runs (concurrent)', ConcurrentSyncReportRuns: 'Sync report runs (concurrent)', HourlyAsyncReportRuns: 'Async report runs (hour)',
  HourlySyncReportRuns: 'Sync report runs (hour)', HourlyDashboardRefreshes: 'Dashboard refreshes (hour)', HourlyDashboardResults: 'Dashboard results (hour)',
  HourlyDashboardStatuses: 'Dashboard statuses (hour)', DailyAnalyticsDataflowJobExecutions: 'CRM Analytics dataflow runs (24 h)', PermissionSets: 'Permission sets',
  ActiveScratchOrgs: 'Active scratch orgs', DailyScratchOrgs: 'Scratch orgs created (24 h)', Package2VersionCreates: 'Package versions created (24 h)',
  DailyGenericStreamingApiEvents: 'Generic streaming events (24 h)', StreamingApiConcurrentClients: 'Streaming clients (concurrent)', DurableStreamingApiConcurrentClients: 'Durable streaming clients (concurrent)',
  HourlyODataCallout: 'OData callouts (hour)', HourlyLongTermIdMapping: 'Long-term id mappings (hour)', HourlyShortTermIdMapping: 'Short-term id mappings (hour)',
  DailyEinsteinDataInsightsStoryCreation: 'Einstein Discovery stories (24 h)', DailyEinsteinDiscoveryPredictAPICalls: 'Einstein Discovery predictions (24 h)',
  MaxContentDocumentsLimit: 'Content documents', DailyFunctionsApiCallLimit: 'Functions API calls (24 h)', PrivateConnectOutboundCalloutHourlyLimitMB: 'Private Connect callouts (MB per hour)',
};
const humanize = (k) => LIMIT_LABEL[k] || k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^Daily /, '').replace(/MB$/, ' (MB)');

// Published allowances by edition: custom objects, custom fields per object.
const EDITION = {
  developer: { objects: 400, fields: 500 }, enterprise: { objects: 200, fields: 500 }, unlimited: { objects: 2000, fields: 800 }, performance: { objects: 2000, fields: 800 },
  professional: { objects: 50, fields: 100 }, essentials: { objects: 10, fields: 25 },
};
const editionOf = (type) => { const t = String(type || '').toLowerCase(); return Object.keys(EDITION).find((k) => t.includes(k)) || 'enterprise'; };
const CLOUD_RULES = [
  ['Service Cloud', (e) => e.serviceUsers > 0 || e.has('Knowledge__kav') || e.psl(/service cloud/i), (e) => (e.serviceUsers ? `${e.serviceUsers} Service Cloud user(s)` : 'Service Cloud license')],
  ['Experience Cloud', (e) => e.networks > 0 || e.lic(/community|customer|partner|external/i), (e) => (e.networks ? `${e.networks} site(s)` : 'Experience Cloud licenses')],
  ['Field Service', (e) => e.ns('FSL') || e.psl(/field service/i), () => 'Field Service package or license'],
  ['Salesforce CPQ', (e) => e.ns('SBQQ'), () => 'SBQQ package'],
  ['Salesforce Billing', (e) => e.ns('blng'), () => 'blng package'],
  ['Health Cloud', (e) => e.ns('HealthCloudGA') || e.psl(/health cloud/i), () => 'Health Cloud package or license'],
  ['Life Sciences Cloud', (e) => e.psl(/life sciences/i), () => 'Life Sciences license'],
  ['Financial Services Cloud', (e) => e.ns('FinServ') || e.psl(/financial services/i), () => 'Financial Services package or license'],
  ['Nonprofit (NPSP)', (e) => e.ns('npsp') || e.ns('npe01'), () => 'NPSP package'],
  ['Education Cloud', (e) => e.ns('hed') || e.psl(/education/i), () => 'EDA package or license'],
  ['Marketing Cloud Account Engagement', (e) => e.ns('pi') || e.psl(/pardot|account engagement/i), () => 'Pardot package or license'],
  ['Marketing Cloud Connect', (e) => e.ns('et4ae5'), () => 'et4ae5 package'],
  ['Data Cloud', (e) => e.psl(/data cloud|\bcdp\b|customer data platform/i), () => 'Data Cloud license'],
  ['Agentforce and Einstein', (e) => e.psl(/agentforce|einstein|generative ai/i), () => 'Einstein or Agentforce license'],
  ['CRM Analytics', (e) => e.psl(/crm analytics|tableau crm|analytics platform|einstein analytics/i), () => 'CRM Analytics license'],
  ['OmniStudio / Industries', (e) => e.ns('vlocity_cmt') || e.ns('vlocity_ins') || e.ns('omnistudio') || e.psl(/omnistudio|industries/i), () => 'OmniStudio package or license'],
  ['Commerce Cloud', (e) => e.psl(/commerce/i), () => 'Commerce license'],
  ['Revenue Cloud', (e) => e.psl(/revenue/i), () => 'Revenue Cloud license'],
  ['Sales Cloud', (e) => e.records.Opportunity > 0 || e.records.Lead > 0, (e) => `${(e.records.Opportunity || 0).toLocaleString()} opportunities, ${(e.records.Lead || 0).toLocaleString()} leads`],
];

const pctOf = (used, max) => (max ? Math.round((used / max) * 1000) / 10 : null);
const statusOf = (pct, warn = 75, bad = 90) => (pct == null ? 'info' : pct >= bad ? 'red' : pct >= warn ? 'orange' : 'green');

async function profile(ctx, orgName, on = () => {}) {
  const { sf } = ctx;
  const c = await sf.getConn(orgName);
  on(8, 'Reading the edition, limits, licenses and packages');
  const notes = [];
  const safe = async (label, fn, fallback = null) => { try { return await fn(); } catch (e) { notes.push(`${label}: ${e.message.slice(0, 160)}`); return fallback; } };
  const v = `/services/data/v${c.apiVersion}`;
  const cnt = (soql, tooling) => safe(soql.split(' FROM ')[1].split(' ')[0], () => sf.count(c, soql, { tooling }));

  const [orgRec, rawLimits, userLic, psl, pkgLic, packages, sobjects, recordCount] = await Promise.all([
    safe('Organization', async () => (await sf.query(c, 'SELECT Name, OrganizationType, InstanceName, IsSandbox, TrialExpirationDate, NamespacePrefix, CreatedDate, LanguageLocaleKey, DefaultLocaleSidKey, TimeZoneSidKey, Country FROM Organization LIMIT 1'))[0], {}),
    safe('Limits', () => sf.request(c, `${v}/limits`), {}),
    safe('User licenses', () => sf.query(c, 'SELECT Name, MasterLabel, Status, TotalLicenses, UsedLicenses FROM UserLicense'), []),
    safe('Permission set licenses', () => sf.query(c, 'SELECT MasterLabel, DeveloperName, Status, TotalLicenses, UsedLicenses, ExpirationDate FROM PermissionSetLicense'), []),
    safe('Package licenses', () => sf.query(c, 'SELECT NamespacePrefix, Status, AllowedLicenses, UsedLicenses, ExpirationDate FROM PackageLicense'), []),
    safe('Installed packages', () => sf.query(c, 'SELECT SubscriberPackage.Name, SubscriberPackage.NamespacePrefix, SubscriberPackageVersion.Name, SubscriberPackageVersion.MajorVersion, SubscriberPackageVersion.MinorVersion, SubscriberPackageVersion.PatchVersion FROM InstalledSubscriberPackage', { tooling: true }), []),
    safe('Objects', async () => (await sf.request(c, `${v}/sobjects`)).sobjects, []),
    safe('Record counts', async () => (await sf.request(c, `${v}/limits/recordCount`)).sObjects || [], []),
  ]);
  const records = Object.fromEntries(recordCount.map((r) => [r.name, r.count]));
  const isNs = (n) => /^[a-zA-Z0-9]+__\w+__[a-z]+$/.test(n);
  const own = sobjects.filter((o) => o.custom && !isNs(o.name));
  const objects = {
    custom: own.filter((o) => /__c$/.test(o.name) && !o.customSetting).length, settings: own.filter((o) => o.customSetting).length,
    mdt: own.filter((o) => /__mdt$/.test(o.name)).length, events: own.filter((o) => /__e$/.test(o.name)).length, big: own.filter((o) => /__b$/.test(o.name)).length,
    external: own.filter((o) => /__x$/.test(o.name)).length, managed: sobjects.filter((o) => o.custom && isNs(o.name)).length, total: sobjects.length,
  };
  on(35, 'Counting objects, fields, Apex, flows, components, users and more');

  const [classes, triggers, coverage, fields, customObjIds, labels, statics, flows, lwc, aura, pages, vfComponents, workflowRules, validation, layouts, flexi, tabs, apps,
    permsets, psgs, profiles, roles, groups, queues, recordTypes, reports, dashboards, emails, networks, connected, named, remote, scheduled, flexQueue,
    activeUsers, standardUsers, inactiveUsers, stale, serviceUsers, frozen] = await Promise.all([
    safe('Apex classes', () => sf.query(c, 'SELECT LengthWithoutComments FROM ApexClass WHERE NamespacePrefix = null', { max: 20000 }), []),
    safe('Apex triggers', () => sf.query(c, 'SELECT LengthWithoutComments, Status FROM ApexTrigger WHERE NamespacePrefix = null', { max: 20000 }), []),
    safe('Code coverage', async () => { const r = await sf.query(c, 'SELECT PercentCovered FROM ApexOrgWideCoverage', { tooling: true }); return r[0] ? r[0].PercentCovered : null; }),
    safe('Custom fields', () => sf.query(c, 'SELECT TableEnumOrId FROM CustomField WHERE NamespacePrefix = null', { tooling: true, max: 100000 }), []),
    safe('Custom objects', () => sf.query(c, 'SELECT Id, DeveloperName FROM CustomObject WHERE NamespacePrefix = null', { tooling: true, max: 20000 }), []),
    cnt('SELECT Id FROM ExternalString WHERE NamespacePrefix = null', true),
    safe('Static resources', () => sf.query(c, 'SELECT BodyLength FROM StaticResource WHERE NamespacePrefix = null', { max: 20000 }), []),
    safe('Flows', () => sf.query(c, 'SELECT IsActive, ProcessType, NamespacePrefix FROM FlowDefinitionView', { max: 20000 }), []),
    cnt('SELECT Id FROM LightningComponentBundle WHERE NamespacePrefix = null', true),
    cnt('SELECT Id FROM AuraDefinitionBundle WHERE NamespacePrefix = null', true),
    cnt('SELECT Id FROM ApexPage WHERE NamespacePrefix = null'),
    cnt('SELECT Id FROM ApexComponent WHERE NamespacePrefix = null'),
    cnt('SELECT Id FROM WorkflowRule WHERE NamespacePrefix = null', true),
    safe('Validation rules', () => sf.query(c, 'SELECT Active FROM ValidationRule WHERE NamespacePrefix = null', { tooling: true, max: 50000 }), []),
    cnt('SELECT Id FROM Layout', true),
    cnt('SELECT Id FROM FlexiPage WHERE NamespacePrefix = null', true),
    cnt('SELECT Id FROM CustomTab WHERE NamespacePrefix = null', true),
    cnt('SELECT Id FROM CustomApplication WHERE NamespacePrefix = null', true),
    cnt('SELECT Id FROM PermissionSet WHERE IsOwnedByProfile = false AND NamespacePrefix = null'),
    cnt('SELECT Id FROM PermissionSetGroup'),
    cnt('SELECT Id FROM Profile'),
    cnt('SELECT Id FROM UserRole'),
    cnt("SELECT Id FROM Group WHERE Type = 'Regular'"),
    cnt("SELECT Id FROM Group WHERE Type = 'Queue'"),
    cnt('SELECT Id FROM RecordType'),
    cnt('SELECT Id FROM Report'),
    cnt('SELECT Id FROM Dashboard'),
    cnt('SELECT Id FROM EmailTemplate'),
    sf.count(c, 'SELECT Id FROM Network').catch(() => 0),
    cnt('SELECT Id FROM ConnectedApplication'),
    cnt('SELECT Id FROM NamedCredential'),
    cnt('SELECT Id FROM RemoteProxy', true),
    cnt("SELECT Id FROM CronTrigger WHERE CronJobDetail.JobType = '7' AND State NOT IN ('DELETED', 'COMPLETE')"),
    cnt("SELECT Id FROM AsyncApexJob WHERE Status = 'Holding'"),
    cnt('SELECT Id FROM User WHERE IsActive = true'),
    cnt("SELECT Id FROM User WHERE IsActive = true AND UserType = 'Standard'"),
    cnt('SELECT Id FROM User WHERE IsActive = false'),
    cnt("SELECT Id FROM User WHERE IsActive = true AND UserType = 'Standard' AND (LastLoginDate < LAST_N_DAYS:90 OR LastLoginDate = null)"),
    cnt('SELECT Id FROM User WHERE IsActive = true AND UserPermissionsSupportUser = true'),
    cnt('SELECT Id FROM UserLogin WHERE IsFrozen = true'),
  ]);

  on(85, 'Rating the headroom and writing the cautions');
  const ed = editionOf(orgRec.OrganizationType);
  const allow = EDITION[ed];
  const objName = new Map(customObjIds.map((o) => [o.Id.slice(0, 15), `${o.DeveloperName}__c`]));
  const perObject = new Map();
  for (const f of fields) { const k = objName.get(String(f.TableEnumOrId).slice(0, 15)) || f.TableEnumOrId; perObject.set(k, (perObject.get(k) || 0) + 1); }
  const topFields = [...perObject].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count, max: allow.fields, pct: pctOf(count, allow.fields) }));
  const apexChars = [...classes, ...triggers].reduce((n, r) => n + (r.LengthWithoutComments || 0), 0);
  const staticMB = statics.reduce((n, r) => n + (r.BodyLength || 0), 0) / 1048576;
  const ownFlows = flows.filter((f) => !f.NamespacePrefix);
  const activeFlows = ownFlows.filter((f) => f.IsActive);
  const processBuilders = activeFlows.filter((f) => f.ProcessType === 'Workflow').length;

  const limits = Object.entries(rawLimits || {}).filter(([, x]) => x && typeof x.Max === 'number').map(([key, x]) => {
    const used = Math.max(0, x.Max - x.Remaining);
    const pct = pctOf(used, x.Max);
    return { key, label: humanize(key), used, max: x.Max, remaining: x.Remaining, pct, status: x.Max ? statusOf(pct) : 'info' };
  }).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
  const lim = (k) => limits.find((x) => x.key === k);
  const storage = { data: lim('DataStorageMB') || null, file: lim('FileStorageMB') || null };

  const metadata = [
    ['Data model', 'Custom objects', objects.custom, allow.objects, `${ed} edition allowance; ${objects.managed} more come from packages`],
    ['Data model', 'Custom fields', fields.length, null, `${perObject.size} object(s) have custom fields`],
    ['Data model', 'Most fields on one object', topFields[0] ? topFields[0].count : 0, allow.fields, topFields[0] ? topFields[0].name : ''],
    ['Data model', 'Custom metadata types', objects.mdt, null, ''],
    ['Data model', 'Custom settings', objects.settings, null, ''],
    ['Data model', 'Platform events', objects.events, null, ''],
    ['Data model', 'Big objects', objects.big, null, ''],
    ['Data model', 'External objects', objects.external, null, ''],
    ['Data model', 'Record types', recordTypes, null, ''],
    ['Code', 'Apex classes', classes.length, null, ''],
    ['Code', 'Apex triggers', triggers.length, null, `${triggers.filter((t) => t.Status !== 'Active').length} inactive`],
    ['Code', 'Apex code used (characters)', apexChars, 6000000, 'Salesforce allows 6,000,000 characters of Apex (comments and test classes not counted)'],
    ['Code', 'Org-wide code coverage (%)', coverage == null ? null : Math.round(coverage), null, 'Production deployments need 75%'],
    ['Code', 'Lightning web components', lwc, null, ''],
    ['Code', 'Aura components', aura, null, ''],
    ['Code', 'Visualforce pages', pages, null, ''],
    ['Code', 'Visualforce components', vfComponents, null, ''],
    ['Code', 'Static resources (MB)', Math.round(staticMB * 10) / 10, 250, 'Salesforce allows 250 MB of static resources'],
    ['Automation', 'Flows', ownFlows.length, null, `${activeFlows.length} active`],
    ['Automation', 'Active Process Builder processes', processBuilders, null, 'Retired: Salesforce ended support on 31 December 2025'],
    ['Automation', 'Workflow rules', workflowRules, null, 'Retired: Salesforce ended support on 31 December 2025'],
    ['Automation', 'Validation rules', validation.length, null, `${validation.filter((x) => x.Active).length} active`],
    ['Automation', 'Scheduled Apex jobs', scheduled, 100, 'Salesforce allows 100 scheduled Apex jobs at a time'],
    ['Automation', 'Apex jobs waiting in the flex queue', flexQueue, 100, 'The flex queue holds up to 100 batch jobs'],
    ['User interface', 'Page layouts', layouts, null, ''],
    ['User interface', 'Lightning pages', flexi, null, ''],
    ['User interface', 'Custom tabs', tabs, null, ''],
    ['User interface', 'Apps', apps, null, ''],
    ['User interface', 'Custom labels', labels, 15000, 'Salesforce allows 15,000 custom labels'],
    ['User interface', 'Email templates', emails, null, ''],
    ['User interface', 'Experience Cloud sites', networks, 100, 'Salesforce allows 100 sites per org'],
    ['Access', 'Permission sets', permsets, lim('PermissionSets') ? lim('PermissionSets').max : null, ''],
    ['Access', 'Permission set groups', psgs, null, ''],
    ['Access', 'Profiles', profiles, null, ''],
    ['Access', 'Roles', roles, null, ''],
    ['Access', 'Public groups', groups, null, ''],
    ['Access', 'Queues', queues, null, ''],
    ['Integration', 'Connected apps', connected, null, ''],
    ['Integration', 'Named credentials', named, null, ''],
    ['Integration', 'Remote site settings', remote, null, ''],
    ['Insights', 'Reports', reports, null, ''],
    ['Insights', 'Dashboards', dashboards, null, ''],
  ].map(([group, label, count, max, note]) => ({ group, label, count, max, pct: count != null && max ? pctOf(count, max) : null, status: count != null && max ? statusOf(pctOf(count, max)) : 'info', note }));

  const today = Date.now();
  const days = (d) => (d ? Math.round((new Date(d).getTime() - today) / 86400000) : null);
  const licenses = {
    user: userLic.filter((l) => l.TotalLicenses > 0).map((l) => ({ name: l.MasterLabel || l.Name, total: l.TotalLicenses, used: l.UsedLicenses, pct: pctOf(l.UsedLicenses, l.TotalLicenses), status: l.Status })).sort((a, b) => b.total - a.total),
    permissionSet: psl.filter((l) => l.TotalLicenses > 0).map((l) => ({ name: l.MasterLabel, total: l.TotalLicenses, used: l.UsedLicenses, pct: pctOf(l.UsedLicenses, l.TotalLicenses), expires: l.ExpirationDate, days: days(l.ExpirationDate), status: l.Status })).sort((a, b) => b.total - a.total),
    package: pkgLic.map((l) => ({ namespace: l.NamespacePrefix, total: l.AllowedLicenses, used: l.UsedLicenses, pct: l.AllowedLicenses > 0 ? pctOf(l.UsedLicenses, l.AllowedLicenses) : null, expires: l.ExpirationDate, days: days(l.ExpirationDate), status: l.Status })),
  };
  const pkgs = packages.map((p) => ({ name: (p.SubscriberPackage || {}).Name, namespace: (p.SubscriberPackage || {}).NamespacePrefix, version: p.SubscriberPackageVersion ? `${p.SubscriberPackageVersion.Name || ''} ${[p.SubscriberPackageVersion.MajorVersion, p.SubscriberPackageVersion.MinorVersion, p.SubscriberPackageVersion.PatchVersion].filter((x) => x != null).join('.')}`.trim() : '' })).sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const nsSet = new Set(pkgs.map((p) => String(p.namespace || '').toLowerCase()).concat(licenses.package.map((p) => String(p.namespace || '').toLowerCase())));
  const pslNames = [...licenses.permissionSet.map((l) => l.name), ...userLic.map((l) => l.MasterLabel || l.Name)].join(' | ');
  const evidence = {
    serviceUsers: serviceUsers || 0, networks: networks || 0, records, has: (n) => sobjects.some((o) => o.name === n),
    ns: (n) => nsSet.has(n.toLowerCase()), psl: (re) => re.test(pslNames), lic: (re) => licenses.user.some((l) => re.test(l.name) && l.total > 0),
  };
  const clouds = CLOUD_RULES.filter(([, test]) => test(evidence)).map(([name, , why]) => ({ name, evidence: why(evidence) }));

  const cautions = [];
  const caution = (level, title, text) => cautions.push({ level, title, text });
  for (const l of limits) if (l.status !== 'green' && l.status !== 'info') caution(l.status, `${l.label} at ${l.pct}%`, `${l.used.toLocaleString()} of ${l.max.toLocaleString()} used, ${l.remaining.toLocaleString()} left.`);
  for (const m of metadata) if (m.status === 'red' || m.status === 'orange') caution(m.status, `${m.label}: ${m.pct}% of the allowance`, `${m.count.toLocaleString()} of ${m.max.toLocaleString()}. ${m.note}`.trim());
  for (const f of topFields.filter((x) => x.pct >= 75).slice(1)) caution(f.pct >= 90 ? 'red' : 'orange', `${f.name} has ${f.count} custom fields`, `${f.pct}% of the ${f.max} allowed per object in ${ed} edition.`);
  if (coverage === 0 && classes.length) caution('orange', 'No code coverage recorded', 'Org-wide coverage is 0%, which usually means the Apex tests have never been run here. Run all tests to see the real figure; production deployments need 75%.');
  else if (coverage != null && coverage < 75) caution('red', `Code coverage is ${Math.round(coverage)}%`, 'Production deployments with Apex fail below 75%.');
  else if (coverage != null && coverage < 85) caution('orange', `Code coverage is ${Math.round(coverage)}%`, 'Close to the 75% that production deployments need.');
  if (processBuilders) caution('orange', `${processBuilders} Process Builder process(es) still active`, 'Salesforce ended support for Process Builder on 31 December 2025. Migrate them to flows.');
  if (workflowRules) caution('orange', `${workflowRules} workflow rule(s) in the org`, 'Salesforce ended support for Workflow Rules on 31 December 2025. Migrate them to flows.');
  for (const l of [...licenses.permissionSet, ...licenses.package]) {
    const n = l.name || l.namespace;
    if (l.days != null && l.days < 0) caution('red', `${n} license expired`, `It expired on ${String(l.expires).slice(0, 10)}.`);
    else if (l.days != null && l.days <= 60) caution('orange', `${n} license expires in ${l.days} day(s)`, `On ${String(l.expires).slice(0, 10)}.`);
  }
  for (const l of licenses.user) if (l.total >= 5 && l.pct >= 95) caution('orange', `${l.name} licenses ${l.pct >= 100 ? 'all used' : `${l.pct}% used`}`, `${l.used} of ${l.total}. New users of this type need more licenses.`);
  if (stale) caution('orange', `${stale} active user(s) have not logged in for 90 days`, 'They hold licenses. Freeze or deactivate the ones who left.');
  if (orgRec.TrialExpirationDate && days(orgRec.TrialExpirationDate) <= 30) caution(days(orgRec.TrialExpirationDate) < 0 ? 'red' : 'orange', 'Trial or org expiry is close', `This org expires on ${String(orgRec.TrialExpirationDate).slice(0, 10)}.`);
  cautions.sort((a, b) => (a.level === b.level ? 0 : a.level === 'red' ? -1 : 1));

  // Rating: every measured allowance scores 100 below 75% used, 60 up to 90%, 20 above; each other caution counts the
  // same way. Each caution then takes points off, and red cautions cap the rating: one keeps it out of green, three make it red.
  const scoreOf = (s) => (s === 'red' ? 20 : s === 'orange' ? 60 : 100);
  const scored = [...limits.filter((l) => l.max > 0 && l.status !== 'info'), ...metadata.filter((m) => m.max), ...licenses.user.filter((l) => l.total >= 5).map((l) => ({ status: l.pct >= 100 ? 'orange' : 'green' }))].map((x) => scoreOf(x.status));
  const extra = cautions.filter((x) => !/% of the allowance|at \d/.test(x.title)).map((x) => scoreOf(x.level));
  const all = [...scored, ...extra];
  const reds = cautions.filter((x) => x.level === 'red').length;
  const oranges = cautions.length - reds;
  let score = all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : 100;
  score = Math.max(0, score - 5 * reds - 2 * oranges);
  if (reds) score = Math.min(score, 79);
  if (reds >= 3) score = Math.min(score, 59);
  const color = score >= 80 ? 'green' : score >= 60 ? 'orange' : 'red';

  return {
    org: sf.orgInfo(c), notes,
    profile: {
      name: orgRec.Name, edition: orgRec.OrganizationType, instance: orgRec.InstanceName, sandbox: !!orgRec.IsSandbox, created: orgRec.CreatedDate, namespace: orgRec.NamespacePrefix || null,
      locale: orgRec.DefaultLocaleSidKey, language: orgRec.LanguageLocaleKey, timezone: orgRec.TimeZoneSidKey, country: orgRec.Country, trialEnds: orgRec.TrialExpirationDate || null, apiVersion: c.apiVersion,
    },
    clouds, packages: pkgs, licenses, limits, storage, metadata, topFields, objects,
    records: recordCount.filter((r) => r.count > 0).sort((a, b) => b.count - a.count).slice(0, 20),
    users: { active: activeUsers, standard: standardUsers, inactive: inactiveUsers, stale, frozen, service: serviceUsers },
    cautions,
    summary: { score, color, red: cautions.filter((x) => x.level === 'red').length, orange: cautions.filter((x) => x.level === 'orange').length, risks: cautions.length, limits: limits.length, metadata: metadata.length, packages: pkgs.length, clouds: clouds.length },
  };
}

const HEX = { green: '16A34A', orange: 'D97706', red: 'DC2626', info: '64748B' };
const FILL = { green: 'DCF5E7', orange: 'FFF1D6', red: 'FDE2E1', info: 'F4F5F7' };

function report(run, docx) {
  const s = run.summary;
  const p = run.profile;
  const d = docx.create({ title: 'Know your org', subtitle: `${p.name || run.org.username} · ${new Date(run.createdAt).toLocaleString()}` });
  d.heading('Overview').kv([
    ['Overall headroom', `${s.score}% (${s.color})`], ['Org', `${p.name} · ${p.edition}${p.sandbox ? ' · sandbox' : ''}`], ['Instance', p.instance || ''], ['Created', String(p.created || '').slice(0, 10)],
    ['Locale and time zone', `${p.locale || ''} · ${p.timezone || ''}`], ['Clouds and features', run.clouds.map((x) => x.name).join(', ') || 'Core platform'],
    ['Users', `${run.users.active ?? '-'} active (${run.users.standard ?? '-'} internal), ${run.users.inactive ?? '-'} inactive`],
    ['Cautions', `${s.red} red, ${s.orange} orange`],
  ]);
  if (run.cautions.length) d.heading('Cautions').table([{ label: 'Level', width: 1000, get: (x) => x.level, fill: (x) => FILL[x.level] }, { label: 'What', width: 3600, get: (x) => x.title }, { label: 'Detail', width: 4400, get: (x) => x.text }], run.cautions);
  d.heading('Storage').kv([
    ['Data storage', run.storage.data ? `${run.storage.data.used.toLocaleString()} of ${run.storage.data.max.toLocaleString()} MB (${run.storage.data.pct}%)` : 'n/a'],
    ['File storage', run.storage.file ? `${run.storage.file.used.toLocaleString()} of ${run.storage.file.max.toLocaleString()} MB (${run.storage.file.pct}%)` : 'n/a'],
  ]);
  d.heading('Metadata and allowances').table([
    { label: 'Area', width: 1600, get: (m) => m.group }, { label: 'Item', width: 3000, get: (m) => m.label }, { label: 'Count', width: 1200, get: (m) => (m.count == null ? 'n/a' : m.count.toLocaleString()) },
    { label: 'Allowance', width: 1200, get: (m) => (m.max ? m.max.toLocaleString() : ''), fill: (m) => FILL[m.status] }, { label: 'Note', width: 2000, get: (m) => m.note },
  ], run.metadata);
  d.heading('Limits').table([
    { label: 'Limit', width: 4200, get: (l) => l.label }, { label: 'Used', width: 1500, get: (l) => l.used.toLocaleString() }, { label: 'Max', width: 1500, get: (l) => l.max.toLocaleString() },
    { label: 'Used %', width: 1800, get: (l) => (l.pct == null ? '' : `${l.pct}%`), fill: (l) => FILL[l.status] },
  ], run.limits);
  if (run.licenses.user.length) d.heading('User licenses').table([{ label: 'License', width: 4500, get: (l) => l.name }, { label: 'Used', width: 1500, get: (l) => l.used }, { label: 'Total', width: 1500, get: (l) => l.total }, { label: 'Used %', width: 1500, get: (l) => `${l.pct}%` }], run.licenses.user);
  if (run.licenses.permissionSet.length) d.heading('Permission set licenses').table([{ label: 'License', width: 4300, get: (l) => l.name }, { label: 'Used', width: 1300, get: (l) => l.used }, { label: 'Total', width: 1300, get: (l) => l.total }, { label: 'Expires', width: 2100, get: (l) => (l.expires ? String(l.expires).slice(0, 10) : '') }], run.licenses.permissionSet);
  if (run.packages.length) d.heading('Installed packages').table([{ label: 'Package', width: 4500, get: (x) => x.name }, { label: 'Namespace', width: 2000, get: (x) => x.namespace || '' }, { label: 'Version', width: 2500, get: (x) => x.version }], run.packages);
  if (run.records.length) d.heading('Largest objects by records').table([{ label: 'Object', width: 5000, get: (x) => x.name }, { label: 'Records', width: 4000, get: (x) => x.count.toLocaleString() }], run.records);
  if (run.notes.length) d.heading('Could not be read').bullets(run.notes);
  return d;
}

function card(run) {
  const s = run.summary;
  const counts = { green: 0, orange: 0, red: 0 };
  for (const x of [...run.limits, ...run.metadata]) if (counts[x.status] != null) counts[x.status] += 1;
  return {
    headline: `${s.score}% headroom · ${s.red} red, ${s.orange} orange`, score: s.score, scoreLabel: 'headroom', color: HEX[s.color],
    segments: [{ label: 'Plenty of room', value: counts.green, color: HEX.green }, { label: 'Watch (75%+)', value: counts.orange, color: HEX.orange }, { label: 'At risk (90%+)', value: counts.red, color: HEX.red }],
    stats: [['Edition', run.profile.edition || ''], ['Clouds', s.clouds], ['Packages', s.packages], ['Data storage', run.storage.data ? `${run.storage.data.pct}%` : 'n/a']],
  };
}

module.exports = {
  id: 'kyo',
  kinds: ['org-profile'],
  card, report, profile,
  register({ route }, ctx) {
    // A job, so it keeps running when the person opens another page and is listed under Activity while it does.
    jobs.register('org-profile', {
      steps: [{
        id: 'read', label: 'Read limits, licenses and metadata', stopOnFail: true,
        async run(job, step, h) {
          const started = Date.now();
          const p = await profile(ctx, job.input.org, (pct, detail) => h.progress(pct, detail));
          fs.writeFileSync(jobs.attachment(job.id, 'profile.json'), JSON.stringify({ ...p, durationMs: Date.now() - started }));
          return { status: 'passed', detail: `${p.limits.length} limits and ${p.metadata.length} metadata counts read` };
        },
      }],
      finish(job) {
        const f = jobs.attachment(job.id, 'profile.json');
        const p = JSON.parse(fs.readFileSync(f, 'utf8'));
        fs.rmSync(f, { force: true });
        const run = ctx.store.saveRun({ kind: 'org-profile', title: `Know your org: ${p.profile.name || p.org.alias || p.org.username}`, ...p });
        const s = run.summary;
        return { runId: run.id, outcome: { label: `${s.score}% headroom`, tone: s.color === 'green' ? 'ok' : 'warn', text: `${s.red} red and ${s.orange} orange caution(s).` } };
      },
    });
    route('POST', '/api/tools/kyo/run', async ({ body }) => {
      if (!body.org) throw Object.assign(new Error('Choose the org.'), { status: 400 });
      await ctx.sf.getConn(body.org);
      return jobs.create('org-profile', { title: `Know your org: ${body.org}`, input: { org: body.org } });
    });
  },
};
