import test from 'node:test';
import assert from 'node:assert/strict';
import {Match} from '../lib/match.mjs';
import {C,computeTraj,makeShot,idxAt,hittableIdx,posAt,spinAt} from '../public/js/physics.js';
import {clampHalf,courtReach} from '../public/js/engine/bounds.js';
import {shotRandom} from '../public/js/engine/competition.js';
import {chooseServe,chooseShot} from '../public/js/tactics.js';

import {readDefense} from '../public/js/engine/defense.js';

test('a seam ball is judged at first contact, not by the order of the floor and wall checks',()=>{
  for(const team of [0,1])for(const side of [-1,1]){
    const z=team?8:-8;
    const drive=(x,y)=>computeTraj({p:[side*x,y,z],v:[side*12,-4,0],team,t0:0});
    const wall=drive(4.935,.072);
    assert.equal(wall.events[0].type,'glass');
    assert.equal(wall.outcome.reason,'pared');
    assert.equal(wall.outcome.t,wall.events[0].t);
    const floor=drive(4.91,.061);
    assert.deepEqual(floor.events.slice(0,2).map(e=>e.type),['floor','glass']);
    assert.ok(floor.events[0].t<floor.events[1].t && floor.events[1].t<C.DT);
    assert.equal(floor.outcome.winner,team);
  }
});

test('three contacts in one tick spend the remaining flight in order and survive a server snapshot',()=>{
  for(const team of [0,1])for(const side of [-1,1])for(const sideFirst of [true,false]){
    const front=team?1:-1;
    const g=new Match({now:1,slots:[[1,'a'],[1,'b']]});
    g.shot={p:[side*(sideFirst?4.922:4.901),.061,front*(sideFirst?9.901:9.922)],
      v:[side*15,-5,front*15],tp:.35,sp:.6,team,t0:1.75,kind:'drive',sd:8111};
    const tr=g.traj=computeTraj(g.shot);
    const [floor,a,b]=tr.events;
    assert.deepEqual([floor.type,a.type,b.type],['floor','glass','glass']);
    assert.equal(a.n[sideFirst?0:2],sideFirst?-side:-front);
    assert.equal(b.n[sideFirst?2:0],sideFirst?-front:-side);
    assert.ok(floor.t<a.t && a.t<b.t && b.t<C.DT);
    for(const e of [floor,a,b]){
      const p=posAt(tr,tr.t0+e.t,[]);
      assert.ok(Math.hypot(...p.map((x,i)=>x-e.p[i]))<1e-6);
      assert.ok(Math.abs(e.p[0])<=C.W-C.R+1e-8 && Math.abs(e.p[2])<=C.L-C.R+1e-8);
    }
    assert.ok(Math.abs(tr.P[3])<C.W-C.R && Math.abs(tr.P[5])<C.L-C.R);
    const w=spinAt(tr,tr.t0+.999*C.DT,[]);
    assert.ok(w.every((v,k)=>Math.abs(v-tr.W[3+k])<1e-4));
    const wire=JSON.parse(JSON.stringify(g.snapshot(2))).shot;
    const client=computeTraj(wire),preview=computeTraj(wire,true);
    assert.deepEqual(client.P,tr.P);
    assert.deepEqual(client.W,tr.W);
    assert.deepEqual(client.events,tr.events);
    assert.deepEqual(preview.outcome,tr.outcome);
    assert.deepEqual(preview.events,tr.events.slice(0,preview.events.length));
  }
});

test('simultaneous glass impacts have no preferred axis and cannot add energy',()=>{
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const tr=computeTraj({p:[sx*4.925,1.1,sz*9.925],v:[sx*12,0,sz*12],team:0,t0:0});
    const [a,b]=tr.events;
    assert.ok(a.type==='glass' && b.type==='glass' && a.t>0 && a.t===b.t);
    assert.ok(Math.abs((C.W-sx*tr.P[3])-(C.L-sz*tr.P[5]))<1e-6);
    const velocity=b.p.map((p,j)=>(tr.P[3+j]-p)/(C.DT-b.t));
    const spin=tr.W.slice(3,6);
    assert.ok(Math.hypot(...velocity)**2+C.ALPHA*C.RS**2*Math.hypot(...spin)**2<2*12**2);
  }
});

