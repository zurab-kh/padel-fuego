// Player accounts: a unique display name bound to a device token. No passwords: the token lives in the player's
// browser; the server keeps only its SHA-256. The owner proves ownership with the owner key once per device.
const crypto = require('crypto');
require('../public/js/names.js');
const N = globalThis.PFNames;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const TOK_RE = /^[A-Za-z0-9_-]{32,64}$/;
// The owner key itself is never stored; only this hash (OWNER_KEY_SHA256 in the environment overrides it).
const OWNER_HASH = process.env.OWNER_KEY_SHA256 || '9613dedc1e8d51c1921aaa4826984d468e3bb94e4db5dfd877ba3d61b50ebf66';
const ownerKeyOk = (k) => {
  const norm = String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (norm.length < 12) return false;
  const a = Buffer.from(sha('pf-owner:' + norm), 'hex'), b = Buffer.from(OWNER_HASH, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

class Accounts {
  constructor(store) {
    this.store = store;
    this.byKey = new Map();   // name key -> user id
    this.byTok = new Map();   // token hash -> user id
    this.byTg = new Map();    // telegram user id -> user id
    for (const u of store.all('user')) this.index(u);
  }
  index(u) { this.byKey.set(u.key, u.id); for (const h of u.toks) this.byTok.set(h, u.id); if (u.tg) this.byTg.set(String(u.tg.id), u.id); }
  byTelegram(id) { const uid = this.byTg.get(String(id)); return uid ? this.get(uid) : null; }
  linkTelegram(u, tg) {
    if (u.tg) this.byTg.delete(String(u.tg.id));
    if (tg) { u.tg = { id: tg.id, n: tg.n, at: Date.now() }; this.byTg.set(String(tg.id), u.id); } else delete u.tg;
    this.save(u);
  }
  // a new device signed in (Telegram login): its own token, the account keeps up to 6 devices
  addDevice(u) {
    const t = crypto.randomBytes(24).toString('base64url');
    u.toks = [...u.toks, sha(t)].slice(-6); u.seen = Date.now();
    this.index(u); this.save(u);
    return t;
  }
  get(id) { return this.store.get('user', id); }
  byToken(tok) { if (!TOK_RE.test(String(tok || ''))) return null; const id = this.byTok.get(sha(tok)); return id ? this.get(id) : null; }
  save(u) { this.store.put('user', u.id, u); }
  pub(u) { return { id: u.id, name: u.name, owner: !!u.owner, tg: u.tg ? u.tg.n || 'Telegram' : '' }; }

  // Is this name available to the holder of `tok`? → null or an error code
  check(name, tok) {
    const err = N.check(name);
    if (err === 'reserved') return N.key(name) === N.ownerKey ? 'owner' : 'reserved';
    if (err) return err;
    const id = this.byKey.get(N.key(name));
    if (id) { const me = this.byToken(tok); if (!me || me.id !== id) return 'taken'; }
    return null;
  }

  // Take a name (new account), rename an existing one, or — with the owner key — claim the owner's name.
  // A device whose account was lost (a wiped database) may bring its old token back: it is adopted if the name is free.
  claim({ name, tok, okey }) {
    const display = N.clean(name);
    const k = N.key(display);
    let me = this.byToken(tok);
    let err = N.check(display);
    const ownerName = k === N.ownerKey;
    if (err === 'reserved' && ownerName) {
      if (!okey) return { err: 'owner' };
      if (!ownerKeyOk(okey)) return { err: 'badkey' };
      err = null;
    } else if (okey && !ownerKeyOk(okey)) return { err: 'badkey' };
    if (err) return { err };
    const holder = this.byKey.get(k);
    if (holder && (!me || me.id !== holder)) {
      // the owner signing in on another device: that device joins the owner's account
      if (!(ownerName && okey)) return { err: 'taken' };
      if (me) { me.toks = me.toks.filter((h) => h !== sha(tok)); this.save(me); }
      me = this.get(holder);
    }
    const t = TOK_RE.test(String(tok || '')) ? String(tok) : crypto.randomBytes(24).toString('base64url');
    if (!me) me = { id: crypto.randomBytes(5).toString('hex'), name: display, key: k, toks: [], owner: false, created: Date.now(), seen: Date.now() };
    if (me.key !== k && this.byKey.get(me.key) === me.id) this.byKey.delete(me.key);
    me.name = display; me.key = k; me.seen = Date.now();
    if (okey) me.owner = true;
    me.toks = [...me.toks.filter((h) => h !== sha(t)), sha(t)].slice(-6);
    this.index(me); this.save(me);
    return { user: me, tok: t };
  }

  hello(tok) {
    const u = this.byToken(tok);
    if (!u) return null;
    if (Date.now() - (u.seen || 0) > 3600e3) { u.seen = Date.now(); this.save(u); }
    return u;
  }
}

module.exports = { Accounts, ownerKeyOk };
