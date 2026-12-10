'use strict';
// The pure part of Impact analysis: what to search for, how a file is split into the parts that can reference
// something, how a match is classified, and how feature headers (/* SF-323 Account Switch */) are read.

const CATEGORY = {
  ApexClass: 'Logic', ApexTrigger: 'Logic', Flow: 'Logic', ValidationRule: 'Logic', WorkflowRule: 'Logic', WorkflowFieldUpdate: 'Logic', WorkflowAlert: 'Logic',
  WorkflowOutboundMessage: 'Logic', WorkflowTask: 'Logic', ApprovalProcess: 'Logic', AssignmentRules: 'Logic', AutoResponseRules: 'Logic', EscalationRules: 'Logic',
  DuplicateRule: 'Logic', MatchingRules: 'Logic', EntitlementProcess: 'Logic', Workflow: 'Logic',
  LightningComponentBundle: 'User interface', AuraDefinitionBundle: 'User interface', ApexPage: 'User interface', ApexComponent: 'User interface', Layout: 'User interface',
  FlexiPage: 'User interface', QuickAction: 'User interface', CustomTab: 'User interface', CustomApplication: 'User interface', CompactLayout: 'User interface',
  ListView: 'User interface', WebLink: 'User interface', FieldSet: 'User interface', PathAssistant: 'User interface', EmailTemplate: 'User interface',
  CustomField: 'Data model', CustomObject: 'Data model', RecordType: 'Data model', BusinessProcess: 'Data model', GlobalValueSet: 'Data model', SharingReason: 'Data model', Index: 'Data model',
  PermissionSet: 'Access', Profile: 'Access', SharingRules: 'Access', CustomPermission: 'Access',
  Report: 'Reports', Dashboard: 'Reports', ReportType: 'Reports',
  CustomMetadata: 'Configuration', CustomLabel: 'Configuration', StaticResource: 'Configuration',
};
const CATEGORIES = ['Logic', 'User interface', 'Access', 'Data model', 'Reports', 'Configuration', 'Tests', 'Other'];
const LEVEL = { Logic: 'High', 'User interface': 'Medium', Access: 'Medium', 'Data model': 'Medium', Reports: 'Low', Configuration: 'Low', Tests: 'Low', Other: 'Low' };
const RANK = { High: 3, Medium: 2, Low: 1 };

const kebab = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
const last = (s) => String(s).split(/[./]/).pop();
const isTest = (text) => /@istest\b|\btestmethod\b/i.test(text || '');
// Words that would match almost everything: a component named like this is only searched in its precise forms.
const COMMON = new Set(['name', 'id', 'type', 'status', 'owner', 'ownerid', 'description', 'label', 'value', 'test', 'data', 'list', 'string', 'date', 'account', 'contact', 'case', 'user', 'task', 'event', 'lead', 'order', 'product', 'default', 'main', 'home', 'admin', 'standard']);

/** What to look for, per component. Returns [{ token, kebab, needsObject }]; needsObject marks a field-like name. */
function tokensFor(type, name) {
  const t = [];
  const add = (token, opts = {}) => { if (token && token.length >= 3) t.push({ token, ...opts }); };
  const leaf = last(name);
  const obj = name.includes('.') ? name.split('.')[0] : null;
  switch (type) {
    case 'CustomLabel': add(`Label.${name}`); add(`c.${name}`); break;
    case 'LightningComponentBundle': add(name); add(`c-${kebab(name)}`, { kebab: true }); break;
    case 'AuraDefinitionBundle': case 'ApexComponent': add(`c:${name}`); add(name); break;
    case 'StaticResource': add(`Resource.${name}`); add(`resource/${name}`); add(name); break;
    case 'CustomField': case 'ValidationRule': case 'RecordType': case 'FieldSet': case 'ListView': case 'WebLink': case 'CompactLayout': case 'BusinessProcess':
      add(leaf, { needsObject: obj });
      if (type === 'CustomField' && /__c$/i.test(leaf)) add(leaf.replace(/__c$/i, '__r'), { needsObject: obj });
      if (obj) add(`${obj}.${leaf}`);
      break;
    case 'CustomObject':
      add(name);
      if (/__c$/i.test(name)) add(name.replace(/__c$/i, '__r'));
      break;
    case 'CustomMetadata': add(`${obj}__mdt`); add(leaf, { needsObject: `${obj}__mdt` }); break;
    case 'Layout': add(name); break;
    default: add(leaf);
  }
  return t.filter((x) => !COMMON.has(x.token.toLowerCase()) || /[.:/_-]/.test(x.token) || ['CustomObject', 'ApexClass'].includes(type));
}

const OBJECT_CHILDREN = { fields: 'CustomField', validationRules: 'ValidationRule', webLinks: 'WebLink', listViews: 'ListView', recordTypes: 'RecordType', fieldSets: 'FieldSet', compactLayouts: 'CompactLayout', businessProcesses: 'BusinessProcess', sharingReasons: 'SharingReason', indexes: 'Index' };
const WORKFLOW_CHILDREN = { rules: 'WorkflowRule', fieldUpdates: 'WorkflowFieldUpdate', alerts: 'WorkflowAlert', outboundMessages: 'WorkflowOutboundMessage', tasks: 'WorkflowTask' };
const lineOf = (text, i) => { let n = 1; for (let k = text.indexOf('\n'); k !== -1 && k < i; k = text.indexOf('\n', k + 1)) n += 1; return n; };

/**
 * Splits an object or workflow file into its parts, so a formula on one field is reported as that field and a field is
 * never reported as referencing itself. Other files stay whole. Returns [{ type, name, object, text, base }].
 */
