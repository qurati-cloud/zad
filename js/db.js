// Tiny IndexedDB wrapper
const STORES = ['kv', 'schools', 'subjects', 'books', 'teachers', 'questions', 'exams', 'files', 'outbox'];
let dbp;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open('zad', 2);
    r.onupgradeneeded = () => {
      for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, s === 'kv' || s === 'files' ? undefined : { keyPath: 'id' });
    };
    r.onsuccess = () => {
      const db = r.result;
      // a newer version of the app was opened in another tab: let it upgrade, then reload this one
      db.onversionchange = () => { db.close(); location.reload(); };
      res(db);
    };
    r.onblocked = () => {
      const m = document.getElementById('main');
      if (m) m.innerHTML = '<div class="note">نسخة جديدة من التطبيق جاهزة. أغلق صفحات «زاد المعلم» الأخرى المفتوحة، أو حدّثها، ليكتمل التحديث.</div>';
    };
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode); const s = t.objectStore(store);
    let out; Promise.resolve(fn(s)).then((v) => { out = v; });
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const idb = {
  get: (store, key) => tx(store, 'readonly', (s) => req(s.get(key))),
  all: (store) => tx(store, 'readonly', (s) => req(s.getAll())),
  put: (store, val, key) => tx(store, 'readwrite', (s) => { key === undefined ? s.put(val) : s.put(val, key); }),
  putMany: (store, vals) => tx(store, 'readwrite', (s) => { for (const v of vals) s.put(v); }),
  del: (store, key) => tx(store, 'readwrite', (s) => { s.delete(key); }),
  delMany: (store, keys) => tx(store, 'readwrite', (s) => { for (const k of keys) s.delete(k); }),
  clear: (store) => tx(store, 'readwrite', (s) => { s.clear(); }),
  keys: (store) => tx(store, 'readonly', (s) => req(s.getAllKeys())),
};
