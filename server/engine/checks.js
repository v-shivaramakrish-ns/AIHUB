'use strict';
// Data-driven check types. Catalog items reference these by `type`; adding a new
// cloud usually needs only a new catalog.json, not new code.
const sf = require('../lib/sf');

const lc = (s) => String(s ?? '').toLowerCase().trim();
const pass = (detail, evidence) => ({ status: 'pass', detail, evidence });
const fail = (detail, evidence) => ({ status: 'fail', detail, evidence });
const warn = (detail, evidence) => ({ status: 'warn', detail, evidence });

const SHARING_LABELS = {
  None: 'None', Private: 'Private', Read: 'Public Read Only', ReadWrite: 'Public Read/Write',
  ReadWriteTransfer: 'Public Read/Write/Transfer', FullAccess: 'Public Full Access', ControlledByParent: 'Controlled by Parent', ReadSelect: 'Read Only (Select)',
};

async function resolveObjects(c, refs) {
  const all = await sf.describeGlobal(c);
  return refs.map((ref) => {
    const hit = all.find((o) => (ref.name && lc(o.name) === lc(ref.name)) || (ref.label && lc(o.label) === lc(ref.label)));
    return { ref, name: hit ? hit.name : null, label: hit ? hit.label : ref.label || ref.name };
  });
}

const psKey = (s) => s.label || s.name;
const psMatch = (rec, s) => (s.name && lc(rec.Name) === lc(s.name)) || (s.label && lc(rec.Label) === lc(s.label));

