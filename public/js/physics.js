import { collideBlade } from './engine/blade.js';
import { strokes, strikeResponse } from './engine/strike.js';
import { glassE, fenceContact, remainingTime } from './engine/contact.js';
import { courtSettings, normalizeRules } from './engine/conditions.js';
// PADEL FUEGO — deterministic ball physics + padel rules.
// World: x = width (-5..5), y = up, z = length (-10..10). Net at z = 0.
// Team 0 lives at z > 0, team 1 at z < 0.

export const C = {
  W: 5, L: 10, NET_H: 0.88, R: 0.06, G: 9.8, DT: 1 / 240,
  SERVICE: 6.95, SERVE_X: .51, BACK_GLASS: 3, BACK_TOP: 4, MAX_T: 7,
  KD: 0.018,   // quadratic air drag (1/m): ½·ρ·Cd·A/m for a 57 g, 6.7 cm ball
  KS: 8e-4,    // Magnus: a = KS · (ω × v)  (ω in rad/s)
  RS: 0.0335,  // real ball radius for spin / contact mechanics
  ALPHA: 0.6,  // moment of inertia I = α·m·R² (pressurised rubber shell)
  SPIN_TAU: 3.5, // spin half-life-ish: aerodynamic torque slowly bleeds spin (s)
  W_TOP: 137.5,  // rad/s per unit of shot "topspin" (≈1300 rpm)
  MU_FLOOR: courtSettings().floorMu, MU_GLASS: 0.22,
};
// net: 0.88 m in the middle, 0.92 m at the posts (FIP)
const netAt = (x, court) => court.netScale * (C.NET_H + 0.04 * Math.min(1, (x / C.W) * (x / C.W)));
export const netH = (x, rules) => netAt(x, courtSettings(rules));

// one free-flight step: gravity, quadratic drag, Magnus from the full spin vector; mutates s = {vx,vy,vz,wx,wy,wz}
function aero(s, dt, windX) {
  const sp = Math.hypot(s.vx, s.vy, s.vz), d = C.KD * sp * dt, k = C.KS * dt;
  const ax = k * (s.wy * s.vz - s.wz * s.vy), ay = k * (s.wz * s.vx - s.wx * s.vz), az = k * (s.wx * s.vy - s.wy * s.vx);
  s.vx += ax - s.vx * d; s.vy += ay - s.vy * d - C.G * dt; s.vz += az - s.vz * d;
  if (windX) s.vx += windX * dt;
  const f = 1 - dt / C.SPIN_TAU; s.wx *= f; s.wy *= f; s.wz *= f;
}

// Launch spin vector from the shot description: `top` (topspin units, <0 = slice) about the horizontal axis
// across the flight, `sp` (world-x lateral acceleration at launch, m/s²) about the vertical.
export function launchSpin(v, top, sp) {
  const vh = Math.hypot(v[0], v[2]) || 1e-3, fx = v[0] / vh, fz = v[2] / vh;
  const wt = C.W_TOP * (top || 0);
  // up × f̂ = (fz, 0, -fx): topspin axis (ω × v points down for a forward ball)
  let wx = wt * fz, wz = -wt * fx;
  // side: lateral accel `sp` along world x at launch → ω_y = -(sp·rs)/(KS·|v_h|) with rs from the direction of play
  const rs = v[2] < 0 ? 1 : -1;
  let wy = -((sp || 0) * rs) / (C.KS * vh);
  const m = Math.hypot(wx, wy, wz);
  if (m > 520) { wx *= 520 / m; wy *= 520 / m; wz *= 520 / m; }
  return [wx, wy, wz];
}

// Ball–surface impact with friction and spin (Cross/Garwin style): normal speed scaled by e; the contact patch
// either slides (impulse μ(1+e)|vn|) or grips and rolls; the tangential impulse changes the spin.
// n points from the surface to the ball.
function impact(s, nx, ny, nz, e, mu) {
  const vn = s.vx * nx + s.vy * ny + s.vz * nz;
  if (vn >= 0) return 0;
  const tx = s.vx - vn * nx, ty = s.vy - vn * ny, tz = s.vz - vn * nz;
  const R = C.RS, rx = -R * nx, ry = -R * ny, rz = -R * nz;
  const ux = tx + (s.wy * rz - s.wz * ry), uy = ty + (s.wz * rx - s.wx * rz), uz = tz + (s.wx * ry - s.wy * rx);
  const us = Math.hypot(ux, uy, uz);
  let dx = 0, dy = 0, dz = 0;
  if (us > 1e-6) {
    const j = Math.min(mu * (1 + e) * -vn, (us * C.ALPHA) / (1 + C.ALPHA));
    dx = (-ux / us) * j; dy = (-uy / us) * j; dz = (-uz / us) * j;
  }
  s.vx = tx + dx - e * vn * nx; s.vy = ty + dy - e * vn * ny; s.vz = tz + dz - e * vn * nz;
  const q = 1 / (C.ALPHA * R);
  s.wx += (-ny * dz + nz * dy) * q; s.wy += (-nz * dx + nx * dz) * q; s.wz += (-nx * dy + ny * dx) * q;
  return -vn;
}

