import { S, loadLocal, sync, onChange, setSession, logout, addSubject, addBook, saveImport, saveSchool, updateRow, report, examFile, isCached, exportBank, importBank, failedOps, clearFailed, kvGet, kvSet } from './store.js?v=202612171450';
import { rpc } from './api.js?v=202612171450';
import { T, DEFAULTS, GROUPS } from './texts.js?v=202612171450';
import { norm, uuid, escapeHtml as E, fingerprint, ordinal, toArabicDigits, toLatinDigits } from './text.js?v=202612171450';
import { makeToolbar, loadWebFonts, fontCss } from './toolbar.js?v=202612171450';
import { readDocx } from './docx-read.js?v=202612171450';
import { parseExam, QTYPES, detectType } from './parse.js?v=202612171450';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const main = () => $('#main');
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

// ================= helpers =================
// Arabic counted nouns: 1 علامة، 2 علامتان، 3–10 علامات، 11–99 علامة، 100 علامة
const NOUNS = {
  'علامة': ['علامة', 'علامتان', 'علامات', 'علامة', 'علامة'],
  'سؤال': ['سؤال واحد', 'سؤالان', 'أسئلة', 'سؤالًا', 'سؤال'],
  'معلم': ['معلم واحد', 'معلمان', 'معلمين', 'معلمًا', 'معلم'],
  'امتحان': ['امتحان واحد', 'امتحانان', 'امتحانات', 'امتحانًا', 'امتحان'],
  'مادة': ['مادة واحدة', 'مادتان', 'مواد', 'مادة', 'مادة'],
  'كتاب': ['كتاب واحد', 'كتابان', 'كتب', 'كتابًا', 'كتاب'],
  'بلاغ': ['بلاغ واحد', 'بلاغان', 'بلاغات', 'بلاغًا', 'بلاغ'],
  'مرة': ['مرة واحدة', 'مرتان', 'مرات', 'مرة', 'مرة'],
  'عملية': ['عملية واحدة', 'عمليتان', 'عمليات', 'عملية', 'عملية'],
};
function countForm(n, word) {
  const f = NOUNS[word]; const x = parseFloat(toLatinDigits(String(n)));
  if (!Number.isInteger(x)) return { num: true, w: f[4] };
  if (x === 1) return { num: false, w: f[0] };
  if (x === 2) return { num: false, w: f[1] };
  const m = x % 100;
  if (x === 0 || (m >= 3 && m <= 10)) return { num: true, w: f[2] };
  if (m >= 11) return { num: true, w: f[3] };
  return { num: true, w: f[4] };
}
// full phrase: "علامة"، "علامتان"، "٣ علامات"، "١٦ علامة"
const count = (n, word) => { if (+toLatinDigits(String(n)) === 0) return 'لا ' + NOUNS[word][2]; const c = countForm(n, word); return c.num ? `${toArabicDigits(n)} ${c.w}` : c.w; };

function toast(msg, kind = '') {
  const el = h(`<div class="toast ${kind}">${E(msg)}</div>`);
  $('#toasts').appendChild(el); setTimeout(() => el.classList.add('out'), 3200); setTimeout(() => el.remove(), 3700);
}
const ERR = {
  offline: 'لا يوجد اتصال بالإنترنت.', bad_login: 'البريد أو كلمة السر غير صحيحة.', email_taken: 'هذا البريد مسجّل من قبل. ادخل به بدلًا من إنشاء حساب.',
  bad_email: 'اكتب بريدًا إلكترونيًا صحيحًا.', short_password: 'كلمة السر ستة أحرف على الأقل.', bad_name: 'اكتب اسمك.', account_disabled: 'هذا الحساب موقوف. تواصل مع الإدارة.',
  not_admin: 'هذه الصفحة للإدارة فقط.', not_logged_in: 'سجّل الدخول أولًا.', not_owner: 'لا تملك صلاحية تعديل هذا.', cannot_change_self: 'لا يمكنك إيقاف حسابك أو إزالة صلاحيتك بنفسك.',
};
const errMsg = (e) => ERR[e.code] || 'حدث خطأ، حاول مرة أخرى.';

function modal(html, { wide = false } = {}) {
  const wrap = h(`<div class="modal-back"><div class="modal ${wide ? 'wide' : ''}"><button class="x" aria-label="إغلاق">×</button>${html}</div></div>`);
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.classList.contains('x')) close(); });
  return { el: wrap.querySelector('.modal'), close };
}
function ask(title, { value = '', placeholder = '', multiline = false, ok = 'موافق' } = {}) {
  return new Promise((res) => {
    const m = modal(`<h3>${E(title)}</h3>${multiline ? `<textarea rows="4" placeholder="${E(placeholder)}">${E(value)}</textarea>` : `<input value="${E(value)}" placeholder="${E(placeholder)}">`}<div class="row end"><button class="btn ghost cancel">إلغاء</button><button class="btn ok">${E(ok)}</button></div>`);
    const inp = m.el.querySelector('input,textarea'); inp.focus();
    m.el.querySelector('.cancel').onclick = () => { m.close(); res(null); };
    m.el.querySelector('.ok').onclick = () => { const v = inp.value.trim(); m.close(); res(v || null); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !multiline) m.el.querySelector('.ok').click(); });
  });
}
function confirmBox(text, ok = 'نعم') {
  return new Promise((res) => {
    const m = modal(`<p class="lead">${E(text)}</p><div class="row end"><button class="btn ghost no">إلغاء</button><button class="btn danger yes">${E(ok)}</button></div>`);
    m.el.querySelector('.no').onclick = () => { m.close(); res(false); };
    m.el.querySelector('.yes').onclick = () => { m.close(); res(true); };
  });
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const fmtDate = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${toArabicDigits(d.getDate())} ${MONTHS[d.getMonth()]} ${toArabicDigits(d.getFullYear())}`; };
const isAdmin = () => !!(S.me && S.me.is_admin);
const mine = (x) => S.me && x.teacher_id === S.me.id;
const canEdit = (x) => mine(x) || isAdmin() || x._local;
const subjName = (id) => S.subjects.get(id)?.name || '';
const bookName = (id) => S.books.get(id)?.name || '';
const teacherName = (id) => S.teachers.get(id)?.name || (S.me && S.me.id === id ? S.me.name : '');
const subjects = () => [...S.subjects.values()].filter((s) => !s.deleted).sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name, 'ar'));
const booksOf = (sid) => [...S.books.values()].filter((b) => !b.deleted && (!sid || b.subject_id === sid)).sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name, 'ar'));
const levels = () => [...new Set([...S.questions.values(), ...S.exams.values()].map((x) => (x.level || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'));
const plain = (html) => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.textContent; };
const sanitize = (html) => {
  const d = document.createElement('div'); d.innerHTML = html || '';
  d.querySelectorAll('script,style,iframe,object,embed,link,meta').forEach((x) => x.remove());
  d.querySelectorAll('*').forEach((el) => { for (const a of [...el.attributes]) { if (/^on/i.test(a.name) || (a.name === 'src' && !/^data:image\//.test(a.value)) || a.name === 'href') el.removeAttribute(a.name); } });
  return d.innerHTML;
};

// ===== odd letters left by some PDF fonts =====
function oddChars(text) {
  const map = new Map();
  for (const w of text.split(/\s+/)) {
    if (!/[\u0600-\u06FF]/.test(w)) continue;
    for (const ch of new Set(Array.from(w))) {
      if (/[A-Za-z\uE000-\uF8FF\uFFFD]/.test(ch)) {
        const o = map.get(ch) || { ch, show: /[\uE000-\uF8FF\uFFFD]/.test(ch) ? '□' : ch, count: 0, examples: [] };
        o.count++; if (o.examples.length < 3 && !o.examples.includes(w)) o.examples.push(w);
        map.set(ch, o);
      }
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}
function replaceText(html, from, to) {
  const d = document.createElement('div'); d.innerHTML = html;
  const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) if (n.nodeValue.includes(from)) n.nodeValue = n.nodeValue.split(from).join(to);
  return d.innerHTML;
}

// ================= paper (exam builder) state =================
let PAPER = null;
async function loadPaper() {
  PAPER = (await kvGet('paper')) || { items: [], header: {}, basmala: true, answers: false, logo: null };
  if (!PAPER.header.teacher && S.me) PAPER.header.teacher = S.me.name;
}
const savePaper = () => { kvSet('paper', PAPER); updateNav(); };
const inPaper = (id) => PAPER.items.some((i) => i.qid === id);
function togglePaper(q) {
  if (inPaper(q.id)) PAPER.items = PAPER.items.filter((i) => i.qid !== q.id);
  else {
    const prev = PAPER.items[PAPER.items.length - 1];
    const pq = prev && S.questions.get(prev.qid);
    const join = !!(pq && q.exam_id && pq.exam_id === q.exam_id && pq.group_label === q.group_label && q.group_label != null);
    PAPER.items.push({ qid: q.id, marks: q.marks ?? '', lines: defaultLines(q), join });
  }
  savePaper();
}
function defaultLines(q) {
  if (/<table/.test(q.body_html) || /class="blank"/.test(q.body_html)) return 0;
  return { 'إنشاء': 8, 'تسميع': 4, 'شرح': 3, 'مقارنة': 3, 'تعريف': 2, 'تعليل': 2, 'إعراب': 3, 'تحويل': 0, 'صح وخطأ': 0, 'اختيار من متعدد': 0 }[q.qtype] ?? 2;
}

// ================= filters =================
const F = { subject: '', book: '', level: '', type: '', teacher: '', mine: false, q: '', exam: '', limit: 40 };

function filterBar(kind) {
  const subs = subjects();
  const chips = [`<button class="chip ${!F.subject ? 'on' : ''}" data-s="">${E(T('all_subjects'))}</button>`]
    .concat(subs.map((s) => `<button class="chip ${F.subject === s.id ? 'on' : ''}" data-s="${s.id}">${E(s.name)}</button>`)).join('');
  const books = booksOf(F.subject);
  const teachers = [...S.teachers.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const el = h(`<div class="filters">
    <div class="chips">${chips}</div>
    <div class="frow">
      <input type="search" class="search" placeholder="${E(T('search_ph'))}" value="${E(F.q)}">
      <select class="f-book"><option value="">${E(T('all_books'))}</option>${books.map((b) => `<option value="${b.id}" ${F.book === b.id ? 'selected' : ''}>${E(b.name)}${F.subject ? '' : ' — ' + E(subjName(b.subject_id))}</option>`).join('')}</select>
      <select class="f-level"><option value="">${E(T('all_levels'))}</option>${levels().map((l) => `<option ${F.level === l ? 'selected' : ''}>${E(l)}</option>`).join('')}</select>
      ${kind === 'bank' ? `<select class="f-type"><option value="">${E(T('all_types'))}</option>${QTYPES.map((t) => `<option ${F.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select>` : ''}
      <select class="f-teacher"><option value="">${E(T('all_teachers'))}</option>${teachers.map((t) => `<option value="${t.id}" ${F.teacher === t.id ? 'selected' : ''}>${E(t.name)}</option>`).join('')}</select>
      ${S.me ? `<label class="check"><input type="checkbox" class="f-mine" ${F.mine ? 'checked' : ''}> ${E(T('only_mine'))}</label>` : ''}
    </div>
    ${F.exam && S.exams.get(F.exam) ? `<div class="examfilter">أسئلة الامتحان: <b>${E(S.exams.get(F.exam).title || '')}</b> <button class="link clear-exam">إلغاء</button></div>` : ''}
  </div>`);
  el.querySelectorAll('.chip').forEach((c) => (c.onclick = () => { F.subject = c.dataset.s; F.book = ''; F.limit = 40; route(); }));
  let tmr; el.querySelector('.search').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => { F.q = e.target.value; F.limit = 40; renderList(kind); }, 200); };
  el.querySelector('.f-book').onchange = (e) => { F.book = e.target.value; F.limit = 40; renderList(kind); };
  el.querySelector('.f-level').onchange = (e) => { F.level = e.target.value; F.limit = 40; renderList(kind); };
  const ft = el.querySelector('.f-type'); if (ft) ft.onchange = (e) => { F.type = e.target.value; F.limit = 40; renderList(kind); };
  el.querySelector('.f-teacher').onchange = (e) => { F.teacher = e.target.value; F.limit = 40; renderList(kind); };
  const fm = el.querySelector('.f-mine'); if (fm) fm.onchange = (e) => { F.mine = e.target.checked; F.limit = 40; renderList(kind); };
  const ce = el.querySelector('.clear-exam'); if (ce) ce.onclick = () => { F.exam = ''; route(); };
  return el;
}

const searchCache = new Map();
function searchText(x) {
  const key = x.id + (x.updated_at || '');
  let t = searchCache.get(key);
  if (!t) { t = norm(plain((x.stem_html || '') + ' ' + (x.body_html || '') + ' ' + (x.title || '') + ' ' + (x.scope || '') + ' ' + (x.lesson || ''))); searchCache.set(key, t); }
  return t;
}
function matches(x, kind) {
  if (x.deleted) return false;
  if (F.subject && x.subject_id !== F.subject) return false;
  if (F.book && x.book_id !== F.book) return false;
  if (F.level && (x.level || '').trim() !== F.level) return false;
  if (kind === 'bank' && F.type && x.qtype !== F.type) return false;
  if (kind === 'bank' && F.exam && x.exam_id !== F.exam) return false;
  if (F.teacher && x.teacher_id !== F.teacher) return false;
  if (F.mine && !mine(x)) return false;
  if (x.hidden && !isAdmin() && !mine(x)) return false;
  if (F.q) { const words = norm(F.q).split(' ').filter(Boolean); const t = searchText(x); if (!words.every((w) => t.includes(w))) return false; }
  return true;
}

