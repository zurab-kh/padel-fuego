// Tournaments screens: the list, creating one (owner), and a tournament's page with the player's next match,
// the table, all rounds and the owner's controls. Data comes from the server; the page polls while it is open.
import { account } from './account.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const FMT = { americano: 'Американо', mexicano: 'Мексикано' };
const ST = { open: 'Набор', live: 'Идёт', done: 'Завершён' };
const ERR = {
  owner: 'Это может только владелец', started: 'Турнир уже начался', full: 'Мест нет', few: 'Нужно минимум 4 игрока', state: 'Сейчас нельзя',
  score: 'Проверь счёт', done: 'Результат уже записан', nomatch: 'Матч не найден', auth: 'Сначала выбери имя', offline: 'Нет связи с сервером', rate: 'Слишком часто — подожди',
  bad: 'Такое название нельзя', taken: 'Такой игрок уже есть', nf: 'Турнир не найден', draw: 'Ничьей быть не может — у кого-то должно быть больше очков',
};
const errText = (e) => ERR[e] || account.msg(e);
const plural = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);

let ctx = null;          // { show, play, alert }
let cur = null;          // the open tournament
let tab = 'table';
let pollT = 0, listT = 0;
let editing = '';        // 'r:m' of the match whose score the owner is typing
let draft = null;        // what they have typed so far, kept when a poll redraws the table

export function initTours(c) {
  ctx = c;
  $('playTours').addEventListener('click', () => openTours());
  $('tNewBtn').addEventListener('click', openCreate);
  $('tcBack').addEventListener('click', () => openTours());
  $('tBack').addEventListener('click', () => openTours());
  for (const b of $('tTabs').querySelectorAll('button')) b.addEventListener('click', () => { tab = b.dataset.v; paintTabs(); renderBody(); });
  setupCreate();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && cur && visible('tour')) refresh(); });
}
const visible = (id) => !$(id).classList.contains('hidden');

// ---------------------------------------------------------------- list
export async function openTours() {
  stopPoll();
  ctx.show('tours');
  $('tNewBtn').classList.toggle('hidden', !account.owner);
  $('toursSub').textContent = account.owner ? 'Ты владелец: создавай турниры' : 'Американо и Мексикано';
  await loadList();
  clearInterval(listT);
  listT = setInterval(() => { if (visible('tours')) loadList(); else clearInterval(listT); }, 10000);
}
async function loadList() {
  const box = $('tList');
  if (!box.childElementCount) box.append(el('div', 'tempty', 'Загружаю…'));
  const r = await account.tours();
  box.textContent = '';
  if (!r.list) { box.append(el('div', 'tempty', account.hasServer ? errText(r.err) : 'Турниры доступны в игре на сайте padel-fuego.onrender.com')); return; }
  if (!r.list.length) { box.append(el('div', 'tempty', account.owner ? 'Турниров пока нет — создай первый.' : 'Турниров пока нет. Их создаёт организатор — загляни позже.')); return; }
  for (const t of r.list) {
    const b = el('button', 'tcard glass');
    b.append(el('div', 'tn', t.name), el('span', 'chip st-' + t.st, ST[t.st]));
    const meta = FMT[t.fmt] + ' · до ' + t.pts + ' · ' + t.np + ' ' + plural(t.np, 'игрок', 'игрока', 'игроков') + (t.st === 'live' ? ' · раунд ' + t.cur + ' из ' + t.rounds : '');
    b.append(el('div', 'tm', meta));
    b.addEventListener('click', () => openTour(t.id));
    box.append(b);
  }
}

