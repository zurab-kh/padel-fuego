import test from 'node:test';
import assert from 'node:assert/strict';
import {C,computeTraj,makeShot,serviceTarget,netH} from '../public/js/physics.js';
import {beginService,steerService,servicePower} from '../public/js/engine/service.js';
import {Match} from '../lib/match.mjs';

import {pointerRole,stickSide,steerStick} from '../public/js/engine/controls.js';
import {driveManual,driveVelocity,movement} from '../public/js/engine/stride.js';

test('movement is independent of the serve pointer from aiming through wind-up',()=>{
  for(const lefty of [true,false]){
    const x=lefty?730:140;
    const onStick=stickSide(x,870,lefty);
    assert.ok(onStick);
    assert.ok(!stickSide(870-x,870,lefty));
    const role=opts=>pointerRole({serving:true,touch:true,onStick,...opts});
    assert.equal(role({}),'stroke'); // outside the pad, either hand can serve
    assert.equal(role({insideStick:true}),'stick');
    assert.equal(role({stickDown:true,onStick:false}),'stroke');
    assert.equal(role({stroke:{onStick:false}}),'stick');
    assert.equal(role({onStick:false,stroke:{onStick:true}}),'swap');
    assert.equal(role({committed:true}),'stick');
    assert.equal(role({committed:true,onStick:false}),'ignore');
    assert.equal(role({committed:true,stickDown:true}),'ignore');
    assert.equal(role({serving:false}),'stick');
    assert.equal(role({serving:false,stickDown:true,onStick:false}),'stroke');
    assert.equal(role({serving:false,stroke:{},stickDown:true}),'ignore');
  }
});

test('fixed stick keeps the same origin, direction and travel limit on long drags',()=>{
  for(const scale of [1,1.15,1.45]){
    const joy={ox:130,oy:300};
    const move=(x,y)=>{
      steerStick(joy,130+x*scale,300+y*scale,scale);
      assert.deepEqual([joy.ox,joy.oy],[130,300]);
      assert.ok(Math.hypot(joy.dx,joy.dy)<=35*scale);
      assert.ok(Math.hypot(joy.vx,joy.vy)<=1+1e-8);
    };
    move(1,1);
    assert.equal(Math.hypot(joy.vx,joy.vy),0);
    move(0,-4);
    assert.ok(joy.vy<0 && joy.vy>-.1);
    for(const y of [-145,-138,-100]){
      move(0,y);
      assert.ok(Math.abs(joy.vy+1)<1e-8 && joy.dy<0);
    }
    move(800,-100);
    assert.ok(joy.vx>0 && joy.vy<0 && Math.abs(joy.dx+8*joy.dy)<1e-8);
    assert.ok(Math.abs(Math.hypot(joy.vx,joy.vy)-1)<1e-8);
    move(0,0);
    assert.deepEqual([joy.dx,joy.dy,joy.vx,joy.vy],[0,0,0,0]);
    move(-40,40);
    assert.ok(joy.vx<0 && joy.vy>0);
  }
});

test('manual starts, turns and stops respond sooner at the same top speed',()=>{
  for(const hz of [30,60,120]){
    const player={vx:0,vz:0},bot={vx:0,vz:0};
    const run=(target,n)=>{
      for(let i=0;i<n;i++){
        driveManual(player,0,target,1/hz);
        driveVelocity(bot,0,target,1/hz);
        assert.ok(Math.abs(player.vz)<=movement.speed);
      }
    };
    run(-movement.speed,1);
    assert.ok(player.stepZ<0 && player.vz<bot.vz);
    run(-movement.speed,hz/6-1);
    assert.ok(-player.vz>movement.speed*.9 && -bot.vz<movement.speed*.9);
    run(movement.speed,hz/6);
    assert.ok(player.vz>0 && player.vz>bot.vz);
    run(movement.speed,hz);
    run(0,hz/6);
    assert.ok(player.vz<.3 && player.vz<bot.vz);
  }
});

