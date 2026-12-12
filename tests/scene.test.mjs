import { createScene } from '../public/js/scene.js';
import { readFileSync } from 'node:fs';
import { createDrawList } from '../public/js/engine/native/draw-list.js';
import { resources } from '../public/js/engine/native/resources.js';
import assert from 'node:assert/strict';
import test from 'node:test';
const bytes = (url) => new Uint8Array(readFileSync('public/' + url)).buffer;
const noop = () => {};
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
      assert.ok(palettes.subarray(0, count * 32 * 16).every(Number.isFinite));
      assert.equal(count, 5);
    },
  });
  const draw = createDrawList(gpu);
  for (let start = 0; start < 14; start += 4) {
    scene.setVenue([0,3,1,2][start/4]);
    const players = Array.from({ length: 4 }, (_, i) =>
      scene.makePlayer(i % 2, 'Player', i === 0, (i + start) % 14, i === 3),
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
test('contact distance for 14 players on both ends of the court', async () => {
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
    for (let id = 0; id < 14; id++) {
      const team = id % 2,
        s = team ? -1 : 1,
        over = kind === 'smash',
        pm = scene.makePlayer(team, '', false, id);
      const cp = [s * side * (over ? 0.2 : kind === 'serve' ? 0.32 : 0.45), h, s * 4.65];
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

import { Quaternion } from '../public/js/engine/core/index.js';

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
      for(let id=0;id<14;id++){
        const pm=scene.makePlayer(id%2,'',false,id),s=id%2?-1:1,over=kind==='smash';
        const cp=[s*side*(over?.2:kind==='serve'?.32:.45),h,s*4.65];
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
          if(f===0&&kind!=='idle')assert.ok(p.distanceTo(new Vector3(...cp))<.001);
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

test('Lisbon apron swaps maps atomically even when the player leaves during loading',()=>{
  setup();
  const waiting=[],meshes=[],ImageClass=globalThis.Image;
  globalThis.Image=class {constructor(){waiting.push(this);}};
  const turf=addTurf({add:m=>meshes.push(m)});
  try{
    const material=meshes.find(m=>m.position.y<0).material;
    const fallback=material.map;
    turf.venue(0);
    assert.equal(waiting.length,0);
    turf.venue(3);
    assert.equal(waiting.length,2);
    waiting[0].onload();
    assert.equal(material.map,fallback);
    turf.venue(1);
    waiting[1].onload();
    assert.equal(material.map,fallback);
    turf.venue(3);
    assert.equal(waiting.length,2);
    assert.equal(material.userData.fuego,11);
    assert.equal(material.map.image,waiting[0]);
    assert.equal(material.map.detail.image,waiting[1]);
    for(const image of waiting)assert.ok(bytes(image.src).byteLength>1000);
  }finally{turf.dispose();globalThis.Image=ImageClass;}
});
