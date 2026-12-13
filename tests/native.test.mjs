import test from 'node:test';
import assert from 'node:assert/strict';
import { C, computeTraj, makeShot } from '../public/js/physics.js';
import { assistAim, fenceContact, glassE } from '../public/js/engine/contact.js';
import { insertSnapshot, sampleRemote, ballCorrection, advanceBallDelay } from '../public/js/engine/snapshots.js';
import { makeMotion, advanceMotion, motionMasks } from '../public/js/engine/dynamics.js';

test('online ball presentation cannot stall or jump when the receiver changes',()=>{
  for(const fps of [30,60,120]){
    let debt=0;
    for(const target of [.45,0]){
      for(let i=0;i<fps*2;i++){
        const next=advanceBallDelay(debt,target,1/fps);
        assert.ok(Math.abs(next-debt)*fps<=.180001);
        assert.ok(next>=0 && next<=.18);
        debt=next;
      }
      assert.ok(Math.abs(debt-Math.min(.18,target))<.001);
    }
  }
});

test('late snapshots fill gaps and duplicates cannot replace trusted positions',()=>{
  const b=[];
  for(const t of [0,0.1,0.05,0.15]) assert.ok(insertSnapshot(b,t,t*2,-t));
  assert.equal(insertSnapshot(b,0.05,4,0),false);
  assert.equal(insertSnapshot(b,Infinity,0,0),false);
  const out=[];
  assert.ok(sampleRemote({nb:b},0.075,out));
  assert.ok(Math.abs(out[0]-0.15)<1e-8);
  assert.equal(b[1].x,0.1);
  for(let i=4;i<90;i++)insertSnapshot(b,i/20,i/20,0);
  assert.equal(b.length,40);
  assert.equal(insertSnapshot(b,0.1,0,2),false);
});

test('direction reversal is monotone and extrapolation stops within 80 cm',()=>{
  const p={nb:[]}, out=[];
  [[0,0],[0.12,1],[0.15,0.99],[0.21,0.2],[0.2101,1]].forEach(([t,x])=>insertSnapshot(p.nb,t,x,-x));
  for(let i=120;i<=150;i++) {
    sampleRemote(p,i/1000,out);
    assert.ok(out[0]>=0.99 && out[0]<=1);
  }
  sampleRemote(p,1,out);
  assert.ok(Math.hypot(out[0]-1,out[1]+1)<=0.800001);
  const last=out.slice();
  sampleRemote(p,60,out);
  assert.deepEqual(out,last);
});

test('visual ball corrections decay smoothly and finish without residual offset',()=>{
  for(const tau of [90,120,180]){
    let k=1;
    for(let i=0;i<600;i++){
      const v=ballCorrection(i,tau);
      assert.ok(v>=0 && v<=k);
      k=v;
    }
    assert.equal(ballCorrection(0,tau),1);
    assert.equal(ballCorrection(tau*3,tau),0);
  }
});

test('side and back wall contacts use the remainder of the 240 Hz step',()=>{
  for (const axis of [0,2]) for(const dir of [-1,1]){
    const p=[0,1.1,8],v=[0,0,0],limit=(axis===0?C.W:C.L)-C.R;
    p[axis]=dir*(limit-0.01);v[axis]=dir*18;
    const traj=computeTraj({p,v,w:[0,0,0],team:0,t0:0,sd:99});
    const d=dir*traj.P[3+axis];
    assert.ok(d<limit-0.02 && d>limit-0.04);
    assert.ok(traj.events.some(e=>e.type==='glass'||e.kind==='glass'));
  }
  assert.ok(glassE(18)<glassE(5));
});

test('mesh and post scatter never create translational energy',()=>{
  for (const hard of [true,false]) for(const speed of [0,0.03,1,7,28,-6]) {
    for(let i=0;i<100;i++){
      const input=[speed,speed*0.1,-speed*0.25];
      const bounced=fenceContact(i,...input,hard,(i,k)=>((i*71+k*5)%100)/100);
      assert.ok(Math.hypot(...bounced)<=Math.hypot(...input)+1e-9);
      assert.ok(bounced[0]*speed<=0);
    }
  }
});

test('a seeded swing also reproduces its subsequent fence response',()=>{
  const shot=()=>makeShot({kind:'drive',p:[0,1,7],team:0,rnd:()=>0.4});
  assert.deepEqual(shot(),shot());
});

test('aim assistance preserves central input and monotonically softens extremes',()=>{
  let last=0;
  for(let i=1;i<=100;i++){
    const a=i/100,v=assistAim(a,1);
    assert.ok(v>last && v<=a);
    assert.equal(assistAim(-a,1),-v);
    if(a<=0.75)assert.equal(v,a);
    last=v;
  }
  assert.ok(last>0.93 && last<0.95);
});

test('secondary motion stays bounded and settles when the player stops',()=>{
  for(const hz of [30,60,120,240]) {
    const m=makeMotion();
    for(let i=0;i<hz;i++)advanceMotion(m,1/hz,25,10,7,4,9);
    assert.ok(Math.abs(m.offset[0])>0.002 && Math.abs(m.offset[4])<=0.0271);
    for(let i=0;i<hz;i++)advanceMotion(m,1/hz,0,0,0,0,0);
    assert.ok(Math.abs(m.offset[4])<0.00001);
    advanceMotion(m,1,0,0,0,0,0);
    assert.ok(m.offset.every(v=>v===0));
  }
  const weights=[];
  motionMasks(0.94,0.055,0,1,weights,0);
  assert.deepEqual(weights,[0,0]);
  motionMasks(0.96,-0.05,0,1,weights,0);
  assert.ok(weights[1]>0.5);
});

test('jersey twist drives a delayed hem at rest and resets without widening the draw block',()=>{
  for(const hz of [30,60,120]){
    const m=makeMotion();
    advanceMotion(m,1/hz,0,0,0,0,0,12);
    assert.ok(m.offset[7]>m.hem);
    for(let i=0;i<hz/2;i++)advanceMotion(m,1/hz,0,0,0,0,0,12);
    assert.ok(m.hem>.003 && m.hem<.014 && m.offset[1]>0);
    assert.equal(m.offset.length,8);
    advanceMotion(m,.5,0,0,0,0,0);
    assert.equal(m.hem,0);assert.equal(m.hemV,0);
  }
});
