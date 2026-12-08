import { Fragment, useState } from 'react';
import { Icon } from '../ui.jsx';
import './markdown.css';

// A small, safe Markdown renderer for assistant replies: headings, bold/italic, lists (nested), tables, code,
// quotes and links. Nothing is injected as HTML, and it copes with text that is still streaming in.

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)|(?<![*\w])\*[^*\s][^*\n]*?\*(?![*\w]))/g;

function inline(text, base = '') {
  return String(text).split(INLINE).map((s, i) => {
    const key = `${base}${i}`;
    if (!s) return null;
    if (s.length > 2 && s[0] === '`' && s.endsWith('`')) return <code key={key}>{s.slice(1, -1)}</code>;
    if (s.length > 4 && s.startsWith('**') && s.endsWith('**')) return <strong key={key}>{inline(s.slice(2, -2), `${key}-`)}</strong>;
    if (s.length > 2 && s[0] === '*' && s.endsWith('*') && !s.startsWith('**')) return <em key={key}>{inline(s.slice(1, -1), `${key}-`)}</em>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(s);
    if (link) return <a key={key} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>;
    return <Fragment key={key}>{s}</Fragment>;
  });
}

const FENCE = /^\s*```\s*([\w+#.-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+\u2022]|\d+[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const cellsOf = (line) => {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
};

function buildList(entries) {
  const root = { ordered: entries[0].ordered, start: entries[0].num, items: [], indent: entries[0].indent };
  const stack = [root];
  for (const e of entries) {
    while (stack.length > 1 && e.indent < stack[stack.length - 1].indent) stack.pop();
    let cur = stack[stack.length - 1];
    if (e.indent > cur.indent && cur.items.length) {
      const sub = { ordered: e.ordered, start: e.num, items: [], indent: e.indent };
      cur.items[cur.items.length - 1].subs.push(sub);
      stack.push(sub);
      cur = sub;
    }
    cur.items.push({ text: e.text, subs: [] });
  }
  return root;
}

export function parse(src) {
  const lines = String(src).replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const startsBlock = (l, next) => FENCE.test(l) || HEADING.test(l) || RULE.test(l) || /^\s*>/.test(l) || ITEM.test(l) || (l.includes('|') && next !== undefined && TABLE_SEP.test(next) && !TABLE_SEP.test(l));
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m = FENCE.exec(line);
    if (m) {
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++;
      out.push({ t: 'code', lang: m[1], text: code.join('\n') });
      continue;
    }
    m = HEADING.exec(line);
    if (m) { out.push({ t: 'h', level: m[1].length, text: m[2] }); i++; continue; }
    if (RULE.test(line)) { out.push({ t: 'hr' }); i++; continue; }
    if (/^\s*>/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push({ t: 'quote', blocks: parse(q.join('\n')) });
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && !TABLE_SEP.test(line)) {
      const head = cellsOf(line);
      const align = cellsOf(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : 'left'));
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cellsOf(lines[i++]));
      out.push({ t: 'table', head, align, rows });
      continue;
    }
    m = ITEM.exec(line);
    if (m) {
      const entries = [];
      while (i < lines.length) {
        const l = lines[i];
        const it = ITEM.exec(l);
        if (it) { entries.push({ indent: it[1].replace(/\t/g, '    ').length, ordered: /\d/.test(it[2]), num: parseInt(it[2], 10) || 1, text: it[3] }); i++; continue; }
        if (l.trim() && /^\s{2,}\S/.test(l) && entries.length && !FENCE.test(l)) { entries[entries.length - 1].text += ` ${l.trim()}`; i++; continue; }
        if (!l.trim() && i + 1 < lines.length && ITEM.test(lines[i + 1])) { i++; continue; }
        break;
      }
      out.push({ t: 'list', list: buildList(entries) });
      continue;
    }
    const para = [line];
    i++;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1])) para.push(lines[i++]);
    out.push({ t: 'p', lines: para });
  }
  return out;
}

function CodeBlock({ lang, text }) {
  const [copied, setCopied] = useState(false);
  const copy = () => { navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {}); };
  return (
    <div className="md-code">
      <div className="md-code-bar"><span>{lang || 'code'}</span><button type="button" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={13} />{copied ? 'Copied' : 'Copy'}</button></div>
      <pre><code>{text}</code></pre>
    </div>
  );
}

function List({ list }) {
  const Tag = list.ordered ? 'ol' : 'ul';
  return (
    <Tag start={list.ordered && list.start > 1 ? list.start : undefined}>
      {list.items.map((it, i) => <li key={i}>{inline(it.text, `l${i}-`)}{it.subs.map((s, k) => <List key={k} list={s} />)}</li>)}
    </Tag>
  );
}

function Blocks({ blocks }) {
  return blocks.map((b, i) => {
    switch (b.t) {
      case 'code': return <CodeBlock key={i} lang={b.lang} text={b.text} />;
      case 'h': return b.level <= 2 ? <h3 key={i} className="md-h1">{inline(b.text, `h${i}-`)}</h3> : <h4 key={i} className="md-h2">{inline(b.text, `h${i}-`)}</h4>;
      case 'hr': return <hr key={i} />;
      case 'quote': return <blockquote key={i}><Blocks blocks={b.blocks} /></blockquote>;
      case 'list': return <List key={i} list={b.list} />;
      case 'table': return (
        <div key={i} className="md-table" tabIndex={0}>
          <table>
            <thead><tr>{b.head.map((c, k) => <th key={k} style={{ textAlign: b.align[k] }}>{inline(c, `t${k}-`)}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, ri) => <tr key={ri}>{b.head.map((_, k) => <td key={k} style={{ textAlign: b.align[k] }}>{inline(r[k] || '', `r${ri}-${k}-`)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      default: return <p key={i}>{b.lines.map((l, k) => <Fragment key={k}>{k > 0 && <br />}{inline(l, `p${i}-${k}-`)}</Fragment>)}</p>;
    }
  });
}

export default function Markdown({ text }) {
  return <div className="md"><Blocks blocks={parse(text)} /></div>;
}
