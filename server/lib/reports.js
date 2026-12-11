'use strict';
// Report content for the built-in run kinds (Word, HTML/PDF), the summary card shown at the top of every
// report and the "effort saved" estimate. Tool plugins provide their own `report(run, doc)` and may export `card(run)`.
const R_FILL = { ready: 'DCF5E7', notReady: 'FDE2E1', blocked: 'FDEBD8', review: 'FFF6D6', manual: 'EEF2F7' };
const R_LABEL = { ready: 'Ready', notReady: 'Not ready', blocked: 'Blocked', review: 'Review', manual: 'Manual' };
const C = { ok: '16A34A', bad: 'DC2626', warn: 'D97706', block: '7C3AED', manual: '64748B', blue: '2563EB', gold: 'B45309', teal: '0D9488' };
const orgName = (o) => (o ? `${o.alias ? `${o.alias} · ` : ''}${o.username}` : '');
const when = (run) => new Date(run.createdAt).toLocaleString();
const tone = (v) => (v >= 80 ? C.ok : v >= 50 ? C.warn : C.bad);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

// ---------- effort saved ----------
// "Without Stratos" is what a developer realistically spends doing the same work today with Cursor / AI chat and the
// Salesforce Setup pages. The minutes per item are not set here: effort.js asks Cursor how long each kind of work takes
// (and falls back to built-in values until it has answered). Nobody reviews item number 400 as carefully as item
// number 4, so after the first `knee` items the rest go at `tail` of the per-item time. One piece of work is also capped
// at one working day, because a bigger job is split between people and nobody sits through 80 hours of it.
// "With Stratos" = measured run time + the time a person still spends reading the result (review).
// Only work Stratos automates is counted (manual readiness items are not).
const WORKDAY_MIN = 480;
const effort = require('./effort');
const taper = (n, knee, tail) => Math.min(n, knee) + Math.max(0, n - knee) * tail;
// Low and high minutes for `n` items: fixed time plus the per-item time, with the items after the knee going faster.
const lin = (n, [a, b], [c, d] = [0, 0], knee = Infinity, tail = 1) => { const m = taper(n, knee, tail); return [c + m * a, d + m * b]; };
const capped = (x, max) => Math.min(max, x);
const sum = ([a, b], [c, d]) => [a + c, b + d];
const rng = ([a, b]) => (a === b ? `${a}` : `${a}-${b}`);
/** The time for `n` items of this kind, from the numbers Cursor gave (or the built-in ones), and the words that explain them. */
function manual(kind, n, diffs = 0) {
  const p = effort.params(kind);
  const main = lin(n, p.per, p.fixed, p.knee, p.tail);
  const extra = p.perDiff && diffs ? lin(diffs, p.perDiff, [0, 0], 40, p.tail) : [0, 0];
  const basis = `${n} ${p.unit}${n === 1 ? '' : 's'}: ${rng(p.per)} min each (the first ${p.knee}, then about ${Math.round(p.tail * 100)}% of that) + ${rng(p.fixed)} min set-up and write-up${p.perDiff && diffs ? `, plus ${rng(p.perDiff)} min to read each of ${diffs} difference(s)` : ''}${p.fromCursor ? '. Times estimated by Cursor.' : ''}`;
  return { range: sum(main, extra), basis };
}
const MANUAL = {
  readiness: (s) => {
    const n = s.evaluable ?? Math.max(0, (s.total || 0) - (s.manual || 0));
    return { ...manual('readiness', n), review: 2 + capped(((s.notReady || 0) + (s.blocked || 0) + (s.review || 0)) * 0.3, 30) };
  },
  health: (s, r) => {
    const n = (r.items || []).length || s.total || 19;
    return { ...manual('health', n), review: 2 + capped(((s.fail || 0) + (s.warn || 0)) * 1, 20) };
  },
  pmd: (s) => ({ ...manual('pmd', s.filesScanned || 0), review: 2 + capped((s.total || 0) * 0.1, 30) }),
  sizing: (s) => {
    const n = s.count || s.total || 0;
    return { ...manual('sizing', n), review: 1 + n * 0.5 };
  },
  'compare-orgs': (s) => {
    const diffs = (s.onlySource || 0) + (s.onlyTarget || 0) + (s.different || 0) + (s.missingBoth || 0);
    return { ...manual('compare-orgs', s.total || 0, s.different || 0), review: 2 + capped(diffs * 0.3, 60) };
  },
  'compare-package': (s) => ({ ...manual('compare-package', s.total || 0), review: 1 + capped(((s.missing || 0) + (s.errors || 0)) * 0.3, 20) }),
  'pd-steps': (s) => ({ ...manual('pd-steps', s.total || 0), review: 2 + capped(((s.failed || 0) + (s.needsManual || 0)) * 0.6, 40) }),
  'compare-files': (s) => {
    const ch = s.changed || 0;
    return { ...manual('compare-files', s.total || 0, ch), review: 1 + capped((ch + (s.onlyA || 0) + (s.onlyB || 0)) * 0.1, 20) };
  },
  deploy: (s) => ({ ...manual('deploy', s.deployed || 0), review: 2 + (s.total || 0) * 0.3 }),
  gate: (s) => ({ ...manual('gate', s.components || 0), review: 3 + capped((s.testsFailed || 0) + (s.componentErrors || 0), 30) }),
  testcases: (s) => {
    const n = s.total || 0;
    return { ...manual('testcases', n), review: 2 + n * 0.5 };
  },
  uat: (s) => ({ ...manual('uat', s.total || 0), review: 3 + capped(((s.failed || 0) + (s.blocked || 0)) * 1, 40) }),
};
const UNTIMED_RUN_MIN = 1;
/** One line per kind for the Usage page, built from the same numbers. */
const SAVINGS_BASIS = new Proxy({}, {
  get: (_, kind) => {
    const p = typeof kind === 'string' ? effort.params(kind) : null;
    if (!p) return undefined;
    return `Without Stratos: ${rng(p.per)} min per ${p.unit} + ${rng(p.fixed)} min set-up and write-up${p.perDiff ? `, ${rng(p.perDiff)} min per difference read` : ''}.${p.fromCursor ? ' Times estimated by Cursor.' : ''}`;
  },
});
const SAVINGS_NOTE = 'Estimates for one piece of work, capped at one working day (8 h). After the first items the rest go faster, as they do for a person.';