test('soft fence and post clips cannot create energy through random spin',()=>{
  const inertia=C.ALPHA*C.RS**2;
  for(const z of [-3.6,-4])for(const side of [-1,1])for(const sd of [8111,82,123,5996]){
    const tr=computeTraj({p:[4.93999*side,.4,z],v:[.08*side,0,0],team:0,t0:0,sd});
    const hit=tr.events[0],spin=spinAt(tr,C.DT,[]);
    assert.equal(hit.type,z===-4?'post':'mesh');
    const v=hit.p.map((p,j)=>(tr.P[3+j]-p)/(C.DT-hit.t));
    const outgoing=Math.hypot(...v)**2+inertia*Math.hypot(...spin)**2;
    assert.ok(outgoing<=hit.speed**2+1e-5);
  }
});

test('the material at contact decides a seam rebound and a net block travels from its real hit point',()=>{
  for(const team of [0,1]){
    const sign=1-2*team;
    const seam=computeTraj({p:[4.935,1,6.01*sign],v:[6,0,-6*sign],team,t0:0,sd:91});
    assert.equal(seam.events[0].type,'glass');
    assert.ok(Math.abs(seam.events[0].p[2])>6);
    const tr=computeTraj({p:[0,.4,.018*sign],v:[4,0,-12*sign],team,t0:0});
    const [net]=tr.events;
    assert.equal(net.type,'net');
    assert.ok(Math.abs(tr.P[5]+.18*net.vz*(C.DT-net.t))<1e-6);
    assert.ok(Math.abs(posAt(tr,net.t,[])[2])<1e-6);
    assert.equal(tr.outcome.reason,'net');
  }
});

test('Pro retreats to the racket shoulder on the two recorded descending lobs',()=>{
  for(const size of [1,2])for(const sign of [-1,1])for(const hz of [25,30,60,120]){
    const team=sign===1?0:1,first=team*size;
    const g=new Match({now:10,diff:2,seed:42,slots:Array.from({length:size*2},(_,i)=>
      Math.floor(i/size)===team?[0,'']:[1,'other'])});
    const p=size===1?[.298,1.115,-2.515]:[-.083,.696,-1.777];
    const v=size===1?[-.642,12.567,5.482]:[-.097,12.626,4.58];
    const mirror=([x,y,z])=>[x*sign,y,z*sign];
    g.shot={team:1-team,s:1,t0:12,by:(1-team)*size,kind:'lob',tp:.54,sp:0,p:mirror(p),v:mirror(v)};
    g.phase='rally';g.seq=1;g.rally=2;g.traj=computeTraj(g.shot);
    const floor=g.traj.events[0];
    assert.ok(floor.type==='floor' && Math.abs(floor.p[2])>8);
    const starts=size===1?[[1.461,3.211,.992,-2.958]]:[[2.3,4.7,1.465,-.526],[-2.3,4.7,-.029,1.468]];
    starts.forEach(([x,z,vx,vz],k)=>Object.assign(g.players[first+k],{x:x*sign,z:z*sign,vx:vx*sign,vz:vz*sign}));
    g.planBots(12);
    const ic=g.plan;
    assert.ok(ic && !ic.b && ic.y>1.92 && ic.y<2.45);
    assert.ok(Math.abs((ic.bx-ic.x)*sign-.2)<1e-6);
    for(let i=0;i<hz*4 && g.seq===1;i++)g.tick(12+i/hz);
    assert.equal(g.seq,2);
    assert.equal(g.shot.by,ic.slot);
    assert.ok(g.shot.t0<12+floor.t && g.shot.contact.impulse>0);
    assert.equal(g.traj.outcome.winner,team);
  }
});

