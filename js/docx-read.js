// Reads a .docx file and turns it into simple, clean HTML blocks.
import { unzip } from './zip.js?v=202612171233';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const kids = (el, local) => Array.from(el ? el.childNodes : []).filter((n) => n.nodeType === 1 && (!local || n.localName === local));
const kid = (el, local) => kids(el, local)[0] || null;
const wattr = (el, name) => (el ? el.getAttributeNS(W, name) ?? el.getAttribute('w:' + name) : null);

const AR_ALPHA = 'أبتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('');
const AR_ABJAD = 'أبجدهوزحطيكلمنسعفصقرشتثخذضظغ'.split('');
const IND = '٠١٢٣٤٥٦٧٨٩';
function fmtNum(n, fmt) {
  switch (fmt) {
    case 'arabicAlpha': return AR_ALPHA[(n - 1) % AR_ALPHA.length];
    case 'arabicAbjad': return AR_ABJAD[(n - 1) % AR_ABJAD.length];
    case 'hindiNumbers': case 'arabicFullWidth': return String(n).replace(/\d/g, (d) => IND[d]);
    case 'lowerLetter': return String.fromCharCode(96 + ((n - 1) % 26) + 1);
    case 'upperLetter': return String.fromCharCode(64 + ((n - 1) % 26) + 1);
    case 'lowerRoman': case 'upperRoman': {
      const r = [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']];
      let s = '', x = n; for (const [v, t] of r) while (x >= v) { s += t; x -= v; }
      return fmt === 'upperRoman' ? s.toUpperCase() : s;
    }
    case 'bullet': return '•';
    case 'none': return '';
    default: return String(n);
  }
}

export async function readDocx(arrayBuffer) {
  const z = await unzip(arrayBuffer);
  const parser = new DOMParser();
  const xml = async (n) => { const t = await z.text(n); return t ? parser.parseFromString(t, 'application/xml') : null; };
  const doc = await xml('word/document.xml');
  if (!doc) throw new Error('not_docx');

  // relationships → images
  const rels = {};
  const relDoc = await xml('word/_rels/document.xml.rels');
  if (relDoc) for (const r of relDoc.getElementsByTagName('Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target');
  const imgCache = {};
  async function image(rid) {
    if (imgCache[rid] !== undefined) return imgCache[rid];
    let t = rels[rid]; if (!t) return (imgCache[rid] = null);
    t = t.replace(/^\//, ''); if (!t.startsWith('word/')) t = 'word/' + t;
    const b = await z.bytes(t); if (!b) return (imgCache[rid] = null);
    const ext = t.split('.').pop().toLowerCase();
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml' }[ext];
    if (!mime) return (imgCache[rid] = null);
    let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return (imgCache[rid] = { src: `data:${mime};base64,${btoa(s)}`, size: b.length });
  }

  // numbering
  const numDefs = {}, absDefs = {};
  const numDoc = await xml('word/numbering.xml');
  if (numDoc) {
    for (const a of numDoc.getElementsByTagNameNS(W, 'abstractNum')) {
      const lv = {};
      for (const l of kids(a, 'lvl')) {
        lv[wattr(l, 'ilvl')] = {
          fmt: wattr(kid(l, 'numFmt'), 'val') || 'decimal',
          text: wattr(kid(l, 'lvlText'), 'val') ?? '%1.',
          start: parseInt(wattr(kid(l, 'start'), 'val') || '1', 10),
        };
      }
      absDefs[wattr(a, 'abstractNumId')] = lv;
    }
    for (const n of numDoc.getElementsByTagNameNS(W, 'num')) {
      numDefs[wattr(n, 'numId')] = wattr(kid(n, 'abstractNumId'), 'val');
    }
  }
  const counters = {};
  function numberLabel(numId, ilvl) {
    const abs = numDefs[numId]; const lv = abs != null ? absDefs[abs] : null;
    if (!lv || !lv[ilvl]) return null;
    const key = abs;
    const c = counters[key] || (counters[key] = {});
    for (const k of Object.keys(c)) if (+k > +ilvl) delete c[k];
    c[ilvl] = (c[ilvl] ?? (lv[ilvl].start - 1)) + 1;
    if (lv[ilvl].fmt === 'bullet') return '•';
    return lv[ilvl].text.replace(/%(\d)/g, (_, d) => {
      const l = String(+d - 1); const v = c[l] ?? lv[l]?.start ?? 1;
      return fmtNum(v, lv[l]?.fmt || 'decimal');
    });
  }

  // style-based numbering (paragraph style may carry numPr)
  const styleNum = {};
  const stDoc = await xml('word/styles.xml');
  if (stDoc) for (const s of stDoc.getElementsByTagNameNS(W, 'style')) {
    const np = kid(kid(s, 'pPr'), 'numPr');
    if (np) styleNum[wattr(s, 'styleId')] = { numId: wattr(kid(np, 'numId'), 'val'), ilvl: wattr(kid(np, 'ilvl'), 'val') || '0' };
  }

  async function runsHtml(p) {
    const out = [];
    async function walk(el) {
      for (const n of kids(el)) {
        const L = n.localName;
        if (L === 'r') out.push(await runHtml(n));
        else if (L === 'hyperlink' || L === 'smartTag' || L === 'ins' || L === 'fldSimple' || L === 'customXml') await walk(n);
        else if (L === 'sdt') await walk(kid(n, 'sdtContent'));
        else if (L === 'oMath' || L === 'oMathPara') out.push(esc(n.textContent));
      }
    }
    await walk(p);
    return out.join('');
  }

  async function runHtml(r) {
    const rp = kid(r, 'rPr');
    const on = (name) => { const e = kid(rp, name); return e && wattr(e, 'val') !== '0' && wattr(e, 'val') !== 'false' && wattr(e, 'val') !== 'none'; };
    let s = '';
    for (const n of kids(r)) {
      const L = n.localName;
      if (L === 't') s += esc(n.textContent);
      else if (L === 'tab') s += ' ';
      else if (L === 'br' || L === 'cr') s += '<br>';
      else if (L === 'noBreakHyphen') s += '-';
      else if (L === 'sym') s += '';
      else if (L === 'drawing' || L === 'pict' || L === 'object') {
        const blip = n.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'blip')[0];
        const vimg = n.getElementsByTagName('v:imagedata')[0];
        const rid = blip ? (blip.getAttributeNS(R, 'embed') || blip.getAttribute('r:embed')) : vimg ? (vimg.getAttributeNS(R, 'id') || vimg.getAttribute('r:id')) : null;
        const ext = n.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', 'extent')[0];
        const wpx = ext ? Math.round(parseInt(ext.getAttribute('cx'), 10) / 9525) : null;
        if (rid) { const im = await image(rid); if (im) s += `<img src="${im.src}" data-size="${im.size}"${wpx ? ` style="width:${wpx}px;max-width:100%"` : ''}>`; }
        // text boxes
        for (const tb of n.getElementsByTagNameNS(W, 'txbxContent')) s += ' ' + (await blocksHtml(tb)).map((b) => b.html).join(' ');
      } else if (L === 'AlternateContent') {
        const ch = kid(n, 'Choice'); if (ch) s += await runHtml(ch);
      }
    }
    if (!s) return '';
    if (on('b') || on('bCs')) s = `<b>${s}</b>`;
    if (on('i') || on('iCs')) s = `<i>${s}</i>`;
    if (on('u')) s = `<u>${s}</u>`;
    const va = wattr(kid(rp, 'vertAlign'), 'val');
    if (va === 'superscript') s = `<sup>${s}</sup>`; else if (va === 'subscript') s = `<sub>${s}</sub>`;
    return s;
  }

  async function paraBlock(p) {
    const pp = kid(p, 'pPr');
    let html = await runsHtml(p);
    html = html.replace(/<\/b><b>/g, '').replace(/<\/u><u>/g, '').replace(/<\/i><i>/g, '');
    const jc = wattr(kid(pp, 'jc'), 'val');
    let np = kid(pp, 'numPr');
    let numId = np ? wattr(kid(np, 'numId'), 'val') : null;
    let ilvl = np ? (wattr(kid(np, 'ilvl'), 'val') || '0') : null;
    if (!np) { const st = wattr(kid(pp, 'pStyle'), 'val'); if (st && styleNum[st]) ({ numId, ilvl } = styleNum[st]); }
    let num = null;
    if (numId && numId !== '0') num = numberLabel(numId, ilvl);
    const cls = jc === 'center' ? ' class="c"' : '';
    const numHtml = num ? `<span class="num">${esc(num)}</span> ` : '';
    const text = (num ? num + ' ' : '') + htmlText(html);
    return { type: 'p', html: `<p${cls}${num ? ` data-lvl="${ilvl}"` : ''}>${numHtml}${html}</p>`, inner: html, text, num, lvl: num ? +ilvl : null };
  }

  async function tableBlock(tbl) {
    const rows = kids(tbl, 'tr');
    const grid = []; // grid[r][c] = cell info
    const cellRows = [];
    for (let ri = 0; ri < rows.length; ri++) {
      let col = 0; const cells = [];
      for (const tc of kids(rows[ri], 'tc')) {
        const pr = kid(tc, 'tcPr');
        const span = parseInt(wattr(kid(pr, 'gridSpan'), 'val') || '1', 10);
        const vm = kid(pr, 'vMerge');
        const vmVal = vm ? (wattr(vm, 'val') || 'continue') : null;
        const inner = await blocksHtml(tc);
        const cell = { col, span, vm: vmVal, html: inner.map((b) => b.html).join(''), text: inner.map((b) => b.text).join(' ').trim(), rowspan: 1 };
        if (vmVal === 'continue') {
          for (let k = ri - 1; k >= 0; k--) { const up = (cellRows[k] || []).find((c) => c.col === col && !c.skip); if (up) { up.rowspan++; break; } }
          cell.skip = true;
        }
        cells.push(cell); col += span;
      }
      cellRows.push(cells);
    }
    let html = '<table>';
    for (const cells of cellRows) {
      html += '<tr>';
      for (const c of cells) if (!c.skip) html += `<td${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.rowspan > 1 ? ` rowspan="${c.rowspan}"` : ''}>${c.html}</td>`;
      html += '</tr>';
    }
    html += '</table>';
    const text = cellRows.map((r) => r.filter((c) => !c.skip).map((c) => c.text).join(' | ')).join('\n');
    return { type: 'table', html, text, rows: cellRows.map((r) => r.filter((c) => !c.skip).map((c) => c.text)) };
  }

  async function blocksHtml(container) {
    const out = [];
    for (const n of kids(container)) {
      const L = n.localName;
      if (L === 'p') out.push(await paraBlock(n));
      else if (L === 'tbl') out.push(await tableBlock(n));
      else if (L === 'sdt') out.push(...(await blocksHtml(kid(n, 'sdtContent'))));
      else if (L === 'customXml') out.push(...(await blocksHtml(n)));
    }
    return out;
  }

  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const blocks = await blocksHtml(body);
  return { blocks, html: blocks.map((b) => b.html).join('\n') };
}

export function htmlText(html) {
  return html.replace(/<br>/g, ' ').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
}
