'use strict';
// Automated remediation for catalog items that declare a `fix`. Every fix is explicit
// (user clicks "Fix" and confirms) and is written to the activity log.
const sf = require('../lib/sf');
const store = require('../lib/store');
const { loadCatalog, applyInputs } = require('./catalog');

const FIXES = {
  async assignPermissionSets(c, cfg) {
    const uid = await sf.currentUserId(c);
    const sets = cfg.permissionSets;
    const recs = await sf.query(c, `SELECT Id, Name, Label FROM PermissionSet WHERE IsOwnedByProfile = false AND (Name IN (${sf.soqlList(sets.map((s) => s.name))}) OR Label IN (${sf.soqlList(sets.map((s) => s.label))}))`);
    const existing = await sf.query(c, `SELECT PermissionSetId FROM PermissionSetAssignment WHERE AssigneeId = '${uid}'`);
    const messages = [];
    for (const s of sets) {
      const ps = recs.find((r) => r.Name === s.name || r.Label === s.label);
      if (!ps) { messages.push({ ok: false, text: `${s.label}: permission set not found in org` }); continue; }
      if (existing.some((e) => e.PermissionSetId === ps.Id)) { messages.push({ ok: true, text: `${s.label}: already assigned` }); continue; }
      try {
        await sf.createRecord(c, 'PermissionSetAssignment', { AssigneeId: uid, PermissionSetId: ps.Id });
        messages.push({ ok: true, text: `${s.label}: assigned to ${c.username}` });
      } catch (e) {
        messages.push({ ok: false, text: `${s.label}: ${e.message}` });
      }
    }
    return messages;
  },

  async updateSettings(c, cfg) {
    const t = cfg.metadataType;
    const res = await sf.updateMetadata(c, t, [{ fullName: cfg.fullName, ...cfg.values }]);
    return res.map((r) => {
      const ok = r.success === 'true';
      const errs = [].concat(r.errors || []).map((e) => e.message).join('; ');
      return { ok, text: ok ? `${t} updated: ${Object.keys(cfg.values).join(', ')}` : `${t}: ${errs || 'update failed'}` };
    });
  },
};

async function applyFix({ org, cloud, itemId, inputs, catalogId }) {
  const catalog = loadCatalog(cloud, catalogId);
  const item = catalog.items.find((i) => i.id === itemId);
  if (!item || !item.fix) throw new Error('This item has no automated fix');
  const { fix } = applyInputs(item, inputs);
  const fn = FIXES[fix.type];
  if (!fn) throw new Error(`Unknown fix type ${fix.type}`);
  const c = await sf.getConn(org);
  c.cache = new Map();
  const messages = await fn(c, fix);
  store.log('fix', { org: c.username, cloud, itemId, messages });
  return { itemId, ok: messages.every((m) => m.ok), messages };
}

module.exports = { applyFix };