test('a late read can recover a deep lob off the back glass before the second bounce',()=>{
  const g=new Match({now:10,diff:2,seed:9,slots:[[1,'a'],[0,'']]});
  g.shot={...makeShot({p:[.3,1.1,4],team:0,kind:'lob',aim:.65,power:.95,q:'perfect',rnd:()=>.5}),t0:12,s:1,by:0};
  g.traj=computeTraj(g.shot);g.phase='rally';g.rally=2;g.seq=1;
  const [floor,glass]=g.traj.events,deadline=g.traj.outcome.t+12;
  assert.equal(glass.type,'glass');
  const late=12+floor.t-.07;
  Object.assign(g.players[1],{x:2.8,z:-8.6});
  g.planBots(late,true);
  assert.ok(g.plan.b===1 && g.plan.t>12+glass.t);
  for(let i=0;i<200 && g.seq===1;i++)g.tick(late+i/50);
  assert.equal(g.shot.by,1);
  assert.ok(g.shot.t0>12+glass.t && g.shot.t0<deadline && g.shot.contact.impulse>0);
});

test('on descent a mixed pair rechecks the bot lane without taking a human return',()=>{
  const tr=computeTraj({...makeShot({p:[0,1.1,5],team:0,kind:'lob',aim:.55,power:.8,q:'perfect',rnd:()=>.5}),t0:12,s:1,by:0});
  const players=[{},{},{x:-1.3,z:-5},{x:2.4,z:-1.6}];
  const read=(t,retry)=>readDefense(tr,players,i=>i===3,2,t,2,retry);
  const first=read(12,false);
  assert.equal(first.ic,null);
  assert.ok(Number.isFinite(first.reviewAt));
  players[3].z=-8.2;
  const cover=read(first.reviewAt,true);
  assert.equal(cover.ic.slot,3);
  assert.equal(cover.reviewAt,Infinity);
  players[2]={x:cover.ic.x,z:cover.ic.z};
  assert.equal(read(first.reviewAt,true).ic,null);
});

test('mixed doubles reserve playable balls, split the middle and cover short balls on either end',()=>{
  for(const team of [0,1])for(const lane of [1,-1]){
    const sign=1-team*2,human=team*2+(lane===sign?0:1),bot=human^1;
    for(const target of ['player','middle','partner','cover','late']){
      const g=new Match({now:10,diff:2,seed:3,
        slots:Array.from({length:4},(_,i)=>i===bot?[0,'']:[1,'p'+i])});
      const short=target==='cover';
      const place=(i,x,z)=>Object.assign(g.players[i],{x,tx:x,z,tz:z});
      place(human,lane*2.15,sign*(short?9.25:5.7));
      place(bot,lane*(short?-.35:-2.15),sign*(short?1.8:5.7));
      const side=target==='player'?1:target==='middle'?0:short?.52:-1;
      g.shot={...makeShot({kind:short?'drop':'drive',team:1-team,p:[0,1.1,-sign*(short?2.5:6.5)],
        aim:-sign*lane*side*.55,power:.65,q:'perfect',rnd:shotRandom(315)}),s:1,t0:12,by:(1-team)*2};
      g.traj=computeTraj(g.shot);
      assert.equal(g.traj.outcome.winner,1-team);
      g.phase='rally';g.rally=2;g.seq=1;g.planBots(12);
      const shouldChase=short||target==='partner'||target==='late';
      assert.equal(g.plan?.slot,shouldChase?bot:undefined,target);
      if(target==='late')place(human,g.plan.x,g.plan.z);
      for(let j=0;j<320&&g.phase==='rally'&&g.seq===1;j++){
        const t=12+j/50;
        g.tick(t);
        if(target==='player'){
          assert.equal(g.seq,1);
          assert.ok(g.players[bot].tx*lane<0);
          g.input(human,{rid:g.rid,ts:t,hit:{s:2,t0:t,kind:'drive',power:.6,aim:0}},t);
        }
      }
      const expected=target==='player'?human:short||target==='partner'?bot:null;
      assert.equal(g.seq,expected===null?1:2,target);
      if(expected!==null)assert.equal(g.shot.by,expected);
    }
  }
});

