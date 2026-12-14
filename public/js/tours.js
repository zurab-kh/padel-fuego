// Tournaments screens: the list, creating one (owner), and a tournament's page with the player's next match,
// the table, all rounds and the owner's controls. Data comes from the server; the page polls while it is open.
import { account } from './account.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const FMT = { americano: 'Американо', mexicano: 'Мексикано', cup:'Кубок выходного дня' };
const cupSizes=[4,8,16,32];
const stage=(t,r)=>['Финал','Полуфинал','Четвертьфинал','1/8 финала'][t.rounds-1-r];
const localDate=ts=>new Date(ts).toLocaleString('ru-RU',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const ST = { open: 'Набор', live: 'Идёт', done: 'Завершён' };
const ERR = {
  cupsize:'Для кубка нужно 4, 8, 16 или 32 игрока.',
  locked:'Матч уже идёт или результат закреплён в сетке.',
  unfinished:'Кубок завершится после финала.',date:'Проверь дату и время старта.',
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
let nextLiveExpiry=Infinity;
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
  $('toursSub').textContent = account.owner ? 'Создавай турниры и управляй матчами' : 'Кубок пар, Американо и Мексикано';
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
    const meta = FMT[t.fmt] + ' · ' + t.pts + ' ' + plural(t.pts,'очко','очка','очков') + ' · ' + t.np + ' ' + plural(t.np, 'игрок', 'игрока', 'игроков') +
      (t.st==='open' && t.startsAt ? ' · '+localDate(t.startsAt) : '') +
      (t.st==='live' ? (t.fmt==='cup' ? ' · '+stage(t,t.cur-1) : ' · раунд '+t.cur+' из '+t.rounds) : '');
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
  const schedule=el('div','tbox glass');
  schedule.id='tcSchedule';
  const title=el('label','t1','Планируемый старт');
  title.htmlFor='tcWhen';
  const when=el('input','name-input');
  when.type='datetime-local';when.id='tcWhen';when.style.minWidth='0';
  const sat=el('button','mini','Ближайшая суббота, 18:00');
  sat.onclick=()=>{
    const d=new Date();
    d.setDate(d.getDate()+((6-d.getDay()+7)%7));
    d.setHours(18,0,0,0);
    if(d.getTime()<=Date.now())d.setDate(d.getDate()+7);
    when.value=new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  };
  schedule.append(title,when,sat,el('div','t2','Время местное. Можно выбрать любой день или оставить дату пустой. Турнир запускает организатор.'));
  $('tcRounds').after(schedule);
  segPick('tcFmt', form.fmt, (v) => { form.fmt = v; form.rounds = v === 'mexicano' ? 5 : 0; paintCreate(); });
  segPick('tcPts', form.pts, (v) => { form.pts = +v; });
  segPick('tcJoin', form.join, (v) => { form.join = +v; });
  $('tcOk').addEventListener('click', async () => {
    const startsAt=form.fmt==='cup' && when.value ? new Date(when.value).getTime() : undefined;
    if(form.fmt==='cup' && (!when.reportValidity() || (startsAt!=null && !Number.isFinite(startsAt)))) {
      $('tcStatus').textContent=ERR.date;return;
    }
    const name = $('tcName').value.trim() || (FMT[form.fmt] + ' ' + new Date(startsAt??Date.now()).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }));
    $('tcOk').disabled = true; $('tcStatus').textContent = 'Создаю…'; $('tcStatus').classList.remove('err');
    const r = await account.createTour({ name, fmt: form.fmt, pts: form.pts, rounds: form.rounds, join: !!form.join,startsAt });
    $('tcOk').disabled = false;
    if (r.t) { $('tcName').value = ''; when.value=''; $('tcStatus').textContent = ''; openTour(r.t.id, r.t); }
    else { $('tcStatus').textContent = errText(r.err); $('tcStatus').classList.add('err'); }
  });
}
function paintCreate() {
  const cup=form.fmt==='cup';
  $('tcSchedule').classList.toggle('hidden',!cup);
  $('tcRounds').classList.toggle('hidden',cup);
  $('tcRounds').previousElementSibling.classList.toggle('hidden',cup);
  $('tcName').placeholder=cup?'Кубок выходного дня':'Вечерний турнир';
  if(cup){
    $('tcFmtNote').textContent='4, 8, 16 или 32 игрока. Соседи в списке образуют пары до конца кубка. Победители проходят дальше, проигравшие выбывают.';
    return;
  }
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
  if (r.same) {
    if(Date.now()>=nextLiveExpiry)render();
    return;
  }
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
  if (!t || t.st !== 'live' || me < 0 || t.players[me]?.bot) return null;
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
  const t = cur, me = myIdx(), cup = t.fmt === 'cup';
  nextLiveExpiry=Infinity;
  const pair = cup ? t.table.find(s => s.members.includes(me)) : null;
  $('tTitle').textContent = t.name;
  $('tTabs').querySelector('[data-v="rounds"]').textContent = cup ? 'Сетка' : 'Раунды';
  $('tTabs').querySelector('[data-v="table"]').textContent = cup && t.st === 'open' ? 'Пары' : 'Таблица';
  const length = t.pts + ' ' + plural(t.pts, 'очко', 'очка', 'очков') + ' за матч';
  $('tSub').textContent = FMT[t.fmt] + ' · ' + length + ' · ' + t.players.length + ' ' + plural(t.players.length, 'игрок', 'игрока', 'игроков') +
    (t.st === 'live' ? ' · ' + (cup ? stage(t,currentRound(t)) : 'раунд ' + (currentRound(t)+1) + ' из ' + t.rounds) : t.st === 'done' ? ' · завершён' : '');
  // top box: join / my next match / winner
  const top = $('tTop'); top.textContent = '';
  if (t.st === 'open') {
    const box = el('div', 'tbox glass');
    box.append(el('div', 't1', me >= 0 ? 'Ты в списке игроков' : 'Идёт набор игроков'));
    if (cup) {
      if (t.startsAt) box.append(el('div','t2','Планируемый старт · '+localDate(t.startsAt)+' по твоему времени'));
      const n = t.players.length, needed = cupSizes.find(size=>size>=n)-n;
      const who = pair ? (pair.members.length===2 ? 'С тобой в паре '+pname(me^1)+'. ' : 'Ждём твоего партнёра. ') : '';
      box.append(el('div','t2',who+'Пары фиксируются на старте по порядку записи.'));
      box.append(el('div','t2',needed ? 'До сетки на '+(n+needed)+' человек · ещё '+needed+' '+plural(needed,'место','места','мест')+'.' : 'Организатор может начать кубок.'));
    } else box.append(el('div', 't2', me >= 0 ? 'Когда организатор начнёт турнир, здесь появится твой первый матч.' : 'Запишись — расписание построят, когда соберутся все.'));
    if (account.state === 'ok' || account.user) {
      const b = el('button', 'btn ' + (me >= 0 ? 'btn-secondary btn-quiet' : 'btn-primary'));
      b.disabled = me<0 && t.players.length>=32;
      b.append(el('span', '', me >= 0 ? 'Выйти из турнира' : b.disabled ? 'Мест нет' : 'Участвовать'));
      b.addEventListener('click', () => act(me >= 0 ? 'leave' : 'join'));
      box.append(b);
    } else box.append(el('div', 't2', 'Чтобы участвовать, выбери имя в меню (нужна связь с сервером).'));
    top.append(box);
  } else if (t.st === 'live') {
    const nx = nextMatchFor(t, me);
    // matches being played right now, with their running score
    const now = [];
    t.R.forEach((R, r) => R.m.forEach((M, mi) => {
      if (M.sa == null && M.live && Date.now() - M.live.at < 180000) {
        now.push([r, mi, M]);
        nextLiveExpiry=Math.min(nextLiveExpiry,M.live.at+180000);
      }
    }));
    if (now.length) {
      const box = el('div', 'tbox glass tlive');
      box.append(el('div', 't1', 'Сейчас играют'));
      for (const [r, mi, M] of now) box.append(matchRow(t, r, mi, M, me));
      top.append(box);
    }
    if (nx) {
      const box = el('div', 'tbox glass mymatch');
      box.append(el('div', 't1', 'Твой матч · ' + (cup ? stage(t,nx.r) : 'раунд ' + (nx.r + 1))));
      const vs = el('div', 'vs');
      const mineA = nx.M.a.includes(me);
      const us = (mineA ? nx.M.a : nx.M.b), them = (mineA ? nx.M.b : nx.M.a);
      vs.append(el('span', 'r', us.map((i) => (i === me ? 'Ты' : pname(i))).join(' + ')), el('span', 'x', 'VS'), el('span', '', them.map(pname).join(' + ')));
      box.append(vs);
      const waitRound = t.fmt === 'mexicano' && nx.r !== t.R.length - 1;
      box.append(el('div', 't2', length + ', каждый подаёт 2 очка подряд. Партнёр и соперники заходят в этот же матч. За отсутствующих играют боты.'));
      const b = el('button', 'btn btn-primary tplay'); b.append(el('span', '', 'Играть матч'));
      b.disabled = waitRound;
      b.addEventListener('click', () => { stopPoll(); ctx.play(t, nx.r, nx.m); });
      box.append(b);
      top.append(box);
    } else if (me >= 0) {
      const box = el('div', 'tbox glass');
      if (t.players[me].left) {
        box.append(el('div','t1','Вместо тебя играет бот'));
      } else if (cup && pair?.place) {
        box.append(el('div','t1','Ваша пара заняла '+pair.place+'-е место'), el('div','t2','Следи за оставшимися матчами в сетке.'));
      } else {
        box.append(el('div', 't1', cup ? 'Вы прошли дальше' : 'Все твои матчи сыграны'));
        box.append(el('div', 't2', t.fmt !== 'americano' ? 'Следующий раунд появится, когда закончатся остальные матчи.' : 'Ждём результаты остальных.'));
      }
      top.append(box);
    }
  } else if (t.st === 'done' && t.table.length) {
    const box = el('div', 'tbox glass mymatch');
    const w = t.table[0];
    if (cup) {
      const {sa,sb}=t.R.at(-1).m[0];
      box.append(el('div','t1','Кубок взяли '+w.n));
      box.append(el('div','t2','Финал '+Math.max(sa,sb)+':'+Math.min(sa,sb)+(pair ? ' · ваше место '+pair.place : '')));
    } else {
      box.append(el('div', 't1', 'Победитель: ' + w.n));
      box.append(el('div', 't2', w.pts + ' ' + plural(w.pts, 'очко', 'очка', 'очков') + ' · побед: ' + w.w + (me >= 0 ? ' · твоё место: ' + (t.table.findIndex((s) => s.i === me) + 1) : '')));
    }
    top.append(box);
  }
  renderBody();
  renderAdmin();
}

