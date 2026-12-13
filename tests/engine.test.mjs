import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FrameClock, FuegoEngine } from '../public/js/engine/runtime.js';
import { FrameBudget } from '../public/js/engine/budget.js';
import { C, computeTraj, makeShot } from '../public/js/physics.js';
import { Sound } from '../public/js/audio.js';

test('26 ms hit-stop is frame independent and never rewinds network time', () => {
  for (const hz of [30, 60, 90, 120, 144]) {
    const clock = new FrameClock();
    clock.slow(6, 0.026, 0);
    let loss = 0;
    for (let i=1; i<=hz; i++) {
      const f = clock.tick(i * 1000 / hz);
      loss += clock.lostSeconds(f, false);
      assert.equal(clock.lostSeconds(f, true), 0);
    }
    assert.ok(Math.abs(loss - 0.026) < 1e-8);
  }
});

test('one stalled frame does not poison the median or resume with stale time', () => {
  const c = new FrameClock();
  assert.equal(c.tick(8, true), null);
  assert.equal(c.tick(16, true).gap, 16);
  const f = c.tick(9016);
  assert.equal(f.hitch, true);
  assert.ok(f.median < 17);
  c.resetSimulation(f.t-f.median);
  assert.ok(c.advance(f.t, 1, 0, () => {}) < 0.017);
});

test('substeps are bounded and visual updates fire once', () => {
  const clock = new FrameClock(), steps = [];
  clock.advance(205, 2, 0, (...args) => steps.push(args));
  assert.equal(steps.length, 6);
  assert.ok(steps.every(([dt]) => dt <= 0.04));
  assert.equal(steps.filter(s => s[2] > 0).length, 1);
  assert.equal(steps.at(-1)[1], 2);
});

test('one frame loop, input before simulation, paused render suppression and teardown', () => {
  const events = [], pending = new Map();
  let next = 0, draw = true;
  const scheduler = {
    requestAnimationFrame(fn) { pending.set(++next, fn); return next; },
    cancelAnimationFrame(id) { pending.delete(id); }
  };
  const consume = () => {
    const [id, fn] = pending.entries().next().value;
    pending.delete(id); fn();
  };
  const engine = new FuegoEngine({
    scheduler, clock: { tick: () => ({gap: 16}) },
    input: () => events.push('input'),
    update: () => { events.push('update'); return draw ? 0 : null; },
    view: { quality: () => 'high', render: () => events.push('draw'), dispose: () => events.push('dispose') }
  });
  engine.start(); engine.start();
  assert.equal(pending.size, 1);
  consume(); draw = false; consume();
  engine.stop(); engine.start(); engine.dispose(); engine.dispose(); engine.start();
  assert.deepEqual(events, ['input','update','draw','input','update','dispose']);
  assert.equal(pending.size, 0);
});

test('quality budget resists isolated stalls, scales down and recovers', () => {
  const b = new FrameBudget();
  b.measure(4);
  for (let i=0; i<35; i++) b.measure(1/35);
  assert.equal(b.scale, 1);
  for (let i=0; i<90; i++) b.measure(1/35);
  assert.ok(b.scale < 1);
  for (let i=0; i<1200; i++) b.measure(1/60);
  assert.equal(b.scale, 1);
  assert.ok(b.pixelRatio('high',3840,2160,2)**2*3840*2160 <= 3500001);
  assert.equal(b.pixelRatio('low',390,844,3),1);
});

test('a shot produces identical trajectories on both clients regardless of frame rate', () => {
  assert.equal(C.DT, 1/240);
  for (const kind of ['lob','drive','smash','slice']) {
    const shot = makeShot({kind, p:[0,kind==='smash'?2.6:1,5], team:0, rnd:()=>0.5});
    shot.sd = 145;
    const a=computeTraj(shot), b=computeTraj(JSON.parse(JSON.stringify(shot)));
    assert.ok(a.P.length > 3 && a.P.every(Number.isFinite));
    assert.deepEqual(a.P,b.P);
    assert.deepEqual(a.events,b.events);
    assert.deepEqual(a.outcome,b.outcome);
  }
});

test('trophy stays within mobile geometry and download budgets', () => {
  const glb = readFileSync(new URL('../public/assets/models/fuego.glb', import.meta.url));
  assert.equal(glb.readUInt32LE(0),0x46546c67);
  assert.equal(glb.readUInt32LE(8),glb.length);
  assert.ok(glb.length < 100000);
  const json=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  const p=json.meshes[0].primitives[0];
  assert.ok(json.accessors[p.indices].count/3 <= 3600);
  assert.ok('COLOR_0' in p.attributes);
});

test('score audio respects mute, suspended contexts and win/loss direction', () => {
  const s = new Sound(), notes=[];
  s.score(true);
  s.ctx = {state:'suspended', currentTime:1,
    createGain: () => ({gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}}}),
    createOscillator: () => ({frequency:{},connect:()=>({connect(){}}),start(){ notes.push(this.frequency.value); },stop(){}})
  };
  s.score(true); s.ctx.state='running'; s.enabled=false; s.score(true);
  assert.equal(notes.length,0);
  s.enabled=true; s.score(true); s.score(false);
  assert.ok(notes[0]<notes[1] && notes[2]>notes[3]);
});

