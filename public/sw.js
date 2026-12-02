// PADEL FUEGO service worker.
// Serves the installed release from Cache Storage (instant, offline-capable start). The page owns updates:
// it compares /asset-manifest.json with the installed release, downloads only the changed files into a new
// cache with a progress bar, switches the "current" pointer and reloads. Three.js and fonts from the CDN are
// immutable versioned URLs and are kept in their own cache.
const META = 'pf-meta';
const CDN = 'pf-cdn';
let current = null;

async function readCurrent() {
  if (current) return current;
  const c = await caches.open(META);
  const r = await c.match('/__current');
  current = r ? await r.text() : null;
  return current;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (e.data && e.data.t === 'use' && typeof e.data.v === 'string') current = e.data.v;
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    const p = url.pathname;
    if (p === '/asset-manifest.json' || p === '/sw.js' || p === '/healthz' || p.startsWith('/ws') || p.startsWith('/api/')) return;
    if (url.searchParams.has('pfu')) return;   // the updater downloading a new release: always the network, never the installed copy
    e.respondWith((async () => {
      const v = await readCurrent();
      if (v) {
        const c = await caches.open('pf-' + v);
        const hit = await c.match(p.endsWith('/') ? p + 'index.html' : p);
        if (hit) return hit;
      }
      return fetch(req);
    })());
  } else if (url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'fonts.gstatic.com' || url.hostname === 'fonts.googleapis.com') {
    e.respondWith((async () => {
      const c = await caches.open(CDN);
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === 'opaque') c.put(req, r.clone()).catch(() => {});
      return r;
    })());
  }
});
