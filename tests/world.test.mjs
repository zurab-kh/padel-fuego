import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTour, recordTour, stops, validCity } from '../public/js/engine/tour.js';
import { Replay } from '../public/js/engine/replay.js';
import { FuegoEngine, FrameClock } from '../public/js/engine/runtime.js';
import { C, computeTraj } from '../public/js/physics.js';
import { Vector3, Quaternion, GLTFLoader } from '../public/js/vendor/geometry.js';

test('career progression, rematches, locked events and corrupted saves',()=>{
  let state=readTour(null);
  assert.equal(state.rating,1000);
  assert.equal(validCity('2'),0);
  assert.equal(readTour({cleared:100}).cleared,6);
  assert.deepEqual(recordTour(state,5,true),state);
  const old=state;
  state=recordTour(state,0,false);
  assert.equal(old.played,0);
  assert.ok(state.rating<old.rating && state.cleared===0);
  for(let i=0;i<stops.length;i++) {
    state=recordTour(state,i,true);
    assert.equal(state.cleared,i+1);
    state=recordTour(state,i,true);
    assert.equal(state.cleared,i+1);
  }
  assert.equal(state.wins,12);
  assert.equal(state.played,13);
});

test('replay retains only the current rally and a bounded interpolated pose history',()=>{
  const rig=()=>({position:new Vector3(),quaternion:new Quaternion()});
  const player={mesh:{g:rig(),body:rig()}}, replay=new Replay();
  const scene={setTiming(){},setPower(){},setAim(){},setLanding(){},setServeBox(){},setBall(){},debugCam(pos){this.cam=pos}};
  for(let i=0;i<360;i++){
    player.mesh.g.position.x=i;
    replay.capture(i/30,1,[player],[i,2,3],{kind:'drive'});
  }
  assert.equal(replay.count,256);
  assert.equal(replay.begin(scene),true);
  assert.equal(replay.advance(1/60,scene,0),true);
  assert.ok(Math.abs(player.mesh.g.position.x-104.34)<0.001);
  assert.equal(replay.ball[0],player.mesh.g.position.x);
  let steps=0;
  while(replay.advance(1/60,scene,1))assert.ok(++steps<1000);
  replay.stop(scene);
  assert.equal(scene.cam,null);
  replay.capture(13,2,[player],[0,2,3],{kind:'lob'});
  assert.equal(replay.count,1);
  assert.equal(replay.begin(scene),false);
});

test('missing RAF advances online state without synthetic draws or duplicate timers',()=>{
  const clock=new FrameClock(performance.now()-200);
  let pulse,updates=0,draws=0;
  const scheduler={requestAnimationFrame:()=>1,cancelAnimationFrame(){},
    setInterval(fn){assert.equal(pulse,undefined);pulse=fn;return 12},
    clearInterval(id){assert.equal(id,12);pulse=undefined}};
  const engine=new FuegoEngine({clock,scheduler,input:()=>assert.fail('stale input'),
    online:()=>true,update:()=>++updates,view:{render(){draws++},quality:()=>'high',dispose(){}}});
  engine.start();engine.start();pulse();pulse();
  assert.equal(updates,1);assert.equal(draws,0);
  engine.dispose();assert.equal(pulse,undefined);
});

test('fractional turf contact uses the exact location and conserves remainder time',()=>{
  const t=computeTraj({t0:0,team:0,p:[0,C.R+0.01,-3],v:[5,-7,-2],tp:0,sp:0,kind:'drive'});
  const floor=t.events[0];
  assert.equal(floor.type,'floor');
  assert.ok(floor.t>0 && floor.t<C.DT);
  assert.ok(Math.abs(floor.p[0]-0.0071)<0.0002);
  assert.ok(t.P[4]>C.R+0.01);
});

test('TripoSR assets decode with outward faces, vertex colours and mobile triangle limits',async()=>{
  for(const name of ['head0','head1','head2','head3','head4','head5','cap']){
    const b=readFileSync('public/assets/models/'+name+'.glb');
    const model=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'');
    const {index,attributes}=model.scene.getObjectByProperty('isMesh',true).geometry;
    assert.ok(attributes.color);
    assert.ok(index.count/3 <= (name==='cap'?1700:['head3','head4','head5'].includes(name)?9600:5300));
    const a=new Vector3(),v=new Vector3(),w=new Vector3();
    let volume=0;
    for(let i=0;i<index.count;i+=3){
      a.fromBufferAttribute(attributes.position,index.getX(i));
      v.fromBufferAttribute(attributes.position,index.getX(i+1));
      w.fromBufferAttribute(attributes.position,index.getX(i+2));
      volume+=a.dot(v.cross(w))/6;
    }
    assert.ok(volume>0,name);
  }
});
