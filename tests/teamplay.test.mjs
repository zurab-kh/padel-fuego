import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanBuild,playerBuild,energyStep,moveScale,shoeGrip,shotQuality,formationPositions,
  applyCall,pairShape,Chemistry,arcadeSkill,carryCalls,calledLob} from '../public/js/engine/teamplay.js';
import {makeShot,computeTraj} from '../public/js/physics.js';
import {voteResult} from '../public/js/engine/vote.js';
import {settlePairs,pairStandings} from '../lib/pairs.mjs';
import {Match} from '../lib/match.mjs';
import {openingServer,partnerLane} from '../public/js/engine/doubles.js';
import {supportPosition,pairSupport} from '../public/js/engine/defense.js';
import {variantStyle} from '../public/js/engine/stride.js';

const male=[0,3,5,6],female=[1,2,4,7];
function castMatch(names,user=5){
  return new Match({now:1,slots:[[1,'a','Зураб','','',user],...names.map(n=>[0,'',n,'','',0])]});
}
test('Raul uses Jorge unless taken, then a different male model, never Marta',()=>{
  for(let user=0;user<8;user++)for(const name of ['Рауль','Бот Рауль','Бот Рауль 22','Raul','Raúl']){
    const g=castMatch([name,'Кармен','Пепа'],user);
    const ids=g.snapshot(1).sl.map(s=>s[5]);
    assert.equal(ids[0],user);
    assert.ok(male.includes(ids[1]),name+' with hero '+user);
    if(user!==6)assert.equal(ids[1],6);
    assert.ok(female.includes(ids[2])&&female.includes(ids[3]));
    assert.equal(new Set(ids).size,4);
    g.newRally(6);
    assert.deepEqual(g.snapshot(6).sl.map(s=>s[5]),ids);
  }
});
test('Every named tournament bot gets a compatible hero in singles and when three same-group skins are taken',()=>{
  for(const [names,group] of [
    [['Пако','Хави','Начо','Рауль','Хорхе','Диего','Тео','Нико'],male],
    [['Лола','Кармен','София','Пепа','Лусия','Марта','Ирене','Сара'],female]
  ]){
    for(const n of names){
      const singles=castMatch([n],0);
      assert.ok(group.includes(singles.slots[1][5]),n);
      for(const free of group)for(let pos=0;pos<4;pos++){
        const seats=group.filter(i=>i!==free).map(i=>[1,'p'+i,'Игрок','','',i]);
        seats.splice(pos,0,[0,'','Бот '+n+' 17','','',pos]);
        const g=new Match({now:0,tour:{id:'cup'},slots:seats});
        assert.equal(g.slots[pos][5],free,n);
        assert.equal(new Set(g.slots.map(s=>s[5])).size,4);
      }
    }
  }
});
test('A human named Raul keeps their chosen hero and same-group bot lineups stay distinct',()=>{
  for(const [names,group] of [[['Рауль','Начо','Пако'],male],[['Лола','Пепа','Кармен'],female]]){
    const g=castMatch(names,group[0]);
    assert.deepEqual(g.slots.map(s=>s[5]).sort(),group);
  }
  const g=new Match({now:1,slots:[[1,'a','Рауль','','',2],[0,'','Лола','','',2]]});
  assert.equal(g.slots[0][5],2);
  assert.ok(female.includes(g.slots[1][5])&&g.slots[1][5]!==2);
});

