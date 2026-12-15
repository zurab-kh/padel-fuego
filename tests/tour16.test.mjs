import test from 'node:test';
import assert from 'node:assert/strict';
import {MatchBook,archive,pairTrend} from '../public/js/engine/matchbook.js';
import {PerspectiveCamera,Vector3,Scene} from '../public/js/engine/core/index.js';
import {CourtFrame,frameWidth,windRibbons,readCourt} from '../public/js/engine/court-read.js';
import {Playout,remoteTime,correctionDuration,ballCorrection} from '../public/js/engine/snapshots.js';
import {FrameBudget} from '../public/js/engine/budget.js';
import {carryCalls} from '../public/js/engine/teamplay.js';

test('Private team plan survives prediction confirmation, but not a reassignment',()=>{
  const flight={shot:{s:6,by:2},cues:[{lob:true}],call:{slot:1,code:'mine'}};
  const ack=carryCalls(flight,{shot:{s:6,by:2}});
  assert.deepEqual(ack.cues,flight.cues);
  assert.deepEqual(ack.call,flight.call);
  assert.equal(carryCalls(flight,{shot:{s:6,by:3}}).cues,undefined);
});

test('Book records resolved contacts once and excludes first faults, warm-up, practice and spectators',()=>{
  const b=new MatchBook();
  b.observe({s:1,sv:1,by:1,p:[0,1,7]});
  b.settle({id:1,k:'fault',w:-1},1,2);
  b.observe({s:2,sv:1,by:1,p:[0,1,7]});
  b.observe({s:3,by:2,p:[4,1,-2]});
  b.observe({s:4,by:0,p:[-3,1,7]});
  b.observe({s:4,by:1,p:[3,1,7]});
  b.settle({id:2,k:'point',w:0},1,2);
  b.settle({id:2,k:'point',w:0},1,2);
  b.observe({s:5,sv:1,by:2,p:[2,1,-7]});
  b.settle({id:3,k:'match',w:1},1,2);
  assert.deepEqual(b.serve,[1,1]);
  assert.deepEqual(b.receive,[0,1]);
  assert.equal(b.maps[0][8],1);
  assert.equal(b.maps[2][0],1);
  assert.equal(b.maps[1].reduce((a,c)=>a+c),0);
  assert.equal(b.longest,3);assert.equal(b.best,1);
  assert.deepEqual(b.points,[1,0]);
  assert.equal(b.finish({warmup:true},0),null);
  assert.equal(b.finish({practice:true},0),null);
  assert.equal(b.finish({},-1),null);
});

test('Journal stores at most twelve reports and compares the same local partner',()=>{
  const b=new MatchBook();
  b.observe({s:1,sv:true,by:3,p:[2,1,-7]});b.settle({id:0,w:1},2,2);
  const match={mode:'2v2',slots:[{},{},{},{n:'Рауль',k:'bot'}],winner:1,score:{g:[1,4]}};
  const r=b.finish(match,2,63,false);
  assert.deepEqual(r.score,[4,1]);assert.equal(r.win,true);
  let rows=archive({},null);
  for(let i=0;i<16;i++)rows=archive(rows,{...r,date:i,line:i});
  assert.equal(rows.length,12);
  rows[1].bot=false;rows[2].online=true;
  assert.deepEqual(pairTrend(rows,rows[0]),{games:10,wins:10,delta:3});
  assert.equal(pairTrend(rows,rows[11]).delta,null);
  assert.equal(pairTrend(rows,{mate:''}),null);
});

test('One packet adjusts jitter once, urgent frames are free and stalls are excluded',()=>{
  const p=new Playout();
  for(let i=0;i<60;i++){
    const t=i*.025;p.observe(t,t+2,.018);
    const target=p.target;
    p.observe(t,t+2.01,.22);p.observe(t-.01,t+2.1,.35);
    assert.equal(p.target,target);
  }
  assert.ok(p.target<.069);
  const normal=p.target;
  p.observe(1.5,3.8,.33,true);assert.equal(p.target,normal);
  for(let i=31;i<52;i++)p.observe(i*.05,i*.05+2+(i%2?.13:0),i%2?.17:.04);
  assert.ok(p.target>.19&&p.target<=.32);
  for(let i=52;i<170;i++)p.observe(i*.05,i*.05+2,.018);
  assert.ok(p.target<.07);
  p.reset();assert.equal(p.stamp,null);
});

