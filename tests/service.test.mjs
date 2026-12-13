import test from 'node:test';
import assert from 'node:assert/strict';
import {C,computeTraj,makeShot,serviceTarget,netH} from '../public/js/physics.js';
import {serviceInput} from '../public/js/engine/service.js';
import {PerspectiveCamera,Vector3} from '../public/js/engine/core/index.js';
import {Match} from '../lib/match.mjs';

test('screen touches map to both diagonals without a dead zone or mirrored depth',()=>{
  for(const [w,h] of [[411,884],[884,411]])for(const team of [0,1])for(const x of [-2.3,2.3]){
    const s=1-team*2;
    const camera=new PerspectiveCamera(w<h?62:42,w/h,.05,110);
    camera.position.set(x,8,s*16);
    camera.lookAt(new Vector3(-x*.5,.45,0));
    camera.updateMatrixWorld(true);
    const drag={pts:[[0,0]]};
    for(const wide of [.11,2.4,4.87])for(const depth of [.4,3.8,6.8]){
      const [tx,tz]=serviceTarget(wide,depth,team,x);
      const screen=new Vector3(tx,.022,tz).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      const p=serviceInput(camera,(screen.x+1)*w/2,(1-screen.y)*h/2,w,h,team,x,drag);
      assert.ok(drag.direct && Math.abs(p.wide-wide)<.001 && Math.abs(p.depth-depth)<.001);
    }
    const pad={pts:[[.7*w,.85*h]]};
    const move=(dx,dy)=>serviceInput(camera,.7*w+dx,.85*h+dy,w,h,team,x,pad);
    const start=move(0,0);
    assert.ok(!pad.direct && start.wide===2.5 && start.depth===4.75);
    assert.ok(move(40,-40).depth>start.depth && move(-40,40).depth<start.depth);
  }
});

test('all placed serve types clear the tape and land at the selected point, including short corners',()=>{
  for(const team of [0,1])for(const serverX of [-2.3,2.3])for(const wide of [0,.5,2.5,4.35,5])
  for(const depth of [0,.6,1.8,3.5,4.8,6.1,C.SERVICE])for(const stype of ['flat','slice','kick'])for(const power of [0,.5,1]){
    const s=1-2*team,at=serviceTarget(wide,depth,team,serverX);
    const sh=makeShot({kind:'serve',serverX,team,p:[serverX+s*C.SERVE_X,.85,s*7.25],wide,depth,
      aim:(at[0]+Math.sign(serverX)*2.5)*s/2.5,power,stype,rk:{pow:2},rnd:()=>.999});
    const {events,P,outcome}=computeTraj({...sh,t0:0});
    assert.deepEqual(computeTraj(sh,true).outcome,outcome);
    const f=events[0];
    assert.equal(f.type,'floor');
    assert.ok(Math.hypot(f.p[0]-at[0],f.p[2]-at[1])<.01);
    let crossed=false;
    for(let i=3;i<P.length && i*C.DT/3<f.t;i+=3)if(P[i-1]*P[i+2]<=0){
      assert.ok(P[i+1]-netH(P[i])>.20);
      crossed=true;break;
    }
    assert.ok(crossed);
    if(outcome.fault)assert.equal(outcome.reason,'malla');
    if(wide===2.5 && depth===4.8)assert.equal(outcome.fault,false);
  }
});

test('arena validates the service request and solves the same shot from the server position',()=>{
  const game=new Match({slots:[[1,'a'],[1,'b']],now:10});
  const hit={s:1,t0:11.86,kind:'serve',st:'slice',aim:.5,power:.65,wide:1.25,depth:5.7};
  const input=h=>game.input(0,{rid:1,ts:12,hit:h},12);
  assert.ok(!input({...hit,wide:NaN}));
  assert.ok(!input({...hit,depth:'5.7'}));
  assert.ok(input(hit));
  const f=game.traj.events[0];
  assert.equal(f.type,'floor');
  assert.ok(Math.hypot(f.p[0]+1.25,f.p[2]+5.7)<.01);
  assert.deepEqual(serviceTarget(300,300,0,2.3),[-4.895,-6.885]);
});