function currentRound(t) {
  for (let r = 0; r < t.R.length; r++) if (t.R[r].m.some((m) => m.sa == null)) return r;
  return t.R.length - 1;
}

function cupTable(t, me) {
  if (!t.table.length) return el('div','tempty','Пары появятся после регистрации игроков.');
  const tbl=el('table','ttable'), head=el('thead'), hr=el('tr'), body=el('tbody');
  const open=t.st==='open';
  hr.append(el('th','',open?'№':'Место'),el('th','l','Пара'));
  if (!open) hr.append(el('th','','Очки'),el('th','','В–П'));
  head.append(hr);
  for (const team of t.table) {
    const rank = open ? team.i+1 : team.place;
    const row=el('tr',team.members.includes(me)?'me':'');
    if (team.place && team.place<=3) row.classList.add('p'+team.place);
    const names=el('td','nm');
    for (const id of team.members) {
      const n=el('div','',pname(id));
      n.style.cssText='overflow:hidden;text-overflow:ellipsis';
      n.title=pname(id);
      names.append(n);
    }
    if (team.members.length===1) names.append(el('div','wdl','Ждём партнёра'));
    row.append(el('td','rk',rank??'–'),names);
    if (!open) row.append(el('td','pts',team.pts),el('td','wdl',team.w+'–'+team.l));
    body.append(row);
  }
  tbl.append(head,body);
  return tbl;
}

