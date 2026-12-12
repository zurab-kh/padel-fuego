// PADEL FUEGO server: serves the game and relays multiplayer "rooms" over WebSocket.
// A room is a set of connected players; each one publishes a small presence object
// that the server forwards to everyone else in the same room (host-authoritative game logic
// runs in the host's browser).
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');
const { Store } = require('./lib/store');
const { createApi } = require('./lib/api');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

// ---- release manifest: content hash of every public file; the version is a hash of all of them ----
const crypto = require('crypto');
const MTIME = new Map();   // file → mtime at startup: a file edited later (local dev) falls back to a size/mtime ETag
// Hashes are salted with a release epoch: bumping it changes every file's identity, so every installed copy is
// downloaded again once (repairs a copy that was stored from the wrong server during a deploy).
const SALT = 'pf2';
// Forced update: bumping FORCE (here and in public/sw.js) makes every client drop the copy it keeps and take the
// current release now, whatever state its own updater is in — a stale or half-installed copy included.
const FORCE = 1;
// The player-facing version ("1.1"): the newest release in the changelog that carries a number.
function releaseLabel() {
  try { const e = JSON.parse(fs.readFileSync(path.join(ROOT, 'changelog.json'), 'utf8')).find((x) => x && x.v); return e ? String(e.v) : ''; } catch { return ''; }
}
function buildManifest() {
  const files = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      const rel = '/' + path.relative(ROOT, full).split(path.sep).join('/');
      if (rel === '/sw.js') continue;                       // the worker updates through the browser's own channel
      const buf = fs.readFileSync(full);
      files[rel] = { h: crypto.createHash('sha1').update(SALT + '|').update(buf).digest('hex').slice(0, 16), s: buf.length };
      MTIME.set(rel, fs.statSync(full).mtimeMs);
    }
  };
  walk(ROOT);
  const version = crypto.createHash('sha1').update(Object.keys(files).sort().map((k) => k + ':' + files[k].h).join('|')).digest('hex').slice(0, 10);
  return { version, label: releaseLabel(), force: FORCE, salt: SALT, files };
}
// CPU check (shown in /api/status): a fixed amount of hashing, timed once after start — tells the plan's CPU share apart
let CPU_BENCH_MS = null;
setTimeout(() => {
  const t = process.hrtime.bigint();
  let h = 'pf';
  for (let i = 0; i < 60000; i++) h = crypto.createHash('sha1').update(h).digest('hex');
  CPU_BENCH_MS = Math.round(Number(process.hrtime.bigint() - t) / 1e6);
}, 8000).unref();
const MANIFEST = buildManifest();
const MANIFEST_JSON = JSON.stringify(MANIFEST);
console.log('release', MANIFEST.label, MANIFEST.version, Object.keys(MANIFEST.files).length, 'files');

const GZIP = new Set(['.html', '.js', '.json', '.css', '.svg', '.webmanifest']);
const gzCache = new Map();

const store = new Store();
let api = null, league;
const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (url.includes('\0')) { res.writeHead(400); return res.end(); }   // a NUL byte makes fs.stat throw (would end the process)
  if (url === '/api/ladder' && req.method==='GET') {
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    const user=api?.acc.byToken(req.headers['x-pf-tok']||'');
    return res.end(JSON.stringify(league.board(user)));
  }
  if (url === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (url.startsWith('/api/')) {
    if (!api) { res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '2' }); return res.end('{"err":"starting"}'); }
    api.handle(req, res, url, new URLSearchParams((req.url || '').split('?')[1] || ''));
    return;
  }
  // the owner's back office: a page outside the game's files (not shipped to players); its data needs the owner token
  if (url === '/admin' || url === '/admin/') {
    return fs.readFile(path.join(__dirname, 'admin', 'index.html'), (e, buf) => {
      if (e) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
      res.end(buf);
    });
  }
  if (url === '/asset-manifest.json') {
    const body = zlib.gzipSync(MANIFEST_JSON);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Encoding': 'gzip', 'Content-Length': body.length });
    return res.end(body);
  }
  if (url.endsWith('/')) url += 'index.html';
  const file = path.normalize(path.join(ROOT, url));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(file).toLowerCase();
    const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Vary': 'Accept-Encoding' };
    // content-hash ETag: a redeploy that leaves a file unchanged keeps its ETag, so browsers revalidate with 304
    const rel = '/' + path.relative(ROOT, file).split(path.sep).join('/');
    // every file is revalidated on each use (a 304 costs a few bytes): a browser without the service worker
    // (some in-app browsers) must never keep playing an old sound, model or picture for days after a release
    headers['Cache-Control'] = 'no-cache';
    if (rel === '/sw.js') headers['Service-Worker-Allowed'] = '/';
    const known = MANIFEST.files[rel];
    const fresh = known && MTIME.get(rel) === st.mtimeMs;
    // the updater asks for an exact file version (?pfu=<hash>): never hand it different bytes under that name
    // (during a deploy the old and the new server answer side by side)
    const want = /[?&]pfu=([0-9a-f]{16})\b/.exec(req.url || '');
    if (want && fresh && want[1] !== known.h) { res.writeHead(409, { 'Cache-Control': 'no-store' }); return res.end('version moved'); }
    const etag = '"' + (fresh ? known.h : st.size.toString(36) + '-' + Math.floor(st.mtimeMs).toString(36)) + '"';
    headers.ETag = etag;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    // text assets (scripts, animation & model JSON) go out gzipped; cached in memory per file version
    if (GZIP.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      const key = file + '|' + etag;
      const send = (buf) => { headers['Content-Encoding'] = 'gzip'; headers['Content-Length'] = buf.length; res.writeHead(200, headers); res.end(buf); };
      if (gzCache.has(key)) return send(gzCache.get(key));
      return fs.readFile(file, (e, raw) => {
        if (e) { res.writeHead(500); return res.end(); }
        zlib.gzip(raw, { level: 6 }, (ze, gz) => {
          if (ze) { headers['Content-Length'] = raw.length; res.writeHead(200, headers); return res.end(raw); }
          gzCache.set(key, gz); send(gz);
        });
      });
    }
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
});

