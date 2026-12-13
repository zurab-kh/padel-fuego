// Court-space stroke profiles used by authoritative physics and the rig.
// Speed, lift and sweep are face-centre velocities in m/s at nominal power.
// Pitch is positive for an open face. Time values are seconds.
function profile(speed,lift,sweep,pitch,load,finish,returnAt,grip,brush) {
  return {speed,lift,sweep,pitch,load,finish,returnAt,grip,brush};
}
export const strokes={
  drive:   profile(6.6,2.4,2.3,-0.05,.23,.26,.68,.88, 1.0),
  serve:   profile(5.6,1.8,1.1, 0.09,.28,.29,.74,.92,-0.3),
  volley:  profile(3.2,-.33,.6, 0.08,.14,.15,.43,1.0,-0.5),
  drop:    profile(1.9,-.42,.4, 0.29,.15,.14,.46,.54,-1.6),
  slice:   profile(4.5,-1.8,1,  0.23,.23,.24,.63,.79,-2.4),
  lob:     profile(3.2,3.8,.7,  0.53,.26,.31,.73,.68, 0.5),
  chiquita:profile(3.1,1.1,.8,  0.16,.19,.16,.50,.65, 0.7),
  bajada:  profile(7.5,-1.6,2, -0.07,.23,.25,.68,.94, 1.4),
  smash:   profile(9.8,-5.7,2, -0.24,.26,.28,.78,1.0, 0.3),
  bandeja: profile(5.4,-2.1,2, -0.04,.26,.27,.68,.84,-1.1),
  vibora:  profile(7.9,-2.5,3, -0.09,.24,.26,.74,.93,-0.6),
  por3:    profile(10,-5.1,2.7,-0.20,.26,.29,.78,1.0, 0)
};
// Angular velocities at impact (rad/s), in the same yaw, pitch and
// shaft tilt convention as blade.basis and the procedural wrist.
for(const [kind,p] of Object.entries(strokes)){
  p.yawRate=-.18*p.sweep;
  p.pitchRate=kind==='serve'?.28:-.24*p.brush;
  p.tiltRate=kind==='smash'||kind==='por3'?2.9:-.42*p.lift;
}
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));

// A reduced mass collision. An eccentric impact spends impulse turning
// the blade. Timing/reach supply the offset, independent of render FPS.
// Racket + hand effective mass (kg), ball mass (kg), inertia (kg m²).
export function impulseFactor(profile,miss){
  const inverseMass=1/(.37*profile.grip)+miss*miss/.0022;
  return 1.61/(1+.058*inverseMass);
}
export function strikeResponse(profile,q,run,control,inSpd,inTop,power,contact=null){
  const reach=q==='stretch'?1:q==='perfect'?0:0.28;
  const miss=contact?Math.hypot(contact.x,contact.y):clamp((0.006+reach*0.058+Math.max(0,run-2)*0.004)*(1-control*.055),0,.09);
  const recoil=impulseFactor(profile,miss);
  const transfer=recoil/(1+.61)*(1+.058/(.37*profile.grip))*(contact?.oblique??1);
  const rebound=Math.max(0,recoil-1)*profile.grip;
  const pace=clamp((inSpd-12)*rebound*0.64,0,4.5);
  const friction=clamp(.65+.38*transfer-.024*Math.abs(inTop),.68,1);
  const brush=profile.brush*friction*(.91+.16*power)*(contact?.oblique??1);
  return {transfer,pace,brush};
}