// ================= views =================
const VIEWS = {};

VIEWS.bank = () => {
  const m = main(); m.innerHTML = '';
  m.appendChild(h(`<div class="vhead"><h2>${E(T('bank_title'))}</h2><div class="row"><button class="btn ghost rev">${E(T('review_mode'))}</button><button class="btn new-q">+ ${E(T('new_question'))}</button></div></div>`));
  m.appendChild(filterBar('bank'));
  m.appendChild(h('<div id="list" class="list"></div>'));
  $('.new-q').onclick = () => editQuestion(null);
  $('.rev').onclick = () => { const p = new URLSearchParams(); for (const k of ['subject', 'book', 'level', 'type', 'exam', 'q']) if (F[k]) p.set(k, F[k]); go('#/review/' + p.toString()); };
  renderList('bank');
};

VIEWS.exams = () => {
  const m = main(); m.innerHTML = '';
  m.appendChild(h(`<div class="vhead"><h2>${E(T('exams_title'))}</h2><div class="row"><button class="btn ghost save-off">${E(T('save_offline'))}</button></div></div>`));
  m.appendChild(filterBar('exams'));
  m.appendChild(h('<div id="list" class="list grid"></div>'));
  $('.save-off').onclick = saveExamsOffline;
  renderList('exams');
};

function renderList(kind) {
  const list = $('#list'); if (!list) return;
  if (kind === 'bank') {
    const items = [...S.questions.values()].filter((q) => matches(q, 'bank'))
      .sort((a, b) => (F.exam ? (a.sort || 0) - (b.sort || 0) : (b.created_at || '').localeCompare(a.created_at || '') || (a.sort || 0) - (b.sort || 0)));
    list.innerHTML = '';
    list.appendChild(h(`<div class="count">${count(items.length, 'سؤال')}</div>`));
    if (!items.length) { list.appendChild(h(`<div class="empty">${E(T('bank_empty'))}</div>`)); return; }
    for (const q of items.slice(0, F.limit)) list.appendChild(questionCard(q));
    if (items.length > F.limit) { const b = h(`<button class="btn ghost more">${E(T('more'))}</button>`); b.onclick = () => { F.limit += 40; renderList(kind); }; list.appendChild(b); }
  } else {
    const items = [...S.exams.values()].filter((e) => matches(e, 'exams')).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    list.innerHTML = '';
    if (!items.length) { list.appendChild(h(`<div class="empty">${E(T('exams_empty'))}</div>`)); return; }
    for (const e of items.slice(0, F.limit)) list.appendChild(examCard(e));
    if (items.length > F.limit) { const b = h(`<button class="btn ghost more">${E(T('more'))}</button>`); b.onclick = () => { F.limit += 40; renderList(kind); }; list.appendChild(b); }
  }
}

const DIFF = { 1: 'سهل', 2: 'متوسط', 3: 'صعب' };
function questionCard(q) {
  const tags = [subjName(q.subject_id), bookName(q.book_id), q.level, q.lesson].filter(Boolean).map((t) => `<span class="tag">${E(t)}</span>`).join('');
  const el = h(`<article class="qcard ${q.hidden ? 'hidden-item' : ''}">
    <div class="qmeta">${tags}<span class="type">${E(q.qtype || '')}</span>${q.marks != null && q.marks !== '' ? `<span class="marks">${count(q.marks, 'علامة')}</span>` : ''}${q.hidden ? '<span class="tag warn">مخفي</span>' : ''}${q.is_public === false ? '<span class="tag">خاص</span>' : ''}${q._pending ? '<span class="tag pending">بانتظار الإرسال</span>' : ''}${q._local ? '<span class="tag">مستورد</span>' : ''}</div>
    ${q.stem_html ? `<div class="stem qhtml">${sanitize(q.stem_html)}</div>` : ''}
    <div class="qbody qhtml">${sanitize(q.body_html)}</div>
    ${q.answer_html ? `<details class="ans"><summary>الإجابة</summary><div class="qhtml">${sanitize(q.answer_html)}</div></details>` : ''}
    <div class="qfoot"><span class="who">${E(teacherName(q.teacher_id))}${q.created_at ? ' — ' + fmtDate(q.created_at) : ''}</span>
      <div class="acts">
        <button class="btn sm topaper ${inPaper(q.id) ? 'on' : ''}">${inPaper(q.id) ? '✓ ' + E(T('in_paper')) : '+ ' + E(T('add_to_paper'))}</button>
        <button class="btn sm ghost menu">⋯</button>
      </div></div>
  </article>`);
  el.querySelector('.topaper').onclick = (ev) => {
    togglePaper(q); const b = ev.currentTarget; const on = inPaper(q.id);
    b.classList.toggle('on', on); b.textContent = on ? '✓ ' + T('in_paper') : '+ ' + T('add_to_paper');
  };
  el.querySelector('.menu').onclick = (ev) => questionMenu(q, ev.currentTarget);
  return el;
}

function popMenu(anchor, items) {
  document.querySelectorAll('.popmenu').forEach((x) => x.remove());
  const m = h(`<div class="popmenu">${items.map((it, i) => `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${E(it.label)}</button>`).join('')}</div>`);
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = window.scrollY + r.bottom + 4 + 'px';
  m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.left)) + 'px';
  m.querySelectorAll('button').forEach((b) => (b.onclick = () => { m.remove(); items[+b.dataset.i].run(); }));
  setTimeout(() => document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', off); } }), 0);
}

function questionMenu(q, anchor) {
  const items = [];
  if (canEdit(q)) items.push({ label: 'تعديل', run: () => editQuestion(q) });
  if (S.me && !mine(q)) items.push({ label: T('copy_to_mine'), run: () => editQuestion({ ...q, id: null, _copyOf: q.id }) });
  if (q.exam_id && S.exams.get(q.exam_id)) items.push({ label: T('show_exam'), run: () => go('#/exam/' + q.exam_id) });
  if (S.me && !mine(q)) items.push({ label: T('report_error'), run: async () => { const n = await ask(T('report_prompt'), { multiline: true }); if (n) { await report(q.id, null, n); toast(T('report_sent'), 'ok'); } } });
  if (isAdmin()) items.push({ label: q.hidden ? 'إظهار للجميع' : 'إخفاء عن الجميع', run: async () => { await updateRow('question', { id: q.id, hidden: !q.hidden }); route(); } });
  if (canEdit(q)) items.push({ label: 'حذف', danger: true, run: async () => { if (await confirmBox('حذف هذا السؤال نهائيًا؟', 'حذف')) { await updateRow('question', { id: q.id, deleted: true }); PAPER.items = PAPER.items.filter((i) => i.qid !== q.id); savePaper(); route(); } } });
  if (!items.length) items.push({ label: 'سجّل الدخول للمزيد', run: () => go('#/account') });
  popMenu(anchor, items);
}

// ----- subject / book pickers -----
function subjectBookFields(sel = {}, { required = true } = {}) {
  const el = h(`<div class="sb">
    <label>المادة<select class="sb-s"><option value="">اختر المادة…</option>${subjects().map((s) => `<option value="${s.id}" ${sel.subject_id === s.id ? 'selected' : ''}>${E(s.name)}</option>`).join('')}<option value="__new">+ مادة جديدة…</option></select></label>
    <label>الكتاب<select class="sb-b"></select></label>
  </div>`);
  const ss = el.querySelector('.sb-s'), sb = el.querySelector('.sb-b');
  const fillBooks = (bid) => {
    const bs = booksOf(ss.value);
    sb.innerHTML = `<option value="">${ss.value ? 'اختر الكتاب…' : 'اختر المادة أولًا'}</option>${bs.map((b) => `<option value="${b.id}" ${bid === b.id ? 'selected' : ''}>${E(b.name)}</option>`).join('')}${ss.value ? '<option value="__none">بدون كتاب محدد</option><option value="__new">+ كتاب جديد…</option>' : ''}`;
    if (bid === null && sel.book_id === null && sel._noBook) sb.value = '__none';
  };
  fillBooks(sel.book_id);
  ss.onchange = async () => {
    if (ss.value === '__new') {
      const n = await ask('اسم المادة الجديدة', { placeholder: 'مثال: فقه' });
      if (!n) { ss.value = ''; fillBooks(); return; }
      if (!S.me) { toast(ERR.not_logged_in, 'err'); ss.value = ''; return; }
      const s = await addSubject(n);
      ss.insertBefore(h(`<option value="${s.id}">${E(s.name)}</option>`), ss.querySelector('[value="__new"]'));
      ss.value = s.id;
    }
    fillBooks(); el.dispatchEvent(new Event('change'));
  };
  sb.onchange = async () => {
    if (sb.value === '__new') {
      const n = await ask('اسم الكتاب', { placeholder: 'مثال: القول الجلي' });
      if (!n) { sb.value = ''; return; }
      if (!S.me) { toast(ERR.not_logged_in, 'err'); sb.value = ''; return; }
      const b = await addBook(ss.value, n);
      fillBooks(b.id);
    }
    el.dispatchEvent(new Event('change'));
  };
  el.value = () => ({ subject_id: ss.value && ss.value !== '__new' ? ss.value : null, book_id: sb.value && !sb.value.startsWith('__') ? sb.value : null, noBook: sb.value === '__none' });
  el.setBook = (name) => {
    if (!ss.value || !name) return;
    const b = booksOf(ss.value).find((x) => norm(x.name) === norm(name)); if (b) sb.value = b.id;
  };
  return el;
}

// ----- rich text editor -----
function richEditor(html, ph = '') {
  const el = h(`<div class="rte"><div class="tb">
      <button type="button" data-c="bold" title="عريض"><b>ع</b></button>
      <button type="button" data-c="underline" title="تحته خط"><u>خ</u></button>
      <button type="button" data-c="insertOrderedList" title="ترقيم">١.</button>
      <button type="button" data-c="blank" title="فراغ للإجابة">……</button>
      <button type="button" data-c="table" title="جدول">جدول</button>
    </div><div class="ed qhtml" contenteditable="true" data-ph="${E(ph)}"></div></div>`);
  const ed = el.querySelector('.ed'); ed.innerHTML = sanitize(html || '');
  el.querySelectorAll('.tb button').forEach((b) => (b.onmousedown = (e) => {
    e.preventDefault(); ed.focus();
    const c = b.dataset.c;
    if (c === 'blank') document.execCommand('insertHTML', false, '<span class="blank">..........</span>&nbsp;');
    else if (c === 'table') {
      const rc = prompt('عدد الصفوف × الأعمدة (مثال: 3×4)', '3×3'); if (!rc) return;
      const [r, cc] = toLatinDigits(rc).split(/[×x*\s]+/).map((n) => Math.max(1, Math.min(20, parseInt(n, 10) || 2)));
      let t = '<table>'; for (let i = 0; i < r; i++) { t += '<tr>'; for (let j = 0; j < cc; j++) t += '<td>&nbsp;</td>'; t += '</tr>'; } t += '</table><p><br></p>';
      document.execCommand('insertHTML', false, t);
    } else document.execCommand(c);
  }));
  el.html = () => { const v = ed.innerHTML.trim(); return plain(v).trim() || /<img|<table/.test(v) ? v : ''; };
  return el;
}

