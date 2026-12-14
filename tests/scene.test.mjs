import { createScene } from '../public/js/scene.js';
import { Replay } from '../public/js/engine/replay.js';
import { readFileSync } from 'node:fs';
import { createDrawList, BONES, STRIDE, packVertices, encodeRigidPose } from '../public/js/engine/native/draw-list.js';
import { resources } from '../public/js/engine/native/resources.js';
import assert from 'node:assert/strict';
import test from 'node:test';
const bytes = (url) => new Uint8Array(readFileSync('public/' + url)).buffer;
const noop = () => {};
const replayRig=()=>({position:new Vector3(),quaternion:new Quaternion()});
const replayPlayer=hero=>({mesh:{hero,g:replayRig(),body:replayRig()}});

test('match highlight keeps the strongest rally in two recycled pose rings and ignores shot echoes',()=>{
  const replay=new Replay(),players=[replayPlayer(0),replayPlayer(2)],rings=new Set();
  for(let rid=1;rid<=12;rid++){
    const n=rid===2 || rid===6?360:24;
    for(let i=0;i<n;i++){
      const t=rid*20+i/30,s=Math.floor(i/30)+1;
      replay.capture(t,rid,players,[rid,i,3],{s,kind:rid===6?'smash':'drive'});
      replay.capture(t+.002,rid,players,[rid,i,3],{s,kind:'drive'});
      rings.add(replay.frames);
    }
  }
  assert.equal(rings.size,2);
  assert.equal(replay.selectBest(players),true);
  assert.equal(replay.bestInfo.hits,12);
  assert.equal(replay.bestInfo.rid,6);
  assert.equal(replay.count,256);
  assert.deepEqual([...replay.at(0).data.subarray(0,3)],[6,104,3]);
  assert.deepEqual([...replay.at(255).data.subarray(0,3)],[6,359,3]);
  assert.equal(replay.selectBest(),true);
  replay.reset();
  assert.equal(replay.selectBest(),false);
  assert.equal(replay.bestInfo,null);
});

test('replay binds rebuilt players in every slot and rejects incompatible poses',()=>{
  const replay=new Replay(),players=[replayPlayer(0),replayPlayer(3)];
  for(let i=0;i<5;i++)replay.capture(i/30,1,players,[i,0,0],{s:i});
  players[1]=replayPlayer(3);
  assert.ok(replay.selectBest(players));
  assert.equal(replay.tracks[2],players[1].mesh.g);
  players[1]=replayPlayer(4);
  assert.equal(replay.selectBest(players),false);
  assert.equal(replay.count,0);
  assert.equal(replay.bestInfo,null);
  for(let i=0;i<4;i++)replay.capture(2+i/30,2,players,[i,0,0],{s:i});
  assert.equal(replay.selectBest(),true);
  assert.equal(replay.bestInfo.hits,4);
});
function setup() {
  const ctx = new Proxy(
    {
      measureText: () => ({ width: 42 }),
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    },
    { get: (o, k) => o[k] ?? (() => ctx) },
  );
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: noop,
    removeEventListener: noop,
  };
  globalThis.screen = {};
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.Image = class {
    async decode() {}
  };
  globalThis.fetch = async (url) => ({
    ok: true,
    json: () => JSON.parse(readFileSync('public/' + url, 'utf8')),
    arrayBuffer: () => bytes(url),
  });
  globalThis.XMLHttpRequest = class {
    open(method, url) {
      this.url = url;
    }
    send() {
      this.response = bytes(this.url);
      this.onload();
    }
  };
}
test('court presets preserve the real net height, disable dormant mesh uploads and clear rally hints',()=>{
  setup();
  const game=createScene({style:{}},{display:{render:noop,resize:noop,dispose:noop}});
  const meshes=new Map();
  let wave;
  game.scene.traverse(o=>{
    if(o.name)meshes.set(o.name,o);
    if(o.material?.userData?.wave)wave=o.material.userData.wave;
  });
  const tape=meshes.get('Net tape').geometry.attributes.position;
  const marker=meshes.get('Wall intercept'),meter=meshes.get('Stamina');
  const power=meshes.get('Shot power'),track=meshes.get('Power track');
  for(const [id,surface] of ['club','neon','beach','roof','forest'].entries()){
    const rules={surface,mod:id%2?'normal':'low'};
    game.setConditions(rules);
    assert.equal(game.scene.userData.lightShift,0);
    for(let n=0;n<60;n++)game.advanceLight(1,.1);
    assert.ok(game.scene.userData.lightShift>.97 && game.scene.userData.lightShift<1);
    assert.equal(game.scene.userData.surface,id);
    assert.equal(game.scene.userData.lowNet,id%2===0);
    const n=tape.count/2;
    for(let i=n;i<tape.count;i++){
      assert.ok(Math.abs(tape.getY(i)-netH(tape.getX(i),rules))<1e-6);
    }
    assert.equal(marker.visible,false);
    assert.equal(meter.visible,false);
    assert.ok(!power.visible && !track.visible);
    game.setPower({x:1,z:5},.9,id%2);
    assert.ok(power.visible && track.visible);
    assert.equal(power.rotation.z,id%2?Math.PI:0);
    assert.equal(track.rotation.z,power.rotation.z);
    assert.equal(power.position.x,1);
    game.setStamina({x:2,z:5},.6);
    const pos=meter.geometry.attributes.position,first=pos.version;
    game.setStamina({x:3,z:4},.6);
    assert.equal(pos.version,first);
    assert.equal(meter.position.x,3);
    assert.equal(meter.visible,true);
    game.setStamina({x:2,z:5},.3);
    assert.ok(pos.version>first);
    const p=[-5,1.3,4],normal=[1,0,0];
    game.setWallHint({p,n:normal});
    assert.ok(marker.visible && marker.position.x>-5);
    game.ripple(p,normal);
    assert.ok(wave[3]>.3);
    const before=tape.version;
    game.setBall([0,1.04,-.2],true);
    game.setBall([0,1.04,.2],true);
    for(let i=0;i<30;i++)game.render(1/60);
    assert.equal(wave[3],0);
    assert.equal(tape.version,before);
    game.netHit(0,.69,9,12);game.render(1/60);
    assert.ok(tape.version>before);
  }
  game.setConditions(null);
  assert.equal(game.scene.userData.surface,0);
  assert.equal(game.scene.userData.lowNet,false);
  game.scene.traverse(o=>{
    if(o.name==='Forest perimeter' || o.name==='Roof skyline')assert.equal(o.visible,false);
  });
  game.dispose();
});

test('back glass and net framing mirror across teams without moving the rendered ball',()=>{
  setup();window.innerHeight=380;
  const game=createScene({style:{}},{display:{render:noop,resize:noop,dispose:noop}});
  let ball;
  game.scene.traverse(o=>{if(o.name==='Match ball')ball=o;});
  for(const side of [1,-1]){
    game.setView(side>0?0:1);game.setFollow(0,side*3,0);
    const frame=(z,kind)=>{
      for(let i=0;i<90;i++){
        game.setBall([0,1.6,z*side],true,'normal',0,kind);
        game.render(1/60);
      }
      assert.equal(ball.parent.position.z,z*side);
      return game.camera.position.z*side;
    };
    const depth=frame(-9,'drive'),fov=game.camera.fov;
    assert.ok(ball.scale.x>1 && ball.scale.x<=1.48);
    assert.ok(frame(9.8,'lob')>depth+.9);
    assert.ok(game.camera.fov>fov+1);
    frame(-.8,'volley');
    assert.ok(game.camera.fov<fov-1);
    game.setServeBox(1,-side,0xffeeee);
    assert.ok(Math.abs(frame(9.8,'lob')-depth)<.06);
    game.setServeBox(null);
  }
  game.dispose();
});

