'use strict';
// Maps a parsed document onto catalog items by keyword phrases (deterministic, no AI).
const norm = (s) => String(s || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9'&/ -]+/g, ' ').replace(/\s+/g, ' ');

function lines(doc) {
  return (doc.blocks || []).flatMap((b, block) => (b.type === 'table' ? b.rows.map((r) => ({ block, text: r.join(' | ') })) : [{ block, text: b.text }]));
}

function matchDocument(doc, catalog) {
  const all = lines(doc).map((l) => ({ ...l, norm: norm(l.text) }));
  const matches = [];
  const matchedBlocks = new Set();
  for (const item of catalog.items) {
    const phrases = [item.title, ...(item.keywords || [])].map(norm).filter((p) => p.length > 3);
    const hits = [];
    for (const l of all) {
      const found = phrases.filter((p) => l.norm.includes(p));
      if (found.length) { hits.push({ phrases: found, text: l.text.slice(0, 220) }); matchedBlocks.add(l.block); }
    }
    if (hits.length) {
      const score = hits.reduce((n, h) => n + h.phrases.length, 0);
      matches.push({ id: item.id, title: item.title, section: item.section, validation: item.validation, score, evidence: hits.slice(0, 3) });
    }
  }
  matches.sort((a, b) => b.score - a.score);
  const unmatchedHeadings = (doc.blocks || []).filter((b, i) => b.type === 'heading' && !matchedBlocks.has(i)).map((b) => b.text);
  return { matches, unmatchedHeadings, lineCount: all.length };
}

module.exports = { matchDocument };
