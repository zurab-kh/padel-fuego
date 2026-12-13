import test from 'node:test';
import assert from 'node:assert/strict';
import {Matrix4,Matrix3} from '../public/js/engine/core/index.js';
import {product,normals,clippingPlanes,inView,identity} from '../public/js/engine/native/math.js';
import {pinFoot,variantStyle} from '../public/js/engine/stride.js';
import {windUp} from '../public/js/engine/impact.js';
import {movement,arrivalSpeed,plantScale} from '../public/js/engine/stride.js';
import {predictTarget,sampleStroke,turnBody,receiveStep} from '../public/js/engine/kinematics.js';
import {strokes as strokeProfiles} from '../public/js/engine/strike.js';

test('inertial court displacement, turns and braking agree across frame rates',()=>{
  const results=[];
  for(const hz of [30,60,120]){
    const p={vx:0,vz:0,x:0,z:0};
    for(const [x,z] of [[4,3],[-4,3],[0,0]]){
      for(let f=0;f<hz;f++){
        driveVelocity(p,x,z,1/hz);
        assert.ok(Math.hypot(p.ax,p.az)<=movement.braking+1e-8);
        p.x+=p.stepX;p.z+=p.stepZ;
      }
    }
    assert.ok(Math.hypot(p.vx,p.vz)<.00001);
    results.push(p);
    driveVelocity(p,1,1,0);
    assert.equal(p.stepX,0);assert.equal(p.stepZ,0);
  }
  for(const p of results)assert.ok(Math.hypot(p.x-results[0].x,p.z-results[0].z)<.00001);
});

test('a late plant checks overshoot without pulling the runner towards the ball',()=>{
  const p={x:0,z:4}, target={at:1,x:.23,z:4};
  assert.equal(plantScale(p,5,0,target,.98),1);
  assert.ok(plantScale(p,-5,0,target,.98)<.8);
  assert.equal(plantScale(p,-5,0,target,.2),1);
  assert.equal(plantScale(p,-5,0,target,1.1),1);
  assert.ok(arrivalSpeed(.05,5,12)<.5);
  assert.equal(arrivalSpeed(8,5,12),5);
});

test('stroke phase and weights follow the contact clock even after a skipped frame',()=>{
  for(const p of Object.values(strokeProfiles)){
    const s={};
    for(const [time,expected] of [[-p.load-.03,'backswing'],[-p.load*.5,'swing'],[0,'followThrough'],[p.finish,'recovery'],[p.returnAt,'ready']]){
      sampleStroke(s,p,time,1);
      assert.equal(s.phase,expected);
      assert.ok(Math.abs(s.load+s.contact+s.through-s.weight)<1e-8);
      if(time===0)assert.equal(s.contact,1);
    }
    sampleStroke(s,p,-p.load*.5,1);
    assert.ok(Math.abs(s.load-.5)<1e-8);
  }
});

test('arm IK filters moving predictions but never smears an impact or a new shot',()=>{
  const s={predicted:new Float64Array(3)};
  const action={cp:[0,1,4],dt:.24,shotId:2};
  predictTarget(s,action,1/60,false);
  action.cp=[.3,1,4];action.dt-=1/60;
  const filtered=predictTarget(s,action,1/60,false);
  assert.ok(filtered[0]>0 && filtered[0]<.2);
  action.shotId++;
  assert.equal(predictTarget(s,action,1/60,false)[0],.3);
  action.contact={centre:[.49,1.1,4.1]};
  assert.deepEqual([...predictTarget(s,action,1/60,true)],action.contact.centre);
  assert.equal(predictTarget(s,null,1/60,false),null);
});

test('a held backswing does not amplify captured shoulder rotation at high refresh',()=>{
  const results=[];
  for(const hz of [30,60,120]){
    const pm={swingRig:{initialized:true,turn:0,lean:0,side:1,predicted:new Float64Array(3)}};
    const st={x:0,z:5,prep:{kind:'drive',dt:.25,w:.85,side:1,h:1,cp:[.6,1,4.7]}};
    const start=windUp(pm,st,1/hz).twist;
    for(let i=0;i<hz;i++)windUp(pm,st,1/hz);
    results.push(pm.swingRig.twist);
    assert.ok(Math.abs(start-pm.swingRig.twist)<1e-6);
  }
  assert.ok(Math.max(...results)-Math.min(...results)<1e-6);
});