test('clean passes and tape grazes preserve free flight, mesh impacts still stop the ball',()=>{
  for(const team of [0,1]){
    const sign=1-team*2;
    const flight=(vy,z=4)=>computeTraj({p:[.1,1.3,sign*z],v:[0,vy,-14*sign],team,t0:0,kind:'serve',sv:1,bx:1});
    for(const vy of [.175,.075]){
      const tr=flight(vy),free=flight(vy,7);
      assert.equal(tr.events[0].type,vy===.175?'floor':'tape');
      assert.equal(tr.outcome.reason==='let',vy===.075);
      // The reference shot is translated 3 m and has not reached the net yet.
      for(let i=60;i<=100;i++)for(let axis=0;axis<3;axis++){
        const k=i*3+axis;
        assert.ok(Math.abs(free.P[k]-tr.P[k]-(axis===2?sign*3:0))<1e-5);
        assert.equal(tr.W[k],free.W[k]);
      }
    }
    const blocked=flight(-1);
    assert.equal(blocked.events[0].type,'net');
    assert.equal(blocked.outcome.reason,'net');
    assert.ok(blocked.P[3*90+2]*sign>0);
  }
});

test('Pro doubles cover fast attacks and low slices from both sides without skipping contact',()=>{
  const counts=[];
  for(const diff of [0,1,2]){
    const rnd=shotRandom(1701);
    let legal=0,returned=0;
    for(const kind of ['drive','volley','slice','smash','vibora','lob','bajada','drop']){
      let faced=0,played=0;
      for(let i=0;i<60;i++){
        const g=new Match({now:10,diff,seed:1+Math.floor(rnd()*1e8),
          slots:[[1,'a'],[1,'b'],[0,''],[0,'']]});
        const side=i%2?1:-1,over=kind==='smash'||kind==='vibora';
        const near=over||kind==='volley'||kind==='drop';
        const p=[side*(.2+3.9*rnd()),over?1.9+.6*rnd():.72+.65*rnd(),near?1.2+3*rnd():5+4*rnd()];
        g.shot={...makeShot({p,kind,team:0,aim:2*rnd()-1,power:.2+.8*rnd(),q:'perfect',rnd}),s:1,t0:12,by:0};
        g.traj=computeTraj(g.shot);
        if(g.traj.outcome.winner!==0)continue;
        faced++;
        g.phase='rally';g.seq=1;g.rally=2;
        for(const slot of [2,3])Object.assign(g.players[slot],{x:slot===2?-2.2:2.2,z:i%3===0?-3.8:-6.6});
        g.planBots(12);
        for(let j=0;j<320&&g.seq===1&&g.phase==='rally';j++)g.tick(12+j/50);
        if(g.seq===1)continue;
        assert.ok(g.shot.by===2||g.shot.by===3);
        assert.ok(g.shot.contact?.impulse>0 && g.shot.t0>12);
        if(g.traj.outcome.winner===1)played++;
      }
      if(diff===2)assert.ok(faced>=50 && played/faced>=.9,kind+' '+played+'/'+faced);
      legal+=faced;returned+=played;
    }
    counts.push(returned/legal);
  }
  assert.ok(counts[2]>.95 && counts[2]>counts[1]+.08 && counts[2]>counts[0]+.08);
});

const arena=(n=4,diff=1,seed=1)=>new Match({now:10,diff,seed,
  slots:[[1,'a'],...Array.from({length:n-1},()=>[0,''])]});
function shortServe(n,diff,seed,parity,st,wide){
  const g=arena(n,diff,seed);
  if(parity){g.score.p[0]=1;g.newRally(11)}
  const aim=(wide-2.5)/2.5*(parity?1:-1);
  assert.ok(g.input(0,{rid:g.rid,ts:12,hit:{s:1,t0:11.86,kind:'serve',power:seed/10,st,aim,wide,depth:.38}},12));
  return g;
}

