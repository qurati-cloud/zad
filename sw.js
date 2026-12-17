// زاد المعلم — offline support
const VERSION = 'zad-202612171254';
const CORE = [
  './', 'index.html', 'manifest.webmanifest',
  'icons/mark.png', 'assets/basmala.png', 'assets/khair-logo.png', 'icons/logo-small.png', 'icons/favicon.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
const LAZY = ['vendor/pdfjs/pdf.mjs', 'vendor/pdfjs/pdf.worker.mjs'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(CORE);
    c.addAll(LAZY).catch(() => {});
    self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.hostname.endsWith('supabase.co')) return; // data goes through the app's own offline store
  if (url.origin === location.origin) {
    // network first for the app (fresh after updates), cache as fallback
    e.respondWith((async () => {
      try {
        const r = await fetch(req, { cache: 'no-cache' });
        if (r.ok) { const c = await caches.open(VERSION); c.put(req, r.clone()); }
        return r;
      } catch {
        return (await caches.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? caches.match('index.html') : Response.error());
      }
    })());
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith((async () => {
      const hit = await caches.match(req); if (hit) return hit;
      try { const r = await fetch(req); const c = await caches.open(VERSION); c.put(req, r.clone()); return r; } catch { return Response.error(); }
    })());
  }
});
