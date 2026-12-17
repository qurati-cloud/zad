// Reads the text of a PDF (made from Word, not a scan) and rebuilds Arabic lines and paragraphs.
let lib;
async function pdfjs() {
  if (!lib) {
    lib = await import('../vendor/pdfjs/pdf.mjs?v=202612171233');
    lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', import.meta.url).href;
  }
  return lib;
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const MARK = /[\u064B-\u065F\u0670\u0610-\u061A\u06D6-\u06ED\uFE70-\uFE7F\uFC5E-\uFC63]/;
const isMark = (c) => MARK.test(c);

// pdf.js gives Arabic glyph runs in visual (left-to-right) order: put them back in reading order
function fixRun(str, dir) {
  const chars = Array.from(str);
  if (dir !== 'rtl' && !chars.some((c) => /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(c))) return str;
  const bases = chars.filter((c) => !isMark(c)).reverse();
  const marks = chars.filter(isMark);
  if (!bases.length) return marks.join('');
  const out = bases.map((b) => [b]);
  if (bases.length === 1) out[0].push(...marks);
  else marks.forEach((m, i) => out[Math.min(i, out.length - 1)].push(m));
  return fixDigits(out.map((a) => a.join('')).join(''));
}
const DIG = /[0-9٠-٩۰-۹]/;
// numbers keep left-to-right order inside Arabic text
function fixDigits(s) { return s.replace(/[0-9٠-٩۰-۹]+(?:[.,٫][0-9٠-٩۰-۹]+)*/g, (m) => Array.from(m).reverse().join('')); }
const isDigits = (s) => /^[0-9٠-٩۰-۹]+$/.test(s);
const mirror = (s) => (/[\u0600-\u06FF]/.test(s) ? s.replace(/[()\[\]{}<>«»]/g, (c) => ({ '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' })[c]) : s);
function clean(s) {
  return s.normalize('NFKC')
    .replace(/\s+([\u064B-\u065F\u0670])/g, '$1')
    .replace(/[\u200c-\u200f\u202a-\u202e\u0000-\u001F]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[ \t]+/g, ' ').trim();
}

export async function readPdf(arrayBuffer) {
  const pdf = await (await pdfjs()).getDocument({
    data: new Uint8Array(arrayBuffer),
    cMapUrl: new URL('../vendor/pdfjs/cmaps/', import.meta.url).href, cMapPacked: true,
    standardFontDataUrl: new URL('../vendor/pdfjs/standard_fonts/', import.meta.url).href,
  }).promise;
  const lines = [];
  let chars = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items = tc.items.filter((it) => it.str && it.str.trim() !== '' || (it.str === ' ')).map((it) => ({
      s: it.str, dir: it.dir, x: it.transform[4], y: it.transform[5], w: it.width, h: Math.abs(it.transform[3]) || it.height || 10,
    }));
    // drop the page number at the bottom
    const body = items.filter((it) => !(it.y < 70 && /^\s*\d+\s*$/.test(it.s)));
    chars += body.reduce((a, it) => a + it.s.length, 0);
    // group into lines by baseline
    body.sort((a, b) => b.y - a.y);
    const groups = [];
    for (const it of body) {
      const g = groups.find((g) => Math.abs(g.y - it.y) <= Math.max(2.5, it.h * 0.3));
      if (g) g.items.push(it); else groups.push({ y: it.y, items: [it] });
    }
    for (const g of groups) {
      g.items.sort((a, b) => (b.x + b.w) - (a.x + a.w));
      const h = Math.max(...g.items.map((i) => i.h));
      // split into cells where there is a large gap (tables, header boxes)
      const cells = [[]]; let prev = null;
      for (const it of g.items) {
        if (prev) {
          const gap = prev.x - (it.x + it.w);
          if (gap > h * 1.6) cells.push([]);
          else if (gap > h * 0.08 && !Array.from(it.s).every(isMark) && !Array.from(prev.s).every(isMark)) cells[cells.length - 1].push({ ...it, s: ' ', space: true });
        }
        cells[cells.length - 1].push(it); prev = it;
      }
      const texts = cells.map((c) => {
        // runs of separate digit glyphs come out reversed: put them back
        const parts = []; let run = [];
        const flush = () => { if (run.length) { parts.push(...run.reverse()); run = []; } };
        for (const it of c) { if (!it.space && isDigits(it.s.trim())) run.push(it.s.trim()); else { flush(); parts.push(it.space ? ' ' : fixRun(it.s, it.dir)); } }
        flush();
        return mirror(clean(parts.join('')));
      }).filter((t) => t !== '');
      if (!texts.length) continue;
      const left = Math.min(...g.items.map((i) => i.x)), right = Math.max(...g.items.map((i) => i.x + i.w));
      lines.push({ page: p, y: g.y, h, left, right, width: vp.width, cells: texts, text: texts.join(' ') });
    }
  }
  if (chars < 30) return { blocks: [], scanned: true };

  // rebuild blocks: header rows become a table, wrapped lines become one paragraph
  const blocks = [];
  const LABEL = /^(القسم|المادة|التاريخ|المدة|اسم المعلم|اسم الطالب|العلامة|هدف|الكتاب|الصف|المستوى)(?=\s|:|$)/;
  const minLeft = Math.min(...lines.map((l) => l.left));
  let headerRows = [];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (i < 12 && L.cells.length >= 2 && L.cells.some((c) => LABEL.test(c.replace(/[\u064B-\u065F\u0670\u0640]/g, '')))) { headerRows.push(L.cells.slice().reverse()); continue; }
    if (headerRows.length) { blocks.push(tableBlock(headerRows)); headerRows = []; }
    const prev = blocks[blocks.length - 1];
    const prevLine = lines[i - 1];
    const startsNew = /^\s*[\-–]?\s*[0-9٠-٩]{1,2}\s*[\-–.)]/.test(L.text) || /^(ال)?س[ّ]?ؤال/.test(L.text) || /^[.…_\s]{6,}$/.test(L.text) || L.cells.length > 2;
    const cont = prev && prev.type === 'p' && prevLine && prevLine.page === L.page && !startsNew && !/^[.…_\s]{6,}$/.test(prev.text)
      && prevLine.left - minLeft < 30 && (prevLine.y - L.y) < L.h * 2.3;
    const t = L.cells.length > 1 ? L.cells.join('    ') : L.text;
    if (cont) { prev.text += ' ' + t; prev.inner += ' ' + esc(t); prev.html = `<p>${prev.inner}</p>`; }
    else blocks.push({ type: 'p', text: t, inner: esc(t), html: `<p>${esc(t)}</p>`, num: null, lvl: null });
  }
  if (headerRows.length) blocks.push(tableBlock(headerRows));
  return { blocks, html: blocks.map((b) => b.html).join('\n'), scanned: false };
}

function tableBlock(rows) {
  return {
    type: 'table', rows,
    text: rows.map((r) => r.join(' | ')).join('\n'),
    html: '<table>' + rows.map((r) => '<tr>' + r.map((c) => `<td>${esc(c)}</td>`).join('') + '</tr>').join('') + '</table>',
  };
}