test('turns cross the angle seam by the short arc and split-step lands before recovery',()=>{
  const pm={yaw:Math.PI-.04};
  for(let f=0;f<60;f++)turnBody(pm,-Math.PI+.04,15,1/60);
  assert.ok(Math.abs(pm.yaw-Math.PI-.04)<1e-5);
  receiveStep(pm,.4,0,0,.01,true);
  assert.ok(pm.splitRise>.03 && pm.splitBend<1e-6);
  receiveStep(pm,.75,0,0,.01,true);
  assert.ok(pm.splitRise===0 && pm.splitBend>.25);
  receiveStep(pm,.4,0,1,.01,true);
  assert.equal(pm.splitRise,0);
});

import {point,division,startingPositions} from '../public/js/engine/competition.js';
import {Match} from '../lib/match.mjs';
import {rosterSize} from '../public/js/engine/stride.js';
import {stops,tourOpponent} from '../public/js/engine/tour.js';

test('all six career stops select distinct available opponents for each original hero',()=>{
  for(let hero=0;hero<rosterSize;hero++){
    const ids=stops.map((_,stage)=>tourOpponent(stage,hero));
    assert.equal(new Set(ids).size,6);
    assert.ok(ids.every(id=>id!==hero && id>=0 && id<rosterSize));
  }
});

test('matches retain the original eight heroes and replace unavailable heroes',()=>{
  assert.equal(rosterSize,8);
  const g=new Match({slots:[[1,'a','A','','',13],[0,'','B','','',8],[1,'b','C','','',7],[0,'','D','','',0]],now:1});
  assert.deepEqual(g.slots.map(s=>s[5]),[0,1,7,5]);
});
import {FuegoEngine,FrameClock} from '../public/js/engine/runtime.js';

test('Fuego native packed transforms and normals match inverse transpose',()=>{
  const a=new Matrix4().makeRotationY(0.31).setPosition(5,2,-1);
  const b=new Matrix4().makeScale(2,-3,4);
  const out=new Float32Array(40),ab=a.clone().multiply(b);
  product(out,5,a.elements,b.elements);
  ab.elements.forEach((v,i)=>assert.ok(Math.abs(out[5+i]-v)<1e-6));
  normals(out,7,ab.elements);
  new Matrix3().getNormalMatrix(ab).elements.forEach((v,i)=>assert.ok(Math.abs(out[7+i+Math.floor(i/3)]-v)<1e-6));
  const planes=new Float32Array(24);
  clippingPlanes(planes,identity);
  for(const z of [-2,-1.05,0,1.05,2]){
    const mesh={geometry:{boundingSphere:{center:{x:0,y:0,z},radius:0.1}},matrixWorld:{elements:identity}};
    assert.equal(inView(planes,mesh),Math.abs(z)<=1.1);
  }
});
test('support ankle remains planted until the foot lifts',()=>{
  const lock={},p={x:1,y:0.09,z:5};
  pinFoot(lock,p,0.016,true);p.x+=0.08;pinFoot(lock,p,0.016,true);
  assert.equal(p.x,1);p.y=0.25;pinFoot(lock,p,0.016,true);
  assert.equal(lock.locked,false);assert.notEqual(variantStyle(6),variantStyle(7));
});
test('visible stalled RAF has a separate recovery tick and disposal',()=>{
  let watch,draw=0,active=false;
  const scheduler={requestAnimationFrame:()=>1,cancelAnimationFrame(){},setInterval(fn){watch=fn;return 2},clearInterval(){watch=null}};
  const run=new FuegoEngine({clock:new FrameClock(performance.now()-120),scheduler,active:()=>active,view:{render(){draw++},quality:()=>'high',dispose(){}},input(){},update:f=>f.dt});
  run.start();run.lastRAF-=121;watch();assert.equal(draw,0);
  active=true;watch();assert.equal(draw,1);assert.equal(run.rescued,1);
  run.dispose();assert.equal(watch,null);
});
test('11 points rotate through all four servers, league tiers and tie break',()=>{
  const g={score:{p:[0,0],g:[0,0]},srv:0,tsi:[0,0],pts:11,winner:-1};
  const order=[];
  for(let i=0;i<11;i++){order.push(g.srv);point(g,i%2,2)}
  assert.deepEqual(order,[0,0,2,2,1,1,3,3,0,0,2]);assert.equal(g.winner,0);
  assert.equal(new Set([999,1000,1200,1400,1600].map(division)).size,5);
  assert.equal(startingPositions(4,2,[0,1]).receiver,1);
  g.score={p:[6,6],g:[2,2],tb:true};g.pts=0;g.winner=-1;g.len=2;
  assert.equal(point(g,1,2),'point');assert.equal(point(g,1,2),'match');assert.equal(g.winner,1);
});
test('server ignores fabricated score, stale movement, opponent serve and replayed hits',()=>{
  const g=new Match({slots:[[1,'a'],[1,'b']],now:10});
  const c={rid:1,ts:12,hit:{s:1,t0:11.86,kind:'serve',power:0.56,v:[999,0,0]},sc:[10,0]};
  assert.ok(!g.input(1,c,12));assert.ok(!g.input(0,{...c,ts:8},12));
  assert.ok(g.input(0,c,12));assert.ok(!g.input(0,c,12));
  assert.ok(Math.abs(g.shot.v[0])<50);assert.equal(g.seq,1);
  assert.deepEqual(g.score.p,[0,0]);
  g.input(1,{rid:1,ts:12,x:400,z:400},12);g.tick(12);
  assert.ok(Math.abs(g.players[1].x)<4.9 && g.players[1].z<0);
});
test('simulated league match finishes without client timing or scoring',()=>{
  for(let diff=0;diff<=2;diff++)for(let seed=1;seed<=20;seed++){
  const g=new Match({slots:Array.from({length:4},()=>[0,'']),now:1,pts:11,seed,diff});
  let last=0;
  for(let i=1;i<20000 && g.phase!=='over';i++){
    g.tick(1+i/40);
    if(!g.shot||g.seq===last)continue;
    last=g.seq;
    const c=g.shot.contact;
    assert.ok(c && Number.isFinite(c.impulse) && c.impulse>0);
    assert.ok(c.centre.every(Number.isFinite) && c.timeBack>=0 && c.timeBack<=1/240);
  }
  assert.equal(g.phase,'over');assert.equal(g.score.p[0]+g.score.p[1],11);
  assert.ok(g.seq>=11);
  }
});

