'use strict';
// Salesforce Pulse: current and upcoming releases, Trust maintenance windows for connected orgs,
// blog feeds and learning events. Cached for 3 hours; every source degrades gracefully when offline.
const fs = require('fs');
const path = require('path');
const sf = require('./sf');
const store = require('./store');

const ROOT = path.join(__dirname, '..', '..');
// The org section depends on the person's connected orgs, so the cache is per user.
const cacheFile = () => store.userPath('cache', 'insights.json');
const TTL = 3 * 60 * 60 * 1000;
const readJson = (p, fallback) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; } };

// API 62 = Winter '25. Three releases a year: Spring (Feb), Summer (Jun), Winter (Oct of the previous calendar year).
const SEASONS = ['Spring', 'Summer', 'Winter'];
const GA_MONTH = { Spring: 1, Summer: 5, Winter: 9 };
const GA_DAY = { Spring: 14, Summer: 13, Winter: 10 };
function release(api) {
  const season = SEASONS[api % 3];
  const yy = 25 + Math.floor((api - 62) / 3);
  const year = 2000 + yy - (season === 'Winter' ? 1 : 0);
  const ga = new Date(year, GA_MONTH[season], GA_DAY[season]);
  const preview = new Date(ga.getTime() - 35 * 864e5);
  return {
    api, version: `${api}.0`, name: `${season} '${yy}`, season, typicalGa: ga.toISOString().slice(0, 10), typicalPreview: preview.toISOString().slice(0, 10),
    gaLabel: `${ga.toLocaleString('en', { month: 'long' })} ${year}`,
    notesUrl: `https://help.salesforce.com/s/articleView?id=release-notes.salesforce_release_notes.htm&release=${api * 2 + 128}&type=5`,
  };
}
function apiForDate(d = new Date()) {
  let api = 62;
  while (new Date(release(api + 1).typicalGa) <= d) api += 1;
  return api;
}

const decode = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ').trim();
const tag = (xml, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml); return m ? m[1] : ''; };

async function getText(url, timeout = 8000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { 'User-Agent': 'Mozilla/5.0 Stratos/1.0', Accept: 'application/rss+xml, application/xml, application/json;q=0.9, */*;q=0.8' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

async function feed(src, learnRe) {
  try {
    const xml = await getText(src.url);
    const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
    const items = blocks.slice(0, 10).map((b) => {
      const link = decode(tag(b, 'link')) || ((/<link[^>]*href="([^"]+)"/i.exec(b) || [])[1]) || '';
      const cats = (b.match(/<category[^>]*>([\s\S]*?)<\/category>/gi) || []).map((c) => decode(c)).filter(Boolean).slice(0, 4);
      const title = decode(tag(b, 'title'));
      const summary = decode(tag(b, 'description') || tag(b, 'summary') || tag(b, 'content:encoded')).slice(0, 220);
      const date = tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date');
      return { title, link, summary, date: date ? new Date(decode(date)).toISOString() : null, categories: cats, learning: learnRe.test(`${title} ${cats.join(' ')}`) };
    }).filter((i) => i.title && i.link);
    return { ...src, ok: true, items };
  } catch (e) {
    return { ...src, ok: false, error: (e.cause && e.cause.code) || e.message, items: [] };
  }
}

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} did not answer within ${ms / 1000}s (slow connection?)`)), ms))]);

/** All connected orgs in parallel; one slow org never holds up the rest. */
async function orgReleases() {
  const s = store.getSettings();
  return Promise.all(s.connectedOrgs.slice(0, 12).map(async (username) => {
    try {
      return await withTimeout((async () => {
        const c = await sf.getConn(username);
        const [versions, orgRows] = await Promise.all([
          sf.request(c, '/services/data/'),
          sf.query(c, 'SELECT Name, InstanceName, IsSandbox, OrganizationType, TrialExpirationDate, CreatedDate FROM Organization LIMIT 1'),
        ]);
        const latest = versions[versions.length - 1];
        const o = orgRows[0] || {};
        return { alias: c.alias, username, name: o.Name, api: Math.floor(Number(latest.version)), label: latest.label, instance: o.InstanceName, isSandbox: o.IsSandbox, edition: o.OrganizationType, trialExpires: o.TrialExpirationDate || null, createdDate: o.CreatedDate, instanceUrl: c.instanceUrl };
      })(), 15000, username);
    } catch (e) {
      return { username, error: e.message.slice(0, 200) };
    }
  }));
}

/** Plain-language status and risk for one org, from its API version and its Trust instance. */
function assess(o, inst, currentApi) {
  const notes = [];
  let risk = 'low';
  const bump = (r) => { const rank = { low: 0, medium: 1, high: 2 }; if (rank[r] > rank[risk]) risk = r; };
  if (o.error) return { risk: 'unknown', versionState: 'unknown', headline: 'Could not reach this org', notes: [o.error] };
  const versionState = o.api > currentApi ? 'preview' : o.api < currentApi ? 'behind' : 'current';
  const rel = release(o.api);
  if (versionState === 'preview') { notes.push(`Already on ${rel.name} (preview). Test key automation before production upgrades.`); bump('medium'); }
  else if (versionState === 'behind') { notes.push(`Still on ${rel.name}. The upgrade to ${release(currentApi).name} is pending for this instance.`); bump('medium'); }
  else notes.push(`On the current release (${rel.name}).`);
  if (inst && inst.ok) {
    if (inst.incidents) { notes.push(`${inst.incidents} active incident(s) on ${inst.key}.`); bump('high'); }
    if (inst.status && !/^OK$/i.test(inst.status)) { notes.push(`Instance status: ${inst.status.replace(/_/g, ' ').toLowerCase()}.`); bump('high'); }
    const soon = (inst.maintenances || []).find((m) => new Date(m.start).getTime() - Date.now() < 7 * 864e5);
    if (soon) { notes.push(`Maintenance "${soon.name}" starts ${new Date(soon.start).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}.`); bump('medium'); }
  } else if (o.instance) notes.push(`Trust status for ${o.instance} is unavailable right now.`);
  if (o.trialExpires) {
    const days = Math.round((new Date(o.trialExpires) - Date.now()) / 864e5);
    if (days <= 14) { notes.push(`Trial ends in ${days} day(s).`); bump(days <= 3 ? 'high' : 'medium'); }
  }
  const headline = risk === 'high' ? 'Needs attention' : risk === 'medium' ? 'Keep an eye on it' : 'All good';
  return { risk, versionState, release: rel.name, headline, notes, nextMaintenance: inst && inst.ok ? (inst.maintenances || [])[0] || null : null, incidents: inst && inst.ok ? inst.incidents : null, trustStatus: inst && inst.ok ? inst.status : null };
}

async function trust(instance) {
  try {
    const j = JSON.parse(await getText(`https://api.status.salesforce.com/v1/instances/${encodeURIComponent(instance)}/status/preview?childProducts=false`));
    const now = Date.now();
    const maintenances = (j.Maintenances || [])
      .filter((m) => new Date(m.plannedEndTime).getTime() > now)
      .sort((a, b) => new Date(a.plannedStartTime) - new Date(b.plannedStartTime))
      .slice(0, 6)
      .map((m) => ({ id: m.id, name: m.name, start: m.plannedStartTime, end: m.plannedEndTime, type: (m.message && m.message.eventType) || '', availability: (m.message && m.message.availability) || '', isCore: m.isCore }));
    return { key: j.key || instance, ok: true, status: j.status, environment: j.environment, location: j.location, releaseVersion: j.releaseVersion, releaseNumber: j.releaseNumber, incidents: (j.Incidents || []).filter((i) => i.isActive).length, maintenances, url: `https://status.salesforce.com/instances/${instance}` };
  } catch (e) {
    return { key: instance, ok: false, error: (e.cause && e.cause.code) || e.message, url: `https://status.salesforce.com/instances/${instance}` };
  }
}

