import {C,teamSign,hittableIdx,idxAt} from '../physics.js';
import {movement} from './stride.js';
import {courtReach,DOOR_Z,isInside} from './bounds.js';

// The server may still be crossing back when the return is struck.
// Keep their partner's home lane through those two strokes. The next
// exchange can use the players' actual positions for a tactical switch.
export const openingServer=game=>game.rally<=2?game.srv:-1;
export function partnerLane(botSlot,team,human,server=-1){
  const home=teamSign(team)*(botSlot%2?-1:1);
  if(server===(botSlot^1))return home;
  return Math.abs(human.x)>1 ? -Math.sign(human.x) : home;
}

// A net player and a baseline player have different windows on the same
// ball. Compare the run to each window, not who can touch it first.
export function partnerShouldChase(tr,team,botSlot,bot,human,ic,now,server=-1){
  if(!ic)return false;
  const lane=partnerLane(botSlot,team,human,server);
  const own=ic.bx*lane;
  const run=Math.hypot(ic.x-bot.x,ic.z-bot.z);
  const margin=own<-.6?1.45:own>.6?-.45:.7;
  const sign=teamSign(team);
  const outside=!isInside(human.x,human.z);
  const doorX=Math.sign(human.x)*C.W,doorZ=sign*DOOR_Z;
  const toDoor=outside?Math.hypot(doorX-human.x,doorZ-human.z):0;
  for(let i=idxAt(tr,now);i<tr.n && tr.LIVE[i];i+=3){
    if(!hittableIdx(tr,i,team))continue;
    const k=3*i,x=tr.P[k],y=tr.P[k+1],z=tr.P[k+2];
    if(y>2.6 || Math.abs(x)>C.W+.05)continue;
    // Outside the cage the nearest in-court point may be behind a wall.
    // Reserve a true reach through the door, otherwise count the walk back.
    if(outside && courtReach(human,[x,y,z]))return false;
    const dx=Math.abs(x-(outside?doorX:human.x)),dz=z-(outside?doorZ:human.z);
    const distance=toDoor+Math.hypot(Math.max(0,dx-.45),dz+sign*.35);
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
