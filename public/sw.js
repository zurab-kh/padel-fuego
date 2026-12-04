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

// Forced update (keep equal to FORCE in server.js): a device whose kept copy is older than this epoch drops it —
// every release cache and the pointer — and its open windows reload straight from the server into the current
// release. Reaches every installed copy, even one whose own page-side updater is stuck: the browser checks this
// file on each visit by itself.
const FORCE = 1;

async function forceRefresh() {
  const meta = await caches.open(META);
  const r = await meta.match('/__force');
  const had = r ? Number(await r.text()) || 0 : 0;
  if (had >= FORCE) return false;
  let dropped = false;
  for (const k of await caches.keys()) if (/^pf-[0-9a-f]{10}$/.test(k)) { await caches.delete(k); dropped = true; }
  await meta.delete('/__current');
  current = null;
  await meta.put('/__force', new Response(String(FORCE)));
  return dropped;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  const done = (async () => {
    await self.clients.claim();
    try { return await forceRefresh(); } catch (err) { return false; }   // keep serving: the page-side updater still works
  })();
  e.waitUntil(done.then(() => {}));
  // Reload the open windows only once activation is over, and never wait for it: a window's reload is a request
  // to this worker, which the browser holds until activation ends — waiting on it here would hang both (Safari).
  done.then((reload) => {
    if (!reload) return;   // a first install has nothing old to drop and nothing to reload
    setTimeout(async () => {
      for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
    }, 50);
  });
});
self.addEventListener('message', (e) => {
  if (e.data && e.data.t === 'use' && typeof e.data.v === 'string') current = e.data.v;
  if (e.data && e.data.t === 'reset') current = null;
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
