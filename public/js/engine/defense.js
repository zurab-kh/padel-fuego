import {intercept,teamSign} from '../physics.js';
import {pro,proForm} from '../tactics.js';
import {partnerLane,partnerShouldChase} from './doubles.js';
import {coverLane} from './stride.js';

// One call per incoming ball. Both simulations commit to a single player,
// stance and contact time so that a late turn cannot switch the receiver.
export function readDefense(tr,players,isBot,receiver,now,rally,retry=false,server=-1){
  const team=1-tr.shot.team,size=players.length/2,first=team*size;
  const speed=proForm(rally).speed;
  let ic=null,best=Infinity,reviewAt=Infinity;
  for(let i=first;i<first+size;i++){
    if(!isBot(i) || (tr.shot.sv && i!==receiver))continue;
    const p=players[i];
    // Already tracking the ball after a failed contact. Allow a short
    // adjustment, but search only future samples of the same live ball.
    const hit=intercept(tr,team,[p.x,p.z],speed,now,retry ? .025 : pro.react,2,true);
    if(!hit)continue;
    if(size===2 && !tr.shot.sv && !isBot(i^1)){
      const human=players[i^1];
      if(tr.call?.slot===i && tr.call.code==='mine')continue;
      if(!(tr.call?.slot===i && tr.call.code==='yours') && !partnerShouldChase(tr,team,i,p,human,hit,now,server)){
        // On a long diagonal the human might initially be closer but
        // stay at net. Reassess once on descent, only in the bot's lane.
        if(!retry && tr.shot.kind==='lob' && hit.bx*partnerLane(i,team,human,server)>.6 &&
            hit.t-now>.85)reviewAt=hit.t-.72;
        continue;
      }
    }
    const distance=Math.hypot(p.x-hit.x,p.z-hit.z);
    const tight=Math.max(0,distance/speed+.18-(hit.t-now));
    const turn=Math.max(0,((p.x-hit.x)*(p.vx||0)+(p.z-hit.z)*(p.vz||0))/Math.max(.1,distance));
    const cost=hit.t+distance*.042+tight*2+turn*.025;
    if(cost<best){best=cost;ic={...hit,slot:i};}
  }
  return {ic,reviewAt};
}

// The covering player moves with the receiver, leaving room to turn
// at the glass. Leave the recovery lane open after a teammate serves.
export function supportPosition(slot,team,players,isBot,ic,lob,style,server=-1){
  const sign=teamSign(team),p=players[slot],pair=players.length===4;
  let lane=pair?sign*(slot%2?-1:1):0;
  let depth=lob?8.4:Math.abs(p.z)<5?3.9:7.3;
  let bx=ic?.bx??0;
  if(pair && !isBot(slot^1)){
    lane=partnerLane(slot,team,players[slot^1],server);
    bx=Math.max(-2,Math.min(2,bx));
  }else if(pair && ic){
    if(Math.abs(ic.x)>.85)lane=-Math.sign(ic.x);
    depth=lob?8.1:Math.abs(ic.z)>5.8?6.7:3.9;
  }
  const [x,z]=coverLane(lane,bx,depth,style);
  return [x,sign*z];
}
