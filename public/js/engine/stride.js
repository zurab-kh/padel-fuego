// Cadence, ready bend, vertical impulse and three independent tactical
// preferences: net pressure, placement vs pace, and patience in defence.
// Cosmetics never change human reach, top speed, or shot power.
const styles = [
  [1.04, 0.019, 0.148, 0.7, 0.25, -0.2],
  [0.96, 0, 0.18, -0.3, -0.4, 0.85],
  [1, 0.012, 0.16, 0.3, 0.85, 0.25],
  [1.07, 0.028, 0.166, 0.9, -0.6, -0.5],
  [0.98, 0.015, 0.142, -0.7, 0.3, 0.9],
  [1.05, 0.021, 0.177, 0.45, -0.95, 0.1],
  [1.02, 0.024, 0.169, -0.15, 0.75, 0.5],
  [0.97, 0.008, 0.153, -0.4, 0.5, 0.75],
].map(([cadence, stance, jump, pressure, touch, patience]) => ({
  cadence,
  stance,
  jump,
  pressure,
  touch,
  patience,
}));
// Per-hero technique affects the preparation and recovery, never the
// authoritative reach, contact time or launch velocity.
for(const s of styles){
  s.coil=1+s.pressure*.14-s.touch*.08;
  s.takeBack=.95+s.patience*.16-s.touch*.11;
  s.follow=1+s.pressure*.14+s.touch*.10;
  s.outside=.61+s.touch*.07;
  s.balance=.042+s.patience*.018;
}
export const rosterSize=styles.length;
export const rosterHero=(id,fallback=0)=>Number.isInteger(id)&&id>=0&&id<rosterSize?id:fallback;
export const variantStyle = (index) => styles[index] || styles[0];

// Distances in metres, time in seconds. Response and drag are rates (1/s).
export const movement = {
  speed: 5.6, acceleration: 30, braking: 37, response: 14, friction: 15,
  plantWindow: .16, plantBrake: .28,
  splitDuration: .38, lean: .105, turnRate: 15, breathPeriod: 3.65,
};

// More responsive starts and reversals for manual input only. Same top
// speed and collision constraints as before, independent of bot tuning.
export const manualMovement={acceleration:40,braking:51,response:21,friction:24};
export function driveManual(p,wx,wz,dt){
  driveVelocity(p,wx,wz,dt,manualMovement.response,manualMovement);
}

// Integrate bounded acceleration and exponential drag together. Split at
// 120 Hz so a reversal crosses zero on the same foot even on a slow frame.
// stepX/stepZ are this step's displacement. The caller still owns court clipping.
export function driveVelocity(p, wx, wz, dt, response = movement.response, profile = movement) {
  const time = Math.max(0, Math.min(dt, .12));
  p.stepX = p.stepZ = p.ax = p.az = 0;
  if (!time) return;
  const count = Math.ceil(time * 120), h = time / count;
  const startX = p.vx, startZ = p.vz;
  const idle = wx === 0 && wz === 0;
  const rate = idle ? Math.max(response, profile.friction) : response;
  // Traction changes the first step, turn and braking, never top speed.
  const grip = Number.isFinite(p.grip) ? Math.min(1.25,Math.max(.75,p.grip)) : 1;
  const blend = -Math.expm1(-rate * grip * h);
  for (let i=0; i<count; i++) {
    const dx = wx - p.vx, dz = wz - p.vz;
    const braking = p.vx * dx + p.vz * dz < 0;
    const limit = (braking ? profile.braking : profile.acceleration)*grip;
    const k = Math.min(blend, limit * h / Math.max(Math.hypot(dx,dz), 1e-8));
    p.stepX += (p.vx + .5 * dx * k) * h;
    p.stepZ += (p.vz + .5 * dz * k) * h;
    p.vx += dx * k;
    p.vz += dz * k;
  }
  p.ax = (p.vx - startX) / time;
  p.az = (p.vz - startZ) / time;
}

// Brake along the approach vector, keeping lateral control for the last step.
export function arrivalSpeed(distance, speed, response) {
  return Math.min(speed, Math.sqrt(2 * movement.braking * distance),
    distance * Math.min(7.5, response * .85));
}

// A committed swing can brake an overshoot. Never steer, accelerate or
// stop a runner still chasing the interception, even with a buffered swipe.
export function plantScale(p, wx, wz, prediction, now) {
  if (!prediction) return 1;
  const left = prediction.at-now;
  if (left<0 || left>=movement.plantWindow) return 1;
  const dx=prediction.x-p.x, dz=prediction.z-p.z;
  if (Math.hypot(dx,dz)>.58 || dx*wx+dz*wz > .08*Math.hypot(wx,wz)) return 1;
  const u=1-left/movement.plantWindow;
  return 1-movement.plantBrake*u*u*(3-2*u);
}

// Shared strike envelope, measured from the supporting hip. It includes a
// final step but trades sideways reach for height, especially above the net.
export function inReach(p, ball) {
  const lateral = Math.hypot(ball[0] - p.x, ball[2] - p.z);
  const high = Math.max(0, ball[1] - 1.51);
  const low = Math.max(0, 0.82 - ball[1]);
  return ball[1] <= 2.6 && lateral * lateral + high * high * 1.48 + low * low * 0.52 <= 1.47 ** 2;
}

export function coverLane(lane, ballX, depth, style) {
  const shift = Math.max(-4.6, Math.min(4.6, ballX));
  const x = lane * (2.15 + style.touch * 0.12) + shift * 0.34;
  const retreat = depth > 6;
  const z = depth + (retreat ? 0.25 * style.patience : -0.43 * style.pressure);
  return [Math.max(-4.45, Math.min(4.45, x)), Math.max(2.6, Math.min(8.7, z))];
}
// Keep a supporting ankle at its recorded world position during the
// weight-bearing part of a stride. Release before toe-off or a pivot.
export function pinFoot(anchor, p, dt, support, clearance = p.y - 0.09) {
  // The actual sole may be grounded even on a rig with a high ankle.
  if (!support || !(dt>0 && dt<=.08) || clearance > 0.06) {
    anchor.locked = false;
    anchor.released = false;
    return;
  }
  if(anchor.released && clearance>.023)anchor.released=false;
  if(anchor.released)return;
  if (!anchor.locked) {
    if (clearance > 0.015) return;
    anchor.locked = true;
    anchor.x = p.x;
    anchor.z = p.z;
    anchor.t = 0;
  }
  anchor.t += dt;
  const dx = anchor.x - p.x,
    dz = anchor.z - p.z;
  const distance=Math.hypot(dx,dz);
  if (distance > .205 || anchor.t > .20) {
    anchor.released=true;
    anchor.locked = false;
    return;
  }
  const blend = Math.max(0, Math.min(1, (0.06 - clearance) * 24, (.20-anchor.t)*19,(.205-distance)*12));
  p.x += dx * blend;
  p.z += dz * blend;
}
