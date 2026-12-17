// App state, offline storage and sync with the server
import { idb } from './db.js?v=202612171220';
import { rpc, upload, download, ApiError } from './api.js?v=202612171220';
import { uuid } from './text.js?v=202612171220';

export const S = {
  token: null, me: null, since: null, texts: {},
  schools: new Map(), subjects: new Map(), books: new Map(), teachers: new Map(), questions: new Map(), exams: new Map(),
  outbox: [], online: navigator.onLine, syncing: false, lastSync: null, listeners: new Set(),
};
const emit = () => S.listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
export const onChange = (f) => S.listeners.add(f);

export async function loadLocal() {
  const [token, me, since, texts, lastSync] = await Promise.all(['token', 'me', 'since', 'texts', 'lastSync'].map((k) => idb.get('kv', k)));
  Object.assign(S, { token: token || null, me: me || null, since: since || null, texts: texts || {}, lastSync: lastSync || null });
  for (const name of ['schools', 'subjects', 'books', 'teachers', 'questions', 'exams']) {
    S[name] = new Map((await idb.all(name)).map((r) => [r.id, r]));
  }
  S.outbox = (await idb.all('outbox')).sort((a, b) => a.seq - b.seq);
}

async function setKV(k, v) { S[k] = v; await idb.put('kv', v, k); }

export async function setSession(token, me) {
  await setKV('token', token); await setKV('me', me);
  // a different account may see different private items: re-pull everything
  await setKV('since', null);
  emit();
}

export async function logout() {
  if (S.token) rpc('zad_logout', { p_token: S.token }).catch(() => {});
  await setKV('token', null); await setKV('me', null); await setKV('since', null);
  // drop other teachers' private copies and my pending ops are kept for next login
  emit();
}

let pulling = null;
export function sync() { if (!pulling) pulling = doSync().finally(() => { pulling = null; }); return pulling; }

async function doSync() {
  if (!navigator.onLine) { S.online = false; emit(); return; }
  S.syncing = true; emit();
  try {
    await flushOutbox();
    const full = !S.since;
    const r = await rpc('zad_pull', { p_token: S.token, p_since: S.since });
    S.online = true;
    if (S.token && !r.me) { await setKV('token', null); await setKV('me', null); }
    else if (r.me) await setKV('me', r.me);
    await setKV('texts', r.texts || {});
    for (const name of ['schools', 'subjects', 'books']) {
      const rows = r[name] || []; for (const x of rows) S[name].set(x.id, x);
      await idb.putMany(name, rows);
    }
    if (r.teachers) { S.teachers = new Map(r.teachers.map((t) => [t.id, t])); await idb.clear('teachers'); await idb.putMany('teachers', r.teachers); }
    for (const name of ['questions', 'exams']) {
      const rows = r[name] || [];
      if (full) {
        // full refresh: keep only imported/pending local rows
        const keep = [...S[name].values()].filter((x) => x._local || x._pending);
        S[name] = new Map(keep.map((x) => [x.id, x]));
        await idb.clear(name); await idb.putMany(name, keep);
      }
      const put = [], del = [];
      for (const x of rows) { if (x.gone) { S[name].delete(x.id); del.push(x.id); } else { delete x.gone; S[name].set(x.id, x); put.push(x); } }
      if (put.length) await idb.putMany(name, put);
      if (del.length) await idb.delMany(name, del);
    }
    await setKV('since', r.now);
    await setKV('lastSync', new Date().toISOString());
  } catch (e) {
    if (e.code === 'offline') S.online = false; else console.warn(e);
  } finally { S.syncing = false; emit(); }
}

// ===== outbox =====
let seq = Date.now();
export async function queue(op) {
  op.id = op.id || uuid(); op.seq = seq++;
  S.outbox.push(op); await idb.put('outbox', op); emit();
  if (navigator.onLine) flushOutbox().then(emit);
}

let flushing = null;
function flushOutbox() { if (!flushing) flushing = doFlush().finally(() => { flushing = null; }); return flushing; }

async function doFlush() {
  while (S.outbox.length) {
    if (!S.token) return;
    const op = S.outbox[0];
    try {
      await runOp(op);
      S.outbox.shift(); await idb.del('outbox', op.id);
    } catch (e) {
      if (e.code === 'offline') { S.online = false; return; }
      if (e.code === 'not_logged_in') return;
      console.warn('op failed', op, e);
      op.error = e.message; S.outbox.shift(); await idb.del('outbox', op.id);
      const failed = (await idb.get('kv', 'failed')) || []; failed.push(op); await idb.put('kv', failed, 'failed');
    }
  }
}

