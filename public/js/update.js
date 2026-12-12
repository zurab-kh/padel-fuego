// Release updates for Padel Fuego — installed app (PWA) and a plain browser tab alike.
//
// The server publishes /asset-manifest.json: a content hash per file and a release version. A tiny module runs
// this file before anything else on the page (`updater.early()`), so the very first thing a returning player
// sees on an old version is the update itself — not the old game starting up:
//   1. fetch the manifest (no cache, 3 s timeout) and compare it with the installed release;
//   2. if there is a newer release, play the update cinematic right away: download only the files whose hash
//      changed (the rest are copied from the installed cache) with byte-level progress, while the release notes
//      of what is coming appear one by one; the game's own boot waits on `updater.gate` and loads nothing;
//   3. switch the service worker to the new cache, exit the overlay and reload into the new version, which greets
//      the player with the full feature issue or an update banner for a regular release.
// The open app keeps checking (every minute, on returning to the tab or window). During a match the update waits
// for the menu. First visit: the game is cached for offline play quietly, reusing what the browser just loaded.
const ls = {
  get(k) { try { return localStorage.getItem('pf_' + k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('pf_' + k, v); } catch (e) { /* ignore */ } },
};
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', css: 'text/css', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp3: 'audio/mpeg', svg: 'image/svg+xml', glb: 'model/gltf-binary', webmanifest: 'application/manifest+json' };
const typeOf = (p) => TYPES[(p.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
const mb = (b) => (b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' КБ' : (b / 1048576).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' МБ');
const filesWord = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'файл' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'файла' : 'файлов');

// ---------------------------------------------------------------- the cinematic
const ui = {
  t0: 0,
  open() {
    const el = $('upd'); if (!el) return;
    this.t0 = performance.now();
    try { performance.mark('pf-update-shown'); } catch (e) { /* ignore */ }
    el.classList.remove('hidden', 'done', 'out', 'in');
    $('updKicker').textContent = 'Новая версия';
    $('updTitle').textContent = 'Обновляем Padel Fuego';
    $('updSub').textContent = 'Готовим обновление…';
    $('updNotes').textContent = '';
    this.set(0);
    void el.offsetWidth; el.classList.add('in');
  },
  // the release(s) being installed: title + up to five headline items, revealed one by one
  notes(entries) {
    if (!entries.length) return;
    const num = entries.find((e) => e.v);
    $('updKicker').textContent = num ? 'Версия ' + num.v : entries.length > 1 ? 'Новых версий: ' + entries.length : 'Новая версия';
    $('updTitle').textContent = String(entries[0].title || 'Обновляем Padel Fuego');
    const items = [];
    for (const e of entries) for (const k of ['added', 'improved', 'fixed']) for (const it of (Array.isArray(e[k]) ? e[k] : [])) items.push([k, String(it)]);
    const ul = $('updNotes'); ul.textContent = '';
    this.items = items.slice(0, 5).map(([k, txt]) => [k, txt.slice(0, 400)]);
    items.slice(0, 5).forEach(([k, txt], i) => {
      const li = document.createElement('li'); li.className = 'n-' + k; li.textContent = txt;
      li.style.animationDelay = (0.55 + i * 0.22) + 's';
      ul.appendChild(li);
    });
  },
  start(total, files) { this.total = total; this.files = files; $('updSub').textContent = files ? 'Загружаем ' + files + ' ' + filesWord(files) + ' · ' + mb(total) : 'Почти готово'; },
  progress(f, got, total) { this.set(f); $('updSub').textContent = mb(got) + ' из ' + mb(total); },
  // the number counts up smoothly (never faster than ~1.1 s for the full bar) whatever the download does
  shown: 0, target: 0, raf: 0,
  set(f) {
    this.target = Math.max(0, Math.min(1, f));
    if (f === 0) { this.shown = 0; this.paint(0); }
    // timers, not animation frames: a browser may stop painting frames (a page in the background, a reload under
    // way) and the bar — and the update waiting on it — must keep going regardless
    if (!this.raf) { let last = performance.now(); const step = () => { const t = performance.now(), dt = Math.min(0.1, (t - last) / 1000); last = t; this.shown = Math.min(this.target, this.shown + dt / 1.1); this.paint(this.shown); this.raf = this.shown < this.target ? setTimeout(step, 16) : 0; }; this.raf = setTimeout(step, 16); }
  },
  paint(f) {
    const pc = Math.round(f * 100);
    $('updPct').textContent = pc; $('updBar').style.width = pc + '%';
    const ball = $('updBall'); ball.style.left = pc + '%'; ball.style.setProperty('--spin', Math.round(f * 900) + 'deg');
  },
  settled() { const t0 = performance.now(); return new Promise((r) => { const tick = () => (this.shown >= this.target - 1e-3 || performance.now() - t0 > 2500 ? r() : setTimeout(tick, 30)); tick(); }); },
  // finish: hold long enough to read (min ~2.2 s on screen), flash the done state. Before a reload the screen stays
  // up in its done state (the new page picks it up and keeps it until the game is on screen); otherwise it blurs out.
  async finish(reloading) {
    this.set(1);
    await this.settled();
    const el = $('upd');
    const minShow = reduced() ? 600 : 2200;
    const left = minShow - (performance.now() - this.t0);
    if (left > 0) await wait(left);
    el.classList.add('done');
    $('updTitle').textContent = 'Готово';
    $('updSub').textContent = 'Запускаем новую версию';
    await wait(reduced() ? 150 : 900);
    if (reloading) return;   // the next page opens on this same screen, word for word
    el.classList.add('out');
    await wait(reduced() ? 50 : 520);
  },
  // the new version just loaded: the same screen, already done, stays until the game itself is ready
  carry: false,
  continueDone() {
    const el = $('upd'); if (!el) return;
    this.carry = true;
    const pre = el.classList.contains('still');   // index.html already put it up before the first paint
    el.classList.remove('hidden', 'out');
    el.classList.add('in', 'done', 'still');
    if (!pre) { $('updKicker').textContent = 'Новая версия'; $('updTitle').textContent = 'Готово'; $('updSub').textContent = 'Запускаем новую версию'; }
    this.shown = this.target = 1; this.paint(1);
  },
  // the notes came late (no snapshot from the previous page): they rise in instead of popping
  lateNotes(entries) {
    if (!this.carry || $('updNotes').children.length || !entries.length) return;
    $('updNotes').classList.add('late');
    this.notes(entries); $('updTitle').textContent = 'Готово';
  },
  async release() {
    if (!this.carry) return;
    this.carry = false;
    const el = $('upd');
    el.classList.add('out');
    await wait(reduced() ? 50 : 520);
    el.classList.add('hidden'); el.classList.remove('still', 'done', 'out', 'in');
    $('updNotes').classList.remove('late');
    document.documentElement.classList.remove('pf-carry');
    ls.set('updSnap', '');
  },
  async fail() {
    const el = $('upd'); if (!el || el.classList.contains('hidden')) return;
    $('updSub').textContent = 'Не получилось обновиться — играем в текущей версии';
    await wait(1600);
    el.classList.add('out'); await wait(500); el.classList.add('hidden');
  },
  // after the reload: a banner slides down — "Updated · <title>" — and leaves by itself unless tapped
  banner(title, onMore) {
    const b = $('updBanner'); if (!b) return;
    $('ubTitle').textContent = title || 'Новая версия установлена';
    b.classList.remove('hidden', 'out'); void b.offsetWidth; b.classList.add('in');
    let timer = 0;
    const close = () => { clearTimeout(timer); b.classList.add('out'); setTimeout(() => b.classList.add('hidden'), 450); };
    $('ubMore').onclick = () => { close(); onMore && onMore(); };
    b.onclick = (e) => { if (e.target === b) close(); };
    timer = setTimeout(close, 6500);
  },
};

// ---------------------------------------------------------------- engine
function createUpdater() {
  const swOK = 'serviceWorker' in navigator && 'caches' in window && (location.protocol === 'https:' || /[#&]sw\b/.test(location.hash));
  let updating = false, running = false, deferred = null, reg = null, busy = () => false, inMatch = () => false, onDeferred = null, onNews = null, onWelcome = null, justUpdated = false, polling = false;
  let lastMove = 0;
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
    // the notes are fetched first (briefly), so the screen comes up whole instead of the card jumping when they land
    const cl = changelog();
    const early = await Promise.race([cl, wait(900).then(() => null)]);
    ui.open();
    if (early) ui.notes(unseen(early)); else cl.then((list) => ui.notes(unseen(list)));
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
      await ui.finish(true);
      // what the next page opens with, from its first frame: this very screen, done
      ls.set('updSnap', JSON.stringify({ k: $('updKicker').textContent, n: ui.items || [] }));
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
    await ui.finish(false);
    updating = false;
    const el = $('upd'); if (el) el.classList.add('hidden');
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
  function early() { return earlyP || (earlyP = earlyRun()); }
  async function earlyRun() {
    try { performance.mark('pf-update-check'); } catch (e) { /* ignore */ }
    if (swOK) navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((r) => { reg = r; }).catch((e) => console.warn('sw', e));
    if (ls.get('whatsnew') === '1') {
      ls.set('whatsnew', '0'); justUpdated = true;
      // straight after an update: no plain loading screen — the update screen stays (done) until the game is ready
      ui.continueDone();
      if (!$('updNotes').children.length) changelog(true).then((list) => ui.lateNotes(unseen(list))).catch(() => {});
      setTimeout(() => ui.release(), 45000);   // never longer than this, whatever happens to the game's loading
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
    if (!swOK) {
      // no service worker (old browser / in-app browser such as Telegram's / plain http): scripts and pages are
      // always revalidated, but a returning player's browser may still keep sounds, models and pictures from an
      // older release (they used to be cached for a week) — fetch those again past the browser cache, then boot
      if (installed && installed !== m.version) justUpdated = true;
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
      if (installed !== m.version) justUpdated = true;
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
      busy = opts.busy || busy; inMatch = opts.inMatch || busy; onDeferred = opts.onDeferred || null; onNews = opts.onNews || null; onWelcome=opts.onWelcome||null;
      if (polling) return; polling = true;
      setInterval(() => { if (!document.hidden) check('poll'); }, 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check('visible'); });
      addEventListener('focus', () => check('focus'));
      addEventListener('online', () => check('online'));
    },
    // Use the installed notes offline. A feature issue opens once on a normal menu visit.
    async ready() {
      await ui.release();
      const updated=justUpdated;
      justUpdated=false;
      const list=await changelog(true);
      const fresh=unseen(list);
      if(!fresh.length)return;
      if(fresh[0].welcome){ onWelcome?.(list);return; }
      if(updated && !busy())ui.banner(fresh[0].title,()=>onNews?.(list));
    },
    resume() { if (deferred && !busy()) { deferred = null; check('resume'); } },
    check,
    get version() { return ls.get('ver'); },
    // "1.1" — the release number players see; the build hash stays available for bug reports
    get label() { return ls.get('label') || ''; },
    get updating() { return updating; },
  };
}

export const updater = createUpdater();