function savingsOf(run) {
  const f = MANUAL[run.kind];
  if (!f || !run.summary) return null;
  const est = f(run.summary, run);
  const [lo, hi] = est.range.map((x) => Math.min(WORKDAY_MIN, Math.max(1, Math.round(x))));
  const ran = run.durationMs != null ? run.durationMs / 60000 : UNTIMED_RUN_MIN;
  const auto = ran + est.review;
  const mid = (lo + hi) / 2;
  return { manualMin: [lo, hi], autoMin: Math.round(auto * 10) / 10, runMin: Math.round(ran * 10) / 10, reviewMin: Math.round(est.review * 10) / 10, savedMin: Math.max(0, Math.round(mid - auto)), pct: Math.max(0, Math.min(99, Math.round((1 - auto / mid) * 100))), basis: est.basis };
}
const fmtMin = (m) => (m > 0 && m < 1 ? '<1 min' : m >= 90 ? `${(m / 60).toFixed(m >= 600 ? 0 : 1)} h` : `${Math.round(m)} min`);
const savingsText = (s) => (s ? `About ${s.pct}% (without Stratos ~${fmtMin(s.manualMin[0])}–${fmtMin(s.manualMin[1])}; with Stratos ~${fmtMin(s.autoMin)} = ${fmtMin(s.runMin)} run + ${fmtMin(s.reviewMin)} review). Basis: ${s.basis}` : '');