export const sideOf = (z) => (z > 0 ? 0 : 1);
export const teamSign = (t) => (t === 0 ? 1 : -1);      // +z for team 0
export const rightSign = (t) => (t === 0 ? 1 : -1);     // player's right in world x
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Integer avalanche on the transmitted shot seed, the fence contact
// ordinal and the channel. Independent of clock, RAF and Math.sin.
function hr(seed, hit, channel) {
  let x = seed ^ Math.imul(hit,0x9e3779b9) ^ Math.imul(channel,0x85ebca6b);
  x = Math.imul(x ^ (x >>> 16),0x7feb352d);
  x = Math.imul(x ^ (x >>> 15),0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

// Court enclosure, the panoramic court of today's clubs and pro tour: back walls 3 m glass + 1 m mesh; each side
// has 4 m of 3 m glass at both ends (the mesh above the first 2 m takes the corner to 4 m), the middle 12 m is 3 m
// welded mesh. One open access per side, at the net and symmetric to it (FIP: one access per side, 1.05–2.20 m
// wide, up to 2.20 m high): 2.2 m wide with the net post in its middle, so each team has its own half of the opening.
export const COURT = { doorZ: [0.07, 1.1], doorH: 2.2, postEvery: 2 };
// the free run-off around the enclosure where a ball that left the court can still be played (pro-event size):
// players reach |x| ≤ OUT_X beside the court and |z| ≤ OUT_Z behind it
export const OUT_X = 10.4, OUT_Z = 13.6;
// the strokes played over the head
export const OVER_KINDS = new Set(['smash', 'bandeja', 'vibora', 'por3']);
export function sideWall(az) {
  if (az >= 8) return [3, 4];
  if (az >= 6) return [3, 3];
  return [0, 3];
}
// open below the lintel, except the net post standing in the middle of the opening (1 m high)
const inDoor = (az, y) => az <= COURT.doorZ[1] && y < COURT.doorH && (az >= COURT.doorZ[0] || y > 1.02);
const nearPost = (u) => Math.abs(u - Math.round(u / COURT.postEvery) * COURT.postEvery) < 0.07;

// Contacts are only split when the next integration interval intersects
// a surface. The tiny tolerance merges numerical ties, not successive hits.
const TIE = 1e-10, SKIN = 1e-8;
const SIDE=1, BACK=2, CORNER=3, TURF=4, NET=5;
const SIDE_LIMIT=C.W-C.R, BACK_LIMIT=C.L-C.R;

function glassImpact(s,nx,nz) {
  const speed = Math.abs(nx ? s.vx : s.vz);
  impact(s,nx,0,nz,glassE(speed),C.MU_GLASS);
}

// A genuine two-pane contact has no "first" wall. Average the two
// dissipative impulse sequences, including their angular velocities.
// This avoids biasing a bisector shot toward one wall (or adding energy).
function cornerImpact(s,nx,nz) {
  const alt={...s};
  glassImpact(s,nx,0);
  glassImpact(s,0,nz);
  glassImpact(alt,0,nz);
  glassImpact(alt,nx,0);
  s.vx=(s.vx+alt.vx)*.5; s.vy=(s.vy+alt.vy)*.5; s.vz=(s.vz+alt.vz)*.5;
  s.wx=(s.wx+alt.wx)*.5; s.wy=(s.wy+alt.wy)*.5; s.wz=(s.wz+alt.wz)*.5;
}

/**
 * Simulate a shot from its start until MAX_T, with padel rules.
 * shot: { t0, p:[x,y,z], v:[vx,vy,vz], tp (topspin units), sp (launch lateral accel, m/s²), team, kind, fx, sv (serve), bx (serve box x sign), sd (scatter seed), rules? }
 */
export function computeTraj(shot, preview=false) {
  const court = courtSettings(shot.rules);
  const DT = C.DT, n = Math.ceil(C.MAX_T / DT);
  const P = preview?null:new Float32Array((n + 1) * 3);
  const W = preview?null:new Float32Array((n + 1) * 3);   // spin vector per step (rad/s) — drives the ball's visual rotation
  const B = preview?null:new Int8Array(n + 1);
  const LIVE = preview?null:new Uint8Array(n + 1);
  const events = [];
  let x = shot.p[0], y = shot.p[1], z = shot.p[2];
  const w0 = shot.w || launchSpin(shot.v, shot.tp, shot.sp);
  const st = { vx: shot.v[0], vy: shot.v[1], vz: shot.v[2], wx: w0[0], wy: w0[1], wz: w0[2] };
  const team = shot.team, recv = 1 - team;
  let crossed = sideOf(z) === recv;
  let bounces = 0, floorCount = 0, exited = false, outcome = null;
  // play outside the court: a ball that bounced on the receivers' side and left through a door or over a side
  // fence stays live until it touches the ground outside; a shot struck from outside has no walls until it's in
  let exitReason = null;
  let wasIn = Math.abs(x) <= C.W + 0.05 && Math.abs(z) <= C.L + 0.05;

  // a serve that touched the net and landed in the box is a let — unless it then hits the fence before its second
  // bounce (FIP): that is a fault. So the let is only decided once the ball is done; until then nobody plays it.
  let letAt = -1;
  const setOutcome = (t, winner, reason) => {
    if (outcome) return;
    if (letAt >= 0 && reason !== 'malla') { outcome = { t, winner: -1, reason: 'let', fault: false }; return; }
    outcome = { t, winner, reason, fault: !!shot.sv && winner === recv };
  };
  const seed = shot.sd || 1;
  let fenceHits = 0;
  const rr = (i, k) => hr(seed, i, k);
  let stuck = false, netTouched = false;
  const wallHit = (t, kind, nx, nz, speed) => {
    events.push({ t, type: kind, p: [x,y,z], n: [nx, 0, nz], speed });
    if (outcome) return;
    const glass = kind === 'glass', side = sideOf(z);
    if (side === recv && bounces === 0) setOutcome(t, recv, 'pared');
    else if (side === team && !glass && !crossed) setOutcome(t, recv, 'propia');
    else if (shot.sv && !glass && bounces >= 1) setOutcome(t, recv, 'malla');
    else if (stuck && bounces >= 1) setOutcome(t, team, 'enganchada');
  };
  // Welded mesh swallows pace and scatters the ball; posts and frames kick it hard and wild.
  // Deterministic per shot (seeded), so every client sees the same bounce.
  const fenceBounce = (vn,vt,vy,hard) => {
    const hit = ++fenceHits;
    const velocity = fenceContact(hit,vn,vt,vy,hard,rr);
    // Keep spin scatter inside the energy left after the linear rebound.
    // At a slow clip, a fixed random kick can otherwise spin up a dead
    // ball and send it sideways on its next contact with the turf.
    const inertia=C.ALPHA*C.RS*C.RS;
    const incoming=vn*vn+vt*vt+vy*vy+inertia*(st.wx*st.wx+st.wy*st.wy+st.wz*st.wz);
    const [normal,tangent,up]=velocity;
    const left=Math.max(0,incoming-(normal*normal+tangent*tangent+up*up));
    const k = 0.1 + 0.3 * rr(hit, 7);
    st.wx = st.wx * k + (rr(hit, 8) - 0.5) * 120;
    st.wy = st.wy * k + (rr(hit, 9) - 0.5) * 120;
    st.wz *= k;
    const spin=inertia*(st.wx*st.wx+st.wy*st.wy+st.wz*st.wz);
    if(spin>left){
      const scale=Math.sqrt(left/spin);
      st.wx*=scale;st.wy*=scale;st.wz*=scale;
    }
    if (!hard && rr(hit,6)<.04) stuck=true;
    return velocity;
  };

  const hitFloor = t => {
    const imp=-st.vy;
    const drop=floorCount===0 && shot.kind==='drop';
    const e=clamp(.84-.011*imp,.5,.84)+court.floorDelta;
    if(floorCount===0 && shot.fx==='por3' && !exited && sideOf(z)===recv){
      st.vy=13.2; st.vx=(x>=0?1:-1)*7.8; st.vz*=.3;
    } else impact(st,0,1,0,drop?Math.min(e,.6):e,drop?.6:court.floorMu);
    if(Math.abs(st.vy)<.7)st.vy=0;
    floorCount++;
    if(!exited || (!outcome && exitReason))events.push({t,type:'floor',p:[x,y,z],speed:imp});
    if(outcome)return;
    if(exited){
      if(exitReason)setOutcome(t,team,exitReason);
      return;
    }
    if(Math.abs(x)>C.W || Math.abs(z)>C.L)setOutcome(t,bounces?team:recv,bounces?'puerta':'fuera');
    else if(!crossed)setOutcome(t,recv,'net');
    else if(sideOf(z)===recv){
      bounces++;
      if(bounces===1 && shot.sv){
        // Service lines are part of the box. Judge the ball at impact.
        const inBox=Math.abs(z)<=C.SERVICE+C.R && x*shot.bx>=-C.R;
        if(!inBox)setOutcome(t,recv,'saque');
        else if(netTouched)letAt=t;
      }
      if(bounces>=court.bounceLimit || (letAt>=0 && bounces>=2))
        setOutcome(t,team,bounces===3?'triple':'doble');
    } else setOutcome(t,bounces?team:recv,bounces?'vuelve':'fuera');
    if(st.vy===0 && !outcome && bounces>=1)setOutcome(t,team,'doble');
  };

  const hitWall = (t,face) => {
    const speed=Math.hypot(st.vx,st.vy,st.vz);
    const sx=-Math.sign(x),sz=-Math.sign(z),az=Math.abs(z);
    if(face===CORNER){
      cornerImpact(st,sx,sz);
      wallHit(t,'glass',sx,0,speed);
      wallHit(t,'glass',0,sz,speed);
      return;
    }
    const side=face===SIDE, nx=side?sx:0,nz=side?0:sz;
    const top=side?sideWall(az)[0]:C.BACK_GLASS;
    const glass=y<=top-.03;
    const hard=!glass && (side?
      nearPost(az) || Math.abs(y-top)<.06 || Math.abs(az-COURT.doorZ[0])<.06 || Math.abs(az-COURT.doorZ[1])<.06
      : nearPost(x+C.W) || y<top+.06);
    if(glass)glassImpact(st,nx,nz);
    else if(side)[st.vx,st.vz,st.vy]=fenceBounce(st.vx,st.vz,st.vy,hard);
    else [st.vz,st.vx,st.vy]=fenceBounce(st.vz,st.vx,st.vy,hard);
    wallHit(t,glass?'glass':hard?'post':'mesh',nx,nz,speed);
    if(stuck){
      st.vx=st.vy=st.vz=0;st.wx=st.wy=st.wz=0;
      events.push({t,type:'stuck',p:[x,y,z]});
    }
  };

  // Sparse sub-tick knots for the renderer and the racket sweep. Allocate
  // only on actual impacts, never in the preview path or in free flight.
  const knots=preview?null:new Map();
  for (let i = 0; i <= n; i++) {
    // A live service warning only needs the outcome, never the replay buffers.
    if(preview && outcome)break;
    if(!preview){
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      W[i * 3] = st.wx; W[i * 3 + 1] = st.wy; W[i * 3 + 2] = st.wz;
      B[i] = bounces; LIVE[i] = outcome || letAt >= 0 ? 0 : 1;
    }
    if (i === n) break;

    if (stuck) continue;
    const rolling = y <= C.R + 1e-4 && st.vy === 0;
    if (!rolling) aero(st, DT, court.windX);
    else {
      // rolling on the turf: sand and fibres slow it, the spin locks to the roll
      st.vx *= 0.993; st.vz *= 0.993;
      st.wx = st.vz / C.RS; st.wy *= 0.9; st.wz = -st.vx / C.RS;
    }
    // Most ticks (including a rolling ball) have no boundary in range.
    // Avoid the iterative sweep entirely on those frames.
    const fx=x+st.vx*DT,fy=y+st.vy*DT,fz=z+st.vz*DT;
    if(wasIn && (exited || (Math.abs(fx)<SIDE_LIMIT && Math.abs(fz)<BACK_LIMIT && (z>0)===(fz>0))) &&
       (fy>C.R || rolling)){
      x=fx;y=rolling?C.R:fy;z=fz;
      continue;
    }
    // Gravity, drag and Magnus have been integrated once. Use that free
    // velocity up to the nearest surface, then spend only the remainder
    // with the new velocity and spin. The cap bounds pathological rattles.
    let left=DT;
    for(let sub=0;sub<8 && left>0 && !stuck;sub++){
      const nx=x+st.vx*left,ny=y+st.vy*left,nz=z+st.vz*left;
      let face=0,wait=left;
      if(ny<=C.R && st.vy<0){
        face=TURF;
        wait=clamp((C.R-y)/st.vy,0,left);
      }

      if(wasIn && !exited){
        // Classify glass, fence and openings at the point of contact.
        // Do not pull a ball already beyond the opening back into the cage.
        if(Math.abs(nx)>=SIDE_LIMIT && st.vx*nx>0 && (Math.abs(x)<=SIDE_LIMIT+SKIN || i===0)){
          const d=left-remainingTime(nx,SIDE_LIMIT,st.vx,left);
          if(!face || d<wait-TIE){
            const az=Math.abs(z+st.vz*d),h=y+st.vy*d;
            if(az<=C.L && h<=sideWall(az)[1] && !inDoor(az,h)){face=SIDE;wait=d}
          }
        }
        if(Math.abs(nz)>=BACK_LIMIT && st.vz*nz>0 && (Math.abs(z)<=BACK_LIMIT+SKIN || i===0)){
          const d=left-remainingTime(nz,BACK_LIMIT,st.vz,left);
          const h=y+st.vy*d;
          if(h<=C.BACK_TOP && Math.abs(x+st.vx*d)<=C.W){
            if(!face || d<wait-TIE){face=BACK;wait=d}
            else if(face===SIDE && Math.abs(d-wait)<=TIE && h<=C.BACK_GLASS-.03)face=CORNER;
          }
        }
      }

      if(!exited && (z>0)!==(nz>0)){
        const d=clamp(-z/st.vz,0,left);
        if(d<=wait){
          const xc=x+st.vx*d,yc=y+st.vy*d,nh=netAt(xc,court);
          const t=i*DT+(DT-left+d);
          if(Math.abs(xc)<C.W && yc<=nh){face=NET;wait=d}
          else {
            // Merely grazing the top counts for a let but must not alter
            // the flight, even by taking a second integration step.
            if(Math.abs(xc)<C.W && yc-nh<C.RS){
              netTouched=true;
              events.push({t,type:'tape',p:[xc,nh,0],vz:st.vz,speed:Math.hypot(st.vx,st.vy,st.vz)});
            }
            if(sideOf(nz)===recv)crossed=true;
            else if(crossed && !outcome)setOutcome(t,bounces?team:recv,bounces?'vuelve':'fuera');
          }
        }
      }

      // Outside recoveries can fly around a post and enter through the far door.
      if(!wasIn && Math.abs(x)>C.W && Math.abs(nx)<=C.W){
        const d=(Math.sign(x)*C.W-x)/st.vx;
        if(d<=wait){
          const az=Math.abs(z+st.vz*d),h=y+st.vy*d;
          if(az<=C.L && !inDoor(az,h) && h<=sideWall(az)[1])setOutcome(i*DT+(DT-left+d),recv,'pared');
          wasIn=az<=C.L;
        }
      }

      if(!face){x=nx;y=ny;z=nz;break}
      left-=wait;
      const t=i*DT+(DT-left);
      x+=st.vx*wait; y+=st.vy*wait; z+=st.vz*wait;
      if(face===TURF){
        y=C.R;
        hitFloor(t);
      } else if(face===NET){
        const inV=st.vz,speed=Math.hypot(st.vx,st.vy,st.vz);
        // Keep the side for an exact end-of-tick hit, without a 9 cm jump.
        z=-Math.sign(inV)*Number.EPSILON;
        st.vz*=-.18;st.vx*=.5;st.vy=Math.min(st.vy,0)*.3;
        st.wx*=.3;st.wy*=.3;st.wz*=.3;
        netTouched=true;
        events.push({t,type:'net',p:[x,y,0],vz:inV,speed});
      } else {
        if(face===SIDE || face===CORNER)x=Math.sign(x)*SIDE_LIMIT;
        if(face===BACK || face===CORNER)z=Math.sign(z)*BACK_LIMIT;
        hitWall(t,face);
      }
      if(knots)knots.set(i,{u:1-left/DT,x,y,z,...st,prev:knots.get(i)});
    }
    if(y<=C.R+1e-4 && st.vy===0)y=C.R;
    if(!wasIn && Math.abs(x)<C.W-.1 && Math.abs(z)<C.L)wasIn=true;
    if(!exited && wasIn && (Math.abs(x)>C.W+.35 || Math.abs(z)>C.L+.35)){
      exited=true;
      const t=(i+1)*DT;
      const door=Math.abs(x)>C.W && inDoor(Math.abs(z),y);
      events.push({t,type:'exit',p:[x,y,z]});
      if(!outcome){
        const backOut=Math.abs(z)>C.L;
        if(bounces>=1 && !backOut && sideOf(z)===recv)exitReason=door?'puerta':'por3';
        else setOutcome(t,bounces?team:recv,bounces?(door?'puerta':backOut?'por4':'por3'):'fuera');
      }
    }
  }
  if(!outcome)setOutcome(n*DT,bounces>=1?team:recv,'tiempo');
  return { shot, P, W, B, LIVE, events, outcome, n, t0: shot.t0, knots };
}

function latestContact(traj,i,t){
  let k=traj.knots?.get(i);
  while(k && t<traj.t0+(i+k.u)*C.DT)k=k.prev;
  return k;
}

export function spinAt(traj, t, out) {
  const i = idxAt(traj, t), W = traj.W;
  if (!W) { out[0] = out[1] = out[2] = 0; return out; }
  const hit=latestContact(traj,i,t);
  if(hit){out[0]=hit.wx;out[1]=hit.wy;out[2]=hit.wz;return out}
  out[0] = W[i * 3]; out[1] = W[i * 3 + 1]; out[2] = W[i * 3 + 2];
  return out;
}

export function idxAt(traj, t) {
  // At epoch-sized timestamps subtracting t0 can round a planned
  // contact down to the previous tick, even across a bounce.
  const epsilon=Number.EPSILON*Math.max(1,Math.abs(t),Math.abs(traj.t0));
  return clamp(Math.floor((t-traj.t0+epsilon)/C.DT),0,traj.n);
}

export function posAt(traj, t, out) {
  const f = (t - traj.t0) / C.DT;
  const i = clamp(Math.floor(f), 0, traj.n - 1);
  const a = clamp(f - i, 0, 1), P = traj.P;
  let before=traj.knots?.get(i),after;
  if(before){
    // Interpolate each leg separately. A straight line between the ticks
    // would clip the turn and miss the actual glass / turf contact.
    while(before && before.u>a){after=before;before=before.prev}
    const u0=before?.u??0,u1=after?.u??1;
    const k=u1===u0?0:(a-u0)/(u1-u0);
    const x=before?.x??P[i*3],y=before?.y??P[i*3+1],z=before?.z??P[i*3+2];
    out[0]=x+((after?.x??P[i*3+3])-x)*k;
    out[1]=y+((after?.y??P[i*3+4])-y)*k;
    out[2]=z+((after?.z??P[i*3+5])-z)*k;
    return out;
  }
  out[0] = P[i * 3] + (P[i * 3 + 3] - P[i * 3]) * a;
  out[1] = P[i * 3 + 1] + (P[i * 3 + 4] - P[i * 3 + 1]) * a;
  out[2] = P[i * 3 + 2] + (P[i * 3 + 5] - P[i * 3 + 2]) * a;
  return out;
}

export function hittableIdx(traj, i, team) {
  if (!traj.LIVE[i] || traj.shot.team === team) return false;
  const y = traj.P[i * 3 + 1], z = traj.P[i * 3 + 2];
  if (sideOf(z) !== team) return false;
  const b = traj.B[i];
  if (b > 1 && (b > 2 || traj.shot.rules?.mod !== 'double')) return false;
  if (traj.shot.sv && b < 1) return false;
  // below ~20 cm a ball cannot be played (a slice or a bandeja that dies off the glass wins the point)
  return y >= 0.2 && y <= 2.95 && Math.abs(z) < C.L;
}

// Free flight until the ball comes down to the floor: landing point, time, height over the net.
function fly(p, v, top, side, court) {
  const w = launchSpin(v, top, side);
  const st = { vx: v[0], vy: v[1], vz: v[2], wx: w[0], wy: w[1], wz: w[2] };
  let x = p[0], y = p[1], z = p[2], t = 0, netY = null, fenceY = null, fenceZ = 0;
  const startOut = Math.abs(p[0]) > C.W;
  for (let k = 0; k < 1500; k++) {
    aero(st, C.DT, court.windX);
    if (startOut && fenceY === null && Math.abs(x + st.vx * C.DT) <= C.W) { fenceY = y; fenceZ = z; }
    const nz = z + st.vz * C.DT;
    if ((z > 0) !== (nz > 0) && netY === null) netY = y - (netAt(x,court) - C.NET_H);   // clearance relative to the local net height
    x += st.vx * C.DT; y += st.vy * C.DT; z = nz; t += C.DT;
    if (y <= C.R && st.vy < 0) break;
  }
  return { x, z, t, netY, fenceY, fenceZ };
}

// The same legal coordinates are used for preview, local play and the
// authoritative server. Leave room for the ball at the walls and tape.
export function serviceTarget(wide,depth,team,serverX){
  const bx=-Math.sign(serverX||1);
  return [bx*clamp(wide,.07,C.W-.105),-teamSign(team)*clamp(depth,.38,C.SERVICE-.065)];
}

// Solve against the same 240 Hz aerodynamic integrator as computeTraj.
// For a short serve, spend more time in flight rather than skimming the
// tape. Shooting to a fixed arrival time also avoids frame-rounded bounces.
function placedArc(p,tx,tz,T,side,top,paceOffset,court,clear=.235,maxTime=Infinity){
  // A low pickup can be physically impossible. Budget the airtime, so
  // a ball against the net can still hit it instead of launching skyward.
  const fraction=Math.abs(p[2]/(tz-p[2]));
  const margin=Math.max(0,C.NET_H*court.netScale+.095+clear-(p[1]*(1-fraction)+C.R*fraction));
  T=Math.max(T,Math.sqrt(2*margin/(C.G*Math.max(.0001,fraction*(1-fraction)))));
  const v=[0,0,0];
  // Find the fastest safe arc first. Applying power before the clearance
  // constraint collapsed most of the slider into the exact same serve.
  for(let arc=0;arc<6;arc++){
    const n=Math.ceil(Math.min(T,maxTime)/C.DT);
    T=n*C.DT;
    v[0]=(tx-p[0])/T;v[1]=(C.R-p[1])/T+C.G*(T+C.DT)*.5;v[2]=(tz-p[2])/T;
    let clearance=-1;
    for(let i=0;i<10;i++){
      const [wx,wy,wz]=launchSpin(v,top,side);
      const state={vx:v[0],vy:v[1],vz:v[2],wx,wy,wz};
      let x=p[0],y=p[1],z=p[2];
      clearance=-1;
      for(let k=0;k<n;k++){
        aero(state,C.DT,court.windX);
        const dz=state.vz*C.DT;
        if(z*(z+dz)<=0 && dz!==0)clearance=y-state.vy*z/state.vz-netAt(x+state.vx*C.DT,court);
        x+=state.vx*C.DT;y+=state.vy*C.DT;z+=dz;
      }
      const dx=tx-x,dy=C.R-y,dz=tz-z;
      if(Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dz))<.001)break;
      const gain=1.13/T;
      v[0]+=dx*gain;v[1]+=dy*gain;v[2]+=dz*gain;
    }
    if(T>=maxTime)return v;
    if(clearance>=clear){
      if(paceOffset<C.DT*.5)return v;
      T+=paceOffset;
      paceOffset=0;
      continue;
    }
    T*=1+clamp((.265-clearance)*.68,.06,.24);
  }
  return v;
}

