// WebSocket rooms with the same shape as the Claude artifact `room` capability
// (presence + onPeers + named rooms), backed by our own server (server.js).
export function createRoomClient(url) {
  let ws = null, myPeer = null, myKey = null, isOpen = false, retry = 800, lastArrival = 0, dropTimer = 0;
  // ---- clock sync with the server (NTP-style): keep the samples with the fastest round trips ----
  const clk = { off: 0, rtt: 0, min: 0, ok: false, samples: [], timer: 0, jit: 0 };
  function syncTick() { raw({ t: 'time', c: performance.timeOrigin + performance.now() }); }
  function onTime(m) {
    const pn = performance.now(), now = performance.timeOrigin + pn, rtt = now - m.c;
    if (!(rtt >= 0 && rtt < 5000)) return;
    // our own device stalled during this round trip (notification, app switch): the delay was local, not the network
    const lf = window.__pfLastFrame, st = window.__pfStallAt;
    if ((lf && pn - lf > (window.__pfHitchMs || 90)) || (st && performance.timeOrigin + st >= m.c - 20)) return;
    clk.samples.push({ rtt, off: m.s + rtt / 2 - now });
    if (clk.samples.length > 16) clk.samples.shift();
    const best = clk.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    // move toward the best estimate smoothly so game time never jumps
    clk.off = clk.ok ? clk.off + (best.off - clk.off) * 0.35 : best.off; clk.ok = true;
    clk.rtt = clk.rtt ? clk.rtt * 0.7 + rtt * 0.3 : rtt;
    clk.jit = clk.jit * 0.8 + Math.min(80, Math.abs(rtt - best.rtt)) * 0.2;
    clk.min = best.rtt;
  }
  function startSync() {
    clearInterval(clk.timer); clk.samples = [];
    let n = 0; syncTick();
    clk.timer = setInterval(() => { syncTick(); if (++n === 6) { clearInterval(clk.timer); clk.timer = setInterval(syncTick, 2000); } }, 160);
  }
  const rooms = new Map();
  const connL = new Set();
  const st = (name) => {
    let s = rooms.get(name);
    if (!s) { s = { name, peers: new Map(), mine: {}, L: new Set(), want: false, ok: false, waiters: [], snap: Object.freeze([]), timer: 0 }; rooms.set(name, s); }
    return s;
  };
  const peerObj = (peer, p, me) => Object.freeze({ peer, by: null, isMe: !!me, sameTab: !!me, kind: 'viewer', guest: false, presence: Object.freeze(p || {}), updatedAt: Date.now() });
  function emit(s, joined = [], left = [], updated = []) {
    const arr = []; if (myPeer) arr.push(peerObj(myPeer, s.mine, true));
    for (const o of s.peers.values()) arr.push(o);
    s.snap = Object.freeze(arr);
    const ch = { peers: s.snap, joined, left, updated };
    for (const f of s.L) { try { f(ch); } catch (e) { console.error(e); } }
  }
  const raw = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
  function sendPres(s, urgent) {
    if (urgent) { clearTimeout(s.timer); s.timer = 0; if (s.ok) raw({ t: 'pres', room: s.name, p: s.mine }); return; }
    if (s.timer) return; s.timer = setTimeout(() => { s.timer = 0; if (s.ok) raw({ t: 'pres', room: s.name, p: s.mine }); }, 16);
  }
  function connect() {
    ws = new WebSocket(url);
    ws.onopen = () => {
      isOpen = true; retry = 800; startSync();
      // back after a drop: ask for our old peer id first (the server keeps our seats ~15 s), then rejoin the rooms
      if (myPeer && myKey) raw({ t: 'resume', peer: myPeer, key: myKey });
      for (const s of rooms.values()) if (s.want) raw({ t: 'join', room: s.name });
      connL.forEach((f) => f(true));
    };
    ws.onclose = () => {
      isOpen = false; connL.forEach((f) => f(false));
      // a short drop is not "everyone left": keep the peers; the rejoin reconciles them. Only a long outage clears them.
      for (const s of rooms.values()) s.ok = false;
      clearTimeout(dropTimer);
      dropTimer = setTimeout(() => { if (isOpen) return; for (const s of rooms.values()) { const left = [...s.peers.values()]; s.peers.clear(); if (left.length) emit(s, [], left, []); } }, 16000);
      setTimeout(connect, retry); retry = Math.min(8000, retry * 1.6);
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hello') { myPeer = m.peer; if (m.key) myKey = m.key; return; }
      if (m.t === 'time') { onTime(m); return; }
      const s = rooms.get(m.room); if (!s) return;
      if (m.t === 'joined') {
        s.ok = true; clearTimeout(dropTimer);
        const old = new Map(s.peers); s.peers.clear();
        const joined = [], updated = [];
        for (const q of m.peers || []) { const o = peerObj(q.peer, q.p); s.peers.set(q.peer, o); (old.has(q.peer) ? updated : joined).push(o); old.delete(q.peer); }
        if (!updated.length && !old.size) joined.unshift(peerObj(myPeer, s.mine, true));   // a first join (not a rejoin)
        emit(s, joined, [...old.values()], updated);
        if (Object.keys(s.mine).length) sendPres(s);
        s.waiters.splice(0).forEach((w) => w.res());
      } else if (m.t === 'pres') {
        const had = s.peers.has(m.peer); const o = peerObj(m.peer, m.p); s.peers.set(m.peer, o);
        lastArrival = performance.now();
        emit(s, had ? [] : [o], [], had ? [o] : []);
      } else if (m.t === 'left') {
        const o = s.peers.get(m.peer); if (o) { s.peers.delete(m.peer); emit(s, [], [o], []); }
      } else if (m.t === 'error') s.waiters.splice(0).forEach((w) => w.rej({ code: m.code }));
    };
  }
  function api(name) {
    const s = st(name);
    return {
      name,
      presence(patch, urgent) {
        const next = { ...s.mine };
        for (const k in patch) { if (patch[k] === null) delete next[k]; else next[k] = patch[k]; }
        s.mine = next; sendPres(s, urgent); return Promise.resolve();
      },
      onPeers(fn, onErr) { s.L.add(fn); setTimeout(() => { if (s.L.has(fn)) fn({ peers: s.snap, joined: [...s.snap], left: [], updated: [] }); }, 0); return () => s.L.delete(fn); },
      peers() { return s.snap; },
      connected() { return isOpen && s.ok; },
      onConnection(fn) { connL.add(fn); setTimeout(() => fn(isOpen), 0); return () => connL.delete(fn); },
      leave() { s.want = false; s.ok = false; s.L.clear(); clearTimeout(s.timer); raw({ t: 'leave', room: name }); rooms.delete(name); return Promise.resolve(); },
    };
  }
  const lobby = st('lobby'); lobby.want = true;
  connect();
  const base = api('lobby');
  return Object.freeze({
    ...base,
    // server clock in seconds (shared by every player in the room), round trip and its jitter in ms
    serverNow() { return (performance.timeOrigin + performance.now() + clk.off) / 1000; },
    clockReady() { return clk.ok; },
    rtt() { return clk.rtt; },
    rttMin() { return clk.min || clk.rtt; },
    jitter() { return clk.jit; },
    join(name) {
      const s = st(name); s.want = true;
      return new Promise((res, rej) => {
        const a = api(name);
        if (s.ok) return res(a);
        s.waiters.push({ res: () => res(a), rej });
        raw({ t: 'join', room: name });
        setTimeout(() => rej({ code: 'upstream_error' }), 10000);
      });
    },
  });
}