// ---------------------------------------------------------------- create (owner)
const form = { fmt: 'americano', pts: 21, rounds: 0, join: 1 };   // points: odd only (no draws)
function segPick(id, val, cb) {
  const box = $(id);
  for (const b of box.querySelectorAll('button')) {
    b.classList.toggle('on', b.dataset.v === String(val));
    b.onclick = () => { for (const x of box.querySelectorAll('button')) x.classList.toggle('on', x === b); cb(b.dataset.v); };
  }
}
function setupCreate() {
  segPick('tcFmt', form.fmt, (v) => { form.fmt = v; form.rounds = v === 'mexicano' ? 5 : 0; paintCreate(); });
  segPick('tcPts', form.pts, (v) => { form.pts = +v; });
  segPick('tcJoin', form.join, (v) => { form.join = +v; });
  $('tcOk').addEventListener('click', async () => {
    const name = $('tcName').value.trim() || (FMT[form.fmt] + ' ' + new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }));
    $('tcOk').disabled = true; $('tcStatus').textContent = 'Создаю…'; $('tcStatus').classList.remove('err');
    const r = await account.createTour({ name, fmt: form.fmt, pts: form.pts, rounds: form.rounds, join: !!form.join });
    $('tcOk').disabled = false;
    if (r.t) { $('tcName').value = ''; $('tcStatus').textContent = ''; openTour(r.t.id, r.t); }
    else { $('tcStatus').textContent = errText(r.err); $('tcStatus').classList.add('err'); }
  });
}
function paintCreate() {
  $('tcFmtNote').textContent = form.fmt === 'americano'
    ? 'В «Полном круге» каждый сыграет в паре с каждым; при 3, 5 или 7 раундах — с несколькими партнёрами. Расписание всех раундов строится сразу после старта.'
    : 'Пары каждого раунда собираются по текущей таблице: 1+4 против 2+3. Следующий раунд появляется, когда сыгран предыдущий.';
  const box = $('tcRounds'); box.textContent = '';
  const opts = form.fmt === 'americano' ? [[0, 'Полный круг'], [3, '3'], [5, '5'], [7, '7']] : [[3, '3'], [4, '4'], [5, '5'], [6, '6'], [7, '7']];
  for (const [v, label] of opts) { const b = el('button', '', label); b.dataset.v = v; box.append(b); }
  segPick('tcRounds', form.rounds, (v) => { form.rounds = +v; });
}
function openCreate() {
  if (!account.owner) return;
  stopPoll(); clearInterval(listT);
  paintCreate();
  ctx.show('tcreate');
}

