'use strict';
// Minimal Word (.docx) writer: headings, paragraphs, bullets, key/value blocks and tables.
const { writeZip } = require('./zip');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex = (c) => String(c || '').replace('#', '');

function run(r) {
  const o = typeof r === 'string' ? { text: r } : r;
  const props = [
    o.bold && '<w:b/>', o.italic && '<w:i/>', o.color && `<w:color w:val="${hex(o.color)}"/>`,
    o.size && `<w:sz w:val="${Math.round(o.size * 2)}"/>`, o.mono && '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>',
  ].filter(Boolean).join('');
  return String(o.text ?? '').split('\n').map((line, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(line)}</w:t></w:r>`).join('');
}

function para(content, { style, align, spacingAfter, keepNext } = {}) {
  const runs = (Array.isArray(content) ? content : [content]).map(run).join('');
  const pPr = [style && `<w:pStyle w:val="${style}"/>`, keepNext && '<w:keepNext/>', spacingAfter != null && `<w:spacing w:after="${spacingAfter}"/>`, align && `<w:jc w:val="${align}"/>`].filter(Boolean).join('');
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${runs}</w:p>`;
}

function cell(content, { width, fill, bold, color, header } = {}) {
  const tcPr = [width && `<w:tcW w:w="${width}" w:type="dxa"/>`, fill && `<w:shd w:val="clear" w:color="auto" w:fill="${hex(fill)}"/>`].filter(Boolean).join('');
  const runs = typeof content === 'object' && content !== null && !Array.isArray(content) ? [content] : [{ text: content, bold: bold || header, color: color || (header ? 'FFFFFF' : undefined), size: 9.5 }];
  return `<w:tc>${tcPr ? `<w:tcPr>${tcPr}</w:tcPr>` : ''}${para(runs, { spacingAfter: 0 })}</w:tc>`;
}

const EMU = 9525; // per pixel at 96 dpi
function drawing(rid, n, wPx, hPx) {
  const cx = wPx * EMU;
  const cy = hPx * EMU;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Chart ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="chart${n}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function create({ title, subtitle, author = 'Stratos', card } = {}) {
  const body = [];
  const images = [];
  const addImage = (png) => { images.push(png); return { rid: `rIdImg${images.length}`, n: images.length }; };
  const api = {
    /** Inline PNG image (Buffer) at the given pixel size. */
    image(png, wPx = 150, hPx = 150, align = 'left') {
      const { rid, n } = addImage(png);
      body.push(`<w:p><w:pPr><w:jc w:val="${align}"/></w:pPr>${drawing(rid, n, wPx, hPx)}</w:p>`);
      return api;
    },
    /** Summary card: donut chart on the left, headline + key figures on the right. */
    card(c) {
      if (!c) return api;
      const { donut } = require('./png');
      const png = donut({ value: c.score ?? 0, segments: c.segments, color: c.color, text: c.text });
      const { rid, n } = addImage(png);
      const side = [
        para({ text: c.headline || '', bold: true, size: 13, color: '1F2A44' }, { spacingAfter: 60 }),
        c.scoreLabel ? para({ text: `${c.score}% ${c.scoreLabel}`, color: hex(c.color || '2F4DB8'), bold: true, size: 11 }, { spacingAfter: 80 }) : '',
        ...(c.segments || []).filter((s) => s.value > 0).map((s) => para([{ text: '■ ', color: hex(s.color), size: 11 }, { text: `${s.label}: `, size: 10 }, { text: String(s.value), bold: true, size: 10 }], { spacingAfter: 20 })),
        ...(c.stats || []).map(([k, v]) => para([{ text: `${k}: `, color: '5B6475', size: 10 }, { text: String(v), bold: true, size: 10 }], { spacingAfter: 20 })),
      ].join('');
      const none = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
      body.push(`<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/>${none}<w:shd w:val="clear" w:color="auto" w:fill="F5F7FB"/></w:tblPr><w:tblGrid><w:gridCol w:w="2700"/><w:gridCol w:w="6300"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="2700" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F5F7FB"/><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:before="120" w:after="120"/><w:jc w:val="center"/></w:pPr>${drawing(rid, n, 150, 150)}</w:p></w:tc><w:tc><w:tcPr><w:tcW w:w="6300" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F5F7FB"/><w:vAlign w:val="center"/></w:tcPr>${side || para('')}</w:tc></w:tr></w:tbl>`, para('', { spacingAfter: 120 }));
      return api;
    },
    title(text, sub) {
      body.push(para({ text, bold: true, size: 24, color: '1F2A44' }, { style: 'Title' }));
      if (sub) body.push(para({ text: sub, color: '5B6475', size: 11 }, { spacingAfter: 240 }));
      return api;
    },
    heading(text, level = 1) { body.push(para(text, { style: `Heading${level}`, keepNext: true })); return api; },
    paragraph(content, opts) { body.push(para(content, opts)); return api; },
    bullets(items) { for (const it of items) body.push(para(it, { style: 'ListBullet' })); return api; },
    kv(pairs) {
      const rows = pairs.map(([k, v]) => `<w:tr>${cell(k, { width: 2600, fill: 'F3F5F9', bold: true })}${cell(v, { width: 6400 })}</w:tr>`).join('');
      body.push(`<w:tbl><w:tblPr><w:tblStyle w:val="HubTable"/><w:tblW w:w="9000" w:type="dxa"/></w:tblPr>${rows}</w:tbl>`, para('', { spacingAfter: 120 }));
      return api;
    },
    /** columns: [{ label, width?, get(row), fill?(row), color?(row) }] */
    table(columns, rows, { headerFill = '2F4DB8' } = {}) {
      const total = 9000;
      const widths = columns.map((c) => c.width || Math.floor(total / columns.length));
      const head = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${columns.map((c, i) => cell(c.label, { width: widths[i], fill: headerFill, header: true })).join('')}</w:tr>`;
      const bodyRows = rows.map((r, ri) => `<w:tr>${columns.map((c, i) => cell(c.get(r), {
        width: widths[i], fill: (c.fill && c.fill(r)) || (ri % 2 ? 'F8F9FB' : undefined), color: c.color && c.color(r), bold: c.bold && c.bold(r),
      })).join('')}</w:tr>`).join('');
      body.push(`<w:tbl><w:tblPr><w:tblStyle w:val="HubTable"/><w:tblW w:w="${total}" w:type="dxa"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${head}${bodyRows}</w:tbl>`, para('', { spacingAfter: 120 }));
      return api;
    },
    pageBreak() { body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>'); return api; },
    toBuffer() {
      const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
      const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
      return writeZip([
        { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>' },
        { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' },
        { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${images.map((_, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.png"/>`).join('')}</Relationships>` },
        ...images.map((png, i) => ({ name: `word/media/image${i + 1}.png`, data: png })),
        { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:subject>${esc(subtitle)}</dc:subject><dc:creator>${esc(author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>` },
        { name: 'word/styles.xml', data: STYLES },
        { name: 'word/numbering.xml', data: NUMBERING },
        { name: 'word/document.xml', data: document },
      ]);
    },
  };
  if (title) api.title(title, subtitle);
  if (card) api.card(card);
  return api;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:color w:val="1F2A37"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="48"/><w:color w:val="1F2A44"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="D3D8E2"/></w:pBdr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:color w:val="2F4DB8"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:keepNext/><w:spacing w:before="220" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="1F2A44"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListBullet"><w:name w:val="List Bullet"/><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="40"/></w:pPr></w:style>
<w:style w:type="table" w:styleId="HubTable"><w:name w:val="Hub Table"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="D3D8E2"/><w:left w:val="single" w:sz="4" w:color="D3D8E2"/><w:bottom w:val="single" w:sz="4" w:color="D3D8E2"/><w:right w:val="single" w:sz="4" w:color="D3D8E2"/><w:insideH w:val="single" w:sz="4" w:color="E4E7EC"/><w:insideV w:val="single" w:sz="4" w:color="E4E7EC"/></w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="260"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

module.exports = { create };