test('3x phone retains density in landscape and recovers after rotation',()=>{
  const b=new FrameBudget();
  for(const [w,h] of [[956,440],[440,956]]){
    assert.equal(b.pixelRatio('mid',w,h,3),2.5);
    assert.equal(b.pixelRatio('high',w,h,3),3);
    for(let i=0;i<320;i++)b.measure(1/30);
    assert.ok(b.pixelRatio('mid',w,h,3)>=1.79);
    assert.ok(b.pixelRatio('high',w,h,3)>=2.39);
    b.reset();
  }
});

import {collideBlade, sweepFace, HALF_DEPTH} from '../public/js/engine/blade.js';

test('swept ball hits the face between ticks, clips the bevel and ignores misses and separation',()=>{
  const front=sweepFace([0,0,.4],[0,0,-.4],C.RS);
  assert.ok(Math.abs(.4-.8*front.fraction-HALF_DEPTH-C.RS)<1e-6);
  assert.deepEqual(front.normal,[0,0,1]);
  const rim=sweepFace([.145,0,.3],[.145,0,-.3],C.RS);
  assert.ok(rim.normal[0]>.4 && rim.normal[2]<.95);
  assert.equal(sweepFace([.17,0,.3],[.17,0,-.3],C.RS),null);
  assert.equal(sweepFace([0,0,.04],[0,0,.2],C.RS),null);
});

test('both court ends share impulse, eccentricity, aim and finite assisted reach',()=>{
  for(const team of [0,1]){
    const sign=team?-1:1;
    const drive=(offset,aim=0,power=.6)=>{
      const to=[(.45+offset)*sign,1,4.65*sign],from=[to[0],1,to[2]-16*C.DT*sign];
      return collideBlade({player:{x:0,z:5*sign},team,kind:'drive',aim,power,
        from,to,predicted:to,dt:C.DT,radius:C.RS});
    };
    const centre=drive(0),edge=drive(.94);
    assert.ok(centre.timeBack>0 && centre.timeBack<C.DT);
    assert.ok(centre.impulse>edge.impulse && edge.oblique<1);
    assert.ok(drive(0,0,1).impulse>drive(0,0,0).impulse);
    assert.ok(drive(0,.8).normal[0]*sign>0);
    assert.equal(drive(.97),null);
    const launch=impact=>makeShot({kind:'drive',team,p:impact.ball,impact,power:.6,rnd:()=>.5});
    assert.ok(Math.hypot(...launch(centre).v)>Math.hypot(...launch(edge).v));
    assert.deepEqual(launch(centre),launch(drive(0)));
    assert.notEqual(launch(edge).tp,launch(centre).tp);
  }
});

test('racket motion transfers bounded approach speed and lateral momentum on either team',()=>{
  for(const team of [0,1]){
    const s=team?-1:1,to=[.45*s,1,4.65*s];
    const hit=(vx,vz)=>collideBlade({player:{x:0,z:5*s,vx:vx*s,vz:vz*s},team,kind:'drive',
      aim:0,power:.6,from:[to[0],1,to[2]-16*C.DT*s],to,predicted:to,dt:C.DT,radius:C.RS});
    const approach=hit(0,-4),retreat=hit(0,4),still=hit(0,0);
    assert.ok(approach.impulse>still.impulse && still.impulse>retreat.impulse);
    assert.ok(hit(0,-100).normalSpeed-still.normalSpeed<2);
    const launch=impact=>makeShot({kind:'drive',team,p:to,impact,power:.6,rnd:()=>.5});
    assert.ok(Math.hypot(...launch(approach).v)>Math.hypot(...launch(retreat).v));
    assert.ok(s*(launch(hit(4,0)).v[0]-launch(hit(-4,0)).v[0])>.02);
    assert.deepEqual(launch(still),launch(hit(0,0)));
  }
});

test('rotating racket transfers the velocity of the material point on each court end',()=>{
  for(const team of [0,1]){
    const s=team?-1:1;
    const at=x=>{
      const to=[s*x,1,s*4.65];
      return collideBlade({player:{x:0,z:s*5},team,kind:'drive',power:.6,aim:0,
        from:[s*x,1,s*(4.65-16*C.DT)],to,predicted:to,dt:C.DT,radius:C.RS});
    };
    const centre=at(.45),edge=at(1.19);
    const delta=hit=>Math.hypot(...hit.surface.map((v,i)=>v-hit.velocity[i]));
    assert.ok(delta(edge)>delta(centre));
    for(const hit of [centre,edge]){
      assert.ok(Math.abs(hit.normalSpeed-hit.normal.reduce((a,n,i)=>a+n*hit.surface[i],0))<1e-8);
      assert.ok(Math.abs(Math.hypot(...hit.normal)-1)<1e-7);
    }
  }
});
