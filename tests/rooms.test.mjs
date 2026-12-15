import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import WS from 'ws';
import { createRoomClient } from '../public/js/netroom.js';
import { computeTraj, makeShot, posAt } from '../public/js/physics.js';
import { Match } from '../lib/match.mjs';

async function until(fn, label, timeout=6000) {
  const end=Date.now()+timeout;
  while(!fn()) {
    if(Date.now()>end)assert.fail('Timeout: '+label);
    await sleep(20);
  }
}

test('a late doubles correction cannot refund the other team’s active dive',()=>{
  const slots=[0,1,2,3].map(i=>[1,'p'+i,'P'+i,'start','',i,false,{role:'defense'}]);
  const g=new Match({slots,room:'pf-dive',now:12,diff:2,seed:42});
  g.shot={t0:12,kind:'drive',s:1,p:[0,1.35,5],v:[0,2.1,-13],team:0,by:0};
  g.traj=computeTraj(g.shot);g.phase='rally';g.seq=g.rally=1;g.at=12;
  for(const [i,t,x] of [[2,12.5,-.45],[3,12.54,.45]]){
    const z=posAt(g.traj,t,[])[2]-.35;
    Object.assign(g.players[i],{x,tx:x,z,tz:z});
  }
  g.charge[0]=1;
  for(let i=1;i<=29;i++)g.tick(12+i*.02);
  const hit=(slot,ts,now)=>g.input(slot,{rid:1,ts,hit:{s:2,t0:ts,kind:'drive',aim:.4,power:.8}},now,now-ts);
  assert.ok(hit(3,12.54,12.58));
  g.input(0,{rid:1,ts:12.59,dive:2,x:0,z:5},12.59);
  assert.equal(g.charge[0],0);
  assert.ok(hit(2,12.5,12.62));
  assert.equal(g.shot.by,2);
  assert.equal(g.charge[0],0);
  g.tick(12.64);
  const speed=()=>Math.hypot(g.players[0].vx,g.players[0].vz);
  assert.ok(speed()>7);
  g.seq++;
  g.tick(12.66);
  assert.ok(speed()<6.3);
});

