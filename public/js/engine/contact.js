// Local wall coordinates. The normal points in the direction of travel.
// Index randomness by shot and fence contact so peers predict the same return.
export const glassE = speed => Math.max(0.36, Math.min(0.64, 0.68-0.014*speed));

export function fenceContact(i, vn, vt, vy, hard, rr) {
  const speed = Math.abs(vn);
  const n = -vn*(hard ? 0.5+0.35*rr(i,1) : 0.08+0.3*rr(i,1));
  const t = hard ? vt*0.6+(rr(i,2)-0.5)*0.9*speed
    : vt*(0.2+0.45*rr(i,2))+(rr(i,3)-0.5)*(1.5+speed*0.15);
  const y = hard ? vy*0.6+(rr(i,3)-0.2)*0.5*speed
    : vy*(0.1+0.5*rr(i,4))+(rr(i,5)-0.55)*(1.5+speed*0.2);
  // Limit tangential scatter to the remaining kinetic energy budget.
  const budget = (hard ? 0.88 : 0.53)*(vn*vn+vt*vt+vy*vy)-n*n;
  const scale = Math.min(1,Math.sqrt(Math.max(0,budget)/Math.max(1e-12,t*t+y*y)));
  return [n,t*scale,y*scale];
}

export function remainingTime(end, limit, velocity, dt) {
  return Math.min(dt,Math.max(0,Math.abs(end)-limit)/Math.max(1e-9,Math.abs(velocity)));
}

// Compress only the outer quarter of the input range. Keep the shot's
// original dispersion, timing penalty and possibility of missing the line.
export function assistAim(aim,power) {
  const a=Math.min(1,Math.abs(aim)), edge=Math.max(0,4*a-3);
  return Math.sign(aim)*(a-edge*edge*(0.024+0.036*Math.max(0,Math.min(1,power))));
}