// Aim a shot at (tx, tz) with flight time ≈ T, honouring drag, the full Magnus force and net clearance.
// Two unknowns are solved together: the launch elevation (for the flight time) and the horizontal
// speed/heading (for the landing spot); the net clearance is a hard floor on the elevation.
export function solve(p, tx, tz, T, sp = 0, minClear = 0.2, top = 0, rules) {
  const court = courtSettings(rules);
  const v = [(tx - p[0]) / T, (C.R - p[1]) / T + 0.5 * C.G * T, (tz - p[2]) / T];
  const crosses = (p[2] > 0) !== (tz > 0);
  // Don't iteratively add elevation to a full-speed punch from under
  // the tape. Resolve speed and elevation together at a fixed landing.
  if(crosses && Math.abs(p[2])<3.25 && (p[1]<1.32 || minClear>1)){
    return placedArc(p,tx,tz,T,sp,top,0,court,Math.min(.2,minClear),minClear>1?2.45:1.55);
  }
  let vyMin = -1e9;
  for (let it = 0; it < 22; it++) {
    if(v[1]>14)break;
    const r = fly(p, v, top, sp, court);
    if (crosses && r.netY !== null && r.netY < C.NET_H + minClear) {
      v[1] += 0.2 + (C.NET_H + minClear - r.netY) * 1.4; vyMin = v[1]; continue;
    }
    if (r.fenceY !== null) {
      const az = Math.abs(r.fenceZ), top = sideWall(az)[1] + 0.25;
      const throughDoor = az > COURT.doorZ[0] + 0.12 && az < COURT.doorZ[1] - 0.12 && r.fenceY < COURT.doorH - 0.15;
      if (!throughDoor && r.fenceY < top) { v[1] += 0.3 + (top - r.fenceY) * 1.2; vyMin = v[1]; continue; }
    }
    const ex = tx - r.x, ez = tz - r.z;
    const dT = T - r.t;
    if (Math.hypot(ex, ez) < 0.03 && Math.abs(dT) < 0.02) break;
    // elevation for the flight time (never below what the net needs)
    v[1] = Math.max(vyMin, v[1] + dT * C.G * 0.45);
    const d0 = Math.max(0.3, Math.hypot(r.x - p[0], r.z - p[2])), d1 = Math.hypot(tx - p[0], tz - p[2]);
    const a0 = Math.atan2(r.x - p[0], r.z - p[2]), a1 = Math.atan2(tx - p[0], tz - p[2]);
    let da = a1 - a0; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
    const hs = Math.min(42, Math.hypot(v[0], v[2]) * Math.pow(d1 / d0, 0.85));
    const a = Math.atan2(v[0], v[2]) + da;
    v[0] = Math.sin(a) * hs; v[2] = Math.cos(a) * hs;
  }
  // final pass: whatever happened, keep the landing spot (the flight time is the soft goal)
  for (let it = 0; it < 6; it++) {
    // A blocked outside recovery must be allowed to miss the opening.
    if(v[1]>14 || (tz-p[2])*v[2]<0) return placedArc(p,tx,tz,T,sp,top,0,court,.2,2.45);
    const r = fly(p, v, top, sp, court);
    if (crosses && r.netY !== null && r.netY < C.NET_H + minClear) { v[1] += 0.2 + (C.NET_H + minClear - r.netY) * 1.4; continue; }
    const d0 = Math.max(0.3, Math.hypot(r.x - p[0], r.z - p[2])), d1 = Math.hypot(tx - p[0], tz - p[2]);
    if (Math.abs(d1 - d0) < 0.03) break;
    const a0 = Math.atan2(r.x - p[0], r.z - p[2]), a1 = Math.atan2(tx - p[0], tz - p[2]);
    let da = a1 - a0; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
    const hs = Math.min(42, Math.hypot(v[0], v[2]) * Math.pow(d1 / d0, 0.85));
    const a = Math.atan2(v[0], v[2]) + da;
    v[0] = Math.sin(a) * hs; v[2] = Math.cos(a) * hs;
  }
  if(v[1]>14 || (tz-p[2])*v[2]<0) return placedArc(p,tx,tz,T,sp,top,0,court,.2,2.45);
  return v;
}