async function remap(kind, from, to) {
  if (from === to) return;
  const field = kind === 'subject' ? 'subject_id' : 'book_id';
  const coll = kind === 'subject' ? S.subjects : S.books;
  const local = coll.get(from); coll.delete(from); await idb.del(kind === 'subject' ? 'subjects' : 'books', from);
  if (local) { local.id = to; }
  for (const name of ['questions', 'exams', 'books']) for (const x of S[name].values()) if (x[field] === from) { x[field] = to; await idb.put(name, x); }
  for (const op of S.outbox) {
    const fix = (o) => { if (o && o[field] === from) o[field] = to; };
    fix(op); fix(op.exam); (op.questions || []).forEach(fix); fix(op.row);
    await idb.put('outbox', op);
  }
}

async function runOp(op) {
  const T = S.token;
  if (op.type === 'subject') {
    const r = await rpc('zad_add_subject', { p_token: T, p_name: op.name, p_id: op.sid });
    await remap('subject', op.sid, r.id); S.subjects.set(r.id, r); await idb.put('subjects', r);
  } else if (op.type === 'book') {
    const r = await rpc('zad_add_book', { p_token: T, p_subject: op.subject_id, p_name: op.name, p_author: op.author || null, p_id: op.bid });
    await remap('book', op.bid, r.id); S.books.set(r.id, r); await idb.put('books', r);
  } else if (op.type === 'save') {
    const exam = op.exam ? { ...op.exam } : null;
    if (exam && exam.file_key) {
      const blob = await idb.get('files', exam.file_key);
      if (blob) {
        const ticket = await rpc('zad_ticket', { p_token: T });
        const ext = (exam.file_name || '').split('.').pop().toLowerCase() || 'docx';
        const path = `t/${ticket}/${uuid()}.${ext}`;
        await upload(path, blob, exam.file_type);
        exam.file_path = path;
        await idb.put('files', blob, path); await idb.del('files', exam.file_key);
        const local = S.exams.get(exam.id); if (local) { local.file_path = path; delete local.file_key; await idb.put('exams', local); }
      }
      delete exam.file_key;
    }
    await rpc('zad_save', { p_token: T, p_exam: exam, p_questions: op.questions || [] });
    for (const q of op.questions || []) { const l = S.questions.get(q.id); if (l) { delete l._pending; await idb.put('questions', l); } }
    if (exam) { const l = S.exams.get(exam.id); if (l) { delete l._pending; await idb.put('exams', l); } }
  } else if (op.type === 'update') {
    await rpc('zad_update', { p_token: T, p_kind: op.kind, p_row: op.row });
  } else if (op.type === 'report') {
    await rpc('zad_report', { p_token: T, p_question: op.question_id || null, p_exam: op.exam_id || null, p_note: op.note });
  }
}

// ===== local writes (applied now, sent when online) =====
export async function addSubject(name) {
  name = name.trim();
  const ex = [...S.subjects.values()].find((s) => !s.deleted && s.name === name); if (ex) return ex;
  const s = { id: uuid(), name, sort: 100, deleted: false, _pending: true };
  S.subjects.set(s.id, s); await idb.put('subjects', s);
  await queue({ type: 'subject', sid: s.id, name });
  return s;
}
export async function addBook(subject_id, name, author) {
  name = name.trim();
  const ex = [...S.books.values()].find((b) => !b.deleted && b.subject_id === subject_id && b.name === name); if (ex) return ex;
  const b = { id: uuid(), subject_id, name, author: author || null, sort: 100, deleted: false, _pending: true };
  S.books.set(b.id, b); await idb.put('books', b);
  await queue({ type: 'book', bid: b.id, subject_id, name, author });
  return b;
}

export async function saveImport(exam, questions, fileBlob) {
  const now = new Date().toISOString();
  if (exam) {
    if (fileBlob) { exam.file_key = 'local:' + uuid(); await idb.put('files', fileBlob, exam.file_key); }
    const local = { ...exam, teacher_id: S.me.id, created_at: now, updated_at: now, deleted: false, hidden: false, _pending: true };
    S.exams.set(local.id, local); await idb.put('exams', local);
  }
  const qs = questions.map((q) => ({ ...q, teacher_id: S.me.id, created_at: now, updated_at: now, deleted: false, hidden: false, _pending: true }));
  for (const q of qs) S.questions.set(q.id, q);
  await idb.putMany('questions', qs);
  const strip = (o) => { const c = { ...o }; for (const k of Object.keys(c)) if (k.startsWith('_') || ['teacher_id', 'created_at', 'updated_at', 'deleted', 'hidden', 'text'].includes(k)) delete c[k]; return c; };
  await queue({ type: 'save', exam: exam ? strip({ ...exam }) : null, questions: qs.map(strip) });
  emit();
}