// ---------- summary card ----------
const cards = {
  readiness(r) {
    const s = r.summary;
    return { headline: `${r.cloudName} readiness · ${orgName(r.org)}`, score: s.score, scoreLabel: 'of verifiable items ready', color: tone(s.score),
      segments: [{ label: 'Ready', value: s.ready, color: C.ok }, { label: 'Not ready', value: s.notReady, color: C.bad }, { label: 'Blocked', value: s.blocked, color: C.block }, { label: 'Needs review', value: s.review, color: C.warn }, { label: 'Manual', value: s.manual, color: C.manual }],
      stats: [['Prerequisites', s.total], ['Checks that errored', s.errors || 0], ['API calls', r.apiCalls ?? 0], ['Document', r.catalogName || r.cloudName]] };
  },
  'compare-orgs'(r) {
    const s = r.summary;
    const content = s.same != null;
    return { headline: `${orgName(r.org)} vs ${orgName(r.target)}`, score: s.matchScore ?? pct(s.both, s.total), scoreLabel: content ? 'identical in both orgs' : 'present in both orgs', color: tone(s.matchScore ?? 0),
      segments: content
        ? [{ label: 'Identical', value: s.same, color: C.ok }, { label: 'Different content', value: s.different, color: C.warn }, { label: 'Only in source', value: s.onlySource, color: C.blue }, { label: 'Only in target', value: s.onlyTarget, color: C.gold }, { label: 'In neither org', value: s.missingBoth || 0, color: C.bad }, { label: 'Not compared', value: Math.max(0, s.both - s.same - s.different), color: C.manual }]
        : [{ label: 'In both', value: s.both, color: C.ok }, { label: 'Only in source', value: s.onlySource, color: C.blue }, { label: 'Only in target', value: s.onlyTarget, color: C.gold }, { label: 'In neither org', value: s.missingBoth || 0, color: C.bad }],
      stats: [['Components', s.total], ...(content ? [['Content mismatches', s.mismatches || 0]] : []), ['Types with errors', s.errors]] };
  },
  'compare-package'(r) {
    const s = r.summary;
    return { headline: `${r.fileName || 'package.xml'} vs ${orgName(r.org)}`, score: s.score, scoreLabel: 'of components deployed', color: tone(s.score),
      segments: [{ label: 'Present', value: s.present, color: C.ok }, { label: 'Missing', value: s.missing, color: C.bad }, { label: 'Could not check', value: s.errors, color: C.warn }], stats: [['Components', s.total]] };
  },
  'pd-steps'(r) {
    const s = r.summary;
    return { headline: `${r.fileName} vs ${orgName(r.org)}`, score: s.score, scoreLabel: 'of steps confirmed in the org', color: tone(s.score),
      segments: [{ label: 'Verified', value: s.verified, color: C.ok }, { label: 'Not found', value: s.failed, color: C.bad }, { label: 'Partly verified', value: s.partial, color: C.warn }, { label: 'Verify manually', value: s.manual, color: C.manual }, { label: 'Could not check', value: s.error, color: C.gold }],
      stats: [['Steps in the document', s.total], ['Need a person', s.needsManual]] };
  },
  'compare-files'(r) {
    const s = r.summary;
    const score = pct(s.same, s.total);
    return { headline: r.title, score, scoreLabel: 'of entries identical', color: tone(score),
      segments: [{ label: 'Same', value: s.same, color: C.ok }, { label: 'Changed', value: s.changed, color: C.warn }, { label: `Only in ${r.files.a.name}`, value: s.onlyA, color: C.blue }, { label: `Only in ${r.files.b.name}`, value: s.onlyB, color: C.gold }], stats: [['Entries', s.total]] };
  },
  deploy(r) {
    const s = r.summary;
    return { headline: `Deployment to ${orgName(r.org)}`, score: s.score, scoreLabel: 'of planned items applied', color: tone(s.score),
      segments: [{ label: 'Applied', value: s.deployed, color: C.ok }, { label: 'Failed', value: s.failed, color: C.bad }, { label: 'Skipped (issues)', value: s.skipped, color: C.manual }],
      stats: [['Ready after re-check', s.nowReady], ['Mode', r.partial ? 'Partial deploy' : 'Full deploy']] };
  },
};