function editQuestion(q, { onSaved } = {}) {
  if (!S.me) { toast(ERR.not_logged_in, 'err'); go('#/account'); return; }
  const isNew = !q || !q.id;
  const base = q || { subject_id: F.subject || null, book_id: F.book || null, qtype: 'سؤال مباشر', difficulty: 2, is_public: true };
  const m = modal(`<h3>${isNew ? (base._copyOf ? 'نسخة إلى أسئلتي' : 'سؤال جديد') : 'تعديل السؤال'}</h3>
    <div class="form">
      <div class="sbwrap"></div>
      <div class="grid3">
        <label>المستوى<input class="f-level" list="levels-dl" value="${E(base.level || '')}"></label>
        <label>الدرس أو الباب<input class="f-lesson" value="${E(base.lesson || '')}"></label>
        <label>النوع<select class="f-type">${QTYPES.map((t) => `<option ${base.qtype === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>العلامة<input class="f-marks" inputmode="decimal" value="${E(base.marks ?? '')}"></label>
        <label>الصعوبة<select class="f-diff">${[1, 2, 3].map((d) => `<option value="${d}" ${+base.difficulty === d ? 'selected' : ''}>${DIFF[d]}</option>`).join('')}</select></label>
        <label class="check"><input type="checkbox" class="f-pub" ${base.is_public !== false ? 'checked' : ''}> ${E(T('share_public'))}</label>
      </div>
      <label>التعليمات (اختياري) — مثل: أجب عن الأسئلة الآتية</label><div class="stemwrap"></div>
      <label>نص السؤال</label><div class="bodywrap"></div>
      <label>الإجابة (اختياري)</label><div class="answrap"></div>
    </div>
    <datalist id="levels-dl">${levels().map((l) => `<option value="${E(l)}">`).join('')}</datalist>
    <div class="row end"><button class="btn ghost cancel">إلغاء</button><button class="btn save">حفظ</button></div>`, { wide: true });
  const sb = subjectBookFields(base); m.el.querySelector('.sbwrap').appendChild(sb);
  const stem = richEditor(base.stem_html, 'التعليمات…'), body = richEditor(base.body_html, 'اكتب السؤال هنا…'), ans = richEditor(base.answer_html, 'الإجابة…');
  m.el.querySelector('.stemwrap').appendChild(stem); m.el.querySelector('.bodywrap').appendChild(body); m.el.querySelector('.answrap').appendChild(ans);
  m.el.querySelector('.cancel').onclick = m.close;
  m.el.querySelector('.save').onclick = async () => {
    const v = sb.value();
    const bodyHtml = body.html();
    if (!v.subject_id) return toast('اختر المادة.', 'err');
    if (!bodyHtml) return toast('اكتب نص السؤال.', 'err');
    const marksRaw = toLatinDigits(m.el.querySelector('.f-marks').value).trim();
    const row = {
      subject_id: v.subject_id, book_id: v.book_id, level: m.el.querySelector('.f-level').value.trim() || null, lesson: m.el.querySelector('.f-lesson').value.trim() || null,
      qtype: m.el.querySelector('.f-type').value, marks: marksRaw ? parseFloat(marksRaw) : null, difficulty: +m.el.querySelector('.f-diff').value,
      is_public: m.el.querySelector('.f-pub').checked, stem_html: stem.html() || null, body_html: bodyHtml, answer_html: ans.html() || null,
    };
    if (isNew) {
      const nid = uuid();
      await saveImport(null, [{ id: nid, exam_id: null, group_label: null, sort: 0, fingerprint: fingerprint(plain(bodyHtml) + ' ' + plain(row.stem_html)), ...row }]);
      if (onSaved) onSaved(S.questions.get(nid));
      toast('تم الحفظ', 'ok');
    } else { await updateRow('question', { id: q.id, ...row }); toast('تم الحفظ', 'ok'); }
    m.close(); if (!onSaved) route();
  };
}

// ----- exams -----
function examCard(e) {
  const qn = [...S.questions.values()].filter((q) => q.exam_id === e.id).length;
  const ft = (e.file_type || '').includes('pdf') ? 'PDF' : e.file_path || e.file_key ? 'Word' : '';
  const el = h(`<article class="ecard ${e.hidden ? 'hidden-item' : ''}">
    <div class="ehead"><span class="ftype ${ft === 'PDF' ? 'pdf' : 'word'}">${ft}</span><h3>${E(e.title || 'امتحان')}</h3></div>
    <div class="qmeta">${[subjName(e.subject_id), bookName(e.book_id), e.level].filter(Boolean).map((t) => `<span class="tag">${E(t)}</span>`).join('')}${e.hidden ? '<span class="tag warn">مخفي</span>' : ''}${e.is_public === false ? '<span class="tag">خاص</span>' : ''}${e._pending ? '<span class="tag pending">بانتظار الإرسال</span>' : ''}</div>
    <div class="einfo">${e.teacher_names || teacherName(e.teacher_id) ? `<div>المعلم: ${E(e.teacher_names || teacherName(e.teacher_id))}</div>` : ''}${e.exam_date ? `<div>التاريخ: ${E(e.exam_date)}</div>` : ''}${e.scope ? `<div>النطاق: ${E(e.scope)}</div>` : ''}${qn ? `<div>${count(qn, 'سؤال')} في البنك</div>` : ''}</div>
    <div class="acts"><button class="btn sm open">${E(T('open_exam'))}</button>${qn ? `<button class="btn sm ghost qs">${E(T('exam_questions'))}</button>` : ''}<button class="btn sm ghost menu">⋯</button></div>
  </article>`);
  el.querySelector('.open').onclick = () => go('#/exam/' + e.id);
  const qs = el.querySelector('.qs'); if (qs) qs.onclick = () => { F.exam = e.id; F.subject = ''; F.book = ''; go('#/'); };
  el.querySelector('.menu').onclick = (ev) => examMenu(e, ev.currentTarget);
  return el;
}
function examMenu(e, anchor) {
  const items = [];
  if (e.file_path || e.file_key) items.push({ label: T('download_original'), run: () => downloadExam(e) });
  const qs = [...S.questions.values()].filter((q) => q.exam_id === e.id).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  if (qs.length) items.push({ label: T('add_all_to_paper'), run: () => { qs.forEach((q) => { if (!inPaper(q.id)) togglePaper(q); }); toast('أُضيفت الأسئلة إلى الورقة', 'ok'); } });
  if (canEdit(e) && (e.file_path || e.file_key)) items.push({ label: 'استخراج الأسئلة منه إلى البنك', run: () => extractFromExam(e) });
  if (canEdit(e)) items.push({ label: 'تعديل البيانات', run: () => editExamMeta(e) });
  if (canEdit(e)) items.push({ label: 'إضافة سؤال لهذا الامتحان', run: () => editQuestion({ subject_id: e.subject_id, book_id: e.book_id, level: e.level, exam_id: e.id, qtype: 'سؤال مباشر', difficulty: 2, is_public: e.is_public }) });
  if (S.me && !mine(e)) items.push({ label: T('report_error'), run: async () => { const n = await ask(T('report_prompt'), { multiline: true }); if (n) { await report(null, e.id, n); toast(T('report_sent'), 'ok'); } } });
  if (isAdmin()) items.push({ label: e.hidden ? 'إظهار للجميع' : 'إخفاء عن الجميع', run: async () => { await updateRow('exam', { id: e.id, hidden: !e.hidden }); route(); } });
  if (canEdit(e)) items.push({ label: 'حذف الامتحان', danger: true, run: async () => { if (await confirmBox('حذف هذا الامتحان؟ أسئلته تبقى في البنك.', 'حذف')) { await updateRow('exam', { id: e.id, deleted: true }); route(); } } });
  popMenu(anchor, items);
}
async function downloadExam(e) {
  try { const b = await examFile(e); if (!b) return toast(T('no_file'), 'err'); download(b, (e.file_name || (e.title || 'امتحان') + ((e.file_type || '').includes('pdf') ? '.pdf' : '.docx'))); }
  catch (err) { toast(errMsg(err), 'err'); }
}
async function extractFromExam(e) {
  let blob;
  try { blob = await examFile(e); } catch (err) { return toast(errMsg(err), 'err'); }
  if (!blob) return toast(T('no_file'), 'err');
  const isPdf = (e.file_type || blob.type || '').includes('pdf');
  const file = new File([blob], e.file_name || ((e.title || 'امتحان') + (isPdf ? '.pdf' : '.docx')), { type: isPdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  window.__pendingImport = [file]; window.__pendingExisting = e;
  go('#/import');
}
function editExamMeta(e) {
  const m = modal(`<h3>بيانات الامتحان</h3><div class="form"><label>العنوان<input class="t" value="${E(e.title || '')}"></label><div class="sbwrap"></div>
    <div class="grid3"><label>المستوى<input class="lv" value="${E(e.level || '')}"></label><label>النطاق<input class="sc" value="${E(e.scope || '')}"></label><label class="check"><input type="checkbox" class="pub" ${e.is_public !== false ? 'checked' : ''}> ${E(T('share_public'))}</label></div></div>
    <div class="row end"><button class="btn save">حفظ</button></div>`, { wide: true });
  const sb = subjectBookFields(e); m.el.querySelector('.sbwrap').appendChild(sb);
  m.el.querySelector('.save').onclick = async () => {
    const v = sb.value();
    await updateRow('exam', { id: e.id, title: m.el.querySelector('.t').value.trim(), subject_id: v.subject_id || e.subject_id, book_id: v.book_id, level: m.el.querySelector('.lv').value.trim(), scope: m.el.querySelector('.sc').value.trim(), is_public: m.el.querySelector('.pub').checked });
    m.close(); route();
  };
}
async function saveExamsOffline() {
  const items = [...S.exams.values()].filter((e) => matches(e, 'exams') && (e.file_path || e.file_key));
  if (!items.length) return toast(T('exams_empty'));
  let ok = 0; toast(`جارٍ حفظ ${toArabicDigits(items.length)} امتحان…`);
  for (const e of items) { try { await examFile(e); ok++; } catch {} }
  toast(`${T('saved_offline')}: ${toArabicDigits(ok)}`, 'ok');
}

VIEWS.exam = async (id) => {
  const e = S.exams.get(id); const m = main();
  if (!e) { m.innerHTML = `<div class="empty">الامتحان غير موجود.</div>`; return; }
  m.innerHTML = '';
  const head = h(`<div class="vhead"><div><button class="link back">→ الامتحانات</button><h2>${E(e.title || 'امتحان')}</h2>
    <div class="qmeta">${[subjName(e.subject_id), bookName(e.book_id), e.level, e.teacher_names, e.exam_date].filter(Boolean).map((t) => `<span class="tag">${E(t)}</span>`).join('')}</div></div>
    <div class="row"><button class="btn dl">${E(T('download_original'))}</button><button class="btn ghost menu">⋯</button></div></div>`);
  m.appendChild(head);
  head.querySelector('.back').onclick = () => go('#/exams');
  head.querySelector('.dl').onclick = () => downloadExam(e);
  head.querySelector('.menu').onclick = (ev) => examMenu(e, ev.currentTarget);
  const view = h('<div class="docview"><div class="loading">جارٍ فتح الامتحان…</div></div>'); m.appendChild(view);
  try {
    const blob = await examFile(e);
    if (!blob) { view.innerHTML = `<div class="empty">${E(T('no_file'))}</div>`; return; }
    if ((e.file_type || blob.type || '').includes('pdf')) {
      view.classList.add('pdf'); const { renderPdf } = await import('./pdfview.js?v=202612171450'); await renderPdf(blob, view);
    } else {
      const r = await readDocx(await blob.arrayBuffer());
      view.innerHTML = `<div class="page qhtml">${sanitize(r.html)}</div>`;
    }
  } catch (err) { view.innerHTML = `<div class="empty">${E(errMsg(err))}</div>`; }
};

// ================= review mode (for students and self-testing) =================
VIEWS.review = (arg) => {
  const p = new URLSearchParams(arg || '');
  const saved = { ...F };
  Object.assign(F, { subject: p.get('subject') || '', book: p.get('book') || '', level: p.get('level') || '', type: p.get('type') || '', exam: p.get('exam') || '', q: p.get('q') || '', teacher: '', mine: false });
  let items = [...S.questions.values()].filter((q) => matches(q, 'bank')).sort((a, b) => (a.exam_id || '').localeCompare(b.exam_id || '') || (a.sort || 0) - (b.sort || 0));
  Object.assign(F, saved);
  const m = main(); m.innerHTML = '';
  const title = [subjName(p.get('subject')), bookName(p.get('book')), p.get('level')].filter(Boolean).join(' — ') || T('review_mode');
  m.appendChild(h(`<div class="vhead"><div><button class="link back">→ ${E(T('nav_bank'))}</button><h2>${E(title)}</h2><p class="muted">${E(T('review_hint'))}</p></div><div class="row wrap"><button class="btn ghost shuf">خلط</button><button class="btn ghost share">${E(T('review_share'))}</button></div></div>`));
  m.querySelector('.back').onclick = () => go('#/');
  m.querySelector('.share').onclick = async () => {
    const url = location.origin + location.pathname + location.hash;
    try { if (navigator.share) await navigator.share({ title: T('app_name') + ' — ' + title, url }); else { await navigator.clipboard.writeText(url); toast('نُسخ الرابط', 'ok'); } } catch {}
  };
  const box = h('<div class="review"></div>'); m.appendChild(box);
  let i = 0;
  const draw = () => {
    if (!items.length) { box.innerHTML = `<div class="empty">${E(T('bank_empty'))}</div>`; return; }
    const q = items[i];
    box.innerHTML = '';
    const card = h(`<div class="rcard"><div class="rtop"><span class="muted">${toArabicDigits(i + 1)} / ${toArabicDigits(items.length)}</span><span class="type">${E(q.qtype || '')}</span>${q.marks != null ? `<span class="marks">${count(q.marks, 'علامة')}</span>` : ''}</div>
      ${q.stem_html ? `<div class="stem qhtml">${sanitize(q.stem_html)}</div>` : ''}<div class="qhtml rq">${sanitize(q.body_html)}</div>
      ${q.answer_html ? `<button class="btn ghost showans">${E(T('show_answer'))}</button><div class="pans qhtml" hidden>${sanitize(q.answer_html)}</div>` : `<p class="muted small">${E(T('no_answer'))}</p>`}
      <div class="rnav"><button class="btn ghost prev" ${i ? '' : 'disabled'}>→ السابق</button><button class="btn next" ${i < items.length - 1 ? '' : 'disabled'}>التالي ←</button></div></div>`);
    const sa = card.querySelector('.showans'); if (sa) sa.onclick = () => { card.querySelector('.pans').hidden = false; sa.remove(); };
    card.querySelector('.prev').onclick = () => { if (i) { i--; draw(); } };
    card.querySelector('.next').onclick = () => { if (i < items.length - 1) { i++; draw(); } };
    box.appendChild(card);
  };
  m.querySelector('.shuf').onclick = () => { for (let k = items.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [items[k], items[j]] = [items[j], items[k]]; } i = 0; draw(); };
  draw();
};

// ================= import =================
VIEWS.import = () => {
  const m = main(); m.innerHTML = '';
  m.appendChild(h(`<div class="vhead"><div><h2>${E(T('import_title'))}</h2><p class="muted">${E(T('import_hint'))}</p></div></div>`));
  if (!S.me) m.appendChild(h(`<div class="note">${E(T('need_login_import'))} <a href="#/account">${E(T('login'))}</a></div>`));
  const drop = h(`<label class="drop"><input type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple hidden><div class="dicon">⬆</div><div>${E(T('import_drop'))}</div><div class="muted small">Word (.docx) · PDF</div></label>`);
  m.appendChild(drop);
  const area = h('<div class="imports"></div>'); m.appendChild(area);
  const inp = drop.querySelector('input');
  const take = (files) => { for (const f of files) area.prepend(importPanel(f)); };
  inp.onchange = () => { take(inp.files); inp.value = ''; };
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files); });
  if (window.__pendingImport) { const ex = window.__pendingExisting || null; for (const f of window.__pendingImport) area.prepend(importPanel(f, ex)); window.__pendingImport = null; window.__pendingExisting = null; }
};

function importPanel(file, existing = null) {
  const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
  const isDoc = /\.docx$/i.test(file.name);
  const panel = h(`<section class="ipanel"><div class="ihead"><span class="ftype ${isPdf ? 'pdf' : 'word'}">${isPdf ? 'PDF' : 'Word'}</span><h3>${E(file.name)}</h3><button class="x close">×</button></div><div class="ibody"><div class="loading">جارٍ قراءة الملف…</div></div></section>`);
  panel.querySelector('.close').onclick = () => panel.remove();
  const body = panel.querySelector('.ibody');
  if (!isPdf && !isDoc) { body.innerHTML = '<div class="empty">هذا النوع غير مدعوم. ارفع ملف .docx أو .pdf (ملفات .doc القديمة: افتحها في Word واحفظها بصيغة .docx).</div>'; return panel; }
  (async () => {
    let parsed = { meta: { title: file.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ') }, questions: [] };
    try {
      if (isDoc) parsed = parseExam((await readDocx(await file.arrayBuffer())).blocks, file.name);
      else {
        const { readPdf } = await import('./pdf-read.js?v=202612171450');
        const r = await readPdf(await file.arrayBuffer());
        if (r.scanned) parsed.scanned = true; else parsed = parseExam(r.blocks, file.name);
      }
    } catch (e) { console.error(e); if (isDoc) { body.innerHTML = '<div class="empty">تعذّرت قراءة الملف. تأكد أنه ملف Word سليم.</div>'; return; } }
    if (existing) parsed.meta = { ...parsed.meta, title: existing.title, level: existing.level, teacher: existing.teacher_names, date: existing.exam_date, duration: existing.duration, total: existing.total_marks != null ? String(existing.total_marks) : parsed.meta.total, scope: existing.scope };
    renderImport(body, file, parsed, isPdf, existing);
  })();
  return panel;
}

function renderImport(body, file, parsed, isPdf, existing = null) {
  const meta = parsed.meta;
  // PDF fonts sometimes turn a few letters into symbols: leave such fields empty instead of wrong
  if (isPdf) for (const k of Object.keys(meta)) if (k !== 'title' && typeof meta[k] === 'string' && /[\u0600-\u06FF][^\s]*[A-Za-z*+=#@$%^&|\\]|[A-Za-z*+=]+[^\s]*[\u0600-\u06FF]|[\u0600-\u06FF][0-9]/.test(meta[k])) meta[k] = '';
  const subj = subjects().find((s) => meta.subject && (norm(s.name) === norm(meta.subject) || norm(meta.subject).includes(norm(s.name))));
  const fps = new Set([...S.questions.values()].map((q) => q.fingerprint).filter(Boolean));
  body.innerHTML = '';
  const form = h(`<div class="form meta">
    <div class="grid3">
      <label>عنوان الامتحان<input class="m-title" value="${E(meta.title || '')}"></label>
      <label>المستوى<input class="m-level" list="lv-${file.lastModified}" value="${E(meta.level || '')}"></label>
      <label>اسم المعلم<input class="m-teacher" value="${E(meta.teacher || (S.me ? S.me.name : ''))}"></label>
    </div>
    <label>نطاق الامتحان (هدف الامتحان)<input class="m-scope" value="${E(meta.scope || '')}"></label>
    <div class="sbwrap"></div>
    <div class="book-warn note" ${meta.book ? 'hidden' : ''}>${E(T('book_missing'))}</div>
    <div class="row wrap"><label class="check"><input type="checkbox" class="m-file" checked> ${E(T('save_exam_file'))}</label><label class="check"><input type="checkbox" class="m-pub" checked> ${E(T('share_public'))}</label></div>
    <datalist id="lv-${file.lastModified}">${levels().map((l) => `<option value="${E(l)}">`).join('')}</datalist>
  </div>`);
  body.appendChild(form);
  const topSave = h(`<div class="row end"><button class="btn save-top">${E(T('import_save'))}</button></div>`); body.appendChild(topSave);
  topSave.querySelector('.save-top').onclick = () => body.querySelector('.sticky-actions .save').click();
  const last = window.__lastImport || {};
  const sid = existing?.subject_id || subj?.id || (!meta.subject ? last.subject_id : null) || null;
  const bid = existing?.book_id || (sid && sid === last.subject_id && !meta.book ? last.book_id : null) || null;
  const sb = subjectBookFields({ subject_id: sid, book_id: bid }); form.querySelector('.sbwrap').appendChild(sb);
  if (existing) { form.querySelector('.m-file').closest('label').hidden = true; if (!existing.book_id) form.querySelector('.book-warn').hidden = false; else form.querySelector('.book-warn').hidden = true; }
  if (meta.book) sb.setBook(meta.book);
  if (bid || meta.book) form.querySelector('.book-warn').hidden = !!sb.value().book_id;
  if (!subj && meta.subject) form.querySelector('.sbwrap').appendChild(h(`<div class="muted small">المادة في الملف: «${E(meta.subject)}» — اخترها من القائمة أو أضفها كمادة جديدة.</div>`));
  sb.addEventListener('change', () => { const v = sb.value(); form.querySelector('.book-warn').hidden = !!(v.book_id || v.noBook); });

  if (isPdf) {
    body.appendChild(h(`<div class="note">${E(parsed.scanned ? T('import_pdf_scanned') : T('import_pdf_note'))}</div>`));
    const det = h('<details class="pdfprev"><summary>عرض ملف PDF الأصلي للمقارنة</summary><div class="docview pdf small"><div class="loading">…</div></div></details>'); body.appendChild(det);
    let shown = false;
    det.addEventListener('toggle', () => { if (det.open && !shown) { shown = true; import('./pdfview.js?v=202612171450').then(({ renderPdf }) => renderPdf(file, det.querySelector('.docview'))).catch(() => {}); } });
  }
  {
    const total = parsed.questions.reduce((s, q) => s + (+q.marks || 0), 0);
    body.appendChild(h(`<div class="isum">وجدتُ <b>${count(parsed.questions.length, 'سؤال')}</b>${total ? ` بمجموع <b>${count(total, 'علامة')}</b>` : ''}${meta.total_n && total && total !== meta.total_n ? ` <span class="warn">(العلامة القصوى في الملف ${toArabicDigits(meta.total_n)})</span>` : ''}. راجعها وعدّل ما يلزم:</div>`));
    if (!parsed.questions.length) body.appendChild(h('<div class="note">لم أجد أسئلة مفصولة في هذا الملف. سيُحفظ الامتحان كاملًا، ويمكنك إضافة أسئلته يدويًا.</div>'));
    const fixBox = h('<div class="fixbox" hidden></div>'); body.appendChild(fixBox);
    const qlist = h('<div class="iqs"></div>'); body.appendChild(qlist);
    const drawQs = () => {
      qlist.innerHTML = '';
      parsed.questions.forEach((q, i) => {
        if (q.include === undefined) q.include = true;
        const dup = fps.has(q.fingerprint);
        const c = h(`<div class="iq ${q.include ? '' : 'off'}">
          <div class="iqh"><label class="check"><input type="checkbox" class="inc" ${q.include ? 'checked' : ''}> <b>السؤال ${ordinal(q.group_label)}</b></label>
            <select class="ty">${QTYPES.map((t) => `<option ${q.qtype === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
            <label class="mk">العلامة <input value="${E(q.marks ?? '')}" inputmode="decimal"></label>
            <input class="ls" placeholder="الدرس (اختياري)" value="${E(q.lesson || '')}">
            <span class="sp"></span>${i ? `<button class="link merge">${E(T('merge_prev'))}</button>` : ''}</div>
          ${dup ? `<div class="warn small">${E(T('dup_warning'))}</div>` : ''}
          ${q.stem_html ? `<div class="stem qhtml" contenteditable="true">${sanitize(q.stem_html)}</div>` : ''}
          <div class="qbody qhtml" contenteditable="true">${sanitize(q.body_html)}</div>
        </div>`);
        c.querySelector('.inc').onchange = (e) => { q.include = e.target.checked; c.classList.toggle('off', !q.include); };
        c.querySelector('.ty').onchange = (e) => (q.qtype = e.target.value);
        c.querySelector('.mk input').oninput = (e) => { const v = toLatinDigits(e.target.value).trim(); q.marks = v ? parseFloat(v) : null; };
        c.querySelector('.ls').oninput = (e) => (q.lesson = e.target.value.trim() || null);
        const st = c.querySelector('.stem'); if (st) st.oninput = () => (q.stem_html = st.innerHTML);
        const bd = c.querySelector('.qbody'); bd.oninput = () => (q.body_html = bd.innerHTML);
        const mg = c.querySelector('.merge'); if (mg) mg.onclick = () => {
          const p = parsed.questions[i - 1];
          p.body_html += q.body_html; p.marks = (+p.marks || 0) + (+q.marks || 0) || null;
          parsed.questions.splice(i, 1); drawQs();
        };
        qlist.appendChild(c);
      });
    };
    drawQs();
    // letters the PDF font did not encode properly show up as Latin letters or empty boxes inside Arabic words
    const drawFix = () => {
      const odd = oddChars(parsed.questions.map((q) => plain(q.stem_html) + ' ' + plain(q.body_html)).join(' '));
      fixBox.hidden = !odd.length; if (!odd.length) { fixBox.innerHTML = ''; return; }
      fixBox.innerHTML = `<div class="fixhead"><b>حروف لم تُقرأ صحيحًا من ملف PDF</b><span class="muted small">بعض الخطوط تحفظ حرفين متصلين (مثل «با» و«به») برمز واحد. اكتب الحروف الصحيحة مرة واحدة، فتُصحَّح في كل الأسئلة.</span></div>`;
      for (const o of odd) {
        const row = h(`<div class="fixrow"><span class="oddch">${E(o.show)}</span><span class="ex">${o.examples.map((w) => E(w).replace(E(o.ch), `<mark>${E(o.show)}</mark>`)).join('، ')}</span><span class="muted small">(${count(o.count, 'مرة')})</span><input placeholder="الصحيح، مثل: با"><button class="btn sm">تصحيح الكل</button></div>`);
        row.querySelector('button').onclick = () => {
          const to = row.querySelector('input').value.trim();
          if (!to && !confirm('حذف هذا الرمز من كل الأسئلة؟')) return;
          for (const q of parsed.questions) { q.body_html = replaceText(q.body_html, o.ch, to); if (q.stem_html) q.stem_html = replaceText(q.stem_html, o.ch, to); }
          drawQs(); drawFix(); toast('تم التصحيح في كل الأسئلة', 'ok');
        };
        fixBox.appendChild(row);
      }
    };
    drawFix();
  }
  const actions = h(`<div class="row end sticky-actions"><button class="btn big save">${E(T('import_save'))}</button></div>`);
  body.appendChild(actions);
  actions.querySelector('.save').onclick = async (ev) => {
    if (!S.me) { toast(T('need_login_import'), 'err'); go('#/account'); return; }
    const v = sb.value();
    if (!v.subject_id) { toast('اختر المادة.', 'err'); sb.querySelector('.sb-s').focus(); return; }
    if (!v.book_id && !v.noBook) { toast(T('book_missing'), 'err'); form.querySelector('.book-warn').hidden = false; sb.querySelector('.sb-b').focus(); return; }
    const btn = ev.currentTarget; btn.disabled = true;
    const level = form.querySelector('.m-level').value.trim() || null;
    const isPublic = form.querySelector('.m-pub').checked;
    const withFile = form.querySelector('.m-file').checked;
    const examId = existing ? existing.id : uuid();
    const exam = existing ? null : withFile || isPdf ? {
      id: examId, subject_id: v.subject_id, book_id: v.book_id, level, title: form.querySelector('.m-title').value.trim() || file.name,
      teacher_names: form.querySelector('.m-teacher').value.trim() || null, exam_date: meta.date || null,
      duration: meta.duration || null, total_marks: meta.total_n || null,
      scope: form.querySelector('.m-scope').value.trim() || null, school: S.me.school || null,
      file_name: file.name, file_type: isPdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', file_size: file.size, is_public: isPublic,
    } : null;
    const qs = (parsed.questions || []).filter((q) => q.include !== false && plain(q.body_html).trim()).map((q, i) => ({
      id: uuid(), subject_id: v.subject_id, book_id: v.book_id, exam_id: exam || existing ? examId : null, level, lesson: q.lesson || null, qtype: q.qtype,
      stem_html: q.stem_html || null, body_html: q.body_html, answer_html: null, marks: q.marks ?? null, difficulty: 2,
      group_label: String(q.group_label), sort: i, fingerprint: fingerprint(plain(q.body_html) + ' ' + plain(q.stem_html)), is_public: isPublic,
    }));
    await saveImport(exam, qs, exam ? file : null);
    window.__lastImport = { subject_id: v.subject_id, book_id: v.book_id }; kvSet('lastImport', window.__lastImport);
    if (existing && (existing.book_id !== v.book_id || existing.subject_id !== v.subject_id) && canEdit(existing)) await updateRow('exam', { id: existing.id, subject_id: v.subject_id, book_id: v.book_id });
    body.innerHTML = `<div class="done">✓ ${E(T('import_saved'))}: ${qs.length ? count(qs.length, 'سؤال') : ''}${exam ? (qs.length ? ' و' : '') + 'الامتحان كاملًا' : ''}. <a href="#/">عرض البنك</a></div>`;
    toast(T('import_saved'), 'ok');
  };
}