export async function updateRow(kind, row) {
  const coll = kind === 'question' ? S.questions : kind === 'exam' ? S.exams : kind === 'subject' ? S.subjects : S.books;
  const store = kind === 'question' ? 'questions' : kind === 'exam' ? 'exams' : kind === 'subject' ? 'subjects' : 'books';
  const cur = coll.get(row.id);
  if (cur) {
    Object.assign(cur, row, { updated_at: new Date().toISOString() });
    if (cur.deleted) { coll.delete(cur.id); await idb.del(store, cur.id); } else await idb.put(store, cur);
  }
  if (cur && cur._local) { emit(); return; }
  await queue({ type: 'update', kind, row });
}

export const report = (question_id, exam_id, note) => queue({ type: 'report', question_id, exam_id, note });

// ===== exam files (cached for offline) =====
export async function examFile(exam) {
  const key = exam.file_path || exam.file_key;
  if (!key) return null;
  let blob = await idb.get('files', key);
  if (!blob && exam.file_path) { blob = await download(exam.file_path); await idb.put('files', blob, exam.file_path); }
  return blob;
}
export async function isCached(exam) { const k = exam.file_path || exam.file_key; return k ? !!(await idb.get('files', k)) : false; }

// ===== export / import of the bank as one file =====
export async function exportBank({ withFiles, filter }) {
  const qs = [...S.questions.values()].filter(filter || (() => true));
  const exIds = new Set(qs.map((q) => q.exam_id).filter(Boolean));
  const exams = [...S.exams.values()].filter((e) => (filter ? exIds.has(e.id) || filter({ ...e, _isExam: true }) : true));
  const files = {};
  if (withFiles) for (const e of exams) {
    try {
      const b = await examFile(e); if (!b) continue;
      const buf = new Uint8Array(await b.arrayBuffer()); let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      files[e.id] = { type: b.type, data: btoa(s) };
    } catch {}
  }
  const data = { app: 'zad', version: 1, exported_at: new Date().toISOString(), subjects: [...S.subjects.values()], books: [...S.books.values()], teachers: [...S.teachers.values()], exams, questions: qs, files };
  const json = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const gz = await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  return new Blob([gz], { type: 'application/octet-stream' });
}

export async function importBank(file) {
  let txt;
  try { txt = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text(); }
  catch { txt = await file.text(); }
  const d = JSON.parse(txt);
  if (d.app !== 'zad') throw new Error('bad_file');
  let n = 0;
  for (const s of d.subjects || []) if (!S.subjects.has(s.id)) { S.subjects.set(s.id, s); await idb.put('subjects', s); }
  for (const b of d.books || []) if (!S.books.has(b.id)) { S.books.set(b.id, b); await idb.put('books', b); }
  for (const t of d.teachers || []) if (!S.teachers.has(t.id)) { S.teachers.set(t.id, t); await idb.put('teachers', t); }
  for (const e of d.exams || []) if (!S.exams.has(e.id)) {
    const f = d.files && d.files[e.id];
    if (f) { const bin = atob(f.data); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); await idb.put('files', new Blob([u], { type: f.type }), e.file_path || ('local:' + e.id)); if (!e.file_path) e.file_key = 'local:' + e.id; }
    e._local = true; S.exams.set(e.id, e); await idb.put('exams', e);
  }
  for (const q of d.questions || []) if (!S.questions.has(q.id)) { q._local = true; S.questions.set(q.id, q); await idb.put('questions', q); n++; }
  emit();
  return n;
}

export async function failedOps() { return (await idb.get('kv', 'failed')) || []; }
export async function clearFailed() { await idb.put('kv', [], 'failed'); }

export async function kvGet(k) { return idb.get('kv', k); }
export async function kvSet(k, v) { return idb.put('kv', v, k); }

window.addEventListener('online', () => { S.online = true; emit(); sync(); });
window.addEventListener('offline', () => { S.online = false; emit(); });
export { ApiError };

export async function saveSchool(args) {
  const r = await rpc('zad_school', { p_token: S.token, p_name: args.name || null, p_logo: args.logo ?? null, p_id: args.id || null, p_new_name: args.new_name || null, p_deleted: args.deleted ?? null });
  S.schools.set(r.id, { id: r.id, name: r.name, logo: r.logo, deleted: r.deleted, updated_at: r.updated_at });
  await idb.put('schools', S.schools.get(r.id)); emit();
  return r;
}
