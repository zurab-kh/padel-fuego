// Release updates for the installed game (PWA).
// The server publishes /asset-manifest.json: a content hash per file and a release version. The page compares
// it with the installed release; only files whose hash changed are downloaded (unchanged ones are copied from
// the current cache), with byte-level progress, into a new cache. Then the service worker is pointed at it and
// the page reloads into the new version, which shows "What's new".
const ls = {
  get(k) { try { return localStorage.getItem('pf_' + k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('pf_' + k, v); } catch (e) { /* ignore */ } },
};

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', css: 'text/css', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp3: 'audio/mpeg', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' };
const typeOf = (p) => TYPES[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';

export function createUpdater({ ui, busy, onDeferred }) {
  const swOK = 'serviceWorker' in navigator && 'caches' in window && (location.protocol === 'https:' || /[#&]sw\b/.test(location.hash));
  let running = false, deferred = null, reg = null;

  async function manifest() {
    const r = await fetch('/asset-manifest.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('manifest ' + r.status);
    const m = await r.json();
    if (!m || typeof m.version !== 'string' || !m.files) throw new Error('bad manifest');
    return m;
  }

  async function point(version) {
    const meta = await caches.open('pf-meta');
    await meta.put('/__current', new Response(version));
    const sw = (reg && (reg.active || reg.waiting || reg.installing)) || (navigator.serviceWorker && navigator.serviceWorker.controller);
    if (sw) sw.postMessage({ t: 'use', v: version });
  }

  async function download(path, f, onBytes) {
    const r = await fetch(path + '?pfu=' + f.h, { cache: 'no-cache' });   // ?pfu: past the service worker, straight to the server
    if (!r.ok) throw new Error(path + ' ' + r.status);
    let buf;
    if (r.body && r.body.getReader) {
      const rd = r.body.getReader(), parts = []; let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes(value.length); }
      buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    } else { buf = new Uint8Array(await r.arrayBuffer()); onBytes(buf.length); }
    return new Response(buf, { headers: { 'Content-Type': typeOf(path), ETag: '"' + f.h + '"' } });
  }

  async function install(m, silent) {
    const prev = (() => { try { return JSON.parse(ls.get('manifest') || 'null'); } catch (e) { return null; } })();
    const cache = await caches.open('pf-' + m.version);
    const old = prev && prev.version !== m.version ? await caches.open('pf-' + prev.version) : null;
    const todo = [];
    for (const [path, f] of Object.entries(m.files)) {
      const have = await cache.match(path);
      if (have && have.headers.get('ETag') === '"' + f.h + '"') continue;
      if (old && prev.files[path] && prev.files[path].h === f.h) {
        const r = await old.match(path);
        if (r) { await cache.put(path, r); continue; }
      }
      todo.push([path, f]);
    }
    const total = todo.reduce((a, [, f]) => a + f.s, 0);
    let got = 0;
    if (!silent) ui.start({ total, files: todo.length, version: m.version });
    // a few parallel downloads; progress counts decoded bytes against the manifest sizes
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const [path, f] = todo[next++];
        const res = await download(path, f, (n) => { got += n; if (!silent) ui.progress(Math.min(1, total ? got / total : 1), got, total); });
        await cache.put(path, res);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    await point(m.version);
    ls.set('ver', m.version); ls.set('manifest', JSON.stringify(m));
    for (const k of await caches.keys()) if (/^pf-[0-9a-f]{10}$/.test(k) && k !== 'pf-' + m.version) await caches.delete(k);
    return { changed: todo.length, bytes: total };
  }

  async function check(reason) {
    if (running) return;
    running = true;
    try {
      const m = await manifest();
      const installed = ls.get('ver');
      if (!swOK) {
        // no service worker (old browser / http): the page itself is always fresh; just announce what's new
        if (installed && installed !== m.version) { ls.set('whatsnew', '1'); ls.set('ver', m.version); ui.whatsNew(); }
        else if (!installed) ls.set('ver', m.version);
        return;
      }
      if (installed === m.version && await caches.has('pf-' + m.version)) { await point(m.version); return; }
      if (!installed) {                                              // first visit: cache quietly in the background
        await install(m, true);
        if (ls.get('tut1') || ls.get('name')) ui.whatsNew();         // played before this system existed: show once
        return;
      }
      if (busy()) { deferred = m.version; onDeferred && onDeferred(); return; }
      ui.open();
      const res = await install(m, false);
      ls.set('whatsnew', '1');
      ui.finish(res);
      setTimeout(() => location.reload(), 900);
    } catch (e) {
      console.warn('update check failed', reason, e);
      ui.fail && ui.fail(e);
    } finally { running = false; }
  }

  async function start() {
    if (swOK) {
      try { reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' }); } catch (e) { console.warn('sw', e); }
    }
    if (ls.get('whatsnew') === '1') { ls.set('whatsnew', '0'); ui.whatsNew(); }
    check('boot');
    setInterval(() => { if (!document.hidden) check('poll'); }, 120000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check('visible'); });
  }

  return {
    start,
    check,
    // call when a match ends / the player is back in the menu
    resume() { if (deferred && !busy()) { deferred = null; check('resume'); } },
    get version() { return ls.get('ver'); },
  };
}