function unitsOf(type, name, text, file) {
  const map = type === 'CustomObject' ? OBJECT_CHILDREN : type === 'Workflow' ? WORKFLOW_CHILDREN : null;
  if (!map) return [{ type, name, file, text, base: 1 }];
  const units = [];
  let rest = text;
  const re = new RegExp(`<(${Object.keys(map).join('|')})>([\\s\\S]*?)</\\1>`, 'g');
  let m;
  while ((m = re.exec(text))) {
    const full = /<fullName>([^<]+)<\/fullName>/.exec(m[2]);
    const child = full ? full[1].trim() : '?';
    const kind = map[m[1]];
    const isLogic = kind === 'CustomField' && /<(formula|summaryForeignKey|summarizedField)>/.test(m[2]);
    units.push({ type: kind, name: `${name}.${child}`, object: name, file, text: m[2], base: lineOf(text, m.index), logic: isLogic });
    rest = rest.replace(m[0], (s) => s.replace(/[^\n]/g, ' '));
  }
  units.push({ type, name, file, text: rest, base: 1 });
  return units;
}

/** Feature headers in comments and descriptions: ticket keys like SF-323 with the words after them. */
const KEY_RE = /\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b[\s:\-–|]*([^\n*<>{}]{0,80})/g;
function featuresOf(text) {
  const out = [];
  const blocks = [];
  const cre = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|<!--[\s\S]*?-->|<description>[\s\S]*?<\/description>/g;
  let m;
  while ((m = cre.exec(text))) blocks.push({ at: m.index, text: m[0] });
  for (const b of blocks) {
    KEY_RE.lastIndex = 0;
    let k;
    while ((k = KEY_RE.exec(b.text))) {
      const title = k[2].replace(/\s*(\*\/|-->|<\/description>).*$/, '').replace(/^[\s\-–:|]+|[\s\-–:|.,]+$/g, '').trim();
      out.push({ key: k[1], title, at: b.at + k.index });
    }
  }
  const desc = /@description\s+([^\n*]+)/.exec(text);
  return { features: out, description: desc ? desc[1].trim().slice(0, 160) : '' };
}

/** The nearest feature header above a position, or the first one in the file. */
function featureAt(features, pos) {
  let best = null;
  for (const f of features) if (f.at <= pos && (!best || f.at > best.at)) best = f;
  return best || features[0] || null;
}

function categoryOf(unit) {
  if (unit.type === 'ApexClass' && isTest(unit.text)) return 'Tests';
  if (unit.type === 'CustomField' && unit.logic) return 'Logic';
  return CATEGORY[unit.type] || 'Other';
}

/** Builds one search over every token, so each file is read once whatever the size of the package. */
function buildMatcher(components) {
  const byToken = new Map();
  components.forEach((c, i) => {
    for (const t of tokensFor(c.type, c.name)) {
      const k = t.token.toLowerCase();
      if (!byToken.has(k)) byToken.set(k, []);
      byToken.get(k).push({ ...t, comp: i });
    }
  });
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
  const list = [...byToken.keys()].sort((a, b) => b.length - a.length);
  const re = list.length ? new RegExp(`(?<![\\w])(?:${list.map(esc).join('|')})(?![\\w])`, 'gi') : null;
  return { re, byToken };
}

/**
 * Finds the components referenced in one unit. Returns [{ comp, line, snippet, confidence, feature }], at most
 * `perFile` lines per component.
 */
function search(matcher, components, unit, feats, perFile = 5) {
  if (!matcher.re || !unit.text) return [];
  const text = unit.text;
  const low = text.toLowerCase();
  const out = [];
  const seen = new Map();
  matcher.re.lastIndex = 0;
  let m;
  while ((m = matcher.re.exec(text))) {
    const hits = matcher.byToken.get(m[0].toLowerCase()) || [];
    for (const h of hits) {
      const c = components[h.comp];
      if (h.kebab && text[m.index + m[0].length] === '-') continue;
      if (c.type === unit.type && c.name.toLowerCase() === unit.name.toLowerCase()) continue;
      if (c.type === 'LightningComponentBundle' && unit.type === 'LightningComponentBundle' && unit.name.toLowerCase() === c.name.toLowerCase()) continue;
      const n = seen.get(h.comp) || 0;
      if (n >= perFile) { seen.set(h.comp, n + 1); continue; }
      let confidence = 'exact';
      if (h.needsObject) {
        const o = h.needsObject.toLowerCase();
        const home = unit.object || (unit.type === 'Layout' ? unit.name.split('-')[0] : null);
        if (home && home.toLowerCase() !== o && text[m.index - 1] !== '.') continue;
        const sameObject = (unit.object && unit.object.toLowerCase() === o) || unit.name.toLowerCase().startsWith(`${o}-`) || unit.name.toLowerCase() === o
          || new RegExp(`(?<![\\w])${o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`).test(low);
        if (!sameObject) confidence = 'possible';
      }
      const lineStart = text.lastIndexOf('\n', m.index) + 1;
      const lineEnd = text.indexOf('\n', m.index);
      const snippet = text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd).trim().slice(0, 180);
      const f = feats ? featureAt(feats, m.index) : null;
      out.push({ comp: h.comp, line: unit.base - 1 + lineOf(text, m.index), snippet, confidence, feature: f ? f.key : null });
      seen.set(h.comp, n + 1);
    }
  }
  for (const r of out) r.count = seen.get(r.comp);
  return out;
}

/** The overall level of a component from the references found. */
function levelOf(refs) {
  let best = null;
  for (const r of refs) if (!best || RANK[r.level] > RANK[best]) best = r.level;
  return best || 'None';
}

module.exports = { CATEGORY, CATEGORIES, LEVEL, RANK, tokensFor, unitsOf, featuresOf, featureAt, categoryOf, buildMatcher, search, levelOf, isTest, kebab };