test('isolated HTTP release and WebSocket room under two-way latency', {timeout:45000}, async t=>{
  const temp=mkdtempSync(join(tmpdir(),'fuego-'));
  const listener=createServer();
  listener.listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port=listener.address().port;
  await new Promise(resolve=>listener.close(resolve));
  const fixtureKey=randomBytes(12).toString('hex').toUpperCase();
  const child=spawn(process.execPath,['server.js'],{windowsHide:true,env:{
    ...process.env,OWNER_KEY_SHA256:createHash('sha256').update('pf-owner:'+fixtureKey).digest('hex'),PORT:String(port),PF_BIND:'127.0.0.1',DATABASE_URL:'',DATA_FILE:join(temp,'local.json'),
    RENDER_EXTERNAL_URL:'',TELEGRAM_BOT_TOKEN:'',NETSIM_DELAY_MS:'35',NETSIM_JITTER_MS:'45',
    NETSIM_UP_MS:'25',NETSIM_UP_JITTER_MS:'35'
  }});
  const clients=[], sockets=[];
  t.after(async()=>{
    for(const c of clients)c.dispose();
    if(child.exitCode===null){const exit=once(child,'exit');child.kill();await exit;}
    rmSync(temp,{recursive:true,force:true});
  });
  let ready=false;
  child.stdout.on('data',data=>{if(data.toString().includes('Padel Fuego on'))ready=true});
  await until(()=>ready,'server start');
  const url='http://127.0.0.1:'+port;
  await t.test('manifest contains both native backends and all tour assets',async()=>{
    assert.equal(await (await fetch(url+'/healthz')).text(),'ok');
    const m=await (await fetch(url+'/asset-manifest.json')).json();
    assert.equal(Object.keys(m.files).filter(f=>f.startsWith('/assets/heroes/')).length,8);
    assert.ok(!Object.keys(m.files).some(f=>/\/models\/(studio\/)?head\d+\.glb$/.test(f)));
    for(const f of ['models/alba.glb','models/tiago.glb','heroes/h15.webp','heroes/h16.webp'])assert.ok(!m.files['/assets/'+f],f);
    for(const f of ['js/news.js','changelog.json','js/engine/native/webgl.js','js/engine/native/webgpu.js','js/engine/core/index.js','js/engine/core/glb.js','js/engine/core/motion.js','js/vendor/meshopt.js',
      'tour.css','assets/models/cap.glb','assets/models/athletes.webp',
      'js/engine/athletes.js','js/engine/native/athlete-light.js',
      'js/engine/matchbook.js','js/engine/review-ui.js','js/engine/court-read.js',
      ...Array.from({length:8},(_,i)=>'assets/heroes/h'+(i+1)+'.webp'),
      ...['miami','barcelona','dubai','cover'].map(n=>'assets/tour/'+n+'.webp')]){
      const asset=m.files['/'+f];
      assert.ok(asset,f);
      const response=await fetch(url+'/'+f+'?pfu='+asset.h);
      assert.equal(response.status,200,f);
      assert.equal((await response.arrayBuffer()).byteLength,asset.s,f);
    }
    assert.equal((await fetch(url+'/assets/tour/latin.woff2')).headers.get('content-type'),'font/woff2');
  });


  await t.test('PWA shell, icon sizes, worker and release assets',async()=>{
    const app=await fetch(url+'/manifest.webmanifest');
    assert.match(app.headers.get('content-type'),/manifest/);
    const config=await app.json();
    assert.equal(config.start_url,'/');assert.equal(config.display,'fullscreen');
    for(const icon of config.icons){
      const response=await fetch(url+'/'+icon.src);
      const data=Buffer.from(await response.arrayBuffer());
      assert.equal(data.readUInt32BE(16)+'x'+data.readUInt32BE(20),icon.sizes);
    }
    const sw=await fetch(url+'/sw.js');
    assert.equal(sw.status,200);assert.match(await sw.text(),/caches\.open/);
    const release=await (await fetch(url+'/asset-manifest.json')).json();
    assert.equal(release.label,'6.1.16');
    for(const [file,asset] of Object.entries(release.files)){
      const response=await fetch(url+file+'?pfu='+asset.h);
      assert.equal(response.status,200,file);
      assert.equal((await response.arrayBuffer()).byteLength,asset.s,file);
    }
  });
  const post=async(path,data)=>{
    const res=await fetch(url+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const body=await res.json();
    assert.ok(!body.err, path+' '+body.err);
    return body;
  };
  const {tok}=await post('name',{name:'TestDirector',okey:fixtureKey});
  for(const fmt of ['americano','mexicano'])await t.test(fmt+' two rounds with results and standings',async()=>{
    const initial=await post('t',{tok,name:'World Tour',fmt,pts:21,rounds:2,join:true});
    const path='t/'+initial.t.id+'/';
    for(let i=0;i<3;i++)await post(path+'add',{tok});
    let {t:tour}=await post(path+'start',{tok});
    assert.equal(tour.st,'live');
    for(let r=0;r<2;r++){
      await post(path+'live',{tok,r,m:0,a:6,b:5});
      tour=(await post(path+'result',{tok,r,m:0,a:12,b:9})).t;
    }
    assert.equal(tour.st,'done');
    assert.equal(tour.table.length,4);
    assert.equal(tour.R.length,2);
  });
  globalThis.window={};
  globalThis.document=new EventTarget();
  globalThis.WebSocket=class extends WS {constructor(url){super(url);sockets.push(this)}};
  const socketUrl=url.replace('http','ws')+'/ws';
  for(let i=0;i<4;i++)clients.push(createRoomClient(socketUrl));
  const rooms=await Promise.all(clients.map(c=>c.join('pf-match')));
  const me=r=>r.peers().find(p=>p.isMe)?.peer;
  const ids=rooms.map(me);
  const host=r=>r.peers().find(p=>p.peer===ids[0])?.presence.h;
  assert.equal(new Set(ids).size,4);
  await Promise.all(rooms.map((r,i)=>r.presence({c:{n:'Player'+i,h:7+i}},true)));
  await until(()=>rooms.every(r=>r.peers().length===4)&&clients.every(c=>c.clockReady()),'all players and clocks');
  const seen=[];
  rooms[1].onPeers(ch=>seen.push(...ch.left.map(p=>p.peer)));
  const shot={...makeShot({kind:'serve',stype:'kick',p:[2,0.74,7.3],team:0,rnd:()=>0.48}),s:1,t0:clients[0].serverNow()};
  const snapshot=(frame,score)=>({h:{v:1,frame,sl:ids,city:2,sc:[score,0],shot}});
  await t.test('four seats, clocks and deterministic trajectory over real sockets',async()=>{
    assert.ok(clients.every(c=>c.rtt()>=45 && c.rtt()<1500));
    const clocks=clients.map(c=>c.serverNow());
    assert.ok(Math.max(...clocks)-Math.min(...clocks)<0.2);
    for(let i=0;i<20;i++){await rooms[0].presence(snapshot(i,0));await sleep(12);}
    await until(()=>rooms.slice(1).every(r=>host(r)?.frame===19),'all guests see newest snapshot');
    for(const room of rooms.slice(1)){
      assert.deepEqual(computeTraj(host(room).shot).P,computeTraj(shot).P);
      assert.deepEqual(host(room).sl,ids);
    }
  });
  await t.test('guest resumes its original seat and gets the score missed offline',async()=>{
    sockets[3].terminate();
    await until(()=>!rooms[3].connected(),'guest offline');
    await rooms[0].presence(snapshot(20,15),true);
    await until(()=>rooms[3].connected() && host(rooms[3])?.frame===20,'guest resync');
    assert.deepEqual(host(rooms[3]).sc,[15,0]);
    assert.deepEqual(rooms.map(me),ids);
    assert.deepEqual(seen,[]);
  });
  await t.test('host resumes the same room and publishes the latest offline state',async()=>{
    sockets[0].terminate();
    await until(()=>!rooms[0].connected(),'host offline');
    await rooms[0].presence(snapshot(21,30),true);
    await until(()=>rooms.slice(1).every(r=>host(r)?.frame===21),'host resync');
    assert.deepEqual(rooms.map(me),ids);
    assert.deepEqual(seen,[]);
  });
  await t.test('leaving during a disconnect releases the seat immediately upon resume',async()=>{
    sockets[2].terminate();
    await until(()=>!rooms[2].connected(),'player offline');
    await rooms[2].leave();
    // Independent downstream delays mean the observer can hear before the host.
    await until(()=>seen.includes(ids[2]) && [0,1,3].every(i => rooms[i].peers().length===3), 'leave relayed to all remaining peers');
    assert.equal(rooms[0].peers().length,3);
    clients[2].dispose();
    await assert.rejects(clients[2].join('pf-match'),e=>e.code==='closed');
  });

  const states=[],errors=[],users=[],group=[],connections=[],calls=[];
  for(let i=0;i<4;i++){
    const c=createRoomClient(socketUrl);
    group.push(c);clients.push(c);connections.push(sockets.at(-1));
    c.onArena((packet,peer)=>{
      if(packet.op==='state')states[i]={...packet,peer};
      if(packet.op==='error')errors.push(packet.reason);
      if(packet.op==='call')calls.push({to:i,...packet});
    });
    users.push((await post('name',{name:'Racer'+i})).tok);
  }
  await until(()=>group.every(c=>c.clockReady()),'league clocks');
  await t.test('ranked pair, delayed serve, resync, forfeit and persisted standings',async()=>{
    for(const i of [0,1])group[i].arena('find',{mode:'1v1',token:users[i]});
    await until(()=>states[0]?.ranked&&states[1]?.ranked,'1v1 pair');
    const {id,h}=states[0];
    assert.equal(id,states[1].id);assert.equal(h.pts,11);
    group[0].arena('call',{id,rid:h.rid,code:'mine'});
    group[2].arena('find',{mode:'1v1',token:users[0]});
    await until(()=>errors.length,'duplicate profile rejected');
    const first=states.findIndex(s=>s.peer===h.sl[0][1]);
    await until(()=>group[first].serverNow()>h.pa,'serve time');
    assert.deepEqual(calls,[],'no teammate calls in singles');
    const ts=group[first].serverNow();
    const input={id,ts,rid:h.rid,hit:{s:1,t0:ts,kind:'serve',power:0.45,aim:0},sc:[20,20]};
    group[first].arena('input',input);group[first].arena('input',input);
    await until(()=>states[0].h.seq===1&&states[1].h.seq===1,'both see same shot');
    assert.deepEqual(states[0].h.shot,states[1].h.shot);assert.equal(states[0].h.sc[0],0);
    const before=states[0];
    connections[0].terminate();
    await until(()=>!group[0].connected(),'league drop');
    await until(()=>group[0].connected()&&states[0].h.frame>before.h.frame+5,'league resume');
    assert.equal(states[0].peer,before.peer);assert.equal(states[0].id,id);
    group[0].arena('leave');
    await until(()=>states[1].h.ph==='over','forfeit');
    const board=await (await fetch(url+'/api/ladder',{headers:{'x-pf-tok':users[1]}})).json();
    assert.equal(board.self.rating,1016);assert.equal(board.self.wins,1);
    assert.equal(board.top[1].rating,984);assert.ok(!('id' in board.top[0]));
    group[1].arena('leave');await sleep(200);
  });
  await t.test('four ranked players get one server match and both teams',async()=>{
    group.forEach((c,i)=>c.arena('find',{mode:'2v2',token:users[i]}));
    await until(()=>group.every((c,i)=>states[i]?.h.mode==='2v2'),'ranked 2v2');
    assert.equal(new Set(states.map(s=>s.id)).size,1);assert.equal(states[0].h.sl.length,4);
    group.forEach(c=>c.arena('leave'));await sleep(200);
  });

  await t.test('ranked duo codes reserve a team until both friends are present',async()=>{
    const find=(i,duo)=>group[i].arena('find',{mode:'2v2',token:users[i],duo,build:{role:'spin'},rules:{mod:'turbo'}});
    const previous=states[0].id, rejected=errors.length;
    find(0,'wrong!');
    await until(()=>errors.length>rejected,'invalid duo code');
    find(0,'PF23AZ');find(1,'');find(2,'');find(3,'WAIT88');
    await sleep(350);
    assert.ok(states.every(s=>s.id===previous),'unpaired codes cannot become opponents or solos');
    group[3].arena('cancel');
    find(3,'pf23az');
    await until(()=>states.every(s=>s.ranked && s.id!==previous),'duo vs solos');
    const {h}=states[0];
    const at=i=>h.sl.findIndex(s=>s[1]===states[i].peer);
    assert.equal(at(0)^1,at(3));
    assert.equal(at(1)^1,at(2));
    assert.ok(h.competitive && !h.warmup && h.rules===null);
    assert.ok(h.sl.every(s=>s.length<=7));
    assert.ok(!JSON.stringify(h).toUpperCase().includes('PF23AZ'));
    group.forEach(c=>c.arena('leave'));await sleep(250);
    const board=await (await fetch(url+'/api/ladder',{headers:{'x-pf-tok':users[0]}})).json();
    assert.ok(board.pairs.some(p=>p.partner==='Racer3' && p.played>=1));
  });

  await t.test('private tactical calls stay within each doubles pair over real sockets',async()=>{
    const party=[];
    for(const c of group)party.push(await c.join('pf-ping'));
    await until(()=>party.every(r=>r.peers().length===4),'call room');
    const rules={surface:'beach',mod:'low'};
    group[0].arena('start',{room:'pf-ping',warmup:true,rules:{...rules,netScale:0},
      sl:party.map((r,i)=>[1,me(r),'Pair'+i,'start','',i,false,{shape:'diamond',role:'forged'}])});
    await until(()=>states.every(s=>s.h.code==='PING'),'call match');
    const {id,h:{rid}}=states[0];
    assert.ok(states.every(s=>s.h.warmup && !s.h.competitive));
    assert.deepEqual(states[0].h.rules,rules);
    assert.equal(states[0].h.sl[0][7].shape,'diamond');
    assert.equal(states[0].h.sl[0][7].role,'balance');
    group[1].arena('begin',{id});
    const spectator=clients[1];
    let watching=false,watchId;
    const unsub=spectator.onArena(m=>{
      if(m.id===id && m.spectator)watching=true;
      if(m.spectator)watchId=m.id;
      if(m.op==='call')calls.push({to:'spectator',...m});
    });
    spectator.arena('watch',{code:'PING'});
    await until(()=>watching,'spectator joined doubles');
    const call=(i,code,extra={})=>group[i].arena('call',{id,rid,code,...extra});
    const expected=(from,code)=>({t:'arena',op:'call',id,rid,code,from,to:from^1});
    spectator.arena('call',{id,rid,code:'mine',from:0});
    call(0,'mine',{id:'another match'});
    call(0,'lob',{rid:rid+1});
    call(0,'custom text');
    call(0,['mine']);
    const codes=['mine','yours','net','glass'];
    codes.forEach((code,i)=>{
      call(i,code,{from:i^1,to:2,text:'discard'});
      call(i,'lob',{ts:1e12});
    });
    await until(()=>calls.length>=4,'both pairs receive their calls');
    await sleep(1250);
    assert.deepEqual(calls.sort((a,b)=>a.from-b.from),codes.map((code,i)=>expected(i,code)));
    await until(()=>group[0].serverNow()>states[0].h.pa,'ready to serve');
    const ts=group[0].serverNow();
    group[0].arena('input',{id,rid,ts,hit:{s:1,t0:ts,kind:'serve',power:.6,aim:0}});
    await until(()=>states[0].h.ph==='rally','rally begins');
    call(0,'lob');
    await until(()=>calls.length>=5,'cooldown expired');
    assert.deepEqual(calls[4],expected(0,'lob'));
    await until(()=>states[0].h.ph==='point','point pause');
    call(2,'glass');
    await sleep(250);
    assert.equal(calls.length,5,'pause rejects stale calls');
    await until(()=>states.every(s=>s.h.rid>rid),'warm-up rotates servers');
    assert.equal(states[0].id,id,'only the captain starts play');
    assert.equal(states[0].h.srv,1);
    assert.deepEqual(states[0].h.sc,[0,0,0,0,0]);
    group[0].arena('begin',{id});
    await until(()=>states.every(s=>s.id!==id && !s.h.warmup),'fresh scored match');
    assert.ok(states.every(s=>s.h.rid===1 && s.h.seq===0 && s.h.srv===0));
    assert.deepEqual(states[0].h.rules,rules);
    assert.equal(states[0].h.sl[0][7].shape,'diamond');
    await until(()=>watchId===states[0].id,'spectator sees new match');
    unsub();spectator.arena('leave');
    group.forEach(c=>c.arena('leave'));
    await Promise.all(party.map(r=>r.leave()));
    await sleep(200);
  });

  await t.test('moving the host keeps captaincy, guests own their votes and the first seat breaks a tie',async()=>{
    const party=[];
    for(const c of group)party.push(await c.join('pf-vote'));
    const first={city:3,mod:'wind',surface:'forest'},second={city:1,mod:'low',surface:'beach'};
    const host=me(party[0]),guest=me(party[1]);
    await Promise.all(party.slice(1).map((r,i)=>r.presence({c:{
      vote:i===2?second:first,build:{shoes:i===0?'light':'grip'},n:i===0?'Guest':null,h:6,cap:true
    }},true)));
    await until(()=>party[0].peers().filter(p=>p.presence.c?.vote).length===3,'votes have reached host');
    const sl=[1,2,3,0].map(i=>[1,me(party[i]),'Player'+i,'start','',i,false,{shoes:'all'}]);
    group[0].arena('start',{room:'pf-vote',sl,city:0,rules:second,vote:second,warmup:true});
    await until(()=>states.every(s=>s.h.code==='VOTE'),'tied ballot');
    const {id,h}=states[0];
    assert.equal(h.captain,host);
    assert.equal(h.city,first.city);
    assert.deepEqual(h.rules,{mod:first.mod,surface:first.surface});
    assert.equal(h.sl[0][7].shoes,'light');
    assert.equal(h.sl[0][2],'Guest');
    assert.equal(h.sl[0][5],6);
    assert.equal(h.sl[0][6],true);
    group[1].arena('begin',{id});
    group[0].arena('begin',{id:'stale'});
    group[0].arena('begin');
    await sleep(250);
    assert.ok(states.every(s=>s.h.warmup && s.id===id));
    group[0].arena('begin',{id});
    await until(()=>states.every(s=>!s.h.warmup && s.previousId===id),'only host begins');
    assert.ok(states.every(s=>s.h.captain===host && s.h.city===3 && s.h.rules.mod==='wind'));
    group[0].arena('leave');
    await until(()=>states.slice(1).every(s=>s.h.captain===guest),'captaincy transfers on leave');
    group.slice(1).forEach(c=>c.arena('leave'));
    await Promise.all(party.map(r=>r.leave()));
    await sleep(200);
  });

  await t.test('warm-up admits late friends between balls and closes admissions for the scored match',async()=>{
    const room='pf-late',host=await group[0].join(room),captain=me(host);
    const partner=await group[2].join(room);
    const sl=[[1,captain,'Captain','start','',5],[0,'','Рауль'],[1,me(partner),'Receiver'],[0,'','Пепа']];
    const rules={surface:'beach',mod:'wind'};
    group[0].arena('start',{room,sl,city:2,rules,warmup:true});
    await until(()=>states[0].h.code==='LATE','warm-up started');
    const {id,h}=states[0],{rid,pa}=h;
    const admission=[];
    const off=group[1].onArena(p=>{if(p.op==='admission')admission.push(p)});
    const request=(i,n)=>group[i].arena('joinWarmup',{room,n,h:6,r:'start',cap:true,build:{shape:'diamond'},city:0,rules:{mod:'turbo'}});
    request(1,'Outsider');
    await until(()=>admission.at(-1)?.reason,'missing room membership rejected');
    const guest=await group[1].join(room);
    for(let i=0;i<10;i++){
      const name='Late'+i;
      request(1,name);
      await until(()=>states[0].h.sl[1][2]===name && states[1].id===id && states[1].h.sl[1][2]===name,'seat '+i);
      const s=states[1].h;
      assert.equal(s.sl[1][1],me(guest));
      assert.equal(s.sl[1][5],6);
      assert.equal(s.sl[1][6],true);
      assert.equal(s.sl[1][7].shape,'diamond');
      assert.equal(s.pa,pa);
      assert.equal(s.rid,rid);
      assert.equal(s.srv,0);
      assert.equal(s.seq,0);
      assert.equal(s.city,2);
      assert.deepEqual(s.rules,rules);
      group[1].arena('leave');
      await until(()=>!states[0].h.sl[1][0],'seat released');
    }
    // Let the human receiver miss the ball so the next serve is deterministic.
    await until(()=>group[0].serverNow()>pa,'ready after intro');
    const ts=group[0].serverNow();
    group[0].arena('input',{id,rid,ts,hit:{s:1,t0:ts,kind:'serve',power:.6,aim:0}});
    await until(()=>states[0].h.ph==='rally','ball in play');
    request(1,'Friend');
    await until(()=>states[1].spectator && states[1].nextSeat===1,'live view before handoff');
    assert.equal(states[1].h.sl[1][0],0);
    group[1].arena('begin',{id});
    await until(()=>states[1].h.rid===rid+1 && !states[1].spectator,'friend seated on next serve');
    assert.equal(states[1].id,id);
    assert.equal(states[1].h.srv,1);
    assert.equal(states[1].h.sl[1][2],'Friend');
    assert.deepEqual(states[1].h.sc,[0,0,0,0,0]);
    // The last place stays reserved through a concurrent join. Cancelling
    // frees it immediately, even if the captain starts before the next serve.
    const fourth=await group[3].join(room),standIn=clients[1],fifth=await standIn.join(room);
    let full,late;
    const watch=standIn.onArena(p=>{
      if(p.op==='admission')full=p.reason;
      if(p.op==='state')late=p;
    });
    const serve=group[1].serverNow();
    group[1].arena('input',{id,rid:rid+1,ts:serve,hit:{s:2,t0:serve,kind:'serve',power:.6,aim:0}});
    await until(()=>states[0].h.ph==='rally','late friend can serve');
    request(3,'Reserve');
    await until(()=>states[3].nextSeat===3,'last seat reserved');
    standIn.arena('joinWarmup',{room,n:'Newcomer',h:0});
    await until(()=>full,'overbooking blocked');
    await fourth.leave();
    await until(()=>!states[0].viewers,'reservation cancelled');
    standIn.arena('joinWarmup',{room,n:'Newcomer',h:0});
    await until(()=>late?.nextSeat===3,'new reservation');
    group[0].arena('begin',{id});
    await until(()=>states[1].previousId===id && !states[1].h.warmup,'friend starts match');
    await until(()=>late.previousId===id && !late.spectator,'reserved guest starts match');
    assert.equal(late.h.sl[3][1],me(fifth));
    assert.equal(late.h.sl[3][2],'Newcomer');
    assert.equal(late.viewers,0);
    watch();standIn.arena('leave');await fifth.leave();
    assert.deepEqual(states[1].h.rules,rules);
    assert.equal(states[1].h.sl[1][1],me(guest));
    group[1].arena('leave');
    await until(()=>states[0].previousId===id && !states[0].h.sl[1][0],'vacant place in live match');
    const seen=admission.length;
    request(1,'Too late');
    await until(()=>admission.length>seen && admission.at(-1).reason,'scored match closed');
    off();
    for(const i of [0,2])group[i].arena('leave');
    await Promise.all([host.leave(),guest.leave(),partner.leave()]);
    await sleep(180);
  });

  await t.test('server binds tournament seats to accounts and blocks client score submission',async()=>{
    const initial=await post('t',{tok,name:'Live Cup',fmt:'mexicano',pts:11,rounds:2,join:false});
    const id=initial.t.id,path='t/'+id+'/';
    for(const token of users)await post(path+'join',{tok:token});
    await post(path+'start',{tok});
    const before=errors.length;
    const match={id,r:0,m:0};
    group[2].arena('tournament',{...match,token:tok});
    await until(()=>errors.length>before,'non participant refused');
    group[2].arena('tournament',{...match,token:users[2]});
    await until(()=>states[2].tour?.id===id,'server tournament launched');
    const beforeJoin=states[2].h.sl;
    const occupied=beforeJoin.find(s=>s[2]==='Racer0')[5];
    group[3].arena('tournament',{...match,token:users[3],hero:occupied});
    await until(()=>states[3].id===states[2].id && states[2].h.sl.filter(s=>s[0]).length===2,'second seat joined');
    const afterJoin=states[2].h.sl;
    assert.equal(afterJoin.find(s=>s[2]==='Racer3')[5],occupied);
    assert.equal(new Set(afterJoin.map(s=>s[5])).size,4);
    assert.equal(afterJoin.find(s=>s[2]==='Racer1')[5],beforeJoin.find(s=>s[2]==='Racer1')[5]);
    assert.deepEqual(states[3].h.sl,afterJoin);
    assert.equal(states[2].h.pts,11);
    for(const action of ['live','result']){
      const res=await fetch(url+'/api/'+path+action,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({tok:users[2],r:0,m:0,a:11,b:0})});
      assert.equal(res.status,403);
    }
    const current=(await (await fetch(url+'/api/t/'+id)).json()).t.R[0].m[0];
    assert.equal(current.sa,null);
    assert.deepEqual([current.live.a,current.live.b],[0,0]);
    group[2].arena('leave');group[3].arena('leave');await sleep(250);
  });
  await t.test('two friends against two Pro bots, independent of the host solo setting',async()=>{
    const r=await group[0].join('pf-duo2'),s=await group[1].join('pf-duo2');
    await until(()=>r.peers().length===2,'party');
    const sl=[[1,me(r),'Orange'],[1,me(s),'Blue'],[0,'','Bot A'],[0,'','Bot B']];
    group[0].arena('start',{sl,room:r.name,city:0,len:2,diff:0});
    await until(()=>states.slice(0,2).every(m=>m.h.code==='DUO2'),'friendly 2v2');
    const id=states[0].id;
    for(const i of [0,1]){
      assert.equal(states[i].h.diff,2);
      assert.deepEqual(states[i].h.sl.map(slot=>slot[0]),[1,1,0,0]);
      assert.equal(states[i].id,id);
    }
    const ts=group[0].serverNow();
    group[0].arena('input',{id,ts,rid:1,hit:{s:1,t0:ts,kind:'serve',st:'slice',aim:0,power:.8,wide:2.5,depth:5}});
    await until(()=>states[0].h.seq===2 && states[1].h.seq===2,'both friends see the return');
    const reply=states[0].h.shot;
    assert.equal(reply.by,2);
    assert.ok(reply.contact && reply.v[2]>0);
    assert.deepEqual(reply,states[1].h.shot);
    group[0].arena('leave');group[1].arena('leave');
    await r.leave();await s.leave();await sleep(200);
  });
  await t.test('friendly match stays alive after the captain exits',async()=>{
    const r=await group[0].join('pf-pro1'),s=await group[1].join('pf-pro1');
    await until(()=>r.peers().length===2,'party');
    const sl=[[1,me(r),'Orange'],[1,me(s),'Blue']];
    group[0].arena('start',{sl,room:r.name,city:3,len:2,diff:1});
    await until(()=>states[0].h.code==='PRO1' && states[1].h.code==='PRO1','friendly start');
    const id=states[1].id;
    group[2].arena('watch',{code:'PRO1'});
    await until(()=>states[2].spectator && states[1].viewers===1,'spectator joined');
    assert.equal(states[2].id,id);
    const ts=group[2].serverNow();
    group[2].arena('input',{id,ts,rid:1,hit:{s:1,t0:ts,kind:'serve',power:1}});
    await sleep(220);
    assert.equal(states[0].h.seq,0);
    group[2].arena('leave');
    await until(()=>!states[1].viewers,'spectator left');
    // Simulate a reload with an entirely new client and no in-memory key.
    const storage=new Map();
    globalThis.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>{if(JSON.parse(v).peer===states[3].peer)storage.set(k,v)},removeItem:k=>storage.delete(k)};
    const perf=globalThis.performance;
    try{
      group[3].arena('watch',{code:'PRO1'});
      await until(()=>states[3].spectator && JSON.parse(storage.get('pf.arena.resume')||'{}').peer===states[3].peer,'ticket saved');
      const old=states[3].peer;
      group[3].dispose();
      globalThis.performance={timeOrigin:perf.timeOrigin,now:()=>perf.now(),getEntriesByType:()=>[{type:'reload'}]};
      const other=createRoomClient(socketUrl);clients.push(other);
      let restored;
      other.onArena((m,peer)=>{if(m.restored)restored={id:m.id,peer,spectator:m.spectator}});
      await until(()=>restored,'restore after reload');
      assert.deepEqual(restored,{id,peer:old,spectator:true});
      other.arena('leave');
      assert.equal(storage.size,0);
    }finally{
      globalThis.performance=perf;
      delete globalThis.sessionStorage;
    }
    await r.leave();
    await until(()=>!states[1].h.sl[0][0] && states[1].h.seq>0,'bot takes over');
    assert.equal(states[1].id,id);assert.equal(states[1].h.city,3);
    assert.equal(states[1].h.diff,2);
  });
});