test('two recorded low pickups land in play, including the original flat drive',()=>{
  for(const p of [[-.124,.617,-.497],[.106,.585,-.49]]){
    const c=chooseShot({ball:p,team:1,bounces:1,opps:[{x:2,z:7},{x:-2,z:3}],rnd:()=>.5});
    assert.equal(c.kind,'slice');
    for(const kind of ['drive',c.kind]){
      const shot=makeShot({kind,p,team:1,aim:Math.sign(p[0])*.85,power:.9,rnd:()=>.5});
      const {events:[e]}=computeTraj(shot);
      assert.equal(e.type,'floor');
      assert.ok(e.p[2]>0 && e.p[2]<C.L && Math.abs(e.p[0])<C.W);
      assert.ok(shot.v[1]<7);
    }
  }
});

test('both diagonals, all serve types and levels, solo and doubles, no instant wild returns',()=>{
  let returns=0;
  for(const n of [2,4])for(const diff of [0,1,2])for(const parity of [0,1])
    for(const st of ['flat','kick','slice'])for(const wide of [.07,2.4,4.895])for(let seed=1;seed<=10;seed++){
      const g=shortServe(n,diff,seed,parity,st,wide);
      const bounce=g.shot.t0+g.traj.events[0].t;
      for(let i=0;i<345 && g.seq===1 && g.phase==='rally';i++)g.tick(12+i/60);
      if(g.seq===1){assert.equal(wide,4.895);continue}
      returns++;
      assert.equal(g.shot.by,g.receiver);
      assert.ok(g.shot.t0>=bounce && g.shot.v[2]>0 && g.shot.v[1]<8);
      assert.notEqual(g.traj.outcome.reason,'fuera');
    }
  assert.ok(returns>900);
});

test('low returns and lobs stay finite and travel forward for either team',()=>{
  const rnd=shotRandom(991);
  for(const kind of ['drive','volley','slice','drop','lob','chiquita'])
    for(const x of [-4,0,4])for(const y of [.23,.42,.71,.96,1.1,1.23])
      for(const z of [.08,.25,.5,.75,1,1.4,2,3])for(let i=0;i<10;i++){
        const team=i%2,sign=1-2*team;
        const shot=makeShot({kind,p:[x,y,sign*z],team,aim:rnd()*2-1,power:rnd(),spin:rnd()*2-1,
          rnd,skill:1.75,run:4,inSpd:7,q:['good','perfect','stretch'][i%3]});
        assert.ok(shot.v.every(Number.isFinite));
        assert.ok(shot.v[2]*sign<0 && shot.v[1]<(kind==='lob'?16:10),JSON.stringify(shot));
      }
});

test('server and client respect the fence, opening and reach on both halves',()=>{
  for(const team of [0,1])for(const side of [-1,1]){
    const sign=1-team*2;
    const p={x:side*5.4,z:sign*3,vx:side*4,vz:0};
    clampHalf(p,team,side*4.7,p.z);
    assert.ok(Math.abs(p.x)<=4.751);
    assert.ok(!courtReach(p,[side*5.3,1,p.z]));
    p.z=sign*.65;
    assert.ok(courtReach(p,[side*5.3,1,p.z]));
    p.x=side*5.1;
    clampHalf(p,team,side*4.7,p.z);
    assert.equal(p.x,side*5.1);
    assert.ok(!courtReach({x:side*5.5,z:sign*6},[side*4.7,1,sign*6]));
  }
});

test('Pro goes through the doorway to retrieve an escaping ball, without crossing the fence',()=>{
  const g=new Match({now:10,diff:2,seed:3,slots:[[1,'a'],[0,'']]});
  g.shot={p:[3.6,2.2,.1],v:[2.4,-2,-1.5],t0:12,team:0,kind:'drive',by:0,s:1};
  g.traj=computeTraj(g.shot);
  assert.equal(g.traj.outcome.reason,'puerta');
  g.phase='rally';g.rally=2;g.seq=1;
  const p=g.players[1];
  Object.assign(p,{x:.6,z:-1.6});
  g.planBots(12);
  let through=false;
  for(let i=0;i<120 && g.seq===1;i++){
    g.tick(12+i/50);
    if(p.x>4.75 && p.x<5.35){
      assert.ok(-p.z>=.45 && -p.z<=.9+1e-6);
      through=true;
    }
  }
  assert.ok(through && p.x>=5.35);
  assert.equal(g.seq,2);
  assert.ok(g.shot.p[0]>5 && g.shot.contact.impulse>0);
});