function cardOf(run, tool) {
  const base = (tool && tool.card ? tool.card(run) : cards[run.kind] ? cards[run.kind](run) : null);
  if (!base) return null;
  const sv = savingsOf(run);
  return { ...base, stats: [...(base.stats || []), ...(sv ? [['Effort saved', `~${sv.pct}%`]] : [])], savings: sv };
}

// ---------- report bodies ----------
function errorsSection(d, run) {
  const errs = run.errors || [];
  if (!errs.length) return;
  d.heading('Errors and warnings').paragraph({ text: 'These checks or types could not be evaluated. Results for them are incomplete.', italic: true, color: '5B6475' });
  d.table([{ label: 'Item', width: 3000, get: (e) => e.item || e.itemId || '' }, { label: 'Check', width: 2200, get: (e) => e.check || '' }, { label: 'Message', width: 3800, get: (e) => e.message, fill: () => 'FFF6D6' }], errs.slice(0, 500));
}

const builders = {
  readiness(run, docx) {
    const s = run.summary;
    const d = docx.create({ title: `${run.cloudName} readiness report`, subtitle: `${orgName(run.org)} · ${when(run)}` });
    d.heading('Summary').kv([
      ['Readiness', `${s.score}% of verifiable items ready`],
      ['Results', `${s.ready} ready · ${s.notReady} not ready · ${s.blocked} blocked · ${s.review} to review · ${s.manual} manual`],
      ['Readiness document', `${run.catalogName || run.cloudName}${run.catalogSource ? ` (${run.catalogSource})` : ''}`],
      ['Org', run.org.instanceUrl],
      ['API calls used', String(run.apiCalls)],
      ['Effort saved', savingsText(savingsOf(run))],
    ]);
    errorsSection(d, run);
    d.heading('By section').table([
      { label: 'Section', width: 5000, get: (r) => r.section },
      { label: 'Ready', width: 2000, get: (r) => `${r.ready} / ${r.total}` },
      { label: 'Score', width: 2000, get: (r) => `${Math.round((r.ready / r.total) * 100)}%`, fill: (r) => (r.ready === r.total ? 'DCF5E7' : r.ready ? 'FFF6D6' : 'FDE2E1') },
    ], s.sections);
    d.heading('Items').table([
      { label: 'Section', width: 1800, get: (r) => r.section },
      { label: 'Item', width: 2600, get: (r) => r.title },
      { label: 'Status', width: 1200, get: (r) => R_LABEL[r.readiness], fill: (r) => R_FILL[r.readiness] },
      { label: 'Detail', width: 3400, get: (r) => [r.blockedBy && r.blockedBy.length ? `Blocked by: ${r.blockedBy.join(', ')}` : '', ...(r.checks || []).filter((c) => c.status !== 'pass').map((c) => `${c.status === 'error' ? 'ERROR: ' : ''}${c.detail}`)].filter(Boolean).join('\n') || 'All checks passed' },
    ], run.results);
    const todo = run.results.filter((r) => r.readiness === 'notReady' && r.setupPath);
    if (todo.length) d.heading('Where to fix').bullets(todo.map((r) => `${r.title}: ${r.setupPath}${r.fixable ? ' (automated fix available)' : ''}`));
    return d;
  },
  deploy(run, docx) {
    const s = run.summary;
    const d = docx.create({ title: 'Deployment report', subtitle: `${orgName(run.org)} · ${when(run)}` });
    d.heading('Summary').kv([
      ['Result', `${s.deployed} of ${s.total} item(s) applied${s.failed ? ` · ${s.failed} failed` : ''}`],
      ['Ready after re-validation', String(s.nowReady)],
      ['Mode', run.partial ? `Partial deploy: ${s.skipped} item(s) with issues were skipped` : 'Full deploy'],
      ['Readiness document', run.catalogName || run.cloudName],
      ['Source check', run.sourceRunId],
      ['Effort saved', savingsText(savingsOf(run))],
    ]);
    d.heading('Applied items').table([
      { label: 'Item', width: 2800, get: (r) => r.title },
      { label: 'Result', width: 1200, get: (r) => (r.ok ? 'Applied' : 'Failed'), fill: (r) => (r.ok ? 'DCF5E7' : 'FDE2E1') },
      { label: 'After re-check', width: 1400, get: (r) => R_LABEL[r.after] || '-' },
      { label: 'Messages', width: 3600, get: (r) => r.messages.map((m) => m.text).join('\n') },
    ], run.items);
    if (run.skipped && run.skipped.length) {
      d.heading('Skipped (need attention)').table([
        { label: 'Item', width: 3200, get: (r) => r.title },
        { label: 'Status', width: 1400, get: (r) => R_LABEL[r.readiness] || r.readiness, fill: (r) => R_FILL[r.readiness] },
        { label: 'Reason', width: 4400, get: (r) => r.reason },
      ], run.skipped);
    }
    return d;
  },
  'compare-orgs'(run, docx) {
    const s = run.summary;
    const d = docx.create({ title: 'Org comparison', subtitle: `${run.title} · ${when(run)}` });
    d.heading('Summary').kv([
      ['Source', orgName(run.org)], ['Target', orgName(run.target)],
      ['Components', `${s.total} total · ${s.both} in both · ${s.onlySource} only in source · ${s.onlyTarget} only in target${s.missingBoth ? ` · ${s.missingBoth} in neither` : ''}`],
      ...(s.same != null ? [['Content', `${s.same} identical · ${s.different} different (${s.mismatches} individual differences)`]] : [['Content', run.content && run.content.error ? `Not compared: ${run.content.error}` : 'Names only (content comparison was off)']]),
      ...(run.fileName ? [['Manifest', run.fileName]] : []),
      ['Effort saved', savingsText(savingsOf(run))],
    ]);
    errorsSection(d, run);
    d.heading('By metadata type').table([
      { label: 'Type', width: 2400, get: (t) => t.type },
      { label: 'Only source', width: 1200, get: (t) => t.onlySource },
      { label: 'Only target', width: 1200, get: (t) => t.onlyTarget },
      { label: 'In both', width: 1100, get: (t) => t.both },
      { label: 'Different', width: 1100, get: (t) => t.different || 0, fill: (t) => (t.different ? 'FFF6D6' : undefined) },
      { label: 'Note', width: 2000, get: (t) => t.error || '' },
    ], run.byType);
    d.heading('Missing components').table([
      { label: 'Type', width: 2400, get: (r) => r.type },
      { label: 'Component', width: 4600, get: (r) => r.fullName },
      { label: 'Where', width: 2000, get: (r) => (r.status === 'onlySource' ? `Only in ${run.org.alias || 'source'}` : r.status === 'onlyTarget' ? `Only in ${run.target.alias || 'target'}` : 'In neither org'), fill: (r) => (r.status === 'onlySource' ? 'E0EAFF' : r.status === 'onlyTarget' ? 'FFF6D6' : 'FDE2E1') },
    ], run.rows.filter((r) => ['onlySource', 'onlyTarget', 'missingBoth'].includes(r.status)).slice(0, 5000));
    const diff = run.rows.filter((r) => r.content === 'different');
    if (diff.length) {
      d.heading('Content differences').table([
        { label: 'Type', width: 2000, get: (r) => r.type },
        { label: 'Component', width: 3400, get: (r) => r.fullName },
        { label: 'Differences', width: 1200, get: (r) => r.changes },
        { label: 'Files', width: 2400, get: (r) => (r.files || []).map((f) => `${f.file}${f.kind === 'text' ? ` (+${f.added} / -${f.removed} lines)` : f.kind === 'xml' ? ` (${f.changes} settings)` : ` (${f.status === 'onlySource' ? 'only in source' : 'only in target'})`}`).join('\n') },
      ], diff.slice(0, 3000));
      d.heading('Difference details', 2);
      for (const r of diff.slice(0, 60)) {
        d.paragraph({ text: `${r.type}: ${r.fullName}`, bold: true });
        for (const f of r.files || []) {
          if (f.kind === 'xml') d.table([{ label: 'Setting', width: 3600, get: (x) => x.key }, { label: run.org.alias || 'Source', width: 2700, get: (x) => x.a ?? '(missing)' }, { label: run.target.alias || 'Target', width: 2700, get: (x) => x.b ?? '(missing)' }], f.sample.slice(0, 15));
          else if (f.kind === 'text') d.paragraph({ text: f.hunk.slice(0, 20).map((h) => `${h.t === '+' ? '+ target' : '- source'}${h.n ? ` L${h.n}` : ''}: ${h.s}`).join('\n') || 'Whitespace-only change', mono: true, size: 8.5 });
        }
      }
    }
    return d;
  },
  'compare-package'(run, docx) {
    const s = run.summary;
    const d = docx.create({ title: 'Post-deployment check', subtitle: `${run.title} · ${when(run)}` });
    d.heading('Summary').kv([['Org', orgName(run.org)], ['Package', run.fileName || 'package.xml'], ['Present', `${s.present} of ${s.total} (${s.score}%)`], ['Missing', String(s.missing)], ['Could not check', String(s.errors)], ['Effort saved', savingsText(savingsOf(run))]]);
    errorsSection(d, run);
    d.heading('Components').table([
      { label: 'Type', width: 2400, get: (r) => r.type },
      { label: 'Member', width: 4600, get: (r) => `${r.member}${r.note ? `\n${r.note}` : ''}` },
      { label: 'Status', width: 2000, get: (r) => r.status, fill: (r) => (r.status === 'present' ? 'DCF5E7' : r.status === 'missing' ? 'FDE2E1' : 'FFF6D6') },
    ], run.rows.filter((r) => r.member !== '*').slice(0, 5000));
    return d;
  },
  'pd-steps'(run, docx) {
    const s = run.summary;
    const d = docx.create({ title: 'Post-deployment steps check', subtitle: `${run.title} · ${when(run)}` });
    const fill = (r) => ({ verified: 'DCF5E7', failed: 'FDE2E1', partial: 'FFF6D6', manual: 'EEF2F7', error: 'FFF6D6' }[r.status]);
    const found = (r) => r.targets.map((t) => `${t.status === 'pass' ? 'Confirmed' : t.status === 'fail' || t.status === 'missing' ? 'Not found' : 'Not checked'}: ${t.detail}`).join('\n');
    d.heading('Summary').kv([
      ['Org', orgName(run.org)], ['Document', run.fileName],
      ['Result', `${s.verified} of ${s.total} step(s) confirmed in the org (${s.score}%)`],
      ['Not found in the org', String(s.failed)],
      ['Needs manual verification', `${s.needsManual} (${s.manual} cannot be checked automatically, ${s.partial} only partly, ${s.error} could not be checked)`],
      ['Effort saved', savingsText(savingsOf(run))],
    ]);
    d.paragraph({ text: 'Stratos only reports a step as verified when it found what the step describes in the org. Everything else is listed below with the reason, so nothing is assumed.', italic: true, color: '5B6475' });
    const failed = run.steps.filter((r) => r.status === 'failed');
    if (failed.length) {
      d.heading('Not found in the org').table([
        { label: '#', width: 600, get: (r) => r.n }, { label: 'Step', width: 3300, get: (r) => r.text }, { label: 'What Stratos found', width: 5100, get: found, fill: () => 'FDE2E1' },
      ], failed);
    }
    const manual = run.steps.filter((r) => ['manual', 'partial', 'error'].includes(r.status));
    if (manual.length) {
      d.heading('Needs manual verification').table([
        { label: '#', width: 600, get: (r) => r.n }, { label: 'Step', width: 3300, get: (r) => r.text }, { label: 'Why it needs a person', width: 3100, get: (r) => r.manualNote || 'Not checked', fill: () => 'FFF6D6' },
        { label: 'Already confirmed', width: 2000, get: (r) => r.targets.filter((t) => t.status === 'pass').map((t) => t.detail).join('\n') || '-' },
      ], manual);
    }
    const ok = run.steps.filter((r) => r.status === 'verified');
    if (ok.length) {
      d.heading('Verified in the org').table([
        { label: '#', width: 600, get: (r) => r.n }, { label: 'Step', width: 3800, get: (r) => r.text }, { label: 'What Stratos found', width: 4600, get: found, fill: () => 'DCF5E7' },
      ], ok);
    }
    d.heading('All steps').table([
      { label: '#', width: 600, get: (r) => r.n }, { label: 'Section', width: 1700, get: (r) => r.section }, { label: 'Step', width: 4300, get: (r) => r.text }, { label: 'Result', width: 1500, get: (r) => r.statusLabel, fill },
    ], run.steps);
    return d;
  },
  'compare-files'(run, docx) {
    const s = run.summary;
    const d = docx.create({ title: 'File comparison', subtitle: `${run.title} · ${when(run)}` });
    d.heading('Summary').kv([['Same', String(s.same)], ['Changed', String(s.changed)], [`Only in ${run.files.a.name}`, String(s.onlyA)], [`Only in ${run.files.b.name}`, String(s.onlyB)], ['Effort saved', savingsText(savingsOf(run))]]);
    if (run.mode === 'zip') {
      d.heading('Differences').table([
        { label: 'File', width: 4400, get: (r) => r.key },
        { label: 'Status', width: 1500, get: (r) => (r.status === 'changed' ? 'Changed' : r.status === 'onlyA' ? 'Only in A' : 'Only in B') },
        { label: 'Detail', width: 3100, get: (r) => r.detail || '' },
      ], run.rows.slice(0, 3000));
      return d;
    }
    d.heading('Differences').table([
      { label: 'Key', width: 3000, get: (r) => r.key },
      { label: run.files.a.name, width: 3000, get: (r) => r.a ?? '' },
      { label: run.files.b.name, width: 3000, get: (r) => r.b ?? '' },
    ], run.rows.slice(0, 3000));
    return d;
  },
};

