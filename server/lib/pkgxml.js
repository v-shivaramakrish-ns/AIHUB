'use strict';
// package.xml toolkit: builds a manifest from a typed list, source paths or Copado rows, checks that an existing one
// is well formed, and repairs a broken one while recording every change, so the person can see exactly what was fixed.
const xml = require('./xml');

const DEFAULT_API = '62.0';

const TYPES = `AccountRelationshipShareRule ActionLinkGroupTemplate AnimationRule ApexClass ApexComponent ApexEmailNotifications ApexPage ApexTestSuite ApexTrigger
AppMenu AppointmentSchedulingPolicy ApprovalProcess AssignmentRules AuraDefinitionBundle AuthProvider AutoResponseRules BatchProcessJobDefinition Bot BotVersion
BrandingSet BusinessProcess CallCenter CampaignInfluenceModel CaseSubjectParticle Certificate ChannelLayout CleanDataService Community CommunityTemplateDefinition
CommunityThemeDefinition CompactLayout ConnectedApp ContentAsset CorsWhitelistOrigin CspTrustedSite CustomApplication CustomApplicationComponent CustomField
CustomHelpMenuSection CustomIndex CustomLabel CustomLabels CustomMetadata CustomNotificationType CustomObject CustomObjectTranslation CustomPageWebLink
CustomPermission CustomSite CustomTab Dashboard DashboardFolder DataCategoryGroup DecisionTable DelegateGroup DigitalExperienceBundle DigitalExperienceConfig
Document DocumentFolder DuplicateRule EmailFolder EmailTemplate EmailTemplateFolder EmbeddedServiceConfig EntitlementProcess EntitlementTemplate EscalationRules
EventRelayConfig ExperienceBundle ExpressionSetDefinition ExternalClientApplication ExternalCredential ExternalDataSource ExternalServiceRegistration
FieldRestrictionRule FieldSet FlexiPage Flow FlowDefinition FlowTest GenAiFunction GenAiPlanner GenAiPlannerBundle GenAiPlugin GenAiPromptTemplate GlobalValueSet
GlobalValueSetTranslation Group HomePageComponent HomePageLayout IframeWhiteListUrlSettings Index InstalledPackage Layout LeadConvertSettings Letterhead
LightningComponentBundle LightningExperienceTheme LightningMessageChannel ListView LiveChatButton LiveChatDeployment ManagedTopics MatchingRule MatchingRules
MessagingChannel MilestoneType ModerationRule MutingPermissionSet NamedCredential NavigationMenu Network OauthCustomScope OmniDataTransform
OmniIntegrationProcedure OmniScript OmniUiCard PathAssistant PaymentGatewayProvider PermissionSet PermissionSetGroup PlatformCachePartition PlatformEventChannel
PlatformEventChannelMember PlatformEventSubscriberConfig PostTemplate PresenceUserConfig Profile ProfilePasswordPolicy ProfileSessionSetting Prompt Queue
QueueRoutingConfig QuickAction RecommendationStrategy RecordActionDeployment RecordType RemoteSiteSetting Report ReportFolder ReportType Role SamlSsoConfig
Scontrol ServiceChannel ServicePresenceStatus Settings SharingCriteriaRule SharingOwnerRule SharingReason SharingRules SharingSet SiteDotCom Skill
StandardValueSet StandardValueSetTranslation StaticResource SynonymDictionary Territory Territory2 Territory2Model Territory2Rule Territory2Type TopicsForObjects
TransactionSecurityPolicy Translations UserCriteria ValidationRule WaveApplication WaveDashboard WaveDataflow WaveDataset WaveLens WaveRecipe WaveTemplateBundle
WaveXmd WebLink Workflow WorkflowAlert WorkflowFieldUpdate WorkflowOutboundMessage WorkflowRule WorkflowTask`.split(/\s+/).filter(Boolean);
const BY_LOWER = new Map(TYPES.map((t) => [t.toLowerCase(), t]));
/** Common nicknames people type instead of the Metadata API name. */
const ALIASES = {
  class: 'ApexClass', classes: 'ApexClass', apex: 'ApexClass', trigger: 'ApexTrigger', triggers: 'ApexTrigger', page: 'ApexPage', vf: 'ApexPage', visualforce: 'ApexPage',
  lwc: 'LightningComponentBundle', aura: 'AuraDefinitionBundle', field: 'CustomField', fields: 'CustomField', object: 'CustomObject', objects: 'CustomObject',
  label: 'CustomLabel', labels: 'CustomLabel', flows: 'Flow', layouts: 'Layout', permissionsets: 'PermissionSet', permset: 'PermissionSet', profiles: 'Profile',
  tab: 'CustomTab', tabs: 'CustomTab', app: 'CustomApplication', flexipages: 'FlexiPage', lightningpage: 'FlexiPage', metadata: 'CustomMetadata', staticresources: 'StaticResource',
};
const canonicalType = (t) => {
  const k = String(t || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  return BY_LOWER.get(k) || ALIASES[k] || null;
};

// Source-format folders: folder => [type, file suffix]. null suffix = bundle (member is the folder); 'folder' = folder/name members.
const FOLDERS = {
  classes: ['ApexClass', 'cls'], triggers: ['ApexTrigger', 'trigger'], pages: ['ApexPage', 'page'], components: ['ApexComponent', 'component'],
  lwc: ['LightningComponentBundle', null], aura: ['AuraDefinitionBundle', null], experiences: ['ExperienceBundle', null], waveTemplates: ['WaveTemplateBundle', null],
  flows: ['Flow', 'flow'], layouts: ['Layout', 'layout'], permissionsets: ['PermissionSet', 'permissionset'], permissionsetgroups: ['PermissionSetGroup', 'permissionsetgroup'],
  profiles: ['Profile', 'profile'], customMetadata: ['CustomMetadata', 'md'], tabs: ['CustomTab', 'tab'], applications: ['CustomApplication', 'app'],
  flexipages: ['FlexiPage', 'flexipage'], labels: ['CustomLabels', 'labels'], quickActions: ['QuickAction', 'quickAction'], globalValueSets: ['GlobalValueSet', 'globalValueSet'],
  customPermissions: ['CustomPermission', 'customPermission'], remoteSiteSettings: ['RemoteSiteSetting', 'remoteSite'], namedCredentials: ['NamedCredential', 'namedCredential'],
  externalCredentials: ['ExternalCredential', 'externalCredential'], contentassets: ['ContentAsset', 'asset'], staticresources: ['StaticResource', 'resource'],
  workflows: ['Workflow', 'workflow'], approvalProcesses: ['ApprovalProcess', 'approvalProcess'], sharingRules: ['SharingRules', 'sharingRules'],
  assignmentRules: ['AssignmentRules', 'assignmentRules'], autoResponseRules: ['AutoResponseRules', 'autoResponseRules'], escalationRules: ['EscalationRules', 'escalationRules'],
  matchingRules: ['MatchingRules', 'matchingRule'], duplicateRules: ['DuplicateRule', 'duplicateRule'], pathAssistants: ['PathAssistant', 'pathAssistant'],
  messageChannels: ['LightningMessageChannel', 'messageChannel'], notificationtypes: ['CustomNotificationType', 'notiftype'], standardValueSets: ['StandardValueSet', 'standardValueSet'],
  translations: ['Translations', 'translation'], objectTranslations: ['CustomObjectTranslation', 'objectTranslation'], settings: ['Settings', 'settings'], sites: ['CustomSite', 'site'],
  groups: ['Group', 'group'], queues: ['Queue', 'queue'], roles: ['Role', 'role'], connectedApps: ['ConnectedApp', 'connectedApp'], reportTypes: ['ReportType', 'reportType'],
  cspTrustedSites: ['CspTrustedSite', 'cspTrustedSite'], platformEventChannels: ['PlatformEventChannel', 'platformEventChannel'], email: ['EmailTemplate', 'folder'],
  reports: ['Report', 'folder'], dashboards: ['Dashboard', 'folder'], documents: ['Document', 'folder'], entitlementProcesses: ['EntitlementProcess', 'entitlementProcess'],
  milestoneTypes: ['MilestoneType', 'milestoneType'], bots: ['Bot', null], omniScripts: ['OmniScript', 'os'], omniIntegrationProcedures: ['OmniIntegrationProcedure', 'oip'],
  omniDataTransforms: ['OmniDataTransform', 'rpt'], omniUiCard: ['OmniUiCard', 'ouc'], genAiPromptTemplates: ['GenAiPromptTemplate', 'genAiPromptTemplate'],
};
const OBJECT_CHILD = {
  fields: 'CustomField', validationRules: 'ValidationRule', recordTypes: 'RecordType', listViews: 'ListView', fieldSets: 'FieldSet', compactLayouts: 'CompactLayout',
  webLinks: 'WebLink', businessProcesses: 'BusinessProcess', sharingReasons: 'SharingReason', indexes: 'Index',
};
const CODE_EXT = /\.(cls|trigger|page|component|js|html|css|cmp|app|evt|flow|object|field|layout|labels)(-meta\.xml)?$/i;

/** Reads a path such as force-app/main/default/objects/Account/fields/Tier__c.field-meta.xml. Returns { type, member } or null. */
function fromPath(p) {
  const parts = String(p).replace(/\\/g, '/').split('/').filter(Boolean);
  let at = parts.lastIndexOf('default');
  at = at >= 0 ? at + 1 : parts.findIndex((x) => FOLDERS[x] || x === 'objects');
  if (at < 0 || at >= parts.length - 1) return null;
  const folder = parts[at];
  const rest = parts.slice(at + 1);
  const strip = (f) => f.replace(/-meta\.xml$/i, '').replace(/\.[^.]+$/, '');
  if (folder === 'objects') {
    const obj = strip(rest[0]);
    if (rest.length >= 3 && OBJECT_CHILD[rest[1]]) return { type: OBJECT_CHILD[rest[1]], member: `${obj}.${strip(rest[2])}` };
    return { type: 'CustomObject', member: obj };
  }
  const def = FOLDERS[folder];
  if (!def) return null;
  const [type, suffix] = def;
  if (suffix === null) return { type, member: rest[0] };
  if (suffix === 'folder') return { type, member: rest.length > 1 ? `${rest.slice(0, -1).join('/')}/${strip(rest[rest.length - 1])}` : strip(rest[0]) };
  if (type === 'CustomLabels') return { type, member: 'CustomLabels' };
  return { type, member: strip(rest.join('/')) };
}

/** Guesses the type of a bare name such as Account.Tier__c or InvoiceService.cls. */
function inferType(name) {
  const n = String(name).trim();
  if (/\.cls$/i.test(n)) return { type: 'ApexClass', member: n.slice(0, -4) };
  if (/\.trigger$/i.test(n)) return { type: 'ApexTrigger', member: n.slice(0, -8) };
  if (/\.page$/i.test(n)) return { type: 'ApexPage', member: n.slice(0, -5) };
  if (/\.component$/i.test(n)) return { type: 'ApexComponent', member: n.slice(0, -10) };
  if (/^\w+__mdt\.\w+$/i.test(n)) return { type: 'CustomMetadata', member: n.replace(/__mdt\./i, '.') };
  if (/^\w+\.\w+__c$/i.test(n)) return { type: 'CustomField', member: n };
  if (/^\w+__(c|mdt|e|b|x)$/i.test(n)) return { type: 'CustomObject', member: n };
  if (/[\\/]/.test(n)) return fromPath(n);
  return null;
}

/**
 * Turns free text into types. Understands "ApexClass: A, B", "ApexClass.A", a "ApexClass:" heading followed by names,
 * rows pasted from a Copado grid ("A    ApexClass"), file paths, and bare names it can recognise.
 */
function parseList(text) {
  const types = new Map();
  const unknown = [];
  const add = (type, member) => {
    const m = String(member || '').trim().replace(/^["']|["']$/g, '');
    if (!m) return;
    if (!types.has(type)) types.set(type, new Set());
    types.get(type).add(m);
  };
  let heading = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/^\s*[-*•]\s+/, '').trim();
    if (!line || /^(#|\/\/)/.test(line) || /^(type|name|metadata type)\s*[,\t|]?\s*(name|member|type|api name)?$/i.test(line)) continue;
    const head = /^([A-Za-z][\w ]*?)\s*[:=]\s*(.*)$/.exec(line);
    if (head && canonicalType(head[1])) {
      const type = canonicalType(head[1]);
      if (!head[2].trim()) { heading = type; continue; }
      for (const m of head[2].split(/[,;]+/)) add(type, m);
      continue;
    }
    const cells = line.split(/\t|\s{2,}|\s*\|\s*|,(?=\s*[A-Z])/).map((c) => c.trim()).filter(Boolean);
    if (cells.length >= 2) {
      const ti = cells.findIndex((c) => canonicalType(c));
      if (ti >= 0) { add(canonicalType(cells[ti]), cells.filter((_, i) => i !== ti)[0]); continue; }
    }
    const byPath = /[\\/]/.test(line) ? fromPath(line) : null;
    if (byPath) { add(byPath.type, byPath.member); continue; }
    const dotted = /^([A-Za-z]\w*)[./](.+)$/.exec(line);
    if (dotted && BY_LOWER.has(dotted[1].toLowerCase())) { add(BY_LOWER.get(dotted[1].toLowerCase()), dotted[2]); continue; }
    const names = line.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
    for (const name of names) {
      if (heading) { add(heading, name); continue; }
      const g = inferType(name);
      if (g) add(g.type, g.member); else unknown.push(name);
    }
  }
  return { types, unknown };
}

// ---------- strict well-formedness check ----------
function check(text) {
  const errors = [];
  const src = String(text || '').replace(/^\uFEFF/, '');
  if (!src.trim()) return { ok: false, errors: ['The XML is empty.'] };
  if (!/^\s*<\?xml\s[^>]*\?>/.test(src)) errors.push('The XML declaration (<?xml version="1.0" encoding="UTF-8"?>) is missing at the top.');
  const stack = [];
  let rootSeen = false;
  let rootName = null;
  const lineAt = (i) => src.slice(0, i).split('\n').length;
  const re = /<!--[\s\S]*?(-->|$)|<!\[CDATA\[[\s\S]*?(\]\]>|$)|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>|<|&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g;
  let m;
  let last = 0;
  while ((m = re.exec(src))) {
    const between = src.slice(last, m.index);
    if (!stack.length && between.trim()) errors.push(`Text "${between.trim().slice(0, 40)}" is outside the <Package> element (line ${lineAt(m.index)}).`);
    last = re.lastIndex;
    const tok = m[0];
    if (tok.startsWith('<!--')) { if (!tok.endsWith('-->')) errors.push(`A comment that starts on line ${lineAt(m.index)} is never closed.`); continue; }
    if (tok.startsWith('<![CDATA[') || tok.startsWith('<?')) continue;
    if (tok === '<') { errors.push(`A "<" on line ${lineAt(m.index)} does not start a valid tag.`); continue; }
    if (tok.startsWith('&')) { errors.push(`An unescaped "&" on line ${lineAt(m.index)} (write &amp;amp; instead).`); continue; }
    const [, , , close, name, , self] = m;
    if (close) {
      const open = stack.pop();
      if (!open) errors.push(`</${name}> on line ${lineAt(m.index)} has no opening tag.`);
      else if (open.name !== name) { errors.push(`<${open.name}> (line ${open.line}) is closed by </${name}> on line ${lineAt(m.index)}.`); if (stack.some((s) => s.name === name)) { while (stack.length && stack[stack.length - 1].name !== name) stack.pop(); stack.pop(); } }
    } else {
      if (!stack.length) { if (rootSeen) errors.push(`A second top-level element <${name}> on line ${lineAt(m.index)}; only one <Package> is allowed.`); rootSeen = true; rootName = rootName || name; }
      if (!self) stack.push({ name, line: lineAt(m.index) });
    }
  }
  const tail = src.slice(last).trim();
  if (tail && !stack.length) errors.push(`Text "${tail.slice(0, 40)}" is after the end of the <Package> element.`);
  for (const s of stack.reverse()) errors.push(`<${s.name}> opened on line ${s.line} is never closed.`);
  if (rootName && xml.local(rootName) !== 'Package') errors.push(`The top element is <${rootName}>; a package.xml must start with <Package>.`);
  if (!rootSeen) errors.push('No <Package> element was found.');
  if (rootSeen && !/<Package\b[^>]*xmlns\s*=\s*["']http:\/\/soap\.sforce\.com\/2006\/04\/metadata["']/.test(src)) errors.push('The <Package> element is missing xmlns="http://soap.sforce.com/2006/04/metadata".');
  return { ok: !errors.length, errors: [...new Set(errors)].slice(0, 40) };
}

/** Reads types out of XML however broken it is: unclosed tags, missing </types>, stray text. */
function extract(text) {
  const src = String(text || '').replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?(-->|$)/g, '').replace(/<!\[CDATA\[([\s\S]*?)(\]\]>|$)/g, '$1');
  const val = (s) => xml.decode(String(s).replace(/<[^>]*$/, '')).trim();
  const blocks = [];
  const openRe = /<types\b[^>]*>/gi;
  const starts = [];
  let m;
  while ((m = openRe.exec(src))) starts.push({ at: m.index, body: m.index + m[0].length });
  for (let i = 0; i < starts.length; i++) {
    const end = Math.min(...[starts[i + 1] ? starts[i + 1].at : src.length, ...[/<\/types\s*>/i, /<version\b/i, /<\/Package/i].map((r) => { const x = r.exec(src.slice(starts[i].body)); return x ? starts[i].body + x.index : src.length; })]);
    blocks.push(src.slice(starts[i].body, end));
  }
  const pick = (body) => {
    const members = [];
    const re = /<members\b[^>]*>([^<]*)/gi;
    let x;
    while ((x = re.exec(body))) members.push(val(x[1]));
    const nm = /<name\b[^>]*>([^<]*)/i.exec(body);
    return { name: nm ? val(nm[1]) : '', members: members.filter(Boolean) };
  };
  let groups = blocks.map(pick);
  if (!blocks.length) {
    // No <types> at all: members are grouped until the next <name>.
    groups = [];
    let cur = [];
    const re = /<(members|name)\b[^>]*>([^<]*)/gi;
    while ((m = re.exec(src))) {
      if (m[1].toLowerCase() === 'members') cur.push(val(m[2]));
      else { groups.push({ name: val(m[2]), members: cur.filter(Boolean) }); cur = []; }
    }
    if (cur.length) groups.push({ name: '', members: cur });
  }
  const v = /<version\b[^>]*>([^<]*)/i.exec(src);
  return { groups, version: v ? val(v[1]) : null, typesTag: blocks.length > 0 };
}

const normVersion = (v) => {
  const m = /(\d{2,3})(?:\.(\d))?/.exec(String(v || ''));
  return m ? `${m[1]}.${m[2] || '0'}` : null;
};

/** Cleans up types: merges duplicates, fixes type names, strips file endings, moves misplaced members. Records each change. */
function normalise(groups, changes, warnings) {
  const types = new Map();
  const add = (t, m) => { if (!types.has(t)) types.set(t, new Set()); types.get(t).add(m); };
  const seenType = new Set();
  let dupMembers = 0;
  for (const g of groups) {
    let type = g.name;
    const canon = canonicalType(type);
    if (!type) {
      for (const mem of g.members) {
        const guess = inferType(mem);
        if (guess) { add(guess.type, guess.member); changes.push(`"${mem}" had no type; it was placed under ${guess.type}.`); }
        else warnings.push(`"${mem}" had no <name> type and Stratos could not tell its type, so it was left out.`);
      }
      continue;
    }
    if (canon && canon !== type) { changes.push(`Type "${type}" was corrected to ${canon}.`); type = canon; }
    else if (!canon) warnings.push(`"${type}" is not a metadata type Stratos knows. It was kept as written; check the spelling.`);
    if (seenType.has(type)) changes.push(`${type} was listed in more than one <types> block; they were merged.`);
    seenType.add(type);
    if (!g.members.length) { changes.push(`${type} had no members and was removed.`); continue; }
    for (let mem of g.members) {
      const before = mem;
      mem = mem.replace(/-meta\.xml$/i, '');
      if (['ApexClass', 'ApexTrigger', 'ApexPage', 'ApexComponent', 'Flow', 'Layout', 'PermissionSet', 'Profile'].includes(type)) mem = mem.replace(/\.(cls|trigger|page|component|flow|layout|permissionset|profile)$/i, '');
      if (mem !== before) changes.push(`"${before}" under ${type} was changed to "${mem}" (file endings do not belong in a package.xml).`);
      if (type === 'CustomObject' && /^\w+\.\w+__c$/i.test(mem)) { add('CustomField', mem); changes.push(`${mem} is a field, so it was moved from CustomObject to CustomField.`); continue; }
      if (type === 'CustomLabels' && mem !== '*' && mem !== 'CustomLabels') { add('CustomLabel', mem); changes.push(`Label ${mem} was moved from CustomLabels to CustomLabel (CustomLabels only takes * or CustomLabels).`); continue; }
      if (type === 'CustomField' && mem !== '*' && !mem.includes('.')) warnings.push(`CustomField "${mem}" needs its object, like Account.${mem}.`);
      if (types.has(type) && types.get(type).has(mem)) { dupMembers += 1; continue; }
      add(type, mem);
    }
  }
  if (dupMembers) changes.push(`${dupMembers} duplicate member${dupMembers === 1 ? ' was' : 's were'} removed.`);
  return types;
}

function build(types, version = DEFAULT_API) {
  const entries = [...types].filter(([, s]) => s.size).sort(([a], [b]) => a.localeCompare(b));
  const body = entries.map(([name, members]) => {
    const list = [...members].sort((a, b) => (a === '*' ? -1 : b === '*' ? 1 : a.localeCompare(b, undefined, { sensitivity: 'base' })));
    return `    <types>\n${list.map((x) => `        <members>${xml.escape(x)}</members>`).join('\n')}\n        <name>${xml.escape(name)}</name>\n    </types>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n${body}${body ? '\n' : ''}    <version>${version}</version>\n</Package>\n`;
}

const asList = (types) => [...types].sort(([a], [b]) => a.localeCompare(b)).map(([name, s]) => ({ name, members: [...s].sort() }));
const countOf = (types) => [...types.values()].reduce((n, s) => n + s.size, 0);

/**
 * Checks pasted XML. Returns status 'ok' (well formed and clean: the XML comes back exactly as given), or 'fixed' with
 * the repaired XML, the syntax problems found and every change made.
 */
function repair(text, { apiVersion } = {}) {
  const syntax = check(text);
  const { groups, version: rawVersion, typesTag } = extract(text);
  const changes = [];
  const warnings = [];
  if (!typesTag && groups.length) changes.push('The members were not inside <types> blocks; they were grouped by their <name>.');
  const types = normalise(groups, changes, warnings);
  let version = normVersion(rawVersion);
  if (!rawVersion) { version = normVersion(apiVersion) || DEFAULT_API; changes.push(`The <version> was missing; ${version} was added.`); }
  else if (!version) { version = normVersion(apiVersion) || DEFAULT_API; changes.push(`The <version> "${rawVersion}" is not a valid API version; ${version} was used.`); }
  else if (version !== rawVersion) changes.push(`The <version> "${rawVersion}" was written as ${version}.`);
  if (!countOf(types)) {
    return { status: 'error', xml: '', syntaxErrors: syntax.errors, changes, warnings: [...warnings, 'No components could be read from this XML.'], types: [], componentCount: 0, version };
  }
  const ok = syntax.ok && !changes.length;
  return {
    status: ok ? 'ok' : 'fixed', xml: ok ? String(text) : build(types, version), syntaxErrors: syntax.errors, changes, warnings,
    types: asList(types), componentCount: countOf(types), version,
  };
}

/** Builds a new package.xml from free text or from { type, member } rows. */
function create({ text = '', rows = [], apiVersion } = {}) {
  const { types, unknown } = parseList(text);
  const changes = [];
  const warnings = [];
  const groups = [...types].map(([name, s]) => ({ name, members: [...s] }));
  for (const r of rows) groups.push({ name: r.type, members: [r.member] });
  const clean = normalise(groups, changes, warnings);
  if (unknown.length) warnings.push(`Stratos could not tell the type of ${unknown.length} name${unknown.length === 1 ? '' : 's'}: ${unknown.slice(0, 15).join(', ')}${unknown.length > 15 ? '…' : ''}. Write them as Type: Name.`);
  const version = normVersion(apiVersion) || DEFAULT_API;
  return { status: countOf(clean) ? 'created' : 'error', xml: countOf(clean) ? build(clean, version) : '', syntaxErrors: [], changes, warnings, unknown, types: asList(clean), componentCount: countOf(clean), version };
}

const looksLikeXml = (text) => /<\s*(\?xml|Package|types|members)\b/i.test(String(text || ''));

module.exports = { TYPES, DEFAULT_API, canonicalType, fromPath, inferType, parseList, check, extract, repair, create, build, looksLikeXml };