test('outside recovery may go around a post but cannot cross solid mesh or land outside',()=>{
  for(const side of [1,-1]){
    const shot={team:0,p:[side*5.55,.75,.32],v:[-side*4,1,-7],t0:0};
    const tr=computeTraj(shot);
    assert.equal(tr.events[0].type,'floor');
    assert.equal(tr.outcome.winner,0);
    assert.equal(computeTraj({...shot,p:[side*5.55,.75,3]}).outcome.reason,'pared');
    assert.equal(computeTraj({...shot,v:[side,1,-7]}).outcome.reason,'fuera');
  }
});

test('exact tick lookup and service bounce eligibility agree at non-zero match times',()=>{
  const g=shortServe(4,1,3,1,'slice',.07);
  const tr=g.traj;
  const hit=tr.B.findIndex(b=>b===1);
  for(const t0 of [tr.t0,1797194800.366]){
    const clock={...tr,t0};
    for(let i=0;i<=tr.n;i++)assert.equal(idxAt(clock,t0+i*C.DT),i);
  }
  assert.ok(!hittableIdx(tr,hit-1,1));
  assert.ok(hittableIdx(tr,g.plan.i,1));
  assert.equal(g.receiver,3);
  assert.ok(!g.strike(2,{kind:'drive'},g.plan.t,true,g.players[3]));
});

test('bot service mix clears the tape, including second serves and both sides',()=>{
  const rnd=shotRandom(13),types=new Set();
  for(const team of [0,1])for(const x of [-2.3,2.3])for(const second of [false,true])
    for(const level of [0,1,2])for(let i=0;i<20;i++){
      const s=1-team*2,pick=chooseServe(team,x,level,second,rnd);
      types.add(pick.st);
      const sh=makeShot({...pick,p:[x+s*C.SERVE_X,.85,s*7.25],serverX:x,team,stype:pick.st,rnd});
      const {events,outcome}=computeTraj(sh);
      assert.equal(events[0].type,'floor');
      assert.notEqual(outcome.reason,'let');
      assert.ok(Math.abs(events[0].p[0]+Math.sign(x)*pick.wide)<.01);
      assert.ok(Math.abs(events[0].p[2]+s*pick.depth)<.01);
    }
  assert.equal(types.size,3);
});

test('server uses placed serves and recovers from a missed intercept without a phantom hit',()=>{
  const g=new Match({now:10,slots:[[0,''],[0,'']],seed:9});
  g.tick(13);
  assert.equal(g.shot.sv,1);
  assert.equal(g.traj.events[0].type,'floor');
  assert.ok(g.plan);
  g.plan.t=13.01; // force the first attempt before a legal contact
  g.tick(13.02);
  assert.equal(g.seq,1);
  assert.ok(g.plan && g.plan.t>13.02);
});

test('timeout, let on second serve, double fault and stale input do not double-count',()=>{
  const g=arena();
  g.tick(26);
  assert.equal(g.faults,1);
  assert.match(g.msg.b,/время/);
  const old=g.rid;
  g.input(0,{rid:old,ts:26,x:4,z:2},26);
  assert.equal(g.players[0].stamp,-Infinity);
  g.tick(28);
  g.award(29,'let',-1);
  assert.equal(g.faults,1);
  assert.deepEqual(g.score.p,[0,0]);
  g.tick(31);g.tick(46);g.tick(46.1);
  assert.deepEqual(g.score.p,[0,1]);
  assert.equal(g.faults,0);
  assert.equal(g.msg.b,'двойная ошибка');
  g.tick(49);
  assert.ok(!g.input(0,{rid:old,ts:49,hit:{s:1,t0:49,kind:'serve'}},49));
  assert.equal(g.seq,0);
});