// ---- rooms ----
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024, perMessageDeflate: false });
const rooms = new Map();            // name -> Map(peerId -> ws)
let nextId = 1;
// A dropped connection (Wi-Fi → LTE, the app backgrounded for a moment) keeps its peer id and room seats for
// GRACE ms: the other players see nothing, and the client that comes back with its resume key just carries on.
const GRACE = 15000;
const ghosts = new Map();           // resume key -> { ws (the closed one), timer }
const live = new Map();             // resume key -> the socket that holds it now (to take over a half-open one)
const LOBBY = 'lobby', LOBBY_MAX = 400, ROOM_MAX = 16;

const ROOM_RE = /^[a-z0-9][a-z0-9_.-]{0,47}$/;
// what each connected player is doing right now (the game reports it when it changes): for the back office only
const STATES = new Set(['menu', 'lobby', 'bots', 'practice', 'online', 'tour', 'away']);
const STARTED = Date.now();
let peak = { n: 0, at: Date.now() };
function liveStats() {
  const by = {}, players = [];
  for (const ws of wss.clients) {
    if (ws.readyState !== 1 || ws.replaced) continue;
    const st = ws.st || 'menu';
    by[st] = (by[st] || 0) + 1;
    const u = ws.uid && api ? api.acc.get(ws.uid) : null;
    players.push({ n: u ? u.name : '', st, since: ws.stAt || ws.at, con: ws.at });
  }
  const games = [];
  for (const [name, m] of rooms) if (name !== LOBBY) games.push({ room: name.replace(/^pf-/, '').toUpperCase(), n: m.size });
  return { conns: players.length, by, players, games, peak, started: STARTED, release: MANIFEST.version };
}
setInterval(() => { const n = [...wss.clients].filter((w) => w.readyState === 1 && !w.replaced).length; if (n > peak.n) peak = { n, at: Date.now() }; }, 5000).unref();

