// Turns a simple HTML element (the exam paper) into a real Word .docx file (right-to-left).
import { zip } from './zip.js?v=202612171303';

const xe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const cssFont = (v) => (v || '').split(',')[0].replace(/["']/g, '').trim();
function cssColor(v) {
  if (!v) return null;
  let m = v.match(/^#([0-9a-f]{6})$/i); if (m) return m[1].toUpperCase();
  m = v.match(/^#([0-9a-f]{3})$/i); if (m) return m[1].split('').map((c) => c + c).join('').toUpperCase();
  m = v.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); if (m) return [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('').toUpperCase();
  return null;
}
function cssSizePt(v) {
  if (!v) return null; const n = parseFloat(v); if (!n) return null;
  if (/pt$/.test(v)) return n; if (/px$/.test(v)) return n * 0.75; if (/em$/.test(v)) return null;
  return null;
}

export async function htmlToDocx(root, { fontSize = 14, font = 'Traditional Arabic', rtl = true } = {}) {
  const FONT = font || 'Traditional Arabic';
  const BIDI = rtl ? '<w:bidi/>' : '';
  const media = []; // {name, data, rid, ext}
  let ridN = 10, imgN = 1;
  const SZ = Math.round(fontSize * 2);

  function runProps(st) {
    const F = st.font || FONT;
    let p = `<w:rFonts w:ascii="${F}" w:hAnsi="${F}" w:cs="${F}"/>`;
    if (st.b) p += '<w:b/><w:bCs/>';
    if (st.i) p += '<w:i/><w:iCs/>';
    if (st.u) p += '<w:u w:val="single"/>';
    if (st.color) p += `<w:color w:val="${st.color}"/>`;
    const sz = st.size || SZ; p += `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`;
    if (st.sup) p += '<w:vertAlign w:val="superscript"/>';
    if (st.sub) p += '<w:vertAlign w:val="subscript"/>';
    if (rtl) p += '<w:rtl/>';
    return `<w:rPr>${p}</w:rPr>`;
  }
  const textRun = (t, st) => (t ? `<w:r>${runProps(st)}<w:t xml:space="preserve">${xe(t)}</w:t></w:r>` : '');

  async function imageRun(img) {
    const src = img.getAttribute('src') || '';
    const m = src.match(/^data:image\/(png|jpe?g|gif);base64,(.+)$/);
    if (!m) return '';
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const bin = atob(m[2]); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const rid = 'rId' + ridN++; const name = `image${imgN++}.${ext}`;
    media.push({ name, data: u, rid, ext });
    let w = img.naturalWidth || 200, h = img.naturalHeight || 100;
    const cssH = parseFloat(img.style.height);
    const cssW = parseFloat(img.style.width) || parseFloat(img.getAttribute('width')) || (cssH ? cssH * w / h : 0) || img.getBoundingClientRect().width || w;
    const scale = cssW / w; w = cssW; h = h * scale;
    const maxW = 620; if (w > maxW) { h = h * maxW / w; w = maxW; }
    const cx = Math.round(w * 9525), cy = Math.round(h * 9525);
    const id = imgN;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  async function inlineRuns(node, st) {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { out += textRun(n.nodeValue.replace(/\s+/g, ' '), st); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName.toLowerCase();
      if (n.classList.contains('no-docx')) continue;
      if (tag === 'br') { out += '<w:r><w:br/></w:r>'; continue; }
      if (tag === 'img') { out += await imageRun(n); continue; }
      if (n.classList.contains('blank')) {
        const len = n.classList.contains('b-s') ? 12 : n.classList.contains('b-l') ? 46 : n.classList.contains('b-xl') ? 80 : 24;
        out += textRun(' ' + '.'.repeat(len) + ' ', { size: 20, color: '808080' }); continue;
      }
      const s2 = { ...st };
      if (tag === 'b' || tag === 'strong' || n.classList.contains('b')) s2.b = true;
      if (tag === 'i' || tag === 'em') s2.i = true;
      if (tag === 'u') s2.u = true;
      if (tag === 'sup') s2.sup = true;
      if (tag === 'sub') s2.sub = true;
      if (n.classList.contains('marks')) s2.b = true;
      if (n.dataset && n.dataset.size) s2.size = Math.round(parseFloat(n.dataset.size) * 2);
      const css = n.style || {};
      if (css.fontFamily) s2.font = cssFont(css.fontFamily);
      const pt = cssSizePt(css.fontSize); if (pt) s2.size = Math.round(pt * 2);
      const col = cssColor(css.color); if (col) s2.color = col;
      if (css.fontWeight === 'bold' || +css.fontWeight >= 600) s2.b = true;
      if (css.fontStyle === 'italic') s2.i = true;
      if ((css.textDecoration || css.textDecorationLine || '').includes('underline')) s2.u = true;
      if (tag === 'font') { if (n.getAttribute('face')) s2.font = cssFont(n.getAttribute('face')); const c2 = cssColor(n.getAttribute('color')); if (c2) s2.color = c2; }
      out += await inlineRuns(n, s2);
    }
    return out;
  }

  const isBlock = (el) => ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'table', 'section', 'header', 'ol', 'ul', 'li'].includes(el.tagName.toLowerCase());

  function pPr(el, extra = '') {
    const cs = el.getAttribute('style') || '';
    let jc = null; // default: start of the line (right in Arabic), no stretched letters
    // in right-to-left paragraphs Word reads "left" as the right edge, and the other way round
    const map = (a) => (rtl ? { right: 'left', left: 'right', center: 'center', justify: 'both', start: 'left', end: 'right' } : { right: 'right', left: 'left', center: 'center', justify: 'both', start: 'left', end: 'right' })[a];
    const al = (el.dataset && el.dataset.align) || (el.style && el.style.textAlign) || '';
    if (al && map(al)) jc = map(al);
    else if (el.classList.contains('c') || (el.closest && el.closest('.phead')) || /text-align:\s*center/.test(cs) || el.getAttribute('align') === 'center') jc = 'center';
    const spacing = el.classList.contains('tight') ? '<w:spacing w:before="0" w:after="0"/>' : '<w:spacing w:before="40" w:after="80" w:line="276" w:lineRule="auto"/>';
    const ind = el.dataset && el.dataset.indent ? `<w:ind w:right="${Math.round(parseFloat(el.dataset.indent) * 567)}"/>` : '';
    return `<w:pPr>${BIDI}${spacing}${ind}${jc ? `<w:jc w:val="${jc}"/>` : ''}${extra}</w:pPr>`;
  }

  async function blocks(el, st) {
    let out = '';
    let inlineBuf = [];
    const flushInline = async () => {
      if (!inlineBuf.length) return;
      const tmp = document.createElement('p'); inlineBuf.forEach((n) => tmp.appendChild(n.cloneNode(true)));
      if (tmp.textContent.trim() || tmp.querySelector('img')) out += `<w:p>${pPr(el)}${await inlineRuns(tmp, st)}</w:p>`;
      inlineBuf = [];
    };
    for (const n of el.childNodes) {
      if (n.nodeType === 1 && n.classList.contains('no-docx')) continue;
      if (n.nodeType === 1 && isBlock(n)) {
        await flushInline();
        const tag = n.tagName.toLowerCase();
        const s2 = { ...st }; if (/^h[1-4]$/.test(tag)) { s2.b = true; s2.size = tag === 'h1' ? SZ + 8 : SZ + 2; }
        if (n.classList.contains('lines')) {
          const k = parseInt(n.dataset.n || '0', 10);
          // full-width dotted answer lines, all the same
          const bd = '<w:pBdr><w:bottom w:val="dotted" w:sz="8" w:space="1" w:color="808080"/><w:between w:val="dotted" w:sz="8" w:space="1" w:color="808080"/></w:pBdr>';
          for (let i = 0; i < k; i++) out += `<w:p><w:pPr>${BIDI}${bd}<w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="exact"/></w:pPr></w:p>`;
        } else if (tag === 'table') out += await table(n, s2);
        else if (tag === 'p' || /^h[1-4]$/.test(tag) || (tag === 'div' && ![...n.children].some(isBlock))) {
          const pageBreak = n.classList.contains('page-break') ? '<w:pageBreakBefore/>' : '';
          const keep = n.classList.contains('keep') ? '<w:keepNext/>' : '';
          out += `<w:p>${pPr(n, pageBreak + keep)}${await inlineRuns(n, s2)}</w:p>`;
        } else out += await blocks(n, s2);
      } else if (n.nodeType === 1 || (n.nodeType === 3 && n.nodeValue.trim())) inlineBuf.push(n);
    }
    await flushInline();
    return out;
  }

  async function table(tbl, st) {
    const rows = [...tbl.rows];
    // grid with rowspans
    const grid = []; let maxCols = 0;
    rows.forEach((tr, r) => {
      grid[r] = grid[r] || []; let c = 0;
      for (const td of tr.cells) {
        while (grid[r][c]) c++;
        const cs = td.colSpan || 1, rs = td.rowSpan || 1;
        for (let i = 0; i < rs; i++) { grid[r + i] = grid[r + i] || []; for (let j = 0; j < cs; j++) grid[r + i][c + j] = { td, start: i === 0 && j === 0, first: j === 0, cs, rs, cont: i > 0 }; }
        c += cs;
      }
      maxCols = Math.max(maxCols, grid[r].length);
    });
    const borderless = tbl.classList.contains('plain');
    const bd = borderless ? 'nil' : 'single';
    const total = 9600; const colW = Math.floor(total / Math.max(1, maxCols));
    const cols = [...tbl.querySelectorAll(':scope > colgroup > col')].map((c) => parseFloat(c.style.width) || 0);
    const widths = cols.length === maxCols && cols.every((x) => x > 0) ? cols.map((pc) => Math.round(total * pc / 100)) : Array(maxCols).fill(colW);
    const spanW = (c, n) => widths.slice(c, c + n).reduce((a, b) => a + b, 0);
    let x = `<w:tbl><w:tblPr>${rtl ? '<w:bidiVisual/>' : ''}<w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="${bd}" w:sz="6"/><w:left w:val="${bd}" w:sz="6"/><w:bottom w:val="${bd}" w:sz="6"/><w:right w:val="${bd}" w:sz="6"/><w:insideH w:val="${bd}" w:sz="6"/><w:insideV w:val="${bd}" w:sz="6"/></w:tblBorders>${cols.length ? '<w:tblLayout w:type="fixed"/>' : '<w:tblLayout w:type="autofit"/>'}<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>`;
    for (let i = 0; i < maxCols; i++) x += `<w:gridCol w:w="${widths[i]}"/>`;
    x += '</w:tblGrid>';
    for (let r = 0; r < grid.length; r++) {
      x += '<w:tr>';
      for (let c = 0; c < maxCols; c++) {
        const g = grid[r][c];
        if (!g) { x += `<w:tc><w:tcPr><w:tcW w:w="${widths[c]}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`; continue; }
        if (!g.first) continue;
        let pr = `<w:tcW w:w="${spanW(c, g.cs)}" w:type="dxa"/>`;
        if (g.cs > 1) pr += `<w:gridSpan w:val="${g.cs}"/>`;
        if (g.rs > 1) pr += g.cont ? '<w:vMerge/>' : '<w:vMerge w:val="restart"/>';
        const shade = g.td.tagName === 'TH' || g.td.classList.contains('shade') ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F2"/>' : '';
        pr += shade + '<w:vAlign w:val="center"/>';
        let inner = g.cont ? '' : await blocks(g.td, { ...st, b: st.b || g.td.tagName === 'TH', size: st.size || (tbl.classList.contains('phead') ? Math.round(SZ * (g.td.classList.contains('lbl') ? 0.68 : 0.8)) : undefined) });
        if (!inner.includes('<w:p')) inner += `<w:p>${pPr(g.td)}</w:p>`;
        x += `<w:tc><w:tcPr>${pr}</w:tcPr>${inner}</w:tc>`;
      }
      x += '</w:tr>';
    }
    x += `</w:tbl><w:p><w:pPr>${BIDI}<w:spacing w:before="0" w:after="0"/></w:pPr></w:p>`;
    return x;
  }

  const body = await blocks(root, {});
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850" w:header="400" w:footer="400" w:gutter="0"/>${BIDI}</w:sectPr></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}" w:eastAsia="${FONT}"/><w:sz w:val="${SZ}"/><w:szCs w:val="${SZ}"/><w:lang w:val="ar-SA" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>${BIDI}</w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr>${BIDI}</w:pPr></w:style></w:styles>`;
  let rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;
  for (const m of media) rels += `<Relationship Id="${m.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`;
  rels += '</Relationships>';
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const root_rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const blob = await zip([
    { name: '[Content_Types].xml', data: ct },
    { name: '_rels/.rels', data: root_rels },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/_rels/document.xml.rels', data: rels },
    ...media.map((m) => ({ name: 'word/media/' + m.name, data: m.data })),
  ]);
  return new Blob([blob], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