// ================= paper =================
const HEAD_LABELS = { dept: 'القسم', subject: 'المادة', teacher: 'اسم المعلم', date: 'التاريخ', student: 'اسم الطالب', duration: 'المدّة', book: 'الكتاب', total: 'العلامة القصوى', scope: 'الهدف' };
const schoolList = () => [...S.schools.values()].filter((x) => !x.deleted).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
const schoolOf = (name) => {
  if (!name || !norm(name)) return null;
  const n = norm(name); const L = schoolList();
  return L.find((x) => norm(x.name) === n) || L.find((x) => norm(x.name).includes(n) || n.includes(norm(x.name))) || null;
};
const paperLogo = () => PAPER.logo || schoolOf(PAPER.header.school)?.logo || null;
function paperBook() {
  if (PAPER.header.book) return PAPER.header.book;
  const names = [...new Set(PAPER.items.map((i) => bookName(S.questions.get(i.qid)?.book_id)).filter(Boolean))];
  return names.join('، ');
}
function readImage(file, maxW = 600) {
  return new Promise((res, rej) => {
    const img = new Image(); img.onload = () => {
      const c = document.createElement('canvas'); const sc = Math.min(1, maxW / img.width); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); res(c.toDataURL('image/png'));
    }; img.onerror = rej; img.src = URL.createObjectURL(file);
  });
}
async function uploadSchoolLogo(schoolName, file) {
  const data = await readImage(file);
  if (data.length > 390000) { toast('الصورة كبيرة جدًا، اختر صورة أصغر.', 'err'); return null; }
  try { await saveSchool({ name: schoolName, logo: data }); toast('حُفظ الشعار لكل معلمي ' + schoolName, 'ok'); return data; }
  catch (e) { toast(e.code === 'offline' ? ERR.offline : 'يمكن تغيير شعار المؤسسة لمعلميها أو للإدارة فقط.', 'err'); return null; }
}

