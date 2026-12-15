import {intercept,teamSign} from '../physics.js';
import {pro,proForm} from '../tactics.js';
import {partnerLane,partnerShouldChase} from './doubles.js';
import {coverLane} from './stride.js';

const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const forwardShots=new Set(['lob','smash','volley','chiquita','vibora','por3']);
const courtReads=new WeakMap();
function courtRead(tr){
  let read=courtReads.get(tr);
  if(read)return read;
  const floor=tr.events.find(e=>e.type==='floor');
  const glass=floor && tr.events.some(e=>e.t>floor.t && e.t<tr.outcome.t &&
    e.type==='glass' && Math.abs(e.p[2])>9.5);
  read={x:floor?.p[0]??tr.shot.p[0],glass:!!glass};
  courtReads.set(tr,read);
  return read;
}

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
        // A human who had a window on a deep ball can get stranded at net.
        // Recheck once in the bot's lane on descent or before a wall return.
        if(!retry && hit.t-now>.85 && hit.bx*partnerLane(i,team,human,server)>.6 &&
           (tr.shot.kind==='lob' || courtRead(tr).glass))reviewAt=hit.t-.72;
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

// Free player in a mixed pair. This is a target, never a teleport or a
// speed bonus. A committed interception always takes priority over shape.
export function pairSupport(slot,players,tr,style,server=-1){
  const team=Math.floor(slot/2),sign=teamSign(team),human=players[slot^1];
  const lane=partnerLane(slot,team,human,server),shot=tr.shot;
  const attack=shot.team===team,read=courtRead(tr);
  const stance=tr.cues?.[slot]?.stance?.code;
  const partnerX=human.x+clamp(.24*(human.vx||0),-1,1);
  const partnerZ=clamp(sign*(human.z+.28*(human.vz||0)),2.8,8.2);
  const serving=server===(slot^1);
  const door=Math.abs(human.x)>5;
  const lob=!attack && shot.kind==='lob';
  let depth=partnerZ;
  if(lob)depth=8.25;
  else if(stance==='glass')depth=8;
  else if(stance==='net')depth=3.15;
  else if(door)depth=5.1;
  else if(attack){
    if(shot.sv)depth=shot.by===slot?5.5:3.55;
    else if(forwardShots.has(shot.kind))depth=3.55;
    else depth=clamp(partnerZ-.55,3.35,6.35);
  }else if(read.glass)depth=clamp(partnerZ+.7,6.6,8.1);
  else if(serving)depth=clamp(partnerZ-.6,3.25,4.7);

  const target=coverLane(lane,clamp(read.x,-2,2),depth,style);
  // Slide toward centre to cover the hole when the teammate goes wide.
  // The receiving side of the Australian formation remains clear.
  const squeeze=clamp((Math.abs(partnerX)-2.55)*.48,-.48,.95);
  target[0]=lane*(door?.64:clamp(target[0]*lane-(serving?0:squeeze),1.1,3.5));
  if(!door && Math.abs(target[0]-partnerX)<1.55 && Math.abs(target[1]-partnerZ)<1.65){
    // Let a crossing partner complete the swing without sharing a stance.
    target[0]=lane*clamp(partnerX*lane+1.6,1.1,4.15);
  }
  target[1]*=sign;
  return target;
}

// The covering player moves with the receiver, leaving room to turn
// at the glass. Leave the recovery lane open after a teammate serves.
export function supportPosition(slot,team,players,isBot,ic,lob,style,server=-1,tr=null){
  const sign=teamSign(team),p=players[slot],pair=players.length===4;
  let lane=pair?sign*(slot%2?-1:1):0;
  let depth=lob?8.4:Math.abs(p.z)<5?3.9:7.3;
  let bx=ic?.bx??0;
  if(pair && !isBot(slot^1)){
    if(tr)return pairSupport(slot,players,tr,style,server);
    lane=partnerLane(slot,team,players[slot^1],server);
    bx=Math.max(-2,Math.min(2,bx));
  }else if(pair && ic){
    if(Math.abs(ic.x)>.85)lane=-Math.sign(ic.x);
    depth=lob?8.1:Math.abs(ic.z)>5.8?6.7:3.9;
  }
  const [x,z]=coverLane(lane,bx,depth,style);
  return [x,sign*z];
}