// Test-only network simulation (NETSIM_DELAY_MS / NETSIM_JITTER_MS): delays every frame the server sends,
// keeping per-socket order, so a slow or VPN'd connection can be reproduced locally. Off in production.
const SIM_D = +process.env.NETSIM_DELAY_MS || 0, SIM_J = +process.env.NETSIM_JITTER_MS || 0;
const SIM_U = +process.env.NETSIM_UP_MS || 0, SIM_UJ = +process.env.NETSIM_UP_JITTER_MS || 0;
// Separate FIFO queues are essential here. Independent timers with the same
// nominal deadline may run in reverse order when the OS rounds their delay.
function simulate(ws,key,base,jitter,deliver) {
  const queue=ws[key]??=[];
  const at=Math.max(queue.at(-1)?.at||0,performance.now()+base+Math.random()*jitter);
  queue.push({at,deliver});
  if(queue.length>1)return;
  function flush(){
    if(ws.readyState!==1){queue.length=0;return;}
    while(queue.length && queue[0].at<=performance.now())queue.shift().deliver();
    if(queue.length)setTimeout(flush,Math.max(1,Math.ceil(queue[0].at-performance.now())));
  }
  setTimeout(flush,Math.max(1,Math.ceil(at-performance.now())));
}
function out(ws, data) {
  if (ws.readyState !== 1) return;
  if (!SIM_D && !SIM_J) return ws.send(data);
  simulate(ws,"downlink",SIM_D,SIM_J,()=>ws.send(data));
}
function send(ws, msg) { out(ws, JSON.stringify(msg)); }
function broadcast(room, msg, except) {
  const m = rooms.get(room); if (!m) return;
  const s = JSON.stringify(msg);
  for (const [id, ws] of m) if (id !== except) out(ws, s);
}
// presence to a peer whose downlink is choked: each frame is the sender's full state, so instead of queueing seconds of
// stale frames (each one adding delay) keep only the newest per sender and send it once the socket drains
const CHOKE = 32 * 1024;
function broadcastPres(room, msg, except) {
  const m = rooms.get(room); if (!m) return;
  const s = JSON.stringify(msg), key = room + '|' + except;
  for (const [id, ws] of m) {
    if (id === except) continue;
    if (ws.bufferedAmount > CHOKE || (ws.pend && ws.pend.size)) { (ws.pend || (ws.pend = new Map())).set(key, s); flushLater(ws); }
    else out(ws, s);
  }
}
function flushLater(ws) {
  if (ws.pendT) return;
  ws.pendT = setTimeout(() => {
    ws.pendT = 0;
    if (ws.readyState !== 1 || !ws.pend) { ws.pend = null; return; }
    if (ws.bufferedAmount > CHOKE) return flushLater(ws);
    for (const s of ws.pend.values()) out(ws, s);
    ws.pend.clear();
  }, 50);
}
function leave(ws, room) {
  const m = rooms.get(room); if (!m || !m.has(ws.peer)) return;
  league.leave(ws.peer,room);
  m.delete(ws.peer); ws.rooms.delete(room);
  if (ws.pend) for (const key of ws.pend.keys()) if (key.startsWith(room + '|')) ws.pend.delete(key);
  for (const o of m.values()) if (o.pend) o.pend.delete(room + '|' + ws.peer);   // no stale frame after its 'left'
  if (!m.size) rooms.delete(room);
  broadcast(room, { t: 'left', room, peer: ws.peer });
}

