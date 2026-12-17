import {HEROES,lineupHeroes} from './engine/lineup.js';
import {dive,canDive,cleanBuild,playerBuild,formationPositions,shotQuality,energyStep,moveScale,shoeGrip,arcadeSkill,applyCall,carryCalls,calledLob,Chemistry} from './engine/teamplay.js';
import {clubhouse,voteResult,describe} from './engine/club-ui.js';
import {courtSettings,normalizeRules} from './engine/conditions.js';
import {MovementSync} from './engine/reconcile.js';
const movementSync=new MovementSync(),chemistry=new Chemistry();
let club;
import { beginService, steerService, servicePower } from './engine/service.js';
import {readDefense,supportPosition,pairSupport} from './engine/defense.js';
import {openingServer,partnerShouldChase,yieldAtContact} from './engine/doubles.js';
import {clampHalf,isInside,DOOR_Z,routeTo,courtReach} from './engine/bounds.js';
import {prepareBlade} from './engine/blade.js';
import {createStudio} from './engine/studio.js';
import {leagueUI} from './engine/league-ui.js';
import {point,division,shotRandom} from './engine/competition.js';
import { mountTour,stops,cities,validCity,tourOpponent } from './engine/tour.js';
import { MatchBook } from './engine/matchbook.js';
import { reviewUI } from './engine/review-ui.js';
import { readCourt } from './engine/court-read.js';
import { Replay } from './engine/replay.js';
import { assistAim } from './engine/contact.js';
import { insertSnapshot, sampleRemote, ballCorrection, advanceBallDelay, Playout, remoteTime, correctionDuration } from './engine/snapshots.js';
// PADEL FUEGO — game, input, bots, multiplayer, UI.
import { C, serviceTarget, OVER_KINDS, computeTraj, posAt, spinAt, idxAt, hittableIdx, makeShot, racketHit, intercept, sideOf, teamSign, rightSign, incomingTop } from './physics.js';
import {pointerRole,stickSide,steerStick} from './engine/controls.js';
import {driveManual,manualMovement,driveVelocity,movement,arrivalSpeed,plantScale,variantStyle,coverLane} from './engine/stride.js';
import { chooseShot, chooseServe, PRO, pro, proContact, attackPlan, proForm } from './tactics.js';
import { FrameClock, FuegoEngine } from './engine/runtime.js';
import { openScene } from './scene.js';
import { Sound } from './audio.js';
import {renderNews} from './news.js';
import { updater } from './update.js';
import { RACKETS, racketById, levelOf, matchXP, STAT_NAMES, paintRacketCard } from './rackets.js';
import { account } from './account.js';
import { initTours, openTour } from './tours.js';
import { initFullscreen, wantFullscreen, requestFullscreen, exitFullscreen, fullscreenState, showFullscreenHelp, setPlaying } from './fullscreen.js';
const PFNames = account.N;

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// exponential smoothing factor: the same feel at 30, 60 or 120 fps and no snap on a long frame
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const cleanName = (s, d = 'Игрок') => (String(s || '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').trim().slice(0, 16) || d);