// Predict the strike in simulation time, independent of RAF and skinning.
// Reacquire after a bounce rather than extrapolating through a wall.
export function racketHit(traj,t,player,team,kind,aim,power){
  const dt=C.DT;
  const to=posAt(traj,t,[]),from=posAt(traj,t-dt,[]);
  const a=posAt(traj,t-6*dt,[]),b=posAt(traj,t-7*dt,[]);
  const predicted=a.map((v,i)=>v+6*(v-b[i]));
  if(Math.hypot(...predicted.map((v,i)=>v-to[i]))>.075){
    const previous=posAt(traj,t-2*dt,[]);
    for(let i=0;i<3;i++)predicted[i]=from[i]+clamp(from[i]-previous[i],-.14,.14);
  }
  return collideBlade({player,team,kind,aim,power,from,to,predicted,dt,radius:C.RS});
}

// Incoming spin at time t, as topspin units relative to the ball's own flight (+ topspin, − backspin)
export function incomingTop(traj, t) {
  if (!traj || !traj.W) return 0;
  const i = Math.min(traj.n - 1, idxAt(traj, t)), P = traj.P, W = traj.W;
  const hit=latestContact(traj,i,t);
  if(hit){
    const vh=Math.hypot(hit.vx,hit.vz)||1e-6;
    return (hit.wx*hit.vz-hit.wz*hit.vx)/(C.W_TOP*vh);
  }
  let first=traj.knots?.get(i);
  while(first?.prev)first=first.prev;
  const vx=(first?.x??P[i*3+3])-P[i*3],vz=(first?.z??P[i*3+5])-P[i*3+2],vh=Math.hypot(vx,vz)||1e-6;
  return (W[i * 3] * (vz / vh) - W[i * 3 + 2] * (vx / vh)) / C.W_TOP;
}