wss.on('connection', (ws) => {
  if (ws._socket && ws._socket.setNoDelay) ws._socket.setNoDelay(true);   // no Nagle batching: each frame leaves at once
  ws.peer = 'p' + (nextId++).toString(36) + Math.random().toString(36).slice(2, 6);
  ws.key = crypto.randomBytes(12).toString('base64url');   // secret: only this client can resume this peer id
  ws.rooms = new Map();             // room -> presence
  ws.alive = true; ws.at = Date.now();
  ws.on('pong', data => {
    ws.alive=true;
    if(ws.probe && data.toString()===ws.probe){
      ws.lag=Math.min(0.25,(Date.now()-Number(ws.probe))/2000);
      ws.probe=null;
    }
  });
  ws.probe=String(Date.now());ws.ping(ws.probe);
  live.set(ws.key, ws); league.connect(ws);
  send(ws, { t: 'hello', peer: ws.peer, key: ws.key });
  let budget = 60, last = Date.now();
  // test-only uplink delay (NETSIM_UP_MS / NETSIM_UP_JITTER_MS): incoming frames are handled late, in order
  if (SIM_U || SIM_UJ) {
    ws.on('message', (raw) => {
      simulate(ws,"uplink",SIM_U,SIM_UJ,()=>ws.emit("simmsg",raw));
    });
  }
  ws.on(SIM_U || SIM_UJ ? 'simmsg' : 'message', (raw) => {
    // simple rate limit: ~60 msgs/s sustained
    const now = Date.now(); budget = Math.min(120, budget + (now - last) * 0.06); last = now;
    if (budget < 1) return; budget -= 1;
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if(ws.replaced || ws.readyState!==1)return;
    if(msg?.t==='arena')return league.handle(ws,msg);
    // clock sync: echo the client's stamp with the server's clock (NTP-style, the client keeps the fastest round trip)
    if (msg && msg.t === 'time' && Number.isFinite(msg.c)) return send(ws, { t: 'time', c: msg.c, s: Date.now() });
    // what the player is doing (menu, a bot match, online…) and, once, which account: shown only in the back office
    if (msg && msg.t === 'st') {
      if (STATES.has(msg.s) && msg.s !== ws.st) { ws.st = msg.s; ws.stAt = Date.now(); }
      if (typeof msg.tok === 'string' && api) { const u = api.acc.byToken(msg.tok); if (u) ws.uid = u.id; }
      return;
    }
    // back after a drop: take over the old peer id and its seats, before any join (the client sends this first)
    if (msg && msg.t === 'resume' && typeof msg.key === 'string' && !ws.rooms.size) {
      let old = null;
      const g = ghosts.get(msg.key);
      if (g && g.ws.peer === msg.peer) { ghosts.delete(msg.key); clearTimeout(g.timer); old = g.ws; }
      else {
        // the old socket may still look open (a mobile network switch sends no FIN; ping/pong notices only after
        // 20–40 s): the key proves it is the same client, so take its seats over and drop the stale socket quietly
        const o = live.get(msg.key);
        if (!o || o === ws || o.peer !== msg.peer) return;
        o.replaced = true; old = o; try { o.terminate(); } catch {}
      }
      const tempPeer=ws.peer;
      live.delete(ws.key);
      ws.peer = old.peer; ws.key = msg.key; ws.uid = ws.uid || old.uid; ws.at = old.at || ws.at; ws.rooms = old.rooms; old.rooms = new Map();
      live.set(ws.key, ws); league.connect(ws,tempPeer);
      for (const room of ws.rooms.keys()) { const m = rooms.get(room); if (m) m.set(ws.peer, ws); }
      return send(ws, { t: 'hello', peer: ws.peer, key: ws.key, resumed: true });
    }
    if (!msg || typeof msg.room !== 'string' || !ROOM_RE.test(msg.room)) return;
    const room = msg.room;
    if (msg.t === 'join') {
      // the account behind this peer, checked by its token (tournament seats trust only this, not what a client says)
      if (typeof msg.tok === 'string' && api) { const u = api.acc.byToken(msg.tok); ws.uid = u ? u.id : ''; }
      if (ws.rooms.size >= 4 && !ws.rooms.has(room)) return send(ws, { t: 'error', room, code: 'limit_reached' });
      let m = rooms.get(room); if (!m) rooms.set(room, (m = new Map()));
      if (m.size >= (room === LOBBY ? LOBBY_MAX : ROOM_MAX) && !m.has(ws.peer)) return send(ws, { t: 'error', room, code: 'room_full' });
      m.set(ws.peer, ws); if (!ws.rooms.has(room)) ws.rooms.set(room, {});
      const peers = [];
      for (const [id, other] of m) if (id !== ws.peer) peers.push({ peer: id, p: other.rooms.get(room) || {}, u: other.uid || undefined });
      send(ws, { t: 'joined', room, peers });
      broadcast(room, { t: 'pres', room, peer: ws.peer, p: ws.rooms.get(room), u: ws.uid || undefined }, ws.peer);
    } else if (msg.t === 'pres') {
      if (!ws.rooms.has(room) || typeof msg.p !== 'object' || msg.p === null) return;
      ws.rooms.set(room, msg.p);
      broadcastPres(room, { t: 'pres', room, peer: ws.peer, p: msg.p, ts: Date.now(), u: ws.uid || undefined }, ws.peer);
    } else if (msg.t === 'leave') leave(ws, room);
  });
  ws.on('close', () => {
    league.disconnect(ws);
    if (live.get(ws.key) === ws) live.delete(ws.key);
    if (ws.replaced || (!ws.rooms.size && !league.holds(ws.peer))) return;
    // keep the seats for a while; leave for real only if nobody comes back with the key
    const timer = setTimeout(() => { ghosts.delete(ws.key); for (const room of [...ws.rooms.keys()]) { const m = rooms.get(room); if (m && m.get(ws.peer) === ws) leave(ws, room); } }, GRACE);
    timer.unref && timer.unref();
    ghosts.set(ws.key, { ws, timer });
  });
});

setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive=false;ws.probe=String(Date.now());ws.ping(ws.probe); }
}, 20000);

import('./lib/league.mjs').then(({createLeague})=>{
  league=createLeague({store,rooms,send,recordGame:(g,now)=>api.recordGame(g,now),account:token=>api?.acc.byToken(token)});
  server.listen(PORT, process.env.PF_BIND || undefined, () => console.log('Padel Fuego on :' + PORT));
});
// Render's free plan puts an idle service to sleep after 15 minutes, and waking it takes ~30–50 s (slow first load,
// a late update check, online rooms unavailable). One service running all month fits the free hours, so keep it up.
if (process.env.RENDER_EXTERNAL_URL && process.env.KEEP_AWAKE !== '0') {
  setInterval(() => { fetch(process.env.RENDER_EXTERNAL_URL + '/healthz').catch(() => {}); }, 10 * 60 * 1000).unref();
}
store.init().then(() => { api = createApi(store); api.bench = () => CPU_BENCH_MS; api.live = liveStats; }, (e) => { console.error('store init failed', e); api = createApi(store); api.live = liveStats; });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { store.close().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 4000).unref(); });
