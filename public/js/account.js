// The player's account on the game server: a unique name bound to this device by a token kept in localStorage.
// The game never blocks on the server: offline (no server, a flaky network, inside Claude) the local name is used
// and the device signs in again the next time the server answers.
import './names.js';
const N = globalThis.PFNames;

const get = (k, d) => { try { const v = localStorage.getItem('pf_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
const set = (k, v) => { try { if (v === null) localStorage.removeItem('pf_' + k); else localStorage.setItem('pf_' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } };

const hasServer = !(window.claude && typeof window.claude.use === 'function') && /^https?:$/.test(location.protocol);

async function call(path, body, ms = 8000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(path, body === undefined
      ? { cache: 'no-store', signal: ctl.signal, headers: account.tok ? { 'x-pf-tok': account.tok } : {} }
      : { method: 'POST', cache: 'no-store', signal: ctl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 429) return { err: 'rate' };
    if (r.status >= 500 && r.status !== 503) return { err: 'offline' };
    return await r.json();
  } catch (e) { return { err: 'offline' }; } finally { clearTimeout(timer); }
}

const listeners = new Set();
export const account = {
  N,
  hasServer,
  tok: get('tok', ''),
  user: get('user', null),          // {id, name, owner} as the server last confirmed it
  state: 'idle',                    // idle | ok | need (a name must be chosen) | offline
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit() { for (const f of listeners) try { f(account); } catch (e) { console.error(e); } },
  get name() { return (account.user && account.user.name) || get('name', ''); },
  get owner() { return !!(account.user && account.user.owner); },
  msg(code) { return N.MESSAGES[code] || 'Не получилось: ' + code; },

  apply(r) {
    if (r.tok) { account.tok = r.tok; set('tok', r.tok); }
    if (r.cert) set('cert', r.cert);   // the signed passport that restores this account if the server ever loses it
    account.user = r.user; set('user', r.user);
    set('name', r.user.name);
    account.state = 'ok'; account.emit();
  },

  // On start: confirm this device's account, or quietly re-register the name it had (a new server, a wiped
  // database, a player from before names were unique). Ends in state 'ok', 'need' or 'offline'.
  async init() {
    if (!hasServer) { account.state = account.name ? 'offline' : 'need'; account.emit(); return account.state; }
    const local = account.name;
    if (account.tok) {
      const r = await call('/api/hello', { tok: account.tok, cert: get('cert', '') || undefined });
      if (r.user) { account.apply(r); return 'ok'; }
      if (r.err !== 'unknown') { account.state = local ? 'offline' : 'need'; account.emit(); return account.state; }
    }
    if (local && !N.check(local)) {
      const r = await call('/api/name', { name: local, tok: account.tok || undefined });
      if (r.user) { account.apply(r); return 'ok'; }
      if (r.err === 'offline' || r.err === 'rate') { account.state = 'offline'; account.emit(); return 'offline'; }
    }
    account.state = 'need'; account.emit();
    return 'need';
  },

  // Live check while typing: null when free (or already mine), else an error code
  async check(name) {
    const local = N.check(name);
    if (local && !(local === 'reserved' && N.key(name) === N.ownerKey)) return local;
    if (!hasServer) return local;
    const r = await call('/api/check?name=' + encodeURIComponent(N.clean(name)));
    return r.ok ? null : r.err;
  },

  async claim(name, okey) {
    if (!hasServer) {
      const e = N.check(name);
      if (e) return e;
      set('name', N.clean(name)); account.state = 'offline'; account.emit(); return null;
    }
    const r = await call('/api/name', { name: N.clean(name), tok: account.tok || undefined, okey: okey || undefined });
    if (r.user) { account.apply(r); return null; }
    return r.err || 'offline';
  },

  // ---- Telegram ----
  tgInfo: () => (hasServer ? call('/api/tg') : Promise.resolve({ enabled: false })),
  tgLink: () => call('/api/tg/link', { tok: account.tok }),
  tgLogin: () => call('/api/tg/login', {}),
  tgPoll: (code, key) => call('/api/tg/poll', { code, key }),
  tgUnlink: () => call('/api/tg/unlink', { tok: account.tok }),
  async refresh() { if (!account.tok) return; const r = await call('/api/hello', { tok: account.tok, cert: get('cert', '') || undefined }); if (r.user) account.apply(r); },

  // ---- invite hand-off between a browser tab and the installed game ----
  leaveInvite: (inv) => call('/api/invite', inv, 4000),
  takeInvite: () => (hasServer ? call('/api/invite', undefined, 4000) : Promise.resolve({})),

  // ---- tournaments ----
  tours: () => call('/api/t'),
  tour: (id, v) => call('/api/t/' + id + (v ? '?v=' + v : '')),
  createTour: (o) => call('/api/t', { ...o, tok: account.tok }),
  tourAct: (id, action, o = {}) => call('/api/t/' + id + '/' + action, { ...o, tok: account.tok }),
};