test('Equipment is validated per choice and cannot inject a numerical bonus',()=>{
  const build=cleanBuild({role:'defense',shape:'diamond',foam:'soft',pow:200,shoes:'toString'});
  assert.equal(build.shoes,'all');
  assert.equal(build.pow,undefined);
  assert.deepEqual(playerBuild({pow:1},build),{pow:1,swt:0,ctl:0,spn:0});
  assert.equal(playerBuild({},cleanBuild({shape:'round',foam:'soft'})).swt,1.5);
  assert.equal(playerBuild({},cleanBuild({shape:'diamond',foam:'hard'})).pow,1.5);
  assert.equal(playerBuild({},cleanBuild({role:'spin'})).spn,.5);
});
test('Stamina tracks equivalent time at 30 and 120 fps, and recovers at rest',()=>{
  const run=hz=>{let e=1;for(let i=0;i<hz*9;i++)e=energyStep(e,0,5.6,1/hz);return e};
  assert.ok(Math.abs(run(30)-run(120))<1e-10);
  assert.ok(energyStep(run(60),0,0,.1)>run(60));
  assert.equal(energyStep(0,8,1,1),0);assert.equal(energyStep(1,0,0,.1),1);
  assert.equal(moveScale(1),1);assert.equal(moveScale(0),.92);
  for(const shoes of ['light','grip'])assert.ok((shoeGrip({shoes})-1)*(moveScale(1,{shoes})-1)<0);
});
test('Sweet spot, planted feet and a late, tired running hit have distinct quality',()=>{
  assert.equal(shotQuality('perfect',{x:0,y:0},{energy:1},0),'perfect');
  assert.equal(shotQuality('perfect',{x:0,y:0},{energy:1},.2),'good');
  assert.equal(shotQuality('perfect',{x:.08,y:0},{energy:0,vz:6},.22),'stretch');
  assert.equal(shotQuality('stretch',{x:0,y:0},{energy:1},0),'stretch');
});
test('Classic covers the other service lane, Australian keeps the partner on one side',()=>{
  for (const i of [0,1,2,3]){
    const get=(form,point)=>formationPositions(4,i,[point,0],Array.from({length:4},()=>({build:{form}})));
    const a=get('australian',0),b=get('australian',1);
    assert.ok(a.positions[i^1][0]*b.positions[i^1][0]>0);
    for(const n of [0,1]){
      const {positions,receiver}=get('classic',n);
      assert.ok(positions[i][0]*positions[i^1][0]<0);
      assert.equal(receiver,get('australian',n).receiver);
    }
  }
});
test('The serving human changes boxes, their bot keeps its seat lane for either side and second serves',()=>{
  for(const srv of [0,1,2,3])for(const form of ['classic','australian']){
    const bot=srv^1,sign=srv<2?1:-1,lane=sign*(bot%2?-1:1);
    const slots=Array.from({length:4},(_,i)=>i===bot?[0,'bot']:[1,'p'+i,'',0,0,i,false,{form}]);
    const local=slots.map(s=>({k:s[0]?'human':'bot',build:s[7]}));
    const game=new Match({slots,now:0,diff:2});game.srv=srv;
    for(const points of [[0,0],[1,2],[3,3],[6,7]]){
      const start=formationPositions(4,srv,points,local);
      assert.equal(Math.sign(start.positions[bot][0]),lane);
      assert.equal(start.positions[bot][1],sign*3.6);
      assert.equal(start.receiver,(srv<2?2:0)+(points[0]+points[1])%2);
      game.score.p=points;
      for(const fault of [0,1]){
        game.faults=fault;game.newRally(1);
        assert.deepEqual(game.players.map(p=>[p.x,p.z]),start.positions);
        assert.equal(game.receiver,start.receiver);
      }
    }
  }
});

test('Serving across the court never sends a bot into the human recovery lane',()=>{
  for(const srv of [0,1,2,3])for(const diff of [0,1,2])for(const running of [false,true]){
    const bot=srv^1,sign=srv<2?1:-1,lane=sign*(bot%2?-1:1);
    const slots=Array.from({length:4},(_,i)=>i===bot?[0,'bot']:[1,'p'+i,'',0,0,i,false,{form:'australian'}]);
    const g=new Match({slots,now:10,diff,seed:123});
    g.srv=srv;g.score.p=srv%2?[0,0]:[1,2];g.newRally(10);
    const p=g.players[bot],human=g.players[srv];
    assert.ok(human.x*lane>2 && p.x*lane>2);
    assert.ok(g.strike(srv,{kind:'serve',st:'flat',power:.6,aim:0},10,false));
    for(let i=1;i<=38;i++){
      const now=10+i/50;
      if(running)g.input(srv,{rid:g.rid,ts:now,x:-lane*2.3,z:sign*5.2},now);
      g.tick(now);
      assert.ok(lane*p.tx>1 && lane*p.x>1,'bot stays on its half during serve');
    }
    assert.ok(running?human.x*lane<0:human.x*lane>2);
  }
});