test('overgrips share resources and the free leg opens toward glass on both sides',async()=>{
  setup();
  const game=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await game.loadAssets();
  const a=game.makePlayer(0,'',true,1),b=game.makePlayer(1,'',false,2);
  game.setWrap(a,'stock');assert.equal(a.overgrip,undefined);
  for(const wrap of ['ice','coral','gold']){
    game.setWrap(a,wrap);game.setWrap(b,wrap);
    assert.equal(a.overgrip.geometry,b.overgrip.geometry);
    assert.equal(a.overgrip.material,b.overgrip.material);
    assert.equal(a.overgrip.parent,a.paddle);
    assert.ok(a.overgrip.visible);
  }
  game.setWrap(a,'stock');assert.equal(a.overgrip.visible,false);
  assert.equal(b.overgrip.visible,true);
  for(const sign of [-1,1,0]){
    const st={x:0,z:6,speed:0,yaw:0,mood:0,split:2,ball:[2,1.3,8],prep:{glassTurn:sign*.94,w:0}};
    for(let i=0;i<40;i++)game.posePlayer(a,st,1/60);
    for(const leg of a.stance.legs){
      assert.ok(leg.sign===sign?leg.toeTurn>.15:leg.toeTurn<.01);
      assert.ok(leg.goal.y>=leg.height-.003);
    }
  }
  game.removePlayer(a);game.removePlayer(b);game.dispose();
});

test('shirt panels stay independent on duplicate avatars, including their glass reflections',async()=>{
  setup();
  const game=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await game.loadAssets();
  const players=[0,1].map(i=>game.makePlayer(1,'',false,2));
  const gpu=resources({mesh:()=>({}),image:()=>({}),writeMesh:noop,freeImage:noop,freeMesh:noop,
    upload(view,draws,n){
      for(let j=0;j<n;j++){
        const k=64*j;
        if(draws[k+45]!==14)continue;
        const dst=Math.abs(draws[k+51])>4?mirrors:models;
        dst.push(draws[k+50]);
      }
    }});
  const collect=createDrawList(gpu),models=[],mirrors=[];
  game.camera.position.set(0,4,14);game.camera.lookAt(0,1,0);
  for(let i=0;i<2;i++){
    game.posePlayer(players[i],{x:.5-i,z:-6,speed:0,mood:0,split:2,ball:[0,1,0]},1/60);
    game.setUniform(players[i],i?'ice':'coral');
  }
  try{
    for(const level of ['high','mid','low']){
      models.length=mirrors.length=0;
      collect(game.scene,game.camera,level,0);
      assert.deepEqual(models.sort(),[-1,-2]);
      assert.deepEqual(mirrors.sort(),level==='high'?[-1,-2]:[]);
    }
    game.setUniform(players[0],'stock');game.setUniform(players[1],'invalid');
    models.length=mirrors.length=0;
    collect(game.scene,game.camera,'high',0);
    assert.deepEqual(models,[0,0]);assert.deepEqual(mirrors,[0,0]);
  }finally{players.forEach(p=>game.removePlayer(p));game.dispose();gpu.dispose();}
});

test('scene loads the complete roster and blends poses into independent GPU palettes', async () => {
  setup();
  const scene = createScene({ style: {} }, { display: { resize: noop, dispose: noop } });
  await scene.loadAssets();
  const gpu = resources({
    mesh: () => ({}),
    image: () => ({}),
    writeMesh: noop,
    freeImage: noop,
    freeMesh: noop,
    upload: (view, draws, n, palettes, count) => {
      assert.ok(view.every(Number.isFinite));
      for(let j=48;j<64;j+=4)assert.equal(view[j+3],1);
      assert.ok(draws.subarray(0, n * 64).every(Number.isFinite));
      assert.ok(palettes.subarray(0, count * BONES * 16).every(Number.isFinite));
      assert.equal(count, 5);
    },
  });
  const draw = createDrawList(gpu);
  for (const [round,venue] of [0,3,1,2].entries()) {
    scene.setVenue(venue);
    const players = Array.from({ length: 4 }, (_, i) =>
      scene.makePlayer(i % 2, 'Player', i === 0, (i + round * 4) % 8, i === 3),
    );
    assert.ok(players.every((pm) => pm.real));
    assert.notEqual(players[0].bones.Hips, players[1].bones.Hips);
    for (let f = 0; f < 18; f++) {
      players.forEach((pm, i) =>
        scene.posePlayer(
          pm,
          {
            x: i - 2,
            z: i % 2 ? 4 : -4,
            preview: f < 3,
            previewTime: f / 60,
            yaw: 0.1,
            speed: f < 3 ? 0 : 3,
            mvx: 3,
            mvz: 0,
            split: 2,
            mood: 0,
            ball: [0, 1.3, 1],
          },
          1 / 60,
        ),
      );
      draw(scene.scene, scene.camera, 'high', f / 60);
    }
    players.forEach((p) => scene.removePlayer(p));
  }
  scene.dispose();
  gpu.dispose();
});

import { Vector3 } from '../public/js/engine/core/index.js';
test('contact distance for 8 players on both ends of the court', async () => {
  setup();
  const scene = createScene({ style: {} }, { display: { resize: noop, dispose: noop } });
  await scene.loadAssets();
  for (const [kind, h, side] of [
    ['drive', 1, 1],
    ['drive', 1, -1],
    ['volley', 1.25, 1],
    ['smash', 2.12, 1],
    ['serve', 0.85, 1],
  ]) {
    const distances = [];
    for (let id = 0; id < 8; id++) {
      const team = id % 2,
        s = team ? -1 : 1,
        over = kind === 'smash',
        pm = scene.makePlayer(team, '', false, id);
      const cp = [s * side * (over ? 0.2 : kind === 'serve' ? C.SERVE_X : 0.45), h, s * 4.65];
      const plan = { kind, h, side, over, cp, w: 1 };
      const running = kind === 'volley';
      for (let f = -24; f <= 0; f++) {
        scene.posePlayer(
          pm,
          {
            x: running ? f / 20 : 0,
            z: s * 5,
            yaw: 0,
            speed: running ? 3 : 0,
            mvx: running ? -3 * s : 0,
            mvz: 0,
            split: 2,
            mood: 0,
            ball: cp,
            prep: f ? { ...plan, dt: -f / 60 } : null,
            swing: f ? null : { ...plan, t: 0, p: 0 },
          },
          1 / 60,
        );
      }
      const actual = pm.paddle.localToWorld(new Vector3(0, 0.294, 0));
      distances.push(actual.distanceTo(new Vector3(...cp)));
      scene.removePlayer(pm);
    }
    assert.ok(Math.max(...distances) < 0.001, kind + ' ' + side + ' ' + Math.max(...distances));
  }
  scene.dispose();
});