// ---------------------------------------------------------------- one tournament
export async function openTour(id, data) {
  clearInterval(listT);
  editing = '';
  if (!cur || cur.id !== id) tab = 'table';
  if (data) cur = data;
  ctx.show('tour');
  paintTabs();
  if (data) render(); else { cur = cur && cur.id === id ? cur : null; if (cur) render(); else { $('tTitle').textContent = 'ТУРНИР'; $('tSub').textContent = 'Загружаю…'; $('tTop').textContent = ''; $('tBody').textContent = ''; $('tAdmin').textContent = ''; } }
  await refresh(id);
  stopPoll();
  pollT = setInterval(() => { if (visible('tour')) refresh(); else stopPoll(); }, 4000);
}
function stopPoll() { clearInterval(pollT); pollT = 0; }
async function refresh(id = cur && cur.id) {
  if (!id) return;
  const r = await account.tour(id, cur && cur.id === id ? cur.v : 0);
  if (r.same) return;
  if (r.t) { cur = r.t; render(); return; }
  if (r.err === 'nf') { cur = null; stopPoll(); openTours(); ctx.alert('Турнир удалён'); return; }
  setStatus(errText(r.err), true);
}
async function act(action, o) {
  setStatus('…');
  const r = await account.tourAct(cur.id, action, o);
  if (r.deleted) { cur = null; openTours(); return r; }
  if (r.t) { cur = r.t; }
  render();
  setStatus(r.err ? errText(r.err) : '', !!r.err);
  return r;
}
function setStatus(t, err) { $('tStatus').textContent = t; $('tStatus').classList.toggle('err', !!err); }
function paintTabs() { for (const b of $('tTabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === tab); }

const myIdx = () => (account.user && cur ? cur.players.findIndex((p) => p.id === account.user.id) : -1);
const pname = (i) => (cur.players[i] ? cur.players[i].n : '?');

// The next match this player should play: Americano — the earliest unplayed one; Mexicano — in the current round
export function nextMatchFor(t, me) {
  if (!t || t.st !== 'live' || me < 0) return null;
  for (let r = 0; r < t.R.length; r++) {
    const R = t.R[r];
    for (let m = 0; m < R.m.length; m++) {
      const M = R.m[m];
      if (M.sa == null && [...M.a, ...M.b].includes(me)) return { r, m, M };
    }
  }
  return null;
}

function render() {
  if (!cur) return;
  const t = cur, me = myIdx();
  $('tTitle').textContent = t.name;
  $('tSub').textContent = FMT[t.fmt] + ' · до ' + t.pts + ' ' + plural(t.pts, 'очка', 'очков', 'очков') + ', каждый подаёт 2 очка подряд · ' + t.players.length + ' ' + plural(t.players.length, 'игрок', 'игрока', 'игроков') +
    (t.st === 'live' ? ' · раунд ' + Math.min(t.R.length, currentRound(t) + 1) + ' из ' + t.rounds : t.st === 'done' ? ' · завершён' : '');
  // top box: join / my next match / winner
  const top = $('tTop'); top.textContent = '';
  if (t.st === 'open') {
    const box = el('div', 'tbox glass');
    box.append(el('div', 't1', me >= 0 ? 'Ты в списке игроков' : 'Идёт набор игроков'));
    box.append(el('div', 't2', me >= 0 ? 'Когда организатор начнёт турнир, здесь появится твой первый матч.' : 'Запишись — расписание построят, когда соберутся все.'));
    if (account.state === 'ok' || account.user) {
      const b = el('button', 'btn ' + (me >= 0 ? 'btn-secondary btn-quiet' : 'btn-primary'));
      b.append(el('span', '', me >= 0 ? 'Выйти из турнира' : 'Участвовать'));
      b.addEventListener('click', () => act(me >= 0 ? 'leave' : 'join'));
      box.append(b);
    } else box.append(el('div', 't2', 'Чтобы участвовать, выбери имя в меню (нужна связь с сервером).'));
    top.append(box);
  } else if (t.st === 'live') {
    const nx = nextMatchFor(t, me);
    // matches being played right now, with their running score
    const now = [];
    t.R.forEach((R, r) => R.m.forEach((M, mi) => { if (M.sa == null && M.live && Date.now() - M.live.at < 180000) now.push([r, mi, M]); }));
    if (now.length) {
      const box = el('div', 'tbox glass tlive');
      box.append(el('div', 't1', 'Сейчас играют'));
      for (const [r, mi, M] of now) box.append(matchRow(t, r, mi, M, me));
      top.append(box);
    }
    if (nx) {
      const box = el('div', 'tbox glass mymatch');
      box.append(el('div', 't1', 'Твой матч · раунд ' + (nx.r + 1)));
      const vs = el('div', 'vs');
      const mineA = nx.M.a.includes(me);
      const us = (mineA ? nx.M.a : nx.M.b), them = (mineA ? nx.M.b : nx.M.a);
      vs.append(el('span', 'r', us.map((i) => (i === me ? 'Ты' : pname(i))).join(' + ')), el('span', 'x', 'VS'), el('span', '', them.map(pname).join(' + ')));
      box.append(vs);
      const waitRound = t.fmt === 'mexicano' && nx.r !== t.R.length - 1;
      box.append(el('div', 't2', 'Игра до ' + t.pts + ' ' + plural(t.pts, 'очка', 'очков', 'очков') + ', каждый подаёт 2 очка подряд. Партнёр и соперники заходят в этот же матч; кого нет — за того играет бот.'));
      const b = el('button', 'btn btn-primary tplay'); b.append(el('span', '', 'Играть матч'));
      b.disabled = waitRound;
      b.addEventListener('click', () => { stopPoll(); ctx.play(t, nx.r, nx.m); });
      box.append(b);
      top.append(box);
    } else if (me >= 0) {
      const box = el('div', 'tbox glass');
      box.append(el('div', 't1', 'Все твои матчи сыграны'));
      box.append(el('div', 't2', t.fmt === 'mexicano' ? 'Следующий раунд появится, когда закончатся остальные матчи.' : 'Ждём результаты остальных.'));
      top.append(box);
    }
  } else if (t.st === 'done' && t.table.length) {
    const box = el('div', 'tbox glass mymatch');
    const w = t.table[0];
    box.append(el('div', 't1', 'Победитель: ' + w.n));
    box.append(el('div', 't2', w.pts + ' ' + plural(w.pts, 'очко', 'очка', 'очков') + ' · побед: ' + w.w + (me >= 0 ? ' · твоё место: ' + (t.table.findIndex((s) => s.i === me) + 1) : '')));
    top.append(box);
  }
  renderBody();
  renderAdmin();
}

function currentRound(t) {
  for (let r = 0; r < t.R.length; r++) if (t.R[r].m.some((m) => m.sa == null)) return r;
  return t.R.length - 1;
}

function renderBody() {
  const t = cur, body = $('tBody'); body.textContent = '';
  if (!t) return;
  const me = myIdx();
  if (tab === 'table') {
    if (!t.R.length) { body.append(el('div', 'tempty', 'Таблица появится после старта.')); return; }
    const tbl = el('table', 'ttable');
    const hr = el('tr'); hr.append(el('th', '', ''), el('th', 'l', 'Игрок'), el('th', '', 'Очки'), el('th', '', 'В-Н-П'));
    const th = el('thead'); th.append(hr); tbl.append(th);
    const tb = el('tbody');
    t.table.forEach((s, k) => {
      const tr = el('tr', (k < 3 && s.mp ? 'p' + (k + 1) : '') + (s.i === me ? ' me' : ''));
      tr.append(el('td', 'rk', String(k + 1)), el('td', 'nm', s.n), el('td', 'pts', String(s.pts)), el('td', 'wdl', s.w + '-' + s.d + '-' + s.l));
      tb.append(tr);
    });
    tbl.append(tb); body.append(tbl);
  } else if (tab === 'rounds') {
    if (!t.R.length) { body.append(el('div', 'tempty', t.fmt === 'americano' ? 'Расписание построится при старте.' : 'Первый раунд — жеребьёвка при старте.')); return; }
    const cr = currentRound(t);
    t.R.forEach((R, r) => {
      const box = el('div', 'tround');
      const h = el('h4', r === cr && t.st === 'live' ? 'cur' : '');
      h.append(el('span', '', 'Раунд ' + (r + 1)), el('span', '', R.m.every((m) => m.sa != null) ? 'сыгран' : r === cr && t.st === 'live' ? 'идёт' : ''));
      box.append(h);
      R.m.forEach((M, mi) => box.append(matchRow(t, r, mi, M, me)));
      if (R.bye.length) box.append(el('div', 'tbye', 'Отдыхают: ' + R.bye.map(pname).join(', ')));
      body.append(box);
    });
    if (t.fmt === 'mexicano' && t.st === 'live' && t.R.length < t.rounds) body.append(el('div', 'tbye', 'Раунды ' + (t.R.length + 1) + '–' + t.rounds + ' соберутся по таблице.'));
  } else {
    const box = el('div', 'tplayers');
    if (!t.players.length) box.append(el('div', 'tempty', 'Пока никого.'));
    t.players.forEach((p, i) => {
      const row = el('div', 'tplayer');
      row.append(el('span', '', p.n + (i === me ? ' (ты)' : '')));
      if (p.bot) row.append(el('span', 'chip', 'бот'));
      if (p.guest) row.append(el('span', 'chip', 'офлайн'));
      if (p.id === t.by) row.append(el('span', 'chip st-live', 'организатор'));
      if (account.owner && t.st === 'open') {
        const k = el('button', 'mini warn', 'Убрать'); k.addEventListener('click', () => act('kick', { pid: p.id })); row.append(k);
      }
      if (p.left) row.append(el('span', 'chip', 'ушёл'));
      if (account.owner && t.st === 'live' && !p.bot) {
        const k = el('button', 'mini', 'Заменить ботом'); k.addEventListener('click', () => { if (confirm(p.n + ' больше не играет? Его оставшиеся матчи сыграет бот.')) act('tobot', { pid: p.id }); }); row.append(k);
      }
      box.append(row);
    });
    body.append(box);
  }
}

function matchRow(t, r, mi, M, me) {
  const row = el('div', 'tmatch' + ([...M.a, ...M.b].includes(me) ? ' mine' : ''));
  const done = M.sa != null;
  const side = (ids, cls) => { const d = el('div', 'ta' === cls ? 'ta' : 'tb'); for (const i of ids) d.append(el('div', i === me ? 'me' : '', pname(i))); return d; };
  const A = side(M.a, 'ta'), B = side(M.b, 'tb');
  if (done) { A.classList.add(M.sa > M.sb ? 'win' : M.sa < M.sb ? 'lose' : ''); B.classList.add(M.sb > M.sa ? 'win' : M.sb < M.sa ? 'lose' : ''); }
  const live = !done && M.live && Date.now() - M.live.at < 180000;
  const sc = el('div', 'sc' + (done ? '' : live ? ' live' : ' wait'), done ? M.sa + ':' + M.sb : live ? M.live.a + ':' + M.live.b : 'не сыгран');
  if (live) sc.title = 'идёт сейчас';
  if (M.sim) sc.title = 'счёт назначен';
  row.append(A, sc, B);
  // owner: type the score of any match (a real-life tournament, a correction) or let the bots decide it
  if (account.owner && t.st !== 'open') {
    const key = r + ':' + mi;
    const ed = el('div', 'edit');
    if (editing === key) {
      const ia = el('input', 'name-input'), ib = el('input', 'name-input');
      for (const i of [ia, ib]) { i.type = 'number'; i.inputMode = 'numeric'; i.min = 0; i.max = t.pts; }
      const keep = draft && draft.key === key ? draft : null;
      ia.value = keep ? keep.a : done ? M.sa : ''; ib.value = keep ? keep.b : done ? M.sb : '';
      const save = () => { draft = { key, a: ia.value, b: ib.value }; };
      ia.addEventListener('input', () => { if (ia.value !== '' && ib.value === '') ib.value = Math.max(0, t.pts - (+ia.value || 0)); save(); });
      ib.addEventListener('input', save);
      const ok = el('button', '', 'Сохранить');
      ok.addEventListener('click', async () => { const r2 = await act('result', { r, m: mi, a: +ia.value || 0, b: +ib.value || 0 }); if (!r2.err) { editing = ''; draft = null; render(); } });
      const no = el('button', 'mini warn', 'Отмена'); no.addEventListener('click', () => { editing = ''; draft = null; renderBody(); });
      ed.append(ia, el('span', '', ':'), ib, ok, no);
    } else {
      const e1 = el('button', 'mini', done ? 'Исправить' : 'Ввести счёт'); e1.addEventListener('click', () => { editing = key; draft = null; renderBody(); });
      ed.append(e1);
      if (!done && t.st === 'live') { const e2 = el('button', 'mini gold', 'Сыграть ботами'); e2.addEventListener('click', () => act('sim', { r, m: mi })); ed.append(e2); }
    }
    row.append(ed);
  }
  return row;
}

function renderAdmin() {
  const box = $('tAdmin'); box.textContent = '';
  if (!cur) return;
  const t = cur;
  const add = (label, cls, fn) => { const b = el('button', 'mini ' + (cls || ''), label); b.addEventListener('click', fn); box.append(b); };
  if (t.st !== 'done') add('Пригласить в турнир', '', async () => {
    const url = location.origin + location.pathname + '?t=' + t.id;   // same path as room invites
    try {
      if (navigator.share) { await navigator.share({ title: 'Padel Fuego', text: 'Турнир «' + t.name + '» — ' + FMT[t.fmt] + '. Присоединяйся!', url }); return; }
      await navigator.clipboard.writeText(url); setStatus('Ссылка скопирована');
    } catch (e) { setStatus(url); }
  });
  if (!account.owner) return;
  if (t.st === 'open') {
    if (!t.players.some((p) => p.id === account.user.id)) add('Я тоже играю', '', () => act('join'));
    add('+ Бот', '', () => act('add'));
    add('+ Игрок офлайн', '', () => { const n = prompt('Имя игрока, который играет вживую (счёт вводишь ты)'); if (n) act('add', { guest: n }); });
    add('Начать турнир', 'gold', () => { if (t.players.length < 4) { setStatus(ERR.few, true); return; } act('start'); });
  }
  if (t.st === 'live') add('Завершить турнир', 'gold', () => { if (confirm('Завершить турнир сейчас? Таблица останется как есть.')) act('finish'); });
  add('Удалить турнир', 'warn', () => { if (confirm('Удалить «' + t.name + '» насовсем?')) act('delete'); });
}

// After a tournament match: back to its page with fresh data