const TYPES = {
  async permissionSetsExist(c, cfg) {
    const sets = cfg.permissionSets;
    const names = sets.map((s) => s.name).filter(Boolean);
    const labels = sets.map((s) => s.label).filter(Boolean);
    const recs = await sf.query(c, `SELECT Id, Name, Label FROM PermissionSet WHERE IsOwnedByProfile = false AND (Name IN (${sf.soqlList(names)}) OR Label IN (${sf.soqlList(labels)}))`);
    const missing = sets.filter((s) => !recs.some((r) => psMatch(r, s))).map(psKey);
    const found = sets.filter((s) => recs.some((r) => psMatch(r, s))).map(psKey);
    return missing.length ? fail(`Missing permission set(s): ${missing.join(', ')}`, { found, missing }) : pass(`All ${found.length} permission set(s) exist in the org`, { found });
  },

  async userHasPermissionSets(c, cfg) {
    const uid = await sf.currentUserId(c);
    const recs = await sf.query(c, `SELECT PermissionSet.Name, PermissionSet.Label FROM PermissionSetAssignment WHERE AssigneeId = '${uid}'`);
    const assigned = recs.map((r) => r.PermissionSet);
    const missing = cfg.permissionSets.filter((s) => !assigned.some((a) => psMatch(a, s))).map(psKey);
    return missing.length
      ? fail(`${c.username} is missing: ${missing.join(', ')}`, { missing })
      : pass(`${c.username} has all required permission sets`);
  },

  async userHasPermissionSetLicenses(c, cfg) {
    const uid = await sf.currentUserId(c);
    const recs = await sf.query(c, `SELECT PermissionSetLicense.MasterLabel, PermissionSetLicense.DeveloperName FROM PermissionSetLicenseAssign WHERE AssigneeId = '${uid}'`);
    const have = recs.map((r) => r.PermissionSetLicense || {});
    const missing = cfg.labels.filter((l) => !have.some((h) => lc(h.MasterLabel).includes(lc(l)) || lc(h.DeveloperName).includes(lc(l).replace(/\s+/g, ''))));
    return missing.length
      ? fail(`Permission set license(s) not assigned to ${c.username}: ${missing.join(', ')}`, { assigned: have.map((h) => h.MasterLabel) })
      : pass('All required permission set licenses are assigned', { assigned: have.map((h) => h.MasterLabel) });
  },

  async objectsExist(c, cfg) {
    const res = await resolveObjects(c, cfg.objects);
    const missing = res.filter((r) => !r.name).map((r) => r.label);
    const found = res.filter((r) => r.name).map((r) => r.name);
    return missing.length ? fail(`Not available in org: ${missing.join(', ')}`, { found, missing }) : pass(`Available: ${found.join(', ')}`);
  },

  async fieldsExist(c, cfg) {
    const [obj] = await resolveObjects(c, [cfg.object]);
    if (!obj.name) return fail(`Object ${obj.label} is not available`);
    const d = await sf.describe(c, obj.name);
    const names = d.fields.map((f) => lc(f.name));
    const missing = cfg.fields.filter((f) => !names.includes(lc(f)));
    return missing.length
      ? fail(`${obj.name} is missing field(s): ${missing.join(', ')}`, { missing })
      : pass(`${obj.name} has ${cfg.fields.join(', ')}`);
  },

  async sharingModel(c, cfg) {
    const res = await resolveObjects(c, cfg.objects);
    const names = res.filter((r) => r.name).map((r) => r.name);
    const recs = names.length
      ? await sf.query(c, `SELECT QualifiedApiName, InternalSharingModel, ExternalSharingModel FROM EntityDefinition WHERE QualifiedApiName IN (${sf.soqlList(names)})`)
      : [];
    const rows = [];
    const problems = [];
    let unresolved = 0;
    for (const r of res) {
      const exp = r.ref;
      if (!r.name) { unresolved++; problems.push(`${r.label}: object not found`); rows.push({ object: r.label, found: false }); continue; }
      const e = recs.find((x) => lc(x.QualifiedApiName) === lc(r.name)) || {};
      const row = { object: r.name, internal: SHARING_LABELS[e.InternalSharingModel] || e.InternalSharingModel, external: SHARING_LABELS[e.ExternalSharingModel] || e.ExternalSharingModel };
      if (exp.internal && e.InternalSharingModel !== exp.internal) problems.push(`${r.name} internal is ${row.internal}, expected ${SHARING_LABELS[exp.internal]}`);
      if (exp.external && e.ExternalSharingModel !== exp.external) problems.push(`${r.name} external is ${row.external}, expected ${SHARING_LABELS[exp.external]}`);
      rows.push(row);
    }
    if (!problems.length) return pass('Org-wide defaults match the required values', { rows });
    const onlyMissingObjects = problems.length === unresolved;
    return (onlyMissingObjects ? warn : fail)(problems.join('; '), { rows });
  },

  async metadataSetting(c, cfg) {
    const t = cfg.metadataType;
    const [rec] = await sf.readMetadata(c, t, cfg.fullName);
    if (!rec) return fail(`${t} could not be read from the org`);
    const get = (k) => k.split('.').reduce((o, p) => (o == null ? undefined : o[p]), rec);
    const wrong = Object.entries(cfg.expect).filter(([k, v]) => String(get(k) ?? 'false') !== String(v));
    return wrong.length
      ? fail(wrong.map(([k, v]) => `${t}.${k} is ${get(k) ?? 'not set'} (expected ${v})`).join('; '))
      : pass(`${t}: ${Object.keys(cfg.expect).join(', ')} enabled`);
  },

  async soqlCount(c, cfg) {
    try {
      const n = await sf.count(c, cfg.query, { tooling: !!cfg.tooling });
      const min = cfg.min ?? 1;
      const ok = n >= min && (cfg.max == null || n <= cfg.max);
      const msg = (ok ? cfg.passMsg : cfg.failMsg) || `${cfg.label || 'Records'}: ${n} found${ok ? '' : ` (need at least ${min})`}`;
      return (ok ? pass : fail)(msg.replace('{n}', n), { count: n });
    } catch (e) {
      const m = /sObject type '(\w+)' is not supported/i.exec(e.message);
      if (m || /INVALID_TYPE/i.test(e.message)) return fail(cfg.unavailableMsg || `${m ? m[1] : 'Object'} is not available in this org (feature not enabled)`);
      throw e;
    }
  },

  async packageInstalled(c, cfg) {
    const recs = await sf.query(c, 'SELECT SubscriberPackage.NamespacePrefix, SubscriberPackage.Name, SubscriberPackageVersion.Name, SubscriberPackageVersion.MajorVersion, SubscriberPackageVersion.MinorVersion FROM InstalledSubscriberPackage', { tooling: true });
    const hit = recs.find((r) => lc(r.SubscriberPackage && r.SubscriberPackage.NamespacePrefix) === lc(cfg.namespace));
    if (!hit) return fail(`Managed package with namespace "${cfg.namespace}" is not installed`, { installed: recs.map((r) => r.SubscriberPackage && r.SubscriberPackage.Name) });
    const v = hit.SubscriberPackageVersion || {};
    return pass(`${hit.SubscriberPackage.Name} installed (v${v.MajorVersion}.${v.MinorVersion})`);
  },

  async profilesExist(c, cfg) {
    const names = cfg.names.filter(Boolean);
    if (!names.length) return warn('No profile names provided');
    const fields = Object.keys(cfg.expect || {});
    const recs = await sf.query(c, `SELECT Id, Name${fields.map((f) => `, ${f}`).join('')} FROM Profile WHERE Name IN (${sf.soqlList(names)})`);
    const missing = names.filter((n) => !recs.some((r) => lc(r.Name) === lc(n)));
    const problems = missing.length ? [`Missing profile(s): ${missing.join(', ')}`] : [];
    for (const r of recs) for (const [f, v] of Object.entries(cfg.expect || {})) if (r[f] !== v) problems.push(`${r.Name}: ${f} is ${r[f]}, expected ${v}`);
    if (!problems.length && cfg.requireUsers && recs.length) {
      const users = await sf.query(c, `SELECT ProfileId FROM User WHERE IsActive = true AND ProfileId IN (${sf.soqlList(recs.map((r) => r.Id))})`);
      const empty = recs.filter((r) => !users.some((u) => u.ProfileId === r.Id)).map((r) => r.Name);
      if (empty.length) return warn(`Profiles exist but have no active users: ${empty.join(', ')}`);
    }
    return problems.length ? fail(problems.join('; ')) : pass(`Profiles found: ${recs.map((r) => r.Name).join(', ')}`);
  },

  async recordsExist(c, cfg) {
    const [obj] = await resolveObjects(c, [cfg.object]);
    if (!obj.name) return fail(`Object ${obj.label} is not available`);
    const n = await sf.count(c, `SELECT COUNT() FROM ${obj.name}${cfg.where ? ` WHERE ${cfg.where}` : ''}`);
    const min = cfg.min ?? 1;
    return n >= min ? pass(`${obj.label}: ${n} record(s)`) : fail(`${obj.label}: ${n} record(s), need at least ${min}`);
  },

  async flowActive(c, cfg) {
    const like = sf.soqlEscape(cfg.labelContains);
    const recs = await sf.query(c, `SELECT ApiName, Label, IsActive, NamespacePrefix FROM FlowDefinitionView WHERE Label LIKE '%${like}%'`);
    const active = recs.filter((r) => r.IsActive && !r.NamespacePrefix);
    if (active.length) return pass(`Active flow: ${active.map((r) => r.Label).join(', ')}`);
    if (recs.length) return fail(`Found "${recs.map((r) => r.Label).join(', ')}" but no active, cloned (non-managed) version`);
    return fail(`No flow matching "${cfg.labelContains}" found`);
  },

  async sharingRulesExist(c, cfg) {
    const res = await resolveObjects(c, cfg.objects);
    const missingObj = res.filter((r) => !r.name).map((r) => r.label);
    const names = res.filter((r) => r.name).map((r) => r.name);
    const recs = names.length ? await sf.readMetadata(c, 'SharingRules', names) : [];
    const noRules = names.filter((n) => {
      const r = recs.find((x) => lc(x.fullName) === lc(n));
      return !r || ![].concat(r.sharingOwnerRules || [], r.sharingCriteriaRules || []).length;
    });
    const problems = [...missingObj.map((m) => `${m}: object not found`), ...noRules.map((n) => `${n}: no sharing rules`)];
    return problems.length ? fail(problems.join('; ')) : pass(`Sharing rules exist for ${names.join(', ')}`);
  },

  async manual(c, cfg) {
    return { status: 'manual', detail: cfg.detail || 'Cannot be verified through the API. Confirm in Setup.' };
  },
};

async function runCheck(c, check) {
  const fn = TYPES[check.type];
  const base = { label: check.label, type: check.type, kind: check.type === 'manual' ? 'manual' : check.kind || 'auto' };
  if (!fn) return { ...base, status: 'error', detail: `Unknown check type "${check.type}"` };
  try {
    const r = await fn(c, check);
    if (base.kind === 'heuristic' && r.status === 'fail') r.status = 'warn';
    return { ...base, ...r };
  } catch (e) {
    return { ...base, status: 'error', detail: e.message };
  }
}

module.exports = { runCheck, TYPES };
