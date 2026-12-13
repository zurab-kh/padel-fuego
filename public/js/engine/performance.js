import {tracks} from './tracks.js';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const cubic=x=>x*x*(3-2*x);

// Interpolate a smoothed, phase-aligned capture. Each channel is a 2D
// ratio in torso units, so only use relative deltas from the impact sample.
function sample(v,u){
  const i=Math.floor(u),j=Math.min(i+1,12),t=u-i;
  const a=v[Math.max(0,i-1)],b=v[i],c=v[j],d=v[Math.min(12,j+1)];
  return .5*(2*b+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*(b-c)+d-a)*t*t*t)-v[6];
}

export function followCapture(s,style){
  const track=s.over?tracks.Smash:s.kind==='serve'?tracks.Serve:s.side<0?tracks.Backhand:tracks.Forehand;
  const tempo=style?.cadence||1;
  const u=clamp(6+15*s.t*tempo,0,12);
  const envelope=s.weight*(s.short?.35:1)*cubic(clamp((.55-Math.abs(s.t))/.19,0,1));
  const lift=sample(track.wrist,u),turn=sample(track.shoulders,u);
  s.wristPath=clamp(lift*.165,-.145,.125)*envelope;
  s.dip+=clamp(-sample(track.hips,u)*.26,-.024,.047)*envelope;
  s.twist+=s.side*clamp(turn*.46,-.135,.135)*envelope;
  // Personal recovery: the pressure player moves forward early and the
  // counterpuncher keeps the preparation a little farther from the hip.
  s.finishLift=s.through*(style?.touch||0)*.076;
  s.defence=s.weight*Math.max(s.low,s.wide)*(s.short?.42:1);
  s.block=s.short?s.weight*clamp(((s.action?.pace||0)-9)/12,0,1):0;
}

// Predict which shoulder turns toward a rebound. Latch it from the glass
// event even when the ball crosses the player's x position on its way out.
export function glassTurn(events,clock,until,x,z,team){
  if(!events || until<=.035 || until>=.57)return 0;
  let latest=null;
  for(const e of events){
    if(e.t>clock+until)break;
    if(e.type==='glass' && e.t>clock-.48 && Math.abs(e.p[2]-z)<3.8 &&
       Math.abs(e.p[0]-x)<3.5)latest=e;
  }
  if(!latest)return 0;
  const side=Math.sign(latest.p[0]-x)||Math.sign(x)||1;
  const open=cubic(clamp((until-.035)/.28,0,1));
  const face=Math.abs(latest.n[2])>.5?1.12:.72;
  return (team?1:-1)*side*face*open*cubic(clamp((.57-until)/.17,0,1));
}