VIEWS.paper = () => {
  const m = main(); m.innerHTML = '';
  const H = PAPER.header;
  if (!H.teacher && S.me) H.teacher = S.me.name;
  if (!H.school && S.me && S.me.school) H.school = S.me.school;
  m.appendChild(h(`<div class="vhead"><h2>${E(T('paper_title'))}</h2><div class="row wrap">
    <button class="btn pr">${E(T('paper_print'))}</button><button class="btn wd">${E(T('paper_word'))}</button>
    <button class="btn ghost sh">${E(T('paper_shuffle'))}</button><button class="btn ghost sv">${E(T('paper_save_bank'))}</button><button class="btn ghost danger cl">${E(T('paper_clear'))}</button></div></div>`));
  const logo = paperLogo();
  const settings = h(`<details class="psettings" open><summary>رأس الورقة</summary><div class="form">
    <div class="schoolrow">
      <div class="logobox">${logo ? `<img src="${E(logo)}" alt="">` : '<span class="muted small">لا شعار</span>'}</div>
      <div class="grow"><label>المؤسسة (المدرسة أو المعهد أو الأكاديمية)<input data-k="school" list="schools-dl" value="${E(H.school || '')}"></label>
        <div class="row wrap"><label class="btn ghost sm">رفع شعار المؤسسة<input type="file" accept="image/*" class="lg" hidden></label>${PAPER.logo ? '<button class="link rmlogo">الرجوع لشعار المؤسسة</button>' : ''}<span class="muted small">يُحفظ الشعار لكل معلمي المؤسسة نفسها.</span></div>
        <div class="row wrap"><label class="inl">مكان الشعار <select class="la"><option value="right">يمين</option><option value="center">وسط</option><option value="left">يسار</option></select></label>
          <label class="inl">حجم الشعار <input type="range" class="ls2" min="30" max="140" step="2" value="${+H.logoH || 58}"></label>
          ${(PAPER.over || {}).head ? '<button class="link rstl">إرجاع جدول الرأس الأصلي</button>' : ''}</div>
        <div class="muted small">اكتب مباشرة في جدول الرأس لتعديل أي خانة أو عنوان. ولدمج الخانات أو تقسيمها أو حذف صف: ضع المؤشر في الخانة ثم افتح قائمة «جدول» في شريط التنسيق.</div></div>
    </div>
    <datalist id="schools-dl">${schoolList().map((x) => `<option value="${E(x.name)}">`).join('')}</datalist>
    <div class="grid3">
      <label>القسم<input data-k="dept" value="${E(H.dept || '')}" placeholder="اللغة العربية لغير الناطقين بها"></label>
      <label>المستوى<input data-k="level" value="${E(H.level || '')}" placeholder="يُضاف بعد القسم"></label>
      <label>المادة<input data-k="subject" value="${E(H.subject || '')}"></label>
      <label>الكتاب<input data-k="book" value="${E(H.book || '')}" placeholder="${E(paperBook() || 'يُؤخذ من الأسئلة تلقائيًا')}"></label>
      <label>اسم المعلم<input data-k="teacher" value="${E(H.teacher || '')}"></label>
      <label>التاريخ<input data-k="date" value="${E(H.date || '')}"></label>
      <label>المدة<input data-k="duration" value="${E(H.duration || '')}"></label>
      <label>العلامة القصوى<input data-k="total" value="${E(H.total || '')}" placeholder="تُحسب تلقائيًا"></label>
      <label>عبارة تحت الجدول<input data-k="motto" value="${E(H.motto || '')}" placeholder="مثل: لا تفتِ بغير علم"></label>
    </div>
    <label>أهداف الامتحان<input data-k="scope" value="${E(H.scope || '')}"></label>
    <div class="row wrap"><label class="check"><input type="checkbox" class="bs" ${PAPER.basmala ? 'checked' : ''}> البسملة</label>
      <label class="check"><input type="checkbox" class="an" ${PAPER.answers ? 'checked' : ''}> ${E(T('paper_answers'))}</label></div>
  </div></details>`);
  m.appendChild(settings);
  settings.querySelectorAll('input[data-k]').forEach((i) => (i.oninput = () => {
    const k = i.dataset.k; H[k] = i.value; H['_set_' + (k === 'level' ? 'dept' : k)] = true;
    if (PAPER.over) { delete PAPER.over['h:' + k]; if (k === 'level') delete PAPER.over['h:dept']; } savePaper(); drawPaper();
    if (i.dataset.k === 'school') { const l = paperLogo(); settings.querySelector('.logobox').innerHTML = l ? `<img src="${E(l)}" alt="">` : '<span class="muted small">لا شعار</span>'; }
  }));
  settings.querySelector('.bs').onchange = (e) => { PAPER.basmala = e.target.checked; savePaper(); drawPaper(); };
  settings.querySelector('.an').onchange = (e) => { PAPER.answers = e.target.checked; savePaper(); drawPaper(); };
  settings.querySelector('.lg').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const name = (H.school || '').trim();
    const canShare = S.me && name && (isAdmin() || norm(S.me.school || '') === norm(name));
    if (canShare) { const d = await uploadSchoolLogo(schoolOf(name)?.name || name, f); if (d) PAPER.logo = null; else PAPER.logo = await readImage(f); }
    else { PAPER.logo = await readImage(f); if (name) toast('حُفظ الشعار على هذه الورقة. ليُحفظ لكل معلمي المؤسسة، اكتب اسمها نفسه في «حسابي».'); }
    savePaper(); VIEWS.paper();
  };
  settings.querySelector('.la').value = H.logoAlign || 'center';
  settings.querySelector('.la').onchange = (e) => { H.logoAlign = e.target.value; savePaper(); drawPaper(); };
  settings.querySelector('.ls2').oninput = (e) => { H.logoH = +e.target.value; savePaper(); const im = document.querySelector('#paper .plogo'); if (im) im.style.height = H.logoH + 'px'; };
  const rstl = settings.querySelector('.rstl'); if (rstl) rstl.onclick = () => { H.labels = {}; delete PAPER.over.head; savePaper(); VIEWS.paper(); };
  const rl = settings.querySelector('.rmlogo'); if (rl) rl.onclick = () => { PAPER.logo = null; savePaper(); VIEWS.paper(); };
  loadWebFonts();
  const wrap = h('<div class="paperwrap"><div class="paper-items"></div><div class="paperside"><div class="paper" id="paper"></div></div></div>'); m.appendChild(wrap);
  const bar = makeToolbar(wrap.querySelector('#paper'), {
    getStyle: pstyle,
    setStyle: (patch) => { PAPER.style = { ...pstyle(), ...patch }; savePaper(); applyPaperStyle($('#paper')); },
    onChange: (el) => paperEdited(el),
    toast: (msg) => toast(msg),
  });
  wrap.querySelector('.paperside').prepend(bar);
  const rs = h('<button class="link resetp">إرجاع الورقة كما كانت (حذف تعديلاتي المباشرة)</button>'); bar.appendChild(rs);
  rs.onclick = async () => { if (await confirmBox('حذف كل ما عدّلته مباشرة على الورقة (النصوص والتنسيق)؟', 'حذف التعديلات')) { PAPER.over = {}; PAPER.style = {}; savePaper(); drawPaper(); bar.refresh(); } };
  $('.pr').onclick = () => { document.body.classList.add('printing'); window.print(); setTimeout(() => document.body.classList.remove('printing'), 500); };
  $('.wd').onclick = async () => { const blob = await paperDocx(); download(blob, (H.subject ? H.subject + ' - ' : '') + 'امتحان.docx'); };
  $('.sh').onclick = () => { shufflePaper(); if (PAPER.over) for (const k of Object.keys(PAPER.over)) if (k.startsWith('g:')) delete PAPER.over[k]; savePaper(); drawPaper(); toast('تم خلط ترتيب الأسئلة', 'ok'); };
  $('.cl').onclick = async () => { if (await confirmBox('تفريغ الورقة من كل الأسئلة؟', 'تفريغ')) { PAPER.items = []; savePaper(); drawPaper(); } };
  $('.sv').onclick = savePaperToBank;
  drawPaper();
};

function paperGroups() {
  const groups = [];
  for (const it of PAPER.items) {
    const q = S.questions.get(it.qid); if (!q) continue;
    if (!it.join || !groups.length) groups.push({ items: [] });
    groups[groups.length - 1].items.push({ it, q });
  }
  return groups;
}
function shufflePaper() {
  const groups = paperGroups();
  for (let i = groups.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [groups[i], groups[j]] = [groups[j], groups[i]]; }
  PAPER.items = groups.flatMap((g) => g.items.map((x, k) => ({ ...x.it, join: k > 0 })));
}

// edits the teacher made directly on the paper, by place
const OV = (key) => (PAPER.over && PAPER.over[key] != null ? sanitizeKeep(PAPER.over[key]) : null);
function sanitizeKeep(html) {
  const d = document.createElement('div'); d.innerHTML = html || '';
  d.querySelectorAll('script,style,iframe,object,embed,link,meta').forEach((x) => x.remove());
  d.querySelectorAll('*').forEach((el) => { for (const a of [...el.attributes]) if (/^on/i.test(a.name) || a.name === 'href') el.removeAttribute(a.name); });
  return d.innerHTML;
}
function paperHtml() {
  const H = PAPER.header;
  const groups = paperGroups();
  const sum = groups.reduce((s, g) => s + g.items.reduce((a, x) => a + (parseFloat(toLatinDigits(String(x.it.marks))) || 0), 0), 0);
  const total = H.total || (sum ? toArabicDigits(sum) : '');
  const L = { ...HEAD_LABELS, ...(H.labels || {}) };
  const logo = paperLogo();
  const align = H.logoAlign || 'center', size = +H.logoH || 58;
  let html = '';
  if (PAPER.basmala) html += `<p class="c basm"><img src="assets/basmala.png" alt="${E(T('basmala'))}" style="width:150px"></p>`;
  const logoInner = logo
    ? `<p class="tight" data-align="${align}" style="text-align:${align}"><img class="plogo" src="${E(logo)}" style="height:${size}px;width:auto;max-width:100%"></p>`
    : `<p class="c tight"><b data-f="school">${E(H.school || 'اسم المؤسسة')}</b></p>`;
  const vals = { dept: [H.dept, H.level].filter(Boolean).join(' – '), subject: H.subject, teacher: H.teacher, date: H.date, student: H.student, duration: H.duration, book: paperBook(), total, scope: H.scope };
  let head = OV('head');
  if (head) {
    // the teacher changed the table: keep their layout, refresh the values from the form, the logo and the book/total
    const d = document.createElement('div'); d.innerHTML = head;
    d.querySelectorAll('[data-f]').forEach((el) => { const k = el.dataset.f; if (k in vals && (k === 'book' || k === 'total' || H['_set_' + k])) el.textContent = vals[k] || ''; });
    const lc = d.querySelector('td.logo'); if (lc) lc.innerHTML = logoInner;
    head = d.innerHTML;
  } else {
    const cell = (k) => `<td class="lbl c"><b>${E(L[k])}</b></td><td class="c"><span data-f="${k}">${E(vals[k] || '')}</span></td>`;
    head = `<table class="phead"><colgroup><col style="width:20%"><col style="width:31%"><col style="width:18%"><col style="width:31%"></colgroup>
    <tr><td colspan="2" rowspan="2" class="logo">${logoInner}</td>${cell('dept')}</tr>
    <tr>${cell('subject')}</tr>
    <tr>${cell('teacher')}${cell('date')}</tr>
    <tr>${cell('student')}${cell('duration')}</tr>
    <tr>${cell('book')}${cell('total')}</tr>
    <tr><td class="lbl c"><b>${E(L.scope)}</b></td><td colspan="3" class="c"><span data-f="scope">${E(vals.scope || '')}</span></td></tr></table>`;
  }
  html += `<div class="headwrap" data-r="head">${head}</div>`;
  html += `<p class="c motto"><b data-r="h:motto">${OV('h:motto') ?? E(H.motto || '')}</b></p>`;
  groups.forEach((g, gi) => {
    const gm = g.items.reduce((a, x) => a + (parseFloat(toLatinDigits(String(x.it.marks))) || 0), 0);
    const gk = 'g:' + g.items[0].q.id;
    html += `<div class="pq"><div class="qh keep" data-r="${gk}">${OV(gk) ?? `<p><u><b>السّؤال ${ordinal(gi)}:</b></u>${gm ? ` <span class="marks">(${count(gm, 'علامة')})</span>` : ''}</p>`}</div>`;
    let lastStem = null;
    const multi = g.items.length > 1;
    g.items.forEach(({ it, q }, k) => {
      if (q.stem_html && plain(q.stem_html).trim() && q.stem_html !== lastStem) { html += `<div class="pstem" data-r="s:${q.id}">${blanks(OV('s:' + q.id) ?? sanitize(q.stem_html))}</div>`; lastStem = q.stem_html; }
      const mk = parseFloat(toLatinDigits(String(it.marks)));
      const label = multi ? `<b>${toArabicDigits(k + 1)}.</b> ` : '';
      const body = blanks(sanitize(q.body_html));
      html += `<div class="pitem" data-r="q:${q.id}">${blanks(OV('q:' + q.id) ?? injectPrefix(body, label, multi && mk ? ` <span class="marks">(${toArabicDigits(mk)})</span>` : ''))}</div>`;
      if (+it.lines > 0) html += `<div class="lines" data-n="${+it.lines}">${'<div class="line"></div>'.repeat(+it.lines)}</div>`;
      if (PAPER.answers && q.answer_html) html += `<div class="pans"><b>الإجابة:</b> ${sanitize(q.answer_html)}</div>`;
    });
    html += '</div>';
  });
  if (!groups.length) html += `<p class="c muted no-docx">${E(T('paper_empty'))}</p>`;
  return html;
}
// every answer blank looks the same; its length can be changed by clicking it
function blanks(html) {
  return html.replace(/<span class="blank( b-(?:s|m|l|xl))?">[^<]*<\/span>/g, (m, c) => `<span class="blank${c || ' b-m'}">&nbsp;</span>`)
    .replace(/(?:[.…]\s*){6,}/g, '<span class="blank b-m">&nbsp;</span>');
}
// put the number before the first paragraph's text and marks after it
function injectPrefix(html, prefix, suffix) {
  const d = document.createElement('div'); d.innerHTML = html;
  const first = d.querySelector('p') || d;
  if (prefix) first.insertAdjacentHTML('afterbegin', prefix);
  if (suffix) first.insertAdjacentHTML('beforeend', suffix);
  if (!d.querySelector('p') && (prefix || suffix)) return `<p>${d.innerHTML}</p>`;
  return d.innerHTML;
}