test('Remote interpolation clock follows a delayed burst without reversing or a sprint',()=>{
  const p={lastRt:null};
  for(let i=0;i<160;i++){
    const t=1+i/60,prev=p.lastRt;
    p.lastRt=remoteTime(p,t,i>=20&&i<44?.23:.07,1/60);
    if(prev!=null)assert.ok((p.lastRt-prev)*60>=.779 && (p.lastRt-prev)*60<=1.181);
  }
  assert.equal(remoteTime(p,20,.08,1/60),19.92);
});

test('A visual correction is finished by the next physical contact, even during catch-up',()=>{
  for(const type of ['floor','glass','mesh','post','net','tape']){
    const t=correctionDuration([{t:.01,type:'floor'},{type:'exit',t:.2},{type,t:.25}],.15,140);
    assert.ok(t>25);assert.equal(ballCorrection(100/1.18,t),0);
  }
  assert.equal(correctionDuration([],0,120),120);
});

test('Wall reads honor the viewing half, return time and end of play',()=>{
  const [floor,glass,mesh,last]=['floor','glass','mesh','floor'].map((type,i)=>({type,p:[2,1,-5],t:.25*i+.2}));
  const tr={events:[floor,glass,mesh,last],outcome:{t:last.t}};
  assert.deepEqual(readCourt({},tr,0,-1),{floor,wall:glass});
  assert.deepEqual(readCourt({},tr,.55,-1),{floor:null,wall:mesh});
  assert.equal(readCourt({},tr,.55,1).wall,null);
  assert.equal(readCourt({},tr,-1,-1).wall,null);
  assert.equal(readCourt({},null,0,1).floor,null);
});

test('Portrait camera keeps crosscourt passes, high lobs and both sides of the glass on screen',()=>{
  for(const aspect of [.41,.46,.54])for(const sign of [-1,1]){
    const cam=new PerspectiveCamera(62,aspect,.1,300),fit=new CourtFrame();
    for(let i=0;i<=200;i++){
      const b=new Vector3(4.95*Math.cos(.074*i),1.3+6*Math.sin(i*.05)**2,sign*(6+3.8*Math.sin(.047*i)));
      cam.position.set(1,6,sign*15);cam.lookAt(0,.7,-sign);
      fit.fit(cam,1/60,2,8,b,null,{x:-3,z:2});
      cam.updateMatrixWorld();
      const p=b.clone().applyMatrix4(cam.matrixWorldInverse);
      assert.ok(Math.abs(p.x*cam.projectionMatrix.elements[0]/p.z)<.961);
      assert.ok(p.y*cam.projectionMatrix.elements[5]/-p.z<=.851);
    }
    assert.ok(frameWidth(-7,{x:7},null,sign,aspect)>frameWidth(2,{x:-2},null,sign,aspect));
  }
});

test('Crosswind streams one mesh at most 24 Hz, static when reduced motion is requested',()=>{
  const sc=new Scene(),wind=windRibbons(sc);
  const m=sc.children[0],pos=m.geometry.attributes.position;
  wind(0,0,false,1);assert.equal(m.visible,false);
  wind(1.6,1,false,1);const v=pos.version;
  wind(1.6,1.02,false,1);assert.equal(pos.version,v);
  wind(1.6,1.05,false,-1);assert.equal(pos.version,v+1);
  assert.ok(m.visible&&m.scale.z===-1&&pos.getX(16)>pos.getX(0));
  wind(1.6,4,true,1);wind(1.6,5,true,1);assert.equal(pos.version,v+2);
});

test('Slow High frames shed player reflections before resolution and restore them last',()=>{
  const b=new FrameBudget();
  for(let i=0;i<70;i++)b.measure(1/30,true);
  assert.equal(b.lean,true);assert.equal(b.scale,1);
  for(let i=0;i<100;i++)b.measure(1/30,true);
  assert.ok(b.scale<1);assert.equal(b.p50,33);
  for(let i=0;i<2400;i++)b.measure(1/60,true);
  assert.equal(b.lean,false);assert.equal(b.scale,1);
  assert.equal(b.p95,17);assert.equal(b.p99,17);
  for(let i=0;i<180;i++)b.measure(i%10===0?.034:.014,true);
  assert.ok(b.fps>58&&b.p95>=33&&b.lean);
  b.reset();assert.ok(!b.lean && !b.p95);
});

test('The meter counts genuine 125ms frames, ignoring sleep and an isolated hitch',()=>{
  const b=new FrameBudget();
  b.measure(4);b.measure(.125);
  for(let i=0;i<60;i++)b.measure(1/60);
  assert.equal(b.scale,1);
  assert.equal(b.p99,125);
  for(let i=0;i<24;i++)b.measure(.125);
  assert.ok(b.scale<1);
  assert.equal(b.fps,8);
});
