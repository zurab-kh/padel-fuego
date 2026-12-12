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
import { computeTraj, makeShot } from '../public/js/physics.js';

async function until(fn, label, timeout=6000) {
  const end=Date.now()+timeout;
  while(!fn()) {
    if(Date.now()>end)assert.fail('Timeout: '+label);
    await sleep(20);
  }
}

test('isolated HTTP release and WebSocket room under two-way latency', {timeout:30000}, async t=>{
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
    for(const f of ['js/engine/native/webgl.js','js/engine/native/webgpu.js','js/vendor/geometry.js',
      'tour.css','assets/models/head0.glb','assets/models/head1.glb','assets/models/head2.glb','assets/models/cap.glb',
      ...['miami','barcelona','dubai','cover'].map(n=>'assets/tour/'+n+'.webp')]){
      const asset=m.files['/'+f];
      assert.ok(asset,f);
      const response=await fetch(url+'/'+f+'?pfu='+asset.h);
      assert.equal(response.status,200,f);
      assert.equal((await response.arrayBuffer()).byteLength,asset.s,f);
    }
    assert.equal((await fetch(url+'/assets/tour/latin.woff2')).headers.get('content-type'),'font/woff2');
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
});