const store = {
  get(k, d) { try { const v = localStorage.getItem('pf_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pf_' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
};
let tourUI,league,studio;
let installPrompt;
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  installPrompt=event;
  $('installGame').classList.remove('hidden');
});
window.addEventListener('appinstalled',()=>{
  installPrompt=null;
  $('installGame').classList.add('hidden');
});
$('installGame').onclick=async()=>{
  if(!installPrompt)return;
  const event=installPrompt;
  installPrompt=null;$('installGame').classList.add('hidden');
  try{await event.prompt()}catch{alertLike('Открой установку через меню браузера')}
};
const replay = new Replay();
const book=new MatchBook(),review=reviewUI(store);
const readout={wall:null,floor:null};
let lastMonitor=-Infinity;
const S = {
  motion:store.get('motion',1),markers:store.get('markers','standard'),monitor:store.get('monitor',false),
  name: store.get('name', ''), mode: store.get('mode', '1v1'), diff: store.get('diff', 1), len: store.get('len', 4),
  lefty: store.get('lefty', false), sens: store.get('sens', 1), haptic: store.get('haptic', true), tut: store.get('tut1', false), gfx: store.get('gfx', window.matchMedia && matchMedia('(pointer:coarse)').matches ? 'mid' : 'high'), sound: store.get('sound', true), music: store.get('music', true),
};

const DIFF = [
  { speed: 3.7, react: 0.3, err: 0.75, perfect: 0.15, smash: 0.3, power: 0.55 },
  { speed: 4.6, react: 0.18, err: 0.45, perfect: 0.35, smash: 0.55, power: 0.8 },
  { ...pro, smash: .9, power: 1 },
];
// bots' consistency by level (scales their launch errors; a human player is 1)
const BOT_SKILL = [1.9, 1.75, pro.skill];
const BOT_ACCEL = [3.2, 4.2, pro.response];   // 1/s: how quickly a bot gets up to running speed
const BOT_NAMES = ['Пако', 'Лола', 'Хави', 'Кармен', 'Начо', 'София', 'Рауль', 'Пепа'];
const TEAM_NAMES = ['КОМАНДА 1', 'КОМАНДА 2'];
const SHOT_NAMES = { drive: 'DRIVE', volley: 'VOLEA', lob: 'GLOBO', drop: 'DEJADA', smash: 'REMATE', bandeja: 'BANDEJA', vibora: 'VÍBORA', por3: 'POR 3!!', serve: 'SAQUE', slice: 'CORTADO', bajada: 'BAJADA', chiquita: 'CHIQUITA' };
const SERVE_NAMES = { flat: 'SAQUE PLANO', slice: 'SAQUE CORTADO', kick: 'SAQUE LIFTADO' };
const SHOT_RU = { drive: 'драйв', volley: 'воле', lob: 'свеча', drop: 'укороченный', smash: 'смэш', bandeja: 'бандеха', vibora: 'вибора', por3: 'POR 3', slice: 'резаный', bajada: 'бахада', chiquita: 'чикита' };
// Swipe language (screen up = toward the net):
//   ball below the shoulder: UP (bottom→top, release) drive/forehand — volley at the net · UP and HOLD the finger = lob ·
//                            DOWN (top→bottom) cortado · SIDEWAYS drive too · SHORT & slow UP dejada
//   ball overhead:           UP (short or long) smash · DOWN bandeja · SIDEWAYS víbora · FUEGO full + up/sideways = por 3
//   tap: automatic shot. Power = swipe speed and length. Up/down swipes aim with their tilt, sideways by direction.
// The class is read off the finger itself (raw px): the sensitivity setting scales power, never what the gesture IS
// (at 0.8 a soft drive used to read as a dejada). A dejada is a SHORT slow swipe — a soft drive is longer.
const HOLD_HINT = 220, HOLD_FIRE = 280;   // ms of stillness: the GLOBO hint, and the held lob firing by itself
function swipeClass(g) {
  const rl = g.rawLen ?? g.len, rsp = g.rawSpeed ?? g.speed;
  if (rl < 22) return 'tap';
  const ax = Math.abs(g.dx), ay = Math.abs(g.dy);
  if (ax > ay * 1.15) return 'side';
  if (g.hold && g.dy < 0) return 'uphold';
  if (g.dy < 0 && rl < 60 && rsp < 1000) return 'short';
  return g.dy < 0 ? 'up' : 'down';
}
// serve: UP flat · UP and HOLD liftado (topspin kick) · DOWN cortado (slice)
const serveType = (cls) => (cls === 'down' ? 'slice' : cls === 'uphold' ? 'kick' : 'flat');
// context: a short soft swipe from the back court is a chiquita (to the feet of the net players), at the net a
// dejada; an attacking swipe at a ball that came off our own back glass is a bajada de pared
function refineKind(kind, bz, offGlass, bh) {
  if (kind === 'drop' && Math.abs(bz) > 6.2) return 'chiquita';
  if (offGlass && bh > 0.8 && (kind === 'drive' || kind === 'volley')) return 'bajada';
  return kind;
}
function shotKindFor(cls, over, nearNet, noBounce) {
  if (over) return cls === 'up' || cls === 'uphold' || cls === 'short' ? 'smash' : cls === 'side' ? 'vibora' : 'bandeja';
  if (cls === 'up' || cls === 'side') return nearNet && noBounce ? 'volley' : 'drive';
  return cls === 'uphold' ? 'lob' : cls === 'down' ? 'slice' : cls === 'short' ? 'drop' : 'drive';
}
const REASONS = {
  triple:'третий отскок', doble: 'двойной отскок', por3: 'POR 3 — мяч вылетел!', por4: 'мяч вылетел за корт', puerta: 'POR 4 — через выход!',
  propia: 'мяч в свою сетку', enganchada: 'мяч застрял в сетке', fuera: 'аут', net: 'не перелетел сетку', pared: 'в стекло соперника без отскока',
  vuelve: 'мяч вернулся через сетку', tiempo: 'розыгрыш', saque: 'подача мимо квадрата', malla: 'подача в сетку-рабицу',
};
const PTS = ['0', '15', '30', '40'];

// ---------------------------------------------------------------- state
const sound = new Sound();
sound.enabled = S.sound; sound.musicOn = S.music;
let scene = null;
let G = null;              // match state (authoritative on host, mirrored on clients)
let traj = null;           // current ball trajectory
let isHost = true, online = false, inGame = false, paused = false;
let mySlot = 0;
let pauseAccum = 0, pauseStart = 0;
let players = [];          // per slot runtime
// ---- rackets & progression (saved on this device) ----
import {glassTurn as turnAtGlass} from './engine/performance.js';
const heroOk = (h) => Number.isInteger(h) && h >= 0 && h < HEROES.length;
const savedHero = store.get('hero', 0);
if (!heroOk(savedHero)) store.set('hero', 0);
const prog = { cap:store.get('cap',false)===true, xp: Math.max(0, +store.get('xp', 0) || 0), racket: store.get('racket', 'start'), hero: heroOk(savedHero) ? savedHero : 0, practiceXp: 0 };
const myLevel = () => levelOf(prog.xp).level;
// a racket opens at its level; the game's owner (signed in with the owner key) has every racket open
const rkOpen = (r) => account.owner || r.lvl <= myLevel();
if (!rkOpen(racketById(prog.racket))) prog.racket = 'start';
const myRacket = () => racketById(prog.racket);
const myRk=()=>G?.competitive?{}:playerBuild(myRacket().st,G?.slots?.[mySlot]?.build);
function addXP(n) {
  const before = myLevel();
  prog.xp += Math.max(0, Math.round(n)); store.set('xp', prog.xp);
  const after = myLevel();
  return { before, after, unlocked: RACKETS.filter((r) => r.lvl > before && r.lvl <= after) };
}
// which racket each player carries: mine, a remote player's own (online), a bot's cosmetic one
function racketOfSlot(i) {
  if (i === mySlot) return myRacket();
  const s = G && G.slots[i];
  if (s && s.k === 'human' && s.r) return racketById(s.r);
  return RACKETS[(i * 3 + 1) % RACKETS.length];
}
function matchHeroes(){
  const fallback=G.mode==='1v1'?[0,3]:[0,2,3,1];
  return lineupHeroes(G.slots.map((s,i)=>{
    const mine=i===mySlot;
    const fixed=mine || (heroOk(s.h) && (s.k==='human' || G.stage!=null || !!Net.arena));
    return {name:s.n,hero:mine?prog.hero:fixed?s.h:fallback[i],fixed};
  }));
}

let pendingLocal = null;   // client-predicted shot awaiting host
let pendingServe = null;   // my serve: swipe taken, racket winding up (drop, bounce, strike)
const SERVE_WINDUP = 0.6, BOT_SERVE_AT = 1.15;
let fxCursor = 0;
let lastRid = -1, lastMsgId = -1, lastPhase = '';
let fuego = 0;
let stats = null;
let clearInput = () => {};
let swipe = null, lastD = 1e9, dragSwipe = null;
let botMem = {};
const clock = { samples: [], off: 0 };
const Net = { room: null, game: null, myPeer: null, code: '', hostPeer: null, lastSend: 0, peerC: {}, peerU: {}, seenHit: {}, lastLobbyKey: '', unsub: null, joinTimer: 0, available: false, urgent: false, delay: 0.1 };

const localNow = () => Date.now() / 1000 - pauseAccum;
// Online, every player runs on the server's clock (NTP-style sync in netroom.js), so shot times, phases and
// interpolation agree to a few ms whatever each phone's clock or network says. Fallback: the old host-relative clock.
const netClock = () => !!(Net.room && Net.room.clockReady && Net.room.clockReady());
const hostNow = () => (online ? (netClock() ? Net.room.serverNow() : isHost ? Date.now() / 1000 : Date.now() / 1000 + clock.off) : localNow());

const nSlots = () => (G.mode === '2v2' ? 4 : 2);
const slotTeam = (i) => (G.mode === '2v2' ? (i < 2 ? 0 : 1) : i);
const teamSlots = (t) => (G.mode === '2v2' ? [t * 2, t * 2 + 1] : [t]);
const laneOf = (i) => (G.mode === '2v2' ? (i % 2 === 0 ? 1 : -1) : 0);
const myTeam = () => (mySlot >= 0 ? slotTeam(mySlot) : 0);
const sndAt = (p) => ({ pan: p[0] * rightSign(myTeam()) / 7, far: clamp((10 - p[2] * teamSign(myTeam())) / 20, 0, 1) });

// ---------------------------------------------------------------- match (host)
function newMatchState(mode, len, diff) {
  const n = mode === '2v2' ? 4 : 2;
  const slots = [];
  for (let i = 0; i < n; i++) slots.push({ k: 'bot', peer: '', n: BOT_NAMES[(i * 3 + ((Math.random() * 8) | 0)) % 8] });
  return {
    mode, len, diff, slots, city:tourUI?.city??0, phase: 'lobby', score: { p: [0, 0], g: [0, 0] }, srv: 0, faults: 0, seq: 0, rid: 0,
    shot: null, msg: null, msgId: 0, winner: -1, tsi: [0, 0], phaseAt: 0, nextAt: 0, rally: 0,
  };
}

function startMatch() {
  G.score = { p: [0, 0], g: [0, 0] }; G.faults = 0; G.tsi = [0, 0]; G.winner = -1; G.rally = 0; G.msg = null; xpDoneFor = null;
  G.srv = teamSlots(0)[0];
  // de-duplicate bot names
  const used = new Set(G.slots.filter((s) => s.k !== 'bot').map((s) => s.n));
  G.slots.forEach((s) => {
    if (s.k !== 'bot') return;
    for (let k = 0; k < 8 && used.has(s.n); k++) s.n = BOT_NAMES[(BOT_NAMES.indexOf(s.n) + 1) % 8];
    used.add(s.n);
  });
  newRally();
}

function newRally() {
  Net.urgent = true;
  G.rid++; G.phase = 'serve'; G.shot = null; traj = null; G.phaseAt = hostNow(); G.rally = 0;
  pendingLocal = null;
}

function servePositions(){return formationPositions(nSlots(),G.srv,G.score.p,G.slots).positions;}
function serveReceiver(){return formationPositions(nSlots(),G.srv,G.score.p,G.slots).receiver;}
function serveHandPos(s) {
  const p = players[s], t = slotTeam(s);
  return [p.x + rightSign(t) * C.SERVE_X, 0.85, p.z - teamSign(t) * 0.35];
}

// why a hit can't stand ('' = it can): the same rules for the host's own swings, bots and remote players
function hitVerdict(shot) {
  if (!shot) return 'none';
  if (shot.s !== G.seq + 1) return 'seq';
  if (!(shot.by >= 0 && shot.by < nSlots())) return 'slot';
  if (shot.team !== slotTeam(shot.by)) return 'team';
  const now = hostNow();
  if (shot.t0 > now + 0.2) shot.t0 = r3(now);
  if (G.phase === 'serve') {
    if (shot.by !== G.srv || !shot.sv) return 'serve';
  } else if (G.phase === 'rally') {
    if (!traj || shot.sv) return 'rally';
    if (traj.shot.sv && shot.by !== serveReceiver()) return 'receiver';   // the receiver's partner may not return the serve
    if (!hittableIdx(traj, idxAt(traj, shot.t0), shot.team)) return 'window';
  } else return 'phase:' + G.phase;
  return '';
}
let undoHit = null;   // the state just before the last accepted hit: a partner's earlier contact may still replace it
function acceptHit(shot) {
  if (hitVerdict(shot)) return false;
  undoHit = { seq: G.seq, traj, shot: G.shot, phase: G.phase };
  G.seq = shot.s; G.shot = shot; G.phase = 'rally'; G.rally++;
  setTraj(shot, true);
  Net.urgent = true;
  return true;
}
// Two partners swing at the same ball: the one who touched it FIRST plays it, not the one whose message came first.
// A remote player's hit reaches the host a network trip late, so the host's own swing (or a nearer player's) used to
// win almost every such race. Allowed only within moments of the accepted hit, before anyone else has played on.
function rewindHit(shot) {
  const cur = G.shot, u = undoHit;
  if (!cur || !u || G.phase !== 'rally' || shot.s !== G.seq || u.seq !== G.seq - 1 || !u.traj) return false;
  if (cur.by === shot.by || slotTeam(cur.by) !== shot.team || shot.sv || cur.sv) return false;
  if (!(shot.t0 < cur.t0 - 0.004) || hostNow() - cur.t0 > 0.6) return false;
  if (u.traj.shot.sv && shot.by !== serveReceiver()) return false;
  if (!hittableIdx(u.traj, idxAt(u.traj, shot.t0), shot.team)) return false;
  traj = u.traj; G.shot = shot;
  setTraj(shot, true);
  Net.urgent = true;
  return true;
}
// online diagnostics (host): every remote hit, accepted or why not, and how late it arrived
const netStats = { ok: 0, rej: {}, late: [], fired: 0 };
function noteRemoteHit(verdict, late) {
  if (verdict) netStats.rej[verdict] = (netStats.rej[verdict] || 0) + 1; else netStats.ok++;
  netStats.late.push(Math.round(late * 1000)); if (netStats.late.length > 400) netStats.late.shift();
}

function machineFeed(now) {
  // ball machine on the far baseline feeds a mix of drives, lobs, drops and high balls
  const r = Math.random();
  const kind = r < 0.5 ? 'drive' : r < 0.72 ? 'lob' : r < 0.86 ? 'drop' : 'bandeja';
  const p = [(Math.random() - 0.5) * 5, kind === 'bandeja' ? 2.3 : 1.0, -8.6];
  const sh = makeShot({ kind, p, team: 1, aim: (Math.random() - 0.5) * 1.6, power: 0.3 + Math.random() * 0.5, q: 'perfect' });
  sh.t0 = r3(now); sh.s = G.seq + 1; sh.by = 1; sh.team = 1;
  G.seq = sh.s; G.shot = sh; G.phase = 'rally'; G.rally = 0;
  setTraj(sh, false);
  sound.play('hit', 0.35, 0.95, sndAt(p));
}

function hostUpdate(now) {
  if (G.phase === 'serve' && G.practice) {
    if (now - G.phaseAt > 0.9) machineFeed(now);
  } else if (G.phase === 'serve') {
    const srv = G.slots[G.srv];
    if (srv.k === 'bot' && now - G.phaseAt > BOT_SERVE_AT) botServe(G.srv, now);
    // a tournament match never waits forever for a player who is away from the phone: the serve goes by itself
    else if (G.tour && srv.k === 'human' && now - G.phaseAt > 12) botServe(G.srv, now);
  } else if (G.phase === 'rally' && traj && traj.outcome) {
    const end = traj.t0 + traj.outcome.t;
    if (now > end + (online ? hitGrace() : 0.12)) resolvePoint(traj.outcome, now);
  } else if ((G.phase === 'point') && now > G.nextAt) {
    if (G.winner < 0 && now < G.nextAt + 2.5 && playersAway()) return;   // still walking back from outside the court
    if (G.winner >= 0) { G.phase = 'over'; G.phaseAt = now; }
    else newRally();
  }
}

// online: a dead ball is called only once a hit made just before it could have reached us from the slowest player
function hitGrace() {
  let m = 0; for (const k in Net.lat || {}) m = Math.max(m, Net.lat[k]);
  return clamp(0.12 + m * 1.15, 0.35, 0.9);
}
function postMsg(a, b, w, kind, p3) { G.msgId++; G.msg = { id: G.msgId, a, b, w, k: kind, p3: p3 ? 1 : 0 }; }

function resolvePoint(o, now) {
  Net.urgent = true;
  const st = slotTeam(G.srv);
  if (G.practice) {
    const good = o.winner === myTeam();
    postMsg(good ? 'ЕСТЬ!' : 'МИМО', REASONS[o.reason] || '', o.winner, 'practice');
    G.phase = 'point'; G.phaseAt = now; G.nextAt = now + 1.0; return;
  }
  if (o.reason === 'let') { postMsg('LET', 'сетка — переподача', -1, 'fault'); G.phase = 'point'; G.phaseAt = now; G.nextAt = now + 1.3; return; }
  if (o.fault && G.faults === 0) {
    G.faults = 1; postMsg('FALTA', 'второй мяч · ' + REASONS[o.reason], -1, 'fault');
    G.phase = 'point'; G.phaseAt = now; G.nextAt = now + 1.4; G.shot = G.shot; return;
  }
  const winner = o.winner;
  const ace = !o.fault && G.rally === 1 && winner === st;   // the receiver never touched the serve
  if (ace && stats && G.srv === mySlot) stats.aces++;
  const lastBy = G.shot && !G.shot.sv && G.shot.by != null ? slotTeam(G.shot.by) : -1;
  const reason = o.fault ? 'двойная ошибка' : ace ? 'эйс — подача навылет'
    : o.reason === 'doble' && lastBy === winner && SHOT_RU[G.shot.kind] ? 'виннер · ' + SHOT_RU[G.shot.kind] : REASONS[o.reason] || '';
  G.faults = 0;
  const p = G.score.p, g = G.score.g;
  const outcome=point(G,winner,nSlots()/2);
  if (G.pts) {
    // tournament format: a fixed, odd number of points (always a winner); each player serves 2 points in a row,
    // in turn: A, B, A's partner, B's partner
    const played = p[0] + p[1];
    let kind = o.reason === 'por3' ? 'por3' : 'point', sub = reason;
    if (played >= G.pts) {
      G.winner = p[0] > p[1] ? 0 : p[1] > p[0] ? 1 : 2; kind = 'match';
      sub = p[0] === p[1] ? 'ничья ' + p[0] + ':' + p[1] : '';
    } else {
      if (G.pts - played <= 3) sub = (sub ? sub + ' · ' : '') + 'осталось ' + (G.pts - played);
    }
    postMsg(kind === 'match' ? 'МАТЧ!' : o.reason === 'por3' ? 'POR 3!' : 'ОЧКО', sub, kind === 'match' && G.winner === 2 ? -1 : winner, kind, o.reason === 'por3');
    G.phase = 'point'; G.phaseAt = now; G.nextAt = now + (kind === 'match' ? 2.6 : 1.7);
    return;
  }
  const kind=outcome==='point' && o.reason==='por3'?'por3':outcome;
  let sub=reason;
  if(kind==='game' && G.score.tb)sub='тай-брейк · до 7 очков с разницей в два';
  else if(kind==='game' && g[winner]>=G.len)sub='нужна разница в два гейма';
  postMsg(kind === 'match' ? 'МАТЧ!' : kind === 'game' ? 'ГЕЙМ!' : o.reason === 'por3' ? 'POR 3!' : 'ОЧКО', sub, winner, kind, o.reason === 'por3');
  G.phase = 'point'; G.phaseAt = now; G.nextAt = now + (kind === 'match' ? 2.6 : kind === 'game' ? 2.4 : 1.9);
}

// ---------------------------------------------------------------- trajectory & fx
let ballCorr = null, ballCorrAt = 0, ballCorrTau = 90;
const drawnBall = { b: [0, 0, 0], at: -1e9, vis: false };   // where the ball was last drawn (with any glide applied)
function setTraj(shot, fx) {
  if(!Net.arena && !G.practice && !G.warmup && mySlot>=0)book.observe(shot);
  const now = hostNow();
  const idle = !traj || (G && G.phase === 'serve');
  // online, a correction starts from where the ball is *drawn* (glide included), not from the old model
  const seen = online && G && drawnBall.vis && performance.now() - drawnBall.at < 120;
  const prev = seen ? drawnBall.b.slice() : null;
  traj = carryCalls(traj,computeTraj(shot));
  if (fin(shot.t0)) {
    const late = Math.max(0, now - shot.t0);
    if (ballDebt > late) ballDebt = late;   // never draw a shot before it was hit
    // a serve (or any shot out of a dead ball) that reaches us late: start drawing it at the racket, then catch up,
    // instead of the ball popping out a few metres down the court
    if (online && idle && late > 0.02) ballDebt = Math.min(0.14, late);
  }
  if (!prev) ballCorr=null;
  if (prev) {
    const np = posAt(traj, now - ballDebt, [0, 0, 0]), d = [prev[0] - np[0], prev[1] - np[1], prev[2] - np[2]], m = Math.hypot(d[0], d[1], d[2]);
    if (m > 0.03 && m < 8) { ballCorr = d; ballCorrAt = performance.now(); ballCorrTau = correctionDuration(traj.events,now-ballDebt-traj.t0,clamp(60 + m * 35, 90, 180)); }
    else ballCorr = null;
    if (window.__pf && (window.__corrLog || (window.__corrLog = [])).length < 400) window.__corrLog.push({ m: +m.toFixed(2), debt: +ballDebt.toFixed(3), late: +(now - shot.t0).toFixed(3), by: shot.by, me: mySlot, s: shot.s, host: isHost, kind: shot.kind, idle });
  }
  fxCursor = 0;
  while (fxCursor < traj.events.length && traj.t0 + traj.events[fxCursor].t < now - 0.08) fxCursor++;
  if (fx) shotFx(shot);
}

// step into the ball: offset from the stroke's natural contact point to the real ball (world xz, ≤ 0.55 m)
function reachVec(i, bx, bz, side) {
  const p = players[i]; if (!p) return null;
  const t = slotTeam(i), rs = rightSign(t), ts = teamSign(t);
  let dx = bx - (p.x + rs * 0.45 * side), dz = bz - (p.z - ts * 0.35);
  const d = Math.hypot(dx, dz);
  if (d > 0.55) { dx *= 0.55 / d; dz *= 0.55 / d; }
  return [dx, dz];
}
function buzz(ms) { if (S.haptic && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }
// hit-stop: offline only, game time briefly runs slower on the big moments
const frameClock = new FrameClock(performance.now());
function hitStop(dur, scale) { if (!online) frameClock.slow(performance.now(), dur, scale); }
function shotFx(shot) {
  const pl = players[shot.by];
  if (pl) {
    const side=shot.contact?.side || Math.sign((shot.p[0]-pl.x)*rightSign(slotTeam(shot.by))) || 1;
    const over = shot.kind === 'smash' || shot.kind === 'bandeja' || shot.kind === 'vibora' || shot.kind === 'por3';
    pl.swing = { t: Math.min(hostNow(), fin(shot.t0) ? shot.t0 : hostNow()), kind: shot.kind, side, contact:shot.contact, velocity: shot.v, top: shot.tp, h: shot.p[1], cp: [shot.p[0], shot.p[1], shot.p[2]], reach: shot.sv ? null : reachVec(shot.by, shot.p[0], shot.p[2], over ? 0.4 : side) };
  }
  const spd = Math.hypot(shot.v[0], shot.v[1], shot.v[2]);
  const big = shot.kind === 'smash' || shot.kind === 'por3' || shot.kind === 'vibora' || shot.fx === 'fire';
  // a full swing «pops»; a block, a touch or a slow ball is the short dull «tok» of a still racket
  const soft = !big && !shot.sv && (shot.kind === 'volley' || shot.kind === 'drop' || shot.kind === 'chiquita' || spd < 13);
  sound.play(big ? 'smash' : soft ? 'hit2' : 'hit', big ? clamp(0.6 + spd / 80, 0.7, 1) : clamp(0.3 + spd / 45, 0.4, 0.85) * (soft ? 0.6 : 1),
    (big ? 0.97 : clamp(0.9 + spd / 140, 0.92, 1.12)) + Math.random() * 0.06, sndAt(shot.p));
  const dir = [shot.v[0] / (spd || 1), shot.v[1] / (spd || 1), shot.v[2] / (spd || 1)];
  scene.ballImpact(dir, spd * 1.1);
  scene.ripple(shot.p, dir, shot.fx ? 0xff7a1a : 0xffffff, 0.5 + spd / 35);
  if (shot.fx) scene.sparks(shot.p, 0xff9a3c, 16, 3.2, 1.0, false);
  else scene.sparks(shot.p, 0xd8e24a, 4, 1.2, 0.4);
  if (big) scene.shake(shot.fx ? 0.32 : 0.12);
  if (shot.by === mySlot) scene.zoomPunch(big ? 0.9 : 0.35);
  // split-step: the other side gets ready as the ball is struck
  for (const o of teamSlots(1 - shot.team)) if (players[o]) players[o].splitT = hostNow();
  const kmh = Math.round(spd * 3.6);
  if (stats && shot.by === mySlot) {
    if (shot.sv) stats.serveKmh = Math.max(stats.serveKmh || 0, kmh);
    else { stats.maxKmh = Math.max(stats.maxKmh || 0, kmh); stats.hits = (stats.hits || 0) + 1; stats.kinds[shot.kind] = (stats.kinds[shot.kind] || 0) + 1; }
    if (shot.kind === 'bajada') stats.bajadas++;
  }
  if (shot.by === mySlot) {
    buzz(shot.fx ? 40 : 14);
    showChip((shot.sv ? SERVE_NAMES[shot.st] || SHOT_NAMES.serve : SHOT_NAMES[shot.kind]) + (shot.fx === 'fire' ? ' · FUEGO' : '') + (kmh >= 60 ? ' · ' + kmh + ' км/ч' : ''));
    if (big) hitStop(0.026, 0);
    coachEvent('hit');
  } else if (kmh >= 95 && big) showChip(SHOT_NAMES[shot.kind] + ' · ' + kmh + ' км/ч');
}

function processEvents(now) {
  if (!traj) return;
  const ev = traj.events;
  while (fxCursor < ev.length && traj.t0 + ev[fxCursor].t <= now) {
    const e = ev[fxCursor++];
    if (e.type === 'floor') {
      sound.play('bounce', clamp(e.speed / 16, 0.08, 0.5), 0.84 + Math.min(e.speed, 30) * 0.009, sndAt(e.p));
      if (e.speed > 4) scene.sparks(e.p, 0xbfd8ff, 5, 1.2, 0.5);
      scene.ballImpact([0, 1, 0], e.speed);
      if (e.speed > 2.5) { const i = clamp(Math.round(e.t / C.DT), 2, traj.n - 2), P = traj.P; scene.bounceMark(e.p, P[(i + 2) * 3] - P[(i - 2) * 3], P[(i + 2) * 3 + 2] - P[(i - 2) * 3 + 2], e.speed); }
    }
    else if (e.type === 'glass') {
      scene.ballImpact(e.n, e.speed);
      sound.play('glass', clamp(e.speed / 24, 0.2, 0.75), 0.91 + Math.min(e.speed, 32) * 0.008, sndAt(e.p));
      scene.ripple(e.p, e.n, 0x7fe9ff, 1 + e.speed / 20);
      if (e.speed > 8) scene.sparks(e.p, 0x7fe9ff, 7, 1.6, 0.5, true);
      if (e.speed > 13) scene.shake(0.12);
    } else if (e.type === 'mesh') { scene.ballImpact(e.n, (e.speed || 8) * 0.6); sound.play('mesh', clamp(e.speed / 16, 0.3, 1), 0.92 + Math.random() * 0.16, sndAt(e.p)); scene.fenceHit(e.p, e.n, e.speed || 8); }
    else if (e.type === 'post') { sound.play('post', clamp(e.speed / 20, 0.2, 0.6), 0.95 + Math.random() * 0.1, sndAt(e.p)); scene.fenceHit(e.p, e.n, (e.speed || 8) * 0.6); scene.sparks(e.p, 0xdfe6ff, 6, 2, 0.5); }
    else if (e.type === 'exit') {
      const o = traj.outcome;
      if (o && (o.reason === 'puerta' || o.reason === 'por3') && o.t > e.t + 0.15 && traj.shot.team !== myTeam() && mySlot >= 0) showChip('МЯЧ ЗА КОРТОМ — БЕГИ В ВЫХОД У СЕТКИ');
      scene.sparks(e.p, 0xff2d8a, 40, 6, 2);
    }
    else if (e.type === 'stuck') { sound.play('mesh', 0.8, 0.8, sndAt(e.p)); toast('', 'мяч застрял в сетке!', 'cyan'); }
    else if (e.type === 'tape') { sound.play('hit2', 0.25, 1.35, sndAt(e.p)); scene.netHit(e.p[0], C.NET_H - 0.05, e.vz || 1, 3); }
    else if (e.type === 'net') { sound.play('bounce', 0.45, 0.7, sndAt(e.p)); scene.netHit(e.p[0], e.p[1], e.vz || 1, e.speed || 8); }
  }
}

// ---------------------------------------------------------------- players runtime
function safeWrap(i){return G.slots[i]?.build?.wrap || (i===mySlot?club.build.wrap:'stock')}
function buildPlayers() {
  players.forEach((p) => scene.removePlayer(p.mesh));
  players = [];
  const pos = servePositions(),heroes=matchHeroes();
  for (let i = 0; i < nSlots(); i++) {
    const s = G.slots[i];
    const t = slotTeam(i);
    const label = s.k === 'bot' && !/^бот /i.test(s.n) ? s.n + (online?' · бот Про':' · бот') : s.n;
    const hero = heroes[i];
    const cap=i===mySlot?prog.cap:!!s.cap;
    players.push({ x: pos[i][0], z: pos[i][1], tx: pos[i][0], tz: pos[i][1], vx: 0, vz: 0, speed: 0, yaw: 0, swing: null, prep: null, lastSide: 1, role:s.k, peer:s.peer, name:s.n, choice:s.h, hero, local:i===mySlot, cap, mesh: scene.makePlayer(t, label, i === mySlot, hero,cap) });
  }
}

function playersNeedRebuild() {
  if (players.length !== nSlots()) return true;
  // Comparing source fields avoids rebuilding sets of available heroes every frame.
  for (let i=0;i<players.length;i++) {
    const p=players[i], s=G.slots[i], local=i===mySlot;
    if(p.role!==s.k || p.peer!==s.peer || p.name!==s.n || p.local!==local ||
       p.choice!==s.h || p.cap!==(local?prog.cap:!!s.cap)) return true;
  }
  return false;
}

function rebuildKeep() {
  const old = players.map((p) => [p.x, p.z]);
  buildPlayers();
  old.forEach((q, i) => { if (players[i]) { players[i].x = players[i].tx = q[0]; players[i].z = players[i].tz = q[1]; } });
  scene.setView(myTeam());
}

function playersAway() {
  const pos = servePositions();
  return players.some((p, i) => pos[i] && Math.hypot(p.x - pos[i][0], p.z - pos[i][1]) > 0.25);
}

function onNewRally() {
  clearInput();movementSync.reset();club.close();
  for(const p of players){p.energy=1;p.dive=null;}
  undoHit=null;
  ballDebt=0;ballCorr=null;partnerCall=null;defense=null;
  cmin.s=-1;
  book.shots.clear();
  for(const p of players){
    // Interpolation samples and correction offsets belong to one rally.
    if(p.nb)p.nb.length=0;
    p.lastRt=p.ltx=p.ltz=null;
    p.rx=p.rz=p.rvx=p.rvz=0;
  }
  const pos = servePositions();
  // players have walked there during the pause; snap only the remaining error
  players.forEach((p, i) => { p.x = p.tx = pos[i][0]; p.z = p.tz = pos[i][1]; p.vx *= 0.3; p.vz *= 0.3; p.swing = null; });
  moodTeam = -1;
  traj = null; swipe = null; lastD = 1e9; botMem = {}; pendingLocal = null; pendingServe = null;
  if (stats) stats.curRally = 0;
  scene.setBall([0, 0, 0], false);
}

// Where a bot stands when it is not chasing the ball. A pair moves as one ("en paralelo"): both go to the net
// behind an attacking ball or a lob, both drop back when the other side lobs over them, and both slide toward
// the side the ball is on to close the middle.
function basePos(s) {
  const t = slotTeam(s), ts = teamSign(t), rs = rightSign(t), duo = G.mode === '2v2';
  let depth = 7.6;
  const live = traj && G.phase === 'rally';
  if(duo && live && G.slots[s].k==='bot' && G.slots[s^1].k==='human'){
    return pairSupport(s,players,traj,players[s].mesh?.style||variantStyle(players[s].hero),openingServer(G));
  }
  if (live && traj.shot.team === t) {
    const k = traj.shot.kind;
    if (k === 'serve') depth = duo ? (s === traj.shot.by ? 5.6 : 3.6) : 7.2;   // the server follows halfway; the partner stays at the net
    else if (k === 'lob') depth = duo ? 3.5 : 4.6;              // the lob buys time: take the net
    else if (k === 'chiquita') depth = duo ? 3.3 : 4.2;         // ball at their feet: close in for the volley
    else if (k === 'bajada' || k === 'smash' || k === 'volley' || k === 'vibora' || k === 'por3') depth = duo ? 3.6 : 4.8;
    else if (k === 'drop') depth = duo ? 4.4 : 5.6;
    else if (k === 'bandeja') depth = duo ? 4.2 : 5.4;          // bandeja keeps the net
    else depth = duo ? 4.2 : 5.4;
  } else if (live && traj.shot.team !== t) {
    // they lobbed over us: everyone turns and runs back together
    const k = traj.shot.kind;
    if (k === 'lob') depth = 8.4;
    else {
      // otherwise hold our line, net or back, never the no-man's-land in between
      const zs = teamSlots(t).map((o) => Math.abs(players[o].z)), avgZ = zs.reduce((a, c) => a + c, 0) / zs.length;
      depth = avgZ < 5.2 ? (duo ? 3.8 : 4.6) : 7.6;
    }
  }
  const bx = live ? clamp(ballPos(hostNow())[0], -4.5, 4.5) : 0;
  if(duo && live && G.slots[s].k==='bot'){
    const [x,z]=coverLane(laneOf(s)*rs,bx,depth,players[s].mesh?.style||variantStyle(players[s].hero));
    return [x,ts*z];
  }
  const x = duo ? laneOf(s) * rs * 2.2 + bx * 0.32 : bx * 0.45;
  return [x, ts * depth];
}

const isBotSlot=s=>G.slots[s].k==='bot';
let defense=null;
function defenseFor(now,retry=false){
  if(retry || defense?.traj!==traj || now>=defense.reviewAt){
    const reread=retry || defense?.traj===traj;
    const read=readDefense(traj,players,isBotSlot,traj.shot.sv?serveReceiver():-1,now,G.rally,reread,openingServer(G));
    defense={traj,...read};
  }
  return defense;
}

function defendPro(s,dt,now,mem){
  const t=slotTeam(s),p=players[s],read=defenseFor(now),ic=read.ic;
  const mine=ic?.slot===s;
  const [x,z]=mine?[ic.x,ic.z]:supportPosition(s,t,players,isBotSlot,ic,
    traj.shot.kind==='lob',p.mesh?.style||variantStyle(p.hero),openingServer(G),traj);
  if(now-traj.t0<pro.react)driveVelocity(p,0,0,dt);
  else moveToward(p,x,z,speedOf(s),dt,pro.response);
  if(!mine)return;
  botPlanAhead(s,now);
  // Sample the planned instant even when a frame straddles the floor
  // or glass bounce. Never swing just because the ball came close.
  if(now<ic.t)return;
  const ci=contactInfo(s,ic.t);
  if(ci && traj.call?.code!=='yours' && G.mode==='2v2' && !traj.shot.sv && !isBotSlot(s^1) &&
     yieldAtContact(players[s^1],p,ci.ball)){
    read.ic=null;mem.plan=null;return;
  }
  if(ci && botHit(s,ci,ic.t))return;
  mem.plan=null;
  defenseFor(now,true);
}

const icCache = {};
function getIC(s, now, speed, react) {
  if(G.diff===PRO && isBotSlot(s) && ballComing(slotTeam(s),now)){
    const ic=defenseFor(now).ic;
    return ic?.slot===s?ic:null;
  }
  const cache=icCache[s] || (icCache[s]=new Map());
  const c=cache.get(react);
  if (c && c.traj === traj && c.speed===speed && c.react===react &&
      now>=c.at && now-c.at<.09 && (!c.v || c.v.t>=now)) return c.v;
  const p = players[s];
  const expert=G.diff===PRO && G.slots[s].k==='bot';
  const v = traj ? intercept(traj, slotTeam(s), [p.x, p.z], speed, now, react, expert?2:3,expert) : null;
  cache.set(react,{ at: now, traj, speed, react, v });
  return v;
}

// Commit to one assignment per incoming shot. Re-picking every frame
// rewards the faster bot for moving toward a ball already left to us.
let partnerCall=null;
function designated(t, now) {
  const ss = teamSlots(t);
  if (ss.length === 1) return ss[0];
  if (traj && traj.shot.sv && G.phase === 'rally' && slotTeam(G.srv) !== t) return serveReceiver();
  if(G.diff===PRO && ballComing(t,now) && ss.some(isBotSlot)){
    return defenseFor(now).ic?.slot ?? ss.find(s=>!isBotSlot(s)) ?? -1;
  }
  if(traj?.call && slotTeam(traj.call.slot)===t && ballComing(t,now))return traj.call.slot^(traj.call.code==='mine'?1:0);
  if(traj && G.phase==='rally' && traj.shot.team!==t && G.slots[ss[0]].k!==G.slots[ss[1]].k){
    const bot=ss.find(s=>G.slots[s].k==='bot');
    if(bot!=null){
      const human=bot^1;
      if(partnerCall?.traj!==traj || partnerCall.bot!==bot){
        const ic=getIC(bot,now,speedOf(bot),DIFF[G.diff].react);
        const chase=partnerShouldChase(traj,t,bot,players[bot],players[human],ic,now,openingServer(G));
        partnerCall={traj,bot,slot:chase?bot:human};
      }
      return partnerCall.slot;
    }
  }
  let best = ss[0], bm = 1e9;
  for (const s of ss) {
    const ic = getIC(s, now, speedOf(s), 0.05);
    if (!ic) continue;
    const p = players[s];
    const laneMiss = Math.sign(ic.x * rightSign(t)) !== laneOf(s) && Math.abs(ic.x) > 0.8 ? 1.2 : 0;
    const d = Math.hypot(ic.x - p.x, ic.z - p.z) + laneMiss;
    if (d < bm) { bm = d; best = s; }
  }
  return best;
}

function speedOf(s) {
  if (G.slots[s].k === 'bot') return G.diff===PRO?proForm(G.rally).speed:DIFF[G.diff].speed;
  return movement.speed;
}

function ballComing(t, now) {
  return traj && G.phase === 'rally' && traj.shot.team !== t && traj.LIVE[idxAt(traj, now)];
}

// walking distance to (tx, tz), through the opening when the fence is in the way
function pathLen(p, tx, tz) {
  if (isInside(p.x, p.z) === isInside(tx, tz)) return Math.hypot(tx - p.x, tz - p.z);
  const dx = Math.sign(isInside(p.x, p.z) ? tx : p.x) * C.W, dz = (Math.sign(p.z) || 1) * DOOR_Z;
  return Math.hypot(dx - p.x, dz - p.z) + Math.hypot(tx - dx, tz - dz);
}

function moveToward(p, tx, tz, speed, dt, accel = 12) {
  const [wx0, wz0, fin] = routeTo(p, tx, tz);
  const dx = wx0 - p.x, dz = wz0 - p.z, d = Math.hypot(dx, dz);
  let wx = 0, wz = 0;
  if (d > 0.05) { const sp = fin ? arrivalSpeed(d, speed, accel) : speed; wx = (dx / d) * sp; wz = (dz / d) * sp; }
  driveVelocity(p,wx,wz,dt,accel);
}
// between points everyone walks back to their serve spot; someone far away (out through the opening) jogs, so
// nobody has to be snapped into place when the next rally starts
function walkBack(p, s, now, dt, accel) {
  const sp = servePositions()[s], left = pathLen(p, sp[0], sp[1]);
  const rem = Math.max(0.35, (G.nextAt || 0) - now - 0.1);
  moveToward(p, sp[0], sp[1], clamp(left / rem, 2.3, 6.2), dt, accel);
}
const walkBackFrom = (p) => (isInside(p.x, p.z) ? 0.9 : 0.45);

const tmpB = [0, 0, 0];
function contactInfo(s, now) {
  if (!traj) return null;
  const i = idxAt(traj, now), t = slotTeam(s);
  if (!hittableIdx(traj, i, t)) return null;
  if (traj.shot.sv && s !== serveReceiver()) return null;
  const b = posAt(traj, now, tmpB);
  const p = players[s], ts = teamSign(t), rs = rightSign(t), fwd = -ts;
  if(!courtReach(p,b))return null;
  const overhead = b[1] > 1.75;
  const iy = overhead ? clamp(b[1], 2.0, 2.6) : 1.0;
  let best = 1e9, side = 1;
  for (const sd of [1, -1]) {
    const d = Math.hypot(b[0] - (p.x + rs * sd * 0.45), (b[1] - iy) * 0.6, b[2] - (p.z + fwd * 0.35));
    if (d < best) { best = d; side = sd; }
  }
  if (overhead) {
    const d = Math.hypot(b[0] - (p.x + rs * 0.2), (b[1] - iy) * 0.5, b[2] - (p.z + fwd * 0.2));
    if (d < best) { best = d; side = 1; }
  }
  return { d: best, side, ball: [b[0], b[1], b[2]], overhead, bounces: traj.B[i], glass: offGlass(t, now), inSpd: ballSpeedAt(now), inTop: incomingTop(traj, now), run: Math.hypot(p.vx || 0, p.vz || 0) };
}
// has the ball come off this team's back glass (after its bounce) before time t?
function offGlass(team, t) {
  if (!traj) return false;
  let bounced = false;
  for (const e of traj.events) {
    if (traj.t0 + e.t > t) break;
    if (e.type === 'floor' && sideOf(e.p[2]) === team) bounced = true;
    if (bounced && e.type === 'glass' && Math.abs(e.p[2]) > 9.5 && sideOf(e.p[2]) === team) return true;
  }
  return false;
}
function ballSpeedAt(t) {
  if (!traj) return 0;
  const i = Math.min(traj.n - 1, idxAt(traj, t)), P = traj.P;
  return Math.hypot(P[i * 3 + 3] - P[i * 3], P[i * 3 + 4] - P[i * 3 + 1], P[i * 3 + 5] - P[i * 3 + 2]) / C.DT;
}

// ---------------------------------------------------------------- bots
function lastFenceT(now) {
  if (!traj) return 0;
  let t = 0;
  for (const e of traj.events) { const et = traj.t0 + e.t; if (et > now) break; if (e.type === 'mesh' || e.type === 'post') t = et; }
  return t;
}

function botServe(s, now) {
  const team=slotTeam(s),serverX=players[s].x;
  const pick=chooseServe(team,serverX,G.diff,G.faults>0);
  const sh=makeShot({rules:G.rules,...pick,p:serveHandPos(s),team,serverX,stype:pick.st});
  sh.t0 = r3(now-(sh.contact?.timeBack||0)); sh.s = G.seq + 1; sh.by = s;
  acceptHit(sh);
}

function botThink(s, dt, now) {
  const p = players[s], t = slotTeam(s), d = DIFF[G.diff];
  const mem = botMem[s] || (botMem[s] = { prevD: 1e9, aimJit: Math.random() - 0.5 });
  if(G.diff===PRO && ballComing(t,now))return defendPro(s,dt,now,mem);
  let target = basePos(s);
  if (G.phase === 'serve') target = [p.x, p.z];
  else if (ballComing(t, now) && now - traj.t0 <= d.react) target = [p.x, p.z];   // split-step: read the ball before the first step
  else if (ballComing(t, now)) {
    const lf = lastFenceT(now);
    if (lf > 0 && now - lf < d.react + 0.2 && mem.target) target = mem.target;  // fence bounce: needs a moment to read it
    else if (designated(t, now) === s) {
      // plan with the first step included: a bot needs ~half its acceleration time before it is at speed
      const ic = getIC(s, now, speedOf(s), d.react * 0.5 + 0.5 / BOT_ACCEL[G.diff]);
      // looks out of reach: still run for it (a real player chases and sometimes gets there), never walk away
      const far = ic || intercept(traj, t, [p.x, p.z], 30, now, 0, 3);
      if (far) target = [far.x, far.z];
    }
    mem.target = target;
  }
  // a real first step: a bot needs a moment to get up to speed (a sprint takes ~0.3–0.5 s), so pace and angles beat it
  if (G.phase === 'point') { if (now - G.phaseAt > walkBackFrom(p)) walkBack(p, s, now, dt, BOT_ACCEL[G.diff]); else moveToward(p, p.x, p.z, 0, dt, BOT_ACCEL[G.diff]); }
  else if (G.phase !== 'serve') moveToward(p, target[0], target[1], speedOf(s), dt, BOT_ACCEL[G.diff]);
  else driveVelocity(p,0,0,dt);   // the same slow-down at 30, 60 or 120 fps
  // hit
  if (G.phase === 'rally') {
    if(!ballComing(t,now) || (G.mode==='2v2' && G.slots[s^1].k==='human' && designated(t,now)!==s)){
      mem.prevD=1e9;return;
    }
    botPlanAhead(s, now);
    const ci = contactInfo(s, now);
    if (ci && ci.d < 1.15 && (mem.whiff!==traj.shot.s || ci.bounces>mem.missedBounce)) {
      if(traj.call?.code!=='yours' && G.mode==='2v2' && !traj.shot.sv && G.slots[s^1].k==='human' &&
          yieldAtContact(players[s^1],p,ci.ball)){
        mem.prevD=1e9;return;
      }
      // Wait for the rising return if the next contact is still close.
      // Keep playing immediately on a dying ball or a last-ditch reach.
      if(ci.bounces && ci.ball[1]<.94 && Math.abs(ci.ball[2])<1.65){
        const j=idxAt(traj,now+.05), k=j*3;
        if(hittableIdx(traj,j,t) && traj.P[k+1]>ci.ball[1]+.025 &&
            Math.hypot(traj.P[k]-p.x,traj.P[k+2]-p.z)<.95){
          mem.prevD=1e9;return;
        }
      }
      const fire = ci.d < 0.3 || (ci.d > mem.prevD + 0.003 && ci.d < 1.0);
      if (fire) {
        // reflexes: a fast ball that reaches them in under ~0.35 s and not right at the body sometimes just goes by
        const tAvail = now - traj.t0;
        if (!ci.overhead && tAvail < 0.38 && ci.d > 0.55 && ci.inSpd > 17 && Math.random() < (0.38 - tAvail) / 0.2 * [0.7, 0.5, 0.065][G.diff]) { mem.whiff = traj.shot.s; mem.missedBounce=ci.bounces; players[s].swing = { t: now, kind: 'volley', side: ci.side }; return; }
        botHit(s, ci, now); mem.prevD = 1e9; return;
      }
      mem.prevD = ci.d;
    } else mem.prevD = 1e9;
  }
}

// the shot is chosen by reading the court (tactics.js); a pro sometimes goes for the por 3 on a high ball
function botChoice(s, ball, bounces, overhead, glass) {
  const t = slotTeam(s), d = DIFF[G.diff];
  const opps = teamSlots(1 - t).map((o) => players[o]);
  return chooseShot({rules:G.rules, ball, team: t, vz:players[s].vz, rally:G.rally, bounces, overhead, glass, opps, style:players[s].mesh?.style||variantStyle(players[s].hero),skill: G.diff, fuego: G.diff === 2 && overhead && Math.random() < 0.15, maxPower: 0.55 + 0.45 * d.power });
}
// a bot decides its shot as it sets up (~0.6 s before contact), like a player does: the take-back then already
// belongs to that stroke (a cortado high, a lob low and open, a bandeja side-on) instead of changing at contact
function botPlanAhead(s, now) {
  const mem = botMem[s], t = slotTeam(s);
  if (!mem || !traj || designated(t, now) !== s) return;
  const planned=mem.plan?.s===traj.shot.s;
  if(planned && (G.diff!==PRO || mem.plan.final || mem.plan.at-now>.18))return;
  const ic = getIC(s, now, speedOf(s), 0.05);
  if (!ic || ic.t - now > 0.65) return;
  const bounces = traj.B[Math.min(traj.n - 1, idxAt(traj, ic.t))], overhead = ic.y > 1.75;
  // One final read of the passing lane before committing the swing.
  mem.plan = { s: traj.shot.s, at:ic.t, final:ic.t-now<=.18, bounces, overhead, c: botChoice(s, [ic.bx, ic.y, ic.bz], bounces, overhead, offGlass(t, ic.t)) };
}

function botHit(s, ci, now) {
  const t = slotTeam(s), d = DIFF[G.diff];
  // the plan made while setting up holds if the ball arrived as read (same height class, same bounce count)
  const pl = botMem[s] && botMem[s].plan;
  const pick = pl && pl.s === traj.shot.s && pl.overhead === ci.overhead && pl.bounces === ci.bounces &&
    !(Math.abs(ci.ball[2])<1.65 && ci.ball[1]<1.1) ? pl.c : botChoice(s, ci.ball, ci.bounces, ci.overhead, ci.glass);
  const expert=G.diff===PRO,form=proForm(G.rally);
  const c=calledLob(pick,traj,s,ci.ball,players);
  if(expert)attackPlan(c,ci.ball,G.rally,false,Math.random);
  let aim = clamp(c.aim + (Math.random() - 0.5) * d.err * 0.6, -1, 1);
  // a quick ball leaves no time to set up: the shorter the time since the opponent's hit, the likelier a stretch
  const tAvail = now - traj.t0;
  const rushed = !ci.overhead && Math.random() < clamp((0.6 - tAvail) / 0.35, 0, 1) * [0.8, 0.6, form.rushed][G.diff];
  const q = rushed ? 'stretch' : ci.d < 0.5 && Math.random() < (expert?form.perfect:d.perfect) ? 'perfect' : ci.d < 0.9 ? 'good' : 'stretch';
  let power = clamp(c.power * (expert ? .95+Math.random()*.1 : .85+Math.random()*.25), 0, 1);
  players[s].lastSide = ci.side;
  let kind=c.kind,impact;
  if(expert)({kind,impact,aim,power}=proContact(traj,now,players[s],t,kind,aim,power));
  else impact=racketHit(traj,now,players[s],t,kind,aim,power);
  if(!impact){
    if(!expert){
      players[s].swing={t:now,kind:c.kind,side:ci.side};
      botMem[s].whiff=traj.shot.s;botMem[s].missedBounce=ci.bounces;
    }
    return false;
  }
  const sh = makeShot({rules:G.rules,impact,kind,p:ci.ball,team:t,aim,power,q,
    fx:kind===c.kind?c.fx||'':'',feet:kind===c.kind?c.feet||0:0,
    spin:kind==='vibora'?0:(Math.random()-.5)*(expert ? .65 : 3),inSpd:ci.inSpd,inTop:ci.inTop,
    run:ci.run,skill:expert?form.skill:BOT_SKILL[G.diff],readSpin:expert&&q!=='stretch'?form.spinRead:0});
  sh.t0 = r3(now-(sh.contact?.timeBack||0)); sh.s = G.seq + 1; sh.by = s;
  return acceptHit(sh);
}

// ---------------------------------------------------------------- local player
const joy = { id: null, ox: 0, oy: 0, vx: 0, vy: 0, active: false };
const keys = {};

function launchDive(){
  const p=players[mySlot],now=hostNow();
  if(!p||!inGame||paused||replay.playing||!G || !canDive(G,mySlot,myTeam(),fuego)||!ballComing(myTeam(),now))return;
  const ic=getIC(mySlot,now,dive.speed,.015);
  if(!ic || ic.t-now>1.3){showChip('Жди мяч на своей половине');return}
  if(Net.arena&&!Net.room.arena('input',{id:Net.arena,rid:G.rid,ts:r3(now),dive:G.seq}))return;
  p.dive={until:now+dive.seconds,x:ic.x,z:ic.z,seq:G.seq};
  fuego=0;showChip('РЫВОК');buzz(20);
}

function updateMe(dt, now) {
  if (mySlot < 0 || !players[mySlot]) return;
  const p = players[mySlot], t = slotTeam(mySlot), ts = teamSign(t), rs = rightSign(t);
  // Strike from the fixed service position, then consume the held axis
  // in this same simulation step. Never wait for the server echo.
  if(pendingServe && (G.phase!=='serve' || G.srv!==mySlot || pendingServe.rid!==G.rid))pendingServe=null;
  if (pendingServe && now >= pendingServe.at) {
    const g = pendingServe.g; pendingServe = null;
    const sh=playerServe(g,Net.arena?shotRandom(G.seed+G.seq):Math.random);
    if(Net.arena)sh.intent={kind:'serve',st:sh.st,aim:g.aim,power:g.power,wide:g.wide,depth:g.depth};
    fireShot(sh, now);
  }
  const kx = (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0);
  const ky = (keys.ArrowDown || keys.KeyS ? 1 : 0) - (keys.ArrowUp || keys.KeyW ? 1 : 0);
  const analog=joy.active && (joy.vx!==0 || joy.vy!==0);
  const jx=analog?joy.vx:kx,jy=analog?joy.vy:ky;
  const mag = Math.hypot(jx, jy);
  const serving = G.phase === 'serve' && G.srv === mySlot;
  if (serving) driveVelocity(p,0,0,dt,22);
  else if(p.dive && p.dive.seq===G.seq && p.dive.until>now && G.phase==='rally'){
    const [x,z]=routeTo(p,p.dive.x,p.dive.z),dx=x-p.x,dz=z-p.z;
    const gain=Math.min(18,dive.speed/Math.max(.001,Math.hypot(dx,dz)));
    driveManual(p,dx*gain,dz*gain,dt);
  } else if (mag > 0) {
    const m = Math.min(1, mag)*moveScale(p.energy,G.slots[mySlot].build);
    const wx = (jx / mag) * m * rs * movement.speed, wz = (jy / mag) * m * ts * movement.speed;
    const plant = swipe && G.phase==='rally' && traj && p.plant?.shot===traj.shot
      ? plantScale(p, wx, wz, p.plant, now) : 1;
    driveManual(p,wx*plant,wz*plant,dt);
  } else if (G.phase === 'point' && now - G.phaseAt > walkBackFrom(p)) {
    walkBack(p, mySlot, now, dt);
  } else {
    // no auto-run. Only a light magnet: with the joystick released, if the ideal hitting spot is within ~30 cm and
    // the ball arrives within 0.6 s, the player takes that last small step; otherwise they stand still.
    const ic = G.phase === 'rally' && ballComing(t, now) && designated(t, now) === mySlot ? getIC(mySlot, now, 3, 0.02) : null;
    if (ic && ic.t - now < 0.6 && Math.hypot(ic.x - p.x, ic.z - p.z) < 0.3) moveToward(p, ic.x, ic.z, 1.6, dt);
    else driveManual(p,0,0,dt);
  }
  const ox = p.x, oz = p.z;
  p.x += p.stepX; p.z += p.stepZ; clampHalf(p, t, ox, oz);

  if(Net.arena && G.phase==='rally')movementSync.step(p,t,dt);
  if(G.phase==='rally')p.energy=energyStep(p.energy,p.vx,p.vz,dt);
  // closest pass of the incoming ball (for early / late timing)
  if (G.phase === 'rally' && traj) {
    if (cmin.s !== traj.shot.s) { cmin.s = traj.shot.s; cmin.d = 1e9; cmin.t = 0; }
    const c0 = contactInfo(mySlot, now);
    if (c0 && c0.d < cmin.d) { cmin.d = c0.d; cmin.t = now; }
  }
  // swipe execution
  if (swipe) {
    const age = localNow() - swipe.at;
    if (serving) {
      if (!pendingServe) {
        const g = serviceGesture(swipe);
        pendingServe = { g, at: now + SERVE_WINDUP, rid: G.rid };
      }
      swipe = null;
    } else if (G.phase === 'rally') {
      const ci = contactInfo(mySlot, now);
      const reach = ci && ci.bounces === 0 && Math.abs(ci.ball[2]) < 5 ? 1.45 : 1.25;   // a volley: a longer stretch at the net
      if (ci && ci.d < reach) {
        if (ci.d < 0.33 || ci.d > lastD + 0.004) {
          const swt = myRk().swt || 0;   // racket sweet spot widens the PERFECT and good windows
          let q = ci.d < 0.42 + 0.035 * swt && age < 0.38 ? 'perfect' : ci.d < 0.85 + 0.04 * swt ? 'good' : 'stretch';
          const g = gesture(swipe);
          const sel = selectShot(g, ci);
          if (swipeClass(g) !== 'tap') sel.aim = assistAim(sel.aim,sel.power);
          // timing bends the ball: early contact pulls it cross-court, late pushes it down the line
          const receding = ci.d > lastD + 0.004;
          const late = q !== 'perfect' && receding && swipe.at > cmin.t + 0.02;
          const early = q !== 'perfect' && !late && age >= 0.38;
          // only a full swing is pulled cross-court or pushed down the line; lobs, drops and slices keep their aim
          const bends = !ci.overhead && (sel.kind === 'drive' || sel.kind === 'volley' || sel.kind === 'bajada');
          if (bends && (late || early)) {
            const amt = late ? clamp((now - cmin.t) / 0.25, 0.35, 1) : clamp((age - 0.38) / 0.6, 0.35, 1);
            sel.aim = clamp(sel.aim + (late ? 1 : -1) * amt * 0.34 * ci.side, -1, 1);
          }
          const lowBall = !ci.overhead && ci.ball[1] < 0.5, attackBall = !ci.overhead && ci.ball[1] > 1.1;
          players[mySlot].lastSide = ci.side;
          const impact=racketHit(traj,now,p,t,sel.kind,sel.aim,sel.power);
          if(!impact){
            if(receding){
              p.swing={t:now,kind:sel.kind,side:ci.side};
              feedback('МИМО','bad');swipe=null;lastD=1e9;
            }else lastD=ci.d;
            return;
          }
          const timing=Math.min(1,Math.max(0,age-.32,now-cmin.t));
          q=shotQuality(q,impact,p,timing);
          const spin=Net.arena?clamp(sel.spin||0,-1,1):sel.spin||0;
          const skill=arcadeSkill(G.slots[mySlot].build,sel.fx||'',spin,sel.kind);
          sound.sweetSpot(impact,q);
          const sh = makeShot({ rules:G.rules,impact,rnd:Net.arena?shotRandom(G.seed+G.seq):Math.random,kind: sel.kind, p: ci.ball, team: t, aim: sel.aim, power: sel.power, q, fx: skill.fx, spin: skill.spin, inSpd: ci.inSpd, inTop: ci.inTop, run: ci.run, feet: sel.feet || 0, rk: myRk() });
          if(Net.arena)sh.intent={timing,kind:sel.kind,aim:sel.aim,power:sel.power,spin:sel.spin,fx:sel.fx,feet:sel.feet};
          if (sel.fx) fuego = 0;
          if (q === 'perfect') {
            // a run of PERFECT hits heats up: each one in a row fills FUEGO a quarter more (up to ×2)
            perfStreak++; stats.bestStreak = Math.max(stats.bestStreak || 0, perfStreak);
            fuego = Math.min(1, fuego + 0.24 * (1 + 0.25 * Math.min(4, perfStreak - 1)) * (1 + 0.12 * (myRk().fue || 0)));
            if (G.practice && prog.practiceXp < 120) { prog.practiceXp += 2; addXP(2); }   // practice pays a little XP per PERFECT
            stats.perfect++; feedback(perfStreak >= 2 ? 'PERFECT ×' + perfStreak : 'PERFECT', 'gold'); flash(); hitStop(0.026, 0.15); buzz(perfStreak >= 3 ? [20, 30, 20] : 25);
          } else {
            perfStreak = 0;
            if (q === 'good') fuego = Math.min(1, fuego + 0.07 * (1 + 0.12 * (myRk().fue || 0)));
            const onRun = ci.run > 3;
            feedback(early ? (bends ? 'РАНО · В КРОСС' : 'РАНО') : late ? (bends ? 'ПОЗДНО · ПО ЛИНИИ' : 'ПОЗДНО') : q === 'stretch' ? 'ДАЛЕКО' : onRun ? 'НА БЕГУ' : lowBall ? 'НИЗКИЙ МЯЧ' : attackBall ? 'АТАКА' : ci.run < 0.6 ? 'В СТОЙКЕ' : 'ХОРОШО', q === 'good' && !early && !late && !lowBall && !onRun ? 'ok' : 'bad');
          }
          if (sel.fx === 'por3') stats.por3try++;
          if(G.competitive)fuego=0;
          fireShot(sh, now); swipe = null; lastD = 1e9;
        } else lastD = ci.d;
      } else if (age > (ballComing(t, now) ? 1.25 : 0.5) && !(ballComing(t, now) && lastTiming && lastTiming.dt > -0.05 && age < 2.2)) {
        // a swipe that found no ball (kept while the ball is still on its way to us: an early held lob or a volley
        // swiped well ahead used to expire silently in mid-air): swing at the air only for a genuine miss
        const miss = traj && cmin.s === traj.shot.s && cmin.d < 1.6 && now - cmin.t < 0.6;
        if (miss) { p.swing = { t: now, kind: 'drive', side: players[mySlot].lastSide || 1 }; feedback('МИМО', 'bad'); buzz(30); }
        swipe = null; lastD = 1e9;
      }
    } else if (age > 0.5) swipe = null;
  }
}
const cmin = { s: -1, d: 1e9, t: 0 };
// the shot a swipe will make, by the same rules as selectShot (the live hint and the aim marker use it)
const FIRE_MIN = 0.35;   // a FUEGO shot needs at least this much swipe power; a softer one keeps the meter
function swipeKind(g, ti) {
  const cls = swipeClass(g);
  if (cls === 'tap') return { cls, kind: 'auto', fire: false };
  const over = !!ti && ti.by > 1.75;
  if (over) return fuego >= 1 && cls !== 'down' ? { cls, kind: 'por3', fire: true } : { cls, kind: shotKindFor(cls, true), fire: false };
  const kind = refineKind(shotKindFor(cls, false, !!ti && Math.abs(ti.bz) < 5, !!ti && ti.b === 0), ti ? ti.bz : 8, !!ti && !!ti.glass, ti ? ti.by : 1);
  return { cls, kind, fire: fuego >= 1 && g.power > FIRE_MIN && kind !== 'lob' && kind !== 'slice' && kind !== 'drop' && kind !== 'chiquita' };
}
function swipePreview(sw) {
  const g = gesture(sw), k = swipeKind(g, lastTiming);
  if (k.kind === 'auto') return 'АВТО';
  if (k.kind === 'por3') return 'POR 3';
  return (k.fire ? 'FUEGO ' : '') + SHOT_NAMES[k.kind] + (k.cls === 'side' ? (sw.dx > 0 ? ' →' : ' ←') : '');
}

function fireShot(sh, now) {
  sh.t0 = r3(now-(sh.contact?.timeBack||0)); sh.s = G.seq + 1; sh.by = mySlot;
  if (isHost) { if (!acceptHit(sh)) { /* ignored */ } }
  else {
    pendingLocal = { s: sh.s, at: localNow(), by: mySlot }; netStats.fired++;
    G.seq = sh.s; G.phase = 'rally'; G.shot = sh; setTraj(sh, true);
    if(sh.intent){sh.intent.s=sh.s;sh.intent.t0=r3(now);}
    Net.myHit = sh; sendClient(true);
  }
}

function gesture(sw) {
  const k = S.sens || 1;
  const rawLen = Math.hypot(sw.dx, sw.dy), len = rawLen * k;
  const dur = Math.max(sw.dur, 0.04), speed = len / dur, rawSpeed = rawLen / dur;
  const aim = clamp((sw.dx * k) / 150, -1, 1);
  const power = clamp((speed - 300) / 1700, 0, 1) * 0.7 + clamp((len - 40) / 220, 0, 1) * 0.3;
  return { len, speed, rawLen, rawSpeed, aim, power, dx: sw.dx, dy: sw.dy, curve: sw.curve, hold: !!sw.hold };
}

function autoAim(t) {
  const rs = rightSign(t);
  const opp = teamSlots(1 - t).map((o) => players[o].x * rs);
  const avg = opp.reduce((a, b) => a + b, 0) / opp.length;
  return clamp(-Math.sign(avg || 1) * 0.6, -1, 1);
}

function selectShot(g, ci) {
  const t = myTeam();
  const spin = clamp((g.curve || 0) * 6, -7, 7);
  const full = !G.competitive && fuego >= 1;
  const nearNet = Math.abs(ci.ball[2]) < 5, noBounce = ci.bounces === 0;
  const cls = swipeClass(g);
  if (cls === 'tap') {
    // automatic: the safest smart shot for this ball and these opponents (no flat-out power)
    const opps = teamSlots(1 - t).map((o) => players[o]);
    const c = chooseShot({rules:G.rules, ball: ci.ball, team: t, bounces: ci.bounces, overhead: ci.overhead, glass: ci.glass, opps, skill: 2, fuego: false, maxPower: 0.6 });
    return { kind: c.kind, aim: c.aim, power: c.power, feet: c.feet || 0 };
  }
  if (ci.overhead) {
    if (full && cls !== 'down') return { kind: 'por3', aim: g.aim, power: 1, fx: 'por3' };
    const kind = shotKindFor(cls, true);
    return { kind, aim: g.aim, power: g.power };
  }
  const kind = refineKind(shotKindFor(cls, false, nearNet, noBounce), ci.ball[2], ci.glass, ci.ball[1]);
  if (kind === 'lob' || kind === 'slice' || kind === 'drop' || kind === 'chiquita') return { kind, aim: g.aim, power: g.power };
  const aim = g.aim;
  if (full && g.power > FIRE_MIN) return { kind, aim, power: g.power, fx: 'fire', spin };
  return { kind, aim, power: g.power, spin };
}

// Timing ring: when does the ball pass closest to my sweet spot?
function timingInfo(now) {
  if (mySlot < 0 || !ballComing(myTeam(), now)) return null;
  const p = players[mySlot], t = myTeam(), ts = teamSign(t), rs = rightSign(t), fwd = -ts;
  const i0 = idxAt(traj, now);
  let best = 1e9, bi = -1;
  // Extrapolate only the last step. A long prediction assumes the player
  // would keep sprinting straight through the ball after releasing input.
  const stop = Math.min(.13, Math.hypot(p.vx,p.vz)/(2*manualMovement.braking));
  for (let i = i0; i < Math.min(traj.n, i0 + 260); i += 2) {
    if (!hittableIdx(traj, i, t)) continue;
    const bx = traj.P[i * 3], by = traj.P[i * 3 + 1], bz = traj.P[i * 3 + 2];
    const iy = by > 1.75 ? clamp(by, 2, 2.6) : 1;
    const horizon = Math.min(stop, Math.max(0,traj.t0+i*C.DT-now));
    const x = p.x + p.vx*horizon, z = p.z + p.vz*horizon;
    const d = Math.min(
      Math.hypot(bx - (x + rs * 0.45), (by - iy) * 0.6, bz - (z + fwd * 0.35)),
      Math.hypot(bx - (x - rs * 0.45), (by - iy) * 0.6, bz - (z + fwd * 0.35)));
    if (d < best) { best = d; bi = i; }
  }
  if (bi < 0 || best > 1.2) return null;
  return { dt: traj.t0 + bi * C.DT - now, d: best, bx: traj.P[bi * 3], by: traj.P[bi * 3 + 1], bz: traj.P[bi * 3 + 2], b: traj.B[bi] };
}

// ---------------------------------------------------------------- per-frame
function updatePlayers(dt, now, poseDt) {
  const grip=courtSettings(G.rules).grip;
  for(let i=0;i<players.length;i++)players[i].grip=grip*shoeGrip(G.slots[i].build);
  // One adaptive presentation buffer for a server stream. Legacy peer
  // clients have separate clocks, so their buffers live on the player.
  if(online && Net.arena)Net.delay=arenaPlayout.target;
  updateMe(dt, now);
  for (let i = 0; i < players.length; i++) {
    if (i === mySlot) continue;
    const p = players[i], s = G.slots[i];
    if (isHost && s.k === 'bot') { botThink(i, dt, now); const ox = p.x, oz = p.z; p.x += p.stepX; p.z += p.stepZ; clampHalf(p, slotTeam(i), ox, oz); }
    else {
      const ox = p.x, oz = p.z;
      // each remote player is drawn just far enough in the past that their next snapshot is already here
      if (online) {
        const want=Net.arena?Net.delay:(p.playout?.target??.08);
        p.dly=p.dly==null?want:p.dly+(want-p.dly)*damp(want>p.dly?6:1.75,dt);
      }
      if (online && sampleRemote(p, (p.lastRt = remoteTime(p,now,p.dly,dt)), _rs)) {
        // the offset left by curve changes (see pushSample) settles like a critically damped spring (~0.1 s), so
        // position and speed stay continuous; a reset across the court snaps
        const jd = Math.hypot(_rs[0] - (p.ltx ?? _rs[0]), _rs[1] - (p.ltz ?? _rs[1]));
        if (jd > 2.5) { p.rx = p.rz = p.rvx = p.rvz = 0; }
        const w = 16, h = Math.min(dt, 1 / 60);
        for (let n = Math.max(1, Math.ceil(dt / h)), q = 0; q < n; q++) {
          const st = dt / n;
          p.rvx = (p.rvx || 0) + (-w * w * (p.rx || 0) - 2 * w * (p.rvx || 0)) * st; p.rx = (p.rx || 0) + p.rvx * st;
          p.rvz = (p.rvz || 0) + (-w * w * (p.rz || 0) - 2 * w * (p.rvz || 0)) * st; p.rz = (p.rz || 0) + p.rvz * st;
        }
        p.ltx = _rs[0]; p.ltz = _rs[1];
        p.x = _rs[0] + p.rx; p.z = _rs[1] + p.rz;
      }
      else { const k = damp(14, dt); p.x += (p.tx - p.x) * k; p.z += (p.tz - p.z) * k; }
      const kv = damp(12, dt);
      p.vx += ((p.x - ox) / Math.max(dt, 1e-3) - p.vx) * kv; p.vz += ((p.z - oz) / Math.max(dt, 1e-3) - p.vz) * kv;
    }
  }
  const ball = ballPos(now);
  // One prediction per match tick. HUD may be behind during hit-stop.
  timingAt=now;
  liveTiming=timingInfo(now);
  if(liveTiming) liveTiming.glass=offGlass(myTeam(),now+liveTiming.dt);
  for (let i = 0; i < players.length; i++) {
    const p = players[i], t = slotTeam(i);
    p.speed = Math.hypot(p.vx, p.vz);
    const dzb = Math.abs(ball[2] - p.z) + 1.5;
    p.yaw = clamp(Math.atan2((ball[0] - p.x) * rightSign(t) * -1, dzb) * 0.6, -0.8, 0.8) * (t === 0 ? 1 : 1);
    let sw = null;
    if (p.swing) {
      const k = p.swing.kind, over = k === 'smash' || k === 'bandeja' || k === 'vibora' || k === 'por3';
      const el = now - p.swing.t, ph = el / (over ? 0.62 : 0.55);
      if (el > 0.58 && ballComing(t,now)) p.swing=null;
      else if (el >= 0 && el < 1.25) sw = { p: Math.min(1, ph), t: el, kind: k, side: p.swing.side, contact:p.swing.contact, velocity:p.swing.velocity, top:p.swing.top, h: p.swing.h, cp: p.swing.cp, over, reach: p.swing.reach }; else if (el >= 1.25) p.swing = null;
    }
    const rs = rightSign(t), ts = teamSign(t);
    const split = p.splitT ? (now - p.splitT) / movement.splitDuration : 2;
    let mood = 0;
    if (G.phase === 'point' && moodTeam >= 0 && now < moodUntil) mood = (t === moodTeam ? 0.8 : -0.65) * clamp((moodUntil - now) / 0.4, 0, 1) * clamp((now + 1.2 - moodUntil) / 0.18, 0, 1);
    const rk = racketOfSlot(i); if (p.mesh && p.mesh.rkId !== rk.id) scene.setRacket(p.mesh, rk);
    const uniform=G.slots[i]?.build?.uniform || (i===mySlot?club.build.uniform:'stock');
    if(p.uniform!==uniform){scene.setUniform(p.mesh,uniform);p.uniform=uniform;}
    const wrap=safeWrap(i);
    if(p.wrap!==wrap||p.wrapRk!==rk.id){scene.setWrap(p.mesh,wrap);p.wrap=wrap;p.wrapRk=rk.id;}
    const st = { x: p.x, z: p.z, yaw: p.yaw, speed: p.speed, vx:p.vx, vz:p.vz, mvx: -p.vx * rs, mvz: -p.vz * ts, swing: sw, prep: sw ? null : prepFor(i, now), split, mood, ball: [ball[0], ball[1], ball[2]] };
    if(p.dive && p.dive.until>now)st.dive=Math.sin(Math.PI*clamp((p.dive.until-now)/dive.seconds,0,1));
    const prep=st.prep;
    if(i===mySlot && !prep?.cp)p.plant=null;
    if(prep?.cp && prep.dt<.29){
      prep.contact=prepareBlade(p,t,prep.kind,prep.aim,prep.power,prep.cp,C.RS);
    }
    if(introUntil && G.phase==='serve'){
      const u=clamp((introUntil-localNow()-0.52)/2.08,0,1);
      // Enter diagonally from the baseline without penetrating the glass.
      const dz=Math.max(0,Math.min(2.85,9.58-Math.abs(p.z)));
      const dx=(p.x<0?-1:1)*Math.min(1.15,4.52-Math.abs(p.x));
      const path=u*u*(3-2*u),v=6*u*(1-u)/2.08;
      st.z+=ts*dz*path;st.x+=dx*path;
      st.mvx=dx*ts*v;st.mvz=dz*v;
      st.vx=-st.mvx*rs;st.vz=-st.mvz*ts;
      st.speed=Math.hypot(st.mvx,st.mvz);
      if(u>0.22)st.prep=null;
    }
    if(mood && nSlots()===4){
      const mate=players[i^1];
      st.ball=[mate.x,1.58,mate.z];
      const side=Math.sign((p.x-mate.x)*ts);
      st.yaw=side*(mood>0?1.18:0.46)*Math.abs(mood);
      st.salute=Math.max(0,mood)*(i%2?0.83:1);
      if(mood>0 && p.celebrating>now){
        const beat=Math.abs(Math.sin((p.celebrating-now)*8));
        if(p.cheer==='clap')st.salute*=.35+.65*beat;
        if(p.cheer==='fire')st.yaw+=side*.35*beat;
        if(p.cheer==='vamos')st.salute=Math.sqrt(st.salute);
      }
    }
    if (poseDt) scene.posePlayer(p.mesh, st, poseDt);   // posed once per frame, not once per sub-step
  }
}

// Anticipation: blend into the backswing before contact (own player and host-run bots).
function prepFor(i, now) {
  const p = players[i], t = slotTeam(i);
  if (G.phase === 'serve' && G.srv === i) {
    // waiting: the server's stance (sk eases it in after the point); the windup: the take-back while the dropped
    // ball falls (w, ~0.3 s), then the forward pendulum meets it on the rise
    const at = serveAt(i), sk = clamp((now - G.phaseAt) / 0.45, 0, 1);
    const dt = at === null ? 1e9 : at - now;
    if (dt >= SERVE_WINDUP) return { w: 0, sk, side: 1, kind: 'serve', over: false, h: 0.85 };
    const intent=i===mySlot?pendingServe?.g:null;
    return { w: clamp((SERVE_WINDUP - dt) / 0.3, 0, 1), sk, side: 1, aim:intent?.aim, power:intent?.power, kind: 'serve', over: false, dt: Math.max(0, dt), h: 0.85, cp: serveHandPos(i) };
  }
  if (!ballComing(t, now)) return null;
  let dt, bx, by;
  let cp = null;
  if (i === mySlot) { const ti = liveTiming; if (!ti) return null; dt = ti.dt; bx = ti.bx; by = ti.by; cp = [ti.bx, ti.by, ti.bz]; }
  else {
    if (designated(t, now) !== i) return null;
    const ic = getIC(i, now, speedOf(i), 0.05); if (!ic) return null;
    dt = ic.t - now; bx = ic.bx; by = ic.y; cp = [ic.bx, ic.y, ic.bz];
  }
  const w = clamp(1 - (dt - 0.1) / 0.5, 0, 1);
  if (w <= 0) return null;
  const side = Math.sign((bx - p.x) * rightSign(t)) || 1;
  const near = Math.abs(players[i].z) < 4.5, over = by > 1.75;
  // the stroke already decided (the player's swipe waiting for the ball, a bot's plan) shapes the take-back
  if(i===mySlot){
    const plant=p.plant??={};
    plant.shot=traj.shot;
    plant.at=now+dt;
    plant.x=bx-rightSign(t)*side*.45;
    plant.z=cp[2]+teamSign(t)*.35;
  }
  const pk = plannedKind(i);
  const kind = pk && OVER_KINDS.has(pk) === over ? pk : over ? 'smash' : near ? 'volley' : 'drive';
  const intent=i===mySlot?(swipe?gesture(swipe):dragSwipe?gesture(dragSwipe):null):pk?botMem[i]?.plan?.c:null;
  const glassTurn=turnAtGlass(traj.events,now-traj.t0,dt,p.x,p.z,t);
  const pace=Math.hypot(...traj.shot.v);
  return { w, side, h: by, cp, over, kind, dt, shotId:traj.shot.s, glassTurn, pace, aim:intent?.aim, power:intent?.power, reach: reachVec(i,bx,cp[2],over?.4:side) };
}
function plannedKind(i) {
  if (i === mySlot) {
    if (!swipe || G.phase !== 'rally') return null;
    const k = swipeKind(gesture(swipe), liveTiming).kind;
    return k === 'auto' ? null : k;
  }
  const pl = botMem[i] && botMem[i].plan;
  return pl && traj && pl.s === traj.shot.s ? pl.c.kind : null;
}
let lastTiming = null, liveTiming = null, timingAt = -Infinity;
let perfStreak = 0;
// when the server's racket meets the ball (null while still waiting)
function serveAt(i) {
  if (i === mySlot) return pendingServe ? pendingServe.at : null;
  if (G.slots[i] && G.slots[i].k === 'bot') return G.phaseAt + BOT_SERVE_AT;
  return null;
}
let moodTeam = -1, moodUntil = 0;
const ballTmp = [0, 0, 0], spinTmp = [0, 0, 0];
let swipeNow = false;
let svDrop = null;
const palmTmp = [0, 0, 0];
function ballPos(now) {
  if (traj) return posAt(traj, now, ballTmp);
  if (G.phase === 'serve' || !traj) {
    const s = G.srv; const p = players[s];
    if (!p) return [0, -5, 0];
    const t = slotTeam(s);
    const cx = p.x + rightSign(t) * C.SERVE_X, cz = p.z - teamSign(t) * 0.35;   // where the racket meets it
    const palm = p.mesh && scene.leftPalm(p.mesh, palmTmp);
    const at = serveAt(s);
    if (at !== null && at - now < SERVE_WINDUP) {
      // the routine's last part: the ball leaves the left hand, bounces once and is met on the rise at 0.85 m
      // (below the waist, as the rules ask)
      const k = clamp(1 - (at - now) / SERVE_WINDUP, 0, 1);
      if (!svDrop || svDrop.at !== at) svDrop = { at, x: palm ? palm[0] : cx, y: palm ? clamp(palm[1], 0.6, 1.4) : 1.05, z: palm ? palm[2] : cz };
      const kd = Math.min(1, k / 0.5);
      ballTmp[0] = svDrop.x + (cx - svDrop.x) * kd; ballTmp[2] = svDrop.z + (cz - svDrop.z) * kd;
      ballTmp[1] = k < 0.5 ? 0.06 + (svDrop.y - 0.06) * (1 - kd * kd) : 0.06 + 0.79 * Math.sin(((k - 0.5) / 0.5) * Math.PI / 2);
      return ballTmp;
    }
    if (palm) {
      // waiting to serve: the ball rests in the left hand; now and then the player bounces it on the turf
      const ph = (now - G.phaseAt + 0.9) % 2.8;
      ballTmp[0] = palm[0]; ballTmp[2] = palm[2]; ballTmp[1] = palm[1];
      if (ph < 0.56) ballTmp[1] = palm[1] - (palm[1] - 0.06) * Math.sin((ph / 0.56) * Math.PI);
      return ballTmp;
    }
    ballTmp[0] = cx; ballTmp[1] = 0.08 + Math.abs(Math.sin((now - G.phaseAt) * 3.2)) * 0.85; ballTmp[2] = cz;
    return ballTmp;
  }
  return ballTmp;
}

// Both receivers follow the same live clock. Allow a small display delay
// for remote replies without braking when the ball approaches a racket.
let ballDebt = 0;
function updateBallDebt(dt) {
  let target=0;
  if (online && traj && G?.phase==='rally' && (mySlot<0 || slotTeam(mySlot)===traj.shot.team)) {
    for(let i=0;i<players.length;i++){
      if(slotTeam(i)===traj.shot.team || (isHost && G.slots[i].k!=='human'))continue;
      target=Math.max(target,players[i].dly || Net.delay || .1);
    }
  }
  ballDebt=advanceBallDelay(ballDebt,target,dt);
}
function renderBall(now) {
  now -= ballDebt;
  const b = ballPos(now);
  if (ballCorr) {   // a late shot: the drawn ball glides onto the true trajectory over ~0.1 s instead of teleporting
    const k = ballCorrection(performance.now()-ballCorrAt, ballCorrTau);
    if (!k) ballCorr = null;
    else { b[0] += ballCorr[0] * k; b[1] = Math.max(0.03, b[1] + ballCorr[1] * k); b[2] += ballCorr[2] * k; }
  }
  const vis = G.phase !== 'lobby' && G.phase !== 'over';
  drawnBall.b[0] = b[0]; drawnBall.b[1] = b[1]; drawnBall.b[2] = b[2]; drawnBall.at = performance.now(); drawnBall.vis = vis;
  scene.setBall(b, vis, traj ? traj.shot.fx : '', traj ? spinAt(traj, now, spinTmp) : null, traj?.shot.kind, traj?.shot.tp);
  const incoming=mySlot>=0 && S.markers!=='off' && ballComing(myTeam(),now);
  const elapsed=traj?now-traj.t0:0;
  readCourt(readout,incoming?traj:null,elapsed,teamSign(myTeam()));
  const land=readout.floor && !lastFenceT(now)?readout.floor:null;
  scene.setLanding(land?.p,traj?.shot.fx?0xff2d8a:0xffffff,land?land.t-elapsed:0);
  scene.setWallHint(readout.wall,readout.wall?readout.wall.t-elapsed:0);
  const showBox=mySlot>=0 && G.phase==='serve' && G.srv===mySlot && !!players[mySlot];
  if($('swipehelp').hidden!==showBox)$('swipehelp').hidden=showBox;
  if (showBox) {
    const t = myTeam();
    scene.setServeBox(-(Math.sign(players[mySlot].x) || 1), -teamSign(t), t === 0 ? 0xff7a1a : 0x22d3ff);
  } else scene.setServeBox(null);
  const ti = now===timingAt ? liveTiming : timingInfo(now);
  if (ti && ti!==liveTiming) ti.glass = offGlass(myTeam(), now + ti.dt);
  lastTiming = ti;
  const ownServe=showBox;
  fenceWarning=false;
  const aimSw=dragSwipe && (ownServe || Math.hypot(dragSwipe.dx,dragSwipe.dy)>18)?dragSwipe:swipe;
  const serveInput=ownServe && (pendingServe?.g || (aimSw && serviceGesture(aimSw)));
  shownServe=serveInput||null;
  if(serveInput)scene.setPower(players[mySlot],serveInput.power,myTeam());
  else if (aimSw && mySlot>=0 && G.phase==='rally') {
    scene.setPower(players[mySlot],gesture(aimSw).power,myTeam());
  } else scene.setPower(null);
  if (aimSw && mySlot >= 0 && G.phase === 'rally' && ballComing(myTeam(), now)) {
    const t = myTeam(), rs = rightSign(t), g = gesture(aimSw);
    const over = ti && ti.by > 1.75;
    const sk = swipeKind(g, ti), kind = sk.kind === 'por3' ? 'smash' : sk.kind;
    const pw = kind === 'auto' ? 0.45 : g.power;
    const depth = { bajada: 7 + pw * 2.3, chiquita: 2 + pw * 1.2, auto: 6.5, lob: 8.5 + pw * 0.95, smash: 5 + pw * 1.8, bandeja: 7.6 + pw * 1.4, vibora: 7 + pw * 1.5, drop: 1.9, drive: 6.6 + pw * 2.8, volley: 5 + pw * 3, slice: 6.4 + pw * 2.4 }[kind];
    const ax = kind === 'auto' ? autoAim(t) : assistAim(g.aim, pw);
    const low = ti && ti.by < 0.5 && !over;
    let spread = (0.22 + 0.95 * pw * pw) * (low ? 1.3 : 1) * ({ smash: 1.25, lob: 0.72, drop: 0.75 }[kind] || 1) * 0.85;
    const x = clamp(rs * ax * 4.45, -4.8, 4.8);
    const risky = Math.abs(x) + spread > 4.95 || depth + spread > 9.95 || (low && pw > 0.55);
    scene.setAim([x, -teamSign(t) * depth], t === 0 ? 0xff7a1a : 0x22d3ff, Math.max(0.25, spread), risky);
  } else if (serveInput) {
    const g=serveInput;
    const at=serviceTarget(g.wide,g.depth,myTeam(),players[mySlot].x);
    const risk=fenceWarning=sideFenceRisk(at,g);
    scene.setAim(at,risk?0xff654b:0xc9ff38,.29,risk,true);
  } else scene.setAim(null);
  if (ti && mySlot >= 0) {
    const p = players[mySlot];
    const r = 0.5 + 2.4 * clamp(ti.dt / 0.9, 0, 1);
    swipeNow = ti.dt < 0.32 && ti.d < 0.45 + 0.035 * (myRk().swt || 0);
    scene.setTiming([p.x, p.z], r, swipeNow);
  } else { scene.setTiming(null); swipeNow = false; }
}

function serviceGesture(sw){
  const pad=sw.target;
  const g=gesture(pad?.swing||sw);
  if(pad?.swing)g.hold=pad.held;
  const tap=swipeClass(g)==='tap';
  const bx=-Math.sign(players[mySlot].x||1),rs=rightSign(myTeam());
  // Keyboard taps and space retain a safe, deep central serve.
  g.wide=sw.target?.wide??(2.5+g.aim*rs*bx*2.35);
  g.depth=sw.target?.depth??(tap?4.75:4.15+g.power*2.15);
  g.aim=clamp((g.wide-2.5)*rs*bx/2.5,-1,1);
  if(pad)g.power=servicePower(pad,S.sens||1);
  else if(tap)g.power=.45;
  return g;
}

function playerServe(g,rnd){
  return makeShot({rules:G.rules,kind:'serve',p:serveHandPos(mySlot),team:myTeam(),aim:g.aim,power:g.power,
    wide:g.wide,depth:g.depth,serverX:players[mySlot].x,stype:serveType(swipeClass(g)),rk:myRk(),rnd});
}

let fenceWarning=false,lastServeCheck=null,shownServe=null;
// Keep the marker continuous. Only the warning is cached, with the same
// side-wall and door rules that decide the point on the server.
function sideFenceRisk(at,g){
  const key=[G.rid,mySlot,at[0].toFixed(2),at[1].toFixed(2),g.power.toFixed(2),serveType(swipeClass(g))].join();
  if(lastServeCheck?.key!==key){
    const tr=computeTraj(playerServe(g,()=>.5),true);
    lastServeCheck={key,risk:tr.outcome.fault};
  }
  return lastServeCheck.risk;
}

// ---------------------------------------------------------------- networking
function initRoom() {
  if (/nonet/.test(location.hash)) { setOnlineAvail(false); return; }   // debug: no room socket (keeps devtools bridges alone)
  const get = import('./netroom.js').then((m) => m.createRoomClient((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'));
  get.then((room) => {
    if (!room) { setOnlineAvail(false); return; }
    Net.room = room; setOnlineAvail(true); league.connect(room);
    room.onArena(onAdmission);
    room.onPeers((ch) => {
      for (const p of ch.peers) if (p.sameTab) Net.myPeer = p.peer;
      renderRoomList();
    }, () => setOnlineAvail(false));
    room.onConnection((c) => {
      // back after a long outage that switched online off: «Создать комнату» and «Войти» work again
      if (c && !Net.available) setOnlineAvail(true);
      if(c && Net.probing)requestAdmission();
      $('onlineSub').textContent = c ? 'Подключено' : 'Подключение…'; if (c) autoJoin();
    });
  }).catch(() => setOnlineAvail(false));
}

// ---------------------------------------------------------------- invite links
// ?room=CODE (a match) or ?t=ID (a tournament). In the installed game (or on a computer) the invite is opened at
// once. In a phone's browser tab it is handed to the installed game: the server keeps it for 5 minutes and the game,
// opened from the home screen, offers to join. (iOS never opens a home-screen web app from a link; Android opens it
// straight from messengers when the game is installed, and the manifest asks for links to focus the open game.)
function inviteOf(url) {
  try {
    const q = new URL(url, location.href).searchParams;
    const room = (q.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const t = (q.get('t') || '').toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 12);
    if (room.length === 4) return { room };
    if (t) return { t };
  } catch (e) { /* ignore */ }
  return null;
}
let urlInvite = inviteOf(location.href);
const startedFromInvite=!!urlInvite;
if (urlInvite) try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* ignore */ }
let pendingJoin = '', lastInviteKey = '', lastInviteAt = 0;
const inviteKey = (inv) => (inv.room ? 'r' + inv.room : 't' + inv.t);
function acceptInvite(inv) {
  const k = inviteKey(inv), now = Date.now();
  if (k === lastInviteKey && now - lastInviteAt < 8000) return;   // the same launch delivered twice
  lastInviteKey = k; lastInviteAt = now;
  if (inv.t) { const go = () => { if ($('loading') || nameGate.required || inGame) return setTimeout(go, 400); openTour(inv.t); }; go(); return; }
  pendingJoin = inv.room; autoJoin();
}
function autoJoin() {
  if (!pendingJoin) return;
  if ($('loading') || nameGate.required || inGame || !Net.room || !Net.available || (Net.room.connected && !Net.room.connected())) { setTimeout(autoJoin, 400); return; }
  const code = pendingJoin; pendingJoin = '';
  if (online) leaveOnline();
  show('online'); $('codeIn').value = code; joinRoom(code);
}
// a small dialog over everything; resolves with the id of the button pressed
function sheet({ title, big, text, buttons }) {
  return new Promise((res) => {
    const wrap = document.createElement('div'); wrap.className = 'pf-sheet'; wrap.setAttribute('role', 'dialog');
    const card = document.createElement('div'); card.className = 'pf-card';
    const h = document.createElement('div'); h.className = 'pf-kick'; h.textContent = title;
    card.append(h);
    if (big) { const b = document.createElement('div'); b.className = 'pf-big disp'; b.textContent = big; card.append(b); }
    const p = document.createElement('p'); p.textContent = text; card.append(p);
    for (const bt of buttons) {
      const b = document.createElement('button'); b.className = 'btn ' + (bt.primary ? 'btn-primary' : 'btn-secondary btn-quiet');
      const sp = document.createElement('span'); sp.textContent = bt.label; b.append(sp);
      b.addEventListener('click', async () => {
        if (bt.keep) { const t = await bt.keep(); if (t) sp.textContent = t; return; }
        wrap.remove(); res(bt.id);
      });
      card.append(b);
    }
    wrap.append(card); document.body.append(wrap);
  });
}
const isIOSDevice = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
async function handoffInvite(inv) {
  account.leaveInvite(inv);
  const what = inv.room ? 'в комнату ' + inv.room : 'в турнир';
  const choice = await sheet({
    title: 'Тебя зовут играть', big: inv.room || 'ТУРНИР',
    text: (isIOSDevice ? 'Игра установлена на экран «Домой»? Открой её оттуда — она сама предложит войти ' : 'Игра установлена на телефон? Открой её с главного экрана — она сама предложит войти ') + what + ' (5 минут).',
    buttons: [{ id: 'here', label: 'Играть в браузере', primary: true }, ...(inv.room ? [{ id: 'copy', label: 'Скопировать код', keep: async () => { try { await navigator.clipboard.writeText(inv.room); return 'Код скопирован'; } catch (e) { return 'Код: ' + inv.room; } } }] : [])],
  });
  if (choice === 'here') acceptInvite(inv);
}
let relayAt = 0;
async function checkRelayInvite() {
  if (!fullscreenState().standalone || Date.now() - relayAt < 3000) return;
  relayAt = Date.now();
  const r = await account.takeInvite();
  if (!r || (!r.room && !r.t)) return;
  const inv = r.room ? { room: r.room } : { t: r.t };
  const go = await sheet({ title: 'Тебя пригласили', big: inv.room || 'ТУРНИР', text: inv.room ? 'Войти в комнату ' + inv.room + '?' : 'Открыть турнир, в который тебя позвали?', buttons: [{ id: 'go', label: inv.room ? 'Войти' : 'Открыть', primary: true }, { id: 'no', label: 'Не сейчас' }] });
  if (go === 'go') { if (inGame && online) leaveOnline(); if (inGame) exitToMenu(); acceptInvite(inv); }
}
function setupInvites() {
  // an invite in this page's own address
  if (urlInvite) {
    const inv = urlInvite; urlInvite = null;
    if (!fullscreenState().standalone && matchMedia('(pointer: coarse)').matches && account.hasServer) handoffInvite(inv);
    else acceptInvite(inv);
  }
  // the installed game: a link opened while it is running (Android: launch_handler focus-existing)
  if ('launchQueue' in window && window.launchQueue && launchQueue.setConsumer) {
    launchQueue.setConsumer((p) => {
      const inv = p && p.targetURL && inviteOf(p.targetURL);
      if (!inv) return;
      if (inGame) sheet({ title: 'Новое приглашение', big: inv.room || 'ТУРНИР', text: 'Выйти из текущего матча и перейти?', buttons: [{ id: 'go', label: 'Перейти', primary: true }, { id: 'no', label: 'Остаться' }] })
        .then((c) => { if (c === 'go') { if (online) leaveOnline(); exitToMenu(); acceptInvite(inv); } });
      else acceptInvite(inv);
    });
  }
  // the installed game opened from the home screen after a link was tapped in the browser
  checkRelayInvite();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkRelayInvite(); });
}
function inviteLink() { return location.origin + location.pathname + '?room=' + Net.code; }

let onlineNoteHtml = '';
function setOnlineAvail(ok) {
  Net.available = ok;
  $('watchBtn').disabled = $('createRoom').disabled = $('joinBtn').disabled = !ok || !!league?.searching;
  $('findMatch').disabled=!ok && !league?.searching;
  if (ok && onlineNoteHtml) { $('onlineNote').innerHTML = onlineNoteHtml; onlineNoteHtml = ''; $('onlineSub').textContent = 'Подключено'; }   // our own static markup, kept from before
  if (!ok) {
    if (!onlineNoteHtml) onlineNoteHtml = $('onlineNote').innerHTML;
    $('onlineSub').textContent = 'Недоступно здесь';
    $('onlineNote').innerHTML = '';
    const n = $('onlineNote');
    n.append('Нет связи с сервером — онлайн сейчас недоступен. Можно играть с ботами; попробуй позже.');
  }
}

function genCode() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 4; i++) s += a[(Math.random() * a.length) | 0];
  return s;
}

