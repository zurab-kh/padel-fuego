import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FuegoGLB,Vector3,cloneRig} from '../public/js/engine/core/index.js';
import {curlFist,mountPaddle} from '../public/js/engine/grip.js';
import {createSwing,windUp,swingArms} from '../public/js/engine/impact.js';
import {variantStyle} from '../public/js/engine/stride.js';
import {C} from '../public/js/physics.js';

async function load(name){
  const file=readFileSync('public/assets/models/'+name+'.glb');
  return (await new FuegoGLB().parseAsync(new Uint8Array(file).buffer)).scene;
}

// Hold the torso fixed to isolate the arm solver from the running clips.
// The scene suite checks motion on the fully animated characters.
test('all eight rigs separate the ready hands and absorb the serve release at 30–120 Hz',async()=>{
  const racket=await load('paddle');
  const pos=b=>b.getWorldPosition(new Vector3());
  for(let id=0;id<8;id++){
    const source=await load('player'+(id+1));
    curlFist(source);
    for(const hz of [30,60,120]){
      const rig=cloneRig(source),bones={};
      rig.traverse(b=>{
        const key=b.name.match(/(Right|Left)(Arm|ForeArm|Hand)$/);
        if(b.isBone && key)bones[key[0]]=b;
      });
      rig.updateMatrixWorld(true);
      const rest=Object.values(bones).map(b=>[b,b.quaternion.clone()]);
      const paddle=mountPaddle(racket,bones.RightHand,source);
      const pm={bones,paddle,real:true,team:1,style:variantStyle(id),
        swingRig:createSwing(paddle,bones.RightHand)};
      const cp=[-C.SERVE_X,.85,.35];
      const plan={kind:'serve',cp,h:.85,side:1,sk:1};
      let prev,previousFlex;
      for(let f=-2*hz;f<=.3*hz;f++){
        const t=f/hz;
        const st={x:0,z:0,speed:0,mood:0,
          prep:t<-.95||t>=0?null:{...plan,w:Math.min(1,Math.max(0,(t+.6)/.3)),dt:-t},
          swing:t>=0?{...plan,t,p:t/.55}:null};
        for(const [bone,q] of rest)bone.quaternion.copy(q);
        rig.updateMatrixWorld(true);
        windUp(pm,st,1/hz);
        swingArms(pm,st,1/hz);
        const a=pos(bones.LeftArm),e=pos(bones.LeftForeArm),h=pos(bones.LeftHand);
        const flex=e.clone().sub(a).angleTo(h.clone().sub(e));
        if(f===-hz)assert.ok(h.distanceTo(pos(bones.RightHand))>.145,'wrists overlap '+id);
        if(Math.abs(t)<=.12){
          const label='hero '+id+' frame '+f+' at '+hz+' Hz';
          assert.ok(e.distanceTo(prev)*hz<4.2,'free elbow jumped '+label);
          assert.ok(Math.abs(flex-previousFlex)*hz<16,'arm snapped '+label);
        }
        previousFlex=flex;
        prev=e;
      }
    }
  }
});