function paperEdited(el) {
  const H = PAPER.header; const key = el.dataset.r;
  PAPER.over = PAPER.over || {};
  PAPER.over[key] = el.innerHTML;
  const v = el.textContent.trim();
  if (key.startsWith('h:')) { const k = key.slice(2); if (k === 'dept') H.level = ''; H[k] = v; const inp = document.querySelector(`.psettings input[data-k="${k}"]`); if (inp) inp.value = v; }
  if (key === 'head') {
    el.querySelectorAll('[data-f]').forEach((f) => {
      const k = f.dataset.f; if (k === 'book' || k === 'total') return;
      const t = f.textContent.trim(); if (k === 'school' && t === 'اسم المؤسسة') return;
      if (k === 'dept') H.level = '';
      H[k] = t; delete H['_set_' + k];
      const inp = document.querySelector(`.psettings input[data-k="${k}"]`); if (inp) inp.value = t;
    });
    const lc = el.querySelector('td.logo'); if (lc && lc.querySelector('.plogo')) PAPER.over.head = el.innerHTML;
  }
  kvSet('paper', PAPER);
}
const pstyle = () => ({ font: 'Traditional Arabic', size: 16, dir: 'rtl', color: '', ...(PAPER.style || {}) });
function applyPaperStyle(paper) {
  const st = pstyle();
  paper.style.fontFamily = fontCss(st.font);
  paper.style.fontSize = st.size + 'pt';
  paper.style.color = st.color || '';
  paper.dir = st.dir;
}

function drawPaper() {
  const paper = $('#paper'); if (!paper) return;
  paper.innerHTML = paperHtml();
  const H = PAPER.header;
  applyPaperStyle(paper);
  paper.querySelectorAll('[data-r]').forEach((el) => {
    el.contentEditable = 'true'; el.classList.add('editable'); el.spellcheck = false;
    const single = /^h:/.test(el.dataset.r);
    if (single) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } });
    el.addEventListener('input', () => paperEdited(el));
    el.querySelectorAll('.blank').forEach((b) => { b.contentEditable = 'false'; b.title = 'اضغط لتغيير طول الفراغ'; });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('.blank'); if (!b) return;
      const order = ['b-s', 'b-m', 'b-l', 'b-xl']; const cur = order.findIndex((c) => b.classList.contains(c));
      b.classList.remove(...order); b.classList.add(order[(cur + 1) % order.length]);
      paperEdited(el);
    });
  });
  const lg = paper.querySelector('.plogo');
  if (lg) {
    lg.title = 'اسحب الشعار يمينًا أو يسارًا، أو غيّر حجمه من رأس الورقة';
    lg.addEventListener('pointerdown', (e) => {
      e.preventDefault(); const cell = lg.closest('td').getBoundingClientRect();
      const move = (ev) => { const x = (ev.clientX - cell.left) / cell.width; H.logoAlign = x < 0.36 ? 'left' : x > 0.64 ? 'right' : 'center'; const p = lg.parentElement; p.style.textAlign = H.logoAlign; p.dataset.align = H.logoAlign; };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); savePaper(); const sel = document.querySelector('.psettings .la'); if (sel) sel.value = H.logoAlign; };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
  }
  const box = $('.paper-items'); box.innerHTML = '';
  const addOwn = h(`<button class="btn wide addown">+ اكتب سؤالًا جديدًا</button>`); box.appendChild(addOwn);
  addOwn.onclick = () => {
    const first = S.questions.get(PAPER.items[0]?.qid) || {};
    editQuestion({ subject_id: first.subject_id || F.subject || null, book_id: first.book_id || null, level: first.level || null, qtype: 'سؤال مباشر', difficulty: 2, is_public: true }, {
      onSaved: (q) => { if (!q) return; PAPER.items.push({ qid: q.id, marks: q.marks ?? '', lines: defaultLines(q), join: false }); savePaper(); drawPaper(); toast('أُضيف السؤال إلى الورقة وحُفظ في البنك', 'ok'); },
    });
  };
  if (!PAPER.items.length) { box.appendChild(h(`<div class="empty">${E(T('paper_empty'))} <a href="#/">${E(T('nav_bank'))}</a></div>`)); return; }
  box.appendChild(h('<div class="pi-head"><span>الأسئلة في الورقة</span><span class="muted small">رتّبها، وحدّد العلامة وعدد أسطر الإجابة</span></div>'));
  PAPER.items.forEach((it, i) => {
    const q = S.questions.get(it.qid);
    if (!q) return;
    const row = h(`<div class="pi ${it.join ? 'joined' : ''}">
      <div class="pi-t">${E(plain(q.body_html).slice(0, 90))}</div>
      <div class="pi-c">
        <label title="فرع من السؤال السابق" class="check small"><input type="checkbox" class="jn" ${it.join ? 'checked' : ''} ${i ? '' : 'disabled'}> فرع من السابق</label>
        <label class="small">علامة <input class="mk" value="${E(it.marks ?? '')}" inputmode="decimal"></label>
        <label class="small">أسطر <input class="ln" type="number" min="0" max="30" value="${+it.lines || 0}"></label>
        <button class="ic up" title="أعلى">▲</button><button class="ic dn" title="أسفل">▼</button><button class="ic rm" title="إزالة">✕</button>
      </div></div>`);
    row.querySelector('.jn').onchange = (e) => { it.join = e.target.checked; savePaper(); drawPaper(); };
    row.querySelector('.mk').onchange = (e) => { it.marks = e.target.value; if (PAPER.over) for (const k of Object.keys(PAPER.over)) if (k.startsWith('g:')) delete PAPER.over[k]; savePaper(); drawPaper(); };
    row.querySelector('.ln').onchange = (e) => { it.lines = Math.max(0, Math.min(30, +e.target.value || 0)); savePaper(); drawPaper(); };
    row.querySelector('.up').onclick = () => { if (i) { [PAPER.items[i - 1], PAPER.items[i]] = [PAPER.items[i], PAPER.items[i - 1]]; PAPER.items[0].join = false; savePaper(); drawPaper(); } };
    row.querySelector('.dn').onclick = () => { if (i < PAPER.items.length - 1) { [PAPER.items[i + 1], PAPER.items[i]] = [PAPER.items[i], PAPER.items[i + 1]]; PAPER.items[0].join = false; savePaper(); drawPaper(); } };
    row.querySelector('.rm').onclick = () => { PAPER.items.splice(i, 1); if (PAPER.items[0]) PAPER.items[0].join = false; savePaper(); drawPaper(); };
    box.appendChild(row);
  });
}

async function paperDocx() {
  const { htmlToDocx } = await import('./docx-write.js?v=202612171450');
  const holder = document.createElement('div'); holder.className = 'paper offscreen'; holder.innerHTML = paperHtml(); applyPaperStyle(holder);
  document.body.appendChild(holder);
  for (const i of holder.querySelectorAll('img')) {
    const src = i.getAttribute('src') || '';
    if (!src.startsWith('data:')) { try { const b = await (await fetch(src)).blob(); i.src = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); } catch {} }
  }
  await Promise.all([...holder.querySelectorAll('img')].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
  const st = pstyle();
  try { return await htmlToDocx(holder, { font: st.font, fontSize: st.size, rtl: st.dir !== 'ltr' }); } finally { holder.remove(); }
}

async function savePaperToBank() {
  if (!S.me) { toast(ERR.not_logged_in, 'err'); go('#/account'); return; }
  if (!PAPER.items.length) return toast(T('paper_empty'), 'err');
  const m = modal(`<h3>${E(T('paper_save_bank'))}</h3><div class="form"><label>العنوان<input class="t" value="${E(['امتحان', PAPER.header.subject, PAPER.header.level].filter(Boolean).join(' – '))}"></label><div class="sbwrap"></div><label class="check"><input type="checkbox" class="pub" checked> ${E(T('share_public'))}</label></div><div class="row end"><button class="btn save">حفظ</button></div>`, { wide: true });
  const first = S.questions.get(PAPER.items[0].qid) || {};
  const sb = subjectBookFields({ subject_id: first.subject_id, book_id: first.book_id }); m.el.querySelector('.sbwrap').appendChild(sb);
  m.el.querySelector('.save').onclick = async () => {
    const v = sb.value(); if (!v.subject_id) return toast('اختر المادة.', 'err');
    const blob = await paperDocx(); const H = PAPER.header;
    const title = m.el.querySelector('.t').value.trim() || 'امتحان';
    const file = new File([blob], title + '.docx', { type: blob.type });
    await saveImport({ id: uuid(), subject_id: v.subject_id, book_id: v.book_id, level: H.level || null, title, teacher_names: H.teacher || null, exam_date: H.date || null, duration: H.duration || null, total_marks: null, scope: H.scope || null, school: H.school || null, file_name: file.name, file_type: blob.type, file_size: blob.size, is_public: m.el.querySelector('.pub').checked }, [], file);
    m.close(); toast(T('import_saved'), 'ok');
  };
}

// ================= account =================
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; updateInstall(); });
window.addEventListener('appinstalled', () => { try { localStorage.setItem('zad_installed', '1'); } catch {} installEvt = null; updateInstall(); toast('تم تثبيت التطبيق', 'ok'); });

