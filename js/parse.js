// Turns docx blocks into exam info + separate questions.
import { norm, toLatinDigits, fingerprint } from './text.js?v=202612171219';

const LETTER = /[\u0621-\u063A\u0641-\u064Aa-zA-Z]/;
const LABELS = [
  ['dept', ['القسم', 'الصف', 'الشعبه', 'الفصل الدراسي']],
  ['level', ['المستوي', 'المرحله']],
  ['subject', ['الماده', 'المقرر الدراسي']],
  ['book', ['الكتاب', 'اسم الكتاب', 'المرجع']],
  ['date', ['التاريخ']],
  ['duration', ['المده', 'الوقت', 'الزمن', 'مده الامتحان']],
  ['total', ['العلامه القصوي', 'العلامه', 'الدرجه', 'مجموع العلامات', 'الدرجه الكليه', 'العلامه الكليه']],
  ['teacher', ['اسم المعلم', 'المعلم', 'اسم الاستاذ', 'الاستاذ', 'المدرس', 'اسم المدرس', 'اسم المعلمه', 'المعلمه']],
  ['scope', ['هدف الامتحان', 'المطلوب', 'المنهج', 'حدود الامتحان', 'مقرر الامتحان']],
  ['student', ['اسم الطالب', 'اسم الطالبه', 'الطالب']],
];
function labelKey(t) {
  const n = norm(t).replace(/[:：]/g, '').trim();
  if (!n || n.length > 22) return null;
  for (const [k, arr] of LABELS) if (arr.includes(n)) return k;
  return null;
}

export function isDotted(text) {
  const t = (text || '').replace(/\s/g, '');
  return t.length >= 3 && /^[.…_\-ـ·•。,،]+$/.test(t);
}

export function marksOf(text) {
  const t = text || '';
  let last = -1;
  for (let i = t.length - 1; i >= 0; i--) if (LETTER.test(t[i])) { last = i; break; }
  const tail = t.slice(last + 1);
  const open = tail.indexOf('(');
  if (open < 0) return null;
  const m = toLatinDigits(tail.slice(open)).match(/\d+(?:[.,]\d+)?/);
  return m ? parseFloat(m[0].replace(',', '.')) : null;
}

function textNodes(el) {
  const out = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) out.push(n);
  return out;
}
// remove characters [from, to) of the element's text, across text nodes
function cutText(el, from, to) {
  let pos = 0;
  for (const n of textNodes(el)) {
    const len = n.nodeValue.length, s = pos, e = pos + len;
    if (e > from && s < to) {
      const a = Math.max(0, from - s), b = Math.min(len, to - s);
      n.nodeValue = n.nodeValue.slice(0, a) + n.nodeValue.slice(b);
    }
    pos = e;
  }
}
function frag(html) { const d = document.createElement('div'); d.innerHTML = html; return d; }
function cleanEmpty(d) {
  for (const el of Array.from(d.querySelectorAll('b,u,i,sup,sub'))) if (!el.textContent && !el.querySelector('img')) el.remove();
  return d;
}
export function stripTrailingMarks(html) {
  const d = frag(html);
  const t = d.textContent;
  let last = -1;
  for (let i = t.length - 1; i >= 0; i--) if (LETTER.test(t[i])) { last = i; break; }
  const open = t.indexOf('(', last + 1);
  if (open >= 0 && /[0-9٠-٩]/.test(t.slice(open))) cutText(d, open, t.length);
  return cleanEmpty(d).innerHTML;
}
function stripLeading(html, re) {
  const d = frag(html);
  d.querySelectorAll('span.num').forEach((s) => s.remove());
  const t = d.textContent; const m = t.match(re);
  if (m) cutText(d, 0, m[0].length);
  return cleanEmpty(d).innerHTML;
}
const blank = (html) => !frag(html).textContent.replace(/[\s:：.\-–]/g, '') && !/<img|<table/.test(html);

// collapse long dot runs (answer space) into a short blank
function tidy(html) {
  return html.replace(/([.…_ـ]\s*){5,}/g, '<span class="blank">..........</span>').replace(/<p( [^>]*)?>\s*<\/p>/g, '');
}

