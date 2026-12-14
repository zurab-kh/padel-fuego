// Shot choice for the bots and for the automatic (tap) shot: every sensible option for this contact is planned
// (where it would land, how long it flies) and scored against where the opponents actually stand —
// how far they must run, whether a net player can cut it off, whether it pulls them out of position — minus the
// risk of the stroke. Better players pick the best option almost always; weaker ones choose more loosely.
import { makeShot, racketHit, C } from './physics.js';

// Both the local player simulation and the authoritative server use
// these settings. The reach envelope and acceleration limits stay human.
export const PRO=2;
export const pro=Object.freeze({
  speed:6.15, react:.065, response:16, err:.11, perfect:.88, skill:.67
});

// Choose the face before committing the stroke. If the ball is moving
// away too fast for a short swing, use a drive at the same instant.
// Neither alternative changes the supporting feet or the collision test.
export function proContact(tr,t,player,team,kind,aim,power){
  const first=racketHit(tr,t,player,team,kind,aim,power);
  if(first)return {impact:first,kind,aim,power};
  const high=kind==='smash'||kind==='por3'||kind==='vibora';
  const cover=high?'bandeja':kind==='drive'?'slice':'drive';
  const compactAim=aim*.55;
  const impact=racketHit(tr,t,player,team,cover,compactAim,.82);
  return {impact,kind:cover,aim:compactAim,power:.82};
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// how often each stroke goes wrong at a given pace (rough, from the shot audit); scaled by the risk appetite
const RISK = { drive: [0.02, 0.1], volley: [0.03, 0.12], slice: [0.02, 0.08], bajada: [0.02, 0.1], lob: [0.03, 0.12], drop: [0.06, 0.12], chiquita: [0.04, 0.08], bandeja: [0.02, 0.08], vibora: [0.04, 0.1], smash: [0.04, 0.1], por3: [0.03, 0] };

// Fatigue builds under sustained pressure. Keep opening returns sharp,
// then demand more footwork and allow timing errors in long exchanges.
const rallyLoad=rally=>clamp((rally-7)/12,0,1);
const forms=Array.from({length:20},(_,count)=>{
  const fatigue=rallyLoad(count);
  return Object.freeze({
    speed:pro.speed*(1-.23*fatigue),
    perfect:pro.perfect-.72*fatigue,
    rushed:.14+.52*fatigue,
    skill:pro.skill+1.7*fatigue,
    spinRead:1-fatigue
  });
});
export const proForm=rally=>forms[clamp(rally|0,0,forms.length-1)];

export function attackPlan(pick,ball,rally,charged,rnd){
  const load=rallyLoad(rally);
  if(['drive','volley','bajada','smash','vibora'].includes(pick.kind) && ball[1]>.8){
    if(charged)pick.fx='fire';
    if(load>0 && rnd()<load*.9){
      // Change direction into a tight corner to break a volley exchange.
      pick.aim=(pick.aim<0?-1:1)*.98;
      pick.power=1;
      delete pick.feet;
    }
  }
  return pick;
}

// Local matches and the server use the same service box and clearance
// solver as a placed human serve. Choose a safer lane on second serve.
export function chooseServe(team,serverX,skill,second,rnd=Math.random){
  const r=rnd();
  const st=second?(r<.6?'kick':'slice'):r<.55?'flat':r<.8?'slice':'kick';
  const power=second ? .3+.3*rnd() : .4+rnd()*(.31+.11*skill);
  const wide=2.5+(rnd()-.5)*(second?1.8:2.6+.53*skill);
  const depth=second?4.8+1.15*rnd():Math.max(wide>3.1?5.7:4,4.2+2.35*rnd());
  const aim=(wide-2.5)*(team?1:-1)*Math.sign(serverX||1)/2.5;
  return {kind:'serve',st,power,wide,depth,aim};
}

// ctx: { ball:[x,y,z], team, bounces, overhead, glass, opps:[{x,z}], skill (0 easy … 2 pro), fuego, maxPower, rnd }
export function chooseShot(ctx) {
  const { ball, team, skill = 1, rnd = Math.random } = ctx;
  // Project only committed momentum during the defender's reaction time.
  const lead = [0, 0.095, 0.18][skill] || 0;
  const opps = ctx.opps.map(o => ({
    x: clamp(o.x + clamp(o.vx || 0, -6, 6) * lead, -C.W, C.W),
    z: clamp(o.z + clamp(o.vz || 0, -6, 6) * lead, -C.L, C.L)
  }));
  const bz = Math.abs(ball[2]), by = ball[1];
  const oppAtNet = opps.filter((o) => Math.abs(o.z) < 5.2), oppDeep = opps.filter((o) => Math.abs(o.z) > 7.2);
  const nearNet = bz < 4.8, volleyBall = ctx.bounces === 0 && nearNet;
  const proRead=skill===PRO && ctx.rally!=null;
  const retreat=proRead && ((team?-1:1)*(ctx.vz||0)>1.65 || bz>7.5);
  const cand = [];
  const add = (kind, aims, powers, extra = {}) => { for (const a of aims) for (const p of powers) cand.push({ kind, aim: a, power: p, ...extra }); };
  const maxP = ctx.maxPower ?? 1;
  if (ctx.overhead) {
    add('smash', [-0.75, 0, 0.75], [0.7, 0.95]);
    add('bandeja', [-0.7, 0, 0.7], [0.5]);
    add('vibora', [-0.8, 0.8], [0.75]);
    if (ctx.fuego && (!proRead || (bz<5.5 && by>2))) add('por3', [-1, 1], [1], { fx: 'por3' });
  } else if (bz < 1.65 && by < 1.1) {
    // Under the tape: favour a compact lift or a short touch into space.
    add(volleyBall?'volley':'slice', [-.52,0,.52], [.38]);
    // An open drop face cannot catch a rapidly rising first bounce.
    if(volleyBall)add('drop', [-.45,.45], [.45]);
    if (oppAtNet.length && bz>.8) add('lob', [-.3,.3], [.5]);
  } else if (volleyBall) {
    add('volley', [-0.85, -0.35, 0.35, 0.85], [0.5, 0.85]);
    // at the feet of each net player
    for (const o of oppAtNet) cand.push({ kind: 'volley', aim: clamp((o.x * (team === 0 ? 1 : -1)) / 4.45, -1, 1), power: 0.6, feet: Math.abs(o.z) + 0.5 });
    add('drop', [-0.6, 0.6], [0.4]);
    if (oppAtNet.length) add('lob', [-0.3, 0.3], [0.6]);
  } else {
    if (ctx.glass && by > 0.8) add('bajada', [-0.8, 0, 0.8], [0.6, 0.9]);
    add('drive', [-0.85, -0.35, 0.35, 0.85], [0.55, 0.9]);
    add('lob', [-0.4, 0.4], [0.6]);
    if (by < 1.0) add('slice', [-0.6, 0.6], [0.6]);
    if (oppAtNet.length && bz > 6) add('chiquita', [-0.5, 0, 0.5], [0.5]);
    if (bz < 7.5) add('drop', [-0.6, 0.6], [0.4]);
  }
  // A staggered pair leaves a lane between the defenders. Aim through
  // the opening at their depth, rather than at the midpoint on the baseline.
  if(proRead && opps.length===2 && !ctx.overhead && by>.76 && bz>1.65){
    const [a,b]=opps;
    if(Math.abs(a.x-b.x)>3.5){
      const depth=volleyBall?6.5:8;
      const frac=(bz+Math.min(Math.abs(a.z),Math.abs(b.z)))/(bz+depth);
      const gap=ball[0]+((a.x+b.x)*.5-ball[0])/clamp(frac,.35,1);
      add(volleyBall?'volley':'drive',[clamp(gap*(team?-1:1)/4.45,-.86,.86)],[.8]);
    }
  }
  const appetite = [1.4, 1.0, 0.75][skill] ?? 1;
  let best = null;
  const scored = [];
  for (const c of cand) {
    const power = Math.min(c.power, maxP);
    const plan = makeShot({rules:ctx.rules, kind: c.kind, p: ball, team, aim: c.aim, power, q: 'good', fx: c.fx || '', feet: c.feet || 0, dry: true });
    const lx = plan.tx, lz = plan.tz, T = plan.T;
    let score = 0;
    // reach: the speed an opponent needs to get to the ball (bounce + a step past it) in time
    let need = Infinity;
    const after = c.kind === 'lob' ? 0.9 : c.kind === 'drop' || c.kind === 'chiquita' ? 0.35 : 0.55;
    for (const o of opps) need = Math.min(need, Math.max(0, Math.hypot(lx - o.x, lz - o.z) - 0.9) / (T + after));
    if (!opps.length) need = 0;
    score += clamp(need / 5.5, 0, 1.3);
    // a net player cuts off anything at a reachable height down their side; at their feet it is hard to volley
    for (const o of oppAtNet) {
      const lateral = Math.abs(lx - o.x);
      if (['drive', 'volley', 'slice', 'bajada', 'bandeja'].includes(c.kind) && !c.feet && lateral < 1.4) score -= 0.35;
      if (c.kind === 'chiquita' && lateral < 1.6) score += 0.25;
      if (c.feet && lateral < 1.0) score += 0.55 + (by > 1.0 ? 0.25 : 0);   // down at their feet: they must lift it
    }
    if(proRead){
      // Pressure at the net depends on the passing lane, not only
      // where the ball eventually bounces.
      if(c.kind==='drive' || c.kind==='volley' || c.kind==='bajada' || c.kind==='vibora'){
        let gap=Infinity;
        for(const o of oppAtNet){
          if(Math.abs(o.z)>Math.abs(lz))continue;
          const along=(bz+Math.abs(o.z))/(bz+Math.abs(lz));
          gap=Math.min(gap,Math.abs(ball[0]+(lx-ball[0])*along-o.x));
        }
        if(Number.isFinite(gap) && !c.feet)score+=clamp((gap-1.05)*.32,-.32,.19);
      }
      if(ctx.overhead && retreat){
        if(c.kind==='bandeja')score+=.22;
        if(c.kind==='smash')score-=.38;
      }
      if(ctx.glass && by>.95 && c.kind==='bajada')score+=.13;
      if(c.kind==='lob' && ctx.rally>5 && volleyBall)score+=.16;
      if(c.kind==='lob' && ctx.rally>8 && !volleyBall)score-=.54;
      // A low volley against slice is a reset, not a punch at the feet.
      if(by<1.12 && c.feet)score-=.86;
      if(c.kind==='drop' && by<.7)score-=.22;
      if(c.kind==='smash' && by>2.12 && bz<5)score+=.24;
      if(c.kind==='bandeja' && bz>5.5)score+=.12;
      if(c.kind==='lob' && oppAtNet.length===opps.length && ctx.rally<8)score+=.15;
      if(c.kind==='drive' && Math.abs(lx)>3 && Math.abs(lz)>7)score+=.07;
    }
    // the lob: only worth it over players at the net, and only deep
    if (c.kind === 'lob') score += (oppAtNet.length ? (Math.abs(lz) > 7.8 ? 0.35 : 0) : -0.5) - (volleyBall ? 0.35 : 0);
    // the drop: against players stuck at the back
    if (c.kind === 'drop') score += oppDeep.length === opps.length ? 0.2 : oppAtNet.length ? -0.6 : 0;
    if (c.kind === 'bajada') score += 0.35;
    // overheads: from close to the net put it away; from deep a bandeja keeps the net
    if (c.kind === 'smash') score += bz < 6 ? 0.3 : -0.35;
    if (c.kind === 'bandeja') score += bz > 6 ? 0.25 : 0;
    if (c.kind === 'por3') score += 0.6;
    // depth: a ball deep in the court keeps the opponents back
    if (c.kind === 'drive' || c.kind === 'slice' || c.kind === 'volley') score += clamp((Math.abs(lz) - 6) / 3, 0, 0.3);
    // Prefer a cross-court change behind a defender committed to one side.
    // Defenders at the net can still cut off a slow change of direction.
    const style=ctx.style;
    if(style){
      const soft=c.kind==='drop'||c.kind==='slice'||c.kind==='chiquita'||c.kind==='bandeja';
      const finish=c.kind==='smash'||c.kind==='volley'||c.kind==='vibora';
      score+=style.touch*(soft?.16:power>.8?-.085:0);
      if(finish)score+=style.pressure*.13;
      if(c.kind==='lob' && oppAtNet.length)score+=style.patience*.21;
      if(c.kind==='drive' && Math.abs(lz)>7.8)score+=style.patience*.08;
      if(skill>0 && !soft && c.kind!=='lob'){
        const wrongFoot=ctx.opps.some(o=>Math.abs(o.x-lx)<2.5 && (o.vx||0)*(lx-o.x)<-1.6);
        if(wrongFoot)score+=.065*skill;
      }
    }
    const r = RISK[c.kind] || [0.03, 0.1];
    score -= (r[0] + r[1] * power * power) * 3 * appetite;
    scored.push({ c: { ...c, power }, score });
    if (!best || score > best.score) best = { c: { ...c, power }, score };
  }
  // pick: the best for a pro, a looser choice for weaker players
  const temp = [0.25, 0.14, 0.08][skill] ?? 0.14;
  let sum = 0;
  for (const s of scored) { s.w = Math.exp((s.score - best.score) / temp); sum += s.w; }
  let x = rnd() * sum;
  for (const s of scored) { x -= s.w; if (x <= 0) return s.c; }
  return best.c;
}