/**
 * Build a shot.
 * kind: serve | drive | volley | slice | lob | drop | chiquita | bajada | smash | bandeja | vibora | por3
 * aim: -1..1 (player's right is +), power 0..1, q: 'perfect'|'good'|'stretch' (timing / reach)
 * inSpd: incoming ball speed (m/s) · inTop: incoming spin (topspin units, + top / − back) · run: hitter's speed (m/s)
 *
 * The ball is aimed at a target (depth, width, flight time, net clearance) and launched by the solver; then the
 * stroke's imperfection is applied as what really goes wrong with a racket: a few tenths of a degree to a couple of
 * degrees of launch angle (net / long), of direction (wide) and a few percent of pace. How large those errors are
 * comes from the timing, the contact height, the incoming pace and spin, the footwork and the racket.
 */
export function makeShot({ rules, kind, p, team, aim = 0, power = 0.5, q = 'good', fx = '', spin = 0, rnd = Math.random, serverX = 0, stype = 'flat', wide, depth:requestedDepth, inSpd = 0, inTop = 0, run = 0, rk = null, dry = false, skill = 1, feet = 0, impact = null, readSpin = 0 }) {
  const court = courtSettings(rules);
  const placed=kind==='serve' && Number.isFinite(wide) && Number.isFinite(requestedDepth);
  const rp = rk ? rk.pow || 0 : 0, rc = rk ? rk.ctl || 0 : 0, rsn = rk ? rk.spn || 0 : 0;   // racket: power, control, spin (-2..2)
  const ts = teamSign(team), rs = rightSign(team);
  if(kind==='serve' && !impact){
    const player={x:p[0]-ts*C.SERVE_X,z:p[2]+ts*.35};
    impact=collideBlade({player,team,kind,aim,power,from:[p[0],p[1]-.7*C.DT,p[2]],
      to:p,predicted:p,dt:C.DT,radius:C.RS});
  }
  if(impact)p=impact.ball;
  const opp = -ts; // opponent z sign
  const by = p[1];
  const ground = kind === 'drive' || kind === 'volley' || kind === 'slice' || kind === 'bajada' || kind === 'chiquita';
  const block = kind === 'volley' || kind === 'drop';
  const touch = kind === 'drop' || kind === 'lob' || kind === 'chiquita' || kind === 'bandeja';
  inTop = clamp(inTop || 0, -4, 4);
  // contact height: a ball at the shoelaces can only be lifted; a ball at chest height can be attacked
  const low = ground && by < 0.5, high = ground && by > 1.1 && by < 1.8;
  let pw = q === 'perfect' ? Math.min(1, power + 0.12) : q === 'stretch' ? power * 0.72 : power;
  if (low) pw = Math.min(pw, 0.4 + by * 0.4);
  if (high) pw = Math.min(1, pw + 0.12);
  if (run > 3) pw *= 1 - Math.min(0.15, 0.05 * (run - 3));   // hitting on the run: no legs under the shot
  // pressure: a fast ball, a stretch, a ball at the shoelaces or a sprint make the reply defensive — less pace,
  // less precision, shorter and higher, so the attacker gets a ball to finish. This is how points are won.
  const pressure = kind === 'serve' || kind === 'por3' ? 0 : clamp(
    clamp((inSpd - 11) / 16, 0, 1) * (kind === 'volley' ? 0.75 : 0.55) + (run > 2.5 ? (run - 2.5) * 0.22 : 0) +
    (q === 'stretch' ? 0.4 : q === 'perfect' ? -0.15 : 0) + (low ? 0.2 : 0), 0, 1);

  // ---- control: the size of the launch errors (radians of elevation; direction and pace scale from it)
  // a touch shot's error doesn't grow with "power" the way a full swing's does: a dejada or chiquita is still a
  // caress at full swipe (it was 18% into the net at full power on a good contact)
  const pwC = kind === 'drop' || kind === 'chiquita' ? Math.min(pw, 0.5) : pw;
  let ctl = q === 'perfect' ? 0.0025 : q === 'good' ? 0.008 + 0.016 * pwC * pwC : 0.024 + 0.016 * pwC;
  ctl *= { smash: 1.7, vibora: 1.3, volley: 1.35, bandeja: 0.8, lob: 0.65, drop: 0.6, chiquita: 0.7, bajada: 0.85, slice: 0.85 }[kind] || 1;
  if (kind === 'serve') ctl *= stype === 'kick' ? 0.36 : stype === 'slice' ? 0.4 : 0.36;
  if (low && q !== 'perfect') ctl *= 1.35;
  if (high) ctl *= 0.85;
  if (kind === 'volley') ctl *= 1 + Math.max(0, inSpd - 20) * 0.015;         // a hard ball at the net is hard to tame (and see pressure)
  else if (ground) ctl *= 1 + Math.max(0, inSpd - 26) * 0.02;
  if (block) ctl *= 1 + 0.07 * Math.abs(inTop);                              // a heavily spinning ball is hard to block
  if (run > 2.5) ctl *= 1 + 0.16 * (run - 2.5);                              // on the run
  else if (run < 0.6 && q !== 'stretch') ctl *= 0.85;                        // set, balanced
  ctl *= Math.max(0.5, 1 - 0.09 * rc);                                       // racket control
  ctl *= 1 + 0.7 * pressure;
  pw *= 1 - 0.4 * pressure;                                                  // (after the control: going for power still costs precision)
  ctl *= skill;                                                              // the player's own consistency (bots by level)

  let tx = rs * aim * 4.45, depth = 7.5, T = 1, clear = 0.22, sp = rs * spin;
  let sv = 0, bx = 0, paceOffset=0;
  const {transfer,pace,brush}=strikeResponse(strokes[kind] || strokes.drive,q,run,rc,inSpd,inTop,pw,impact);
  let tp = brush + (fx === 'fire' ? 0.8 : 0);
  if (kind === 'drive') tp += pw * 0.6;   // a full swing brushes up: more pace, more dip
  if (low) tp += 0.5;
  // the incoming spin carries over, reversed by the change of direction: block a topspin ball and it leaves with
  // backspin; a full swing mostly overrides it
  const keep = { volley: 0.45, drop: 0.35, slice: 0.2, lob: 0.2, chiquita: 0.2, drive: 0.15, bandeja: 0.15, bajada: 0.1, vibora: 0.1, smash: 0.05 }[kind] || 0;
  tp -= keep * inTop;
  // racket spin: topspin shots brush up more, cut shots bite more
  if (rsn) tp += (kind === 'drive' || kind === 'lob' || kind === 'bajada' || kind === 'chiquita' || kind === 'smash' ? 0.18 : kind === 'slice' || kind === 'drop' || kind === 'bandeja' || kind === 'vibora' || kind === 'volley' ? -0.18 : 0) * rsn;

  switch (kind) {
    case 'serve': {
      bx = -(Math.sign(serverX) || 1);
      const off = aim * rs * bx; // aiming "outward" from the box center
      tx = bx * clamp(2.5 + off * 2.6, 0.15, 4.5);
      const dist = Math.hypot(tx - p[0], 6 * opp - p[2]);
      // three serves: flat (pace), cortado (backspin and slice: skids low, curls away), liftado (topspin: kicks
      // high and deep toward the glass)
      if (stype === 'slice') { tp = -2.2; depth = 3.6 + pw * 2.6; T = dist / (11 + pw * 5); clear = 0.12; sp = 2.2 * bx; }
      else if (stype === 'kick') { tp = 1.7; depth = 4.6 + pw * 2.0; T = Math.hypot(tx - p[0], depth * opp - p[2]) / (12.5 + pw * 5); clear = 0.22; sp = 0; }
      else { tp = -0.3; depth = 3.8 + pw * 2.45; T = dist / (13.5 + pw * 7); clear = 0.14 - pw * 0.04; sp = 0; }   // all pace, more risk
      // a wide serve is the side-glass serve: after the bounce it has to meet the side GLASS (6+ m from the net),
      // not the mesh in front of it — a ball touching the mesh after the bounce is a fault. Aimed wide, it is
      // played a little deeper so it runs into the glass (it used to bounce at the line and die in the mesh).
      {
        const ax = Math.abs(tx) + (stype === 'slice' ? 1.1 : 0), dirR = Math.abs(tx - p[0]) / Math.max(1, Math.abs(depth * opp - p[2]));
        if (ax > 3.2 && dirR > 0.05) {
          const need = Math.min(6.2, 6.35 - Math.max(0, 4.95 - ax) / dirR);
          if (need > depth) { const d0 = Math.hypot(tx - p[0], depth * opp - p[2]); depth = need; T *= Math.hypot(tx - p[0], depth * opp - p[2]) / d0; }
        }
      }
      if(placed){
        const target=serviceTarget(wide,requestedDepth,team,serverX);
        tx=target[0];depth=Math.abs(target[1]);
        const maxPace=stype==='slice'?16:stype==='kick'?17.5:20.5;
        T=Math.hypot(tx-p[0],target[1]-p[2])/maxPace;
        // A short placement must already climb high over the net. Limit
        // the additional loft there, leaving more range on deep serves.
        paceOffset=(1-pw)*Math.min(.4,.046+.065*depth)/(1+.055*rp);
        // Limit side curl on a very short loft, especially at the glass.
        sp*=Math.min(1,depth/3);
        tp*=Math.min(1,depth/1.6);
      }
      sv = 1;
      break;
    }
    case 'drive': case 'volley': {
      depth = kind === 'volley' ? 5 + pw * 2.8 : 6.2 + pw * 2.2;
      const spd = (kind === 'volley' ? 10.5 : 13) + pw * (kind === 'volley' ? 6 : 8.5) + (fx === 'fire' ? 7 : 0) + pace;
      const dist = Math.hypot(tx - p[0], depth * opp - p[2]);
      T = Math.max(0.42, dist / spd);
      if (kind === 'volley') clear = by < 0.8 ? 0.26 : by > 1.05 ? 0.12 : 0.18;   // above the tape it can be punched flat
      if (feet && kind === 'volley' && by >= 0.75) {   // only a ball met above the knee can be hit DOWN at the feet
        // a los pies: a dipping volley that reaches the net player below the knee — they can only lift it
        depth = clamp(feet, 2.6, 6.5); T = Math.max(0.36, Math.hypot(tx - p[0], depth * opp - p[2]) / (spd + 1)); clear = 0.08; tp += 0.6;
      } else if (kind === 'volley' && by > 1.15 && Math.abs(p[2]) < 4.2 && pressure < 0.4) {
        // put-away: a high ball at the net is hit down and away, hard and short across the court
        depth = 4.2 + pw * 2; T = Math.max(0.3, Math.hypot(tx - p[0], depth * opp - p[2]) / (spd + 5)); clear = 0.1;
      }
      else clear = (low ? 0.3 : 0.18) - pw * 0.06;
      break;
    }
    case 'slice': {
      // cortado: heavy backspin, flat and low over the net; skids on the turf and dies off the glass
      depth = 6.2 + pw * 2.2;
      const spd = 11 + pw * 5.5 + pace * 0.6;
      const dist = Math.hypot(tx - p[0], depth * opp - p[2]);
      T = Math.max(0.5, dist / spd);
      clear = low ? 0.28 : 0.17;
      break;
    }
    case 'bajada': {
      // bajada de pared: the ball came off the back glass and sits up — step in and attack it down the court
      depth = 6.6 + pw * 1.8;
      const spd = 15 + pw * 8 + (fx === 'fire' ? 7 : 0) + pace * 0.5;
      const dist = Math.hypot(tx - p[0], depth * opp - p[2]);
      T = Math.max(0.38, dist / spd);
      clear = 0.16 - pw * 0.04;
      break;
    }
    case 'chiquita': {
      // chiquita: a soft, dipping ball from the back that skims the net and dies at the feet of the net players
      // (they stand ~2–3 m off the net): 40–50 km/h, landing 2–3.2 m past the net, only a touch of topspin
      depth = 2 + pw * 1.2;
      const dist = Math.hypot(tx - p[0], depth * opp - p[2]);
      T = Math.max(0.55, dist / (11 + pw * 2.5));
      clear = 0.18;
      break;
    }
    case 'lob':
      depth = 8.1 + pw * 0.9; T = 1.9 + pw * 0.5; clear = 1.5; break;
    case 'drop':
      depth = 1.3 + pw * 1.0; T = 0.85 + (1 - pw) * 0.25; clear = 0.14; break;
    case 'bandeja':
      depth = 7.4 + pw * 1.3; T = 1.12 - pw * 0.18; clear = 0.25; break;
    case 'vibora':
      depth = 7 + pw * 1.5; T = 0.72 - pw * 0.12; clear = 0.2; sp = rs * (aim >= 0 ? -3.5 : 3.5); break;
    case 'smash':
      // 70–110 km/h at the net (measured smashes reach 105–135; the game keeps them returnable off the glass);
      // from the back of the court there is no angle to hit down through, so the same swing carries much less pace
      depth = 5 + pw * 1.8; T = (0.52 - pw * 0.16) * (1 + Math.max(0, Math.abs(p[2]) - 3.5) * 0.1); clear = 0.18; break;
    case 'por3':
      tx = (aim >= 0 ? rs : -rs) * 1.9; depth = 5.4; T = 0.33 * (1 + Math.max(0, Math.abs(p[2]) - 3.5) * 0.1); clear = 0.25; sp = 0; break;
  }
  // under pressure the ball falls short and floats: a defensive reply
  if (pressure > 0 && kind !== 'drop' && kind !== 'chiquita' && kind !== 'smash' && kind !== 'vibora') {
    depth -= 2.2 * pressure;
    if (ground) { clear += 0.35 * pressure; T *= 1 + 0.25 * pressure; }
  }
  // racket power: pace on hit shots (placed touch shots keep their timing)
  if (rp && kind !== 'lob' && kind !== 'drop' && kind !== 'chiquita' && kind !== 'por3') T /= 1 + 0.035 * rp;
  // A glancing impact loses normal velocity. Feed it to the flight solver
  // so clearance and the bot's dry planning use the same reduced impulse.
  if(kind!=='serve' && kind!=='por3'){
    T/=Math.max(.55,transfer);
    depth*=1-(1-transfer)*(touch?0.42:0.83);
  }
  const exact = kind === 'por3' || placed;
  let tz = kind === 'serve' ? opp * depth : opp * clamp(depth, 0.7, 9.6);
  if (kind !== 'serve') tx = clamp(tx, -4.6, 4.6);
  // Open the face into heavy backspin. Pro players absorb part of
  // the incoming rotation, especially when blocking a low slice.
  if(readSpin && ground){
    clear+=readSpin*(.055+Math.max(0,-inTop)*.045);
    T*=1+readSpin*clamp((1.12-by)*.32,0,.15);
  }
  const distance=Math.abs(p[2]);
  // Turbo is a faster release on attacking strokes. Preserve the serve
  // target and the airtime of a defensive lob or a soft drop.
  if (!sv && !touch) T/=court.pace;
  const pickup=kind!=='serve' && distance<3.25 && by<1.32;
  if(pickup){
    // Give up depth and width as the available launch angle closes.
    // Use this same budget when comparing candidates before the hit.
    const lift=1.15-C.NET_H*(1-court.netScale);
    const steep=clamp((lift-by)/Math.max(.1,distance),0,1);
    const depthLimit=(kind==='lob'?21:8)*distance/Math.max(.12,lift-by);
    tz=opp*Math.min(Math.abs(tz),Math.max(.85,depthLimit-distance),9.2-4*steep);
    tx=clamp(tx,-4.45+steep,4.45-steep);
    T=Math.max(T,Math.hypot(tx-p[0],tz-p[2])/(16-8*steep));
    T=Math.min(T,kind==='lob'?2.45:1.55);
    ctl=Math.min(ctl,.033);
  }
  // The aim aid compensates most of a crosswind. Leave up to 65 cm
  // drift on long balls; a placed serve stays exactly on the marker.
  if (!sv && court.windX) tx+=clamp(.10*court.windX*T*T,-.65,.65);
  if (dry) return { kind, tx, tz, T, clear, pw, pressure, by };   // the plan only (tactics): where and how fast, no flight solved
  if(impact && !exact){
    const bite=impact.impulse*impact.oblique;
    tp+=clamp(impact.y*3.1*bite,-.34,.34);
    sp+=clamp(impact.x*4.2*bite,-.47,.47);
    if(impact.friction && kind!=='serve'){
      // Convert the signed brush into a small adjustment to the
      // stroke's authored spin. Touch shots absorb more of the slip.
      const k=touch?.12:.23;
      tp+=clamp(impact.friction[1]*k,-.23,.23);
      sp+=clamp(impact.friction[0]*k,-.26,.26);
    }
  }
  if(pickup){
    // Keep a steep lift from curling back onto the hitter's side.
    sp=clamp(sp,-.55,.55);
    tp=clamp(tp,-.7,.7);
  }
  const v = placed ? placedArc(p,tx,tz,T,Math.round(sp*100)/100,Math.round(tp*100)/100,paceOffset,court)
    : solve(p, tx, tz, T, sp, clear, tp, rules);
  if(impact && !exact){
    // Retain assist for trajectory and clearance. Transfer the measured
    // normal impulse and a bounded tangential impulse into the launch.
    const n=impact.normal,blade=impact.surface||impact.velocity;
    const vn=v[0]*n[0]+v[1]*n[1]+v[2]*n[2];
    const exit=impact.normalSpeed+impact.impulse/.058-impact.closing;
    const correction=clamp(exit-vn,-.45*Math.abs(vn),.32*Math.abs(vn))*(touch?.075:.16);
    const slip=clamp(impact.impulse*.26,0,.42);
    for(let i=0;i<3;i++){
      const tangent=slip*(blade[i]-n[i]*impact.normalSpeed)*.11;
      const drag=kind!=='serve' && impact.friction?impact.friction[i]*(touch?.055:.115):0;
      v[i]+=(n[i]*correction+tangent+drag)*(pickup ? .4 : 1);
    }
  }

  // ---- the stroke's imperfection, as launch errors
  if (!exact) {
    const gs = () => (rnd() + rnd() + rnd() - 1.5) * 2;   // ≈ normal, σ = 1, never beyond ±3
    let ePitch = gs() * ctl, eYaw = gs() * ctl * 1.2, eSpd = gs() * ctl * (touch ? 2.8 : 1.8);
    // the incoming spin pushes the ball off the face: topspin kicks it up (long), backspin drags it down (net)
    ePitch += (block ? 0.009 : kind === 'serve' ? 0 : 0.003) * inTop * (1-.75*readSpin);
    // a rushed flat swing at a low ball sometimes closes the face: the ball dips into the tape or the net
    if ((ground || kind === 'smash') && kind !== 'chiquita' && q !== 'perfect') {   // (a chiquita is a soft touch, not a flat swing)
      const k = rnd();
      ePitch -= k * k * k * (q === 'stretch' ? 0.06 : 0.03) * (0.3 + pw) * (low ? 1.7 : 1) * Math.max(0.5, 1 - 0.09 * rc);
    }
    if(pickup)ePitch=clamp(ePitch,-.07,.07);
    const vh = Math.hypot(v[0], v[2]), spd0 = Math.hypot(vh, v[1]) * (1 + eSpd);
    const th = Math.atan2(v[1], vh) + ePitch, yaw = Math.atan2(v[0], v[2]) + eYaw;
    v[0] = Math.sin(yaw) * Math.cos(th) * spd0; v[2] = Math.cos(yaw) * Math.cos(th) * spd0; v[1] = Math.sin(th) * spd0;
  }
  const contact=impact?{centre:impact.centre,velocity:impact.velocity,side:impact.side,yaw:impact.yaw,
    tilt:impact.tilt,pitch:impact.pitch,x:impact.x,y:impact.y,
    impulse:impact.impulse,effort:impact.effort,timeBack:impact.timeBack}:undefined;
  return { ...(rules?{rules:normalizeRules(rules)}:{}), ...(contact?{contact}:{}), p: p.map((a) => Math.round(a * 1000) / 1000), v: v.map((a) => Math.round(a * 1000) / 1000), sp: Math.round(sp * 100) / 100, tp: Math.round(tp * 100) / 100, team, kind, st: sv ? stype : '', fx, sv, bx, sd: 1 + Math.floor(rnd() * 99998) };
}

