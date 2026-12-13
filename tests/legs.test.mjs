import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FuegoGLB,Group,Vector3,Quaternion} from '../public/js/engine/core/index.js';
import {fitShoes,createStance,resetStance,plantLegs} from '../public/js/engine/footwork.js';

async function athlete(id){
  const buf=readFileSync('public/assets/models/player'+id+'.glb');
  const {scene}=await new FuegoGLB().parseAsync(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length),'');
  fitShoes(scene);
  const bones={},body=new Group(),g=new Group();
  scene.traverse(o=>{if(o.isBone)bones[o.name.replace(/^.*mixamorig:?/,'')]=o});
  body.add(scene);
  g.add(body);
  return {bones,body,g};
}

function simulate({body,bones,g},hz){
  g.position.x=0;
  body.position.set(0,0,0);
  body.rotation.y=0;
  g.updateMatrixWorld(true);
  const stance=createStance(bones);
  const pm={body,bones,stance};
  const point=b=>b.getWorldPosition(new Vector3());
  return ({x=0,vx=0,yaw=0,jump=0,dx=0,crouch=.018,reach})=>{
    pm.pvx=vx;
    pm.reachX=dx;
    pm.crouch=crouch;
    g.position.x=x;
    body.position.set(dx,jump,0);
    body.rotation.y=yaw;
    g.updateMatrixWorld(true);
    plantLegs(pm,{x,z:0,speed:Math.abs(vx),prep:reach&&{reach}},1/hz,yaw,jump);
    const feet=stance.legs.map(l=>{
      const a=point(l.foot),k=point(l.lower),h=point(l.upper);
      const q=l.foot.getWorldQuaternion(new Quaternion());
      const gap=a.y+Math.min(l.heel.clone().applyQuaternion(q).y,l.tip.clone().applyQuaternion(q).y);
      const flex=Math.acos(k.clone().sub(h).normalize().dot(a.clone().sub(k).normalize()));
      assert.ok(gap>=-.001,'sole below court '+gap);
      assert.ok(flex<2.09 && flex>.17,'knee flexion '+flex);
      assert.ok(a.distanceTo(l.goal)<.002,'ankle misses target');
      return {a,k,gap};
    });
    resetStance(stance,bones.Hips);
    assert.ok(feet[0].a.distanceTo(feet[1].a)>.15,'shoe collision');
    assert.ok(feet[0].k.distanceTo(feet[1].k)>.14,'knee collision');
    return feet;
  };
}

for(let id=1;id<=8;id++)test('player '+id+' steps into a lunge, pivots and shuffles on planted feet',async()=>{
  const rig=await athlete(id);
  for(const hz of [30,60,120]){
    const pose=simulate(rig,hz),lift=[0,0];
    const dir=id%2?1:-1;
    for(let i=0;i<=hz;i++){
      const load=Math.sin(i*Math.PI/hz)**2;
      const feet=pose({dx:dir*.55*load,reach:[dir*.55,0],crouch:.018+.21*load});
      for(const [j,l] of feet.entries()){
        lift[j]=Math.max(lift[j],l.gap);
        if(i===hz/2 || i===hz)assert.ok(l.gap<.006,'both feet grounded at contact and recovery');
      }
    }
    assert.ok(lift[dir>0?0:1]>.03 && lift[dir>0?1:0]>.02,'both legs step into a wide reach');
    for(let i=0;i<=hz;i++){
      const feet=pose({jump:.21*Math.sin(Math.PI*i/hz)});
      if(i===hz/2)assert.ok(feet.every(l=>l.gap>.19),'clearance at apex');
      if(i===hz)assert.ok(feet.every(l=>l.gap<.006),'both soles settle on landing');
    }
    let prev=pose({});
    for(let i=1;i<=hz;i++){
      const feet=pose({yaw:dir*.9*i/hz});
      assert.ok(feet.some((l,j)=>l.gap<.006 && l.a.distanceTo(prev[j].a)<.002),'one planted foot during pivot');
      prev=feet;
    }
  }
  for(const vx of [-3.2,3.2]){
    const pose=simulate(rig,60);
    let prev=pose({vx}),planted=0;
    for(let i=1;i<=90;i++){
      const feet=pose({x:vx*i/60,vx});
      for(const [j,l] of feet.entries()){
        if(l.gap<.004 && prev[j].gap<.004){
          planted++;
          assert.ok(l.a.distanceTo(prev[j].a)<.015,'support foot slips on shuffle');
        }
      }
      prev=feet;
    }
    assert.ok(planted>15,'too few support frames');
  }
});