// ===== install button: picks the right way for the device, hidden once installed =====
const UA = navigator.userAgent;
const DEV = {
  ios: /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1),
  android: /Android/.test(UA),
  mac: /Macintosh/.test(UA) && !(navigator.maxTouchPoints > 1),
  safari: /Safari/.test(UA) && !/Chrome|CriOS|Chromium|Edg|FxiOS|Firefox|OPR|SamsungBrowser/.test(UA),
  firefox: /Firefox|FxiOS/.test(UA),
  samsung: /SamsungBrowser/.test(UA),
};
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: window-controls-overlay)').matches || navigator.standalone === true;
function installed() { try { return isStandalone() || localStorage.getItem('zad_installed') === '1'; } catch { return isStandalone(); } }
function installWay() {
  if (installEvt) return 'prompt';
  if (DEV.ios) return DEV.safari ? 'ios' : 'ios-other';
  if (DEV.mac && DEV.safari) return 'mac-safari';
  if (DEV.android && DEV.firefox) return 'android-firefox';
  if (DEV.android) return 'android-menu';
  if (DEV.firefox) return 'firefox';
  return null; // Chrome/Edge on a computer offer it themselves when possible
}
function updateInstall() {
  const b = document.getElementById('install'); if (!b) return;
  b.hidden = installed() || !installWay();
}
const STEPS = {
  ios: ['اضغط زرّ المشاركة <b>⬆︎</b> في أسفل الشاشة (أو أعلاها في الآيباد).', 'اختر <b>«إضافة إلى الشاشة الرئيسية»</b>.', 'اضغط <b>«إضافة»</b>، فيظهر التطبيق بين تطبيقاتك.'],
  'ios-other': ['التثبيت على الآيفون والآيباد يكون من متصفح <b>سفاري</b>.', 'انسخ الرابط وافتحه في سفاري:<br><b dir="ltr">https://zad.wamdah.ca</b>', 'ثم اضغط زرّ المشاركة ⬆︎ واختر <b>«إضافة إلى الشاشة الرئيسية»</b>.'],
  'mac-safari': ['من قائمة <b>ملف (File)</b> في أعلى الشاشة اختر <b>«إضافة إلى Dock»</b>.', 'اضغط <b>«إضافة»</b>، فيظهر التطبيق في Dock وفي مجلد التطبيقات.'],
  'android-menu': ['اضغط زرّ القائمة <b>⋮</b> في أعلى المتصفح.', 'اختر <b>«تثبيت التطبيق»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b>.', 'اضغط <b>«تثبيت»</b>.'],
  'android-firefox': ['اضغط زرّ القائمة <b>⋮</b>.', 'اختر <b>«تثبيت»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b>.'],
  firefox: ['متصفح فايرفوكس على الكمبيوتر لا يثبّت التطبيقات.', 'افتح الرابط في <b>كروم</b> أو <b>إيدج</b>:<br><b dir="ltr">https://zad.wamdah.ca</b>', 'ثم اضغط زرّ «تثبيت التطبيق» الذي سيظهر هنا.'],
};
async function doInstall() {
  const way = installWay();
  if (way === 'prompt') {
    installEvt.prompt();
    const r = await installEvt.userChoice.catch(() => null);
    installEvt = null;
    if (r && r.outcome === 'accepted') { try { localStorage.setItem('zad_installed', '1'); } catch {} }
    updateInstall(); return;
  }
  const steps = STEPS[way]; if (!steps) return;
  const m = modal(`<h3>تثبيت زاد المعلم على جهازك</h3><ol class="isteps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>
    <p class="muted small">بعد التثبيت يفتح التطبيق كأي تطبيق آخر، ويعمل بلا إنترنت.</p>
    <div class="row end"><button class="btn ghost done1">ثبّتُّه بالفعل</button><button class="btn ok1">حسنًا</button></div>`);
  m.el.querySelector('.ok1').onclick = m.close;
  m.el.querySelector('.done1').onclick = () => { try { localStorage.setItem('zad_installed', '1'); } catch {} updateInstall(); m.close(); };
}

VIEWS.account = async () => {
  const m = main(); m.innerHTML = '';
  if (!S.me) {
    const el = h(`<div class="auth"><img src="icons/logo-small.png" class="authlogo" alt=""><div class="tabs"><button class="tab on" data-t="in">${E(T('login'))}</button><button class="tab" data-t="up">${E(T('signup'))}</button></div>
      <form class="form in"><p class="muted">${E(T('login_hint'))}</p><label>${E(T('email'))}<input type="email" name="email" autocomplete="username" required dir="ltr"></label><label>${E(T('password'))}<input type="password" name="password" autocomplete="current-password" required dir="ltr"></label><button class="btn big">${E(T('login'))}</button><p class="muted small">نسيت كلمة السر؟ تواصل مع الإدارة لتغييرها.</p></form>
      <form class="form up" hidden><p class="muted">${E(T('signup_hint'))}</p><label>${E(T('name'))}<input name="name" required></label><label>${E(T('school'))}<input name="school" list="schools-dl3"></label><datalist id="schools-dl3">${schoolList().map((x) => `<option value="${E(x.name)}">`).join('')}</datalist><label>${E(T('email'))}<input type="email" name="email" autocomplete="username" required dir="ltr"></label><label>${E(T('password'))}<input type="password" name="password" autocomplete="new-password" minlength="6" required dir="ltr"></label><button class="btn big">${E(T('signup'))}</button></form></div>`);
    m.appendChild(el);
    el.querySelectorAll('.tab').forEach((t) => (t.onclick = () => { el.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t)); el.querySelector('.in').hidden = t.dataset.t !== 'in'; el.querySelector('.up').hidden = t.dataset.t !== 'up'; }));
    el.querySelector('.in').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const b = e.target.querySelector('button'); b.disabled = true;
      try { const r = await rpc('zad_login', { p_email: f.get('email'), p_password: f.get('password') }); await setSession(r.token, r.me); await sync(); toast('أهلًا ' + r.me.name, 'ok'); go('#/'); }
      catch (err) { toast(errMsg(err), 'err'); } finally { b.disabled = false; }
    };
    el.querySelector('.up').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const b = e.target.querySelector('button'); b.disabled = true;
      try { const r = await rpc('zad_signup', { p_name: f.get('name'), p_email: f.get('email'), p_password: f.get('password'), p_school: f.get('school') }); await setSession(r.token, r.me); await sync(); toast('أهلًا ' + r.me.name, 'ok'); go('#/'); }
      catch (err) { toast(errMsg(err), 'err'); } finally { b.disabled = false; }
    };
  } else {
    const myQ = [...S.questions.values()].filter(mine).length, myE = [...S.exams.values()].filter(mine).length;
    const el = h(`<div class="account">
      <div class="card"><h3>${E(S.me.name)}</h3><div class="muted" dir="ltr">${E(S.me.email || '')}</div>
        <div class="stats"><div><b>${count(myQ, 'سؤال')}</b><span>أضفتها أنت</span></div><div><b>${count(myE, 'امتحان')}</b><span>رفعتها أنت</span></div><div><b>${count(S.questions.size, 'سؤال')}</b><span>في البنك كله</span></div></div></div>
      <form class="card form prof"><h3>بياناتي</h3><div class="grid3"><label>${E(T('name'))}<input name="name" value="${E(S.me.name)}"></label><label>${E(T('school'))}<input name="school" list="schools-dl2" value="${E(S.me.school || '')}"></label><label>${E(T('phone'))}<input name="phone" value="${E(S.me.phone || '')}" dir="ltr"></label></div>
        <datalist id="schools-dl2">${schoolList().map((x) => `<option value="${E(x.name)}">`).join('')}</datalist>
        <details><summary>تغيير كلمة السر</summary><div class="grid3"><label>كلمة السر الحالية<input type="password" name="old" dir="ltr"></label><label>كلمة السر الجديدة<input type="password" name="new" dir="ltr" minlength="6"></label></div></details>
        <div class="row end"><button class="btn">حفظ</button></div></form>
      <div class="card"><h3>البنك على جهازك</h3><p class="muted small">آخر تحديث: ${S.lastSync ? fmtDate(S.lastSync) + ' ' + toArabicDigits(new Date(S.lastSync).toTimeString().slice(0, 5)) : '—'}${S.outbox.length ? ` — ${toArabicDigits(S.outbox.length)} عملية بانتظار الإرسال` : ''}</p>
        <div class="row wrap"><button class="btn ghost syn">${E(T('sync_now'))}</button><button class="btn ghost exp">${E(T('export_bank'))}</button><label class="btn ghost">${E(T('import_bank'))}<input type="file" class="imp" accept=".zad,application/octet-stream,application/json" hidden></label>${!installed() && installWay() ? `<button class="btn ghost ins">${E(T('install_app'))}</button>` : ''}</div>
        <div class="failed"></div></div>
      <div class="card"><h3>تواصل</h3><p>${E(T('contact_text'))}</p>${T('contact_whatsapp') ? `<p><a href="https://wa.me/${E(T('contact_whatsapp').replace(/\D/g, ''))}" target="_blank" rel="noopener">واتساب</a></p>` : ''}</div>
      <div class="row end"><button class="btn ghost danger out">${E(T('logout'))}</button></div></div>`);
    m.appendChild(el);
    el.querySelector('.prof').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target);
      try { const me = await rpc('zad_update_me', { p_token: S.token, p_name: f.get('name'), p_school: f.get('school'), p_phone: f.get('phone'), p_old_password: f.get('old') || null, p_new_password: f.get('new') || null }); await setSession(S.token, me); await sync(); toast('تم الحفظ', 'ok'); route(); }
      catch (err) { toast(errMsg(err), 'err'); }
    };
    el.querySelector('.syn').onclick = async () => { await sync(); toast(S.online ? 'تم التحديث' : ERR.offline, S.online ? 'ok' : 'err'); route(); };
    el.querySelector('.exp').onclick = () => exportDialog();
    el.querySelector('.imp').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const n = await importBank(f); toast(`تم فتح الملف: ${count(n, 'سؤال')} جديدة على جهازك`, 'ok'); } catch { toast('هذا ليس ملف بنك صالحًا.', 'err'); } };
    const ins = el.querySelector('.ins'); if (ins) ins.onclick = doInstall;
    el.querySelector('.out').onclick = async () => { await logout(); route(); };
    const fo = await failedOps();
    if (fo.length) {
      const fbox = el.querySelector('.failed');
      fbox.appendChild(h(`<div class="note warn">${count(fo.length, 'عملية')} لم تُحفظ على الخادم. <button class="link clr">إخفاء</button></div>`));
      fbox.querySelector('.clr').onclick = async () => { await clearFailed(); fbox.innerHTML = ''; };
    }
  }
};

function exportDialog() {
  const m = modal(`<h3>${E(T('export_bank'))}</h3><p class="muted">ملف واحد تفتحه على أي جهاز من صفحة «حسابي» ← «${E(T('import_bank'))}».</p><div class="form">
    <label class="check"><input type="radio" name="w" value="all" checked> كل ما في البنك</label>
    <label class="check"><input type="radio" name="w" value="mine"> أسئلتي وامتحاناتي فقط</label>
    ${F.subject ? `<label class="check"><input type="radio" name="w" value="subj"> مادة ${E(subjName(F.subject))} فقط</label>` : ''}
    <label class="check"><input type="checkbox" class="wf"> مع ملفات الامتحانات (الملف أكبر)</label></div>
    <div class="row end"><button class="btn go">تنزيل</button></div>`);
  m.el.querySelector('.go').onclick = async () => {
    const w = m.el.querySelector('input[name=w]:checked').value; const withFiles = m.el.querySelector('.wf').checked;
    const filter = w === 'mine' ? (x) => mine(x) : w === 'subj' ? (x) => x.subject_id === F.subject : null;
    m.el.querySelector('.go').disabled = true;
    const blob = await exportBank({ withFiles, filter });
    download(blob, `زاد-المعلم-${new Date().toISOString().slice(0, 10)}.zad`); m.close();
  };
}

