import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readTour, recordTour, stops, validCity } from '../public/js/engine/tour.js';
import { Replay } from '../public/js/engine/replay.js';
import { FuegoEngine, FrameClock } from '../public/js/engine/runtime.js';
import { C, computeTraj } from '../public/js/physics.js';
import {fitShoes,createStance,resetStance,plantLegs} from '../public/js/engine/footwork.js';
import { Vector3, Quaternion, FuegoGLB, Group, MeshStandardMaterial } from '../public/js/engine/core/index.js';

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
  for(const mode of ['За линией','Сбоку','Сверху','Авто']){
    assert.equal(replay.cycle(),mode);
    replay.advance(1/60,scene,0);
    assert.ok(scene.cam.every(Number.isFinite));
  }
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
  for(const name of ['head0','head1','head2','head3','head4','head5','cap',...Array.from({length:6},(_,i)=>'studio/head'+i)]){
    const b=readFileSync('public/assets/models/'+name+'.glb');
    const model=await new FuegoGLB().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'');
    const {index,attributes}=model.scene.getObjectByProperty('isMesh',true).geometry;
    assert.ok(attributes.color);
    assert.ok(index.count/3 <= (name.startsWith('studio/')?18400:name==='cap'?1700:['head3','head4','head5'].includes(name)?9600:5300));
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

test('all eight rigs keep both original soles grounded at rest, release for a jump and recover',async()=>{
  // Decode the game geometry with the bundled CPU library. No DOM textures needed.
  const loader=new FuegoGLB();
  const pt=new Vector3(),across=new Vector3();
  for(let id=1;id<=8;id++){
    const buf=readFileSync('public/assets/models/player'+id+'.glb');
    const {scene}=await loader.parseAsync(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length),'');
    fitShoes(scene);
    const bones={},body=new Group();
    scene.traverse(o=>{if(o.isBone)bones[o.name.replace(/^.*mixamorig:?/,'')]=o});
    body.add(scene);
    const stance=createStance(bones);
    assert.ok(stance,'rig '+id);
    const pm={body,bones,stance,crouch:0.018,strokeW:0};
    const original=stance.bones.map(b=>b.quaternion.clone());
    const mesh=scene.getObjectByProperty('isSkinnedMesh',true);
    const pos=mesh.geometry.attributes.position;
    assert.equal(mesh.geometry.attributes.shoe.count,pos.count);
    const yaw=0.25;
    for(const preview of [true,false]){
      const st={x:0,z:0,speed:0,preview,previewTime:0};
      for(let frame=0;frame<100;frame++){
        resetStance(stance,bones.Hips);
        const jump=frame>=35 && frame<=55?0.17*Math.sin((frame-35)*Math.PI/20):0;
        st.speed=frame>8 && frame<30?3.5:0;
        st.previewTime=frame/60;
        body.rotation.y=yaw;body.position.y=jump;body.updateMatrixWorld(true);
        plantLegs(pm,st,1/60,yaw,jump);
        for(const leg of stance.legs){
          const ankle=leg.foot.getWorldPosition(pt);
          assert.ok(Number.isFinite(ankle.y));
          if(frame===45)assert.ok(ankle.y>leg.height+0.155,'both feet leave floor');
          if(frame===0||frame===99)assert.ok(ankle.distanceTo(leg.goal)<0.001);
        }
      }
      const low=[Infinity,Infinity],min=[Infinity,Infinity],max=[-Infinity,-Infinity];
      for(let i=0;i<pos.count;i++){
        pt.fromBufferAttribute(pos,i);
        mesh.applyBoneTransform(i,pt).applyMatrix4(mesh.matrixWorld);
        if(pt.y>0.08)continue;
        const side=pt.x<0?1:0,angle=yaw+stance.legs[side].sign*0.145;
        const z=pt.dot(across.set(Math.sin(angle),0,Math.cos(angle)));
        min[side]=Math.min(min[side],z);max[side]=Math.max(max[side],z);
        low[side]=Math.min(low[side],pt.y);
      }
      for(const i of [0,1]){
        assert.ok(low[i]>=-0.001 && low[i]<0.008,'sole gap '+id+' '+low[i]);
        assert.ok(max[i]-min[i]>0.22 && max[i]-min[i]<0.285,'shoe length '+id+' '+(max[i]-min[i]));
      }
      resetStance(stance,bones.Hips);
      stance.bones.forEach((b,i)=>assert.ok(b.quaternion.equals(original[i]),'no accumulated twist'));
    }
  }
});
