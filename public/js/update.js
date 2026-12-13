// The installer and the boot sequence share one surface. Switch caches
// under it, carry the status across navigation and dismiss on first frame.
const ls = {
  get(k) { try { return localStorage.getItem('pf_' + k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('pf_' + k, v); } catch (e) { /* ignore */ } },
};
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', css: 'text/css', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp3: 'audio/mpeg', svg: 'image/svg+xml', glb: 'model/gltf-binary', webmanifest: 'application/manifest+json' };
const typeOf = (p) => TYPES[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ui = {
  carry:false,
  open(){
    $('upd').classList.remove('hidden');
    $('updTitle').textContent='Обновление игры';
    $('updSub').textContent='';
    this.paint(0);
  },
  notes(entries){
    const e=entries[0];
    if(!e)return;
    $('updKicker').textContent=e.v?'Версия '+e.v:'Fuego Engine';
    $('updSub').textContent=e.subtitle || e.title || '';
  },
  paint(pct){
    const n=Math.min(100,Math.max(0,Math.round(pct)));
    $('updPct').textContent=n;
    $('updBar').style.width=n+'%';
  },
  start(){this.paint(0);},
  progress(f){this.paint(f*85);},
  finish(){
    this.carry=true;
    this.paint(85);
    $('updTitle').textContent='Запуск игры';
  },
  boot(f){
    const floor=this.carry?Math.max(85,Number($('updPct').textContent)||0):0;
    this.paint(Math.max(floor,(this.carry?85:0)+f*(this.carry?15:100)));
  },
  release(){
    this.carry=false;
    this.paint(100);
    $('upd').classList.add('hidden');
    document.documentElement.classList.remove('pf-carry');
    ls.set('updSnap','');
  },
  fail(){
    if(!$('loading'))this.release();
    else {
      $('updTitle').textContent='Запуск игры';
      $('updSub').textContent='Обновление повторится при следующем подключении';
    }
  },
};

// ---------------------------------------------------------------- engine
function createUpdater() {
  const swOK = 'serviceWorker' in navigator && 'caches' in window && (location.protocol === 'https:' || /[#&]sw\b/.test(location.hash));
  let updating = false, running = false, deferred = null, reg = null, busy = () => false, inMatch = () => false, onDeferred = null, polling = false;
  let lastMove = 0, bootLabel='';
  let gateResolve; const gate = new Promise((r) => { gateResolve = r; });

  async function manifest(timeout = 3000) {
    const ac = 'AbortController' in window ? new AbortController() : null;
    const tm = ac ? setTimeout(() => ac.abort(), timeout) : 0;
    try {
      const r = await fetch('/asset-manifest.json', { cache: 'no-store', signal: ac ? ac.signal : undefined });
      if (!r.ok) throw new Error('manifest ' + r.status);
      const m = await r.json();
      if (!m || typeof m.version !== 'string' || !m.files) throw new Error('bad manifest');
      return m;
    } finally { clearTimeout(tm); }
  }
  async function changelog(local) {
    try { const r = await fetch(local ? '/changelog.json' : '/changelog.json?pfu=' + Date.now(), { cache: local ? 'default' : 'no-store' }); const j = await r.json(); return Array.isArray(j) ? j : []; } catch (e) { return []; }
  }
  // releases newer than the last one the player has seen
  function unseen(list) {
    let seen = ''; try { seen = JSON.parse(ls.get('seenNews') || '""'); } catch (e) { seen = ''; }
    const i = list.findIndex((e) => e.id === seen);
    return i < 0 ? list.slice(0, 1) : list.slice(0, Math.min(i, 3));
  }

  // what the player sees as the version, and the forced-update epoch this copy already went through
  function remember(m) { ls.set('label', typeof m.label === 'string' ? m.label : ''); ls.set('force', String(m.force | 0)); }
  const forced = (m) => (m.force | 0) > (Number(ls.get('force')) || 0);

  async function point(version) {
    const meta = await caches.open('pf-meta');
    await meta.put('/__current', new Response(version));
    const sw = (reg && (reg.active || reg.waiting || reg.installing)) || (navigator.serviceWorker && navigator.serviceWorker.controller);
    if (sw) sw.postMessage({ t: 'use', v: version });
  }

  // the file's identity: sha1(salt | bytes), first 16 hex digits — the same as the server's manifest
  async function hashOf(salt, buf) {
    if (!salt || !(window.crypto && crypto.subtle)) return null;
    const pre = new TextEncoder().encode(salt + '|'), all = new Uint8Array(pre.length + buf.length);
    all.set(pre); all.set(buf, pre.length);
    const d = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
    let h = ''; for (let i = 0; i < 8; i++) h += d[i].toString(16).padStart(2, '0');
    return h;
  }
  // a downloaded file must be exactly the one the manifest names (a deploy can briefly mix old and new servers):
  // checked, retried a few times, never stored if wrong
  async function download(path, f, onBytes, reuse, salt) {
    let lastErr = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await wait(1500 * attempt);
      try {
        let counted = 0;
        const res = await fetchOnce(path, f, (n) => { counted += n; lastMove = performance.now(); onBytes(n); }, reuse && attempt === 0);
        const h = await hashOf(salt, res.buf);
        if (h === null || h === f.h) return new Response(res.buf, { headers: { 'Content-Type': typeOf(path), ETag: '"' + f.h + '"' } });
        onBytes(-counted);
        lastErr = new Error(path + ' hash ' + h + ' ≠ ' + f.h);
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error(path);
  }
  async function fetchOnce(path, f, onBytes, reuse) {
    // updating: ?pfu goes past the service worker straight to the server. First install: a plain request, so the
    // files the browser has just downloaded for the game come out of its HTTP cache instead of the network again
    const ac = 'AbortController' in window ? new AbortController() : null;
    const tm = ac ? setTimeout(() => ac.abort(), 45000) : 0;   // a stalled transfer must not hang the update forever
    try {
    const r = reuse ? await fetch(path, { cache: 'default', signal: ac ? ac.signal : undefined }) : await fetch(path + '?pfu=' + f.h, { cache: 'no-cache', signal: ac ? ac.signal : undefined });
    if (!r.ok) throw new Error(path + ' ' + r.status);
    let buf;
    if (r.body && r.body.getReader) {
      const rd = r.body.getReader(), parts = []; let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes(value.length); }
      buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    } else { buf = new Uint8Array(await r.arrayBuffer()); onBytes(buf.length); }
    return { buf };
    } finally { clearTimeout(tm); }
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
    if (!silent) ui.start(total, todo.length);
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const [path, f] = todo[next++];
        const res = await download(path, f, (n) => { got += n; if (!silent) ui.progress(Math.max(0, Math.min(1, total ? got / total : 1)), Math.max(0, got), total); }, silent, m.salt);
        await cache.put(path, res);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    await point(m.version);
    ls.set('ver', m.version); ls.set('manifest', JSON.stringify(m)); remember(m);
    for (const k of await caches.keys()) if (/^pf-[0-9a-f]{10}$/.test(k) && k !== 'pf-' + m.version) await caches.delete(k);
    return { changed: todo.length, bytes: total };
  }

  async function runUpdate(m) {
    updating = true;
    ui.open();
    $('updKicker').textContent=m.label?'Версия '+m.label:'Fuego Engine';
    changelog().then(list=>{if(updating)ui.notes(unseen(list));});
    // a stalled network never traps the player: give up only when nothing has arrived for 25 s (a slow phone
    // connection that keeps moving is let finish, however long the download takes)
    let gaveUp = false;
    lastMove = performance.now();
    const safety = setInterval(() => {
      if (performance.now() - lastMove < 25000) return;
      clearInterval(safety); gaveUp = true; ui.fail(); updating = false; gateResolve('failed');
    }, 1000);
    try {
      await install(m, false);
      clearInterval(safety);
      ls.set('whatsnew', '1');
      if (gaveUp) { if (!busy()) location.reload(); return; }   // installed after all: now, or on the next start
      ui.finish();
      // what the next page opens with, from its first frame: this very screen, done
      ls.set('updSnap', JSON.stringify({k:$('updKicker').textContent,summary:$('updSub').textContent,pct:85}));
      location.reload();
    } catch (e) {
      clearInterval(safety);
      if (gaveUp) return;
      console.warn('update failed', e);
      await ui.fail();
      updating = false;
      gateResolve('failed');
    }
  }

  // no service worker: replace the browser's own cached copies of these files (cache: 'reload' goes to the server
  // and stores the answer), with the update screen up so the old ones are never used for this start
  async function refreshHttp(list) {
    updating = true;
    ui.open();
    changelog().then((l) => ui.notes(unseen(l)));
    const total = list.reduce((a, [, f]) => a + f.s, 0);
    let got = 0, next = 0, stalled = false;
    ui.start(total, list.length);
    lastMove = performance.now();
    const guard = setInterval(() => { if (performance.now() - lastMove > 20000) stalled = true; }, 1000);
    const worker = async () => {
      while (next < list.length && !stalled) {
        const [path] = list[next++];
        try {
          const r = await fetch(path, { cache: 'reload' });
          if (r.body && r.body.getReader) {
            const rd = r.body.getReader();
            for (;;) { const { done, value } = await rd.read(); if (done) break; got += value.length; lastMove = performance.now(); ui.progress(total ? Math.min(1, got / total) : 1, got, total); }
          } else { got += (await r.arrayBuffer()).byteLength; lastMove = performance.now(); }
        } catch (e) { /* that file is fetched again by the game itself */ }
      }
    };
    try { await Promise.all([worker(), worker(), worker(), worker()]); } finally { clearInterval(guard); }
    ui.finish();
    updating=false;
  }
  // keep a copy of the release this page is running, in the background once the game has loaded
  function quietInstall(m) {
    const later = () => setTimeout(() => { if (!running) { running = true; install(m, true).catch((e) => console.warn('cache', e)).finally(() => { running = false; }); } }, 6000);
    if (document.readyState === 'complete') later(); else addEventListener('load', later, { once: true });
  }
  // forced update: forget every kept release, so the service worker serves from the server until the new copy is in
  async function dropAll() {
    const meta = await caches.open('pf-meta');
    await meta.delete('/__current');
    const sw = (reg && reg.active) || (navigator.serviceWorker && navigator.serviceWorker.controller);
    if (sw) sw.postMessage({ t: 'reset' });
    for (const k of await caches.keys()) if (/^pf-[0-9a-f]{10}$/.test(k)) await caches.delete(k);
  }

  // runs before the game: decides whether the page may boot or is about to update (idempotent)
  let earlyP = null;
  function early() { return earlyP || (earlyP = earlyRun().catch(e=>{ console.warn('update check',e);updating=false;gateResolve('failed'); })); }
  async function earlyRun() {
    try { performance.mark('pf-update-check'); } catch (e) { /* ignore */ }
    if (swOK) navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((r) => { reg = r; }).catch((e) => console.warn('sw', e));
    if (ls.get('whatsnew') === '1') {
      ls.set('whatsnew','0');
      ui.carry=true;
    }
    let m;
    try { m = await manifest(); } catch (e) {
      gateResolve('offline');
      // the server may just be waking up (a free host sleeps when idle): keep asking for a while, then update as
      // soon as the player is not in a match
      let tries = 0;
      const again = () => { if (++tries > 20 || updating) return; manifest(6000).then(() => check('wake'), () => setTimeout(again, 4000)); };
      setTimeout(again, 2500);
      return;
    }
    const installed = ls.get('ver');
    // Keep the label available on first load even without writable storage.
    if(!installed || installed===m.version || !swOK)bootLabel=m.label||'';
    if (!swOK) {
      // no service worker (old browser / in-app browser such as Telegram's / plain http): scripts and pages are
      // always revalidated, but a returning player's browser may still keep sounds, models and pictures from an
      // older release (they used to be cached for a week) — fetch those again past the browser cache, then boot
      const prev = (() => { try { return JSON.parse(ls.get('manifest') || 'null'); } catch (e) { return null; } })();
      const stale = !installed ? [] : Object.entries(m.files).filter(([p, f]) => !/\.(html|js|json)$/.test(p) && (forced(m) || !prev || !prev.files || !prev.files[p] || prev.files[p].h !== f.h));
      if (stale.length) { try { await refreshHttp(stale); } catch (e) { console.warn('refresh', e); } }
      ls.set('ver', m.version); ls.set('manifest', JSON.stringify(m)); remember(m);
      gateResolve('none'); return;
    }
    if (installed === m.version && await caches.has('pf-' + m.version)) { point(m.version); remember(m); gateResolve('none'); return; }
    // the kept copy is gone (a forced update dropped it, or the browser cleared storage): this page came straight
    // from the server, so it already is the current release — keep a copy quietly, no download screen
    const kept = installed ? await caches.has('pf-' + installed) : false;
    if (installed && (!kept || forced(m))) {
      if (kept) await dropAll();
      ls.set('ver', ''); ls.set('manifest', ''); ls.set('label', typeof m.label === 'string' ? m.label : '');
      gateResolve('none');
      quietInstall(m);
      return;
    }
    if (!installed) {
      // first visit: let the game load first, then quietly keep a copy for instant, offline starts
      ls.set('label', typeof m.label === 'string' ? m.label : '');
      gateResolve('none');
      quietInstall(m);
      return;
    }
    // an older version is installed: update now, before the old game starts
    running = true;
    await runUpdate(m);
    running = false;
  }

  // the open app: a newer release appeared while playing or idling
  async function check(reason) {
    if (running || !swOK) return;
    running = true;
    try {
      const m = await manifest();
      const installed = ls.get('ver');
      if (!installed || installed === m.version) { if (installed && forced(m)) remember(m); return; }
      if (forced(m) ? inMatch() : busy()) { if (deferred !== m.version) { deferred = m.version; onDeferred && onDeferred(); } return; }
      await runUpdate(m);
    } catch (e) { console.warn('update check failed', reason, e); }
    finally { running = false; }
  }

  return {
    gate,
    early,
    // called by the game once it can take over: callbacks, and the open-app checks
    start(opts = {}) {
      busy = opts.busy || busy; inMatch = opts.inMatch || busy; onDeferred = opts.onDeferred || null;
      if (polling) return; polling = true;
      setInterval(() => { if (!document.hidden) check('poll'); }, 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check('visible'); });
      addEventListener('focus', () => check('focus'));
      addEventListener('online', () => check('online'));
    },
    progress(f){ui.boot(f);},
    ready(){if(!updating)ui.release();},
    resume() { if (deferred && !busy()) { deferred = null; check('resume'); } },
    check,
    get version() { return ls.get('ver'); },
    // "1.1" — the release number players see; the build hash stays available for bug reports
    get label() { return bootLabel || ls.get('label') || ''; },
    get updating() { return updating; },
  };
}

export const updater = createUpdater();
