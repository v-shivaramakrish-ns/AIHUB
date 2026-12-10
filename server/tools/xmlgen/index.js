'use strict';
// XML generator: builds a package.xml from a Copado user story or promotion, or from a typed list, and checks or
// repairs a package.xml that is pasted in. Copado field names are discovered with describe calls, because they differ
// between Copado versions; older versions keep the selection in a "Metadata" attachment, which is read as a fallback.
const pkgxml = require('../../lib/pkgxml');

const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

/** Pulls record ids and names out of pasted links: Lightning, Classic, or just "US-0012345". */
function parseRefs(text) {
  const refs = [];
  for (const raw of String(text || '').split(/[\s,;]+/).filter(Boolean)) {
    const lightning = /\/lightning\/r\/(\w+)\/([a-zA-Z0-9]{15,18})(?:[/?#]|$)/.exec(raw);
    if (lightning) { refs.push({ object: lightning[1], id: lightning[2], raw }); continue; }
    const q = /[?&](?:id|recordId)=([a-zA-Z0-9]{15,18})/.exec(raw);
    if (q) { refs.push({ id: q[1], raw }); continue; }
    const classic = /^https?:\/\/[^/]+\/([a-zA-Z0-9]{15,18})(?:[/?#]|$)/.exec(raw);
    if (classic) { refs.push({ id: classic[1], raw }); continue; }
    if (/^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/.test(raw) && /\d/.test(raw) && /[a-z]/i.test(raw) && !/^(US|P)-?\d+$/i.test(raw)) { refs.push({ id: raw, raw }); continue; }
    if (/^[\w-]{3,40}$/.test(raw) && !/^https?:/i.test(raw)) refs.push({ name: raw, raw });
  }
  return refs;
}

async function fieldsOf(sf, c, obj) {
  const d = await sf.describe(c, obj);
  return { keyPrefix: d.keyPrefix, fields: d.fields.map((f) => ({ name: f.name, type: f.type, referenceTo: f.referenceTo || [] })) };
}
const pickField = (fields, re) => (fields.find((f) => re.test(f.name)) || {}).name;
const refField = (fields, target) => (fields.find((f) => f.type === 'reference' && f.referenceTo.some((r) => r.toLowerCase() === target.toLowerCase())) || {}).name;

/** Reads the components of Copado user stories (directly, or through a promotion) in the org where Copado runs. */
async function fromCopado(sf, c, text) {
  const refs = parseRefs(text);
  if (!refs.length) throw bad('Paste a Copado user story or promotion link, its record id, or its name (for example US-0012345).');
  const names = new Set((await sf.describeGlobal(c)).map((o) => o.name.toLowerCase()));
  const STORY = 'copado__User_Story__c';
  const PROMO = 'copado__Promotion__c';
  if (!names.has(STORY.toLowerCase())) throw bad(`Copado is not installed in ${c.alias || c.username} (there is no ${STORY} object). Pick the org where Copado runs.`);
  const story = await fieldsOf(sf, c, STORY);
  const promo = names.has(PROMO.toLowerCase()) ? await fieldsOf(sf, c, PROMO) : null;

  const storyIds = new Set();
  const promoIds = new Set();
  const notFound = [];
  for (const r of refs) {
    const isPromo = (r.object && /promotion/i.test(r.object)) || (r.id && promo && r.id.startsWith(promo.keyPrefix));
    const isStory = (r.object && /user_story/i.test(r.object)) || (r.id && r.id.startsWith(story.keyPrefix));
    if (r.id && isPromo) promoIds.add(r.id);
    else if (r.id && isStory) storyIds.add(r.id);
    else if (r.id) notFound.push(`${r.raw} (not a Copado user story or promotion id)`);
    else {
      const n = sf.soqlEscape(r.name);
      const s = await sf.query(c, `SELECT Id FROM ${STORY} WHERE Name = '${n}' LIMIT 1`);
      if (s.length) { storyIds.add(s[0].Id); continue; }
      const p = promo ? await sf.query(c, `SELECT Id FROM ${PROMO} WHERE Name = '${n}' LIMIT 1`) : [];
      if (p.length) promoIds.add(p[0].Id); else notFound.push(r.raw);
    }
  }
  const promotions = [];
  if (promoIds.size) {
    const PUS = 'copado__Promoted_User_Story__c';
    if (!names.has(PUS.toLowerCase())) throw bad('This Copado version has no Promoted User Story object, so a promotion cannot be read. Paste the user story links instead.');
    const f = (await fieldsOf(sf, c, PUS)).fields;
    const toPromo = refField(f, PROMO);
    const toStory = refField(f, STORY);
    const rows = await sf.query(c, `SELECT ${toPromo}, ${toStory} FROM ${PUS} WHERE ${toPromo} IN (${sf.soqlList([...promoIds])})`);
    for (const r of rows) if (r[toStory]) storyIds.add(r[toStory]);
    const pr = await sf.query(c, `SELECT Id, Name FROM ${PROMO} WHERE Id IN (${sf.soqlList([...promoIds])})`);
    for (const p of pr) promotions.push({ id: p.Id, name: p.Name, stories: rows.filter((r) => r[toPromo] === p.Id).length });
  }
  if (!storyIds.size) throw bad(`No Copado user stories were found${notFound.length ? ` for ${notFound.join(', ')}` : ''}.`);

  const titleField = pickField(story.fields, /^copado__User_Story_Title__c$/i) || pickField(story.fields, /Title__c$/i);
  const stories = await sf.query(c, `SELECT Id, Name${titleField ? `, ${titleField}` : ''} FROM ${STORY} WHERE Id IN (${sf.soqlList([...storyIds])})`);
  const storyName = new Map(stories.map((s) => [s.Id, s.Name]));
  const rows = [];
  const notes = [];
  const USM = 'copado__User_Story_Metadata__c';
  const seen = new Set();
  if (names.has(USM.toLowerCase())) {
    const f = (await fieldsOf(sf, c, USM)).fields;
    const apiName = pickField(f, /Metadata_API_Name__c$/i);
    const typeF = pickField(f, /(^|__)(Metadata_)?Type__c$/i);
    const actionF = pickField(f, /Action__c$/i);
    const toStory = refField(f, STORY);
    if (apiName && toStory) {
      const recs = await sf.query(c, `SELECT ${[apiName, typeF, actionF, toStory, 'Name'].filter(Boolean).join(', ')} FROM ${USM} WHERE ${toStory} IN (${sf.soqlList([...storyIds])})`, { max: 20000 });
      for (const r of recs) {
        let type = typeF ? r[typeF] : '';
        let member = r[apiName] || '';
        if (!type && /^\w+\./.test(member) && pkgxml.canonicalType(member.split('.')[0])) { type = member.split('.')[0]; member = member.slice(type.length + 1); }
        if (!type || !member) continue;
        seen.add(r[toStory]);
        rows.push({ type, member, action: actionF ? r[actionF] || '' : '', story: storyName.get(r[toStory]) || r[toStory] });
      }
    }
  }
  // Older Copado versions keep each story's selection as JSON ([{ t: type, n: name }]) in an attachment.
  const missing = [...storyIds].filter((id) => !seen.has(id));
  if (missing.length) {
    const att = await sf.query(c, `SELECT Id, ParentId, Name FROM Attachment WHERE ParentId IN (${sf.soqlList(missing)}) AND Name IN ('Metadata', 'Git Metadata', 'Delete Metadata')`).catch(() => []);
    for (const a of att) {
      try {
        const list = JSON.parse(await sf.request(c, `/services/data/v${c.apiVersion}/sobjects/Attachment/${a.Id}/Body`, { accept: '*/*', raw: true }));
        for (const x of [].concat(list || [])) {
          const type = x.t || x.type;
          const member = x.n || x.name;
          if (type && member) rows.push({ type, member, action: a.Name === 'Delete Metadata' ? 'Delete' : (x.a || ''), story: storyName.get(a.ParentId) || a.ParentId });
        }
        seen.add(a.ParentId);
      } catch { notes.push(`The "${a.Name}" attachment of ${storyName.get(a.ParentId) || a.ParentId} could not be read.`); }
    }
  }
  const empty = [...storyIds].filter((id) => !seen.has(id)).map((id) => storyName.get(id) || id);
  if (empty.length) notes.push(`No components were found on ${empty.join(', ')}. Commit the story's changes in Copado first.`);
  if (notFound.length) notes.push(`Not found: ${notFound.join(', ')}.`);
  return {
    rows, notes, promotions,
    stories: stories.map((s) => ({ id: s.Id, name: s.Name, title: titleField ? s[titleField] || '' : '', components: rows.filter((r) => r.story === s.Name).length })),
  };
}

async function generate(ctx, body) {
  const { sf } = ctx;
  const mode = body.mode;
  let c = null;
  if (body.org) c = await sf.getConn(body.org);
  const apiVersion = body.apiVersion || (c && c.apiVersion) || pkgxml.DEFAULT_API;
  if (mode === 'xml') {
    const text = String(body.xml || '');
    if (!text.trim()) throw bad('Paste a package.xml or upload one.');
    return { mode, ...pkgxml.repair(text, { apiVersion }) };
  }
  if (mode === 'list') {
    if (!String(body.text || '').trim()) throw bad('Type at least one component, for example "ApexClass: AccountService".');
    return { mode, ...pkgxml.create({ text: body.text, apiVersion }) };
  }
  if (mode === 'copado') {
    if (!c) throw bad('Choose the org where Copado runs.');
    const cp = await fromCopado(sf, c, body.links);
    const keep = cp.rows.filter((r) => !/delete|destruct/i.test(r.action));
    const deletes = cp.rows.filter((r) => /delete|destruct/i.test(r.action));
    const out = pkgxml.create({ rows: keep, apiVersion });
    const destructive = deletes.length ? pkgxml.create({ rows: deletes, apiVersion }) : null;
    if (deletes.length) out.warnings.push(`${deletes.length} component(s) are marked for deletion in Copado. They are left out of package.xml and listed in destructiveChanges.xml below.`);
    out.warnings.push(...cp.notes);
    return { mode, ...out, copado: { stories: cp.stories, promotions: cp.promotions }, destructiveXml: destructive && destructive.xml };
  }
  throw bad('Choose how to build the package.xml.');
}

module.exports = {
  id: 'xmlgen',
  kinds: [],
  register({ route }, ctx) {
    route('POST', '/api/tools/xmlgen/generate', ({ body }) => generate(ctx, body));
  },
  parseRefs,
};
