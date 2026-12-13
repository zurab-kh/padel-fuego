import {C, COURT, OUT_X, OUT_Z, teamSign} from '../physics.js';
import {inReach} from './stride.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));

// The enclosure is solid for players except the access at the net on each side: each team uses its own half of it
// (from the 45 cm a player keeps off the net to the opening's edge). Inside ↔ outside goes through it, so a target
// on the other side of the fence routes via it.
const FENCE_IN = 4.75, FENCE_OUT = 5.35, DOOR_LO = 0.45, DOOR_HI = COURT.doorZ[1] - 0.2, DOOR_Z = (DOOR_LO + DOOR_HI) / 2;
const isInside = (x, z) => Math.abs(x) < (FENCE_IN + FENCE_OUT) / 2 && Math.abs(z) < 10.05;
// walkable areas: the court (IN), the opening at the net (DOOR) and around the enclosure (OUT); IN and OUT touch
// only through DOOR, the rest of the fence line is solid
const R_IN = 0, R_DOOR = 1, R_OUT = 2;
function regionOf(x, z) {
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax <= FENCE_IN + 1e-6 && az <= 9.75 + 1e-6) return R_IN;
  if (ax >= FENCE_OUT - 1e-6 || az >= 10.35 - 1e-6) return R_OUT;
  if (az >= DOOR_LO - 1e-6 && az <= DOOR_HI + 1e-6 && az <= 9.75) return R_DOOR;
  return -1;
}
const stepOk = (r0, r1) => r1 >= 0 && Math.abs(r1 - r0) <= 1;
// keep a player on their half and out of the fence: they slide along it, never jump through or across it
function clampHalf(p, t, ox = p.x, oz = p.z) {
  const ts = teamSign(t);
  let nx = clamp(p.x, -OUT_X - 0.2, OUT_X + 0.2), nz = ts * clamp(ts * p.z, 0.45, OUT_Z + 0.3);
  let r = regionOf(ox, oz);
  if (r < 0) {
    // off the walkable area (an old or network position): settle on the nearest side of the fence
    if (isInside(ox, oz)) { ox = clamp(ox, -FENCE_IN, FENCE_IN); oz = ts * clamp(ts * oz, 0.45, 9.75); }
    else if (Math.abs(oz) < 10.05) ox = Math.sign(ox) * FENCE_OUT;
    else oz = Math.sign(oz) * 10.35;
    r = regionOf(ox, oz);
  }
  if (stepOk(r, regionOf(nx, nz))) { p.x = nx; p.z = nz; return; }
  // x first, then z, each as far as the fence lets it go
  let x = ox;
  if (stepOk(r, regionOf(nx, oz))) x = nx;
  else { let a = 0, b = 1; for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (stepOk(r, regionOf(ox + (nx - ox) * m, oz))) a = m; else b = m; } x = ox + (nx - ox) * a; }
  const rx = regionOf(x, oz) < 0 ? r : regionOf(x, oz);
  let z = oz;
  if (stepOk(rx, regionOf(x, nz))) z = nz;
  else { let a = 0, b = 1; for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (stepOk(rx, regionOf(x, oz + (nz - oz) * m))) a = m; else b = m; } z = oz + (nz - oz) * a; }
  if (Math.abs(x - p.x) > 1e-4) p.vx *= 0.3;   // ran into the fence: lose that speed instead of pushing on
  if (Math.abs(z - p.z) > 1e-4) p.vz *= 0.3;
  p.x = x; p.z = z;
}

export {clampHalf, isInside, DOOR_Z, FENCE_IN, FENCE_OUT};

// A player beside the glass cannot reach through it, even if the ball
// is within arm's length. Check the segment at the actual side plane.
export function courtReach(p,ball){
  if(!inReach(p,ball))return false;
  const [x,y,z]=ball;
  if((Math.abs(p.z)>C.L)!==(Math.abs(z)>C.L) && Math.abs(x)<C.W)return false;
  if((Math.abs(p.x)>C.W)===(Math.abs(x)>C.W))return true;
  const side=Math.sign(Math.abs(x)>C.W?x:p.x);
  const f=(side*C.W-p.x)/(x-p.x);
  const at=Math.abs(p.z+f*(z-p.z));
  return at>=COURT.doorZ[0] && at<=COURT.doorZ[1] && 1+f*(y-1)<COURT.doorH;
}

// the walk toward (tx, tz): through the near half of the opening at the net when the fence is in the way.
// Returns [x, z, final] — `final` is false for a waypoint, which the player runs through without braking.
const routeOut = [0, 0, true];
export function routeTo(p, tx, tz) {
  const pin = isInside(p.x, p.z), tin = isInside(tx, tz);
  routeOut[2] = pin === tin;
  if (pin === tin) { routeOut[0] = tx; routeOut[1] = tz; return routeOut; }
  const sx = Math.sign(pin ? tx : p.x) || 1, dz = (Math.sign(p.z) || 1) * DOOR_Z;
  const inBand = Math.abs(Math.abs(p.z) - DOOR_Z) < 0.17, ax = Math.abs(p.x);
  if (pin) { routeOut[0] = sx * (inBand && ax > FENCE_IN - 0.7 ? FENCE_OUT + 0.4 : FENCE_IN - 0.1); routeOut[1] = dz; }
  else if (Math.abs(p.z) > 10.05 && ax < FENCE_OUT + 0.1) { routeOut[0] = sx * (FENCE_OUT + 0.35); routeOut[1] = Math.sign(p.z) * 10.2; }   // behind the back wall: round the corner first
  else { routeOut[0] = sx * (inBand && ax < FENCE_OUT + 0.7 ? FENCE_IN - 0.4 : FENCE_OUT + 0.1); routeOut[1] = dz; }
  return routeOut;
}
