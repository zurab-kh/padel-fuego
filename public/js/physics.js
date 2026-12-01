// PADEL FUEGO — deterministic ball physics + padel rules.
// World: x = width (-5..5), y = up, z = length (-10..10). Net at z = 0.
// Team 0 lives at z > 0, team 1 at z < 0.

export const C = {
  W: 5, L: 10, NET_H: 0.88, R: 0.06, G: 9.8, DT: 1 / 240,
  SERVICE: 6.95, BACK_GLASS: 3, BACK_TOP: 4, MAX_T: 7,
  KD: 0.018,   // quadratic air drag (1/m)
  KM: 0.11,    // Magnus factor per unit of topspin
};

// one free-flight integration step (gravity, drag, Magnus, side spin); mutates s = {vx,vy,vz,top,side}
function aero(s, dt) {
  const sp = Math.hypot(s.vx, s.vy, s.vz), d = C.KD * sp * dt;
  s.vx -= s.vx * d; s.vy -= s.vy * d; s.vz -= s.vz * d;
  s.vy -= C.G * dt + C.KM * s.top * Math.hypot(s.vx, s.vz) * dt;
  s.vx += s.side * dt;
  s.side *= 0.996; s.top *= 0.9992;
}

export const sideOf = (z) => (z > 0 ? 0 : 1);
export const teamSign = (t) => (t === 0 ? 1 : -1);      // +z for team 0
export const rightSign = (t) => (t === 0 ? 1 : -1);     // player's right in world x
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function hr(a, b) {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// Court enclosure (FIP stepped variant): back walls 3 m glass + 1 m mesh; each side has
// 2 m of 3 m glass and 2 m of 2 m glass at both ends, the middle 12 m is 3 m welded mesh
// with an access door (1 m wide, 2 m high) in each half. Posts every 2 m.
export const COURT = { doorZ: [1.9, 2.9], doorH: 2.0, postEvery: 2 };
export function sideWall(az) {
  if (az >= 8) return [3, 4];
  if (az >= 6) return [2, 3];
  return [0, 3];
}
const glassE = (vn) => clamp(0.72 - 0.012 * vn, 0.42, 0.68);
const inDoor = (az, y) => az >= COURT.doorZ[0] && az <= COURT.doorZ[1] && y < COURT.doorH;
const nearPost = (u) => Math.abs(u - Math.round(u / COURT.postEvery) * COURT.postEvery) < 0.07;

/**
 * Simulate a shot from its start until MAX_T, with padel rules.
 * shot: { t0, p:[x,y,z], v:[vx,vy,vz], sp (lateral accel), team, kind, fx, sv (serve), bx (serve box x sign) }
 */
export function computeTraj(shot) {
  const DT = C.DT, n = Math.ceil(C.MAX_T / DT);
  const P = new Float32Array((n + 1) * 3);
  const B = new Int8Array(n + 1);
  const LIVE = new Uint8Array(n + 1);
  const events = [];
  let x = shot.p[0], y = shot.p[1], z = shot.p[2];
  let vx = shot.v[0], vy = shot.v[1], vz = shot.v[2];
  const air = { vx: 0, vy: 0, vz: 0, top: shot.tp || 0, side: shot.sp || 0 };
  const team = shot.team, recv = 1 - team;
  let crossed = sideOf(z) === recv;
  let bounces = 0, floorCount = 0, exited = false, outcome = null;
  let wallCool = 0;

  const setOutcome = (i, winner, reason) => {
    if (outcome) return;
    outcome = { t: i * DT, winner, reason, fault: !!shot.sv && winner === recv };
  };
  const seed = (shot.sd || 1) % 100000;
  const rr = (i, k) => hr(seed * 0.0137 + i * 0.371, k * 1.731 + seed * 0.0029);
  let stuck = false, netTouched = false;
  const wallHit = (i, kind, side, px, py, pz, nx, nz, speed) => {
    events.push({ t: i * DT, type: kind, p: [px, py, pz], n: [nx, 0, nz], speed });
    if (outcome) return;
    const glass = kind === 'glass';
    if (side === recv && bounces === 0) setOutcome(i, recv, 'pared');          // opponent's wall before the bounce
    else if (side === team && !glass && !crossed) setOutcome(i, recv, 'propia'); // own fence: lose the point
    else if (shot.sv && !glass && bounces >= 1) setOutcome(i, recv, 'malla');    // serve touching the fence
    else if (stuck && bounces >= 1) setOutcome(i, team, 'enganchada');          // stuck in the fence
  };
  // Welded mesh swallows pace and scatters the ball; posts and frames kick it hard and wild.
  // Deterministic per shot (seeded), so every client sees the same bounce.
  const fenceBounce = (i, vn, vt, vyy, hard) => {
    const r1 = rr(i, 1), r2 = rr(i, 2), r3 = rr(i, 3), r4 = rr(i, 4), r5 = rr(i, 5);
    const an = Math.abs(vn);
    if (hard) return [-vn * (0.5 + 0.35 * r1), vt * 0.6 + (r2 - 0.5) * 0.9 * an, vyy * 0.6 + (r3 - 0.2) * 0.5 * an];
    return [-vn * (0.08 + 0.3 * r1), vt * (0.2 + 0.45 * r2) + (r3 - 0.5) * (1.5 + an * 0.15), vyy * (0.1 + 0.5 * r4) + (r5 - 0.55) * (1.5 + an * 0.2)];
  };

  for (let i = 0; i <= n; i++) {
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    B[i] = bounces; LIVE[i] = outcome ? 0 : 1;
    if (i === n) break;

    if (stuck) { x += 0; continue; }
    air.vx = vx; air.vy = vy; air.vz = vz;
    const rolling = y <= C.R + 1e-4 && vy === 0;
    if (!rolling) aero(air, DT); else { air.vx *= 0.994; air.vz *= 0.994; }
    vx = air.vx; vy = air.vy; vz = air.vz;
    let nx = x + vx * DT, ny = y + vy * DT, nz = z + vz * DT;
    if (wallCool > 0) wallCool--;

    // Net
    if (!exited && (z > 0) !== (nz > 0) && Math.abs(nx) < C.W) {
      const f = z / (z - nz);
      const yc = y + (ny - y) * f;
      if (yc < C.NET_H + C.R * 0.5) {
        const inV = vz, inS = Math.hypot(vx, vy, vz);
        nz = (z > 0 ? 1 : -1) * C.R * 1.5;
        vz = -vz * 0.18; vx *= 0.5; vy = Math.min(vy, 0) * 0.3;
        events.push({ t: i * DT, type: 'net', p: [nx, yc, 0], vz: inV, speed: inS });
        netTouched = true;
      } else {
        if (yc < C.NET_H + C.R * 1.6) { // clipped the tape: loses pace, pops up a little
          netTouched = true; vz *= 0.8; vx *= 0.9; vy = Math.max(vy, 0) * 0.5 + 0.6;
          events.push({ t: i * DT, type: 'tape', p: [nx, C.NET_H, 0], vz, speed: Math.hypot(vx, vy, vz) });
        }
        if (sideOf(nz) === recv) crossed = true;
        else if (crossed && !outcome) setOutcome(i, bounces >= 1 ? team : recv, bounces >= 1 ? 'vuelve' : 'fuera');
      }
    }

    // Floor
    if (ny < C.R && vy < 0) {
      ny = C.R;
      const impact = -vy;
      const tp = air.top;
      let e = clamp(0.84 - 0.011 * impact - 0.035 * tp, 0.5, 0.84), fr = clamp(0.77 + 0.07 * tp - 0.004 * impact, 0.38, 0.93);
      air.top *= 0.45; air.side *= 0.5;
      if (floorCount === 0 && shot.kind === 'drop') { e = 0.5; fr = 0.42; }
      if (floorCount === 0 && shot.kind === 'bandeja') { e = 0.62; fr = 0.8; }
      if (floorCount === 0 && shot.fx === 'por3' && !exited && sideOf(nz) === recv) {
        vy = 13.2; vx = (nx >= 0 ? 1 : -1) * 7.8; vz *= 0.3;
      } else {
        vy = impact * e; vx *= fr; vz *= fr;
      }
      if (Math.abs(vy) < 0.7) vy = 0;
      if (!exited) events.push({ t: i * DT, type: 'floor', p: [nx, ny, nz], speed: impact });
      if (!outcome && !exited) {
        const s = sideOf(nz);
        if (!crossed) setOutcome(i, recv, 'net');
        else if (s === recv) {
          bounces++;
          if (bounces === 1 && shot.sv) {
            const inBox = Math.abs(nz) <= C.SERVICE && Math.abs(nx) <= C.W && Math.sign(nx || 1) === shot.bx;
            if (!inBox) setOutcome(i, recv, 'saque');
            else if (netTouched && !outcome) { outcome = { t: i * DT, winner: -1, reason: 'let', fault: false }; }
          }
          if (bounces >= 2) setOutcome(i, team, 'doble');
        } else setOutcome(i, bounces >= 1 ? team : recv, bounces >= 1 ? 'vuelve' : 'fuera');
      }
      if (vy === 0 && !outcome && bounces === 1) setOutcome(i, team, 'doble');
      floorCount++;
    } else if (ny <= C.R + 1e-4 && vy === 0) {
      ny = C.R; vx *= 0.992; vz *= 0.992;
    }

    // Walls
    if (!exited) {
      const az = Math.abs(nz), ax = Math.abs(nx);
      // back wall: glass to 3 m, mesh to 4 m
      if (az > C.L - C.R && ax <= C.W && Math.sign(nz) * vz > 0 && ny <= C.BACK_TOP) {
        const sp0 = Math.hypot(vx, vy, vz);
        const glass = ny <= C.BACK_GLASS - 0.03;
        const hard = !glass && (nearPost(nx + C.W) || ny < C.BACK_GLASS + 0.06);
        nz = Math.sign(nz) * (C.L - C.R);
        if (glass) { const vn = Math.abs(vz); vz = -vz * glassE(vn); vx *= 0.86; vy = vy * 0.86 + clamp(air.top * 0.07 * vn, -2, 2); air.top *= 0.5; }
        else { [vz, vx, vy] = fenceBounce(i, vz, vx, vy, hard); air.top = 0; air.side = 0; if (!hard && rr(i, 6) < 0.04) stuck = true; }
        wallHit(i, glass ? 'glass' : hard ? 'post' : 'mesh', sideOf(nz), nx, ny, nz, 0, -Math.sign(nz), sp0);
        if (stuck) { vx = vy = vz = 0; events.push({ t: i * DT, type: 'stuck', p: [nx, ny, nz] }); }
      }
      // side walls
      const [gTop, mTop] = sideWall(Math.abs(nz));
      if (Math.abs(nx) > C.W - C.R && Math.abs(nz) <= C.L && Math.sign(nx) * vx > 0 && ny <= mTop && !inDoor(Math.abs(nz), ny)) {
        const sp0 = Math.hypot(vx, vy, vz);
        const glass = ny <= gTop - 0.03;
        const hard = !glass && (nearPost(Math.abs(nz)) || Math.abs(ny - gTop) < 0.06 || Math.abs(Math.abs(nz) - COURT.doorZ[0]) < 0.06 || Math.abs(Math.abs(nz) - COURT.doorZ[1]) < 0.06);
        nx = Math.sign(nx) * (C.W - C.R);
        if (glass) { const vn = Math.abs(vx); vx = -vx * glassE(vn); vz *= 0.86; vy = vy * 0.86 + clamp(air.top * 0.05 * vn, -1.5, 1.5); air.top *= 0.5; }
        else { [vx, vz, vy] = fenceBounce(i, vx, vz, vy, hard); air.top = 0; air.side = 0; if (!hard && rr(i, 6) < 0.04) stuck = true; }
        wallHit(i, glass ? 'glass' : hard ? 'post' : 'mesh', sideOf(nz), nx, ny, nz, -Math.sign(nx), 0, sp0);
        if (stuck) { vx = vy = vz = 0; events.push({ t: i * DT, type: 'stuck', p: [nx, ny, nz] }); }
      }
      if (Math.abs(nx) > C.W + 0.35 || Math.abs(nz) > C.L + 0.35) {
        exited = true;
        const door = Math.abs(nx) > C.W && inDoor(Math.abs(nz), ny);
        events.push({ t: i * DT, type: 'exit', p: [nx, ny, nz] });
        if (!outcome) setOutcome(i, bounces >= 1 ? team : recv, bounces >= 1 ? (door ? 'puerta' : Math.abs(nz) > C.L ? 'por4' : 'por3') : 'fuera');
      }
    }

    x = nx; y = ny; z = nz;
  }
  if (!outcome) setOutcome(n, bounces >= 1 ? team : recv, 'tiempo');
  return { shot, P, B, LIVE, events, outcome, n, t0: shot.t0 };
}

export function idxAt(traj, t) {
  return clamp(Math.floor((t - traj.t0) / C.DT), 0, traj.n);
}

export function posAt(traj, t, out) {
  const f = (t - traj.t0) / C.DT;
  const i = clamp(Math.floor(f), 0, traj.n - 1);
  const a = clamp(f - i, 0, 1), P = traj.P;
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
  if (b > 1) return false;
  if (traj.shot.sv && b < 1) return false;
  return y >= 0.1 && y <= 2.95 && Math.abs(z) < C.L;
}

// Free flight until the ball comes down to the floor: landing point, time, height over the net.
function fly(p, v, top, side) {
  const st = { vx: v[0], vy: v[1], vz: v[2], top, side };
  let x = p[0], y = p[1], z = p[2], t = 0, netY = null;
  for (let k = 0; k < 1500; k++) {
    aero(st, C.DT);
    const nz = z + st.vz * C.DT;
    if ((z > 0) !== (nz > 0) && netY === null) netY = y;
    x += st.vx * C.DT; y += st.vy * C.DT; z = nz; t += C.DT;
    if (y <= C.R && st.vy < 0) break;
  }
  return { x, z, t, netY };
}

// Aim a shot at (tx, tz) with roughly flight time T, honouring drag, spin and net clearance.
export function solve(p, tx, tz, T, sp = 0, minClear = 0.2, top = 0) {
  const v = [(tx - p[0]) / T, (C.R - p[1]) / T + 0.5 * C.G * T, (tz - p[2]) / T];
  const crosses = (p[2] > 0) !== (tz > 0);
  for (let it = 0; it < 14; it++) {
    const r = fly(p, v, top, sp);
    if (crosses && r.netY !== null && r.netY < C.NET_H + minClear) { v[1] += 0.25 + (C.NET_H + minClear - r.netY) * 1.2; continue; }
    const ex = tx - r.x, ez = tz - r.z;
    if (Math.hypot(ex, ez) < 0.04) break;
    const d0 = Math.max(0.3, Math.hypot(r.x - p[0], r.z - p[2])), d1 = Math.hypot(tx - p[0], tz - p[2]);
    const a0 = Math.atan2(r.x - p[0], r.z - p[2]), a1 = Math.atan2(tx - p[0], tz - p[2]);
    let da = a1 - a0; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
    const hs = Math.min(40, Math.hypot(v[0], v[2]) * Math.pow(d1 / d0, 0.85));
    const a = Math.atan2(v[0], v[2]) + da;
    v[0] = Math.sin(a) * hs; v[2] = Math.cos(a) * hs;
  }
  return v;
}

/**
 * Build a shot.
 * kind: serve | drive | volley | lob | drop | smash | bandeja | vibora | por3
 * aim: -1..1 (player's right is +), power 0..1, q: 'perfect'|'good'|'stretch'
 */
export function makeShot({ kind, p, team, aim = 0, power = 0.5, q = 'good', fx = '', spin = 0, rnd = Math.random, serverX = 0 }) {
  const ts = teamSign(team), rs = rightSign(team);
  const opp = -ts; // opponent z sign
  const by = p[1];
  const ground = kind === 'drive' || kind === 'volley';
  // contact height: a ball at the shoelaces can only be lifted; a ball at chest height can be attacked
  const low = ground && by < 0.5, high = ground && by > 1.1 && by < 1.8;
  let pw = q === 'perfect' ? Math.min(1, power + 0.12) : q === 'stretch' ? power * 0.72 : power;
  if (low) pw = Math.min(pw, 0.4 + by * 0.4);
  if (high) pw = Math.min(1, pw + 0.12);
  // risk: error grows with pace; a perfectly timed ball goes exactly where it was aimed
  let err = q === 'perfect' ? 0.08 : q === 'good' ? 0.22 + 0.8 * pw * pw : 0.85 + 0.5 * pw;
  if (kind === 'smash' || kind === 'vibora') err *= 1.25;
  if (low && q !== 'perfect') err *= 1.3;
  if (kind === 'drop' || kind === 'bandeja') err *= 0.75;
  if (kind === 'lob') err *= 0.8;
  const g = () => (rnd() + rnd() - 1) * 1.25; // triangular -1.25..1.25, small errors far more likely than big ones
  const jx = g() * err, jz = g() * err;
  let tx = rs * aim * 4.45, depth = 7.5, T = 1, clear = 0.22, sp = rs * spin;
  let sv = 0, bx = 0;
  const TOP = { serve: -0.3, drive: 1.0, volley: -0.5, lob: 0.5, drop: -1.6, bandeja: -1.1, vibora: -0.6, smash: 0.3, por3: 0 };
  let tp = (TOP[kind] ?? 0) + (fx === 'fire' ? 0.8 : 0);
  if (kind === 'drive') tp += pw * 0.6;   // a full swing brushes up: more pace, more dip
  if (low) tp += 0.5;

  switch (kind) {
    case 'serve': {
      bx = -(Math.sign(serverX) || 1);
      const off = aim * rs * bx; // aiming "outward" from the box center
      tx = bx * clamp(2.5 + off * 2.6, 0.15, 5.4) + jx * 0.35;
      depth = 3.4 + pw * 3.2 + jz * 0.42;
      const dist = Math.hypot(tx - p[0], depth * opp - p[2]);
      T = dist / (10.5 + pw * 6);
      clear = 0.1; sv = 1; sp = 0;
      break;
    }
    case 'drive': case 'volley': {
      depth = kind === 'volley' ? 5 + pw * 3 : 6.6 + pw * 2.8;
      const spd = (kind === 'volley' ? 10 : 12) + pw * (kind === 'volley' ? 6 : 8) + (fx === 'fire' ? 7 : 0);
      const dist = Math.hypot(tx - p[0], depth * opp - p[2]);
      T = Math.max(0.42, dist / spd);
      clear = (low ? 0.3 : 0.16) - pw * 0.08;
      break;
    }
    case 'lob':
      depth = 8.5 + pw * 0.95; T = 1.85 + pw * 0.45; clear = 1.5; break;
    case 'drop':
      depth = 1.3 + pw * 1.2; T = 0.8 + (1 - pw) * 0.25; clear = 0.1; break;
    case 'bandeja':
      depth = 7.6 + pw * 1.4; T = 0.95 - pw * 0.15; clear = 0.25; break;
    case 'vibora':
      depth = 7 + pw * 1.5; T = 0.72 - pw * 0.12; clear = 0.2; sp = rs * (aim >= 0 ? -6 : 6); break;
    case 'smash':
      depth = 5 + pw * 2.4; T = 0.62 - pw * 0.18; clear = 0.18; break;
    case 'por3':
      tx = (aim >= 0 ? rs : -rs) * 1.9; depth = 5.4; T = 0.4; clear = 0.25; sp = 0; break;
  }
  const exact = q === 'perfect' || kind === 'por3';
  if (kind !== 'serve' && kind !== 'por3') tx += jx;
  let tz = kind === 'serve' ? opp * depth : opp * clamp(depth + (kind === 'por3' ? 0 : jz), 0.7, exact ? 9.6 : 10.8);
  // a perfect hit stays inside the lines; anything else may sail wide into the side wall
  if (kind !== 'serve') tx = clamp(tx, exact ? -4.6 : -5.4, exact ? 4.6 : 5.4);
  // stretched shots can fly long; low, hurried or flat-out swings can find the net
  if (q === 'stretch' && kind !== 'serve' && rnd() < 0.22) tz = opp * (depth + 1.4 + rnd() * 1.5);
  if (!exact && kind !== 'lob' && kind !== 'serve') {
    const netRisk = (q === 'stretch' ? 0.55 : 0.32) * (low ? 1.2 : 1) * (0.3 + pw);
    clear -= rnd() * netRisk;
  }
  const v = solve(p, tx, tz, T, sp, clear, tp);
  // a mistimed flat swing occasionally comes off the frame low: the ball dips into the tape or the net
  if (!exact && (ground || kind === 'smash')) {
    const k = rnd();
    v[1] -= k * k * k * (q === 'stretch' ? 2.2 : 1.3) * (0.3 + pw) * (low ? 0.8 : 1);
  }
  return { p: p.map((a) => Math.round(a * 1000) / 1000), v: v.map((a) => Math.round(a * 1000) / 1000), sp: Math.round(sp * 100) / 100, tp: Math.round(tp * 100) / 100, team, kind, fx, sv, bx, sd: 1 + Math.floor(Math.random() * 99998) };
}

/**
 * Find a good place/time for a player of `team` to intercept the ball.
 * Returns { i, t, x, z, y } (stand point) or null.
 */
export function intercept(traj, team, from, speed, now, reaction = 0.1, step = 3) {
  if (!traj) return null;
  const rs = rightSign(team), ts = teamSign(team);
  const i0 = idxAt(traj, now + reaction);
  let best = null, bestScore = -1e9;
  for (let i = i0; i <= traj.n; i += step) {
    if (!hittableIdx(traj, i, team)) { if (best && !traj.LIVE[i]) break; continue; }
    const bx = traj.P[i * 3], by = traj.P[i * 3 + 1], bz = traj.P[i * 3 + 2];
    const b = traj.B[i];
    const sx = clamp(bx - rs * 0.45, -4.7, 4.7);
    const sz = ts * clamp(ts * (bz + ts * 0.35), 0.5, 9.75);
    const t = traj.t0 + i * C.DT;
    const avail = t - now - reaction;
    const dist = Math.hypot(sx - from[0], sz - from[1]);
    if (dist / speed > avail + 0.05) continue;
    let score;
    if (by > 1.85) score = 0.75 - Math.abs(by - 2.3) * 0.5;            // overhead
    else score = 1 - Math.abs(by - 1.0) / 1.1;                          // groundstroke
    if (b === 1) score += 0.25;
    if (b === 0 && Math.abs(bz) > 5) score -= 0.5;                      // deep volleys are awkward
    score -= (t - now) * 0.12;
    if (score > bestScore) { bestScore = score; best = { i, t, x: sx, z: sz, y: by, b, bx, bz }; }
  }
  return best;
}
