// Always launch an isolated loopback server. Never load-test the public service.
import WS from 'ws';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createRoomClient} from '../public/js/netroom.js';
import assert from 'node:assert/strict';

const groups=16, size=4;
const listener=createServer();
listener.listen(0,'127.0.0.1');await once(listener,'listening');
const port=listener.address().port;
await new Promise(r=>listener.close(r));
const dir=mkdtempSync(join(tmpdir(),'fuego-qa-'));
const server=spawn(process.execPath,['server.js'],{windowsHide:true,env:{
  ...process.env,PF_BIND:'127.0.0.1',PORT:String(port),DATA_FILE:join(dir,'match.json'),
  DATABASE_URL:'',TELEGRAM_BOT_TOKEN:'',RENDER_EXTERNAL_URL:'',NETSIM_DELAY_MS:'0',NETSIM_JITTER_MS:'0',
  NETSIM_UP_MS:'0',NETSIM_UP_JITTER_MS:'0'}});
globalThis.window={};
globalThis.document=new EventTarget();
globalThis.WebSocket=WS;
const users=[],gaps=[],errors=[];
let ready=false,drops=0,stale=0,timer;
server.stdout.on('data',data=>{if(data.toString().includes('Padel Fuego on'))ready=true});
server.stderr.on('data',data=>process.stderr.write(data));
async function until(test){
  const at=performance.now();
  while(!test()){
    if(server.exitCode!==null||performance.now()-at>10000)throw Error('load fixture unavailable '+errors.slice(0,2).join(', '));
    await wait(15);
  }
}
try{
  await until(()=>ready);
  await Promise.all(Array.from({length:groups},async(_,i)=>{
    const room='pf-'+String(i).padStart(4,'0'), party=[];
    for(let j=0;j<size;j++){
      globalThis.document=new EventTarget();
      const c=createRoomClient('ws://127.0.0.1:'+port+'/ws');
      const u={c,frames:0,seat:j};
      users.push(u);party.push(u);
      c.onConnection(ok=>{if(!ok && u.frames)drops++});
      c.onArena(m=>{
        if(m.op==='error')errors.push(m.reason);
        if(m.op!=='state')return;
        if(u.state && m.h.frame<=u.state.h.frame)stale++;
        const t=performance.now();
        if(u.last)gaps.push(t-u.last);
        u.frames++;u.state=m;u.last=t;
        if(m.h.shot)u.played=true;
      });
      const r=await c.join(room);
      u.id=r.peers().find(p=>p.isMe).peer;
    }
    const sl=party.map((u,k)=>[1,u.id,'Player'+k,'start','',k+9,false]);
    party[0].c.arena('start',{sl,room,city:i%3,len:2,diff:1});
  }));
  await until(()=>users.every(u=>u.frames>0));
  const start=performance.now(),frames=()=>users.reduce((n,u)=>n+u.frames,0),initial=frames();
  let sent=0;
  timer=setInterval(()=>{
    for(const u of users){
      const {id,h}=u.state,ts=Date.now()/1000;
      const serve=h.ph==='serve'&&h.srv===u.seat&&ts>h.pa+0.12&&u.rid!==h.rid;
      if(serve)u.rid=h.rid;
      const hit=serve?{s:h.seq+1,kind:'serve',t0:ts,power:0.54,aim:0}:undefined;
      const side=u.seat<2?1:-1;
      if(u.c.arena('input',{id,rid:h.rid,ts,x:Math.sin(ts*1.6+u.seat)*3,z:side*6,hit}))sent++;
    }
  },50);
  await wait(10000);clearInterval(timer);
  const elapsed=performance.now()-start,received=frames()-initial;
  gaps.sort((a,b)=>a-b);
  const pct=p=>+gaps[Math.floor(p*(gaps.length-1))].toFixed(2);
  const stats={environment:'local isolated Node '+process.version,clients:users.length,rooms:new Set(users.map(u=>u.state.id)).size,
    durationMs:Math.round(elapsed),sent,received,meanHz:+(received*1000/users.length/elapsed).toFixed(2),
    p50Ms:pct(0.5),p95Ms:pct(0.95),p99Ms:pct(0.99),maxMs:pct(1),drops,stale,errors,clientsSawShot:users.filter(u=>u.played).length};
  console.log(JSON.stringify(stats,null,2));
  assert.equal(stats.rooms,groups);assert.equal(drops+stale+errors.length,0);
  assert.equal(stats.clientsSawShot,users.length);assert.ok(stats.meanHz>15 && stats.p95Ms<110);
}finally{
  clearInterval(timer);users.forEach(u=>u.c.dispose());
  if(server.exitCode===null){const done=once(server,'exit');server.kill();await done}
  rmSync(dir,{recursive:true,force:true});
}
