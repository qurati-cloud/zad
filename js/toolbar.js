import { TABLE_ACTIONS, tableAction } from './table-ops.js?v=202612171450';
// Word-like formatting bar for the exam paper. The selection is kept while choosing a font, size or colour.

export const FONTS = [
  { name: 'Traditional Arabic', css: "'Traditional Arabic', 'Amiri', serif", note: 'من خطوط الجهاز' },
  { name: 'Simplified Arabic', css: "'Simplified Arabic', 'Noto Naskh Arabic', serif", note: 'من خطوط الجهاز' },
  { name: 'Sakkal Majalla', css: "'Sakkal Majalla', 'Amiri', serif", note: 'من خطوط الجهاز' },
  { name: 'Arabic Typesetting', css: "'Arabic Typesetting', 'Scheherazade New', serif", note: 'من خطوط الجهاز' },
  { name: 'Amiri', css: "'Amiri', serif", web: 'Amiri:ital,wght@0,400;0,700;1,400' },
  { name: 'Noto Naskh Arabic', css: "'Noto Naskh Arabic', serif", web: 'Noto+Naskh+Arabic:wght@400;700' },
  { name: 'Scheherazade New', css: "'Scheherazade New', serif", web: 'Scheherazade+New:wght@400;700' },
  { name: 'Lateef', css: "'Lateef', serif", web: 'Lateef:wght@400;700' },
  { name: 'Markazi Text', css: "'Markazi Text', serif", web: 'Markazi+Text:wght@400;700' },
  { name: 'Cairo', css: "'Cairo', sans-serif", web: 'Cairo:wght@400;700' },
  { name: 'Tajawal', css: "'Tajawal', sans-serif", web: 'Tajawal:wght@400;700' },
  { name: 'Almarai', css: "'Almarai', sans-serif", web: 'Almarai:wght@400;700' },
  { name: 'IBM Plex Sans Arabic', css: "'IBM Plex Sans Arabic', sans-serif", web: 'IBM+Plex+Sans+Arabic:wght@400;700' },
  { name: 'Noto Kufi Arabic', css: "'Noto Kufi Arabic', sans-serif", web: 'Noto+Kufi+Arabic:wght@400;700' },
  { name: 'Reem Kufi', css: "'Reem Kufi', sans-serif", web: 'Reem+Kufi:wght@400;700' },
  { name: 'El Messiri', css: "'El Messiri', sans-serif", web: 'El+Messiri:wght@400;700' },
  { name: 'Aref Ruqaa', css: "'Aref Ruqaa', serif", web: 'Aref+Ruqaa:wght@400;700' },
  { name: 'Droid Arabic Naskh', css: "'Droid Arabic Naskh', serif", local: true },
  { name: 'Droid Sans Arabic', css: "'Droid Sans Arabic', sans-serif", local: true },
  { name: 'Ferdaos', css: "'Ferdaos', serif", local: true },
  { name: 'Hayah', css: "'Hayah', serif", local: true },
  { name: 'Muslimah', css: "'Muslimah', serif", local: true },
  { name: 'AlRai Media', css: "'AlRai Media', sans-serif", local: true },
  { name: 'Arial', css: 'Arial, sans-serif' },
  { name: 'Times New Roman', css: "'Times New Roman', serif" },
];
export const SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36];
const COLORS = ['#000000', '#444444', '#7f7f7f', '#0f4d2f', '#16653f', '#1f7a3e', '#c49a2c', '#b8860b', '#b3261e', '#c0392b', '#e67e22', '#1f4e79', '#2b5797', '#2e86c1', '#6c3483', '#8e44ad'];
export const fontCss = (name) => (FONTS.find((f) => f.name === name) || { css: `'${name}', serif` }).css;