import { Quaternion, Matrix4 } from '../public/js/engine/core/index.js';

test('continuous grip through preparation, impact and follow-through',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  const random=Math.random;
  let seed=3725;
  Math.random=()=>((seed=seed*16807%2147483647)/2147483647);
  try{
    for(const hz of [30,60,120])for(const [kind,h,side] of [['drive',1,1],['drive',1,-1],['volley',1.25,1],['smash',2.12,1],['serve',.85,1],['idle',1,1]]){
      const dt=1/hz;
      for(let id=0;id<8;id++){
        const pm=scene.makePlayer(id%2,'',false,id),s=id%2?-1:1,over=kind==='smash';
        const cp=[s*side*(over?.2:kind==='serve'?C.SERVE_X:.45),h,s*4.65];
        const plan={kind,h,side,over,cp,w:1};
        const grip=pm.paddle.quaternion.clone(),anchor=pm.paddle.position.clone();
        let last=null,pos=null;
        for(let f=-.75*hz;f<=1.05*hz;f++){
          const t=f*dt;
          scene.posePlayer(pm,{x:0,z:s*5,yaw:0,speed:0,mvx:0,mvz:0,split:2,mood:0,ball:cp,
            prep:f<0&&kind!=='idle'?{...plan,dt:-t,w:Math.min(1,(t+.75)*3)}:null,
            swing:f>=0&&kind!=='idle'?{...plan,t,p:Math.min(t/(over?.62:.55),1)}:null},dt);
          const q=pm.paddle.getWorldQuaternion(new Quaternion()),p=pm.paddle.localToWorld(new Vector3(0,.294,0));
          assert.ok(Math.abs(grip.dot(pm.paddle.quaternion))>.99999 && anchor.distanceTo(pm.paddle.position)<1e-6);
          if(last){
            const a=2*Math.acos(Math.min(1,Math.abs(last.dot(q))))*180/Math.PI;
            assert.ok(a<=19*dt*180/Math.PI+.001,kind+' '+id+' rotation '+a);
            assert.ok(p.distanceTo(pos)<25*dt,kind+' '+id+' jumped at '+f);
          }
          if(f===0&&kind!=='idle')assert.ok(p.distanceTo(new Vector3(...cp))<.001,kind+' #'+id+' at '+hz+' Hz, error '+p.distanceTo(new Vector3(...cp)));
          last=q;pos=p;
        }
        scene.removePlayer(pm);
      }
    }
  }finally{Math.random=random;scene.dispose()}
});
import { bakeCourt } from '../public/js/engine/irradiance.js';
import { addTurf } from '../public/js/engine/surfaces.js';

test('indirect light has three distinct unclipped planes per venue and deterministic colour bleed',()=>{
  const planes=[0,1,2,3].map(bakeCourt);
  const bytes=17*25*4;
  for(const [city,data] of planes.entries()){
    assert.equal(data.length,3*bytes);
    assert.deepEqual(data,bakeCourt(city));
    for(let i=0;i<data.length;i++){
      if(i%4===3)assert.equal(data[i],255);
      else assert.ok(data[i]<255);
    }
    assert.notDeepEqual(data.slice(0,bytes),data.slice(bytes,2*bytes));
    assert.notDeepEqual(data.slice(bytes,2*bytes),data.slice(2*bytes));
  }
  const center=4*(12*17+8);
  assert.ok(planes[3][center]>planes[0][center]);
  assert.ok(planes[1][center+2]>planes[1][center]*3);
});

import {clubhouse} from '../public/js/engine/clubhouse.js';
import {venueSun} from '../public/js/engine/sun.js';
import {sunMatrix} from '../public/js/engine/native/math.js';

test('club signs never occlude either baseline camera, including on low quality',()=>{
  setup();
  for(let city=0;city<3;city++){
    const club=clubhouse(city);
    const north=club.root.getObjectByProperty('name','North sign');
    const south=club.root.getObjectByProperty('name','South sign');
    assert.equal(north.children.length,2);
    assert.equal(south.children.length,2);
    for(const level of ['high','low','mid']){
      club.quality(level);
      for(const z of [17.5,16.5,14,-16.5,-17.5,0]){
        club.view(z);
        assert.equal(north.visible,z>-12);
        assert.equal(south.visible,z<12);
      }
    }
  }
});

test('each venue aligns its shadow map to its own light and reuses the loaded gallery',()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  const gpu=resources({mesh:()=>({}),image:()=>({}),writeMesh:noop,freeImage:noop,freeMesh:noop,
    upload(view){
      const matrix=new Float32Array(16);
      sunMatrix(matrix,0,...venueSun[view[44]]);
      assert.deepEqual([...view.slice(16,32)],[...matrix]);
    }});
  const collect=createDrawList(gpu),gallery=new Map();
  try{
    for(const city of [0,1,2,3,2,0,1,3]){
      scene.setVenue(city);
      const packets=collect(scene.scene,scene.camera,'high',0);
      const club=packets.filter(p=>p.mat.userData.fuego===13);
      assert.equal(club.length,city===3?0:1);
      const crowd=packets.filter(p=>p.mat.userData.fuego===5);
      assert.equal(crowd.length,city===3?0:1);
      if(city===3)continue;
      assert.equal(crowd[0].o.count,64);
      assert.equal(crowd[0].o.geometry.attributes.position.count,4);
      if(gallery.has(city))assert.equal(club[0].geometry,gallery.get(city));
      gallery.set(city,club[0].geometry);
    }
    assert.equal(new Set(gallery.values()).size,3);
  }finally{scene.dispose();gpu.dispose();}
});

test('all courts share one stone pair and swap atomically across venue changes',()=>{
  setup();
  const waiting=[],meshes=[],ImageClass=globalThis.Image;
  globalThis.Image=class {constructor(){waiting.push(this);}};
  const turf=addTurf({add:m=>meshes.push(m)});
  try{
    const material=meshes.find(m=>m.position.y<0).material;
    const fallback=material.map;
    turf.venue(0);
    assert.equal(waiting.length,2);
    turf.venue(3);
    assert.equal(waiting.length,2);
    waiting[0].onload();
    assert.equal(material.map,fallback);
    turf.venue(1);
    waiting[1].onload();
    assert.equal(material.map.image,waiting[0]);
    turf.venue(2);
    assert.equal(material.map.image,waiting[0]);
    turf.venue(3);
    assert.equal(waiting.length,2);
    assert.equal(material.userData.fuego,11);
    assert.equal(material.map.image,waiting[0]);
    assert.equal(material.map.detail.image,waiting[1]);
    for(const image of waiting)assert.ok(bytes(image.src).byteLength>1000);
  }finally{turf.dispose();globalThis.Image=ImageClass;}
});

import { RACKETS } from '../public/js/rackets.js';
import { strikeResponse, strokes } from '../public/js/engine/strike.js';

