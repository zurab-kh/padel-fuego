import {C,teamSign,hittableIdx,idxAt} from '../physics.js';
import {movement} from './stride.js';
import {courtReach} from './bounds.js';

// World-space side, including a change of ends or a player switching
// lanes. Inside the middle strip keep the normal doubles assignment.
export function partnerLane(botSlot,team,human){
  return Math.abs(human.x)>1 ? -Math.sign(human.x) : teamSign(team)*(botSlot%2?-1:1);
}

// A net player and a baseline player have different windows on the same
// ball. Compare the run to each window, not who can touch it first.
export function partnerShouldChase(tr,team,botSlot,bot,human,ic,now){
  if(!ic)return false;
  const lane=partnerLane(botSlot,team,human);
  const own=ic.bx*lane;
  const run=Math.hypot(ic.x-bot.x,ic.z-bot.z);
  const margin=own<-.6?1.45:own>.6?-.45:.7;
  const sign=teamSign(team);
  for(let i=idxAt(tr,now);i<tr.n && tr.LIVE[i];i+=3){
    if(!hittableIdx(tr,i,team))continue;
    const k=3*i,x=tr.P[k],y=tr.P[k+1],z=tr.P[k+2];
    if(y>2.6 || Math.abs(x)>C.W+.05)continue;
    const distance=Math.hypot(Math.max(0,Math.abs(x-human.x)-.45),z-human.z+sign*.35);
    const time=tr.t0+i*C.DT-now;
    const available=Math.max(0,time-.15)*movement.speed+.55;
    if(distance<=available && distance<=run+margin)return false;
  }
  return true;
}

// The human may have moved into position since the shot was planned.
// Leave room for a swing, including the final touch delayed by the uplink.
export function yieldAtContact(human,bot,ball){
  if(!courtReach(human,ball))return false;
  const d=Math.hypot(ball[0]-human.x,ball[2]-human.z);
  return d<1.05 || d<Math.hypot(ball[0]-bot.x,ball[2]-bot.z)+.35;
}