test('thumb steering works from either side, independent of the court projection',()=>{
  for(const [w,h] of [[411,884],[884,411]])for(const team of [0,1])for(const x of [-2.3,2.3]){
    for(const start of [.28,.72]){
      const sx=w*start,sy=h*.88;
      const p=beginService(sx,sy,w,h,team,x);
      const move=(dx,dy)=>steerService(p,sx+dx,sy+dy,.25);
      assert.equal(p.wide,2.5);
      move(0,-100);
      assert.ok(p.swing.dy<0);
      const stroke={...p.swing};
      const sign=-Math.sign(x)*(1-2*team);
      for(const [dx,dy] of [[-90,-100],[90,0],[-90,0],[90,-100]]){
        move(dx,dy);
        const [tx,tz]=serviceTarget(p.wide,p.depth,team,x);
        assert.equal(Math.abs(tx),dx*sign>0?4.895:.07);
        assert.equal(Math.abs(tz),dy<0?6.885:.38);
        assert.deepEqual(p.swing,stroke);
      }
      move(90,-180);
      move(89,-179);
      assert.ok(p.depth<6.885 && p.wide>.07 && p.wide<4.895);
      move(89,-179);
      assert.deepEqual(p.swing,stroke);
    }
  }
});

test('one continuous swipe gives the same target at different input sampling rates',()=>{
  const drag=n=>{
    const p=beginService(150,710,411,884,0,2.3);
    for(let i=1;i<=n;i++)steerService(p,150+38*i/n,710-68*i/n,.2*i/n);
    return p;
  };
  const a=drag(1),b=drag(24);
  for(const key of ['wide','depth'])assert.ok(Math.abs(a[key]-b[key])<1e-8);
  assert.ok(Math.abs(a.swing.dur-b.swing.dur)<1e-8);
});

test('vertical windup covers the power range independently of hold and steering',()=>{
  for(const sign of [-1,1])for(const samples of [1,3,7,12]){
    const windup=seconds=>{
      const p=beginService(190,400,411,884,0,2.3);
      assert.equal(servicePower(p),.45);
      for(let i=1;i<=samples;i++)
        steerService(p,190,400+sign*56*i/samples,seconds*i/samples);
      const power=servicePower(p);
      p.held=true;
      steerService(p,260,590,1.8);
      steerService(p,75,140,2.7);
      assert.equal(servicePower(p),power);
      return p;
    };
    const slow=windup(.46),mid=windup(.11),fast=windup(.05);
    assert.ok(servicePower(slow)<.2);
    assert.ok(servicePower(mid)>.45 && servicePower(mid)<.75);
    assert.equal(servicePower(fast),1);
    assert.ok(servicePower(mid,.8)<servicePower(mid,1.25));
  }
  const short=beginService(70,200,884,411,0,2.3);
  steerService(short,70,158,.08);
  const power=servicePower(short);
  steerService(short,70,158,1.5);
  assert.equal(servicePower(short),power);
});

test('each stronger serve reaches the same spot sooner, even when net clearance limits pace',()=>{
  for(const stype of ['flat','kick','slice'])for(const depth of [.38,2,4.75,6.8]){
    let arrival=Infinity,forward=0,speed=0;
    for(const power of [0,.15,.3,.45,.6,.75,.9,1]){
      const shot=makeShot({kind:'serve',p:[2.81,.85,7.25],team:0,serverX:2.3,wide:2.5,depth,power,stype});
      const {events:[f]}=computeTraj(shot);
      assert.equal(f.type,'floor');
      assert.ok(Math.hypot(f.p[0]+2.5,f.p[2]+depth)<.01);
      assert.ok(f.t<arrival && -shot.v[2]>forward,stype+' '+depth+' '+power);
      if(depth>=2)assert.ok(Math.hypot(...shot.v)>speed);
      arrival=f.t;forward=-shot.v[2];speed=Math.hypot(...shot.v);
    }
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