test('shaft mesh runs through the grip, decals straddle the hit plane and fallback uses the same rig',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  const fallback=scene.makePlayer(0,'',false,0);
  scene.posePlayer(fallback,{x:0,z:5,speed:0,mood:0,split:2},1/60);
  assert.equal(fallback.paddle.parent,fallback.bones.RightHand);
  assert.ok(fallback.swingRig.initialized);
  scene.removePlayer(fallback);
  await scene.loadAssets();
  const pm=scene.makePlayer(0,'',false,0),p=pm.paddle;
  const mesh=p.getObjectByProperty('isMesh',true);
  scene.setRacket(pm,RACKETS[0]);
  assert.ok(pm.rkDecals.front.position.z<0 && pm.rkDecals.back.position.z>0);
  assert.equal(pm.rkDecals.front.position.z,-pm.rkDecals.back.position.z);
  const a=mesh.geometry.attributes.position;
  for(const height of [.01,.05,.294]){
    const points=[];
    for(let i=0;i<a.count;i++){
      const v=p.worldToLocal(mesh.localToWorld(new Vector3().fromBufferAttribute(a,i)));
      // Only the shaft, excluding the separate cord around the wrist.
      if(height<.1 && Math.hypot(v.x,v.z)>.03)continue;
      if(Math.abs(height-v.y)<.01)points.push(v);
    }
    assert.ok(points.length>10);
    for(const axis of ['x','z']){
      const coords=points.map(v=>v[axis]);
      const centre=(Math.min(...coords)+Math.max(...coords))/2;
      assert.ok(Math.abs(centre)<.0025,'mesh displaced '+height+' '+axis+' '+centre);
    }
  }
  scene.removePlayer(pm);
  scene.dispose();
});

test('all stroke profiles present the correct face, swing through contact and limit cumulative shaft roll',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  const heights={serve:.85,drive:1,volley:1.25,smash:2.12,lob:.84,slice:.78,drop:1,bajada:1.45,chiquita:.78,bandeja:1.96,vibora:1.98,por3:2.12};
  const random=Math.random;
  let seed=5;
  Math.random=()=>((seed=seed*16807%2147483647)/2147483647);
  try{
    for(const kind of Object.keys(strokes))for(const side of (kind==='drive'?[1,-1]:[kind==='slice'||kind==='drop'?-1:1])){
      const h=heights[kind],over=h>1.75;
      for(let id=0;id<8;id++){
        const team=id%2,s=team?-1:1,pm=scene.makePlayer(team,'',false,id);
        const cp=[s*side*(over?.2:kind==='serve'?C.SERVE_X:.45),h,4.65*s];
        const plan={kind,h,cp,over,side};
        let previous=null,roll=0,rotation=0,before;
        const label=kind+' '+side+' #'+id;
        for(let f=-45;f<=65;f++){
          const t=f/60;
          scene.posePlayer(pm,{x:0,z:5*s,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,
            prep:f<0?{...plan,dt:-t,w:Math.min(1,(t+.75)*3)}:null,
            swing:f>=0?{...plan,t,p:Math.min(1,t/.55)}:null},1/60);
          const q=pm.paddle.getWorldQuaternion(new Quaternion()).normalize();
          if(previous){
            const r=previous.invert().multiply(q);
            const theta=2*Math.acos(Math.min(1,Math.abs(r.w)));
            assert.ok(theta<=10.21/60,label+' angular step '+theta);
            rotation+=theta;
            roll+=2*Math.atan2(Math.abs(r.y),Math.abs(r.w));
          }
          previous=q;
          const local=pm.bones.RightHand.quaternion;
          const wristAngle=2*Math.acos(Math.min(1,Math.abs(local.dot(pm.swingRig.neutral))));
          assert.ok(wristAngle<1.6,label+' wrist fold '+wristAngle+' at '+f);
          if(f===-1)before=pm.paddle.localToWorld(new Vector3(0,.294,0));
          if(f===0){
            const hit=pm.paddle.localToWorld(new Vector3(0,.294,0));
            assert.ok(hit.distanceTo(new Vector3(...cp))<.001,label+' missed contact '+hit.distanceTo(new Vector3(...cp)));
            const arm=pm.bones.RightForeArm.getWorldPosition(new Vector3());
            const wrist=pm.bones.RightHand.getWorldPosition(new Vector3());
            const neutral=pm.swingRig.foreAxis.clone().applyQuaternion(q);
            const flex=wrist.sub(arm).angleTo(neutral);
            assert.ok(flex<1.46,label+' wrist deflection '+flex);
            const n=new Vector3(0,0,1).applyQuaternion(q);
            assert.ok(-n.z*s*side>.72,label+' edge-on '+n.z);
          }
          if(f===1){
            const after=pm.paddle.localToWorld(new Vector3(0,.294,0));
            assert.ok(s*(before.z-after.z)>.025,label+' stalled');
          }
        }
        assert.ok(roll<4.2 && rotation<7.6,label+' excess rotation '+rotation+' roll '+roll);
        scene.removePlayer(pm);
      }
    }
  }finally{Math.random=random;scene.dispose();}
});

test('eccentric contact reduces transfer, a volley carries pace and spin saturates',()=>{
  const impact=(p,q,run,v,top=0)=>strikeResponse(p,q,run,0,v,top,.7);
  const clean=impact(strokes.drive,'perfect',0,20);
  assert.ok(clean.transfer>impact(strokes.drive,'stretch',5,20).transfer);
  assert.ok(impact(strokes.volley,'good',0,22).pace>impact(strokes.volley,'good',0,12).pace);
  assert.ok(impact(strokes.volley,'good',0,22).pace>impact(strokes.drop,'good',0,22).pace);
  assert.ok(impact(strokes.slice,'perfect',0,12).brush<0 && clean.brush>0);
  assert.ok(impact(strokes.drive,'perfect',0,22,4).brush<clean.brush);
});

test('late snapshots, a direction reversal and the transition back to ready keep a fixed grip',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(const hz of [30,60,120]){
    const pm=scene.makePlayer(0,'',false,5),dt=1/hz;
    const grip=pm.paddle.quaternion.clone();
    let previous;
    for(let i=0;i<2*hz;i++){
      const t=i/hz-.42;
      const cp=[-.43,1,4.62];
      const swipe={kind:'drive',h:1,cp,side:-1,velocity:[-5,2,-20],top:1.55};
      scene.posePlayer(pm,{x:0,z:5,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,
        prep:t<-.09?{...swipe,aim:1,power:1,side:1,cp:[.48,1,4.66],dt:-t,w:.8}:null,
        swing:t>.105&&t<.88?{...swipe,t,p:Math.min(1,t/.55)}:null},dt);
      const q=pm.paddle.getWorldQuaternion(new Quaternion()).normalize();
      assert.ok(Math.abs(pm.paddle.quaternion.dot(grip))>.99999);
      if(previous)assert.ok(2*Math.acos(Math.min(1,Math.abs(q.dot(previous))))<10.21*dt);
      previous=q;
    }
    assert.equal(pm.swoosh.m.visible,false);
    assert.equal(pm.swingRig.weight,0);
    scene.removePlayer(pm);
  }
  scene.dispose();
});

import {collideBlade} from '../public/js/engine/blade.js';
import {C,netH} from '../public/js/physics.js';