function renderBody() {
  const t = cur, body = $('tBody'); body.textContent = '';
  if (!t) return;
  const me = myIdx();
  if (tab === 'table') {
    if (t.fmt==='cup') { body.append(cupTable(t,me));return; }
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
    if (!t.R.length) { body.append(el('div', 'tempty', t.fmt === 'cup' ? 'Сетка появится на старте. Первая пара играет со второй, третья с четвёртой и так далее.' : t.fmt === 'americano' ? 'Расписание построится при старте.' : 'Первый раунд — жеребьёвка при старте.')); return; }
    const cr = currentRound(t);
    t.R.forEach((R, r) => {
      const box = el('div', 'tround');
      const h = el('h4', r === cr && t.st === 'live' ? 'cur' : '');
      h.append(el('span', '', t.fmt==='cup'?stage(t,r):'Раунд ' + (r + 1)), el('span', '', R.m.every((m) => m.sa != null) ? 'сыгран' : r === cr && t.st === 'live' ? 'идёт' : ''));
      box.append(h);
      R.m.forEach((M, mi) => box.append(matchRow(t, r, mi, M, me)));
      if (R.bye.length) box.append(el('div', 'tbye', 'Отдыхают: ' + R.bye.map(pname).join(', ')));
      body.append(box);
    });
    if (t.fmt==='cup' && t.R.length<t.rounds) body.append(el('div','tbye','Дальше · '+stage(t,t.R.length)+'. Победители соседних матчей сыграют друг с другом.'));
    if (t.fmt === 'mexicano' && t.st === 'live' && t.R.length < t.rounds) body.append(el('div', 'tbye', 'Раунды ' + (t.R.length + 1) + '–' + t.rounds + ' соберутся по таблице.'));
  } else {
    const box = el('div', 'tplayers');
    if (!t.players.length) box.append(el('div', 'tempty', 'Пока никого.'));
    t.players.forEach((p, i) => {
      const row = el('div', 'tplayer');
      row.append(el('span', '', (t.fmt==='cup'?'№'+(1+Math.floor(i/2))+' · ':'')+p.n + (i === me ? ' (ты)' : '')));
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
  const locked=t.fmt==='cup' && (r!==t.R.length-1 || M.by==='server' || live);
  if (account.owner && t.st !== 'open' && !locked) {
    const key = r + ':' + mi;
    const ed = el('div', 'edit');
    if (editing === key) {
      const ia = el('input', 'name-input'), ib = el('input', 'name-input');
      for (const i of [ia, ib]) { i.type = 'number'; i.inputMode = 'numeric'; i.min = 0; i.max = t.pts; }
      const keep = draft && draft.key === key ? draft : null;
      ia.value = keep ? keep.a : done ? M.sa : ''; ib.value = keep ? keep.b : done ? M.sb : '';
      const save = () => { draft = { key, a: ia.value, b: ib.value }; };
      for (const [field,other] of [[ia,ib],[ib,ia]]) field.addEventListener('input', () => {
        if (t.fmt==='cup') other.value=field.value===''?'':Math.max(0,t.pts-Number(field.value));
        else if (field===ia && ia.value!=='' && ib.value==='') ib.value=Math.max(0,t.pts-Number(ia.value));
        save();
      });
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
    add('Начать турнир', 'gold', () => {
      if (t.fmt==='cup' && !cupSizes.includes(t.players.length)) { setStatus(ERR.cupsize,true); return; }
      if (t.players.length < 4) { setStatus(ERR.few, true); return; }
      act('start');
    });
  }
  if (t.st === 'live' && t.fmt!=='cup') add('Завершить турнир', 'gold', () => { if (confirm('Завершить турнир сейчас? Таблица останется как есть.')) act('finish'); });
  add('Удалить турнир', 'warn', () => { if (confirm('Удалить «' + t.name + '» насовсем?')) act('delete'); });
}

// After a tournament match: back to its page with fresh data
