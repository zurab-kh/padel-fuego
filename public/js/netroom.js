// WebSocket rooms with the same shape as the Claude artifact `room` capability
// (presence + onPeers + named rooms), backed by our own server (server.js).
export function createRoomClient(url) {
  let ws = null, myPeer = null, isOpen = false, retry = 800;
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
  function sendPres(s) { if (s.timer) return; s.timer = setTimeout(() => { s.timer = 0; if (s.ok) raw({ t: 'pres', room: s.name, p: s.mine }); }, 33); }
  function connect() {
    ws = new WebSocket(url);
    ws.onopen = () => { isOpen = true; retry = 800; for (const s of rooms.values()) if (s.want) raw({ t: 'join', room: s.name }); connL.forEach((f) => f(true)); };
    ws.onclose = () => {
      isOpen = false; connL.forEach((f) => f(false));
      for (const s of rooms.values()) { s.ok = false; const left = [...s.peers.values()]; s.peers.clear(); if (left.length) emit(s, [], left, []); }
      setTimeout(connect, retry); retry = Math.min(8000, retry * 1.6);
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hello') { myPeer = m.peer; return; }
      const s = rooms.get(m.room); if (!s) return;
      if (m.t === 'joined') {
        s.ok = true; s.peers.clear();
        const joined = (m.peers || []).map((q) => { const o = peerObj(q.peer, q.p); s.peers.set(q.peer, o); return o; });
        emit(s, [peerObj(myPeer, s.mine, true), ...joined]);
        if (Object.keys(s.mine).length) sendPres(s);
        s.waiters.splice(0).forEach((w) => w.res());
      } else if (m.t === 'pres') {
        const had = s.peers.has(m.peer); const o = peerObj(m.peer, m.p); s.peers.set(m.peer, o);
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
      presence(patch) {
        const next = { ...s.mine };
        for (const k in patch) { if (patch[k] === null) delete next[k]; else next[k] = patch[k]; }
        s.mine = next; sendPres(s); return Promise.resolve();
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