let roomBusy = false;   // a second tap while joining must not open a second room
function cancelRoomWait(){
  if(Net.game && !Net.arena && !isHost && !Net.hostPeer)leaveOnline();
}
async function createRoom() {
  if (!Net.room || roomBusy) return;
  cancelRoomWait();
  roomBusy = true;
  try { await createRoomNow(); } finally { roomBusy = false; }
}
async function createRoomNow() {
  setStatus('online', 'Создаю комнату…');
  let gr, code;
  // a code somebody is already using (a rare collision) is never shared: take another one
  for (let i = 0; i < 4; i++) {
    code = genCode();
    try { gr = await Net.room.join('pf-' + code.toLowerCase()); } catch (e) { setStatus('online', e && e.code === 'limit_reached' ? 'Слишком много открытых комнат — перезапусти игру' : 'Не удалось создать комнату — проверь связь', true); return; }
    if (!gr.peers().some((p) => !p.isMe)) break;
    gr.leave().catch(() => {}); gr = null;
  }
  if (!gr) { setStatus('online', 'Не удалось создать комнату — попробуй ещё раз', true); return; }
  club.clearVote();Net.game = gr; Net.code = code; isHost = true; online = true; Net.peerC = {}; Net.peerU = {}; Net.seenHit = {};
  G = newMatchState(S.mode, S.len, PRO);
  G.slots[0] = { k: 'human', peer: Net.myPeer || 'host', n: myName() };
  mySlot = 0;
  Net.unsub = gr.onPeers(onGamePeers, () => leaveOnline('Связь с комнатой потеряна'));
  show('lobby'); renderLobby(); hostLobbyPresence(true);
  setStatus('online', '');
}