test('The first return leaves the recovery lane open, later tactical switches still work',()=>{
  for(const srv of [0,1,2,3]){
    const team=Math.floor(srv/2),bot=srv^1,sign=1-2*team;
    const lane=sign*(bot%2?-1:1);
    const players=Array.from({length:4},()=>({x:0,z:0}));
    const server=players[srv],isBot=i=>i===bot;
    Object.assign(players[bot],{x:lane*3,z:sign*3.6});
    const g={srv,rally:2};
    for(const x of [2.3,1.1,.5,0,-1.2,-2.3]){
      server.x=lane*x;
      for(const lob of [false,true]){
        const [tx,tz]=supportPosition(bot,team,players,isBot,null,lob,variantStyle(bot),openingServer(g));
        assert.ok(tx*lane>1 && tz*sign>0);
      }
    }
    server.x=2.3*lane;
    g.rally=3;
    assert.equal(partnerLane(bot,team,server,openingServer(g)),-lane);
    assert.equal(partnerLane(bot,team,server,openingServer({srv:(srv+2)%4,rally:1})),-lane);
  }
});

test('Votes resolve each column separately, skip empty seats, use seat order for ties',()=>{
  assert.deepEqual(voteResult([null,null],3),{city:3,mod:'normal',surface:'club',count:0});
  const a={city:1,mod:'low',surface:'neon'},b={city:2,mod:'wind',surface:'roof'};
  assert.deepEqual(voteResult([b,null,a],0),{...b,count:2});
  assert.deepEqual(voteResult([a,b,{...b,mod:'low'}],2),{...b,mod:'low',count:3});
  assert.deepEqual(voteResult([{surface:'!bad',mod:0,city:-1}],2),{surface:'club',mod:'normal',city:0,count:1});
});
test('Only a mixed pair can hand off. Never intercept a designated service return',()=>{
  const g={phase:'rally',traj:{},shot:{sv:1,team:1},slots:[{k:'human'},{k:'bot'},0,0]};
  assert.equal(applyCall(g,0,'mine',0),false);
  g.shot.sv=0;assert.equal(applyCall(g,0,'mine',1),true);
  assert.deepEqual(g.traj.call,{code:'mine',slot:1});
  g.slots[1]=[1,'friend'];assert.equal(applyCall(g,0,'yours',2),false);
  g.slots[1]=[0];g.shot.team=0;assert.equal(applyCall(g,0,'mine',2),false);
});
test('Private pair cues survive a reply without overwriting hand-offs or leaking into another serve',()=>{
  const slots=[[1,'a'],[0],[1,'c'],[0]],shot={team:0,s:4};
  const g={phase:'rally',traj:{shot},shot,slots};
  assert.ok(applyCall(g,0,'net',1));
  assert.ok(applyCall(g,2,'mine',1));
  assert.ok(applyCall(g,0,'lob',1.5));
  assert.ok(applyCall(g,2,'glass',1.5));
  assert.ok(!applyCall(g,2,'unknown',2));
  assert.deepEqual(g.traj.call,{code:'mine',slot:3});
  assert.deepEqual(shot,{team:0,s:4});
  const after=(tr,s,sv=0)=>carryCalls(tr,{shot:{team:s%2,s,sv}});
  const reply=after(g.traj,5);
  assert.equal(reply.call,undefined);
  assert.equal(reply.cues[1].stance.code,'net');
  assert.equal(reply.cues[3].stance.code,'glass');
  assert.equal(reply.cues[1].lob,true);
  const next=after(reply,6);
  assert.equal(next.cues[1].lob,false);
  assert.equal(reply.cues[1].lob,true,'rewind retains the original instruction');
  assert.equal(next.cues[1].stance.code,'net');
  assert.equal(after(next,7).cues,undefined);
  assert.equal(after(g.traj,5,1).cues,undefined);
  assert.equal(after(g.traj,6).cues,undefined);
});
test('A requested lob targets the open deep corner on either side, with a safe fallback at net',()=>{
  for(const slot of [1,3])for(const direction of [1,-1]){
    const sign=slot===1?1:-1;
    const players=Array.from({length:4},()=>({x:-2*direction,z:-sign*7}));
    const base={kind:'drive',aim:.28,feet:3,fx:'fire'},tr={cues:{[slot]:{lob:true}}};
    const shot=calledLob(base,tr,slot,[2,.92,sign*4],players);
    assert.equal(shot.kind,'lob');assert.equal(shot.fx,'');
    assert.equal(Math.sign(shot.aim),direction*sign);
    assert.equal(calledLob(base,tr,slot,[2,2,sign*4],players),base);
    assert.equal(calledLob(base,tr,slot,[2,.92,sign],players),base);
    assert.equal(calledLob(base,tr,slot^1,[2,.92,sign*4],players),base);
  }
});
test('Mixed-pair support follows the first step, compresses the gap and retreats even from a net call on a lob',()=>{
  for(const slot of [0,1,2,3]){
    const team=Math.floor(slot/2),sign=1-2*team,lane=sign*(slot%2?-1:1);
    const players=Array.from({length:4},()=>({x:0,z:0}));
    const h=players[slot^1],tr={shot:{team:1-team,p:[0,1,0],kind:'drive'},events:[]};
    const read=()=>pairSupport(slot,players,tr,variantStyle(slot));
    Object.assign(h,{x:-lane*2.15,z:sign*5,vz:sign*4});
    const [stand,back]=read();
    h.vz=-sign*4;
    assert.ok(sign*(back-read()[1])>1.6);
    h.x=-lane*4.5;
    assert.ok(Math.abs(read()[0])<Math.abs(stand));
    h.x=-lane*5.4;
    assert.ok(Math.abs(read()[0])<1 && read()[0]*lane>0);
    h.x=-lane*2.3;
    tr.cues={[slot]:{stance:{code:'net'}}};
    assert.ok(read()[1]*sign<3.6);
    tr.shot.kind='lob';
    assert.ok(read()[1]*sign>7.7);
    tr.shot.kind='drive';tr.cues[slot].stance.code='glass';
    assert.ok(read()[1]*sign>7.7);
  }
});
function mixedDefense(aim,humanX,botX){
  const g=new Match({slots:[[1,'a'],[0,'','Рауль'],[1,'c'],[1,'d']],now:10,diff:2,seed:1});
  const shot={...makeShot({kind:'drive',team:1,p:[0,1.1,-6],aim,power:.65,q:'perfect',rnd:()=>.5}),t0:10,s:2,by:2};
  Object.assign(g,{rally:3,seq:2,phase:'rally',traj:computeTraj(shot),shot});
  [[humanX,5.8],[botX,5.8],[-2,-3],[2,-7]].forEach(([x,z],i)=>Object.assign(g.players[i],{x,z,tx:x,tz:z}));
  g.planBots(10);
  return g;
}
test('A teammate outside the glass needs the door, otherwise the same return stays theirs',()=>{
  assert.equal(mixedDefense(-.65,5.45,.75).plan?.slot,1);
  assert.equal(mixedDefense(-.65,3.8,.75).plan,null);
});
test('A live Pro partner honours the hand-off and lobs, publishing only the resulting shot',()=>{
  const g=mixedDefense(.5,2.2,-2.3);
  assert.equal(g.plan?.slot,1);
  assert.ok(applyCall(g,0,'mine',10));assert.equal(g.plan,null);
  assert.ok(applyCall(g,0,'yours',10.02));assert.equal(g.plan?.slot,1);
  assert.ok(applyCall(g,0,'lob',10.04));
  assert.equal(JSON.stringify(g.snapshot(10.04)).includes('cues'),false);
  for(let i=1;i<=100 && g.seq===2;i++)g.tick(10+i/50);
  assert.equal(g.shot.by,1);assert.equal(g.shot.kind,'lob');
  assert.equal(g.traj.call,undefined);assert.equal(g.traj.cues,undefined);
  assert.equal(g.traj.outcome.winner,0);
});
test('Chemistry counts a shared exchange once, never across rallies or during warmup',()=>{
  const g={mode:'2v2',rid:1,phase:'rally',shot:{s:1,by:0,p:[-1,1,2]}};
  const players=[{x:-2,z:5,vz:2},{x:2,z:5,vz:3}];
  const c=new Chemistry();c.tick(g,players,0,.1);
  g.shot={...g.shot,s:3,by:1};for(let i=0;i<5;i++)c.tick(g,players,0,.1);
  assert.equal(c.shared,1);assert.equal(c.result(),100);
  g.rid++;g.shot={...g.shot,s:4,by:0};c.tick(g,players,0,.1);assert.equal(c.shared,1);
  const old=c.meter;g.warmup=true;c.tick(g,players,0,.1);assert.equal(old,c.meter);
  assert.equal(pairShape(players[0],{x:-2,z:9,vz:-4}).quality,0);
});
test('Arcade spin requires fire and does not change a serve',()=>{
  const build={role:'spin'};
  assert.deepEqual(arcadeSkill(build,'fire',-.4,'drive'),{fx:'',spin:-5});
  assert.equal(arcadeSkill(build,'',1,'drive').spin,1);
  assert.equal(arcadeSkill(build,'fire',1,'serve').spin,1);
});
test('Defensive burst costs a full charge and expires, competitive matches reject it',()=>{
  for(const ranked of [true,false]){
    const g=new Match({id:'m',ranked,slots:['a','b','c','d'].map(x=>[1,x,x,0,0,0,false,{role:'defense'}]),now:10});
    g.phase='rally';g.shot={team:1};g.seq=4;g.charge[0]=1;
    const run=(s,t)=>g.input(0,{rid:g.rid,ts:t,dive:s},t);
    run(3,10);assert.equal(g.charge[0],1);
    run(4,10.05);assert.equal(g.charge[0],Number(ranked));
    run(4,10.14);
    if(!ranked)assert.ok(Math.abs(g.players[0].diveUntil-10.35)<1e-8);
    else assert.equal(g.players[0].diveUntil,undefined);
  }
});
test('Duo rating follows both identities across seat changes and ignores repeat settlement',()=>{
  const m=new Map(),store={get:(k,id)=>k==='user'?{name:id}:m.get(id),put:(k,id,data)=>m.set(id,data),all:()=>[...m.values()]};
  const g={id:'f',ranked:true,size:2,entries:['A','B','C','D'].map(uid=>({uid})),winner:0};
  settlePairs(store,g);settlePairs(store,g);
  const read=id=>pairStandings(store,{id})[0];
  assert.deepEqual(read('B'),{partner:'A',rating:1012,played:1,wins:1});
  assert.equal(read('C').rating,988);
  g.entries.reverse();g.id='g';settlePairs(store,g);assert.equal(m.size,2);assert.equal(read('B').played,2);
  assert.equal(read('C').rating+read('B').rating,2000);
  g.ranked=false;g.id='h';settlePairs(store,g);assert.equal(read('B').played,2);
});