test('all 8 avatars have independent, weighted finger chains and finite bind matrices',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  const nodes=new Set(),styles=new Set();
  for(let id=0;id<8;id++){
    const pm=scene.makePlayer(0,'',false,id);
    scene.posePlayer(pm,{x:0,z:5,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:[0,1,0]},1/60);
    styles.add(pm.style.takeBack);
    const active=new Set();
    pm.model.traverse(o=>{
      const sk=o.skeleton;
      if(!sk||sk.bones.length<58)return;
      assert.equal(sk.bones.length,58);
      assert.ok(sk.boneInverses.every(b=>b.elements.every(Number.isFinite)));
      const a=o.geometry.attributes,ids=a.skinIndex.array,w=a.skinWeight.array;
      for(let i=0;i<ids.length;i++)if(w[i]>.001)active.add(sk.bones[ids[i]]);
    });
    assert.equal(pm.digits.length,30);
    for(const bone of pm.digits){
      assert.ok(active.has(bone),bone.name);
      assert.ok(!nodes.has(bone));
      nodes.add(bone);
    }
    scene.removePlayer(pm);
  }
  assert.equal(styles.size,8);
  scene.dispose();
});

test('stationary swings plant the shoes, close the hand and track the physical face at 30–120 Hz',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(const hz of [30,60,120])for(const side of [1,-1]){
    const pm=scene.makePlayer(0,'',false,5),cp=[.45*side,1,4.65];
    const contact=collideBlade({player:{x:0,z:5},team:0,kind:'drive',aim:0,power:.6,
      from:[cp[0],1,cp[2]-16*C.DT],to:cp,predicted:cp,dt:C.DT,radius:C.RS});
    const plan={kind:'drive',h:1,cp,over:false,side,contact};
    let feet,rest,peak=0;
    for(let f=-hz*.6;f<=hz;f++){
      const t=f/hz;
      scene.posePlayer(pm,{x:0,z:5,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,
        prep:f<0?{...plan,dt:-t,w:Math.min(1,(t+.6)*3)}:null,
        swing:f>=0?{...plan,t,p:Math.min(1,t/.55)}:null},1/hz);
      rest??=pm.digits.map(b=>b.quaternion.clone());
      if(t>=-.22 && t<=.26){
        const pos=pm.stance.legs.map(l=>l.foot.getWorldPosition(new Vector3()));
        feet??=pos;
        pos.forEach((v,i)=>assert.ok(v.distanceTo(feet[i])<.001));
      }
      if(!f){
        const actual=pm.paddle.localToWorld(new Vector3(0,.294,0));
        assert.ok(actual.distanceTo(new Vector3(...contact.centre))<.001);
        assert.ok(pm.squeeze>.8);
        assert.equal(pm.digits.filter((b,i)=>b.userData.digit.right && Math.abs(b.quaternion.dot(rest[i]))<.99999).length,15);
      }
      peak=Math.max(peak,pm.swingRig.kick);
    }
    assert.ok(peak>.02 && peak<.06);
    assert.ok(Math.abs(pm.swingRig.kick)<.00001);
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('waiting server holds the racket above the grip with the elbow tucked on both courts',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(let id=0;id<8;id++)for(const team of [0,1]){
    const pm=scene.makePlayer(team,'',false,id),sign=team?-1:1;
    const prep={kind:'serve',sk:0,w:0,h:.85,side:1,over:false};
    const st={x:0,z:7*sign,yaw:-.03,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:[0,1,6.6*sign],prep};
    for(let f=0;f<=60;f++){
      prep.sk=Math.min(1,f/27);
      scene.posePlayer(pm,st,1/60);
    }
    const label='hero '+id+' team '+team;
    const pos=node=>node.getWorldPosition(new Vector3());
    const shoulder=pos(pm.bones.RightArm),elbow=pos(pm.bones.RightForeArm);
    const wrist=pos(pm.bones.RightHand),grip=pos(pm.paddle);
    // The index finger and thumb must point up the handle, even when
    // camera and service side are reversed. Distances are in grip space.
    const digit=d=>pm.paddle.worldToLocal(pos(pm.bones.RightHand.children.find(b=>b.userData.digit?.d===d)));
    const heel=digit(0).y;
    assert.ok(heel>-.028 && heel<.025,label+' little finger missed butt cap');
    assert.ok(Math.min(digit(3).y,digit(4).y)>heel+.03,label+' reversed hand');
    const head=pm.paddle.localToWorld(new Vector3(0,.294,0));
    assert.ok(head.y>grip.y+.08,label+' dropped head');
    assert.ok((head.x-grip.x)*sign>.10 && (grip.z-head.z)*sign>.06,label+' folded racket');
    assert.ok(shoulder.y-elbow.y>.18 && (elbow.x-shoulder.x)*sign<.125,label+' flared elbow');
    assert.ok((wrist.x-elbow.x)*sign>.05 && (elbow.z-wrist.z)*sign>.1,label+' wrist turned in');
    const neutral=pm.swingRig.foreAxis.clone().applyQuaternion(pm.paddle.getWorldQuaternion(new Quaternion()));
    assert.ok(wrist.sub(elbow).angleTo(neutral)<.8,label+' bent wrist');
    scene.removePlayer(pm);
  }
  scene.dispose();
});

import {prepareBlade} from '../public/js/engine/blade.js';

test('service motion drops the head without a reverse flick and still reaches the ball',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(const hz of [30,60,120])for(const team of [0,1]){
    const sign=team?-1:1,pm=scene.makePlayer(team,'',false,team?5:0);
    const cp=[sign*C.SERVE_X,.85,sign*4.65],kind='serve';
    const contact=prepareBlade({x:0,z:5*sign},team,kind,0,.5,cp,C.RS);
    const grip=pm.paddle.quaternion.clone();
    let ready,prev;
    for(let i=-1.6*hz;i<=0;i++){
      const t=i/hz;
      const prep={kind,h:.85,side:1,sk:1,w:Math.min(1,Math.max(0,(t+.6)/.3))};
      if(t>-.6)Object.assign(prep,{cp,dt:-t,contact:t>-.29?contact:null});
      scene.posePlayer(pm,{x:0,z:5*sign,yaw:-.03,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,prep},1/hz);
      if(t<-.6)continue;
      const head=pm.paddle.localToWorld(new Vector3(0,.294,0));
      ready??=head;
      if(t<-.3)assert.ok(head.y<=ready.y+.035,'head flicked up on release');
      const q=pm.paddle.getWorldQuaternion(new Quaternion()).normalize();
      if(prev)assert.ok(2*Math.acos(Math.min(1,Math.abs(prev.dot(q))))<=10.21/hz);
      assert.ok(Math.abs(pm.paddle.quaternion.dot(grip))>.99999);
      prev=q;
      if(i===0)assert.ok(head.distanceTo(new Vector3(...contact.centre))<.001);
    }
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('sprint turns carry the racket in front of the runner and pump both arms',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(const [vx,vz] of [[0,5],[5,0],[0,-5],[-5,0]]){
    const pm=scene.makePlayer(0,'',false,5);
    const reach=[[],[]];
    for(let i=0;i<120;i++){
      const x=vx*i/60,z=vz*i/60;
      scene.posePlayer(pm,{x,z,yaw:0,mvx:-vx,mvz:-vz,speed:5,split:2,mood:0,ball:[x,1,z-6]},1/60);
      if(i<60)continue;
      for(const [j,key] of ['Right','Left'].entries()){
        const shoulder=pm.bones[key+'Arm'].getWorldPosition(new Vector3());
        const hand=pm.bones[key+'Hand'].getWorldPosition(new Vector3());
        reach[j].push(hand.sub(shoulder).applyAxisAngle(new Vector3(0,1,0),-pm.yaw).z);
      }
    }
    assert.ok(Math.max(...reach[0])<-.13,'racket arm trails through chest');
    for(const a of reach)assert.ok(Math.max(...a)-Math.min(...a)>.09,'arm frozen');
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('wide return lifts the lead shoe and leaves the planted shoe on the court',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(const side of [-1,1]){
    const pm=scene.makePlayer(0,'',false,0),pos=l=>l.foot.getWorldPosition(new Vector3());
    const lead=pm.stance.legs[side===1?1:0],support=pm.stance.legs[side===1?0:1];
    let start,peak=0,drift=0;
    for(let f=-48;f<=0;f++){
      const prep={kind:'drive',h:.98,side,dt:-f/60,cp:[side*.78,.98,4.65],reach:[side*.32,0],w:Math.max(0,Math.min(1,(f+36)/22))};
      scene.posePlayer(pm,{x:0,z:5,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:prep.cp,prep},1/60);
      if(f===-36)start=pos(support);
      if(start){
        peak=Math.max(peak,pos(lead).y-lead.height);
        drift=Math.max(drift,pos(support).distanceTo(start));
      }
    }
    assert.ok(peak>.025 && peak<.095,'sliding step '+peak);
    assert.ok(drift<.018,'lost support '+drift);
    assert.ok(pos(lead).y<lead.height+.012,'late footfall');
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('a smash clears both shoes and settles the hips without sinking through the court',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(let id=0;id<8;id++){
    const pm=scene.makePlayer(0,'',false,id),cp=[.2,2.12,4.65];
    const plan={kind:'smash',side:1,h:2.12,over:true,cp};
    let previousHip;
    for(let i=-48;i<=45;i++){
      const t=i/60;
      scene.posePlayer(pm,{x:0,z:5,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,
        prep:t<0?{...plan,dt:-t,w:Math.min(1,(t+.8)*3)}:null,
        swing:t>=0?{...plan,t,p:Math.min(t/.62,1)}:null},1/60);
      const height=pm.bones.Hips.getWorldPosition(new Vector3()).y;
      if(previousHip!==undefined)assert.ok(Math.abs(height-previousHip)<.075,'abrupt vertical step '+id+' '+i);
      previousHip=height;
      for(const leg of pm.stance.legs){
        const q=leg.foot.getWorldQuaternion(new Quaternion()),foot=leg.foot.getWorldPosition(new Vector3());
        const low=foot.y+Math.min(...[leg.heel,leg.tip].map(p=>p.clone().applyQuaternion(q).y));
        assert.ok(low>=-.005,'shoe under court '+id+' '+i+' '+low);
        if(!i)assert.ok(low>.16,'missing jump '+low);
        if(i>36)assert.ok(low<.012,'floating shoe '+low);
      }
    }
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('free hand supports the ready racket and releases for the backswing',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(let id=0;id<8;id++){
    const pm=scene.makePlayer(id%2,'',false,id),sign=id%2?-1:1;
    const cp=[sign*.45,1,sign*4.65];
    for(let f=-60;f<=24;f++){
      const prep=f>0?{kind:'drive',h:1,cp,side:1,dt:.8-f/60,w:f/24}:null;
      scene.posePlayer(pm,{x:0,z:5*sign,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,prep},1/60);
      const throat=pm.paddle.localToWorld(new Vector3(0,.134,0));
      const palm=new Vector3(...scene.leftPalm(pm,[]));
      if(!f)assert.ok(palm.distanceTo(throat)<.095,'unsupported '+id+' '+palm.distanceTo(throat));
      if(f===24)assert.ok(palm.distanceTo(throat)>.22,'trapped support arm');
    }
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('head tracking smooths a direction reversal across the body',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  const pm=scene.makePlayer(0,'',false,2);
  let prev;
  for(let i=0;i<70;i++){
    scene.posePlayer(pm,{x:0,z:5,yaw:0,speed:0,mvx:0,mvz:0,split:2,mood:0,ball:[i<35?3:-3,1.8,4.85]},1/60);
    const q=pm.bones.Head.getWorldQuaternion(new Quaternion()).normalize();
    if(prev)assert.ok(2*Math.acos(Math.min(1,Math.abs(prev.dot(q))))<.22,'head snapped');
    prev=q;
  }
  scene.removePlayer(pm);scene.dispose();
});

test('grip pressure anticipates power and the last fingers tighten before the index',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  const pressures=[];
  for(const power of [0,1]){
    const pm=scene.makePlayer(0,'',false,2),cp=[.45,1,4.65];
    const fingers=()=>pm.digits.filter(b=>b.userData.digit.right && b.userData.digit.j===1);
    let relaxed;
    for(let i=-48;i<=-3;i++){
      const prep=i<-36?null:{kind:'drive',h:1,cp,side:1,dt:-i/60,w:Math.min(1,(i+36)/16),power};
      scene.posePlayer(pm,{x:0,z:5,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,prep},1/60);
      if(i===-38)relaxed=fingers().map(b=>b.quaternion.clone());
    }
    const change=fingers().map((b,i)=>2*Math.acos(Math.min(1,Math.abs(b.quaternion.dot(relaxed[i])))));
    pressures.push(pm.squeeze);
    assert.ok(change[0]>change[3] && change[3]>.01);
    scene.removePlayer(pm);
  }
  assert.ok(pressures[1]>pressures[0]+.08,'power should affect preparation');
  scene.dispose();
});

test('match contact keeps the volley elbow down and extends the arm on a smash',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(const [kind,h] of [['volley',1.25],['drive',1],['smash',2.12]]){
    const over=kind==='smash',cp=[over?-.2:-.69,h,4.35];
    const contact=collideBlade({player:{x:0,z:4},team:1,kind,aim:0,power:.6,
      from:[cp[0],h,4.4],to:cp,predicted:cp,dt:C.DT,radius:C.RS});
    for(let id=0;id<8;id++){
      const pm=scene.makePlayer(1,'',false,id),plan={kind,h,cp,over,side:1,contact};
      for(let f=-36;f<=0;f++){
        const t=f/60;
        scene.posePlayer(pm,{x:0,z:4,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,
          prep:f<0?{...plan,dt:-t,w:Math.min(1,(t+.63)/.4)}:null,swing:f===0?{...plan,t,p:0}:null},1/60);
      }
      const pos=o=>o.getWorldPosition(new Vector3());
      const a=pos(pm.bones.RightArm),b=pos(pm.bones.RightForeArm),w=pos(pm.bones.RightHand);
      const label=kind+' #'+id;
      if(over)assert.ok(a.distanceTo(w)>.77*(a.distanceTo(b)+b.distanceTo(w)),label+' folded smash');
      else assert.ok(b.y<a.y-.045,label+' raised elbow '+(b.y-a.y));
      const hit=pm.paddle.localToWorld(new Vector3(0,.294,0));
      assert.ok(hit.distanceTo(new Vector3(...contact.centre))<.003,label+' missed contact');
      scene.removePlayer(pm);
    }
  }
  scene.dispose();
});

test('two-handed drives capture the upper grip on both ends and release after impact',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(const team of [0,1])for(let id=0;id<8;id++){
    const pm=scene.makePlayer(team,'',false,id),sign=team?1:-1,cp=[sign*.58,1,4+sign*.35];
    const plan={kind:'drive',side:-1,h:1,cp,contact:collideBlade({player:{x:0,z:4},team,kind:'drive',aim:0,power:.6,
      from:[cp[0],1,cp[2]+sign*.05],to:cp,predicted:cp,dt:C.DT,radius:C.RS})};
    for(let i=-36;i<=26;i++){
      const t=i/60;
      scene.posePlayer(pm,{x:0,z:4,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,
        prep:t<0?{...plan,dt:-t,w:Math.min(1,(t+.63)/.4)}:null,swing:t>=0?{...plan,t,p:t/.55}:null},1/60);
      if(i>=-8 && i<=1){
        const hand=pm.bones.LeftHand,tip=hand.children.find(c=>c.isBone);
        const palm=hand.getWorldPosition(new Vector3()).lerp(tip.getWorldPosition(new Vector3()),.55);
        const error=palm.distanceTo(pm.paddle.localToWorld(new Vector3(0,.106,0)));
        assert.ok(error<.025,'support grip '+id+' frame '+i+' drift '+error);
      }
      if(!i)assert.ok(pm.paddle.localToWorld(new Vector3(0,.294,0)).distanceTo(new Vector3(...plan.contact.centre))<.002);
    }
    assert.ok(pm.swingRig.twoHand<.01);
    scene.removePlayer(pm);
  }
  scene.dispose();
});

import {transfer} from '../public/js/engine/transfer.js';
test('weight transfer absorbs a cut, resets on teleport and reserves the left hand for reachable drives',()=>{
  for(const hz of [30,60,120]){
    const s={weight:1,contact:1,kind:'drive',side:-1,shift:0,t:0};
    const step=(x,dx,h=1)=>{
      s.action={cp:[x-dx,h,4.35],h};s.shift=0;
      transfer(s,{x,z:4},1/hz);
    };
    for(let i=0;i<20;i++)step(5*i/hz,.55);
    assert.equal(s.twoHand,1);
    step(18/hz*5,.55);
    assert.ok(s.brakeX>.9 && s.brake>0);
    for(let i=0;i<hz;i++)step(18/hz*5,1.1,.52);
    assert.equal(s.twoHand,0);
    assert.ok(s.wide>.99 && s.dip>.06 && s.brake<.002);
    step(8,.15,1.52);
    assert.ok(s.compact>.75 && s.brake===0 && s.twoHand===0);
    step(8,.56);
    assert.ok(s.twoHand<.4,'instantaneous grip on late packet');
  }
});

test('serve leaves room for the elbow and keeps the wrist within its cone',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(let id=0;id<8;id++){
    const pm=scene.makePlayer(1,'',false,id),cp=[-C.SERVE_X,.85,4.35];
    const contact=prepareBlade({x:0,z:4},1,'serve',0,.6,cp,C.RS);
    for(let f=-36;f<=0;f++){
      const prep={kind:'serve',cp,side:1,sk:1,contact,h:.85,w:Math.min(1,(f+36)/18),dt:-f/60};
      scene.posePlayer(pm,{x:0,z:4,yaw:0,speed:0,mvx:0,mvz:0,split:2,mood:0,ball:cp,prep},1/60);
    }
    const pos=b=>pm.bones[b].getWorldPosition(new Vector3());
    const centre=pos('LeftArm').lerp(pos('RightArm'),.5);
    centre.y-=.14;
    const elbow=pos('RightForeArm'),hand=pos('RightHand');
    assert.ok(elbow.distanceTo(centre)>.17);
    const axis=pm.swingRig.foreAxis.clone().applyQuaternion(pm.paddle.getWorldQuaternion(new Quaternion()));
    assert.ok(hand.sub(elbow).angleTo(axis)<.85,'serve wrist '+id);
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('eight distinct face projections share one atlas and preserve the original vertex layout',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  assert.equal(scene.scene.userData.complexions.image.src,'assets/models/athletes.webp');
  const centres=new Set();
  for(let id=0;id<8;id++){
    const pm=scene.makePlayer(0,'',false,id);
    const mesh=pm.model.getObjectByProperty('isSkinnedMesh',true);
    const {position,athlete,normal}=mesh.geometry.attributes;
    assert.equal(mesh.material.userData.fuego,14);
    assert.equal(mesh.material.userData.athlete,id+1);
    assert.equal(athlete.count,position.count);
    assert.ok(normal.array.every(Number.isFinite));
    const [x,y]=mesh.material.userData.eyes;
    centres.add(x+','+y);
    const packed=packVertices(mesh);
    assert.equal(packed.length,position.count*20);
    assert.ok(packed.every(Number.isFinite));
    let samples=0;
    for(let i=0;i<position.count;i++){
      if(athlete.getZ(i)<.6)continue;
      samples++;
      assert.ok(packed[i*STRIDE+8]>2.5);
      assert.equal(Math.floor(4*packed[i*STRIDE+10]),id%4);
      assert.equal(Math.floor(2*(packed[i*STRIDE+11]-3)),id>>2);
    }
    assert.ok(samples>30,'insufficient coverage for player '+id);
    scene.removePlayer(pm);
  }
  assert.equal(centres.size,8);
  scene.dispose();
});

test('missing face atlas leaves the original playable rigs and outfits available',async()=>{
  setup();
  const ImageBase=globalThis.Image;
  globalThis.Image=class extends ImageBase {
    async decode(){if(this.src==='assets/models/athletes.webp')throw Error('offline');}
  };
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  try{
    await scene.loadAssets();
    assert.equal(scene.scene.userData.complexions,null);
    const pm=scene.makePlayer(1,'',true,7);
    assert.ok(pm.real);
    const mesh=pm.model.getObjectByProperty('isSkinnedMesh',true);
    const {athlete}=mesh.geometry.attributes;
    for(let i=0;i<athlete.count;i++)assert.equal(athlete.getZ(i),0);
    scene.removePlayer(pm);
  }finally{
    globalThis.Image=ImageBase;
    scene.dispose();
  }
});

test('caps stay attached to each original head across quality changes',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(let id=0;id<8;id++){
    const local=scene.makePlayer(0,'',true,id,true),remote=scene.makePlayer(1,'',false,id,false);
    for(const q of ['high','mid','low']){
      scene.setQuality(q);
      assert.equal(local.bones.Head.children.filter(c=>c.userData.attachment).length,1);
      assert.ok(!remote.bones.Head.children.some(c=>c.userData.attachment));
      assert.equal(local.hero,id);
    }
    scene.removePlayer(local);scene.removePlayer(remote);
  }
  scene.dispose();
});

test('the lanyard stays attached to the butt and cuff through the whole serve',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(let id=0;id<8;id++)for(const team of [0,1]){
    const pm=scene.makePlayer(team,'',false,id),sign=team?-1:1;
    const cp=[sign*C.SERVE_X,.85,-sign*4.35];
    const contact=prepareBlade({x:0,z:-sign*4},team,'serve',0,.6,cp,C.RS);
    const {rope,loop}=pm.wrist;
    const ring=i=>{
      const c=new Vector3();
      for(let j=0;j<6;j++)c.add(new Vector3().fromBufferAttribute(rope.geometry.attributes.position,i*7+j));
      return c.divideScalar(6);
    };
    for(let i=-35;i<=32;i++){
      const shot={kind:'serve',cp,side:1,sk:1,contact,h:.85,w:Math.min(1,(i+35)/18),dt:-i/60,t:i/60,p:i/33};
      scene.posePlayer(pm,{x:0,z:-sign*4,yaw:0,speed:0,mvx:0,mvz:0,split:2,mood:0,ball:cp,
        prep:i<0?shot:null,swing:i>=0?shot:null},1/60);
      const butt=pm.g.worldToLocal(pm.paddle.localToWorld(new Vector3(0,-.041,0)));
      const cuff=pm.g.worldToLocal(loop.getWorldPosition(new Vector3()));
      assert.ok(ring(0).distanceTo(butt)<.0001);
      assert.ok(Math.abs(ring(9).distanceTo(cuff)-.040)<.0001);
      if(i===0){
        const feet=pm.stance.legs.map(l=>l.foot.getWorldPosition(new Vector3()));
        assert.ok(Math.abs(feet[0].z-feet[1].z)>.24);
      }
    }
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('removed or invalid hero IDs resolve to the original first player',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  const pablo=scene.makePlayer(0,'',false,0);
  for(const id of [8,9,10,11,12,13,14,15,-1,999]){
    const pm=scene.makePlayer(0,'',false,id);
    assert.equal(pm.hero,0);
    assert.equal(pm.style,pablo.style);
    scene.removePlayer(pm);
  }
  scene.removePlayer(pablo);
  scene.dispose();
});

test('portrait framing survives rotation and restores the current match lens and focus',()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  scene.resize();
  const normal=scene.camera.fov;
  scene.setPortrait(20);
  assert.equal(scene.camera.fov,20);
  assert.equal(scene.scene.userData.portrait,true);
  window.innerWidth=430;
  window.innerHeight=932;
  scene.resize();
  assert.equal(scene.camera.fov,20);
  scene.setPortrait(0);
  assert.equal(scene.scene.userData.portrait,false);
  assert.notEqual(scene.camera.fov,normal);
  const restored=scene.camera.fov;
  scene.resize();
  assert.equal(scene.camera.fov,restored);
  scene.dispose();
});

test('rigid palettes preserve athlete scale, translation and radius during a wrist turn',()=>{
  const centre=new Vector3(.43,-.78,1.24);
  for(const scale of [.83,.957]){
    const palette=new Float32Array(32);
    const rotations=[];
    for(const angle of [0,Math.PI/2]){
      const q=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),angle);
      const k=rotations.length*16;
      palette.set(new Matrix4().compose(centre,q,new Vector3(scale,scale,scale)).elements,k);
      encodeRigidPose(palette,k);
      const real=new Quaternion(...palette.slice(k,k+4));
      const dual=new Quaternion(...palette.slice(k+4,k+8));
      const shift=dual.multiply(real.clone().invert());
      assert.ok(new Vector3(shift.x,shift.y,shift.z).multiplyScalar(2).distanceTo(centre)<1e-6);
      assert.ok(Math.abs(real.dot(q)-1)<1e-6 && Math.abs(palette[k+8]-scale)<1e-6);
      rotations.push(real);
    }
    const mid=new Quaternion(...['x','y','z','w'].map(k=>rotations[0][k]+rotations[1][k])).normalize();
    const p=new Vector3(.045*palette[8],0,0).applyQuaternion(mid);
    assert.ok(Math.abs(p.length()-.045*scale)<1e-7 && Math.abs(p.x+p.z)<1e-7);
  }
});

test('low defence hinges forward while the head tracks impact on both ends',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(let id=0;id<8;id++){
    const team=id%2,s=team?-1:1,pm=scene.makePlayer(team,'',false,id);
    const cp=[s*.81,.65,4.65*s],plan={kind:'slice',side:1,h:.65,cp,reach:[s*.36,0]};
    for(let f=-57;f<=0;f++){
      const t=f/60;
      scene.posePlayer(pm,{x:0,z:5*s,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,
        prep:f<0?{...plan,dt:-t,w:Math.min(1,Math.max(0,(t+.63)/.4))}:null,
        swing:f===0?{...plan,t,p:0}:null},1/60);
    }
    const hip=pm.bones.Hips.getWorldPosition(new Vector3());
    const axis=pm.bones.Neck.getWorldPosition(new Vector3()).sub(hip);
    const pitch=Math.atan2(-s*axis.z,axis.y);
    assert.ok(hip.y>.5 && hip.y<.81 && pitch>.19 && pitch<.58,'low stance '+id+' '+hip.y+' '+pitch);
    const head=pm.bones.Head;
    const gaze=pm.headForward.clone().applyQuaternion(head.getWorldQuaternion(new Quaternion()));
    const dir=new Vector3().fromArray(cp).sub(head.getWorldPosition(new Vector3())).normalize();
    assert.ok(gaze.y<-.06 && gaze.dot(dir)>.65,'gaze '+id+' '+gaze.dot(dir));
    scene.removePlayer(pm);
  }
  scene.dispose();
});

test('smash points up before extension, high slices step into the ball on either team',async()=>{
  setup();
  const scene=createScene({style:{}},{display:{resize:noop,dispose:noop}});
  await scene.loadAssets();
  for(const [kind,h] of [['smash',2.12],['bandeja',1.96],['vibora',1.98]]){
    for(const hz of [30,60,120])for(let id=0;id<8;id++){
      const team=id%2,s=team?-1:1,pm=scene.makePlayer(team,'',false,id);
      const cp=[s*.2,h,4.65*s],plan={kind,side:1,h,cp,over:true};
      const pt=name=>pm.bones[name].getWorldPosition(new Vector3());
      const label=kind+' '+id+' at '+hz;
      let backswing;
      for(let f=-hz;f<=0;f++){
        const t=f/hz;
        scene.posePlayer(pm,{x:0,z:5*s,yaw:0,mvx:0,mvz:0,speed:0,split:2,mood:0,ball:cp,
          prep:f<0?{...plan,dt:-t,w:Math.min(1,Math.max(0,(t+.63)/.4))}:null,
          swing:f===0?{...plan,t,p:0}:null},1/hz);
        if(f===-Math.round(.13*hz) && kind==='smash'){
          assert.ok(pt('LeftHand').y>pt('Head').y+.05,label+' missed point');
          backswing=pt('RightHand').distanceTo(pt('RightArm'));
        }
      }
      const error=pm.paddle.localToWorld(new Vector3(0,.294,0)).distanceTo(new Vector3(...cp));
      assert.ok(error<.001,label+' missed by '+error);
      if(kind==='smash'){
        assert.ok(pt('RightHand').distanceTo(pt('RightArm'))>backswing+.04,label+' short extension');
        assert.ok(pt('LeftHand').y<pt('LeftArm').y,label+' free hand in lane');
      }else{
        assert.ok(pm.hop===0,label+' unnecessary hop');
        assert.ok(s*(pt('RightFoot').z-pt('LeftFoot').z)>.12,label+' missing step');
      }
      scene.removePlayer(pm);
    }
  }
  scene.dispose();
});