async function joinRoom(code) {
  if (roomBusy || Net.probing) return;
  cancelRoomWait();
  roomBusy = true;
  try { await joinRoomNow(code); } finally { roomBusy = false; }
}
async function joinRoomNow(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 4) { setStatus('online', 'Код — 4 символа', true); return; }
  if (!Net.room) return;
  setStatus('online', 'Подключаюсь к ' + code + '…');
  let gr;
  try { gr = await Net.room.join('pf-' + code.toLowerCase()); } catch (e) { setStatus('online', 'Не удалось подключиться — попробуй ещё раз', true); return; }
  if($('online').classList.contains('hidden') || league.searching || Net.starting){gr.leave();return}
  club.clearVote();Net.game = gr; Net.code = code; isHost = false; online = true; Net.hostPeer = null; G = null; mySlot = -1;
  fuego = 0; stats = null; lastRid = -1; lastMsgId = -1; Net.peerC = {}; Net.peerU = {}; Net.seenHit = {};   // nothing carries over from the last match
  clock.samples = []; Net.wantSeat = -1; Net.myHit = null;
  // A finished lobby can still have a cached presence on its creator's socket.
  // Obtain the room state from the server before displaying that old roster.
  Net.unsub = gr.onPeers(onGamePeers, () => leaveOnline('Связь с комнатой потеряна'));
  clearTimeout(Net.joinTimer);
  Net.joinTimer = setTimeout(() => { if (!Net.hostPeer) { leaveOnline(); show('online'); setStatus('online', 'Комната ' + code + ' не найдена', true); } }, 7000);
  requestAdmission();
}
function requestAdmission(){
  Net.probing=true;
  Net.room.arena('joinWarmup',{room:Net.game.name,n:myName(),r:prog.racket,h:prog.hero,cap:prog.cap,build:club.build});
}
function onAdmission(m){
  if(m.op!=='admission' || Net.arena || isHost || !Net.game || m.room!==Net.game.name)return;
  if(m.check)return requestAdmission();
  Net.probing=false;
  if(m.reason){
    leaveOnline();show('online');setStatus('online',m.reason,true);
    return;
  }
  onGamePeers({peers:Net.game.peers(),left:[]});
}

// ---------------------------------------------------------------- tournament matches
function playTourMatch(t,r,m) {
  if(!Net.room?.arena('tournament',{id:t.id,r,m,token:account.tok,kit:prog.racket,hero:prog.hero,cap:prog.cap,city:tourUI.city})){
    openTour(t.id);alertLike('Нет связи с сервером');return;
  }
  Net.tour={id:t.id};Net.starting=true;
  show('lobby');
  $('lobbyCode').textContent='ТУРНИР';$('lobbySub').textContent=t.name;$('teams').replaceChildren();
  for(const id of ['startBtn','shareBtn','lobbyLen'])$(id).classList.add('hidden');
  setStatus('lobby','Подключаюсь к матчу…');
}
function leaveTour(msg) {
  const id = Net.tour && Net.tour.id;
  leaveOnline();
  exitToMenu();
  if (id) openTour(id);
  if (msg) alertLike(msg);
}
function leaveOnline(msg) {
  if(Net.arena || Net.starting)Net.room?.arena('leave');
  Net.probing=false;Net.nextSeat=null;
  Net.spectator=false;Net.viewers=0;
  Net.arena='';Net.ranked=false;Net.myHit=null;Net.starting=false;
  clearTimeout(Net.joinTimer);
  if (Net.unsub) { try { Net.unsub(); } catch (e) { /* ignore */ } Net.unsub = null; }
  if (Net.game) { Net.game.leave().catch(() => {}); Net.game = null; }
  if (Net.room && isHost) Net.room.presence({ lobby: null }).catch(() => {});
  online = false; isHost = true; Net.hostPeer = null; Net.lastLobbyKey = ''; Net.tour = null;
  if (msg) { exitToMenu(); toastMenu(msg); }
}

function hostLobbyPresence(force) {
  if (!Net.room || !isHost || !online || (G && G.tour)) return;
  const humans = G.slots.filter((s) => s.k === 'human').length;
  const lobby = { c: Net.code, m: G.mode, n: myName(), k: humans, x: nSlots(), o: G.phase === 'lobby' && humans < nSlots() };
  const key = JSON.stringify(lobby);
  if (!force && key === Net.lastLobbyKey) return;
  Net.lastLobbyKey = key;
  Net.room.presence({ lobby }).catch(() => {});
}

function onGamePeers(ch) {
  if(Net.arena || Net.probing)return;
  const prevMe = Net.myPeer;
  for (const p of ch.peers) if (p.sameTab) Net.myPeer = p.peer;
  if (isHost) {
    // my seat follows my peer id (it changes if a reconnect could not resume the old one)
    if (G && Net.myPeer) G.slots.forEach((s) => { if (s.peer === 'host' || (prevMe && s.peer === prevMe)) s.peer = Net.myPeer; });
    for (const p of ch.peers) {
      if (p.isMe) continue;
      const c = p.presence && p.presence.c;
      if (c && typeof c === 'object') {
        // how late this player's messages reach us (their clock and ours are both the server's): sets how long a
        // finished rally waits for a hit of theirs that may still be on its way
        if (c !== Net.peerC[p.peer] && fin(c.ts) && netClock()) {
          const lat = clamp(hostNow() - c.ts, 0, 1.5), L = Net.lat || (Net.lat = {});
          L[p.peer] = L[p.peer] == null ? lat : lat > L[p.peer] ? L[p.peer] * 0.6 + lat * 0.4 : L[p.peer] * 0.97 + lat * 0.03;
        }
        Net.peerC[p.peer] = c;
      }
      Net.peerU[p.peer] = p.uid || '';
    }
    for (const p of ch.left) {
      delete Net.peerC[p.peer]; delete Net.peerU[p.peer]; if (Net.lat) delete Net.lat[p.peer];
      const i = G.slots.findIndex((s) => s.peer === p.peer);
      if (i >= 0) {
        G.slots[i] = { k: 'bot', peer: '', n: BOT_NAMES[(i * 2 + 3) % 8] };
        if (G.phase !== 'lobby') toast('', cleanName(p.presence && p.presence.c && p.presence.c.n) + ' вышел — его заменил бот', 'muted');
      }
    }
    hostSeats();
  } else {
    // once locked on a host, follow only that peer (another peer publishing host state must not take over)
    const isH = (p) => !p.isMe && p.presence && p.presence.h && p.presence.h.code === Net.code;
    const hp = Net.hostPeer ? ch.peers.find((p) => p.peer === Net.hostPeer && isH(p)) : ch.peers.find(isH);
    if (hp) {
      if (!Net.hostPeer) { Net.hostPeer = hp.peer; Net.lastFrame = -1; Net.lastHostPres = null; clearTimeout(Net.joinTimer); }
      if (hp.presence !== Net.lastHostPres) { Net.lastHostPres = hp.presence; Net.hostSeenAt = localNow(); applyHost(hp.presence.h); }
    } else if (Net.hostPeer && ch.left.some((p) => p.peer === Net.hostPeer)) {
      leaveOnline('Хост вышел из комнаты');
      return;
    }
    for (const p of ch.peers) {
      if (p.isMe || p.peer === Net.hostPeer) continue;
      const c = p.presence && p.presence.c;
      if (c && typeof c === 'object') {
        Net.peerC[p.peer] = c;
        if (G && G.phase !== 'lobby') {
          const i = G.slots.findIndex((s) => s.peer === p.peer);
          if (i >= 0 && i !== mySlot && players[i] && fin(c.x) && fin(c.z) && fin(c.ts)) pushSample(players[i], c.ts, c.x, c.z);
          peerHit(p.peer, c);
        }
      }
    }
  }
}

