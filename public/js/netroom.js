// Fuego room transport. Snapshots replace previous state per seat.
export function createRoomClient(url) {
  let disposed = false, retryTimer = 0;
  // Keys stay in this tab. An invite opened in a new tab must not take
  // over the originating socket, even when sessionStorage was cloned.
  const ticket='pf.arena.resume';
  let restoring='',restoredRoom='',savedAt=0,activeId='',pendingExit=false;
  function remember(id){
    if(id===activeId && Date.now()-savedAt<1000 && id)return;
    activeId=id;savedAt=Date.now();
    try{
      if(!id)sessionStorage.removeItem(ticket);
      else sessionStorage.setItem(ticket,JSON.stringify({id,peer:myPeer,key:myKey,at:savedAt}));
    }catch{}
  }
  const departed = new Set();
  let myState = '', myTok = '';   // what this player is doing (for the owner's back office), resent after a reconnect
  let ws = null, myPeer = null, myKey = null, isOpen = false, retry = 800, lastArrival = 0, dropTimer = 0, pingAt = 0;
  try{
    const prev=JSON.parse(sessionStorage.getItem(ticket));
    if(prev && Date.now()-prev.at<16000 && performance.getEntriesByType('navigation')[0]?.type==='reload'){
      myPeer=prev.peer;myKey=prev.key;restoring=prev.id;
    }
  }catch{}
  // ---- clock sync with the server (NTP-style): keep the samples with the fastest round trips ----
  const clk = { off: 0, rtt: 0, min: 0, ok: false, samples: [], timer: 0, jit: 0 };
  function syncTick() { if (!pingAt) pingAt = performance.now(); raw({ t: 'time', c: performance.timeOrigin + performance.now() }); }
  function onTime(m) {
    pingAt = 0;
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
  const connL = new Set(), arenaL=new Set();
  const st = (name) => {
    let s = rooms.get(name);
    if (!s) { s = { name, peers: new Map(), mine: {}, L: new Set(), E: new Set(), want: false, ok: false, waiters: [], snap: Object.freeze([]), timer: 0, tok: '' }; rooms.set(name, s); }
    return s;
  };
  // uid: the account the server verified for that peer (from the token it joined with), never self-declared
  const peerObj = (peer, p, me, uid) => Object.freeze({ peer, uid: uid || '', by: null, isMe: !!me, sameTab: !!me, kind: 'viewer', guest: false, presence: Object.freeze(p || {}), updatedAt: Date.now() });
  const joinMsg = (s) => (s.tok ? { t: 'join', room: s.name, tok: s.tok } : { t: 'join', room: s.name });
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
    if (s.timer) return;
    // a choked uplink (weak mobile data, a VPN): presence is state, so rather than queue stale frames behind each
    // other (every one adding delay) wait until the socket drains and send only the newest
    const busy = ws && ws.bufferedAmount > 6000;
    s.timer = setTimeout(() => { s.timer = 0; if (!s.ok) return; if (ws && ws.bufferedAmount > 6000) return sendPres(s); raw({ t: 'pres', room: s.name, p: s.mine }); }, busy ? 40 : 16);
  }
  function connect() {
    if (disposed) return;
    ws = new WebSocket(url);
    ws.onopen = () => {
      isOpen = true; retry = 800; pingAt = 0; startSync();
      // back after a drop: ask for our old peer id first (the server keeps our seats ~15 s), then rejoin the rooms
      if (myPeer && myKey) raw({ t: 'resume', peer: myPeer, key: myKey });
      if(pendingExit){raw({t:'arena',op:'leave'});pendingExit=false;}
      for (const room of departed) raw({t:'leave', room});
      departed.clear();
      for (const s of rooms.values()) if (s.want) raw(joinMsg(s));
      if (myState) raw(myTok ? { t: 'st', s: myState, tok: myTok } : { t: 'st', s: myState });
      connL.forEach((f) => f(true));
    };
    ws.onclose = onClose;
    ws.onmessage = onMessage;
  }
  function onClose() {
    clearInterval(clk.timer);
    isOpen = false; pingAt = 0; connL.forEach((f) => f(false));
    // a short drop is not "everyone left": keep the peers; the rejoin reconciles them. Only a long outage clears them.
    for (const s of rooms.values()) s.ok = false;
    clearTimeout(dropTimer);
    // a long outage: a room that asked to be told (onPeers' second argument) hears "connection lost"; for the
    // others everybody has left. (Reporting it as "everyone left" made a host replace all players with bots.)
    dropTimer = setTimeout(() => {
      if (isOpen) return;
      for (const s of rooms.values()) {
        const left = [...s.peers.values()]; s.peers.clear();
        if (s.E.size) { for (const f of [...s.E]) { try { f({ code: 'connection_lost' }); } catch (e) { console.error(e); } } }
        else if (left.length) emit(s, [], left, []);
      }
    }, 16000);
    retryTimer = setTimeout(connect, retry); retry = Math.min(8000, retry * 1.6);
  }
  // half-open socket (a network switch without a FIN): the browser may wait a long time before it notices. No clock
  // reply for 7 s means the link is dead — drop it ourselves; the resume key keeps our seats on the server.
  const heartbeat = setInterval(() => {
    if (!isOpen || !pingAt || performance.now() - pingAt < 7000) return;
    const w = ws; w.onclose = null; w.onmessage = null; try { w.close(); } catch (e) { /* ignore */ }
    onClose();
  }, 2000);
  const resetPing = () => { pingAt = 0; };
  document.addEventListener('visibilitychange', resetPing);   // timers were frozen in the background, not the network
  function onMessage(e) {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hello') { myPeer = m.peer; if (m.key) myKey = m.key; return; }
      if(m.t==='arena'){
        if(m.op==='state'){
          m.restored=!!restoring && (m.id===restoring || m.previousId===restoring);
          if(m.restored && (!m.spectator || m.nextSeat!=null) && !m.ranked && !m.tour && /^[A-Z0-9]{4}$/.test(m.h.code))
            restoredRoom='pf-'+m.h.code.toLowerCase();
          restoring='';
          remember(m.h.ph==='over'?'':m.id);
        }else if(m.op==='ended')remember('');
        for(const f of arenaL) f(m,myPeer);
        return;
      }
      if (m.t === 'time') { onTime(m); return; }
      const s = rooms.get(m.room); if (!s) return;
      if (m.t === 'joined') {
        s.ok = true; s.everOk = true; clearTimeout(dropTimer);
        const old = new Map(s.peers); s.peers.clear();
        const joined = [], updated = [];
        for (const q of m.peers || []) { const o = peerObj(q.peer, q.p, false, q.u); s.peers.set(q.peer, o); (old.has(q.peer) ? updated : joined).push(o); old.delete(q.peer); }
        if (!updated.length && !old.size) joined.unshift(peerObj(myPeer, s.mine, true));   // a first join (not a rejoin)
        emit(s, joined, [...old.values()], updated);
        if (Object.keys(s.mine).length) sendPres(s);
        s.waiters.splice(0).forEach((w) => w.res());
      } else if (m.t === 'pres') {
        const had = s.peers.has(m.peer); const o = peerObj(m.peer, m.p, false, m.u); s.peers.set(m.peer, o);
        lastArrival = performance.now();
        emit(s, had ? [] : [o], [], had ? [o] : []);
      } else if (m.t === 'left') {
        const o = s.peers.get(m.peer); if (o) { s.peers.delete(m.peer); emit(s, [], [o], []); }
      } else if (m.t === 'error') { s.waiters.splice(0).forEach((w) => w.rej({ code: m.code })); forget(s); }
  }
  // a join that never got in leaves nothing behind (else every reconnect would rejoin it and use up the room limit)
  function forget(s) { if (s.everOk || s.name === 'lobby') return; s.want = false; s.L.clear(); s.E.clear(); clearTimeout(s.timer); rooms.delete(s.name); }
  function api(name) {
    const s = st(name);
    return {
      name,
      presence(patch, urgent) {
        const next = { ...s.mine };
        for (const k in patch) { if (patch[k] === null) delete next[k]; else next[k] = patch[k]; }
        s.mine = next; sendPres(s, urgent); return Promise.resolve();
      },
      onPeers(fn, onErr) {
        s.L.add(fn); if (onErr) s.E.add(onErr);
        setTimeout(() => { if (s.L.has(fn)) fn({ peers: s.snap, joined: [...s.snap], left: [], updated: [] }); }, 0);
        return () => { s.L.delete(fn); if (onErr) s.E.delete(onErr); };
      },
      peers() { return s.snap; },
      connected() { return isOpen && (s.ok || name === 'lobby'); },
      onConnection(fn) { connL.add(fn); setTimeout(() => { if (connL.has(fn)) fn(isOpen); }, 0); return () => connL.delete(fn); },
      leave() { if (!isOpen) departed.add(name); s.want = false; s.ok = false; s.L.clear(); s.E.clear(); clearTimeout(s.timer); raw({ t: 'leave', room: name }); rooms.delete(name); return Promise.resolve(); },
    };
  }
  const lobby = st('lobby'); lobby.want = true;
  connect();
  const base = api('lobby');
  return Object.freeze({
    ...base,
    onArena(fn){arenaL.add(fn);return ()=>arenaL.delete(fn)},
    arena(op,data={}){
      if(op==='leave'){
        restoring='';remember('');pendingExit=!isOpen;
        if(restoredRoom){
          if(isOpen)raw({t:'leave',room:restoredRoom});else departed.add(restoredRoom);
          restoredRoom='';
        }
      }
      if(!isOpen || (op==='input' && !data.hit && ws.bufferedAmount>6000))return false;
      raw({...data,t:'arena',op});return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true; isOpen = false;
      clearTimeout(retryTimer); clearTimeout(dropTimer);
      clearInterval(heartbeat); clearInterval(clk.timer);
      document.removeEventListener('visibilitychange', resetPing);
      for (const s of rooms.values()) {
        clearTimeout(s.timer); s.ok = false;
        s.L.clear(); s.E.clear();
        for (const w of s.waiters.splice(0)) w.rej({code:'closed'});
      }
      rooms.clear(); connL.clear(); arenaL.clear(); departed.clear();
      ws.onopen = ws.onclose = ws.onmessage = null;
      ws.close();
    },
    // server clock in seconds (shared by every player in the room), round trip and its jitter in ms
    serverNow() { return (performance.timeOrigin + performance.now() + clk.off) / 1000; },
    clockReady() { return clk.ok; },
    rtt() { return clk.rtt; },
    rttMin() { return clk.min || clk.rtt; },
    jitter() { return clk.jit; },
    // 'menu' | 'lobby' | 'bots' | 'practice' | 'online' | 'tour' | 'away'; sent only when it changes
    status(s, tok) {
      if (s === myState && (tok || '') === myTok) return;
      const withTok = tok && tok !== myTok; myState = s; myTok = tok || '';
      raw(withTok ? { t: 'st', s, tok } : { t: 'st', s });
    },
    // tok (optional): the account token, so the server can tell the others which account this peer really is
    join(name, tok) {
      if (disposed) return Promise.reject({code:'closed'});
      departed.delete(name);
      const s = st(name); s.want = true; if (typeof tok === 'string') s.tok = tok;
      return new Promise((res, rej) => {
        const a = api(name);
        if (s.ok) return res(a);
        let timer = 0;
        s.waiters.push({ res: () => { clearTimeout(timer); res(a); }, rej: (e) => { clearTimeout(timer); rej(e); } });
        if (s.waiters.length === 1) raw(joinMsg(s));
        timer = setTimeout(() => { const i = s.waiters.findIndex((w) => w.timer === timer); if (i >= 0) s.waiters.splice(i, 1); forget(s); rej({ code: 'upstream_error' }); }, 10000);
        s.waiters[s.waiters.length - 1].timer = timer;
      });
    },
  });
}