let fontsLoaded = false;
export function loadWebFonts() {
  if (fontsLoaded) return; fontsLoaded = true;
  const fam = FONTS.filter((f) => f.web).map((f) => 'family=' + f.web).join('&');
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?${fam}&display=swap`;
  document.head.appendChild(l);
  const l2 = document.createElement('link'); l2.rel = 'stylesheet'; l2.href = new URL('../fonts/fonts.css', import.meta.url).href;
  document.head.appendChild(l2);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// root: the paper element; editable areas inside it carry [data-r]
// opts: { getStyle(), setStyle(patch), onChange(el) }
export function makeToolbar(root, opts) {
  let range = null; // last selection inside the paper
  const inPaper = (n) => n && root.contains(n.nodeType === 1 ? n : n.parentNode) && (n.nodeType === 1 ? n : n.parentNode).closest('[data-r]');
  const onSel = () => {
    const s = document.getSelection();
    if (s.rangeCount && inPaper(s.anchorNode)) { range = s.getRangeAt(0).cloneRange(); refresh(); }
  };
  document.addEventListener('selectionchange', onSel);

  const st = opts.getStyle();
  const bar = document.createElement('div');
  bar.className = 'wbar';
  bar.innerHTML = `
    <div class="wgroup"><div class="dd font" title="نوع الخط"><button class="ddb"><span class="v"></span><i>▾</i></button></div>
      <div class="dd size" title="حجم الخط"><button class="ddb"><span class="v"></span><i>▾</i></button></div>
      <button class="wb grow" title="تكبير الخط">A+</button><button class="wb shrink" title="تصغير الخط">A-</button></div>
    <div class="wgroup"><button class="wb" data-cmd="bold" title="عريض"><b>B</b></button><button class="wb" data-cmd="italic" title="مائل"><i>I</i></button><button class="wb" data-cmd="underline" title="تحته خط"><u>U</u></button>
      <div class="dd color" title="لون النص"><button class="ddb"><span class="cA">A</span><span class="cbar"></span><i>▾</i></button></div>
      <div class="dd hil" title="لون التظليل"><button class="ddb"><span class="hlA">ab</span><span class="cbar hl"></span><i>▾</i></button></div></div>
    <div class="wgroup"><button class="wb al" data-al="right" title="محاذاة لليمين">${alIcon('right')}</button><button class="wb al" data-al="center" title="توسيط">${alIcon('center')}</button><button class="wb al" data-al="left" title="محاذاة لليسار">${alIcon('left')}</button><button class="wb al" data-al="justify" title="ضبط">${alIcon('justify')}</button></div>
    <div class="wgroup"><div class="dd tbl" title="أدوات الجدول"><button class="ddb"><span>جدول</span><i>▾</i></button></div></div>
    <div class="wgroup"><button class="wb blankb" title="إدراج فراغ للإجابة (اضغط على الفراغ لتغيير طوله)">⋯⋯</button></div>
    <div class="wgroup"><button class="wb dir" data-dir="rtl" title="الورقة من اليمين إلى اليسار">¶◂</button><button class="wb dir" data-dir="ltr" title="الورقة من اليسار إلى اليمين">▸¶</button></div>
    <div class="wgroup"><button class="wb" data-cmd="undo" title="تراجع">↶</button><button class="wb" data-cmd="redo" title="إعادة">↷</button><button class="wb" data-cmd="removeFormat" title="مسح التنسيق">⌫</button></div>
    <div class="whint">ظلّل نصًا ثم اختر، أو اختر دون تظليل ليتغيّر خط الورقة كلها.</div>`;

  // nothing in the bar takes the focus away from the paper, so the selection stays
  bar.addEventListener('mousedown', (e) => { if (!e.target.closest('input')) e.preventDefault(); });
  bar.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && !e.target.closest('input')) e.preventDefault(); });

  const editableOf = () => range && (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentNode).closest('[data-r]');
  const hasSel = () => range && !range.collapsed && root.contains(range.commonAncestorContainer);
  function restore() {
    if (!range) return false;
    const ed = editableOf(); if (!ed) return false;
    ed.focus({ preventScroll: true });
    const s = document.getSelection(); s.removeAllRanges(); s.addRange(range);
    return true;
  }
  const changed = () => { const ed = editableOf(); if (ed) opts.onChange(ed); };
  function exec(cmd, val = null) {
    if (!restore()) return false;
    document.execCommand('styleWithCSS', false, true);
    document.execCommand(cmd, false, val);
    const s = document.getSelection(); if (s.rangeCount) range = s.getRangeAt(0).cloneRange();
    changed(); return true;
  }
  function setSizeOnSelection(pt) {
    if (!exec('fontSize', '7')) return;
    const ed = editableOf();
    ed.querySelectorAll('font[size="7"]').forEach((f) => { f.removeAttribute('size'); f.style.fontSize = pt + 'pt'; });
    ed.querySelectorAll('span').forEach((s) => { if (s.style.fontSize === 'xxx-large' || s.style.fontSize === '-webkit-xxx-large') s.style.fontSize = pt + 'pt'; });
    changed();
  }
  function currentSize() {
    if (hasSel()) {
      const el = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentNode;
      return Math.round(parseFloat(getComputedStyle(el).fontSize) * 0.75);
    }
    return opts.getStyle().size;
  }

  // dropdowns
  function dropdown(sel, build) {
    const dd = bar.querySelector(sel);
    dd.querySelector('.ddb').addEventListener('click', () => {
      const open = bar.querySelector('.ddm'); if (open) { open.remove(); if (open.dataset.for === sel) return; }
      const m = document.createElement('div'); m.className = 'ddm'; m.dataset.for = sel; build(m); dd.appendChild(m);
      setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!dd.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
    });
  }
  dropdown('.font', (m) => {
    m.classList.add('fonts');
    m.innerHTML = FONTS.map((f) => `<button data-f="${esc(f.name)}" style="font-family:${esc(f.css)}">${esc(f.name)}<small>${f.note ? f.note : 'نص عربي'}</small></button>`).join('');
    m.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const name = b.dataset.f; m.remove();
      if (hasSel()) exec('fontName', fontCss(name)); else opts.setStyle({ font: name });
      refresh();
    }));
  });
  dropdown('.size', (m) => {
    m.innerHTML = SIZES.map((s) => `<button data-s="${s}">${s}</button>`).join('');
    m.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const pt = +b.dataset.s; m.remove();
      if (hasSel()) setSizeOnSelection(pt); else opts.setStyle({ size: pt });
      refresh();
    }));
  });
  const palette = (m, apply, none) => {
    m.classList.add('pal');
    m.innerHTML = COLORS.map((c) => `<button style="background:${c}" data-c="${c}"></button>`).join('') + `<button class="nocolor" data-c="">${none}</button>`;
    m.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { m.remove(); apply(b.dataset.c); }));
  };
  dropdown('.color', (m) => palette(m, (c) => {
    if (hasSel()) { exec('foreColor', c || '#000000'); bar.querySelector('.cbar').style.background = c || '#000'; }
    else opts.setStyle({ color: c || '' });
  }, 'تلقائي'));
  dropdown('.hil', (m) => palette(m, (c) => { if (hasSel()) exec('hiliteColor', c || 'transparent'); else toast('ظلّل النص أولًا'); }, 'بلا تظليل'));

  const step = (dir) => {
    const cur = currentSize(); const i = SIZES.findIndex((s) => s >= cur);
    const next = dir > 0 ? SIZES[Math.min(SIZES.length - 1, (SIZES[i] === cur ? i + 1 : i))] : SIZES[Math.max(0, (i < 0 ? SIZES.length : i) - 1)];
    if (hasSel()) setSizeOnSelection(next); else opts.setStyle({ size: next });
    refresh();
  };
  bar.querySelector('.grow').addEventListener('click', () => step(1));
  bar.querySelector('.shrink').addEventListener('click', () => step(-1));
  bar.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => {
    if (!exec(b.dataset.cmd)) toast('ضع المؤشر داخل الورقة أولًا');
  }));
  bar.querySelectorAll('.al').forEach((b) => b.addEventListener('click', () => {
    const cmd = { right: 'justifyRight', center: 'justifyCenter', left: 'justifyLeft', justify: 'justifyFull' }[b.dataset.al];
    if (!exec(cmd)) toast('ضع المؤشر في الفقرة التي تريد محاذاتها');
  }));
  dropdown('.tbl', (m) => {
    m.classList.add('tblm');
    m.innerHTML = '<div class="ddh">ضع المؤشر في خلية من الجدول ثم اختر:</div>' + TABLE_ACTIONS.map(([k, l]) => `<button data-a="${k}">${l}</button>`).join('') + '<hr><button data-a="insert">إدراج جدول جديد هنا</button>';
    m.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      m.remove();
      const ed = editableOf();
      if (b.dataset.a === 'insert') {
        if (!ed) return toast('ضع المؤشر حيث تريد الجدول');
        let h = '<table><tbody>'; for (let r = 0; r < 2; r++) { h += '<tr>'; for (let c = 0; c < 3; c++) h += '<td>&nbsp;</td>'; h += '</tr>'; } h += '</tbody></table><p><br></p>';
        exec('insertHTML', h); return;
      }
      const el = range && (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentNode);
      const td = el && el.closest('td,th');
      if (!td || !root.contains(td)) return toast('ضع المؤشر داخل خلية من الجدول أولًا');
      const r = tableAction(b.dataset.a, td);
      if (r !== 'ok') return toast(r === 'no' ? 'تعذّر ذلك هنا' : r);
      if (ed) opts.onChange(ed);
    }));
  });
  bar.querySelector('.blankb').addEventListener('click', () => {
    if (!exec('insertHTML', '<span class="blank b-m" contenteditable="false">&nbsp;</span>&nbsp;')) toast('ضع المؤشر حيث تريد الفراغ');
  });
  bar.querySelectorAll('.dir').forEach((b) => b.addEventListener('click', () => { opts.setStyle({ dir: b.dataset.dir }); refresh(); }));

  function toast(msg) { if (opts.toast) opts.toast(msg); }
  function refresh() {
    const s = opts.getStyle();
    let fontName = s.font;
    if (hasSel()) {
      const el = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentNode;
      const ff = getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, '').trim();
      fontName = ff || fontName;
    }
    bar.querySelector('.font .v').textContent = fontName;
    bar.querySelector('.font .v').style.fontFamily = fontCss(fontName);
    bar.querySelector('.size .v').textContent = currentSize();
    bar.querySelectorAll('.dir').forEach((b) => b.classList.toggle('on', b.dataset.dir === (s.dir || 'rtl')));
    if (!hasSel() && s.color) bar.querySelector('.cbar').style.background = s.color;
  }
  refresh();
  bar.destroy = () => document.removeEventListener('selectionchange', onSel);
  bar.refresh = refresh;
  return bar;
}

function alIcon(a) {
  const L = { right: [[4, 20], [10, 20], [4, 20], [10, 20]], center: [[4, 20], [7, 17], [4, 20], [7, 17]], left: [[4, 20], [4, 14], [4, 20], [4, 14]], justify: [[4, 20], [4, 20], [4, 20], [4, 20]] }[a];
  return `<svg viewBox="0 0 24 24" width="18" height="18">${L.map(([x1, x2], i) => `<line x1="${x1}" x2="${x2}" y1="${5 + i * 4.5}" y2="${5 + i * 4.5}" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`).join('')}</svg>`;
}
