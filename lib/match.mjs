import {readDefense,supportPosition} from '../public/js/engine/defense.js';
import {openingServer,partnerLane,partnerShouldChase,yieldAtContact} from '../public/js/engine/doubles.js';
import {clampHalf,courtReach,routeTo} from '../public/js/engine/bounds.js';
import {lineupHeroes} from '../public/js/engine/lineup.js';
import {driveVelocity,variantStyle,coverLane} from '../public/js/engine/stride.js';
import {racketHit,makeShot, computeTraj, posAt, idxAt, hittableIdx, intercept, incomingTop, C} from '../public/js/physics.js';
import {racketById} from '../public/js/rackets.js';
import {chooseShot,chooseServe,PRO,pro,proContact,attackPlan,proForm} from '../public/js/tactics.js';
import {point,shotRandom} from '../public/js/engine/competition.js';
import {dive,canDive,playerBuild,shotQuality,energyStep,moveScale,formationPositions,arcadeSkill} from '../public/js/engine/teamplay.js';
import {courtSettings,normalizeRules} from '../public/js/engine/conditions.js';

const clamp=(v,l,h)=>Math.max(l,Math.min(h,Number.isFinite(v)?v:0));
const round=v=>Math.round(v*1000)/1000;
const ground=new Set(['drive','slice','volley','drop','lob','bajada','chiquita']);
const high=new Set(['smash','bandeja','vibora','por3']);
const reasons={timeout:'время подачи истекло',propia:'своё ограждение',enganchada:'мяч застрял в сетке',puerta:'через выход',tiempo:'розыгрыш',doble:'второй отскок',triple:'третий отскок',net:'сетка',pared:'стенка до отскока',saque:'подача в аут',fuera:'аут',malla:'ограждение',por3:'POR 3',por4:'POR 4',vuelve:'мяч вернулся'};
const names={match:'МАТЧ!',game:'ГЕЙМ!',point:'ОЧКО',fault:'ВТОРАЯ ПОДАЧА'};
const START_TIMEOUT=14;
const CONTEST_SECONDS=.18;
// Confirm a movement target once reached or superseded. A packet arriving at
// the server is not itself proof that the player's feet reached that target.
function acknowledge(p){
  if(p.pending==null)return;
  p.ack=[p.pending,round(p.x),round(p.z)];
  p.pending=null;
}
// Authoritative movement sampled at 50 Hz. Timestamped hits use the same
// contact instant for both the ball and the player's bounded movement.
const STRIDE=7;
class Footprints {
  data=new Float64Array(32*STRIDE);
  count=0;
  add(t,p){
    const j=(this.count++%32)*STRIDE;
    this.data[j]=t;this.data[j+1]=p.x;this.data[j+2]=p.z;this.data[j+3]=p.speed;
    this.data[j+4]=p.vx;this.data[j+5]=p.vz;
    this.data[j+6]=p.energy;
  }
  at(t,p){
    const a=this.data;
    for(let n=1;n<=Math.min(32,this.count);n++){
      const j=((this.count-n)%32)*STRIDE;
      if(a[j]>t)continue;
      if(n===1)return p;
      const k=(j+STRIDE)%a.length,f=clamp((t-a[j])/(a[k]-a[j]||1),0,1);
      const mix=i=>a[j+i]+(a[k+i]-a[j+i])*f;
      return {x:mix(1),z:mix(2),speed:mix(3),vx:mix(4),vz:mix(5),energy:mix(6)};
    }
    return null;
  }
}
export class Match {
  constructor({id,code,slots,city,len=2,pts=0,diff=1,ranked=false,now,seed=1,tour,room,rules,warmup}) {
    this.id=id;this.code=code;this.city=city;this.len=len;this.pts=pts;this.diff=diff;
    this.competitive=!!(ranked||tour);
    this.warmup=!!room && !this.competitive && warmup===true;
    this.rules=this.competitive?null:normalizeRules(rules);
    this.grip=courtSettings(this.rules).grip;
    this.slots=slots.map(slot=>slot.slice(0,this.competitive?7:8));
    this.assignHeroes();
    this.size=slots.length/2;this.ranked=ranked;this.seed=seed;this.botRandom=shotRandom(seed^0x7ab84531);
    this.score={p:[0,0],g:[0,0],tb:false};this.tsi=[0,0];this.srv=0;
    this.rid=0;this.seq=0;this.frame=0;this.winner=-1;this.faults=0;
    this.now=now;this.created=now;this.lastSent=-Infinity;this.msg=null;
    this.charge=slots.map(()=>0);
    this.newRally(now+1.6);
  }
  // A late arrival in a cup only displaces bots using the new player's model.
  assignHeroes(taken){
    const heroes=lineupHeroes(this.slots.map(s=>({
      name:s[2],hero:s[5],fixed:!!s[0] || (taken!=null && s[5]!==taken)
    })));
    this.slots.forEach((s,i)=>{s[5]=heroes[i]});
  }
  team(i){return Math.floor(i/this.size)}
  newRally(now){
    this.rid++;this.rally=0;this.phase='serve';this.at=now;this.shot=null;this.traj=null;this.plan=null;
    this.rev=0;this.undo=null;
    const {positions,receiver}=formationPositions(this.slots.length,this.srv,this.score.p,this.slots);
    this.receiver=receiver;
    this.players=positions.map(([x,z])=>({x,z,tx:x,tz:z,vx:0,vz:0,speed:0,stamp:-Infinity,
      energy:1,grip:this.grip,ack:null,pending:null}));
    this.paths=this.players.map(p=>{
      const history=new Footprints();
      history.add(this.now,p);
      return history;
    });
    this.dirty=true;
  }
  input(i,c,now,lag=0.15){
    if(this.phase!=='serve' && this.phase!=='rally')return;
    const p=this.players[i];
    if(!p || !this.slots[i][0] || c.rid!==this.rid || !Number.isFinite(c.ts) || c.ts<p.stamp || c.ts>now+.12 || c.ts<now-1)return;
    const hit=c.hit;
    lag=clamp(lag,0,.25);
    if(hit){
      // Discard malformed/future shots before advancing the input watermark.
      if(!Number.isFinite(hit.t0) || Math.abs(c.ts-hit.t0)>.26 ||
        hit.t0>now+.12 || hit.t0<now-Math.min(.38,.19+lag))return;
      if(['aim','power','spin','feet','wide','depth','timing'].some(k=>hit[k]!=null && !Number.isFinite(hit[k])))return;
      if((hit.prevRev??0)!==this.rev)return;
    }
    const team=this.team(i), sign=1-team*2;
    if(c.ts>p.stamp && !(this.phase==='serve' && this.srv===i) && Number.isFinite(c.x) && Number.isFinite(c.z)){
      acknowledge(p);
      p.pending=c.ts;
      const outside=Math.abs(p.x)>5;
      const door=Math.min(p.z*sign,c.z*sign)<1.12 && Math.abs(p.x)>4.4;
      const limit=outside||door?10.4:4.85;
      p.tx=clamp(c.x,-limit,limit);p.tz=sign*clamp(c.z*sign,0.2,outside?13.6:9.85);
    }
    p.stamp=c.ts;
    if(!hit && c.dive===this.seq && Math.abs(now-c.ts)<=.38 && canDive(this,i,team,this.charge[i])){
      this.charge[i]=0;p.diveSeq=this.seq;p.diveUntil=now+dive.seconds;this.dirty=true;
    }
    if(!hit)return;
    const t=Math.min(hit.t0,now);
    // Movement commands arrive one uplink delay after local simulation.
    const pose=this.phase==='serve'?p:this.paths[i].at(Math.min(now,t+lag),p);
    if(!pose)return;
    if(hit.s===this.seq)return this.contest(i,hit,t,pose,now);
    if(hit.s!==this.seq+1 || hit.t0<(this.rid===1 && this.phase==='serve'?this.created:this.at)-.05)return;
    return this.strike(i,hit,t,false,pose);
  }
  // Only the latest shot can be replaced. A late teammate must physically
  // have reached the previous trajectory at least one physics tick earlier.
  // No later strike, point, movement history or clock can be rewound.
  contest(i,hit,t,pose,now){
    const u=this.undo;
    if(!u || this.phase!=='rally' || (i^1)!==this.shot.by ||
       now-this.at>CONTEST_SECONDS || t>this.shot.t0-C.DT || t<u.shot.t0)return;
    const old={shot:this.shot,traj:this.traj,seq:this.seq,rally:this.rally,charge:this.charge};
    // Only the displaced stroke is undone. An opponent may already have
    // spent a full meter on a dive while the second packet was in flight.
    const charge=old.charge.slice();
    charge[old.shot.by]=u.charge[old.shot.by];
    Object.assign(this,u,{charge});
    if(!this.strike(i,hit,t,false,pose)){
      Object.assign(this,old);
      return;
    }
    this.undo=null;
    this.rev++;
    return true;
  }
  strike(i,h,t,bot,p=this.players[i]){
    const team=this.team(i),sign=1-team*2,serve=this.phase==='serve';
    const expert=bot && this.diff===PRO;
    const form=proForm(this.rally);
    let aim=clamp(h.aim,-1,1),power=clamp(h.power,0,1);
    let impact=null,ball,q='good',kind=h.kind,inSpd=0,inTop=0,fx='';
    let spin=clamp(h.spin,-1,1);
    if(serve){
      if(this.srv!==i || kind!=='serve')return;
      ball=[p.x+sign*C.SERVE_X,0.85,p.z-sign*0.35];
    }else{
      const tr=this.traj;
      if(this.phase!=='rally'||!tr || t<tr.t0 || (tr.shot.sv && i!==this.receiver))return;
      if(!hittableIdx(tr,idxAt(tr,t),team))return;
      ball=posAt(tr,t,[]);
      const [x,y,z]=ball, overhead=y>1.75;
      const dist=Math.hypot(Math.abs(x-p.x)-0.45,z-p.z+sign*0.35,overhead?0:(y-1)*0.6);
      if(!courtReach(p,ball))return;
      if(!ground.has(kind)&&!high.has(kind))return;
      if(high.has(kind)&&!overhead)return;
      q=dist<0.58?'perfect':dist<1.06?'good':'stretch';
      if(bot){
        const rushed=t-tr.t0<0.58 && !overhead;
        if(rushed && this.botRandom() < [0.8,0.6,form.rushed][this.diff])q='stretch';
        else if(q==='perfect' && this.botRandom()>[0.15,0.35,form.perfect][this.diff])q='good';
      }
      if(!this.competitive && this.charge[i]>=0.99 && (h.fx==='fire'||h.fx==='por3'))fx=h.fx;
      if(kind==='por3' && fx!=='por3')kind='smash';
      if(fx==='por3' && kind!=='por3')fx='';
      if(expert){
        const hit=proContact(tr,t,p,team,kind,aim,power);
        if(hit.kind!==kind)fx='';
        ({impact,kind,aim,power}=hit);
      }else impact=racketHit(tr,t,p,team,kind,aim,power);
      if(!impact)return;
      if(!bot)q=shotQuality(q,impact,p,clamp(Math.abs(h.timing??0),0,1));
      this.undo=this.size===2 && !tr.shot.sv && this.slots[i^1][0]?
        {shot:this.shot,traj:this.traj,seq:this.seq,rally:this.rally,charge:this.charge.slice()}:null;
      if(fx)this.charge[i]=0;
      if(!this.competitive)this.charge[i]=Math.min(1,this.charge[i]+(q==='perfect'?0.24:q==='good'?0.07:0));
      if(!bot && !this.competitive)({fx,spin}=arcadeSkill(this.slots[i][7],fx,spin,kind));
      const prev=posAt(tr,t-C.DT,[]);
      inSpd=Math.hypot(x-prev[0],y-prev[1],z-prev[2])/C.DT;
      inTop=incomingTop(tr,t);
    }
    const sh=makeShot({impact,kind,p:ball,team,aim,power,q,readSpin:expert&&!serve&&q!=='stretch'?form.spinRead:0,
      spin,rules:this.rules,serverX:p.x,wide:h.wide,depth:h.depth,stype:['kick','slice'].includes(h.st)?h.st:'flat',
      skill:bot&&!serve?[1.9,1.75,form.skill][this.diff]:1,run:p.speed,inTop,inSpd,feet:h.feet&&kind===h.kind?clamp(h.feet,2.6,6.5):0,fx,
      rk:this.competitive?{}:playerBuild(racketById(this.slots[i][3]).st,this.slots[i][7]),rnd:shotRandom(this.seed+this.seq)});
    Object.assign(sh,{t0:round(t-(sh.contact?.timeBack||0)),by:i,s:++this.seq});
    this.rally++;this.shot=sh;this.phase='rally';this.at=t;this.traj=computeTraj(sh);
    this.dirty=true;this.planBots(t);return true;
  }
  isBot=i=>!this.slots[i][0];
  planBots(t,retry=false){
    this.plan=null;
    this.reviewAt=Infinity;
    const team=1-this.shot.team,expert=this.diff===PRO;
    const floor=expert && this.traj.events.find(e=>e.type==='floor');
    this.coverX=floor?floor.p[0]:this.shot.p[0];
    if(expert){
      const read=readDefense(this.traj,this.players,this.isBot,this.receiver,t,this.rally,retry,openingServer(this));
      this.plan=read.ic;this.reviewAt=read.reviewAt;
      return;
    }
    let best=Infinity;
    for(let i=0;i<this.players.length;i++){
      if(this.slots[i][0]||this.team(i)!==team || (this.shot.sv && i!==this.receiver))continue;
      const p=this.players[i];
      const fatigue=Math.min(.35,Math.max(0,this.rally-10)*.012);
      const speed=(3.7+this.diff*.9)*(1-fatigue);
      const ic=intercept(this.traj,team,[p.x,p.z],speed,t,[.3,.18][this.diff],4);
      if(!ic || Math.abs(ic.x)>4.85)continue;
      if(this.size===2 && !this.shot.sv && this.slots[i^1][0] &&
         !partnerShouldChase(this.traj,team,i,p,this.players[i^1],ic,t,openingServer(this)))continue;
      if(ic.t<best){best=ic.t;this.plan={...ic,slot:i}}
    }
  }
  award(now,reason,winner,fault=false) {
    this.undo=null;
    if(this.warmup){
      this.faults=0;this.srv=(this.srv+1)%this.slots.length;
      this.phase='point';this.at=now;this.next=now+.8;this.dirty=true;
      return;
    }
    let kind='fault',sub=reasons[reason]||'';
    if(reason==='let'){sub='касание сетки · переподача';winner=-1;}
    else if(fault && !this.faults){this.faults=1;winner=-1;}
    else {
      this.faults=0;
      if(fault)sub='двойная ошибка';
      kind=point(this,winner,this.size);
      if(!this.competitive)this.charge.forEach((v,i)=>{if(this.team(i)===winner)this.charge[i]=Math.min(1,v+0.12)});
    }
    this.msg={id:this.rid,a:reason==='let'?'LET':names[kind],b:sub,k:kind,w:winner,p3:+(reason==='por3')};
    this.at=now;this.phase='point';this.next=now+(kind==='match'?2.4:1.8);this.dirty=true;
  }
  tick(now){
    const dt=clamp(now-this.now,0,0.12);this.now=now;
    if(this.undo && now-this.at>CONTEST_SECONDS)this.undo=null;
    if(this.phase==='over')return;
    if(this.phase==='point'){
      if(now<this.next)return;
      if(this.winner>=0){this.phase='over';this.at=now;this.dirty=true;return;}
      this.newRally(now);return;
    }
    if(this.phase==='rally' && now>=this.reviewAt)this.planBots(now,true);
    const ic=this.plan,expert=this.diff===PRO;
    for(let i=0;i<this.players.length;i++){
      const p=this.players[i],bot=!this.slots[i][0];
      if(bot && ic?.slot===i){p.tx=ic.x;p.tz=ic.z;}
      else if(bot && expert && this.phase==='rally' && this.team(i)!==this.shot.team){
        [p.tx,p.tz]=supportPosition(i,this.team(i),this.players,this.isBot,ic,
          this.shot.kind==='lob',variantStyle(this.slots[i][5]),openingServer(this));
        if(this.traj.call?.slot===i && this.traj.call.code==='glass')p.tz=this.team(i)?-8:8;
      }
      else if(bot && this.phase==='rally'){
        const sign=this.team(i)?-1:1,attack=this.team(i)===this.shot.team;
        const deep=this.shot.kind==='lob';
        let depth=attack?(deep?3.7:5.2):(deep?8.4:Math.abs(p.z)<5?3.9:7.3);
        let lane=this.size===1?0:(i%2?-1:1)*sign;
        let bx=ic?.bx??this.shot.p[0];
        if(expert){
          depth=(deep||this.shot.kind==='smash'||this.shot.kind==='volley')?3.3:4.7;
          if(this.size===1)depth+=1;
          bx=this.coverX;
        }
        if(this.size===2 && this.slots[i^1][0]){
          lane=partnerLane(i,this.team(i),this.players[i^1],openingServer(this));
          // Anchor the support player in the free lane while the human
          // plays, even if the ball itself is far across the centre line.
          bx=clamp(bx,-2,2);
        }
        if(attack && this.traj.call?.slot===i && this.traj.call.code==='net')depth=3.25;
        if(!attack && this.traj.call?.slot===i && this.traj.call.code==='glass')depth=8;
        const [x,z]=coverLane(lane,bx,depth,variantStyle(this.slots[i][5]));
        p.tx=x;p.tz=sign*z;
      }
      const ox=p.x,oz=p.z;
      const waypoint=bot && expert ? routeTo(p,p.tx,p.tz) : null;
      const dx=(waypoint?waypoint[0]:p.tx)-ox,dz=(waypoint?waypoint[1]:p.tz)-oz,d=Math.hypot(dx,dz);
      if(bot){
        const speed=Math.min(expert?proForm(this.rally).speed:4.3+this.diff*.6,d*(expert?10:8))/Math.max(d,1e-6);
        driveVelocity(p,dx*speed,dz*speed,dt,expert?pro.response:10+this.diff);
        p.x+=dt*p.vx;p.z+=dt*p.vz;
      }else if(dt>0){
        // Human inputs have already been accelerated on the sending client.
        const limit=p.diveSeq===this.seq && p.diveUntil>now?dive.speed:6.25*moveScale(p.energy,this.competitive?null:this.slots[i][7]);
        const speed=Math.min(d/dt,limit)/Math.max(d,1e-6);
        p.vx=dx*speed;p.vz=dz*speed;p.x+=p.vx*dt;p.z+=p.vz*dt;
      }
      if(dt>0)clampHalf(p,this.team(i),ox,oz);
      if(dt>0){
        p.energy=energyStep(p.energy,p.vx,p.vz,dt);
        p.speed=p.speed*0.7+0.3*Math.hypot(p.vx,p.vz);this.paths[i].add(now,p);
        if(p.pending!=null && Math.hypot(p.x-p.tx,p.z-p.tz)<.005)acknowledge(p);
      }
    }
    if(this.phase==='serve'){
      if(!this.slots[this.srv][0] && now-this.at>1.1){
        const pick=chooseServe(this.team(this.srv),this.players[this.srv].x,this.diff,this.faults>0,this.botRandom);
        this.strike(this.srv,pick,now,true);
      }
      else if(now-this.at>START_TIMEOUT)this.award(now,'timeout',1-this.team(this.srv),true);
      return;
    }
    if(ic && now>=ic.t){
      this.plan=null;
      const team=this.team(ic.slot),ball=[ic.bx,ic.y,ic.bz];
      if(this.size===2 && !this.shot.sv && this.slots[ic.slot^1][0] && this.traj.call?.code!=='yours' &&
         yieldAtContact(this.players[ic.slot^1],this.players[ic.slot],ball))return;
      const pick=chooseShot({rnd:this.botRandom,team,vz:this.players[ic.slot].vz,rally:this.rally,ball,bounces:ic.b,overhead:ic.y>1.75,
        glass:expert && this.traj.events.some(e=>e.type==='glass' && e.t<=ic.t-this.traj.t0 && e.n[2]!==0),
        fuego:expert && this.charge[ic.slot]>=.99 && ic.y>2 && Math.abs(ic.bz)<5.5,skill:this.diff,style:variantStyle(this.slots[ic.slot][5]),
        opps:this.players.filter((_,i)=>this.team(i)!==team),maxPower:0.65+0.15*this.diff});
      if(this.traj.call?.slot===ic.slot && this.traj.call.code==='lob' && ic.y<=1.75 && Math.abs(ic.bz)>1.65)
        Object.assign(pick,{kind:'lob',power:.6,aim:pick.aim*.48,feet:0,fx:''});
      if(expert)attackPlan(pick,ball,this.rally,this.charge[ic.slot]>=.99,this.botRandom);
      pick.aim=clamp(pick.aim+(this.botRandom()-0.5)*[0.45,0.27,pro.err*.6][this.diff],-1,1);
      pick.power*=expert ? .95+this.botRandom()*.1 : .85+this.botRandom()*.25;
      if(this.strike(ic.slot,pick,ic.t,true))return;
      // If the contact was out of reach, keep chasing a playable bounce.
      // Re-plan forward in time, never rewind the strike or grant a hit.
      if(now<this.traj.t0+this.traj.outcome.t)this.planBots(now,true);
    }
    const o=this.traj.outcome;
    if(now>this.shot.t0+o.t+0.38)this.award(now,o.reason,o.winner,o.fault);
  }
  snapshot(now){
    this.lastSent=now;this.dirty=false;
    const {p,g,tb}=this.score;
    return {v:1,code:this.code,captain:this.captain,frame:++this.frame,sl:this.slots,mode:this.size===1?'1v1':'2v2',
      now:round(now),city:this.city,len:this.len,diff:this.diff,pts:this.pts,ph:this.phase,pa:round(this.at),
      sc:[...p,...g,+tb],srv:this.srv,f:this.faults,seq:this.seq,rid:this.rid,shot:this.shot,m:this.msg,
      rules:this.rules,warmup:this.warmup,competitive:this.competitive,rev:this.rev,
      ack:this.players.map(p=>p.ack),vel:this.players.map(p=>[round(p.vx),round(p.vz)]),
      energy:this.players.map(p=>round(p.energy)),
      w:this.winner,seed:this.seed,b:this.players.map(p=>[round(p.x),round(p.z)]),charge:this.charge};
  }
}