async function build() {
  const sources = readJson(path.join(ROOT, 'insights', 'sources.json'), { feeds: [] });
  const events = readJson(path.join(ROOT, 'insights', 'events.json'), { events: [] }).events;
  const learnRe = new RegExp(sources.learningPattern || 'webinar|event|session|live', 'i');
  const [orgs, feeds] = await Promise.all([orgReleases(), Promise.all((sources.feeds || []).map((f) => feed(f, learnRe)))]);
  const prodApis = orgs.filter((o) => o.api && !o.isSandbox).map((o) => o.api);
  const anyApis = orgs.filter((o) => o.api).map((o) => o.api);
  const calendarApi = apiForDate();
  const currentApi = prodApis.length ? Math.max(...prodApis) : anyApis.length ? Math.min(...anyApis) : calendarApi;
  const previewApi = anyApis.find((a) => a > currentApi) || null;
  const instances = await Promise.all([...new Set(orgs.map((o) => o.instance).filter(Boolean))].map(trust));
  const byKey = new Map(instances.map((i) => [String(i.key).toUpperCase(), i]));
  for (const o of orgs) Object.assign(o, assess(o, o.instance ? byKey.get(String(o.instance).toUpperCase()) : null, currentApi));
  const learning = feeds.flatMap((f) => f.items.filter((i) => i.learning).map((i) => ({ ...i, source: f.name }))).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 10);
  const timeline = [-1, 0, 1, 2].map((n) => {
    const r = release(currentApi + n);
    const stage = n < 0 ? 'past' : n === 0 ? 'live' : r.api === previewApi ? 'preview' : 'upcoming';
    return { ...r, stage, orgs: orgs.filter((o) => o.api === r.api).map((o) => o.alias || o.username) };
  });
  return {
    at: new Date().toISOString(),
    current: { ...release(currentApi), source: prodApis.length || anyApis.length ? 'org' : 'calendar' },
    preview: previewApi ? { ...release(previewApi), orgs: orgs.filter((o) => o.api === previewApi).map((o) => o.alias || o.username) } : null,
    upcoming: [1, 2].map((n) => release(currentApi + n)),
    previous: release(currentApi - 1),
    timeline, orgs, instances, feeds, events, learning,
  };
}

const inflights = new Map();
async function insights(refresh = false) {
  const file = cacheFile();
  let cached = readJson(file, null);
  if (cached && !cached.timeline) cached = null;
  if (!refresh && cached) {
    const stale = Date.now() - new Date(cached.at).getTime() > TTL;
    if (stale) insights(true).catch(() => {});
    return { ...cached, cached: true, stale };
  }
  const uid = store.userId();
  if (!inflights.has(uid)) {
    inflights.set(uid, build().then((data) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data));
      return data;
    }).finally(() => { inflights.delete(uid); }));
  }
  return inflights.get(uid);
}

module.exports = { insights, release, apiForDate };