const PART_WORDS = ['اولا', 'ثانيا', 'ثالثا', 'رابعا', 'خامسا', 'سادسا', 'سابعا', 'ثامنا', 'تاسعا', 'عاشرا'];
const isPart = (b) => b.type === 'p' && PART_WORDS.some((w) => norm(b.text).startsWith(w)) && /^[^:]{2,12}[:：]/.test(b.text.replace(/^\s+/, ''));
const isMainHeading = (b) => b.type === 'p' && /^(ال)?سو?ال\s+\S+/.test(norm(b.text)) && norm(b.text).length < 160;
const typedNum = /^\s*[\-–]?\s*[0-9٠-٩]{1,2}\s*[\-–.)]\s*/;
const isItem = (b) => b.type === 'p' && (b.num && b.num !== '•' || typedNum.test(b.text));

export function detectType(text, hasTable) {
  const t = ' ' + norm(text) + ' ';
  const has = (...w) => w.some((x) => t.includes(x));
  if (hasTable && has('املا الجدول', 'صنف', 'الجدول')) return 'جدول';
  if (has(' اختر', 'ضع دائره', 'الاجابه الصحيحه')) return 'اختيار من متعدد';
  if (has('صح', 'صواب') && has('خطا')) return 'صح وخطأ';
  if (has(' اعرب', 'اعراب ما تحته')) return 'إعراب';
  if (has('محفوظ', ' سمع')) return 'تسميع';
  if (has('رساله', 'اكتب موضوع', 'اكتب قصه', 'حوار', ' ارو', 'تعبير', 'فقره', ' الف ', ' الفي ')) return 'إنشاء';
  if (has('اضداد', 'ضد ', 'مرادف', 'معاني', 'معني')) return 'مفردات';
  if (has(' علل', 'عللي', 'لماذا')) return 'تعليل';
  if (has(' عرف', 'ما تعريف', 'عرفي')) return 'تعريف';
  if (has(' اكمل', 'املا الفراغ', 'املا الفراغات')) return 'إكمال';
  if (has(' حول', 'رد الفعل', ' رد ')) return 'تحويل';
  if (has('استخرج')) return 'استخراج';
  if (has('الفرق', ' قارن')) return 'مقارنة';
  if (has(' اشرح', 'وضح')) return 'شرح';
  if (has(' هات', ' مثل', 'اذكر مثال')) return 'أمثلة';
  return 'سؤال مباشر';
}
export const QTYPES = ['سؤال مباشر', 'تعريف', 'تعليل', 'شرح', 'مقارنة', 'إعراب', 'تحويل', 'استخراج', 'أمثلة', 'إكمال', 'اختيار من متعدد', 'صح وخطأ', 'جدول', 'مفردات', 'تسميع', 'إنشاء'];