// ================= admin =================
VIEWS.admin = async () => {
  const m = main(); m.innerHTML = '';
  if (!isAdmin()) { m.innerHTML = `<div class="empty">${E(ERR.not_admin)}</div>`; return; }
  m.appendChild(h(`<div class="vhead"><h2>${E(T('nav_admin'))}</h2></div>`));
  const tabs = h(`<div class="tabs admin-tabs">${[['ov', 'نظرة عامة'], ['tch', 'المعلمون'], ['rep', 'البلاغات'], ['sb', 'المواد والكتب'], ['sch', 'المؤسسات وشعاراتها'], ['txt', 'نصوص الموقع']].map(([k, l], i) => `<button class="tab ${i ? '' : 'on'}" data-k="${k}">${l}</button>`).join('')}</div>`);
  m.appendChild(tabs);
  const box = h('<div class="admin-box"><div class="loading">…</div></div>'); m.appendChild(box);
  let data;
  try { data = await rpc('zad_admin_overview', { p_token: S.token }); } catch (e) { box.innerHTML = `<div class="empty">${E(errMsg(e))}</div>`; return; }
  const show = (k) => { tabs.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.k === k)); ADMIN[k](box, data); };
  tabs.querySelectorAll('.tab').forEach((t) => (t.onclick = () => show(t.dataset.k)));
  show('ov');
};
const ADMIN = {
  ov(box, d) {
    const c = d.counts;
    box.innerHTML = `<div class="stats big">${[['teachers', 'معلم', 'مسجَّلون'], ['active_week', 'معلم', 'دخلوا هذا الأسبوع'], ['questions', 'سؤال', 'في البنك'], ['exams', 'امتحان', 'كامل'], ['subjects', 'مادة', ''], ['books', 'كتاب', ''], ['reports', 'بلاغ', 'لم يُعالَج']].map(([k, w, l]) => `<div><b>${count(c[k], w)}</b><span>${l}</span></div>`).join('')}</div>
      <p class="muted">لإخفاء أو حذف أو تعديل أي سؤال أو امتحان: افتحه من صفحة الأسئلة أو الامتحانات واضغط ⋯ — كمدير ترى كل الخيارات على كل المحتوى.</p>`;
  },
  tch(box, d) {
    box.innerHTML = '';
    const tb = h(`<div class="tablewrap"><table class="admin-table"><thead><tr><th>الاسم</th><th>البريد</th><th>المدرسة</th><th>أسئلة</th><th>امتحانات</th><th>آخر دخول</th><th></th></tr></thead><tbody></tbody></table></div>`);
    for (const t of d.teachers) {
      const tr = h(`<tr class="${t.disabled ? 'off' : ''}"><td>${E(t.name)}${t.is_admin ? ' <span class="tag">مدير</span>' : ''}${t.disabled ? ' <span class="tag warn">موقوف</span>' : ''}</td><td dir="ltr">${E(t.email)}</td><td>${E(t.school || '')}</td><td>${toArabicDigits(t.questions)}</td><td>${toArabicDigits(t.exams)}</td><td>${t.last_seen ? fmtDate(t.last_seen) : '—'}</td><td><button class="btn sm ghost act">⋯</button></td></tr>`);
      tr.querySelector('.act').onclick = (ev) => popMenu(ev.currentTarget, [
        { label: 'عرض أسئلته', run: () => { F.teacher = t.id; go('#/'); } },
        { label: t.disabled ? 'تفعيل الحساب' : 'إيقاف الحساب', danger: !t.disabled, run: () => adminTeacher(t.id, { disabled: !t.disabled }) },
        { label: t.is_admin ? 'إزالة صلاحية المدير' : 'جعله مديرًا', run: () => adminTeacher(t.id, { is_admin: !t.is_admin }) },
        { label: 'تعيين كلمة سر جديدة', run: async () => { const p = await ask('كلمة السر الجديدة لهذا المعلم (ستة أحرف على الأقل)'); if (p) { if (p.length < 6) return toast(ERR.short_password, 'err'); adminTeacher(t.id, { new_password: p }); } } },
      ]);
      tb.querySelector('tbody').appendChild(tr);
    }
    box.appendChild(tb);
  },
  rep(box, d) {
    box.innerHTML = d.reports.length ? '' : '<div class="empty">لا توجد بلاغات مفتوحة.</div>';
    for (const r of d.reports) {
      const q = r.question_id && S.questions.get(r.question_id); const e = r.exam_id && S.exams.get(r.exam_id);
      const el = h(`<div class="card rep"><div class="muted small">${E(r.by || '')} — ${fmtDate(r.created_at)}</div><p><b>${E(r.note || '')}</b></p>${q ? `<div class="qhtml mini">${sanitize(q.body_html)}</div>` : ''}${e ? `<div>امتحان: ${E(e.title || '')}</div>` : ''}<div class="row"><button class="btn sm ghost open">فتح</button><button class="btn sm res">تمّت المعالجة</button></div></div>`);
      el.querySelector('.open').onclick = () => { if (q) { F.q = ''; editQuestion(q); } else if (e) go('#/exam/' + e.id); };
      el.querySelector('.res').onclick = async () => { await rpc('zad_admin_resolve', { p_token: S.token, p_report: r.id }); el.remove(); };
      box.appendChild(el);
    }
  },
  sb(box) {
    box.innerHTML = '';
    const add = h('<div class="row"><button class="btn adds">+ مادة جديدة</button></div>'); box.appendChild(add);
    add.querySelector('.adds').onclick = async () => { const n = await ask('اسم المادة'); if (n) { await addSubject(n); ADMIN.sb(box); } };
    for (const s of subjects()) {
      const el = h(`<div class="card sbrow"><div class="row"><b class="grow">${E(s.name)}</b><label class="small">الترتيب <input class="srt" type="number" value="${s.sort}" style="width:70px"></label><button class="btn sm ghost ren">إعادة تسمية</button><button class="btn sm ghost addb">+ كتاب</button><button class="btn sm ghost danger del">حذف</button></div><div class="books">${booksOf(s.id).map((b) => `<span class="tag bk" data-id="${b.id}">${E(b.name)} <button class="link rb">تعديل</button> <button class="link db">×</button></span>`).join('') || '<span class="muted small">لا كتب بعد</span>'}</div></div>`);
      el.querySelector('.srt').onchange = async (e) => { await updateRow('subject', { id: s.id, sort: +e.target.value }); };
      el.querySelector('.ren').onclick = async () => { const n = await ask('الاسم الجديد', { value: s.name }); if (n) { await updateRow('subject', { id: s.id, name: n }); ADMIN.sb(box); } };
      el.querySelector('.addb').onclick = async () => { const n = await ask('اسم الكتاب'); if (n) { await addBook(s.id, n); ADMIN.sb(box); } };
      el.querySelector('.del').onclick = async () => { if (await confirmBox(`حذف مادة «${s.name}»؟ أسئلتها تبقى لكن تختفي المادة من القوائم.`, 'حذف')) { await updateRow('subject', { id: s.id, deleted: true }); ADMIN.sb(box); } };
      el.querySelectorAll('.bk').forEach((bk) => {
        const b = S.books.get(bk.dataset.id);
        bk.querySelector('.rb').onclick = async () => { const n = await ask('اسم الكتاب', { value: b.name }); if (n) { await updateRow('book', { id: b.id, name: n }); ADMIN.sb(box); } };
        bk.querySelector('.db').onclick = async () => { if (await confirmBox(`حذف كتاب «${b.name}»؟`, 'حذف')) { await updateRow('book', { id: b.id, deleted: true }); ADMIN.sb(box); } };
      });
      box.appendChild(el);
    }
  },
  sch(box) {
    box.innerHTML = '<p class="muted">شعار كل مؤسسة يظهر في رأس ورقة الامتحان لمعلميها. يستطيع معلمو المؤسسة رفع شعارها بأنفسهم من صفحة «ورقة الامتحان».</p>';
    const add = h('<div class="row"><button class="btn adds">+ مؤسسة جديدة</button></div>'); box.appendChild(add);
    add.querySelector('.adds').onclick = async () => { const n = await ask('اسم المؤسسة'); if (n) { try { await saveSchool({ name: n }); ADMIN.sch(box); } catch (e) { toast(errMsg(e), 'err'); } } };
    for (const sc of schoolList()) {
      const n = [...S.teachers.values()].filter((t) => t.school && norm(t.school) === norm(sc.name)).length;
      const el = h(`<div class="card schrow"><div class="logobox">${sc.logo ? `<img src="${E(sc.logo)}" alt="">` : '<span class="muted small">لا شعار</span>'}</div>
        <div class="grow"><b>${E(sc.name)}</b><div class="muted small">${count(n, 'معلم')}</div></div>
        <label class="btn sm ghost">رفع شعار<input type="file" accept="image/*" hidden></label>${sc.logo ? '<button class="btn sm ghost rml">إزالة الشعار</button>' : ''}<button class="btn sm ghost ren">إعادة تسمية</button><button class="btn sm ghost danger del">حذف</button></div>`);
      el.querySelector('input').onchange = async (e) => { const f = e.target.files[0]; if (f && (await uploadSchoolLogo(sc.name, f))) ADMIN.sch(box); };
      const rml = el.querySelector('.rml'); if (rml) rml.onclick = async () => { await saveSchool({ id: sc.id, logo: '' }); ADMIN.sch(box); };
      el.querySelector('.ren').onclick = async () => { const nn = await ask('الاسم الجديد', { value: sc.name }); if (nn) { await saveSchool({ id: sc.id, new_name: nn }); ADMIN.sch(box); } };
      el.querySelector('.del').onclick = async () => { if (await confirmBox(`حذف «${sc.name}» من القائمة؟`, 'حذف')) { await saveSchool({ id: sc.id, deleted: true }); ADMIN.sch(box); } };
      box.appendChild(el);
    }
  },
  txt(box) {
    box.innerHTML = '<p class="muted">عدّل أي عبارة في الموقع. اترك الخانة فارغة لترجع العبارة الأصلية. «إعلان» يظهر شريطًا أعلى كل الصفحات لكل المعلمين.</p>';
    const LBL = { announcement: 'إعلان أعلى الموقع', contact_whatsapp: 'رقم واتساب للتواصل (مع رمز الدولة)', contact_text: 'نص صفحة التواصل', app_name: 'اسم التطبيق', app_tagline: 'وصف قصير', footer_text: 'نص أسفل الصفحة' };
    const form = h('<div class="form texts"></div>');
    for (const [g, keys] of GROUPS) {
      const sec = h(`<details ${g === 'عام' ? 'open' : ''}><summary>${E(g)}</summary></details>`);
      for (const k of keys) {
        const cur = S.texts[k] ?? '';
        const long = (DEFAULTS[k] || '').length > 50 || k === 'announcement' || k === 'contact_text';
        sec.appendChild(h(`<label>${E(LBL[k] || DEFAULTS[k] || k)}${long ? `<textarea data-k="${k}" rows="2" placeholder="${E(DEFAULTS[k] || '')}">${E(cur)}</textarea>` : `<input data-k="${k}" value="${E(cur)}" placeholder="${E(DEFAULTS[k] || '')}">`}</label>`));
      }
      form.appendChild(sec);
    }
    const save = h('<div class="row end sticky-actions"><button class="btn big">حفظ النصوص</button></div>');
    box.appendChild(form); box.appendChild(save);
    save.querySelector('button').onclick = async () => {
      const t = {}; form.querySelectorAll('[data-k]').forEach((i) => { const k = i.dataset.k; const v = i.value.trim(); if (v !== (S.texts[k] ?? '')) t[k] = v; });
      if (!Object.keys(t).length) return toast('لا تغييرات');
      try { await rpc('zad_admin_texts', { p_token: S.token, p_texts: t }); await sync(); toast('تم حفظ النصوص', 'ok'); renderChrome(); }
      catch (e) { toast(errMsg(e), 'err'); }
    };
  },
};
async function adminTeacher(id, patch) {
  try { await rpc('zad_admin_teacher', { p_token: S.token, p_id: id, p_patch: patch }); toast('تم', 'ok'); VIEWS.admin().then(() => $('.admin-tabs [data-k="tch"]')?.click()); }
  catch (e) { toast(errMsg(e), 'err'); }
}

// ================= chrome & routing =================
const NAV = [['#/', 'nav_bank', 'M4 5h16M4 12h16M4 19h10'], ['#/exams', 'nav_exams', 'M6 3h9l5 5v13H6zM14 3v6h6'], ['#/import', 'nav_import', 'M12 16V4m0 0l-5 5m5-5l5 5M5 20h14'], ['#/paper', 'nav_paper', 'M7 3h10v18H7zM10 8h4M10 12h4M10 16h2'], ['#/account', 'nav_account', 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-4 4-6 8-6s7 2 8 6']];
function renderChrome() {
  document.title = T('app_name');
  $('#brand-name').textContent = T('app_name');
  $('#brand-tag').textContent = T('app_tagline');
  $('#footer').textContent = T('footer_text');
  const nav = [...NAV]; if (isAdmin()) nav.push(['#/admin', 'nav_admin', 'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z']);
  const html = nav.map(([href, k, d]) => `<a href="${href}" data-href="${href}"><svg viewBox="0 0 24 24"><path d="${d}"/></svg><span>${E(T(k))}</span>${k === 'nav_paper' ? '<i class="badge" id="paper-count"></i>' : ''}</a>`).join('');
  $('#nav').innerHTML = html; $('#bnav').innerHTML = html.replace(/id="paper-count"/, 'id="paper-count2"');
  const ann = T('announcement'); $('#announce').hidden = !ann; $('#announce').textContent = ann;
  updateNav();
}
function updateNav() {
  const hash = location.hash || '#/';
  $$('#nav a, #bnav a').forEach((a) => { const hr = a.dataset.href; a.classList.toggle('on', hr === '#/' ? hash === '#/' || hash === '' : hash.startsWith(hr)); });
  const n = PAPER ? PAPER.items.length : 0;
  for (const id of ['paper-count', 'paper-count2']) { const b = document.getElementById(id); if (b) { b.textContent = n ? toArabicDigits(n) : ''; b.hidden = !n; } }
  const st = $('#sync');
  st.className = 'sync ' + (!S.online ? 'off' : S.syncing ? 'busy' : S.outbox.length ? 'pend' : 'ok');
  st.title = !S.online ? T('offline_note') : S.syncing ? 'جارٍ التحديث…' : S.outbox.length ? 'بانتظار الإرسال' : 'محدّث';
  st.textContent = !S.online ? 'بلا إنترنت' : S.syncing ? 'تحديث…' : S.outbox.length ? toArabicDigits(S.outbox.length) + ' بانتظار الإرسال' : '';
  $('#offline-note').hidden = S.online; $('#offline-note').textContent = T('offline_note');
  $('#acct').textContent = S.me ? S.me.name.split(' ')[0] : T('login');
}
function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
function route() {
  const hash = location.hash || '#/';
  updateNav(); window.scrollTo(0, 0);
  const [, view, arg] = hash.match(/^#\/?([a-z]*)\/?(.*)$/) || [];
  const fn = { '': VIEWS.bank, review: VIEWS.review, exams: VIEWS.exams, exam: VIEWS.exam, import: VIEWS.import, paper: VIEWS.paper, account: VIEWS.account, admin: VIEWS.admin }[view || ''] || VIEWS.bank;
  fn(arg);
}
window.addEventListener('hashchange', route);

// re-render lists after a sync without losing the page
let lastSig = '';
onChange(() => {
  updateNav();
  const sig = [S.questions.size, S.exams.size, S.subjects.size, S.books.size, S.since, !!S.me].join('|');
  if (sig !== lastSig) {
    const first = !lastSig; lastSig = sig;
    if (first) return;
    renderChrome();
    const hash = location.hash || '#/';
    if (hash.startsWith('#/review') || hash.startsWith('#/exam/')) { route(); return; }
    if (hash === '#/' || hash === '' || hash.startsWith('#/exams')) { const kind = hash.startsWith('#/exams') ? 'exams' : 'bank'; const f = $('.filters'); if (f) { f.replaceWith(filterBar(kind)); renderList(kind); } }
  }
});

// 5 quick taps on the logo open the admin page
let taps = [];
function logoTaps() { const now = Date.now(); taps = taps.filter((t) => now - t < 2000); taps.push(now); if (taps.length >= 5) { taps = []; go(isAdmin() ? '#/admin' : '#/account'); } }

// files shared to the app / opened via launch queue
if ('launchQueue' in window) window.launchQueue.setConsumer(async (p) => { if (p.files && p.files.length) { window.__pendingImport = await Promise.all(p.files.map((f) => f.getFile())); go('#/import'); } });

async function start() {
  await loadLocal();
  await loadPaper();
  window.__lastImport = (await kvGet('lastImport')) || {};
  $('#logo').addEventListener('click', logoTaps);
  $('#acct').onclick = () => go('#/account');
  $('#sync').onclick = () => sync();
  $('#install').onclick = doInstall; $('#install span').textContent = T('install_app'); updateInstall();
  window.matchMedia('(display-mode: standalone)').addEventListener?.('change', updateInstall);
  renderChrome();
  route();
  await sync();
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 120000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
start();
