// All poses are sampled from signed court time. The only history-dependent
// part is the approach to a moving prediction. Replays can seek directly.
export const swingFeel = {
  predictionRate: 22, // 1/s
  lockWindow: .085,   // seconds to converge exactly on a confirmed target
  armRate: 28,
  shoulderRate: 32,
};
const sat = x => Math.max(0, Math.min(1, x));
const smooth = x => { x=sat(x); return x*x*(3-2*x); };
const quad = x => x<.5 ? 2*x*x : 1-2*(1-x)*(1-x);

export function sampleStroke(s, p, time, preparation) {
  const weight = preparation * (1-smooth((time-p.finish)/(p.returnAt-p.finish)));
  s.phase = !weight ? 'ready' : time < -p.load ? 'backswing' :
    time < 0 ? 'swing' : time < p.finish ? 'followThrough' : 'recovery';
  const forward = quad(sat(1+time/p.load));
  const tail = sat(time/p.finish);
  s.weight = weight;
  s.load = weight*(1-forward);
  // A fast start and a soft end let the racket travel past the ball.
  s.through = weight*tail*(2-tail);
  s.contact = Math.max(0,weight-s.load-s.through);
  return weight;
}

// Filter noisy samples in world space before subtracting the racket lever.
// Never blend across shots, a replay seek or an authoritative contact.
export function predictTarget(s, action, dt, confirmed) {
  const cp = action?.contact?.centre || action?.cp;
  if (!cp) { s.tracking=false; return null; }
  const time = Math.max(0,action.dt ?? 0);
  const reset = confirmed || !s.tracking || s.shotId!==action.shotId ||
    !(dt>0 && dt<.15) || time>s.timeLeft+.12;
  const gain = reset ? 1 : 1-Math.exp(-swingFeel.predictionRate*dt)*smooth(time/swingFeel.lockWindow);
  for(let i=0;i<3;i++) s.predicted[i] = reset ? cp[i] : s.predicted[i]+(cp[i]-s.predicted[i])*gain;
  s.tracking = !confirmed;
  s.timeLeft = time;
  s.shotId = action.shotId;
  return s.predicted;
}

// Shortest-arc, critically damped turn. Avoid spinning through the net
// when a retreat switches from +179 degrees to -179 degrees.
export function turnBody(pm, target, rate, dt) {
  const h=Math.min(Math.max(dt,0),.1), decay=Math.exp(-rate*h);
  const diff=pm.yaw-target;
  const error=Math.atan2(Math.sin(diff), Math.cos(diff));
  const velocity=pm.yawV||0, c=velocity+rate*error;
  pm.yaw += (error+h*c)*decay-error;
  pm.yawV=(velocity-h*rate*c)*decay;
}

export function receiveStep(pm, split, speed, weight, dt, active) {
  pm.breathTime = (pm.breathTime||0) + dt;
  const strength = active ? (1-weight)*(1-smooth((speed-1)/3)) : 0;
  // Load before lift-off, then land on flexed knees and push away.
  const air = sat((split-.15)/.48);
  pm.splitRise = .035*strength*4*air*(1-air);
  pm.splitBend = strength*(.15*Math.sin(Math.PI*sat(split/.23))+
    .29*Math.sin(Math.PI*sat((split-.51)/.49)));
}