function csvOf(run) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = run.kind === 'readiness' ? run.results.map((r) => ({ section: r.section, item: r.title, readiness: r.readiness, fixable: r.fixable ? 'yes' : 'no', errors: (r.checks || []).filter((c) => c.status === 'error').map((c) => c.detail).join(' | '), detail: (r.checks || []).map((c) => `${c.label}: ${c.status} - ${c.detail || ''}`).join(' | '), setupPath: r.setupPath }))
    : run.kind === 'health' ? run.items.map(({ category, title, status, value, detail, fix }) => ({ category, title, status, value, detail, fix }))
      : run.kind === 'deploy' ? [...run.items.map((i) => ({ item: i.title, result: i.ok ? 'applied' : 'failed', after: i.after || '', messages: i.messages.map((m) => m.text).join(' | ') })), ...(run.skipped || []).map((i) => ({ item: i.title, result: 'skipped', after: i.readiness, messages: i.reason }))]
        : run.kind === 'compare-orgs' ? run.rows.map((r) => ({ type: r.type, component: r.fullName, status: r.status, content: r.content || '', differences: r.changes || 0, sourceModified: r.source?.lastModifiedDate || '', sourceBy: r.source?.lastModifiedByName || '', targetModified: r.target?.lastModifiedDate || '', targetBy: r.target?.lastModifiedByName || '' }))
          : run.rows || [];
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== 'object');
  return [cols.join(','), ...rows.map((r) => cols.map((k) => esc(r[k])).join(','))].join('\r\n');
}

module.exports = { builders, csvOf, cardOf, savingsOf, savingsText, fmtMin, SAVINGS_BASIS, SAVINGS_NOTE };
