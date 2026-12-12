import test from 'node:test';
import assert from 'node:assert/strict';
import {Matrix4,Matrix3} from '../public/js/engine/core/index.js';
import {product,normals,clippingPlanes,inView,identity} from '../public/js/engine/native/math.js';
import {pinFoot,variantStyle} from '../public/js/engine/stride.js';
import {point,division,startingPositions} from '../public/js/engine/competition.js';
import {Match} from '../lib/match.mjs';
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
  assert.equal(lock.locked,false);assert.notEqual(variantStyle(12),variantStyle(13));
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
 for(let i=0;i<14;i++){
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
 assert.equal(styles.size,14);assert.ok(picks.size>=3);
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