import {shouldWelcome} from '../public/js/news.js';
import {readFileSync} from 'node:fs';

test('release reader offers a feature once on a normal visit and leaves invites and games alone',()=>{
  const entry={id:'feature',welcome:true};
  const menu={menu:true,playing:false,invite:false};
  for(const seen of ['', 'older'])assert.equal(shouldWelcome(entry,seen,menu),true);
  assert.equal(shouldWelcome(entry,entry.id,menu),false);
  for(const state of [{menu:false},{invite:true},{playing:true}])
    assert.equal(shouldWelcome(entry,'older',{...menu,...state}),false);
  assert.equal(shouldWelcome({...entry,welcome:false},'',menu),false);
  assert.equal(shouldWelcome(null,'',menu),false);
});

test('installed notes include a complete engine issue, installer highlights and all earlier releases',()=>{
  const log=JSON.parse(readFileSync('public/changelog.json','utf8'));
  const entry=log.find(e=>e.id==='2026-12-12-fuego-engine');
  assert.equal(log[0].v,JSON.parse(readFileSync('package.json','utf8')).version);
  assert.equal(new Set(log.map(e=>e.id)).size,log.length);
  assert.match(entry.title,/Fuego Engine/);
  assert.ok(entry.welcome && entry.added.length>0 && entry.added.length<=5);
  assert.equal(entry.sections.length,10);
  assert.equal(entry.sections.flatMap(s=>s.items).length,40);
  assert.ok(log.length-log.indexOf(entry)-1>=53);
  assert.ok(log.some(e=>e.id==='2026-11-30-a'));
});
