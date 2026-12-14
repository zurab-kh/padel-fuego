// JSON API: player names and tournaments.
//   POST /api/hello   {tok}                      → {user} | {err:'unknown'}
//   GET  /api/check?name=…  (+ header x-pf-tok)  → {ok} | {err}
//   POST /api/name    {name, tok?, okey?}        → {user, tok} | {err}
//   GET  /api/t                                  → {list}
//   GET  /api/t/:id?v=N                          → {t} (or {same:true} when unchanged since version N)
//   POST /api/t                {tok, name, fmt, pts, rounds?, startsAt?}  owner: create
//   POST /api/t/:id/:action    {tok, …}   join · leave · add · kick · start · result · sim · finish · delete
const crypto = require('crypto');
const { Accounts } = require('./accounts');
const { createTelegram } = require('./telegram');
const T = require('./tourney');
require('../public/js/names.js');
const N = globalThis.PFNames;

function createApi(store) {
  const acc = new Accounts(store);
  const telegram = createTelegram(acc);
  telegram.start();

  // ---- rate limits per client address ----
  const buckets = new Map();
  function allow(ip, cost, cap) {
    const now = Date.now();
    let b = buckets.get(ip);
    if (!b) { if (buckets.size > 20000) buckets.clear(); b = { v: cap, t: now }; buckets.set(ip, b); }   // bounded memory
    b.v = Math.min(cap, b.v + (now - b.t) / 1000 * (cap / 60)); b.t = now;   // refills to `cap` per minute
    if (b.v < cost) return false;
    b.v -= cost; return true;
  }
  setInterval(() => { const old = Date.now() - 120e3; for (const [k, b] of buckets) if (b.t < old) buckets.delete(k); }, 60e3).unref();

  // Invite hand-off: a link opened in a phone's browser tab leaves the invite here for a few minutes, so the game
  // installed on the home screen (iOS never opens it from a link) picks it up when the player opens it. Keyed by the
  // network address and the device part of the user agent, which the browser tab and the installed app share.
  const invites = new Map();
  const devKey = (req, ip) => { const ua = String(req.headers['user-agent'] || ''); const m = ua.match(/\(([^)]*)\)/); return crypto.createHash('sha256').update(ip + '|' + (m ? m[1] : ua)).digest('hex'); };
  const tid = () => { let s; do s = crypto.randomBytes(4).toString('hex').slice(0, 6); while (store.get('tour', s)); return s; };
  const touch = (t) => { t.v = (t.v || 0) + 1; t.upd = Date.now(); store.put('tour', t.id, t); };
  const summary = (t) => ({ id: t.id, name: t.name, fmt: t.fmt, pts: t.pts, st: t.st, np: t.players.length, rounds: t.rounds, cur: t.R.length, created: t.created, by: t.byName, startsAt:t.startsAt });
  const full = (t) => ({ ...t, table: T.standings(t) });

  function ownerOf(body) { const u = acc.byToken(body.tok); return u && u.owner ? u : null; }

  // A published bracket is immutable. A running server match owns its
  // score; the owner can still resolve an abandoned table after timeout.
  const cupLocked=(t,r,m)=>t.fmt==='cup' && (r!==t.R.length-1 ||
    m.by==='server' || (m.live && Date.now()-m.live.at<180000));

  // Bots-only matches of a round are decided at once, except where the
  // last human was replaced while a server match was already underway.
  function autoplay(t, R) {
    for (const m of R.m) {
      if (m.sa!=null || cupLocked(t,t.R.indexOf(R),m) || ![...m.a, ...m.b].every(x=>t.players[x].bot)) continue;
      [m.sa, m.sb] = T.simScore(t.pts); m.sim = 1;
    }
  }
  function advance(t) {
    if (t.st !== 'live') return;   // a finished tournament never grows a round (an owner's late score fix included)
    const R = t.R[t.R.length - 1];
    if (!R || !T.roundDone(R)) return;
    // done only when every match is played: Americano's whole schedule exists up front, and players move through it
    // at their own pace, so the last round can finish while an earlier match is still waiting
    if (t.R.length >= t.rounds) { if (t.R.every(T.roundDone)) { t.st = 'done'; t.ended = Date.now(); } return; }
    if (t.fmt === 'mexicano' || t.fmt === 'cup') {
      const nr = t.fmt==='cup' ? T.cupRound(t) : T.mexicanoRound(t);
      t.R.push(nr); autoplay(t, nr); advance(t);
    }
  }

  const actions = {
    join(t, body, u) {
      if (t.st !== 'open') return { err: 'started' };
      if (t.players.some((p) => p.id === u.id)) return {};
      if (t.players.length >= T.MAX_PLAYERS) return { err: 'full' };
      t.players.push({ id: u.id, n: u.name }); return {};
    },
    leave(t, body, u) {
      if (t.st !== 'open') return { err: 'started' };
      t.players = t.players.filter((p) => p.id !== u.id); return {};
    },
    add(t, body, u) {   // owner: add a bot (or a named guest who plays in person, scores entered by the owner)
      if (!u.owner) return { err: 'owner' };
      if (t.st !== 'open') return { err: 'started' };
      if (t.players.length >= T.MAX_PLAYERS) return { err: 'full' };
      const BOTS = ['Пако', 'Лола', 'Хави', 'Кармен', 'Начо', 'София', 'Рауль', 'Пепа', 'Хорхе', 'Лусия', 'Диего', 'Марта', 'Ирене', 'Тео', 'Нико', 'Сара'];
      const used = new Set(t.players.map((p) => p.n));
      let n = body.guest ? N.clean(body.guest) : BOTS.find((b) => !used.has('Бот ' + b));
      if (body.guest) { const e = N.check(n); if (e && e !== 'reserved') return { err: e }; if (used.has(n)) return { err: 'taken' }; }
      else n = 'Бот ' + (n || BOTS[t.players.length % BOTS.length] + ' ' + t.players.length);
      t.players.push({ id: (body.guest ? 'g' : 'b') + crypto.randomBytes(3).toString('hex'), n, bot: body.guest ? 0 : 1, guest: body.guest ? 1 : 0 });
      return {};
    },
    kick(t, body, u) {
      if (!u.owner) return { err: 'owner' };
      if (t.st !== 'open') return { err: 'started' };
      t.players = t.players.filter((p) => p.id !== body.pid); return {};
    },
    start(t, body, u) {
      if (!u.owner) return { err: 'owner' };
      if (t.st !== 'open') return { err: 'started' };
      const n = t.players.length;
      if (n < T.MIN_PLAYERS) return { err: 'few' };
      if (t.fmt==='cup' && !T.CUP_SIZES.includes(n)) return { err:'cupsize' };
      if (t.pts % 2 === 0) t.pts += 1;   // a tournament created before matches were odd-length: no draws from now on
      const maxR = t.fmt === 'americano' ? T.americanoRounds(n) : 15;
      t.rounds = Math.max(1, Math.min(maxR, t.rounds || maxR));
      if (t.fmt === 'americano') t.R = T.americanoSchedule(n, t.rounds);
      else if (t.fmt==='cup') {
        t.rounds=Math.log2(n/2);
        t.R=[T.cupRound(t)];
      }
      else t.R = [T.mexicanoRound(t)];
      t.st = 'live'; t.started = Date.now();
      for (const R of t.R) autoplay(t, R);
      advance(t);
      return {};
    },
    result(t, body, u) {
      if (t.st !== 'live' && !(u.owner && t.st === 'done')) return { err: 'state' };
      const R = t.R[body.r | 0], m = R && R.m[body.m | 0];
      if (!m) return { err: 'nomatch' };
      if (t.fmt==='cup') {
        if(cupLocked(t,body.r,m))return {err:'locked'};
        if(!Number.isInteger(body.m) || body.m<0 || body.m>=R.m.length ||
           !Number.isInteger(body.a) || !Number.isInteger(body.b) ||
           body.a<0 || body.b<0 || body.a+body.b!==t.pts)return {err:'score'};
      }
      const sa = body.a | 0, sb = body.b | 0;
      const seated = [...m.a, ...m.b].some((x) => t.players[x].id === u.id);
      if (!seated && !u.owner) return { err: 'owner' };
      if (sa === sb) return { err: 'draw' };                                   // a match always has a winner
      if (u.owner) { if (sa < 0 || sb < 0 || sa + sb > t.pts || sa + sb < 1) return { err: 'score' }; }
      else if (sa < 0 || sb < 0 || sa + sb !== t.pts) return { err: 'score' };
      if (m.sa != null && !u.owner) return m.sa === sa && m.sb === sb ? {} : { err: 'done' };
      // Americano rounds may be played in any order; Mexicano only the current round
      if (t.fmt === 'mexicano' && (body.r | 0) !== t.R.length - 1 && !u.owner) return { err: 'state' };
      m.sa = sa; m.sb = sb; m.by = u.id; m.at = Date.now(); delete m.sim; delete m.live;
      advance(t);
      return {};
    },
    live(t, body, u) {   // a player in the match reports the running score (shown live on the tournament page)
      if (t.st !== 'live') return { err: 'state' };
      const R = t.R[body.r | 0], m = R && R.m[body.m | 0];
      if (!m || m.sa != null) return { err: 'nomatch' };
      if (![...m.a, ...m.b].some((x) => t.players[x].id === u.id)) return { err: 'owner' };
      const a = Math.max(0, body.a | 0), b = Math.max(0, body.b | 0);
      if (a + b > t.pts) return { err: 'score' };
      m.live = { a, b, at: Date.now() };
      return {};
    },
    tobot(t, body, u) {   // owner: a player who left is played by a bot from now on
      if (!u.owner) return { err: 'owner' };
      const p = t.players.find((q) => q.id === body.pid);
      if (!p || p.bot) return { err: 'nomatch' };
      if (t.st !== 'live') return { err: 'state' };   // before the start the owner removes a player instead
      p.bot = 1; p.left = 1;
      for (const R of t.R) autoplay(t, R);
      advance(t);
      return {};
    },
    sim(t, body, u) {   // owner: decide an unplayed match (no-shows) with a simulated score
      if (!u.owner) return { err: 'owner' };
      if (t.st !== 'live') return { err: 'state' };
      const R = t.R[body.r | 0], m = R && R.m[body.m | 0];
      if (!m || m.sa != null) return { err: 'nomatch' };
      if (t.fmt==='cup' && (!Number.isInteger(body.m) || body.m<0 || body.m>=R.m.length))return {err:'nomatch'};
      if (cupLocked(t,body.r,m))return {err:'locked'};
      [m.sa, m.sb] = T.simScore(t.pts); m.sim = 1; m.at = Date.now();
      delete m.live;
      advance(t); return {};
    },
    finish(t, body, u) {
      if (!u.owner) return { err: 'owner' };
      if (t.st !== 'live') return { err: 'state' };
      if (t.fmt==='cup')return {err:'unfinished'};
      t.st = 'done'; t.ended = Date.now(); return {};
    },
    delete(t, body, u) {
      if (!u.owner) return { err: 'owner' };
      store.del('tour', t.id); return { deleted: true };
    },
  };

  function create(body) {
    const u = ownerOf(body);
    if (!u) return { err: 'owner' };
    const name = N.clean(body.name).slice(0, 40) || 'Турнир';
    if (N.profane(name)) return { err: 'bad' };
    const fmt = T.FORMATS.includes(body.fmt) ? body.fmt : 'americano';
    const pts = T.POINTS.includes(+body.pts) ? +body.pts : 21;   // odd only: no draws
    const rounds = fmt==='cup' ? 0 : Math.max(0, Math.min(31, body.rounds | 0));
    const t = { id: tid(), name, fmt, pts, rounds, st: 'open', players: [], R: [], created: Date.now(), by: u.id, byName: u.name, v: 0 };
    if (fmt==='cup' && body.startsAt!=null) {
      if (!Number.isSafeInteger(body.startsAt) || body.startsAt<=0 || body.startsAt>8640000000000000)
        return {err:'date'};
      t.startsAt=body.startsAt;
    }
    if (body.join) t.players.push({ id: u.id, n: u.name });
    touch(t);
    return { t: full(t) };
  }

  async function readBody(req) {
    return new Promise((res) => {
      let n = 0; const chunks = [];
      req.on('data', (c) => { n += c.length; if (n > 32768) { req.destroy(); res(null); } else chunks.push(c); });
      req.on('end', () => { try { res(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { res(null); } });
      req.on('error', () => res(null));
    });
  }
  function send(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
  }

  async function handle(req, res, url, query) {
    if (!url.startsWith('/api/')) return false;
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
    if (!allow(ip, 1, 240)) { send(res, 429, { err: 'rate' }); return true; }
    const parts = url.split('/').filter(Boolean);   // ['api', …]
    try {
      if (req.method === 'GET') {
        if (parts[1] === 'check') {
          if (!allow('n:' + ip, 1, 90)) return send(res, 429, { err: 'rate' }), true;
          const err = acc.check(query.get('name') || '', req.headers['x-pf-tok']);
          return send(res, 200, err ? { err } : { ok: true }), true;
        }
        if (parts[1] === 'tg') return send(res, 200, telegram.info()), true;
        if (parts[1] === 'invite') {
          const k = devKey(req, ip), v = invites.get(k);
          if (!v || Date.now() - v.at > 5 * 60e3) { invites.delete(k); return send(res, 200, {}), true; }
          invites.delete(k);
          return send(res, 200, { room: v.room, t: v.t }), true;
        }
        if (parts[1] === 'admin') {
          // back office: the owner only (their device token in the header)
          const me = acc.byToken(req.headers['x-pf-tok']);
          if (!me || !me.owner) return send(res, 403, { err: 'owner' }), true;
          const users = store.all('user');
          const latest = [...users].sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, 40)
            .map((u) => ({ n: u.name, c: u.created || 0, s: u.seen || 0, tg: u.tg ? 1 : 0, o: u.owner ? 1 : 0 }));
          const tours = store.all('tour'), tc = { open: 0, live: 0, done: 0 };
          for (const t of tours) tc[t.st] = (tc[t.st] || 0) + 1;
          return send(res, 200, {
            now: Date.now(),
            users: { total: users.length, tg: users.filter((u) => u.tg).length, created: users.map((u) => u.created || 0), seen: users.map((u) => u.seen || 0) },
            latest, tours: tc, live: api.live ? api.live() : null, store: store.kind, ok: !store.lastError,
          }), true;
        }
        if (parts[1] === 'status') {
          // the raw storage error and the database host shape are for the owner only (they can name server paths)
          const me = acc.byToken(req.headers['x-pf-tok']), own = !!(me && me.owner);
          return send(res, 200, { cpuMs: api.bench ? api.bench() : undefined, store: store.kind, ok: !store.lastError, err: own ? store.lastError || undefined : undefined, db: own ? store.urlShape || undefined : undefined, users: store.map('user').size, tours: store.map('tour').size }), true;
        }
        if (parts[1] === 't' && parts.length === 2) {
          const list = store.all('tour').sort((a, b) => (a.st === 'done') - (b.st === 'done') || b.created - a.created).slice(0, 40).map(summary);
          return send(res, 200, { list }), true;
        }
        if (parts[1] === 't' && parts.length === 3) {
          const t = store.get('tour', parts[2]);
          if (!t) return send(res, 404, { err: 'nf' }), true;
          if (query.get('v') && +query.get('v') === t.v) return send(res, 200, { same: true, v: t.v }), true;
          return send(res, 200, { t: full(t) }), true;
        }
        return send(res, 404, { err: 'nf' }), true;
      }
      if (req.method !== 'POST') return send(res, 405, { err: 'method' }), true;
      const body = await readBody(req);
      if (!body || typeof body !== 'object') return send(res, 400, { err: 'body' }), true;
      if (parts[1] === 'invite') {
        const room = String(body.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4), t = String(body.t || '').replace(/[^a-f0-9]/g, '').slice(0, 12);
        if (room.length !== 4 && !t) return send(res, 400, { err: 'body' }), true;
        if (invites.size > 5000) invites.clear();
        invites.set(devKey(req, ip), { room: room.length === 4 ? room : '', t, at: Date.now() });
        return send(res, 200, { ok: true }), true;
      }
      if (parts[1] === 'tg') {
        if (parts[2] !== 'hook' && parts[2] !== 'poll' && !allow('n:' + ip, 2, 90)) return send(res, 429, { err: 'rate' }), true;
        const [code, out] = await telegram.handle(parts, body, req);
        return send(res, code, out), true;
      }
      if (parts[1] === 'hello') {
        const u = acc.hello(body.tok) || (body.cert ? acc.restore(body.tok, body.cert) : null);
        return send(res, 200, u ? { user: acc.pub(u), cert: acc.cert(u, body.tok) } : { err: 'unknown' }), true;
      }
      if (parts[1] === 'name') {
        // name changes and owner-key attempts are the expensive (guessable) ones
        if (!allow('n:' + ip, body.okey ? 15 : 3, 90)) return send(res, 429, { err: 'rate' }), true;
        const r = acc.claim({ name: body.name, tok: body.tok, okey: body.okey });
        if (r.err) return send(res, 200, { err: r.err }), true;
        // keep the name in tournaments that have not started yet
        for (const t of store.all('tour')) {
          if (t.st !== 'open') continue;
          const p = t.players.find((q) => q.id === r.user.id);
          if (p && p.n !== r.user.name) { p.n = r.user.name; touch(t); }
        }
        return send(res, 200, { user: acc.pub(r.user), tok: r.tok, cert: acc.cert(r.user, r.tok) }), true;
      }
      if (parts[1] === 't' && parts.length === 2) {
        const r = create(body);
        return send(res, r.err ? 403 : 200, r), true;
      }
      if (parts[1] === 't' && parts.length === 4) {
        const t = store.get('tour', parts[2]);
        if (!t) return send(res, 404, { err: 'nf' }), true;
        const u = acc.byToken(body.tok);
        if (!u) return send(res, 401, { err: 'auth' }), true;
        const fn = Object.hasOwn(actions, parts[3]) ? actions[parts[3]] : null;   // never Object.prototype names
        if (!fn) return send(res, 404, { err: 'nf' }), true;
        if ((parts[3]==='result' || parts[3]==='live') && !u.owner)
          return send(res,403,{err:'owner'}), true;
        const r = fn(t, body, u);
        if (r.err) return send(res, 200, { err: r.err, t: full(t) }), true;
        if (r.deleted) return send(res, 200, { deleted: true }), true;
        touch(t);
        return send(res, 200, { t: full(t) }), true;
      }
      return send(res, 404, { err: 'nf' }), true;
    } catch (e) {
      console.error('api', url, e);
      return send(res, 500, { err: 'server' }), true;
    }
  }
  // Only the simulation can submit a competitive score. The owner retains
  // manual scorekeeping for physical/offline tables.
  function recordGame(g,now) {
    const {id,r,m}=g.tour, t=store.get('tour',id), match=t?.R[r]?.m[m];
    if(!match || t.st!=='live' || match.sa!=null)return false;
    const [a,b]=g.score.p;
    if(t.fmt==='cup' && (r!==t.R.length-1 || !Number.isInteger(a) || !Number.isInteger(b) ||
       a<0 || b<0 || a+b>t.pts || (g.winner>=0 && g.winner!==(a>b?0:1))))return false;
    if(g.winner>=0){
      if(a+b!==t.pts || a===b)return false;
      Object.assign(match,{sa:a,sb:b,by:'server',at:Date.now()});
      delete match.live;
      advance(t);
      g.recorded=true;
    }else{
      const live=match.live;
      if(live && live.a===a && live.b===b && now-live.at/1000<30)return true;
      match.live={a,b,at:Date.now()};
    }
    touch(t);
    return true;
  }
  const api = { handle, acc, recordGame };
  return api;
}

module.exports = { createApi };
