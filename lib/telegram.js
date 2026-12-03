// Telegram: bind a game account to a Telegram account with a one-time code, and sign in on a new device the same way.
//
//   Link:  the game asks for a code → the player opens t.me/<bot>?start=pf<code> (or sends the code to the bot) →
//          the bot binds their Telegram id to the account.
//   Login: a device without an account asks for a code → the player confirms it in the bot → the device receives a
//          token for the account bound to that Telegram id.
//
// Active only when TELEGRAM_BOT_TOKEN is set. Updates arrive by webhook at /api/tg/hook (registered on start with
// the service's public address; Telegram signs every request with a secret derived from the token).
const crypto = require('crypto');

function createTelegram(acc) {
  const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
  const PUBLIC = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
  const secret = TOKEN ? crypto.createHash('sha256').update('pf-tg:' + TOKEN).digest('hex').slice(0, 48) : '';
  const tg = { enabled: !!TOKEN, bot: process.env.TELEGRAM_BOT_NAME || '', ready: false, error: '' };
  const codes = new Map();   // code -> { kind: 'link'|'login', uid?, exp, status: 'wait'|'linked'|'ok'|'none'|'taken', tgn? }
  const TTL = 10 * 60e3;

  const api = async (method, body) => {
    if (!TOKEN) return null;
    try {
      const r = await fetch('https://api.telegram.org/bot' + TOKEN + '/' + method, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(10000) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.description || 'telegram error');
      return j.result;
    } catch (e) { tg.error = String(e.message || e); console.error('telegram', method, tg.error); return null; }
  };
  const say = (chat, text) => api('sendMessage', { chat_id: chat, text, disable_web_page_preview: true });

  async function start() {
    if (!TOKEN) return;
    const me = await api('getMe');
    if (me && me.username) tg.bot = me.username;
    else if (!tg.bot) { setTimeout(start, 30000).unref(); return; }   // Telegram unreachable for now: try again
    // the bot's profile text and menu (its picture can only be set in @BotFather)
    await api('setMyShortDescription', { short_description: 'Бот игры Padel Fuego: вход в аккаунт и привязка Telegram. Играть: padel-fuego.onrender.com' });
    await api('setMyDescription', { description: '🔥 Padel Fuego — 3D-падел в браузере и на телефоне: 1 на 1 и 2 на 2, онлайн с друзьями, турниры «Американо» и «Мексикано».\n\nЭтот бот привязывает твой аккаунт к Telegram:\n• в игре нажми на своё имя → «Привязать Telegram»;\n• на новом телефоне — «Войти через Telegram».\n\nИграть: https://padel-fuego.onrender.com' });
    await api('setMyCommands', { commands: [{ command: 'start', description: 'Как привязать аккаунт и войти' }, { command: 'play', description: 'Открыть игру' }] });
    await api('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Играть', web_app: { url: (PUBLIC || 'https://padel-fuego.onrender.com') + '/' } } });
    if (PUBLIC) {
      const ok = await api('setWebhook', { url: PUBLIC + '/api/tg/hook', secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true });
      tg.ready = !!ok;
      console.log('telegram: bot @' + tg.bot, ok ? 'webhook set' : 'webhook failed');
    } else console.log('telegram: no PUBLIC_URL / RENDER_EXTERNAL_URL — webhook not registered');
  }

  function newCode(kind, uid) {
    const now = Date.now();
    for (const [c, v] of codes) if (v.exp < now) codes.delete(c);
    let c; do c = String(crypto.randomInt(100000, 1000000)); while (codes.has(c));
    const key = crypto.randomBytes(12).toString('base64url');
    codes.set(c, { kind, uid, key, exp: now + TTL, status: 'wait' });
    return { code: c, key, url: tg.bot ? 'https://t.me/' + tg.bot + '?start=pf' + c : '', bot: tg.bot, ttl: TTL / 1000 };
  }

  const tgName = (from) => (from.username ? '@' + from.username : [from.first_name, from.last_name].filter(Boolean).join(' ')).slice(0, 40);

  const fails = new Map();   // chat id -> { n wrong codes, since }
  async function onUpdate(u) {
    const msg = u && u.message;
    if (!msg || !msg.from || !msg.chat || typeof msg.text !== 'string') return;
    const chat = msg.chat.id, from = msg.from;
    const m = msg.text.match(/^\/start\s+pf(\d{6})\b/) || msg.text.match(/^\s*(\d{6})\s*$/);
    if (/^\/play\b/.test(msg.text)) return say(chat, '🎾 Играть: ' + (PUBLIC || 'https://padel-fuego.onrender.com') + '/');
    if (!m) {
      return say(chat, 'Привет! Это бот игры Padel Fuego.\n\nЧтобы привязать аккаунт: в игре открой своё имя → «Привязать Telegram».\nЧтобы войти на новом телефоне: «Войти через Telegram».\n\nКод из игры можно просто прислать сюда.');
    }
    // guessing codes: at most 8 wrong ones per chat in 10 minutes
    const now = Date.now(), f = fails.get(chat);
    if (f && f.n >= 8 && now - f.at < TTL) return say(chat, 'Слишком много неверных кодов. Подожди 10 минут и получи новый код в игре.');
    const c = codes.get(m[1]);
    if (!c || c.exp < now || c.status !== 'wait') {
      if (fails.size > 5000) fails.clear();
      fails.set(chat, { n: f && now - f.at < TTL ? f.n + 1 : 1, at: f && now - f.at < TTL ? f.at : now });
      return say(chat, 'Код не найден или устарел. Получи новый в игре.');
    }
    if (c.kind === 'link') {
      const u2 = acc.get(c.uid);
      if (!u2) { c.status = 'none'; return say(chat, 'Аккаунт не найден. Попробуй ещё раз из игры.'); }
      const other = acc.byTelegram(from.id);
      if (other && other.id !== u2.id) { c.status = 'taken'; return say(chat, 'Этот Telegram уже привязан к игроку «' + other.name + '». Сначала отвяжи его там.'); }
      acc.linkTelegram(u2, { id: from.id, n: tgName(from) });
      c.status = 'linked'; c.tgn = tgName(from);
      return say(chat, '✅ Готово! Аккаунт «' + u2.name + '» привязан к этому Telegram.\n\nНа новом телефоне нажми «Войти через Telegram» — имя, прогресс в турнирах и права вернутся.');
    }
    const u3 = acc.byTelegram(from.id);
    if (!u3) { c.status = 'none'; return say(chat, 'К этому Telegram пока не привязан ни один игрок. Сначала в игре: имя → «Привязать Telegram».'); }
    c.status = 'ok'; c.uid = u3.id;
    return say(chat, '✅ Вход подтверждён: «' + u3.name + '». Возвращайся в игру.');
  }

  // HTTP side (called from lib/api.js)
  async function handle(parts, body, req) {
    const what = parts[2];
    if (what === 'hook') {
      if (!TOKEN || req.headers['x-telegram-bot-api-secret-token'] !== secret) return [403, { err: 'auth' }];
      await onUpdate(body).catch((e) => console.error('telegram update', e));
      return [200, { ok: true }];
    }
    if (!TOKEN) return [200, { err: 'disabled' }];
    if (what === 'link') {
      const u = acc.byToken(body.tok);
      if (!u) return [401, { err: 'auth' }];
      return [200, newCode('link', u.id)];
    }
    if (what === 'login') return [200, newCode('login')];
    if (what === 'poll') {
      const c = codes.get(String(body.code || ''));
      if (!c || c.exp < Date.now() || c.key !== body.key) return [200, { status: 'expired' }];
      if (c.kind === 'link') return [200, c.status === 'linked' ? { status: 'linked', tg: c.tgn } : { status: c.status }];
      if (c.status !== 'ok') return [200, { status: c.status }];
      const u = acc.get(c.uid);
      codes.delete(String(body.code));   // a login code gives one token, once
      if (!u) return [200, { status: 'none' }];
      const tok = acc.addDevice(u);
      return [200, { status: 'ok', user: acc.pub(u), tok, cert: acc.cert(u, tok) }];
    }
    if (what === 'unlink') {
      const u = acc.byToken(body.tok);
      if (!u) return [401, { err: 'auth' }];
      acc.linkTelegram(u, null);
      return [200, { user: acc.pub(u), cert: acc.cert(u, body.tok) }];
    }
    return [404, { err: 'nf' }];
  }

  return { tg, start, handle, info: () => ({ enabled: tg.enabled, bot: tg.bot }) };
}

module.exports = { createTelegram };