function guestSeat(peer,c) {
  return { k:'human',peer,n:cleanName(c.n),cap:c.cap===true,h:heroOk(c.h)?c.h:-1,
    r:typeof c.r==='string'?racketById(c.r).id:'' };
}
function hostSeats() {
  if (!G) return;
  // apply seat wishes & names
  for (const [peer, c] of Object.entries(Net.peerC)) {
    const cur = G.slots.findIndex((s) => s.peer === peer);
    if (cur >= 0) { G.slots[cur].n = cleanName(c.n); G.slots[cur].r = typeof c.r === 'string' ? racketById(c.r).id : ''; G.slots[cur].cap=c.cap===true; G.slots[cur].h = heroOk(c.h) ? c.h : -1; }
    if (G.phase !== 'lobby') continue;
    const w = c.w;
    if (Number.isInteger(w) && w >= 0 && w < nSlots() && w !== cur && G.slots[w].k === 'bot') {
      if (cur >= 0) G.slots[cur] = { k: 'bot', peer: '', n: BOT_NAMES[(cur * 2 + 1) % 8] };
      G.slots[w] = guestSeat(peer,c);
    } else if (cur < 0 && w === -1) {
      const free = G.slots.findIndex((s) => s.k === 'bot');
      if (free >= 0) G.slots[free] = guestSeat(peer,c);
    }
  }
  if (G.phase === 'lobby') renderLobby();
  hostLobbyPresence(false);
}

function remoteShot(slot, h) {
  if (!Array.isArray(h.p) || !Array.isArray(h.v) || h.p.length !== 3 || h.v.length !== 3 || ![...h.p, ...h.v, h.t0].every(fin)) return null;
  if (Math.hypot(...h.v) > 45) return null;
  return {
    s: h.s, st: ['kick','slice','flat'].includes(h.st) ? h.st : '', t0: h.t0, p: h.p, v: h.v, sp: fin(h.sp) ? clamp(h.sp, -9, 9) : 0, tp: fin(h.tp) ? clamp(h.tp, -4, 4) : 0, sd: fin(h.sd) ? Math.abs(h.sd | 0) % 100000 : 1, team: slotTeam(slot), by: slot,
    kind: SHOT_NAMES[h.kind] ? h.kind : 'drive', fx: h.fx === 'fire' || h.fx === 'por3' ? h.fx : '', sv: h.sv ? 1 : 0, bx: h.bx === 1 ? 1 : -1,
  };
}
// Client fast path: another player's hit arrives straight from that player (one server hop) instead of waiting
// for the host to accept it and re-broadcast. Applied provisionally; the host's state confirms or overrides it.
function peerHit(peer, c) {
  const h = c && c.hit;
  if (!G || isHost || !h || typeof h !== 'object' || !fin(h.s)) return;
  const key = h.s + ':' + h.t0;
  if (Net.seenHit[peer] === key) return;
  Net.seenHit[peer] = key;
  const slot = G.slots.findIndex((s) => s.peer === peer);
  if (slot < 0 || slot === mySlot || h.s !== G.seq + 1) return;
  const shot = remoteShot(slot, h); if (!shot) return;
  if (G.phase === 'serve') { if (slot !== G.srv || !shot.sv) return; }
  else if (G.phase === 'rally') { if (!traj || shot.sv || (traj.shot.sv && slot!==serveReceiver()) || !hittableIdx(traj, idxAt(traj, shot.t0), shot.team)) return; }
  else return;
  G.seq = shot.s; G.shot = shot; G.phase = 'rally';
  pendingLocal = { s: shot.s, at: localNow(), by: slot };
  setTraj(shot, true);
}

const arenaPlayout=new Playout();
// ---- remote players: timestamped snapshots, rendered a little in the past and interpolated ----
function pushSample(p, t, x, z) {
  if (!p || !fin(t) || !fin(x) || !fin(z)) return;
  const b = p.nb || (p.nb = []);
  const last = b[b.length - 1];
  if (last && t === last.t) return;
  const source=Net.arena?arenaPlayout:(p.playout??=new Playout());
  if(source.stamp==null || t>source.stamp){
    const pn=performance.now();
    const stalled=pn-(window.__pfLastFrame??pn)>(window.__pfHitchMs||90) || pn-(window.__pfStallAt??-1e9)<250;
    source.observe(t,pn/1000,netClock()?hostNow()-t:null,stalled);
  }
  if(last && t-last.t>.48){
    b.length=0;
    p.lastRt=p.ltx=p.ltz=p.dly=null;
    p.rx=p.rz=p.rvx=p.rvz=0;
  }
  // the new snapshot changes the curve near the point being drawn (a guess past the last snapshot, or the last
  // segment's end tangent): measure the step in position and speed it makes there and keep it as an offset that
  // eases out, so the drawn player never jumps or changes pace in a single frame
  // Appending a sample can only change the final tangent or extrapolation.
  const rt = p.lastRt, has = rt != null && b.length && !(t>last.t && b.length>1 && rt<=b[b.length-2].t) && sampleRemote(p, rt, _ra) && sampleRemote(p, rt - 0.02, _rb);
  if (!insertSnapshot(b,t,x,z)) return;
  if (has && sampleRemote(p, rt, _rc) && sampleRemote(p, rt - 0.02, _rd)) {
    const dx = _ra[0] - _rc[0], dz = _ra[1] - _rc[1];
    if (dx * dx + dz * dz < 2.25) {
      p.rx = (p.rx || 0) + dx; p.rz = (p.rz || 0) + dz;
      p.rvx = clamp((p.rvx || 0) + ((_ra[0] - _rb[0]) - (_rc[0] - _rd[0])) / 0.02, -8, 8); p.rvz = clamp((p.rvz || 0) + ((_ra[1] - _rb[1]) - (_rc[1] - _rd[1])) / 0.02, -8, 8);
    }
  }
}
const _ra = [0, 0], _rb = [0, 0], _rc = [0, 0], _rd = [0, 0];
const _rs = [0, 0];

function processClientHits() {
  for (const [peer, c] of Object.entries(Net.peerC)) {
    const slot = G.slots.findIndex((s) => s.peer === peer);
    if (slot < 0) continue;
    if (fin(c.x) && fin(c.z)) { players[slot].tx = clamp(c.x, -6, 6); players[slot].tz = clamp(c.z, -11, 11); if (fin(c.ts)) pushSample(players[slot], c.ts, players[slot].tx, players[slot].tz); }
    const h = c.hit;
    if (h && typeof h === 'object' && fin(h.s) && Net.seenHit[peer] !== h.s + ':' + h.t0) {
      Net.seenHit[peer] = h.s + ':' + h.t0;
      const shot = remoteShot(slot, h);
      if (shot) {
        let v = hitVerdict(shot);
        if (v === 'seq' && rewindHit(shot)) { netStats.rewind = (netStats.rewind || 0) + 1; noteRemoteHit('', hostNow() - shot.t0); continue; }
        noteRemoteHit(v, hostNow() - shot.t0);
        if (v === 'seq' && G.shot && window.__pf && (netStats.seqLog || (netStats.seqLog = [])).length < 80) netStats.seqLog.push({ s: shot.s, seq: G.seq, by: shot.by, took: G.shot.by, mate: slotTeam(G.shot.by) === shot.team, dt: Math.round((shot.t0 - G.shot.t0) * 1000) });
        if (!v) acceptHit(shot);
      }
    }
  }
}

// the line-up (names, rackets, heroes) rarely changes: it rides along only when it does, and once a second for
// anyone who just (re)joined; the 20 Hz frames carry just the live state
function voteStatus(){
  if(!isHost)return G.vote||{...normalizeRules(),city:G.city,count:0};
  return voteResult(G.slots.map((s,i)=>i===mySlot?club.vote:s.k==='human'?Net.peerC[s.peer]?.vote:null),G.city);
}
let serial = 0;
function packHost(now) {
  const b = players.map((p, i) => (G.slots[i].k === 'human' && G.slots[i].peer !== Net.myPeer ? 0 : [r2(p.x), r2(p.z)]));
  const sh = G.shot;
  const st = {
    tr: G.tour ? [G.tour.id, G.tour.r, G.tour.m] : 0,
    sl: G.slots.map((s, i) => [s.k === 'human' ? 1 : 0, s.peer, s.n, i === mySlot ? prog.racket : s.r || '', s.tu || '', i === mySlot ? prog.hero : heroOk(s.h) ? s.h : -1,i===mySlot?prog.cap:!!s.cap,s.k==='human'?(i===mySlot?club.build:cleanBuild(Net.peerC[s.peer]?.build)):null]),
  };
  // Each presence can replace a pending frame or be the first after reconnect.
  const h = {
    ...st, vote: G.phase==='lobby'?voteStatus():undefined,frame: ++serial, v: 1, city:G.city, code: Net.code, now: r3(now), mode: G.mode, len: G.len, diff: G.diff, pts: G.pts || 0,
    ph: G.phase, sc: [G.score.p[0], G.score.p[1], G.score.g[0], G.score.g[1], G.score.tb ? 1 : 0], srv: G.srv, f: G.faults, seq: G.seq, rid: G.rid, pa: r3(G.phaseAt),
    shot: sh ? { s: sh.s, t0: sh.t0, p: sh.p, v: sh.v, sp: sh.sp, tp: sh.tp, st: sh.st, sd: sh.sd, by: sh.by, kind: sh.kind, rules:sh.rules, fx: sh.fx, sv: sh.sv, bx: sh.bx } : null,
    m: G.msg, w: G.winner, b,
  };
  return h;
}

function serverFrame(m,peer){
  const h=m.h;
  const takingSeat=Net.spectator && Net.nextSeat!=null && !m.spectator;
  if(Net.arena!==m.id){
    if(replay.playing)endReplay();
    if(!m.spectator && !h.sl.some(s=>s[1]===peer))return;
    if(isHost)Net.room.presence({lobby:null},true);
    clearTimeout(Net.joinTimer);
    Net.align=true;
    Net.arena=m.id;Net.ranked=m.ranked;Net.code=h.code;Net.myPeer=peer;
    Net.lastFrame=-1;Net.myHit=null;Net.peerC={};Net.delay=0.1;
    online=true;isHost=false;lastRid=lastMsgId=-1;lastPhase='';
    stats=G=traj=pendingLocal=xpDoneFor=null;fuego=0;mySlot=-1;
  }
  Net.hostSeenAt=localNow();
  if(Number.isSafeInteger(h.frame) && h.frame<=Net.lastFrame)return;
  Net.probing=false;Net.spectator=!!m.spectator;
  Net.nextSeat=m.spectator && Number.isInteger(m.nextSeat)?m.nextSeat:null;
  if(takingSeat)Net.align=true;
  Net.viewers=m.viewers||0;
  Net.tour=m.tour||null;
  Net.captain=!m.spectator && !m.tour && !m.ranked && (h.captain ?? h.sl.find(s=>s[0])?.[1])===peer;
  Net.delta=m.changes?.[h.sl.findIndex(s=>s[1]===peer)];
  applyHost(h);
  if(takingSeat && mySlot>=0 && !paused)show(null);
  G.rev=h.rev||0;
  if(G && mySlot>=0){
    if(h.ph==='rally')movementSync.receive(h.ack?.[mySlot],players[mySlot],myTeam());
    if(fin(h.energy?.[mySlot]) && players[mySlot])players[mySlot].energy=h.energy[mySlot];
    G.seed=h.seed;
    if(!pendingLocal && !(players[mySlot]?.dive?.until>hostNow()) && fin(h.charge?.[mySlot]))fuego=clamp(h.charge[mySlot],0,1);
    if(G.phase==='over')$('rematchBtn').classList.toggle('hidden',!Net.captain);
  }
}

function applyHost(h) {
  if (!h || typeof h !== 'object' || h.v !== 1) return;
  if (Number.isSafeInteger(h.frame)) {
    if (h.frame <= Net.lastFrame) return;
    Net.lastFrame = h.frame;
  }
  if (h.rid !== lastRid || h.ph === 'lobby') { pendingLocal = null; Net.myHit = null; lostHit = null; }
  if (fin(h.now) && !netClock()) {
    clock.samples.push(h.now - Date.now() / 1000);
    if (clock.samples.length > 80) clock.samples.shift();
    clock.off = Math.max(...clock.samples) + 0.035;
  }
  const mode = h.mode === '2v2' ? '2v2' : '1v1';
  if (!G || G.mode !== mode) G = newMatchState(mode, 4, 1);
  G.city=validCity(h.city);
  G.warmup=!!h.warmup;G.competitive=!!h.competitive;
  G.rules=G.competitive?null:normalizeRules(h.rules);
  G.vote=h.vote?{...normalizeRules(h.vote),city:validCity(h.vote.city),count:clamp(h.vote.count|0,0,4)}:null;
  G.len = clamp(h.len | 0, 1, 9); G.diff = clamp(h.diff | 0, 0, 2); G.pts = clamp(h.pts | 0, 0, 64);
  if(Net.arena)G.tour=Net.tour;
  if (Array.isArray(h.sl) && h.sl.length === nSlots()) G.slots = h.sl.map((s) => ({ k: s[0] ? 'human' : 'bot', peer: String(s[1] || ''), n: cleanName(s[2], 'Бот'), r: typeof s[3] === 'string' ? racketById(s[3]).id : '', tu: typeof s[4] === 'string' ? s[4] : '', cap:s[6]===true,build:!G.competitive&&s[7]?cleanBuild(s[7]):null, h: heroOk(s[5]) ? s[5] : -1 }));
  if(Net.arena && pendingLocal && localNow()-pendingLocal.at>0.48 && h.seq<pendingLocal.s){
    pendingLocal=null;Net.myHit=null;G.shot=null;traj=null;feedback('НЕ ЗАСЧИТАН','bad');
  }
  const prevPhase = G.phase;
  G.phase = ['lobby', 'serve', 'rally', 'point', 'over'].includes(h.ph) ? h.ph : 'lobby';
  if (Array.isArray(h.sc)) G.score = { p: [h.sc[0] | 0, h.sc[1] | 0], g: [h.sc[2] | 0, h.sc[3] | 0], tb: !!h.sc[4] };
  G.srv = clamp(h.srv | 0, 0, nSlots() - 1); G.faults = h.f | 0; G.winner = fin(h.w) ? h.w : -1;
  // the host already called the point without my last hit (it came too late): drop it and say so
  if (pendingLocal && pendingLocal.by === mySlot && (h.ph === 'point' || h.ph === 'over') && (h.seq | 0) < pendingLocal.s && localNow() - pendingLocal.at > 0.15) {
    feedback('НЕ ЗАСЧИТАН', 'bad'); pendingLocal = null;
  }
  // a provisional hit (mine or a peer's) the host hasn't echoed yet keeps the rally going locally
  const prov = pendingLocal && pendingLocal.s > (h.seq | 0) && localNow() - pendingLocal.at < 1.2;
  G.seq = prov ? pendingLocal.s : h.seq | 0;
  if (prov && (G.phase === 'serve' || G.phase === 'rally')) G.phase = 'rally';
  if (fin(h.pa)) G.phaseAt = h.pa;
  mySlot = G.slots.findIndex((s) => s.k === 'human' && s.peer === Net.myPeer);
  if (G.phase === 'lobby') {
    if (!inGame && $('lobby').classList.contains('hidden')) show('lobby');
    renderLobby();
    return;
  }
  if (prevPhase === 'lobby' || !inGame) { enterGame(); if(!Net.arena || (h.rid===1 && h.ph==='serve' && h.pa>=h.now))matchIntro();else {introUntil=0;scene.skipIntro();} }
  else if (playersNeedRebuild()) rebuildKeep();
  if (h.rid !== lastRid) { lastRid = h.rid; G.rid = h.rid; onNewRally(); }
  // shot
  const sh = h.shot;
  if (sh && Array.isArray(sh.p) && Array.isArray(sh.v)) {
    if(Net.arena && !G.warmup && mySlot>=0)book.observe(sh);
    const cur = G.shot;
    if(Net.arena && pendingLocal && cur && cur.s===sh.s && cur.by===sh.by){
      G.shot=sh;setTraj(sh,false);pendingLocal=null;Net.myHit=null;
      const swing=players[sh.by]?.swing;
      if(swing && sh.contact){
        swing.contact=sh.contact;swing.side=sh.contact.side;
        swing.velocity=sh.v;swing.top=sh.tp;swing.cp=sh.p;
      }
    }
    if (pendingLocal && cur && cur.s === sh.s && cur.by === sh.by && cur.t0 === sh.t0) pendingLocal = null;
    if (pendingLocal && sh.s >= pendingLocal.s && !(sh.s === pendingLocal.s && sh.by === pendingLocal.by)) {
      // my swing lost: say so instead of the ball silently changing course
      // (told a moment later: the host may still give the ball back to me if my contact came first)
      if (sh.s === pendingLocal.s && pendingLocal.by === mySlot) lostHit = { s: sh.s, at: localNow(), mate: slotTeam(sh.by) === myTeam() };
      pendingLocal = null;
    }
    if (lostHit && sh.s === lostHit.s && sh.by === mySlot) lostHit = null;   // the host gave it back: my contact was first
    if (G.shot!==sh && (!cur || cur.s !== sh.s || cur.by !== sh.by || cur.t0 !== sh.t0)) {
      const keepLocal = pendingLocal && sh.s < pendingLocal.s && localNow() - pendingLocal.at < 1.2;
      if (!keepLocal) {
        const mine = pendingLocal && sh.s === pendingLocal.s && sh.by === pendingLocal.by;
        const shot = { ...sh, team: slotTeam(sh.by) };
        G.shot = shot;
        const replaced=Net.arena && cur && cur.s===sh.s && cur.by!==sh.by && h.rev>G.rev;
        if (!mine) setTraj(shot, !replaced); else if (!traj || traj.t0 !== shot.t0) setTraj(shot, false);
        pendingLocal = null;
      }
    }
  } else if (!sh && !pendingLocal) { G.shot = null; traj = null; }
  if(Net.align && h.b){
    h.b.forEach(([x,z],i)=>{
      if(players[i])Object.assign(players[i],{x,z,tx:x,tz:z});
    });
    Net.align=false;
  }
  // other players' positions
  if (Array.isArray(h.b)) h.b.forEach((q, i) => { if (Array.isArray(q) && players[i] && i !== mySlot && fin(q[0]) && fin(q[1])) { players[i].tx = q[0]; players[i].tz = q[1]; if (fin(h.now)) pushSample(players[i], h.now, q[0], q[1]); } });
  for (let i = 0; i < nSlots(); i++) {
    const s = G.slots[i]; if (i === mySlot || s.k !== 'human' || !players[i]) continue;
    const c = Net.peerC[s.peer]; if (c && fin(c.x) && fin(c.z)) { players[i].tx = c.x; players[i].tz = c.z; if (fin(c.ts)) pushSample(players[i], c.ts, c.x, c.z); }
  }
  if (h.m && h.m.id !== lastMsgId) { lastMsgId = h.m.id; G.msg = { id: h.m.id, a: String(h.m.a || '').slice(0, 20), b: String(h.m.b || '').slice(0, 60), w: h.m.w, k: h.m.k, p3: h.m.p3 ? 1 : 0 }; onMsg(G.msg); }
}

let lostHit = null;
function tellLostHit() {
  if (lostHit && localNow() - lostHit.at > 0.4) { feedback(lostHit.mate ? 'ПАРТНЁР ПЕРВЫМ' : 'НЕ ЗАСЧИТАН', 'bad'); lostHit = null; }
}
function sendClient(force) {
  if ((!Net.game && !Net.arena) || isHost) return;
  const t = localNow();
  if (!force && t - Net.lastSend < 0.05) return;
  Net.lastSend = t;
  const p = mySlot >= 0 && players[mySlot];
  const c = { cap:prog.cap, n: myName(), w: Net.wantSeat ?? -1, ts: r3(hostNow()), r: prog.racket, h: prog.hero };
  if (p) { c.x = r2(p.x); c.z = r2(p.z); }
  if(Net.arena){
    if(p){
      const hit=force?Net.myHit?.intent:undefined;
      const sent=Net.room.arena('input',{id:Net.arena,rid:G.rid,ts:c.ts,x:c.x,z:c.z,hit:hit?{...hit,prevRev:G.rev||0}:undefined});
      if(sent)movementSync.sent(c.ts,p);
    }
    return;
  }
  if(G?.phase==='lobby'){c.build=club.build;c.vote=club.vote;}
  if (Net.myHit && G && Net.myHit.s > G.seq - 1) {
    const h = Net.myHit;
    c.hit = { s: h.s, t0: h.t0, p: h.p, v: h.v, sp: h.sp, tp: h.tp, st: h.st, sd: h.sd, kind: h.kind, fx: h.fx, sv: h.sv, bx: h.bx };
  }
  Net.game.presence({ c }, !!force).catch(() => {});
}

function sendHost(now, force) {
  if (!Net.game || !isHost) return;
  const t = localNow();
  if (!force && t - Net.lastSend < 0.05) return;
  Net.lastSend = t;
  Net.game.presence({ h: packHost(now) }, !!force).catch(() => {});
}

// ---------------------------------------------------------------- UI
const screens = ['profile','setup','career','preview','locker', 'menu', 'howto', 'online', 'lobby', 'results', 'pause', 'settings', 'news', 'nameGate', 'tours', 'tcreate', 'tour'];
let settingsFrom = 'menu';
function show(id) {
  review.close();
  if(id!=='online' && id!=='lobby')cancelRoomWait();
  if(Net.starting && !Net.arena && !Net.tour && id!=='online'){
    Net.starting=false;Net.room?.arena('leave');
  }
  if(id!=='lobby' && id!=='setup')club?.close();
  if(id==='menu')scene?.setConditions(null);
  if(id!=='preview' && studio?.active)studio.close();
  if(id==='profile'){
    review.history();
    const record=store.get('history',{});
    $('localName').textContent=myName()+' · '+prog.xp+' XP';
    $('personal').replaceChildren(...[['Матчи',record.games],['Победы',record.wins],['Рекорд, км/ч',record.kmh]].map(([label,value])=>{
      const row=document.createElement('div'),b=document.createElement('b'),k=document.createElement('small');
      b.textContent=value||0;k.textContent=label;row.append(b,k);return row;
    }));
  }
  if(id!=='online')league?.cancel();
  if(id==='online'||id==='profile')league?.board();
  if (id === 'menu' && nameGate.required) { openNameGate(true); return false; }   // a name comes before anything else
  const opening = !!id && !!$(id) && $(id).classList.contains('hidden');
  for (const s of screens) $(s).classList.toggle('hidden', s !== id);
  const game = id === null || id === 'pause' || (id === 'settings' && inGame);
  $('hud').classList.toggle('hidden', !inGame);
  $('touch').classList.toggle('hidden', !inGame || id !== null || Net.spectator);
  $('joy').hidden = !inGame || id !== null || !!Net.spectator;
  $('hud').classList.toggle('lefty', S.lefty);
  $('meter').classList.toggle('hidden',!!Net.spectator || !!G?.competitive);
  setPlaying(inGame && (id === null || id === 'pause'));
  sound.setMode(inGame && (id === null || id === 'pause' || id === 'settings') ? 'game' : 'menu');
  if (id === 'settings') $('adminLink').classList.toggle('hidden', !account.owner || !account.hasServer);   // the owner's back office
  if (id === 'online') { renderRoomList(); if (!roomBusy && !Net.game) setStatus('online', ''); }
  if (opening) { $(id).scrollTop = 0; const inner = $(id).querySelector('.screen-inner'); if (inner) inner.scrollTop = 0; }   // a screen opens at its top (not where it was left)
  if (id === 'menu') { renderRkChip(); renderNameChip(); }
  return game;
}
function myName() { return cleanName(account.name || S.name, 'Игрок'); }
function setStatus(where, text, err) { const el = $(where === 'online' ? 'onlineStatus' : where === 'lobby' ? 'lobbyStatus' : 'resStatus'); el.textContent = text; el.classList.toggle('err', !!err); }
function toastMenu(msg) { show('menu'); setTimeout(() => alertLike(msg), 30); }
function alertLike(msg) { const t = $('toast'); t.textContent = ''; const el = document.createElement('div'); el.className = 'glass'; el.style.cssText = 'display:inline-block;padding:10px 16px;border-radius:14px;font-weight:700;pointer-events:none;position:fixed;left:50%;top:calc(var(--sat) + 12px);transform:translateX(-50%);z-index:50'; el.textContent = msg; document.body.appendChild(el); setTimeout(() => el.remove(), 2600); }

// Russian plural: 1 очко, 2 очка, 5 очков
const plural = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);
const doPts = (n) => 'до ' + n + ' ' + plural(n, 'очка', 'очков', 'очков');   // genitive after «до»: до 21 очка, до 16 очков
function seg(id, val, cb) {
  const el = $(id);
  const set = (v) => el.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  set(val);
  el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; set(b.dataset.v); cb(b.dataset.v); });
  return set;
}

