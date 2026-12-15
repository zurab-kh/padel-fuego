import test from 'node:test';
import assert from 'node:assert/strict';
import { C, computeTraj, makeShot, netH, hittableIdx, intercept } from '../public/js/physics.js';
import { courtSettings, normalizeRules } from '../public/js/engine/conditions.js';
import { driveManual, movement } from '../public/js/engine/stride.js';
import { Sound } from '../public/js/audio.js';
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

test('integer fence scatter has stable mesh and post vectors after wire roundtrip',()=>{
  for(const [z,type,expected] of [[-3.6,'mesh',4.93016],[-3.9,'post',4.895324]]){
    const shot={p:[4,.25,z],v:[9,-3,-1],sd:8111,team:0,t0:0};
    const tr=computeTraj(shot);
    assert.equal(tr.events[1].type,type);
    // Sample the original regression point at tick 35, independently
    // of the exact time of contact within tick 31.
    const hit=tr.events[1], k=3*35;
    assert.ok(Math.abs(hit.t-.13154718)<1e-8);
    assert.equal(hit.p[0],C.W-C.R);
    assert.ok(tr.P[3*32]<hit.p[0] && tr.P[k]<tr.P[3*32]);
    assert.ok(Math.abs(tr.P[k]-expected)<1e-5);
    const wire=JSON.parse(JSON.stringify({...shot,t0:1771200000}));
    assert.deepEqual(computeTraj(wire).P,tr.P);
    assert.notEqual(computeTraj({...shot,sd:82}).P[k],tr.P[k]);
    const preview=computeTraj(wire,true);
    assert.deepEqual(preview.outcome,tr.outcome);
    assert.deepEqual(preview.events,tr.events.slice(0,preview.events.length));
  }
});

test('conditions are immutable, ignore overrides and keep classic matches unchanged',()=>{
  const raw={surface:'__proto__',mod:'constructor',netScale:0,pace:30};
  assert.deepEqual(normalizeRules(raw),{surface:'club',mod:'normal'});
  assert.ok(Object.isFrozen(courtSettings(raw)));
  const options={p:[0,1.3,5],team:0,kind:'drive',power:.64,rnd:()=>.5};
  const normal=makeShot(options), safe=makeShot({...options,rules:raw});
  assert.deepEqual(normal.v,safe.v);
  assert.deepEqual(computeTraj(normal).P,computeTraj(safe).P);
  const bounce=[],start=[];
  for(const surface of ['beach','forest','club','roof','neon']){
    const tr=computeTraj({p:[0,1,-2],v:[0,0,0],team:0,t0:0,rules:{surface}});
    const k=3*(Math.ceil(tr.events[0].t/C.DT)+20);
    bounce.push(tr.P[k+1]);
    const p={vx:0,vz:0,grip:courtSettings({surface}).grip};
    driveManual(p,movement.speed,0,1/60);
    start.push(p.vx);
    for(let i=0;i<60;i++)driveManual(p,movement.speed,0,1/60);
    assert.ok(Math.abs(p.vx-movement.speed)<.001);
  }
  assert.ok(bounce.every((h,i)=>!i || h>bounce[i-1]));
  const [sand,forest,club,roof,neon]=start;
  assert.ok(sand<roof && roof<club && club<neon && neon<forest);
});

test('arcade conditions affect live trajectories, AI planning and the legal return window',()=>{
  const shot={p:[.3,1.15,5],team:0,kind:'drive',aim:.2,power:.65,rnd:()=>.5,q:'perfect'};
  const flight=mod=>computeTraj({...makeShot({...shot,rules:{mod}}),t0:0});
  const normal=flight('normal'),turbo=flight('turbo'),wind=flight('wind'),two=flight('double');
  assert.ok(turbo.events[0].t<normal.events[0].t*.94);
  assert.ok(wind.events[0].p[0]>normal.events[0].p[0]+.03);
  assert.equal(normal.outcome.reason,'doble');
  assert.equal(two.outcome.reason,'triple');
  const at=two.events.filter(e=>e.type==='floor')[1].t;
  const ic=intercept(two,1,[1.5,-1.7],6.1,at,.025,2,true);
  assert.ok(ic && ic.b===2 && hittableIdx(two,ic.i,1));
  assert.ok(!hittableIdx(normal,ic.i,1));
  const low={mod:'low'},under={p:[0,1.3,4],v:[0,-.4,-14],team:0,t0:0};
  assert.equal(netH(0,low),.8*netH(0));
  assert.equal(computeTraj(under).events[0].type,'net');
  assert.equal(computeTraj({...under,rules:low}).events[0].type,'floor');
});

test('placed serves stay on target, including crosswind and low net on both sides',()=>{
  for(const team of [0,1])for(const mod of ['normal','turbo','wind','low','double'])
    for(const depth of [.38,4,6.8])for(const stype of ['flat','slice','kick']){
      const sign=1-2*team;
      const input={p:[2.81*sign,.85,7.25*sign],serverX:2.3*sign,team,kind:'serve',
        stype,power:.83,wide:2.75,depth,rnd:()=>.5,rules:{surface:'beach',mod}};
      const shot=makeShot(input);
      input.rules.mod='invalid';
      assert.equal(shot.rules.mod,mod);
      const tr=computeTraj(shot);
      assert.equal(tr.events[0].type,'floor');
      const [x,,z]=tr.events[0].p;
      assert.ok(Math.hypot(x+sign*2.75,z+sign*depth)<.01);
      assert.deepEqual(computeTraj(shot,true).outcome,tr.outcome);
    }
});

test('sweet spot cue is gated by contact, timing, audio state and retrigger delay',()=>{
  const s=new Sound(),starts=[],stops=[],peaks=[];
  const param={setValueAtTime(){},linearRampToValueAtTime:v=>peaks.push(v),exponentialRampToValueAtTime(){}};
  const clean={x:0,y:.001,impulse:.6};
  s.sweetSpot(clean,'perfect'); // before the first unlock
  s.master={};
  s.ctx={state:'suspended',currentTime:1,
    createOscillator:()=>({frequency:param,connect:n=>n,start:t=>starts.push(t),stop:t=>stops.push(t)}),
    createGain:()=>({gain:param,connect:n=>assert.equal(n,s.master)})};
  s.sweetSpot(clean,'perfect');
  s.ctx.state='running';s.enabled=false;s.sweetSpot(clean,'perfect');
  s.enabled=true;s.sweetSpot(clean,'good');
  s.sweetSpot({...clean,x:.03},'perfect');
  s.sweetSpot({...clean,impulse:NaN},'perfect');
  assert.equal(starts.length,0);
  s.sweetSpot(clean,'perfect');s.sweetSpot(clean,'perfect');
  assert.deepEqual(starts,[1,1]);
  assert.ok(stops.every(t=>t>1 && t<1.08));
  s.ctx.currentTime=1.2;
  s.sweetSpot({...clean,impulse:2},'perfect');
  assert.ok(peaks[2]>peaks[0] && peaks[2]<.2);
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