/**
 * Find a good place/time for a player of `team` to intercept the ball.
 * Returns { i, t, x, z, y } (stand point) or null.
 */
export function intercept(traj, team, from, speed, now, reaction = 0.1, step = 3, proRead = false) {
  if (!traj) return null;
  const rs = rightSign(team), ts = teamSign(team);
  // The missing distance while accelerating from rest is approximately
  // v²/(2a). Account only for the difference from the standard surface.
  const grip=courtSettings(traj.shot.rules).grip;
  const tractionDelay=Math.min(speed,6.25)/60*(1/grip-1);
  const i0 = idxAt(traj, now + reaction);
  let best = null, bestScore = -1e9;
  for (let i = i0; i <= traj.n; i += step) {
    if (!traj.LIVE[i]) break;
    if (!hittableIdx(traj, i, team)) continue;
    const bx = traj.P[i * 3], by = traj.P[i * 3 + 1], bz = traj.P[i * 3 + 2];
    const b = traj.B[i];
    if(by>2.6)continue; // above the shared arm reach
    // At either doorway take a backhand if it saves a trip outside.
    const door=Math.abs(bx)>C.W && Math.abs(bx)<C.W+.46 && inDoor(Math.abs(bz),by);
    const out = !door && Math.abs(bx) > C.W + 0.05;   // a ball still touching the side glass is played from inside, not via the door
    // Approach on the nearer side of the body. Prefer the normal
    // forehand stance when no additional step is necessary.
    const highLob=proRead && traj.shot.kind==='lob' && !door && by>1.75;
    const hand=door?Math.sign(bx):proRead && (bx-from[0])*rs<-.24?-rs:rs;
    // The overhead strike is above the racket shoulder, not at the
    // waist-height forehand/backhand offset. Match prepareBlade's anchor.
    const sx=clamp(bx-(highLob?rs*.2:hand*.45),out?-OUT_X:-4.7,out?OUT_X:4.7);
    const sz = ts * clamp(ts * bz + .35, .5, door ? .9 : out ? OUT_Z : 9.75);
    const t = traj.t0 + i * C.DT;
    const avail = t - now - reaction;
    // inside ↔ outside only through your half of the opening at the net, on that side
    const fromIn = Math.abs(from[0]) < C.W + 0.05, toIn = Math.abs(sx) < C.W + 0.05;
    let dist = Math.hypot(sx - from[0], sz - from[1]);
    if (fromIn !== toIn) { const dx = Math.sign(toIn ? from[0] : sx) * C.W, dz = ts * 0.66; dist = Math.hypot(dx - from[0], dz - from[1]) + Math.hypot(sx - dx, sz - dz); }
    const spare=avail-dist/speed-tractionDelay*Math.min(1,dist);
    if (spare < (proRead?-.095:-.05)) continue;
    let score;
    if (by > 1.85) score = 0.75 - Math.abs(by - 2.3) * 0.5;            // overhead
    else score = 1 - Math.abs(by - 1.0) / 1.1;                          // groundstroke
    if (b === 1) score += 0.25;
    // Take the second hop if the first was awkward or out of reach.
    if (b === 2) score -= .13;
    if (b === 0 && Math.abs(bz) > 5) score -= 0.5;                      // deep volleys are awkward
    if (b === 0 && Math.abs(bz) < 4.6 && by > 0.6 && by < 1.85 && Math.abs(from[1]) < 5.5) score += 0.4;   // at the net: volley it, keep the net
    if(proRead){
      // Prefer a clean volley or a rising ball to one already running
      // away from the face after the back glass. Leave braking room.
      const forward=(traj.P[i*3+2]-traj.P[(i-1)*3+2])*ts/C.DT;
      score-=clamp((-forward-1.6)*.18,0,1.9);
      score-=clamp((.14-spare)*2.7,0,.7);
      if(!b && by>.82 && by<2.45 && Math.abs(bz)<6.2)score+=.34;
      if(highLob && !b && by>1.92 && by<2.45){
        // A balanced descending ball can be taken overhead. If the
        // retreat is rushed leave it for the bounce or the glass instead.
        const margin=clamp((spare-.04)/.28,0,1);
        score+=margin*(1.34-Math.abs(by-2.18)*.9);
      }
      if(by>2.48)score-=.34;
    }
    score -= (t - now) * 0.12;
    if (score > bestScore) { bestScore = score; best = { i, t, x: sx, z: sz, y: by, b, bx, bz }; }
  }
  return best;
}
