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
  [1.06, 0.023, 0.174, 0.8, -0.4, 0.23],
  [0.99, 0.013, 0.162, 0.22, 0.93, 0.47],
  [1.03, 0.026, 0.172, 0.51, -0.85, -0.35],
  [0.95, 0.009, 0.155, -0.7, 0.78, 0.62],
  [1.01, 0.016, 0.149, 0.64, 0.65, -0.1],
  [1.08, 0.025, 0.18, 0.92, -0.9, -0.25],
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
export const variantStyle = (index) => styles[index] || styles[0];

// Finite traction. Spend the first part of a reversal braking the planted
// leg, then accelerate in the new direction. Clamp the vector, not each axis.
export function driveVelocity(p, wx, wz, dt, response = 14) {
  const time = Math.max(0, Math.min(dt, 0.12));
  if (!time) return;
  const dx = wx - p.vx,
    dz = wz - p.vz,
    change = Math.hypot(dx, dz);
  const braking = p.vx * dx + p.vz * dz < 0;
  const limit = braking ? 37 : 30;
  const k = Math.min(1 - Math.exp(-response * time), (limit * time) / Math.max(change, 0.00001));
  p.vx += dx * k;
  p.vz += dz * k;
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
  if (!support || dt > 0.08 || clearance > 0.06) {
    anchor.locked = false;
    return;
  }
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
  if (dx * dx + dz * dz > 0.0256 || anchor.t > 0.18) {
    anchor.locked = false;
    return;
  }
  const blend = Math.max(0, Math.min(1, (0.06 - clearance) * 24, (0.18 - anchor.t) * 22));
  p.x += dx * blend;
  p.z += dz * blend;
}
