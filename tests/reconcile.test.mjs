import test from 'node:test';
import assert from 'node:assert/strict';
import {Match} from '../lib/match.mjs';
import {computeTraj,posAt} from '../public/js/physics.js';
import {MovementSync} from '../public/js/engine/reconcile.js';

const slots=Array.from({length:4},(_,i)=>[1,'peer'+i,'P'+i,'start','',i,false,{role:'spin',shoes:'all'}]);

// Two players can legally reach this low drive, 40 ms apart. Deliver the
// later stroke first, as on a pair with different uplinks.
function contested(){
  const g=new Match({slots,now:10,diff:2,seed:42});
  g.shot={t0:12,kind:'drive',s:1,p:[0,1.35,5],v:[0,2.1,-13],team:0,by:0};
  g.traj=computeTraj(g.shot);g.phase='rally';g.seq=g.rally=1;g.at=12;
  for(const i of [2,3]){
    const z=posAt(g.traj,i===2?12.5:12.54,[])[2]-.35;
    const x=i===2?-.45:.45;
    Object.assign(g.players[i],{x,tx:x,z,tz:z});
  }
  for(let i=0;i<30;i++)g.tick(12+i*.02);
  return g;
}
const hit=(g,i,t,now,extra={})=>g.input(i,{rid:g.rid,ts:t,hit:{
  s:2,t0:t,power:.8,aim:.4,kind:'drive',...extra
}},now,now-t);

test('earlier legal contact wins once, independently of packet order',()=>{
  const a=contested(),b=contested();
  assert.ok(hit(a,3,12.54,12.58));
  assert.ok(a.charge[3]>0);
  assert.ok(hit(a,2,12.50,12.62));
  assert.ok(hit(b,2,12.50,12.58));
  assert.ok(!hit(b,3,12.54,12.62));
  assert.deepEqual(a.shot,b.shot);
  assert.deepEqual(a.charge,b.charge);
  assert.equal(a.charge[3],0);
  assert.equal(a.snapshot(12.62).rev,1);
  assert.equal(a.seq,2);
  assert.equal(a.rally,2);
  assert.ok(!hit(a,3,12.54,12.65,{prevRev:1}));
  assert.equal(a.shot.by,2);
});

test('contested returns cannot bypass reach, ownership, age or point boundaries',()=>{
  const g=contested();
  assert.ok(hit(g,3,12.54,12.58));
  const old=g.shot,prior=g.charge.slice();
  assert.ok(!hit(g,0,12.5,12.62));
  assert.ok(!hit(g,2,12.5,12.62,{kind:'smash'}));
  assert.ok(!hit(g,2,12.5,12.62,{prevRev:1}));
  assert.ok(!hit(g,2,12.5,12.73));
  assert.equal(g.shot,old);
  assert.deepEqual(g.charge,prior);
  g.award(12.74,'doble',1,false);
  assert.ok(!hit(g,2,12.5,12.75));
  assert.equal(g.undo,null);
});

test('reconciliation replays buffered travel, keeps acceleration and ignores expired samples',()=>{
  const sync=new MovementSync(),p={x:1,z:7,vx:0,vz:-4};
  sync.sent(10,p);
  p.z=6.75;sync.sent(10.05,p);
  p.z=6.6;
  sync.receive([10,1.3,7],p,0);
  sync.step(p,0,.016);
  assert.ok(p.x>1 && p.x<1.3);
  sync.receive([10,3.8,4],p,0);
  for(let i=0;i<40;i++)sync.step(p,0,1/60);
  assert.ok(Math.abs(p.x-1.3)<.001);
  assert.equal(p.z,6.6);
  assert.equal(p.vz,-4);
  sync.reset();
  sync.receive([10.05,-3.5,2],p,0);
  assert.ok(Math.abs(p.x-1.3)<.001);
  for(let i=1;i<=200;i++)sync.sent(11+i/20,p);
  assert.equal(sync.queue.length,40);
});

test('a late movement acknowledgement cannot replay a step through side glass',()=>{
  const sync=new MovementSync(),p={x:1,z:5,vx:3,vz:0};
  sync.sent(1,p);
  p.x=1.5;sync.sent(1.05,p);
  sync.receive([1,4.7,5],p,0);
  assert.ok(p.x>=4.7 && p.x<=4.751);
});

test('server acknowledges actual travel and rejects malformed shot timestamps before moving',()=>{
  const g=new Match({now:10,slots});
  g.input(1,{rid:1,ts:10.1,x:4,z:5,hit:{s:1,t0:10.15,kind:'serve'}},10);
  assert.equal(g.players[1].stamp,-Infinity);
  const p=g.players[1],x=p.x;
  g.input(1,{rid:1,ts:10,x:4,z:p.z},10);
  g.tick(10.02);
  assert.equal(g.snapshot(10.02).ack[1],null);
  g.input(1,{rid:1,ts:10.03,x:4,z:p.z},10.03);
  const h=g.snapshot(10.03);
  assert.deepEqual(h.ack[1],[10,x+.125,p.z]);
  assert.ok(h.energy[1]>0 && h.energy[1]<1);
  assert.ok(h.vel[1][0]<=6.25);
});

test('competitive snapshots strip builds and use standard rules, private warm-up is scoreless',()=>{
  const opts={now:10,slots,room:'pf-test',rules:{surface:'roof',mod:'wind'},warmup:true};
  for(const mode of [{ranked:true},{tour:{id:'league'}}]){
    const g=new Match({...opts,...mode});
    const h=g.snapshot(10);
    assert.ok(h.competitive && !h.warmup && !h.rules);
    assert.ok(h.sl.every(s=>s.length===7));
    g.award(12,'doble',0,false);
    assert.deepEqual(g.charge,[0,0,0,0]);
  }
  const g=new Match(opts);
  assert.deepEqual(g.rules,opts.rules);
  assert.equal(g.players[0].grip,.97);
  for(let i=0;i<8;i++){
    const t=12+i;
    g.award(t,'doble',1,false);
    g.tick(t+.81);
    assert.equal(g.srv,(i+1)%4);
    assert.deepEqual(g.score.p,[0,0]);
  }
});
