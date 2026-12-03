// Durable storage for player accounts and tournaments.
//
//   DATABASE_URL set  → PostgreSQL (any provider: Neon, Supabase, Render…). One table, one JSON document per row.
//   otherwise         → a JSON file (DATA_FILE, default ./data/db.json). On hosts with a throw-away disk (Render's free
//                       plan) that file is lost on every deploy or restart; the game re-registers names from the
//                       players' devices, but tournaments only survive with a database.
//
// Everything is held in memory (the data is small: names and tournaments); every change is written through in the
// background, coalesced per document, in order.
const fs = require('fs');
const path = require('path');

class Store {
  constructor() {
    this.kinds = new Map();      // kind -> Map(id -> doc)
    this.dirty = new Map();      // 'kind\u0000id' -> doc | null (delete)
    this.kind = 'memory';
    this.flushing = false;
    this.lastError = '';
  }

  async init() {
    // tolerate a pasted `psql '…'` command, quotes and spaces around the connection string
    let url = String(process.env.DATABASE_URL || '').trim().replace(/^psql\s+/, '').replace(/^['"]|['"]$/g, '').trim();
    if (url) {
      try {
        const { Pool } = require('pg');
        const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
        // ssl is set below; the URL's own sslmode / channel_binding switches are dropped (node-postgres handles TLS itself)
        let clean = url;
        try { const u = new URL(url); for (const k of ['sslmode', 'channel_binding', 'sslrootcert']) u.searchParams.delete(k); clean = u.toString(); } catch (e) { /* keep as given */ }
        this.pool = new Pool({ connectionString: clean, ssl: local ? false : { rejectUnauthorized: false }, max: 3, idleTimeoutMillis: 30000, connectionTimeoutMillis: 15000 });
        await this.pool.query('create table if not exists pf_docs (kind text not null, id text not null, doc jsonb not null, updated timestamptz not null default now(), primary key (kind, id))');
        const { rows } = await this.pool.query('select kind, id, doc from pf_docs');
        for (const r of rows) this.map(r.kind).set(r.id, r.doc);
        this.kind = 'postgres';
        console.log('store: postgres,', rows.length, 'documents');
        return;
      } catch (e) {
        // never echo the connection string (it holds the password)
        const msg = String(e.message || e).replace(/postgres(ql)?:\/\/\S+/g, '[url]').slice(0, 200);
        console.error('store: postgres unavailable, falling back to file:', msg);
        this.lastError = 'postgres: ' + (e.code ? e.code + ' ' : '') + msg;
        this.urlShape = url ? url.replace(/:\/\/[^@]*@/, '://***@').replace(/\?.*/, '') .replace(/\/\/\*\*\*@([^/:]+)/, (m, h) => '//***@' + h.replace(/^[^.]+/, 'ep-…')) : '';
        this.pool = null;
      }
    }
    this.file = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'db.json');
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [kind, docs] of Object.entries(data)) for (const [id, doc] of Object.entries(docs)) this.map(kind).set(id, doc);
    } catch (e) { if (e.code !== 'ENOENT') console.error('store: could not read', this.file, e.message); }
    this.kind = 'file';
    console.log('store: file', this.file);
  }

  map(kind) { let m = this.kinds.get(kind); if (!m) this.kinds.set(kind, (m = new Map())); return m; }
  get(kind, id) { return this.map(kind).get(id); }
  all(kind) { return [...this.map(kind).values()]; }
  put(kind, id, doc) { this.map(kind).set(id, doc); this.dirty.set(kind + '\u0000' + id, doc); this.schedule(); }
  del(kind, id) { this.map(kind).delete(id); this.dirty.set(kind + '\u0000' + id, null); this.schedule(); }

  schedule() {
    if (this.timer || this.flushing) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, this.pool ? 30 : 400);
  }
  async flush() {
    if (this.flushing || !this.dirty.size) return;
    this.flushing = true;
    const batch = [...this.dirty]; this.dirty.clear();
    let failed = false;
    try {
      if (this.pool) {
        for (const [k, doc] of batch) {
          const [kind, id] = k.split('\u0000');
          if (doc === null) await this.pool.query('delete from pf_docs where kind = $1 and id = $2', [kind, id]);
          else await this.pool.query('insert into pf_docs (kind, id, doc, updated) values ($1, $2, $3, now()) on conflict (kind, id) do update set doc = excluded.doc, updated = now()', [kind, id, JSON.stringify(doc)]);
        }
      } else if (this.file) {
        const out = {};
        for (const [kind, m] of this.kinds) out[kind] = Object.fromEntries(m);
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = this.file + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(out));
        fs.renameSync(tmp, this.file);
      }
      this.lastError = '';
    } catch (e) {
      console.error('store: write failed', e.message);
      this.lastError = e.message;
      // keep the newest version of each failed document and try again shortly
      for (const [k, doc] of batch) if (!this.dirty.has(k)) this.dirty.set(k, doc);
      failed = true;
      setTimeout(() => this.schedule(), 3000);   // back off: a failing database is not hammered every 30 ms
    } finally {
      this.flushing = false;
      if (this.dirty.size && !failed) this.schedule();
    }
  }
  async close() {
    clearTimeout(this.timer); this.timer = null;
    // a flush may be running right now: wait for it, then write whatever is still pending
    for (let i = 0; i < 40 && this.flushing; i++) await new Promise((r) => setTimeout(r, 50));
    for (let i = 0; i < 3 && this.dirty.size; i++) await this.flush();
    if (this.pool) await this.pool.end().catch(() => {});
  }
}

module.exports = { Store };