let toastTimer = 0, chipTimer = 0, hintText = '';
function toast(big, small, style, isPop) {
  const t = $('toast'); t.textContent = '';
  if (big) {
    const b = document.createElement('div');
    b.className = 'big disp skew ' + (style === 'fuego' ? 'fuego-text' : '') + (isPop !== false ? ' pop' : '');
    if (style === 'cyan') b.style.color = 'var(--cyan)';
    if (style === 'muted') b.style.color = 'var(--muted)';
    b.textContent = big; t.appendChild(b);
  }
  if (small) {
    const s = document.createElement('div'); s.className = 'small glass'; s.textContent = small;
    if (style === 'cyan') s.style.color = 'var(--cyan)';
    t.appendChild(document.createElement('br')); t.appendChild(s);
  }
  t.classList.remove('out');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.classList.add('out'); toastTimer = setTimeout(() => { t.textContent = ''; t.classList.remove('out'); }, 200); }, 1400);
}
let fbTimer = 0;
function feedback(text, kind) {
  const el = $('feedback'); el.textContent = text; el.className = 'fb ' + kind;
  void el.offsetWidth; el.classList.add('show');
  clearTimeout(fbTimer); fbTimer = setTimeout(() => el.classList.remove('show'), 650);
}
function showChip(text) { const c = $('shotchip'); c.textContent = text; c.style.opacity = 1; clearTimeout(chipTimer); chipTimer = setTimeout(() => (c.style.opacity = 0), 900); }
function setHint(text, strong) { if (text === hintText) return; hintText = text; const h = $('hint'); h.textContent = text; h.style.color = strong ? 'var(--gold)' : ''; h.style.fontWeight = strong ? '700' : ''; }
function flash() { const f = $('flash'); f.style.transition = 'none'; f.style.opacity = 1; requestAnimationFrame(() => { f.style.transition = 'opacity .35s'; f.style.opacity = 0; }); }

function onMsg(m) {
  if (!m) return;
  if(!G.practice && !G.warmup)book.settle(m,mySlot,G.mode==='2v2'?2:1);
  const mine = mySlot >= 0 && m.w === myTeam();
  if(m.k==='forfeit'){sound.score(mine);return}
  if (m.k === 'fault') { toast(m.a, m.b, 'cyan'); return; }   // FALTA or LET
  if (m.k === 'practice') { toast(m.a, m.b, m.w === myTeam() ? 'fuego' : 'cyan'); return; }
  if (m.w >= 0 && stats && G.shot && G.shot.by === mySlot) { if (m.w === myTeam()) stats.winners++; else stats.errors++; }
  if (m.w >= 0) {
    if(mine && G.mode==='2v2' && !G.warmup && chemistry.meter>=.99){
      club.celebrate('Кураж · '+({clap:'Браво!',fire:'Огонь!',vamos:'Vamos!'})[club.build.cheer]);
      for(const i of [mySlot,mySlot^1]){
        const p=players[i];if(!p)continue;
        p.celebrating=hostNow()+1.2;p.cheer=club.build.cheer;
        scene.sparks([p.x,1.8,p.z],{fire:0xff6935,clap:0x50e7fc,vamos:0xffad39}[p.cheer],12,3,.8,false);
      }
      chemistry.meter=0;
    }
    if (m.w === myTeam()) buzz([20, 40, 20]);
    moodTeam = m.w; moodUntil = hostNow() + 1.2;
    if (stats) { if (mine) stats.won++; }
    if (mine && !G.competitive) fuego = Math.min(1, fuego + 0.12 * (1 + 0.12 * (myRk().fue || 0)));
    const style = mySlot < 0 ? (m.w === 0 ? 'fuego' : 'cyan') : mine ? 'fuego' : 'cyan';
    let big = m.a;
    if (m.k === 'point' && mySlot >= 0) big = mine ? 'ОЧКО!' : 'МИНУС';
    if (m.k === 'game' && mySlot >= 0) big = mine ? 'ГЕЙМ!' : 'ГЕЙМ ИМ';
    toast(big, m.b, style);
    scene.cheer(m.k==='point'?0.74:1.15);
    sound.score(mine);
    sound.play('cheer', m.k === 'point' ? 0.45 : 0.85, 1);
    if (m.k === 'por3' || m.p3) { scene.shake(0.3); flash(); }
  }
}

const txtCache = new Map();
let lastFz = '';
function setText(id, v) { v = String(v); if (txtCache.get(id) === v) return; txtCache.set(id, v); $(id).textContent = v; }
// Preserve both partners on narrow scoreboards. Rebuild the text only
// when a seat changes, even when the network replaces the slot array.
function scoreNames(t,first,second=''){
  const id='tn'+t,node=$(id);
  if(!second){
    if(node.classList.contains('partners')){node.classList.remove('partners','long');node.removeAttribute('title')}
    setText(id,first||TEAM_NAMES[t]);return;
  }
  if(node.classList.contains('partners') && node.dataset.a===first && node.dataset.b===second)return;
  node.dataset.a=first;node.dataset.b=second;
  node.classList.add('partners');node.classList.toggle('long',first.length+second.length>14);
  node.title=first+' / '+second;
  const name=v=>{
    const span=document.createElement('span'),chars=Array.from(v);
    span.textContent=chars.length>11?chars.slice(0,7).join('')+'…'+chars.slice(-2).join(''):v;
    return span;
  };
  node.replaceChildren(name(first),' / ',name(second));
  txtCache.delete(id);
}
function hud(now) {
  const sc = G.score;
  club.tick(G,mySlot,mySlot>=0&&G.slots[mySlot^1]?.k==='bot',S.lefty,chemistry,Net.captain,traj);
  if (G.practice) {
    scoreNames(0, 'Отбито'); setText('g0', ''); setText('p0', stats ? stats.hits : 0);
    scoreNames(1, 'PERFECT'); setText('g1', ''); setText('p1', stats ? stats.perfect : 0);
    $('oro').classList.add('hidden');
  } else for (const t of [0, 1]) {
    if(G.mode==='2v2')scoreNames(t,G.slots[t*2].n||TEAM_NAMES[t],G.slots[t*2+1].n);
    else scoreNames(t,G.slots[t].n);
    setText('g' + t, G.pts ? '' : sc.g[t]);
    setText('p' + t, G.pts || sc.tb ? sc.p[t] : PTS[sc.p[t]] || '0');
    $('sv' + t).classList.toggle('on', slotTeam(G.srv) === t);
  }
  const badge = G.warmup?'РАЗМИНКА':G.pts ? (G.practice ? '' : 'ДО ' + G.pts + ' · ОСТАЛОСЬ ' + Math.max(0, G.pts - sc.p[0] - sc.p[1])) : sc.tb ? 'ТАЙ-БРЕЙК' : sc.p[0] === 3 && sc.p[1] === 3 ? 'PUNTO DE ORO' : '';
  if (badge) setText('oro', badge);
  $('oro').classList.toggle('hidden', !badge);
  const fz = fuego.toFixed(2);
  if (fz !== lastFz) {   // the meter only changes on hits: don't restyle it every frame
    lastFz = fz;
    $('meterArc').setAttribute('stroke-dashoffset', (276.5 * (1 - fz)).toFixed(1));
    $('meter').style.setProperty('--fz', fz);
  }
  $('meter').classList.toggle('full', fuego >= 1);
  const ready=mySlot>=0 && !!canDive(G,mySlot,myTeam(),fuego);
  $('meter').classList.toggle('dive',ready);
  setText('meterLb',ready?'РЫВОК':fuego>=1?'FUEGO ГОТОВ':'FUEGO');
  setText('netstat', online ? (Net.arena && localNow()-Net.hostSeenAt>1.5?'Восстанавливаем связь':(Net.spectator?'Зритель · ':'')+Net.code+(Net.viewers?' · Зрителей '+Net.viewers:'')) + (Net.room && Net.room.rtt && Net.room.rtt() ? ' · ' + Math.round(Net.room.rtt()) + ' мс' : '') : '');
  // hint
  if(Net.spectator)setHint(Net.nextSeat!=null?'После розыгрыша займёшь место бота · '+G.slots[Net.nextSeat].n:'',false);
  else if(shownServe && G.phase==='serve' && G.srv===mySlot){
    const type=serveType(swipeClass(shownServe));
    const label=type==='kick'?'Кручёная':type==='slice'?'Резаная':'Плоская';
    const timer=Net.arena && now-G.phaseAt>8?' · '+Math.max(0,Math.ceil(14+G.phaseAt-now))+' с':'';
    const note=fenceWarning?'Риск боковой решётки':label;
    setHint(note+' · Сила '+Math.round(shownServe.power*100)+'%'+timer,fenceWarning);
  }
  else if (Net.arena && G.phase==='serve' && G.srv===mySlot && now-G.phaseAt>8) setHint('Подача · '+Math.max(0,Math.ceil(14+G.phaseAt-now))+' с',false);
  else if (G.phase === 'serve' && G.srv === mySlot) setHint((G.faults ? 'Вторая подача' : 'Подача') + ' · Быстрее замах — сильнее удар', false);
  else if (G.phase === 'serve') setHint('Подаёт ' + G.slots[G.srv].n, false);
  else if (G.phase === 'rally' && dragSwipe && Math.hypot(dragSwipe.dx, dragSwipe.dy) > 18) setHint(swipePreview(dragSwipe), true);
  else if (G.phase === 'rally' && swipe) setHint('Готов: ' + swipePreview(swipe), true);
  else if (G.phase === 'rally') setHint(swipeNow ? 'СВАЙП!' : fuego >= 1 && lastTiming && lastTiming.by > 1.75 ? 'FUEGO! Смэш над головой = POR 3' : '', swipeNow);
  else setHint('', false);
}

let lastLobbyRender = '';
let warmTimer;
function scheduleWarmup(ballot,humans){
  clearInterval(warmTimer);
  if(!online || G.phase!=='lobby' || G.mode!=='2v2' || G.tour || ballot.count!==4 || humans!==4)return;
  const room=G,deadline=performance.now()+6000;
  const countdown=()=>{
    if(!online || G!==room || G.phase!=='lobby' || Net.hostStale || voteStatus().count!==4){
      clearInterval(warmTimer);return;
    }
    const seconds=Math.ceil((deadline-performance.now())/1000);
    if(seconds>0){
      setStatus('lobby',describe(ballot)+' · Разминка через '+seconds+' с');
    }else{
      clearInterval(warmTimer);
      if(isHost){G.len=S.len;hostStart(true)}
      else setStatus('lobby','Выходим на разминку…');
    }
  };
  warmTimer=setInterval(countdown,240);countdown();
}
function renderLobby() {
  if (!G) return;
  const ballot=voteStatus();
  const key = JSON.stringify([ballot,G.slots, mySlot, isHost, G.len, Net.code, G.mode, !!G.tour, !!Net.hostStale]);
  if (key === lastLobbyRender) return;
  lastLobbyRender = key;
  const T = G.tour;
  club.lobby(isHost,!!T);
  $('lobbyCode').textContent = T ? 'ТУРНИР' : Net.code || '----';
  // the court: team 1 on the far half, team 2 on the near half, the same in portrait and landscape
  const court = $('teams'); court.textContent = '';
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  court.append(mk('i', 'ln s1'), mk('i', 'ln s2'), mk('i', 'ln c'), mk('i', 'net'), mk('div', 'tlab t0', TEAM_NAMES[0]), mk('div', 'tlab t1', TEAM_NAMES[1]));
  const ICON = { human: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', bot: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9.5 16.5h5"/>', wait: '<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9"/>' };
  for (const t of [0, 1]) {
    const ss = teamSlots(t);
    ss.forEach((s, k) => {
      const slot = G.slots[s];
      const pos = mk('div', 'seatpos');
      pos.style.setProperty('--tc', t === 0 ? 'var(--orange)' : 'var(--cyan)');
      pos.style.setProperty('--u', t === 0 ? 0.27 : 0.73);
      pos.style.setProperty('--v', ss.length === 1 ? 0.5 : k === 0 ? 0.27 : 0.73);
      const human = slot.k === 'human';
      const tok = mk(human || !T ? 'button' : 'div', 'tok' + (human ? '' : ' free') + (s === mySlot ? ' me' : ''));
      tok.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + (human ? ICON.human : T && !T.bots[s] ? ICON.wait : ICON.bot) + '</svg>';
      if (human) {
        tok.setAttribute('aria-label', slot.n);
        const host = slot.peer === (isHost ? Net.myPeer : Net.hostPeer);
        if (s === mySlot) tok.append(mk('span', 'tag you', 'ТЫ'));
        else if (host) tok.append(mk('span', 'tag host', 'ХОСТ'));
        pos.append(tok, mk('div', 'nm', slot.n));
      } else if (T) {
        pos.append(tok, mk('div', 'nm muted', slot.n), mk('div', 'wait', T.bots[s] ? 'бот Про' : 'ждём · иначе бот Про'));
      } else {
        tok.setAttribute('aria-label', 'Сесть на место бота «Про» ' + slot.n);
        tok.addEventListener('click', () => sitAt(s));
        const sit = mk('button', 'sitb', 'Сесть'); sit.addEventListener('click', () => sitAt(s));
        pos.append(tok, mk('div', 'nm muted', 'Про · ' + slot.n), sit);
      }
      court.append(pos);
    });
  }
  const humans = G.slots.filter((s) => s.k === 'human').length;
  if (T) {
    const waiting = T.bots.filter((b, i) => !b && G.slots[i].k !== 'human').length;
    $('lobbySub').textContent = T.name + ' · раунд ' + (T.r + 1) + ' · ' + doPts(T.pts);
    $('startBtn').classList.toggle('hidden', !isHost);
    $('shareBtn').classList.add('hidden'); $('lobbyLen').classList.add('hidden');
    setStatus('lobby', waiting ? (isHost ? 'Ждём игроков: ' + waiting + '. Можно начать сразу — за них сыграют боты' : 'Ждём игроков: ' + waiting) : 'Все на месте — начинаем!');
    return;
  }
  $('lobbySub').textContent = isHost ? `Позови друзей — пусть введут код · ${humans}/${nSlots()} · ${G.mode === '2v2' ? '2 на 2' : '1 на 1'}` : 'Ждём, пока хост начнёт матч';
  $('startBtn').classList.toggle('hidden', !isHost);
  $('shareBtn').classList.toggle('hidden', !Net.code);
  $('lobbyLen').classList.toggle('hidden', !isHost);
  if(ballot.count && !Net.hostStale)setStatus('lobby',cities[ballot.city].name+' · '+describe(ballot)+' · '+ballot.count+'/'+humans);
  else if (!isHost && Net.hostStale) setStatus('lobby', HOST_AWAY, true);
  else if(isHost)setStatus('lobby',humans<nSlots()?'Свободные места займут боты «Про»':'Все игроки на месте');
  else setStatus('lobby',mySlot>=0?'Ты в составе. До '+G.len+' геймов':'Выбери место');
  scheduleWarmup(ballot,humans);
}

// The host's phone runs the room: while its game is in the background (a phone puts the page to sleep) nothing in
// the lobby moves. Its state arrives several times a second, so a few quiet seconds mean exactly that — say so.
function guestLobbyWatch() {
  const stale = !!Net.hostSeenAt && localNow() - Net.hostSeenAt > 4;
  if (stale !== !!Net.hostStale) { Net.hostStale = stale; lastLobbyRender = ''; renderLobby(); }
}
const HOST_AWAY = 'Хост не на связи — похоже, у него свёрнута игра. Попроси открыть её: место займётся само';

function sitAt(s) {
  if (isHost) {
    if (G.slots[s].k !== 'bot') return;
    const cur = mySlot;
    G.slots[s] = { k: 'human', peer: Net.myPeer || 'host', n: myName() };
    if (cur >= 0 && cur !== s) G.slots[cur] = { k: 'bot', peer: '', n: BOT_NAMES[(cur * 2 + 5) % 8] };
    mySlot = s; renderLobby(); hostLobbyPresence(false);
  } else { Net.wantSeat = s; sendClient(true); if (Net.hostStale) toast('', HOST_AWAY, 'muted'); }
}