import {driveVelocity,coverLane,inReach} from '../public/js/engine/stride.js';
import {chooseShot} from '../public/js/tactics.js';

test('traction limits braking, reversals and diagonal starts independent of render rate',()=>{
 const displacement=[];
 for(const hz of [30,60,120]){
  const p={vx:5.6,vz:0};let x=0;
  driveVelocity(p,-5.6,0,1/hz);assert.ok(p.vx>0);
  for(let i=1;i<=hz;i++){
   x+=p.vx/hz;
   driveVelocity(p,-5.6,0,1/hz);
  }
  assert.ok(p.vx< -5.59);displacement.push(x);
  p.vx=p.vz=0;driveVelocity(p,4,4,1/hz);
  assert.ok(Math.hypot(p.vx,p.vz)<=30/hz+1e-8);
 }
 assert.ok(Math.max(...displacement)-Math.min(...displacement)<.17);
});
test('strike envelope rejects impossible overheads and distant lateral balls',()=>{
 const p={x:1,z:5};
 assert.ok(inReach(p,[1.45,1.1,4.65]));
 assert.ok(inReach(p,[1.25,2.4,4.92]));
 assert.ok(!inReach(p,[1,3,5]));
 assert.ok(!inReach(p,[2.65,.3,5]));
});
test('roster styles differ in court coverage and shot decisions with identical input',()=>{
 const picks=new Set(),styles=new Set();
 for(let i=0;i<8;i++){
  const style=variantStyle(i);styles.add(style);
  const a=coverLane(-1,4,4,style),b=coverLane(1,4,4,style);
  assert.ok(a[0]<0 && b[0]>2 && b[0]<4.85);
  assert.ok(coverLane(1,4,8.4,style)[1]>8);
  const list=[];
  for(let n=0;n<12;n++){
   const shot=chooseShot({style,ball:[.3,1,6],team:0,bounces:1,opps:[{x:1,z:-4,vx:3},{x:-2,z:-8}],skill:2,rnd:()=>(n+.5)/12});
   list.push(shot.kind+shot.aim);
  }
  picks.add(list.join(','))
 }
 assert.equal(styles.size,8);assert.ok(picks.size>=3);
});