export function parseExam(blocks, fileName = '') {
  const meta = { title: fileName.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() };
  let bs = blocks.slice();

  // 1) header table
  const hi = bs.slice(0, 6).findIndex((b) => b.type === 'table' && b.rows.some((r) => r.some((c) => labelKey(c))));
  if (hi >= 0) {
    for (const row of bs[hi].rows) {
      row.forEach((cell, i) => {
        const k = labelKey(cell); if (!k) return;
        const cand = [row[i - 1], row[i + 1]].find((v) => v != null && v.trim() && !labelKey(v));
        if (cand && !meta[k]) meta[k] = cand.trim();
      });
    }
    bs.splice(hi, 1);
  } else {
    // "المادة: صرف" style lines at the top
    for (const b of bs.slice(0, 8)) {
      if (b.type !== 'p') continue;
      for (const seg of b.text.split(/\s{2,}|\t|\|/)) {
        const m = seg.match(/^([^:：]{2,20})[:：]\s*(.+)$/);
        if (m) { const k = labelKey(m[1]); if (k && !meta[k]) meta[k] = m[2].trim(); }
      }
    }
  }
  if (meta.dept && !meta.level) {
    const m = meta.dept.match(/(المستو[ىي]|الصف|المرحلة)\s*.+$/);
    if (m) { meta.level = m[0].trim(); meta.dept = meta.dept.slice(0, m.index).replace(/[\s–\-،,]+$/, '').trim(); }
  }
  if (meta.total) { const n = toLatinDigits(meta.total).match(/\d+/); meta.total_n = n ? +n[0] : null; }

  // 2) drop answer lines and empties
  bs = bs.filter((b) => b.type === 'table' || (!isDotted(b.text) && !blank(b.html)));

  // 3) main questions
  let mainIdx = bs.map((b, i) => (isMainHeading(b) ? i : -1)).filter((i) => i >= 0);
  let mode = 'heading';
  if (!mainIdx.length) {
    mode = 'numbered';
    mainIdx = bs.map((b, i) => (b.type === 'p' && (b.lvl === 0 || b.lvl == null) && isItem(b) && marksOf(b.text) != null ? i : -1)).filter((i) => i >= 0);
  }
  const preamble = bs.slice(0, mainIdx[0] ?? bs.length);
  const questions = [];
  mainIdx.forEach((start, gi) => {
    const end = mainIdx[gi + 1] ?? bs.length;
    const head = bs[start];
    const body = bs.slice(start + 1, end);
    const headMarks = marksOf(head.text);
    let headHtml = stripTrailingMarks(head.html);
    headHtml = mode === 'heading'
      ? stripLeading(headHtml, /^\s*\S*\s+[^\s:：]+(\s+عشر)?\s*[:：\-–]?\s*/)
      : stripLeading(headHtml, typedNum);
    const intro = blank(headHtml) ? [] : [headHtml];
    const group = { label: gi, marks: headMarks };

    const parts = body.map((b, i) => (isPart(b) ? i : -1)).filter((i) => i >= 0);
    const items = body.map((b, i) => (isItem(b) && marksOf(b.text) != null ? i : -1)).filter((i) => i >= 0);
    const push = (stemList, bodyList, marks) => {
      const bodyHtml = tidy(bodyList.join(''));
      const stemHtml = tidy(stemList.join(''));
      const bodyText = frag(bodyHtml).textContent, stemText = frag(stemHtml).textContent;
      const plain = stemText + ' ' + bodyText;
      let qtype = detectType(bodyText, /<table/.test(bodyHtml));
      if (qtype === 'سؤال مباشر' && stemText) qtype = detectType(plain, /<table/.test(bodyHtml));
      questions.push({
        stem_html: stemHtml || null, body_html: bodyHtml, marks: marks ?? null,
        qtype, group_label: gi, text: plain, fingerprint: fingerprint(frag(bodyHtml).textContent + ' ' + frag(stemHtml).textContent),
      });
    };
    if (parts.length) {
      const stem = intro.concat(body.slice(0, parts[0]).map((b) => b.html));
      parts.forEach((p, pi) => {
        const seg = body.slice(p, parts[pi + 1] ?? body.length);
        const m = marksOf(seg[0].text);
        const first = stripLeading(stripTrailingMarks(seg[0].html), /^\s*[^\s:：]{2,12}\s*[:：]\s*/);
        push(stem, [blank(first) ? '' : first, ...seg.slice(1).map((b) => b.html)], m ?? (parts.length === 1 ? headMarks : null));
      });
    } else if (items.length >= 2) {
      const stem = intro.concat(body.slice(0, items[0]).map((b) => b.html));
      items.forEach((it, ii) => {
        const seg = body.slice(it, items[ii + 1] ?? body.length);
        const m = marksOf(seg[0].text);
        const first = stripLeading(stripTrailingMarks(seg[0].html), typedNum);
        push(stem, [first, ...seg.slice(1).map((b) => b.html)], m);
      });
    } else {
      const all = intro.concat(body.map((b) => b.html));
      if (!intro.length && !body.length) return;
      // in numbered mode the heading itself is the question
      push([], all, headMarks);
    }
    group.count = questions.filter((q) => q.group_label === gi).length;
  });

  const last = questions[questions.length - 1];
  if (last) {
    const d = frag(last.body_html); const ps = d.querySelectorAll('p');
    const lp = ps[ps.length - 1];
    if (ps.length > 1 && lp && /(وفق|بالتوفيق|بالنجاح|انتهت الاسئله|راجعت|مع تمنياتي|دعواتي)/.test(norm(lp.textContent))) { lp.remove(); last.body_html = d.innerHTML; }
  }
  return { meta, questions, preamble_html: preamble.map((b) => b.html).join(''), mode };
}