function renderRoomList() {
  const box = $('rooms');
  if (!Net.room) return;
  const list = Net.room.peers().filter((p) => !p.isMe && p.presence && p.presence.lobby && p.presence.lobby.o);
  box.textContent = '';
  if (!list.length) { const n = document.createElement('div'); n.className = 'note'; n.textContent = 'Пока пусто — создай свою.'; box.appendChild(n); return; }
  for (const p of list.slice(0, 12)) {
    const l = p.presence.lobby;
    const code = String(l.c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (code.length !== 4) continue;
    const row = document.createElement('div'); row.className = 'room glass';
    const info = document.createElement('div');
    const t = document.createElement('div'); t.className = 't'; t.textContent = cleanName(l.n, 'Хост') + ' · ' + code;
    const s = document.createElement('div'); s.className = 's'; s.textContent = (l.m === '2v2' ? '2 на 2' : '1 на 1') + ' · ' + (l.k | 0) + '/' + (l.x | 0) + ' игроков';
    info.append(t, s);
    const b = document.createElement('button'); b.textContent = 'Войти'; b.addEventListener('click', () => joinRoom(code));
    row.append(info, b); box.appendChild(row);
  }
}

function newStats() { return { perfect: 0, por3: 0, por3try: 0, won: 0, maxRally: 0, curRally: 0, winners: 0, errors: 0, maxKmh: 0, hits: 0, aces: 0, serveKmh: 0, bajadas: 0, kinds: {} }; }

function matchIntro() {
  scene.intro(2.6); introUntil = localNow() + 2.6;
  if (isHost && G) G.phaseAt = hostNow() + 1.6;
  const names = [0, 1].map((t) => teamSlots(t).map((s) => G.slots[s].n).join(' / '));
  if (!G.practice) toast(names[0] + '  —  ' + names[1], G.pts ? (G.tour ? 'турнир · ' : '') + doPts(G.pts) + ' · каждый подаёт 2 очка подряд' : 'до ' + G.len + ' геймов · punto de oro при 40:40', 'fuego');
  else toast('ТРЕНИРОВКА', 'пушка подаёт — отбивай', 'cyan');
}

let introUntil = 0;
// tap during the fly-over: skip straight to play
function skipIntro() {
  if (localNow() > introUntil) return false;
  introUntil = 0; scene.skipIntro();
  if ((isHost || Net.arena) && G && G.phase === 'serve' && G.phaseAt > hostNow()) G.phaseAt = hostNow();
  return true;
}

let swipeHelpT = 0;
function enterGame() {
  if(studio?.active)studio.close();
  scene.setVenue(G.city);
  scene.setConditions(G.rules||null);
  replay.reset();chemistry.reset();arenaPlayout.reset();book.reset();G.recordedBook=null;
  inGame = true; paused = false; frameClock.resetSimulation(performance.now());
  if (!stats) stats = newStats(); perfStreak = 0;
  buildPlayers();
  scene.setView(myTeam());
  lastPhase = '';
  show(null);
  $('swipehelp').style.display = Net.spectator || online && store.get('gesturesSeen',false) ? 'none' : '';
  if(online)store.set('gesturesSeen',true);
  $('swipehelp').classList.remove('gone');
  clearTimeout(swipeHelpT);   // a quick rematch must not hide the fresh card early
  swipeHelpT = setTimeout(() => $('swipehelp').classList.add('gone'), 9000);   // fades out once the player has had a look
}

function startPractice() {
  online = false; isHost = true; Net.code = '';
  G = newMatchState('1v1', 99, 1);
  G.practice = true;
  G.slots[0] = { k: 'human', peer: 'me', n: myName() };
  G.slots[1] = { k: 'bot', peer: '', n: 'Пушка' };
  mySlot = 0; fuego = 0; stats = null; lastRid = -1; lastMsgId = -1;
  startMatch();
  enterGame();
  matchIntro(); coachStart();
}

// ---------------------------------------------------------------- coach (first match)
let coach = null;
function coachShow(text) { const c = $('coach'); c.textContent = text; c.classList.remove('hidden'); }
function coachHide() { $('coach').classList.add('hidden'); }
function coachStart() { if (S.tut || mySlot < 0) return; coach = { step: 'pre', t: localNow() }; coachHide(); }   // shown after the match intro
function coachEvent(e) {
  if (!coach) return;
  if (e === 'hit' && (coach.step === 'swipe' || coach.step === 'move')) { coach.step = 'kinds'; coach.t = localNow(); coachShow('Отлично! Вверх и задержи палец — свеча, вниз — резаный, короткий — укороченный. Над головой: вверх — смэш, вниз — бандеха'); }
}
function coachTick(now) {
  if (!coach) return;
  const t = localNow() - coach.t;
  if(G.phase==='serve' && G.srv===mySlot){coachHide();return;}
  if (coach.step === 'pre') { if (localNow() >= introUntil) { coach.step = 'move'; coach.t = localNow(); coachShow('Джойстик внизу ' + (S.lefty ? 'справа' : 'слева') + ' — бег. Сдвинь кружок в нужную сторону'); } }
  else if (coach.step === 'move' && (joy.active || t > 5)) { coach.step = 'wait'; coach.t = localNow(); coachHide(); }
  else if (coach.step === 'wait' && G.phase === 'rally' && ballComing(myTeam(), now)) { coach.step = 'swipe'; coach.t = localNow(); coachShow('Свайп снизу вверх ' + (S.lefty ? 'слева' : 'справа') + ' — удар. Попади, когда кольцо у ног станет золотым'); }
  else if (coach.step === 'swipe' && t > 7) coachHide();
  else if (coach.step === 'kinds' && t > 4.5) { coachHide(); coach = null; S.tut = true; store.set('tut1', true); }
}

function startOffline(stage) {
  online = false; isHost = true; Net.code = '';
  const fixture=stops[stage];
  G = fixture?newMatchState(fixture.mode,2,fixture.diff):newMatchState(S.mode, S.len, S.diff);
  G.rules=fixture?null:club.rules;
  if(fixture){G.stage=stage;G.pts=fixture.pts;G.city=fixture.city;
    const opponent=G.slots[teamSlots(1)[0]];
    opponent.h=tourOpponent(stage,prog.hero);
    opponent.n=HEROES[opponent.h].n;
  }
  G.slots[0] = { k: 'human', peer: 'me', n: myName(),build:fixture?null:club.build };
  mySlot = 0; fuego = 0; stats = null; lastRid = -1; lastMsgId = -1;
  startMatch();
  enterGame();
  matchIntro(); coachStart();
}

function hostStart(warmup=false) {
  if (!isHost || !G) return;
  if(online)G.diff=PRO;
  if(online && !G.tour){
    clearInterval(warmTimer);
    if(G.phase!=='lobby')return;
    const {sl,len,diff,vote}=packHost(hostNow());
    if(!Net.room.arena('start',{room:Net.game.name,sl,len,city:vote.city,diff,vote:club.vote,rules:normalizeRules(vote),warmup:warmup===true}))setStatus('lobby','Нет связи с сервером',true);
    return;
  }
  fuego = 0; stats = null; lastRid = -1; lastMsgId = -1;
  startMatch();
  enterGame();
  matchIntro();
  hostLobbyPresence(true);
  sendHost(hostNow(), true);
}

// what this player is doing, for the owner's back office (no names or scores: just the activity)
function reportStatus() {
  if (!Net.room || !Net.room.status) return;
  const s = document.hidden ? 'away' : inGame && G ? (online ? (G.tour ? 'tour' : 'online') : G.practice ? 'practice' : 'bots') : online || Net.game ? 'lobby' : 'menu';
  Net.room.status(s, account.tok || '');
}
setInterval(reportStatus, 1000);
document.addEventListener('visibilitychange', reportStatus);
function exitToMenu() {
  clearInput();
  if(replay.playing)endReplay();
  replay.reset();
  inGame = false; paused = false; G = null; traj = null; coach = null; coachHide();
  players.forEach((p) => scene.removePlayer(p.mesh)); players = [];
  scene.setServeBox(null);scene.setAim(null);scene.setBall([0, 0, 0], false); scene.setLanding(null); scene.setTiming(null); scene.setPower(null);
  show('menu');
  updater.resume();
}

// ---------------------------------------------------------------- player name
// The first time (or when the server says the old name is taken) the player picks a unique name. Typing is checked
// live: shape and profanity on the device, availability on the server. The owner's name asks for the owner key.
const nameGate = { required: false, seq: 0, timer: 0, lastErr: '', ok: false, from: 'menu' };
function renderNameChip() {
  const n = account.name;
  $('nameLbl').textContent = n || 'Гость';
  $('nameSub').textContent = account.owner ? 'Владелец игры' : account.state === 'ok' ? 'Твоё имя в игре · сменить' : account.state === 'offline' ? 'Нет связи с сервером' : 'Задать имя';
  $('nameBtn').classList.toggle('owner', account.owner);
}
function openNameGate(required) {
  nameGate.required = !!required;
  nameGate.from = $('menu').classList.contains('hidden') ? 'settings' : 'menu';
  $('ngBack').classList.toggle('hidden', nameGate.required);
  $('ngTitle').textContent = account.name && !nameGate.required ? 'СМЕНИТЬ ИМЯ' : 'КАК ТЕБЯ ЗОВУТ?';
  $('ngNote').textContent = nameGate.required && account.name
    ? 'Имя «' + account.name + '» уже занято другим игроком или не подходит. Выбери другое — оно будет только твоим.'
    : 'Это имя увидят соперники онлайн и в турнирах. Оно только твоё: второго игрока с таким именем не будет.';
  const keep = account.name && (!PFNames.check(account.name) || PFNames.key(account.name) === PFNames.ownerKey);
  $('ngIn').value = nameGate.required && !keep ? '' : account.name || '';
  $('ngKey').value = '';
  $('ngOwner').classList.add('hidden');
  $('ngSkip').classList.add('hidden');
  show('nameGate');
  ngValidate();
  tgStop(); tgRender().then(ngButtons);
  setTimeout(() => { try { $('ngIn').focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 350);
}
function ngState(text, cls) { const e = $('ngState'); e.textContent = text; e.className = 'ng-state' + (cls ? ' ' + cls : ''); setTimeout(ngButtons, 0); }
function ngValidate() {
  const v = $('ngIn').value, seq = ++nameGate.seq;
  clearTimeout(nameGate.timer);
  nameGate.ok = false; $('ngOk').disabled = true;
  const clean = PFNames.clean(v);
  if (!clean) { ngState(''); $('ngOwner').classList.add('hidden'); return; }
  if (account.name && PFNames.key(clean) === PFNames.key(account.name) && account.state === 'ok') { ngState('Это твоё текущее имя', 'ok'); nameGate.ok = true; $('ngOk').disabled = false; return; }
  const local = PFNames.check(clean);
  const ownerName = PFNames.key(clean) === PFNames.ownerKey;
  $('ngOwner').classList.toggle('hidden', !ownerName);
  if (local && !(local === 'reserved' && ownerName)) { ngState(account.msg(local), 'err'); return; }
  if (ownerName) { ngState('Имя владельца — нужен ключ', ''); nameGate.ok = true; $('ngOk').disabled = false; return; }
  ngState('Проверяю…');
  nameGate.timer = setTimeout(async () => {
    const err = await account.check(clean);
    if (seq !== nameGate.seq) return;
    if (!err) { ngState('Свободно ✓', 'ok'); nameGate.ok = true; $('ngOk').disabled = false; }
    else if (err === 'offline') { ngState('Нет связи с сервером — проверю при сохранении', ''); nameGate.ok = true; $('ngOk').disabled = false; }
    else ngState(account.msg(err), 'err');
  }, 280);
}
async function ngSubmit() {
  if (!nameGate.ok) return;
  const name = PFNames.clean($('ngIn').value), okey = PFNames.key(name) === PFNames.ownerKey ? $('ngKey').value.trim() : '';
  if (account.name && PFNames.key(name) === PFNames.key(account.name) && account.state === 'ok' && !okey) { ngDone(); return; }
  $('ngOk').disabled = true; ngState('Сохраняю…');
  const err = await account.claim(name, okey);
  $('ngOk').disabled = false;
  if (!err) { S.name = account.name; ngDone(); return; }
  ngState(account.msg(err), 'err');
  if (err === 'owner') { $('ngOwner').classList.remove('hidden'); $('ngKey').focus(); }
  if (err === 'offline' && nameGate.required) $('ngSkip').classList.remove('hidden');
}
function ngDone() {
  const was = nameGate.required;
  nameGate.required = false;
  renderNameChip();
  if(nameGate.from==='tours')$('playTours').click();
  else show(was ? 'menu' : nameGate.from);
  if (was) alertLike('Привет, ' + account.name + '!');
}
// ---- Telegram: link this account, or sign in on a new device, with a one-time code confirmed in the bot ----
const tgUI = { info: null, flow: null, timer: 0 };
function tgStop() { clearTimeout(tgUI.timer); tgUI.flow = null; $('tgCode').classList.add('hidden'); }
async function tgRender() {
  if (!tgUI.info) tgUI.info = await account.tgInfo();
  const box = $('tgBox');
  if (!tgUI.info || !tgUI.info.enabled) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const u = account.user, linked = u && u.tg;
  const btn = $('tgAct');
  btn.classList.toggle('warn', !!linked);
  if (!u || account.state !== 'ok') {
    $('tgTitle').textContent = 'Уже играл?'; $('tgSub').textContent = 'Войди через Telegram — вернём твоё имя'; btn.textContent = 'Войти';
  } else if (linked) {
    $('tgTitle').textContent = 'Telegram: ' + u.tg; $('tgSub').textContent = 'Вход с любого телефона через бота'; btn.textContent = 'Отвязать';
  } else {
    $('tgTitle').textContent = 'Привяжи Telegram'; $('tgSub').textContent = 'Чтобы войти в свой аккаунт с другого телефона'; btn.textContent = 'Привязать';
  }
}
async function tgAction() {
  if (tgUI.flow) { tgStop(); tgRender(); return; }
  const u = account.user;
  if (u && account.state === 'ok' && u.tg) {
    if (!confirm('Отвязать Telegram от «' + u.name + '»?')) return;
    const r = await account.tgUnlink(); if (r.user) account.apply({ user: r.user }); tgRender(); return;
  }
  const login = !(u && account.state === 'ok');
  const r = login ? await account.tgLogin() : await account.tgLink();
  if (!r.code) { ngState(account.msg(r.err || 'offline'), 'err'); return; }
  tgStartFlow(r, login, false);
}
function tgStartFlow(r, login, first) {
  tgUI.flow = { code: r.code, key: r.key, login, first, until: Date.now() + (r.ttl || 600) * 1000 };
  $('tgOpen').href = r.url || 'https://t.me/' + r.bot;
  const how = $('tgHow'); how.textContent = '';
  const b1 = document.createElement('b'); b1.textContent = '@' + r.bot;
  const b2 = document.createElement('b'); b2.className = 'tg-num'; b2.textContent = r.code;
  how.append('Нажми «Старт» в боте ', b1, '. Или отправь ему код ', b2, ' — он действует 10 минут.');
  $('tgCode').classList.remove('hidden');
  $('tgAct').textContent = 'Отмена';
  $('tgSub').textContent = login ? 'Ждём подтверждения в Telegram…' : 'Ждём, когда ты нажмёшь «Старт» в боте…';
  const poll = async () => {
    const f = tgUI.flow; if (!f) return;
    if (Date.now() > f.until || $('nameGate').classList.contains('hidden')) { tgStop(); tgRender(); return; }
    const p = await account.tgPoll(f.code, f.key);
    if (tgUI.flow !== f) return;
    if (p.status === 'ok' && p.user) { tgStop(); account.apply(p); S.name = account.name; ngDone(); alertLike('Вход через Telegram: ' + account.name); return; }
    if (p.status === 'linked') { tgStop(); await account.refresh(); if (f.first) { ngDone(); alertLike('Telegram привязан ✓'); return; } tgRender(); ngState('Telegram привязан ✓', 'ok'); return; }
    if (p.status === 'none') { tgStop(); tgRender(); ngState(f.login ? 'К этому Telegram не привязан аккаунт. Выбери имя, а потом привяжи Telegram' : 'Не получилось — попробуй ещё раз', 'err'); return; }
    if (p.status === 'taken') { tgStop(); tgRender(); ngState('Этот Telegram уже привязан к другому игроку', 'err'); return; }
    if (p.status === 'expired') { tgStop(); tgRender(); ngState('Код устарел — получи новый', 'err'); return; }
    tgUI.timer = setTimeout(poll, 2000);
  };
  tgUI.timer = setTimeout(poll, 2500);
}
// First entry: the name is taken and Telegram is linked in one tap. The Telegram window is opened right in the tap
// (browsers block windows opened later), then pointed at the bot once the name is saved and the code is ready.
function ngFirstMode() { return !!(tgUI.info && tgUI.info.enabled && !(account.user && account.state === 'ok')); }
function ngButtons() {
  const first = ngFirstMode();
  $('ngTg').classList.toggle('hidden', !first);
  $('ngTg').disabled = !nameGate.ok;
  $('ngOk').classList.toggle('btn-primary', !first);
  $('ngOk').classList.toggle('btn-secondary', first); $('ngOk').classList.toggle('btn-quiet', first);
  $('ngOk').querySelector('span').textContent = first ? 'Играть без Telegram' : 'Готово';
  // in first mode the separate «Уже играл?» box stays (login); its link button is the login flow
}
async function ngTelegram() {
  if (!nameGate.ok || tgUI.flow) return;
  let w = null;
  try { w = window.open('', '_blank'); } catch (e) { w = null; }
  const name = PFNames.clean($('ngIn').value), okey = PFNames.key(name) === PFNames.ownerKey ? $('ngKey').value.trim() : '';
  $('ngTg').disabled = true; ngState('Сохраняю имя…');
  const err = await account.claim(name, okey);
  if (err) {
    if (w) try { w.close(); } catch (e) { /* ignore */ }
    ngState(account.msg(err), 'err'); $('ngTg').disabled = false;
    if (err === 'owner') { $('ngOwner').classList.remove('hidden'); $('ngKey').focus(); }
    return;
  }
  S.name = account.name;
  const r = await account.tgLink();
  if (!r.code) { if (w) try { w.close(); } catch (e) { /* ignore */ } ngDone(); return; }
  tgRender(); tgStartFlow(r, false, true);
  ngButtons(); $('ngTg').classList.add('hidden');
  ngState('Имя сохранено ✓ Теперь нажми «Старт» в Telegram', 'ok');
  if (w && r.url) { try { w.location.href = r.url; } catch (e) { /* the link button below still works */ } }
}
function setupNameGate() {
  $('ngTg').addEventListener('click', ngTelegram);
  $('nameBtn').addEventListener('click', () => openNameGate(false));
  $('ngIn').addEventListener('input', ngValidate);
  $('ngIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') ngSubmit(); });
  $('ngKey').addEventListener('keydown', (e) => { if (e.key === 'Enter') ngSubmit(); });
  $('ngOk').addEventListener('click', ngSubmit);
  $('tgAct').addEventListener('click', tgAction);
  $('ngBack').addEventListener('click', () => show(['tours','online'].includes(nameGate.from) ? 'menu' : nameGate.from));
  $('ngSkip').addEventListener('click', () => { nameGate.required = false; if (!account.name) S.name = 'Игрок'; show('menu'); });
  account.onChange(renderNameChip);
  renderNameChip();
}
// Sign in once the game is on screen; ask for a name when there is none (or the old one is taken)
async function startAccount() {
  const st = await account.init();
  S.name = account.name || S.name;
  renderNameChip();
}

// ---------------------------------------------------------------- release updates & what's new
let newsFrom = 'menu';
// "Версия 1.1 · сборка 3f9a2c" — the number players talk about, and the exact build for bug reports
const verText = () => {
  const n = updater.label, b = (updater.version || '').slice(0, 6);
  return n ? 'Версия ' + n + (b ? ' · сборка ' + b : '') : b ? 'Сборка ' + b : '';
};
async function openNews(available) {
  let list=available;
  if (!list) {
    try { list=await (await fetch('changelog.json',{cache:'no-cache'})).json(); }
    catch { toast('', 'Не удалось загрузить историю обновлений', 'cyan');return; }
    if ($('settings').classList.contains('hidden'))return;
  }
  if(!Array.isArray(list)||!list.length)return;
  newsFrom=$('settings').classList.contains('hidden')?'menu':'settings';
  renderNews($('news'),list);
  $('newsOk').textContent=newsFrom==='menu'?'В меню':'Готово';
  $('newsVer').textContent=verText();
  show('news');
  $('newsList').focus({preventScroll:true});
  store.set('seenNews',list[0].id);
}
function closeNews() {
  show(newsFrom);
  if(newsFrom==='settings')$('newsBtn').focus({preventScroll:true});
}
updater.start({
  inMatch: () => inGame || !!Net.game,
  busy: () => inGame || online || !!Net.game || !$('nameGate').classList.contains('hidden') || !$('tcreate').classList.contains('hidden'),
  onDeferred: () => toast('', 'Новая версия установится после матча', 'cyan'),
});

// ---- rackets UI ----
let xpDoneFor = null;
function paintInto(cv, r, locked) { const k = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth || cv.width, h = cv.clientHeight || cv.height; cv.width = Math.round(w * k); cv.height = Math.round(h * k); paintRacketCard(cv.getContext('2d'), cv.width, cv.height, r, locked); }
function renderRkChip() {
  const L = levelOf(prog.xp);
  $('rkName').textContent = HEROES[prog.hero].n + ' · ' + myRacket().name;
  $('rkLvl').textContent = 'Уровень ' + L.level + ' · ' + L.into + ' / ' + L.need + ' XP';
  $('rkFill').style.width = (100 * L.into / L.need).toFixed(1) + '%';
  paintInto($('rkMini'), myRacket(), false);
  $('heroMini').src = 'assets/heroes/h' + (prog.hero + 1) + '.webp';
}
function pips(v) {
  const wrap = document.createElement('span'); wrap.className = 'pips';
  for (let k = 1; k <= 5; k++) { const i = document.createElement('i'); if (k <= 3 + v) i.className = v > 0 && k > 3 ? 'up' : 'f'; else if (v < 0 && k <= 3) i.className = 'dn'; wrap.appendChild(i); }
  return wrap;
}
function renderLocker() {
  const L = levelOf(prog.xp);
  $('lkLvl').textContent = 'Уровень ' + L.level + (account.owner ? ' · владелец' : '');
  $('lkXp').textContent = L.into + ' / ' + L.need + ' XP';
  $('lkFill').style.width = (100 * L.into / L.need).toFixed(1) + '%';
  const hg = $('heroGrid'); hg.textContent = '';
  HEROES.forEach((h, i) => {
    const on = i === prog.hero;
    const b = document.createElement('button'); b.className = 'hero-card' + (on ? ' on' : '');
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', on ? 'true' : 'false');
    const im = document.createElement('img'); im.src = 'assets/heroes/h' + (i + 1) + '.webp'; im.alt = ''; im.loading = 'lazy';
    const nm = document.createElement('span'); nm.className = 'hn'; nm.textContent = h.n;
    const d = document.createElement('small'); d.textContent = h.d; nm.appendChild(d);
    b.append(im, nm);
    b.addEventListener('click', () => { if (prog.hero === i) return; prog.hero = i; store.set('hero', i); buzz(12); renderLocker(); renderRkChip(); });
    hg.appendChild(b);
  });
  const grid = $('rkGrid'); grid.textContent = '';
  for (const r of RACKETS) {
    const locked = !rkOpen(r), on = r.id === prog.racket;
    const card = document.createElement('div'); card.className = 'rk-card glass' + (on ? ' on' : '') + (locked ? ' lock' : '');
    const cv = document.createElement('canvas'); card.appendChild(cv);
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = r.name; card.appendChild(nm);
    if (locked) { const lt = document.createElement('div'); lt.className = 'lockt'; lt.textContent = 'Откроется на ур. ' + r.lvl; card.appendChild(lt); }
    const st = document.createElement('div'); st.className = 'stats';
    for (const k of ['pow', 'ctl', 'spn', 'swt', 'fue']) { const row = document.createElement('div'); row.className = 'stat2'; const lb = document.createElement('span'); lb.textContent = STAT_NAMES[k]; row.append(lb, pips(r.st[k] || 0)); st.appendChild(row); }
    card.appendChild(st);
    const p = document.createElement('p'); p.textContent = r.desc; card.appendChild(p);
    const b = document.createElement('button'); b.className = 'btn ' + (on ? 'btn-secondary' : locked ? 'btn-secondary btn-quiet' : 'btn-primary');
    const sp = document.createElement('span'); sp.textContent = on ? 'Выбрана' : locked ? 'Закрыта' : 'Выбрать'; b.appendChild(sp);
    b.disabled = on || locked;
    b.addEventListener('click', () => { prog.racket = r.id; store.set('racket', r.id); buzz(12); renderLocker(); renderRkChip(); });
    card.appendChild(b);
    grid.appendChild(card);
    requestAnimationFrame(() => paintInto(cv, r, locked));
  }
}
let lockerFrom = 'menu';
function openLocker() { $('previewOpen').classList.toggle('hidden',inGame); lockerFrom = inGame && G && G.phase === 'over' ? 'results' : 'menu'; show('locker'); renderLocker(); }
function awardMatchXP() {
  const box = $('xpBox');
  if (mySlot < 0 || !stats || G.practice) { box.classList.add('hidden'); return; }
  if (xpDoneFor === G) return;   // once per match
  xpDoneFor = G;
  const won = G.winner === myTeam();
  const x = matchXP(stats, { won, diff: G.diff, online });
  const startL = levelOf(prog.xp);
  const res = addXP(x.total);
  const L = levelOf(prog.xp);
  box.classList.remove('hidden');
  $('xpGain').textContent = '+' + x.total + ' XP';
  $('xpLvl').textContent = res.after > res.before ? 'Новый уровень ' + L.level + '!' : 'Уровень ' + L.level + ' · ' + L.into + ' / ' + L.need;
  const parts = $('xpParts'); parts.textContent = '';
  for (const [label, v] of x.parts) { const sp = document.createElement('span'); sp.append(label + ' '); const b = document.createElement('b'); b.textContent = '+' + v; sp.appendChild(b); parts.appendChild(sp); }
  if (x.mult !== 1) { const sp = document.createElement('span'); sp.textContent = '× ' + String(Math.round(x.mult * 100) / 100).replace('.', ',') + (G.diff === 2 ? ' за «Про»' : G.diff === 0 ? ' за «Лёгкий»' : '') + (online ? (G.diff === 1 ? ' онлайн' : ' и онлайн') : ''); parts.appendChild(sp); }
  // the bar fills from where it was (a level-up fills to the end first)
  const fill = $('xpFill');
  fill.style.transition = 'none'; fill.style.width = (100 * startL.into / startL.need).toFixed(1) + '%'; void fill.offsetWidth; fill.style.transition = '';
  requestAnimationFrame(() => { fill.style.width = (res.after > res.before ? 100 : 100 * L.into / L.need).toFixed(1) + '%'; });
  const un = $('xpUnlock'); un.textContent = '';
  if (res.unlocked.length) {
    const r = res.unlocked[res.unlocked.length - 1];
    const cv = document.createElement('canvas'); const p = document.createElement('p');
    const b = document.createElement('b'); b.textContent = 'Новая ракетка: ' + r.name + '!';
    p.append(b, document.createElement('br'), (res.unlocked.length > 1 ? 'И ещё ' + (res.unlocked.length - 1) + '. ' : '') + 'Нажми, чтобы выбрать.');
    un.append(cv, p); un.classList.remove('hidden');
    un.onclick = openLocker;
    requestAnimationFrame(() => paintInto(cv, r, false));
    buzz([20, 40, 20]);
  } else un.classList.add('hidden');
  renderRkChip();
}

function showResults() {
  review.finish(G,book.finish(G,mySlot,chemistry.result(),online));
  replay.selectBest(players);
  if(replay.bestInfo){
    const hits=replay.bestInfo.hits;
    $('watchReplay').firstElementChild.textContent='Лучший момент · '+hits+' '+plural(hits,'удар','удара','ударов');
  }else $('watchReplay').firstElementChild.textContent='Повтор розыгрыша';
  const w = G.winner, mine = mySlot >= 0 && w === myTeam(), draw = w === 2;
  awardMatchXP();
  $('resTitle').textContent = draw ? 'НИЧЬЯ' : mySlot < 0 ? 'ПОБЕДА: ' + TEAM_NAMES[w] : mine ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ';
  $('resTitle').classList.toggle('fuego-text', !draw && (mySlot < 0 || mine));
  $('resTitle').style.fontSize = mySlot < 0 && !draw ? '44px' : '';   // the spectator's «ПОБЕДА: КОМАНДА 1» on one line
  $('resTitle').style.color = draw ? 'var(--gold)' : mine || mySlot < 0 ? '' : 'var(--cyan)';
  const sv = G.pts ? G.score.p : G.score.g;
  const a = sv[myTeam()], b = sv[1 - myTeam()];
  const sc = $('resScore'); sc.textContent = '';
  const dash = document.createElement('span'); dash.className = 'dash'; dash.textContent = '–';
  sc.append(String(a), dash, String(b));
  const st = $('resStats'); st.textContent = '';
  const st0 = stats || newStats();
  if(!G.recorded && !G.practice && !G.warmup && mySlot>=0){
    G.recorded=true;
    const r=store.get('history',{});
    store.set('history',{games:(r.games||0)+1,wins:(r.wins||0)+Number(mine),kmh:Math.max(r.kmh||0,st0.maxKmh||0,st0.serveKmh||0)});
  }
  const fav = Object.entries(st0.kinds || {}).sort((a, b) => b[1] - a[1])[0];
  const rows = [['Выиграно очков', st0.won], ['Виннеры', st0.winners], ['Ошибки', st0.errors], ['PERFECT-удары', st0.perfect],
    ['Самый быстрый удар', (st0.maxKmh || 0) + ' км/ч'], ['Самая быстрая подача', (st0.serveKmh || 0) + ' км/ч'], ['Эйсы', st0.aces || 0],
    ['Лучший розыгрыш', st0.maxRally + ' ' + plural(st0.maxRally, 'удар', 'удара', 'ударов')], ['Бахады', st0.bajadas || 0], ['Серия PERFECT', st0.bestStreak || 0], ['Любимый удар', fav ? SHOT_RU[fav[0]] || fav[0] : '—'], ['POR 3', st0.por3]];
  if(G.mode==='2v2' && mySlot>=0 && chemistry.seconds>0){
    rows.unshift(['Игра в линии',chemistry.result()+'%'],['Обмены в паре',chemistry.shared],
      ['Синхронный бег',chemistry.sync.toFixed(1)+' с'],['Кураж',Math.round(100*chemistry.high)+'%']);
    store.set('lastPair',{line:chemistry.result(),swaps:chemistry.shared});
  }
  for (const [k, v] of rows) { const r = document.createElement('div'); r.className = 'stat'; const s1 = document.createElement('span'); s1.textContent = k; const s2 = document.createElement('span'); s2.textContent = v; r.append(s1, s2); st.appendChild(r); }
  $('rematchBtn').classList.toggle('hidden', (online && !isHost) || !!G.tour);
  $('toTourBtn').classList.toggle('hidden', !G.tour);
  setStatus('res', G.tour ? (mySlot >= 0 ? '+' + a + ' ' + plural(a, 'очко', 'очка', 'очков') + ' в таблицу турнира' : 'Результат записан в турнир') : online && !isHost ? 'Реванш запускает хост' : '');
  if(Net.arena && !G.tour){
    $('rematchBtn').classList.toggle('hidden',!Net.captain);
    const delta=Net.delta||0;
    setStatus('res',Net.spectator?'Просмотр завершён':Net.ranked?(G.msg?.k==='forfeit'?'Игрок вышел · ':'Лига · ')+(delta>=0?'+':'')+delta+' рейтинга':Net.captain?'':'Реванш предлагает капитан');
  }
  if(Number.isInteger(G.stage)) {
    G.ranking??=tourUI.finish(G.stage,mine);
    setStatus('res',G.ranking);
  }
  $('watchReplay').classList.toggle('hidden',replay.count<3);

  show('results');
}

// phase-driven screen changes + stats
function phaseWatch() {
  if (!G) return;
  if (G.phase !== lastPhase) {
    const prev = lastPhase; lastPhase = G.phase;
    if (G.phase === 'over') { inGame = true; showResults(); }
    else if (prev === 'over' && G.phase !== 'lobby') { replay.reset();chemistry.reset();book.reset();G.recordedBook=null;G.recorded=false;stats = newStats(); perfStreak = 0; fuego = 0; xpDoneFor = null; paused = false; frameClock.resetSimulation(performance.now()); show(null); }
  }
  if (G.shot && stats) {
    if (G.shot.s !== stats.lastS) {
      stats.lastS = G.shot.s; stats.curRally = (G.shot.sv ? 0 : stats.curRally) + 1;
      stats.maxRally = Math.max(stats.maxRally, stats.curRally);
    }
  }
  if (G.msg && stats && G.msg.id !== stats.lastMsg) {
    stats.lastMsg = G.msg.id;
    if (G.msg.p3 && G.shot && G.shot.by === mySlot) stats.por3++;
  }
}

// ---------------------------------------------------------------- input
function setupInput() {
  const touch = $('touch'), cv = $('swipeCv'), g = cv.getContext('2d');
  const resize = () => { cv.width = innerWidth * Math.min(2, devicePixelRatio); cv.height = innerHeight * Math.min(2, devicePixelRatio); };
  resize(); addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 300));
  const sw = {};
  let trail = [];
  // iPhone Safari: a drag on the court must never scroll the page (that brings Safari's bars back and cancels the
  // finger, so the stick or the swipe would die mid-move); pointer events alone cannot stop iOS from scrolling
  touch.addEventListener('touchmove', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  const ring=$('joy'),knob=$('knob');
  if(navigator.maxTouchPoints || matchMedia('(any-pointer: coarse)').matches)ring.classList.add('visible');
  function stopStick(){
    joy.id=null;joy.active=false;joy.vx=joy.vy=joy.dx=joy.dy=0;
    knob.style.transform='';
    ring.classList.remove('on');
  }
  function moveStick(x,y){
    steerStick(joy,x,y,joy.scale);
    knob.style.transform='translate('+joy.dx+'px,'+joy.dy+'px)';
  }
  function startStick(id,x,y,rect){
    // CSS owns the anchor, including safe areas and the left-handed layout.
    // Read it once per gesture, never on a pointermove.
    joy.ox=rect.left+rect.width/2;joy.oy=rect.top+rect.height/2;
    joy.scale=rect.width/124;
    joy.id=id;joy.active=true;
    moveStick(x,y);
    ring.classList.add('on');
  }
  // Use event times for swipe velocity, even when several samples are
  // delivered together after a slow render.
  const sampleTime=e=>e.timeStamp>0 && e.timeStamp<1e12 ? e.timeStamp : performance.now();
  touch.addEventListener('pointerdown', (e) => {
    sound.unlock();
    e.preventDefault();
    if(!inGame || paused || mySlot<0 || !['serve','rally'].includes(G?.phase))return;
    if (skipIntro()) return;
    if (e.isPrimary && e.pointerType==='touch') {
      // A new primary touch recovers a missing release after an iOS overlay.
      for(const id in sw)delete sw[id];
      dragSwipe=null;stopStick();
    }
    const serving=G.phase==='serve' && G.srv===mySlot;
    const onStick=e.pointerType!=='mouse' && stickSide(e.clientX,innerWidth,S.lefty);
    if(e.pointerType==='touch' && !ring.classList.contains('visible'))ring.classList.add('visible');
    const dial=onStick && !joy.active ? ring.getBoundingClientRect() : null;
    const insideStick=!!dial && Math.hypot(e.clientX-dial.left-dial.width/2,e.clientY-dial.top-dial.height/2)<=dial.width/2;
    const stroke=Object.values(sw).find(s=>!s.fired);
    const role=pointerRole({serving,committed:!!(pendingServe||swipe),onStick,insideStick,
      stickDown:joy.active,stroke,touch:e.pointerType==='touch'});
    if(role==='ignore')return;
    try { touch.setPointerCapture(e.pointerId); } catch (er) { /* implicit capture on touch */ }
    if(role==='stick'){
      startStick(e.pointerId,e.clientX,e.clientY,dial);
      return;
    }
    if(role==='swap'){
      const b=stroke.pts[stroke.pts.length-1];
      startStick(stroke.id,b[0],b[1],ring.getBoundingClientRect());
      delete sw[stroke.id];trail=[];
    }
    const now=sampleTime(e);
    const s=sw[e.pointerId]={id:e.pointerId,onStick,pts:[[e.clientX,e.clientY,now]],lastMove:now,fired:false,serving,rid:G.rid};
    if(serving){
      s.windupStart=e.timeStamp;
      s.pad=beginService(e.clientX,e.clientY,innerWidth,innerHeight,myTeam(),players[mySlot].x);
      dragSwipe={at:localNow(),dx:0,dy:0,dur:.04,curve:0,hold:false,target:s.pad};
    }
  });
  touch.addEventListener('pointermove', (e) => {
    if (e.pointerId === joy.id) {
      moveStick(e.clientX,e.clientY);
    } else if (sw[e.pointerId]) {
      const s = sw[e.pointerId], pts = s.pts;
      if (s.fired) return;
      const tN = sampleTime(e);
      // still or moving: the finger's speed over the last ~80 ms (a per-sample step test said a slow but steady
      // swipe was "held" — and turned it into a lob — more often the faster the screen reports touches)
      let k0 = 0;
      for (let j = pts.length - 1; j >= 0; j--) if (tN - pts[j][2] >= 80) { k0 = j; break; }
      const ref = pts[k0];
      if (Math.hypot(e.clientX - ref[0], e.clientY - ref[1]) > 80 * Math.max(0.05, (tN - ref[2]) / 1000) + 3) s.lastMove = tN;
      pts.push([e.clientX, e.clientY, tN]);
      trail.push([e.clientX, e.clientY, performance.now()]);
      // live aim while the finger is still moving
      const a = pts[0], b = pts[pts.length - 1];
      const dur=Math.max(.03,(b[2]-moveStart(pts))/1000);
      if(s.pad){
        if(Math.hypot(b[0]-a[0],b[1]-a[1])<=5 && !s.pad.swing)s.windupStart=e.timeStamp;
        steerService(s.pad,b[0],b[1],(e.timeStamp-s.windupStart)/1000);
      }
      dragSwipe={at:localNow(),dx:b[0]-a[0],dy:b[1]-a[1],dur,curve:0,hold:false,target:s.pad};
    }
  });
  const end = (e) => {
    if (e.pointerId === joy.id) { stopStick(); return; }
    const s = sw[e.pointerId]; if (!s) return;
    delete sw[e.pointerId];
    if(s.fired)return;
    dragSwipe=null;
    if(e.type==='pointercancel')return;
    if(s.rid!==G?.rid || (s.serving && (G.phase!=='serve' || G.srv!==mySlot)))return;
    // ignore a still tail before release (speed = the stroke itself), timed by the real samples (the end used to be
    // stamped 16 ms after the last step, which made a slow dejada read as a fast drive)
    const moving = s.pts.filter((q) => q[2] <= s.lastMove + 1);
    moving.push([e.clientX, e.clientY, s.lastMove]);
    // the GLOBO hint was on screen: what the hint promised is what is played
    const a = s.pts[0], dy = e.clientY - a[1], dx = e.clientX - a[0];
    const held = -dy > 55 && Math.abs(dy) >= Math.abs(dx) * 0.87 && sampleTime(e) - s.lastMove >= HOLD_HINT;
    if(s.pad){
      steerService(s.pad,e.clientX,e.clientY,(e.timeStamp-s.windupStart)/1000);
      if(s.pad.swing?.dy<0 && sampleTime(e)-s.lastMove>=HOLD_HINT)s.pad.held=true;
    }
    registerSwipe(moving,held,s.pad);
  };
  touch.addEventListener('pointerup', end);
  touch.addEventListener('pointercancel', end);
  const dropAllTouches = clearInput = () => {
    swipe=null; lastD=1e9; trail=[];
    for (const k in sw) delete sw[k];
    dragSwipe = null;
    stopStick();
    for (const k in keys) keys[k] = false;
  };
  // capture lost without a pointerup (iOS does this under system overlays): free the stick, never fire a stray shot
  touch.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === joy.id) stopStick();
    else if (sw[e.pointerId]) { if(!sw[e.pointerId].fired)dragSwipe=null;delete sw[e.pointerId]; }
  });
  addEventListener('blur', dropAllTouches);
  document.addEventListener('visibilitychange', () => { if (document.hidden) dropAllTouches(); });
  // the screen rotated or resized mid-touch: finger coordinates no longer mean the same thing
  addEventListener('pf-relayout', dropAllTouches);
  // swipe trail drawing
  let painted = true;
  const draw = (t) => {
    const k = Math.min(2, devicePixelRatio);
    // swipe up and keep the finger still ~0.28 s → a lob, sent right away (no need to release)
    for (const id in sw) {
      const s = sw[id]; if (s.fired || s.pts.length < 2) continue;
      if(s.pad){
        if(s.pad.swing?.dy<0 && t-s.lastMove>=HOLD_HINT)s.pad.held=true;
        continue;
      }
      const a = s.pts[0], b = s.pts[s.pts.length - 1], dy = b[1] - a[1], dx = b[0] - a[0];
      const lobLike = -dy > 55 && Math.abs(dy) >= Math.abs(dx) * 0.87;
      if (lobLike && dragSwipe && t - s.lastMove >= HOLD_HINT) dragSwipe.hold = true;   // the live hint: from here on it IS a lob
      if (t - s.lastMove >= HOLD_FIRE && lobLike) {
        s.fired = true; dragSwipe = null;
        registerSwipe(s.pts.filter((q) => q[2] <= s.lastMove + 1), true);
        buzz(12);
        if (G && G.phase === 'rally' && !(lastTiming && lastTiming.by > 1.75)) showChip('GLOBO');
      }
    }
    if (trail.length && t - trail[0][2] >= 220) trail = trail.filter((p) => t - p[2] < 220);
    if (painted) { g.clearRect(0, 0, cv.width, cv.height); painted = false; }   // an idle canvas isn't cleared every frame
    if (trail.length > 1) {
      painted = true;
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (let i = 1; i < trail.length; i++) {
        const a = 1 - (t - trail[i][2]) / 220;
        g.strokeStyle = fuego >= 1 ? `rgba(255,${90 + 100 * a | 0},40,${a})` : `rgba(140,230,255,${a * 0.9})`;
        g.lineWidth = 10 * a * k;
        g.beginPath(); g.moveTo(trail[i - 1][0] * k, trail[i - 1][1] * k); g.lineTo(trail[i][0] * k, trail[i][1] * k); g.stroke();
      }
    }
  };
  addEventListener('keydown', (e) => {
    if(!$('news').classList.contains('hidden')){if(e.code==='Escape')closeNews();return;}
    if(e.repeat)return;
    if(replay.playing){if(e.code==='Escape')endReplay();return;}
    if (!inGame || G?.phase==='over') return;
    if(paused && e.code!=='Escape')return;
    keys[e.code]=true;
    if (e.code === 'Space') { registerSwipe([[0, 0, 0], [0, 0, 60]]); e.preventDefault(); }
    if (e.code === 'KeyJ') registerSwipe([[0, 0, 0], [-60, -90, 60], [-90, -200, 120]]);
    if (e.code === 'KeyK') registerSwipe([[0, 0, 0], [0, -120, 60], [0, -240, 110]]);
    if (e.code === 'KeyL') registerSwipe([[0, 0, 0], [60, -90, 60], [90, -200, 120]]);
    if (e.code === 'KeyI') registerSwipe([[0, 0, 0], [0, 120, 100]]);
    if (e.code === 'KeyU') registerSwipe([[0, 0, 0], [0, -40, 120], [0, -60, 200]]);
    if (e.code === 'Escape') togglePause();
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  return draw;
}

// when the stroke itself began: the last sample still within 5 px of where the finger landed (a finger that rests
// before it moves must not make the swipe read slow and weak)
function moveStart(pts) {
  const a = pts[0];
  let t0 = a[2];
  for (const q of pts) { if (Math.hypot(q[0] - a[0], q[1] - a[1]) > 5) break; t0 = q[2]; }
  return t0;
}
function registerSwipe(pts, hold = false, target) {
  if (!inGame || paused || mySlot < 0 || !['serve','rally'].includes(G?.phase)) return;
  if(G.phase==='serve' && G.srv===mySlot && (pendingServe || swipe))return;
  const a = pts[0], b = pts[pts.length - 1];
  const dx = b[0] - a[0], dy = b[1] - a[1], dur = Math.max(0.03, (b[2] - moveStart(pts)) / 1000);
  let curve = 0;
  if (pts.length >= 4) {
    const m = pts[Math.floor(pts.length / 2)];
    const v1 = [m[0] - a[0], m[1] - a[1]], v2 = [b[0] - m[0], b[1] - m[1]];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    if (l1 > 8 && l2 > 8) curve = Math.asin(clamp((v1[0] * v2[1] - v1[1] * v2[0]) / (l1 * l2), -1, 1));
  }
  if (swipe && Math.hypot(dx, dy) < 22 && Math.hypot(swipe.dx, swipe.dy) < 22) return;
  swipe = { at: localNow(), dx, dy, dur, curve, hold, target };
  lastD = 1e9;
}

function togglePause() {
  if (!inGame || (G && G.phase === 'over')) return;
  paused = !paused;
  if (paused) {
    clearInput();
    if (!online) pauseStart = Date.now() / 1000;
    $('pauseNote').textContent = online ? 'Онлайн-матч продолжается, пока открыто меню.' : '';
    show('pause');
  } else {
    if (!online) { pauseAccum += Date.now() / 1000 - pauseStart; }
    frameClock.resetSimulation(performance.now());   // the paused time is not simulated again (players jumped ~0.25 s on resume)
    show(null);
  }
}

// ---------------------------------------------------------------- loop
function endReplay(){
  replay.stop(scene);$('angleReplay').classList.add('hidden');$('skipReplay').classList.add('hidden');show('results');
}
function frame(f) {
  if(studio?.active)return studio.update(f.dt);
  if(replay.playing){
    if(!replay.advance(f.dt,scene,myTeam()))endReplay();
    return f.dt;
  }
  const { t, dt, hitch, gap, median } = f;
  window.__pfHitchMs = f.hitchMs;
  if (hitch) window.__pfStallAt = t;
  window.__pfLastFrame = t;
  if (!online && inGame && !paused && hitch) {
    pauseAccum += (gap - median) / 1000;
    frameClock.resetSimulation(t - median);
  }
  if (online && isHost && G && G.phase === 'lobby') { processLobbyHost(); }
  if (online && !isHost && G && G.phase === 'lobby') { sendClient(false); guestLobbyWatch(); }
  if (online && !isHost) tellLostHit();
  if(Net.arena && localNow()-Net.hostSeenAt>18){leaveOnline('Связь с сервером потеряна');return;}
  if (!inGame || !G || G.phase === 'lobby') return;
  if (G.phase === 'over' && lastPhase === 'over') {
    if (online && isHost && localNow() - Net.lastSend > 1) sendHost(hostNow(), true);
    return null;
  }
  const frozen = paused && !online;
  const lost = frozen ? 0 : frameClock.lostSeconds(f, online);
  pauseAccum += lost;
  const rdt = Math.max(0, dt - lost);
  if (!frozen) {
    const now = hostNow();
    if (online && players.length && playersNeedRebuild()) rebuildKeep();
    if (isHost && online) processClientHits();
    if (isHost) hostUpdate(now);
    if (G.rid !== lastRid) { lastRid = G.rid; onNewRally(); }
    if (isHost && G.msg && G.msg.id !== lastMsgId) { lastMsgId = G.msg.id; onMsg(G.msg); }
    // during a hit-stop the players slow down with the ball (at full speed they reached balls they should not)
    const realDt = frameClock.advance(t, now, lost, updatePlayers);
    if (mySlot >= 0 && players[mySlot]) { const bp = ballPos(now); scene.setFollow(players[mySlot].x, players[mySlot].z, Number.isFinite(bp[0]) ? bp[0] : players[mySlot].x,G.mode==='2v2'?players[mySlot^1]:null); }
    updateBallDebt(realDt);
    processEvents(now - ballDebt);
    renderBall(now);
    chemistry.tick(G,players,mySlot,realDt);
    const runner=G.phase==='rally' && mySlot>=0?players[mySlot]:null;
    scene.setStamina(runner,runner?.energy??1);
    const gameProgress=G.pts?(G.score.p[0]+G.score.p[1])/G.pts:(G.score.g[0]+G.score.g[1])/Math.max(1,G.len);
    scene.advanceLight(gameProgress,realDt);
    if(S.monitor && t-lastMonitor>=500){
      lastMonitor=t;
      const m=scene.metrics();
      const net=online && Net.arena?' · Буфер '+Math.round(Net.delay*1000)+' мс':'';
      setText('frameMeter',(m.p95?Math.round(m.fps):'—')+' FPS · p95 '+(m.p95||'—')+' мс'+net);
    }
    if(!G.practice && !G.warmup && G.phase==='rally' && G.shot)replay.capture(now,G.rid,players,drawnBall.b,G.shot);
    coachTick(now);
    phaseWatch();
    hud(now);
    if (online) { if (isHost) { sendHost(now, Net.urgent); Net.urgent = false; } else sendClient(false); }
  }
  // paused offline: the picture does not change, so after one frame the 3D scene is not drawn again under the
  // pause menu (saves the battery); a resize or rotation draws it once more
  const fk = frozen ? S.gfx + innerWidth + 'x' + innerHeight : '';
  if (frozen && fk === frozenKey) return null;
  frozenKey = fk;
  return frozen ? 0 : rdt;
}
let frozenKey = '';

function processLobbyHost() {
  const t = localNow();
  if (t - (Net.lastLobbyTick || 0) > 0.1) { Net.lastLobbyTick = t; hostSeats(); sendHost(hostNow(), true); }
}

// ---------------------------------------------------------------- boot
async function boot() {
  try { scene = await openScene($('c'), { quality: S.gfx }); } catch (e) {
    console.error('Fuego startup', e);
    $('updTitle').textContent = 'WebGL недоступен в этом браузере. Открой игру в Chrome или Safari.'; return;
  }
  scene.setBroadcast(S.motion,S.markers);
  $('frameMeter').hidden=!S.monitor;
  club=clubhouse({store,
    read:(all=true)=>({city:tourUI?.city??0,sound:S.sound,playing:inGame&&!paused&&!replay.playing,
      rackets:all?RACKETS.filter(rkOpen).map(r=>({id:r.id,name:r.name,active:r.id===prog.racket})):null}),
    save:id=>{
      if(id && rkOpen(racketById(id))){prog.racket=id;store.set('racket',id);renderRkChip()}
      if(G?.phase==='lobby' && online){
        if(!isHost)sendClient(true);
        else{renderLobby();sendHost(hostNow(),true)}
      }
    },
    send:code=>{
      if(!inGame||paused||replay.playing||mySlot<0||G?.mode!=='2v2'||!['serve','rally'].includes(G.phase))return false;
      const bot=G.slots[mySlot^1].k==='bot';
      if(bot && G.phase!=='rally')return 'Сигнал боту доступен в розыгрыше';
      if(bot && ['mine','yours'].includes(code) && (!traj||traj.shot.sv||traj.shot.team===myTeam()))return 'После приёма подачи';
      if(Net.arena && !Net.room.arena('call',{id:Net.arena,rid:G.rid,seq:G.seq,rev:G.rev||0,code}))return false;
      if(bot && traj){
        applyCall({...G,traj},mySlot,code,hostNow());
        if(code==='mine'||code==='yours'){
          defense=null;partnerCall=null;
          const mem=botMem[mySlot^1];if(mem)mem.plan=null;
        }
      }
      buzz(8);return true;
    },
    begin:()=>{if(Net.captain && G?.warmup)Net.room.arena('begin',{id:Net.arena})},
    startWarmup:()=>{if(isHost && G?.phase==='lobby'){G.len=S.len;hostStart(true)}}
  });
  setupNameGate();
  initTours({ show, play: playTourMatch, alert: alertLike });
  const showDuo=v=>$('duoRow').hidden=v!=='2v2';
  showDuo(S.mode);
  const chooseFormat = (v) => { showDuo(v);S.mode = v; store.set('mode', v); quickMode(v); roomMode(v); };
  const quickMode = seg('modeSeg', S.mode, chooseFormat);
  const roomMode = seg('modeOnline', S.mode, chooseFormat);
  seg('diffSeg', S.diff, (v) => { S.diff = +v; store.set('diff', +v); });
  // the menu and the lobby pick the same set length: each repaints the other
  let setLenMenu = null, setLenLobby = null;
  setLenMenu = seg('lenSeg', S.len, (v) => { S.len = +v; store.set('len', +v); setLenLobby(v); });
  setLenLobby = seg('lobbyLen', S.len, (v) => { S.len = +v; store.set('len', +v); setLenMenu(v); if (G && isHost) { G.len = +v; renderLobby(); } });
  seg('gfxSeg', S.gfx, (v) => { S.gfx = v; store.set('gfx', v); scene.setQuality(v); });
  seg('musicSeg', S.music ? 1 : 0, (v) => { S.music = v === '1'; store.set('music', S.music); sound.setMusic(S.music); });
  const sndLbl = () => {
    $('sndLbl').textContent = 'Звук: ' + (S.sound ? 'вкл' : 'выкл');
    const ic = $('sndBtn').querySelector('svg'); if (ic) ic.innerHTML = S.sound ? '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>' : '<path d="M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>';
    $('sndBtn').setAttribute('aria-pressed', S.sound ? 'true' : 'false');
  };
  sndLbl();
  $('sndBtn').addEventListener('click', () => { S.sound = !S.sound; store.set('sound', S.sound); sound.setEnabled(S.sound); sndLbl(); });
  document.addEventListener('pointerdown', () => sound.unlock(), { capture: true });

  league=leagueUI({account,lastPair:()=>store.get('lastPair',null),net:Net,show,call:m=>{
    if(inGame && !paused && mySlot>=0 && m.id===Net.arena && m.rid===G?.rid && m.from===(mySlot^1) && G.mode==='2v2'){
      club.receive(m.code,G.slots[m.from].n);buzz(10);
    }
  },expired:()=>leaveOnline("Матч завершён"),play:serverFrame,loadout:()=>({hero:prog.hero,cap:prog.cap,r:prog.racket,city:tourUI.city,mode:S.mode})});
  tourUI=mountTour({store,show,play:startOffline});
  studio=createStudio({scene,city:()=>tourUI.city,heroes:HEROES,rackets:()=>RACKETS.filter(rkOpen),prog,store,refresh:renderRkChip});
  $('previewOpen').onclick=()=>{show('preview');studio.open(1)};
  $('previewBack').onclick=()=>{show('locker');renderLocker()};
  const hatButton=$('hatSwitch');
  function capLabel(){
    hatButton.setAttribute('aria-pressed',String(prog.cap));
    hatButton.firstElementChild.textContent=prog.cap?'Снять кепку Fuego':'Надеть кепку Fuego';
  }
  capLabel();
  hatButton.onclick=()=>{prog.cap=!prog.cap;store.set('cap',prog.cap);capLabel();};
  $('watchReplay').onclick=()=>{
    if(!G || G.phase!=='over'||!replay.begin(scene))return;
    show(null);
    for(const id of ['touch','hud'])$(id).classList.add('hidden');
    $('angleReplay').textContent='Камера · Авто';
    $('angleReplay').classList.remove('hidden');
    $('skipReplay').classList.remove('hidden');
  };
  $('angleReplay').onclick=()=>$('angleReplay').textContent='Камера · '+replay.cycle();
  $('skipReplay').onclick=()=>endReplay();
  $('playBots').addEventListener('click', () => { sound.unlock(); startOffline(); });
  $('playOnline').addEventListener('click', () => { sound.unlock(); show('online'); });
  for (const id of ['playOnline','playTours'])$(id).addEventListener('click',e=>{
    if(!account.name){e.stopImmediatePropagation();openNameGate(false);nameGate.from=id==='playOnline'?'online':'tours';}
  },true);
  let howFrom = 'menu';
  const openGuide = () => { howFrom = inGame ? 'pause' : !$('settings').classList.contains('hidden') ? 'settings' : 'menu'; show('howto'); $('howto').scrollTop = 0; };
  $('howBtn').addEventListener('click', openGuide);
  $('rkBtn').addEventListener('click', openLocker);
  $('lockerBack').addEventListener('click', () => { show(lockerFrom === 'results' && inGame && G && G.phase === 'over' ? 'results' : 'menu'); renderRkChip(); });
  renderRkChip();
  $('guideBtn').addEventListener('click', openGuide);
  $('howBack').addEventListener('click', () => show(howFrom));
  $('howOk').addEventListener('click', () => show(howFrom));
  $('playPractice').addEventListener('click', () => { sound.unlock(); startPractice(); });
  seg('leftySeg', S.lefty ? 1 : 0, (v) => { S.lefty = v === '1'; store.set('lefty', S.lefty); });
  seg('sensSeg', S.sens, (v) => { S.sens = +v; store.set('sens', +v); });
  seg('hapticSeg', S.haptic ? 1 : 0, (v) => { S.haptic = v === '1'; store.set('haptic', S.haptic); if (S.haptic) buzz(20); });
  const viewPanel=on=>{
    $('settings').classList.toggle('view-open',on);
    $('viewOptions').setAttribute('aria-pressed',String(on));
    $('viewOptions').textContent=on?'Все настройки':'Камера и мяч';
    $('viewPanel').hidden=!on;
    $('settings').scrollTop=0;
    if(on){
      const m=scene.metrics();
      $('frameSummary').textContent=m.p95?
        m.backend.toUpperCase()+' · '+m.width+' × '+m.height+' · '+Math.round(m.fps)+' FPS\nВремя кадра в мс · p50 '+m.p50+' / p95 '+m.p95+' / p99 '+m.p99:
        'Здесь появятся данные после первой секунды игры.';
    }
  };
  $('viewOptions').onclick=()=>viewPanel($('viewPanel').hidden);
  seg('motionSeg',S.motion,v=>{S.motion=+v;store.set('motion',S.motion);scene.setBroadcast(S.motion,S.markers)});
  seg('markersSeg',S.markers,v=>{S.markers=v;store.set('markers',v);scene.setBroadcast(S.motion,v)});
  seg('monitorSeg',S.monitor?1:0,v=>{
    S.monitor=v==='1';store.set('monitor',S.monitor);
    $('frameMeter').hidden=!S.monitor;lastMonitor=-Infinity;
  });
  const openSettings = (from) => { viewPanel(false);settingsFrom = from; $('setVer').textContent = verText() + ' · Fuego Engine · ' + scene.metrics().backend.toUpperCase(); show('settings'); };
  const closeSettings = () => show(settingsFrom);
  $('menuSettings').addEventListener('click', () => openSettings('menu'));
  $('pauseSettings').addEventListener('click', () => openSettings('pause'));
  $('setBack').addEventListener('click', closeSettings);
  $('setDone').addEventListener('click', closeSettings);
  $('tutReset').addEventListener('click', () => { S.tut = false; store.set('tut1', false); $('tutReset').textContent = 'Обучение покажем в следующем матче'; });
  // full screen in a browser tab: the API where there is one, instructions on iPhone; nothing to do when installed
  initFullscreen();
  const fsLbl = () => {
    const st = fullscreenState();
    $('fsBtn').classList.toggle('hidden', st.standalone || (!st.api && !st.ios));
    $('fsBtn').querySelector('span').textContent = st.on ? 'Обычный экран' : st.api ? 'Во весь экран' : 'Как играть во весь экран';
  };
  fsLbl();
  $('fsBtn').addEventListener('click', async () => {
    const st = fullscreenState();
    if (st.on) await exitFullscreen(); else if (st.api) await requestFullscreen(); else showFullscreenHelp();
    setTimeout(fsLbl, 300);
  });
  document.addEventListener('fullscreenchange', fsLbl);
  document.addEventListener('webkitfullscreenchange', fsLbl);
  // a match starts with a tap: on phones and tablets that tap also takes the whole screen
  document.addEventListener('click', (e) => { if (e.target && e.target.closest && e.target.closest('#playBots,#playPractice,#startBtn,#createRoom,#joinBtn,#rematchBtn,.tplay')) wantFullscreen(); }, { capture: true });
  document.querySelectorAll('.back').forEach((b) => b.addEventListener('click', () => show('menu')));
  $('createRoom').addEventListener('click', createRoom);
  $('findMatch').addEventListener('click',cancelRoomWait,{capture:true});
  $('watchBtn').onclick=()=>{
    cancelRoomWait();
    const code=$('codeIn').value.trim().toUpperCase();
    if(!/^[A-Z0-9]{4}$/.test(code))return setStatus('online','Введи код комнаты из четырёх символов',true);
    Net.starting=Net.room?.arena('watch',{code});
    if(!Net.starting)setStatus('online','Нет связи с сервером',true);
  };
  $('joinBtn').addEventListener('click', () => joinRoom($('codeIn').value));
  $('codeIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !league.searching) joinRoom($('codeIn').value); });
  $('shareBtn').addEventListener('click', async () => {
    const url = inviteLink();
    try {
      if (navigator.share) { await navigator.share({ title: 'Padel Fuego', text: 'Сыграем в падел? Комната ' + Net.code, url }); return; }
      await navigator.clipboard.writeText(url); setStatus('lobby', 'Ссылка скопирована: ' + url);
    } catch (e) { setStatus('lobby', url); }
  });
  $('lobbyBack').addEventListener('click', () => { if (Net.tour) { leaveTour(); return; } leaveOnline(); G = null; show('online'); });
  $('startBtn').addEventListener('click', () => { if (G) G.len = S.len; hostStart(); });
  $('pauseBtn').addEventListener('click', togglePause);
  $('resumeBtn').addEventListener('click', togglePause);
  $('meter').addEventListener('pointerdown',e=>{if($('meter').classList.contains('dive')){e.preventDefault();e.stopPropagation();launchDive()}});
  window.addEventListener('keydown',e=>{if(!e.repeat && e.key==='Shift' && $('meter').classList.contains('dive'))launchDive()});
  $('quitBtn').addEventListener('click', () => { if (Net.tour) { leaveTour(); return; } const wasOnline = online; if (online) leaveOnline(); exitToMenu(); if (wasOnline) show('online'); });
  $('toTourBtn').addEventListener('click', () => leaveTour());
  $('rematchBtn').addEventListener('click', () => {
    if(Net.arena && Net.captain){Net.room.arena('rematch');return;}
    if (online && isHost) { hostStart(); }
    else if (!online) startOffline(G?.stage);
  });
  $('toMenuBtn').addEventListener('click', () => { if (online) leaveOnline(); exitToMenu(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && inGame && !online && !paused) togglePause(); });

  const input = setupInput();
  initRoom();
  $('menuBuild').textContent=updater.label?'v'+updater.label:verText();
  $('newsBtn').addEventListener('click', () => openNews());
  $('newsOk').addEventListener('click', closeNews);
  $('newsBack').addEventListener('click', closeNews);
  $('setVer').textContent = verText() + ' · Fuego Engine · ' + scene.metrics().backend.toUpperCase();
  if (/debug/.test(location.hash)) window.__pf = { spectate() { if (G && mySlot >= 0) { G.slots[mySlot].k = 'bot'; mySlot = -1; } }, scene, get G() { return G; }, get players() { return players; }, localNow: () => localNow(), get rid() { return G && G.rid; }, get now() { return hostNow(); }, get traj() { return traj ? { s: traj.shot.s, t0: traj.t0, by: traj.shot.by, kind: traj.shot.kind } : null; }, get corr() { return ballCorr ? Math.hypot(...ballCorr) : 0; }, get debt() { return ballDebt; }, get delay() { return Net.delay; }, get net() { return Net.room ? { rtt: Net.room.rtt && Net.room.rtt(), ok: netClock() } : null; }, get slot() { return mySlot; }, netStats, get isHost() { return isHost; }, get botMem() { return botMem; }, get ic() { if (!G || mySlot < 0 || !traj) return null; const ic = getIC(mySlot, hostNow(), 30, 0); return ic ? [ic.x, ic.z] : null; } };
  const lt=$('updTitle');
  const finish = () => { if (!$('loading')) return; $('loading').remove(); if(!inGame)show('menu'); updater.ready(); startAccount(); };
  const warm = () => { updater.progress(.99); return new Promise((res) => requestAnimationFrame(() => { try { scene.prewarm(); } catch (e) { console.warn('prewarm', e); } res(); })); };
  setupInvites();
  // an update that is about to replace this page must not start loading the old game's models
  updater.early();   // normally already running from the page's first script; a no-op then
  Promise.race([updater.gate, new Promise((r) => setTimeout(r, 20000))]).then(loadGame);
  function loadGame() {
  scene.loadAssets(f=>updater.progress(.98*f))
    .then(warm).then(() => { finish(); if (inGame && players.length) rebuildKeep(); }, (e) => { console.warn('models failed', e); if (lt) lt.textContent = 'Не удалось загрузить 3D-модели: ' + (e && e.message || e); setTimeout(finish, 2500); });
  setTimeout(finish, 120000);
  }
  const engine = new FuegoEngine({ clock: frameClock, view: scene, update: frame, input, online: () => online && !!G, active: () => !document.hidden && inGame && !paused && G?.phase!=='over' });
  engine.start();
  window.addEventListener('pagehide', e => {
    if (e.persisted) engine.stop();
    else { engine.dispose(); Net.room?.dispose?.(); }
  });
  window.addEventListener('pageshow', e => { if (e.persisted) engine.start(); });
}

boot();