test('server history interpolates at contact and bounds the lag window',()=>{
  const make=()=>new Match({slots:[[1,'a'],[1,'b']],now:10});
  const g=make();
  const x=g.players[1].x;
  g.input(1,{rid:1,ts:10,x:4,z:-8.6},10);
  g.tick(10.02);g.tick(10.04);
  const mid=g.paths[1].at(10.03,g.players[1]);
  assert.ok(Math.abs(mid.x-x-0.1875)<1e-5);
  assert.ok(mid.vx>0 && mid.vx<=6.25 && Number.isFinite(mid.vz),'lost historical player velocity');
  const cmd={rid:1,ts:11.72,hit:{s:1,t0:11.72,kind:'serve',power:0.5}};
  assert.ok(!make().input(0,cmd,12,0.01));
  assert.ok(make().input(0,cmd,12,0.15));
  assert.ok(!make().input(0,cmd,12.2,0.24));
  assert.ok(!make().input(0,{...cmd,hit:{...cmd.hit,aim:'nan'}},12,0.15));
});

test('server match writes exactly one result per round and advances Mexicano',async()=>{
  const {createApi}=await import('../lib/api.js');
  const t={id:'match',st:'live',fmt:'mexicano',pts:11,rounds:2,
    players:['A','B','C','D'].map(n=>({id:n,n})),R:[{bye:[],m:[{a:[0,1],b:[2,3],sa:null,sb:null}]}]};
  let saves=0;
  const store={all:()=>[],get:()=>t,put:()=>saves++};
  const token=process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_BOT_TOKEN;
  let api;
  try{api=createApi(store)}finally{if(token)process.env.TELEGRAM_BOT_TOKEN=token}
  for(let r=0;r<2;r++){
    const g=new Match({slots:t.players.map(()=>[0,'']),now:1,pts:t.pts,seed:r+1});
    g.tour={id:t.id,r,m:0};
    for(let i=1;i<20000 && g.winner<0;i++)g.tick(1+i/40);
    assert.ok(api.recordGame(g,Date.now()/1000));
    assert.equal(api.recordGame(g,Date.now()/1000),false);
    const m=t.R[r].m[0];
    assert.deepEqual([m.sa,m.sb],g.score.p);
    assert.equal(m.by,'server');
    assert.equal(t.R.length,2);
  }
  assert.equal(t.st,'done');assert.equal(saves,2);
});

import {glassTurn,followCapture} from '../public/js/engine/performance.js';
test('back glass turn follows a nearby rebound and clears before contact',()=>{
  const events=[{type:'glass',t:1,p:[1,.8,10],n:[0,0,-1]}];
  assert.ok(glassTurn(events,.9,.35,0,8,0)<-1);
  assert.equal(glassTurn(events,.9,.35,0,1,0),0);
  assert.equal(glassTurn(events,1.12,.01,0,8,0),0);
  assert.equal(glassTurn(events,.2,.26,0,8,0),0);
  assert.equal(glassTurn([],1.1,.35,0,8,0),0);
});
test('captured curves shape preparation but leave contact timing unchanged',()=>{
  for(let id=0;id<rosterSize;id++)for(const kind of ['drive','serve','smash','volley']){
    for(const side of [-1,1]){
      const pose=t=>{
        const s={t,side,kind,weight:1,dip:0,twist:0,wide:0,low:0,through:0,short:kind==='volley',over:kind==='smash',action:{pace:25}};
        followCapture(s,variantStyle(id));
        return s;
      };
      const impact=pose(0);
      assert.equal(impact.wristPath,0);
      assert.equal(impact.dip,0);assert.equal(impact.twist,0);
      // Compare the same preparation phase across different swing tempos.
      assert.ok(Math.abs(pose(-.21/variantStyle(id).cadence).wristPath)>.001);
      assert.equal(impact.block,kind==='volley'?1:0);
    }
  }
});
test('a trailing leg does not relock in the middle of the same stance',()=>{
  const anchor={},p={x:0,z:0};
  for(let f=0;f<18;f++){p.x=.01*f;pinFoot(anchor,p,1/60,true,0)}
  assert.equal(anchor.locked,false);
  pinFoot(anchor,p,1/60,true,.079);
  pinFoot(anchor,p,1/60,true,.001);
  assert.equal(anchor.locked,true);
});
