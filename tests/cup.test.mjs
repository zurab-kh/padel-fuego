import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApi} from '../lib/api.js';
import {Match} from '../lib/match.mjs';
import T from '../lib/tourney.js';

// Exercise the real HTTP actions and authoritative score path in one isolated
// store, with test identities and no external integrations.
function fixture() {
  const tours=new Map();
  const store={
    all:k=>k==='tour'?[...tours.values()]:[],
    get:(k,id)=>k==='tour'?tours.get(id):undefined,
    put:(k,id,t)=>tours.set(id,t),
    del:(k,id)=>tours.delete(id)
  };
  const token=process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_BOT_TOKEN;
  let api;
  try { api=createApi(store); }
  finally { if(token!==undefined)process.env.TELEGRAM_BOT_TOKEN=token; }
  api.acc.byToken=tok=>tok?{id:tok,name:tok,owner:tok==='organizer'}:null;
  async function request(url,body,tok='organizer') {
    const req=Readable.from([Buffer.from(JSON.stringify({...body,tok}))]);
    req.method=body?'POST':'GET';
    req.headers={'x-forwarded-for':'test'};
    const res={writeHead(){},end(s){this.body=JSON.parse(s);}};
    await api.handle(req,res,url,new URLSearchParams());
    return res.body;
  }
  return {api,request};
}

async function setup(n,fmt='cup',bots=false) {
  const {request,api}=fixture();
  const startsAt=Date.UTC(2031,4,13,16);
  const {t}=await request('/api/t',{fmt,name:'Open',pts:11,rounds:2,startsAt});
  const path='/api/t/'+t.id;
  const act=(action,data={},tok)=>request(path+'/'+action,data,tok);
  for(let i=0;i<n;i++) {
    const result=bots?await act('add'):await act('join',{},'player'+i);
    assert.equal(result.t.players.length,i+1);
  }
  const get=async()=>(await request(path)).t;
  return {api,act,get,request,id:t.id,startsAt};
}

for (const n of T.CUP_SIZES) test('Cup '+n+' players: winners keep their partners through all rounds',async()=>{
  const {act,get,request,startsAt}=await setup(n);
  const preview=await get();
  assert.equal(preview.table.length,n/2);
  assert.equal(preview.startsAt,startsAt);
  assert.equal((await request('/api/t')).list[0].startsAt,startsAt);
  assert.equal(preview.rounds,0);
  let {t}=await act('start');
  assert.equal(t.rounds,Math.log2(n/2));
  assert.equal((await act('finish')).err,'unfinished');
  let remaining=preview.table.map(x=>x.members);
  for(let r=0;r<t.rounds;r++) {
    const round=t.R[r];
    assert.deepEqual(round.bye,[]);
    assert.deepEqual(round.m.flatMap(m=>[m.a,m.b]),remaining);
    const winners=[];
    for(let m=round.m.length-1;m>=0;m--) {
      const {a,b}=round.m[m];
      const flip=(r+m)%2;
      winners.unshift(flip?b:a);
      ({t}=await act('result',{r,m,a:flip?3:8,b:flip?8:3}));
      if(m>0) assert.equal(t.R.length,r+1,'must wait for the other courts');
    }
    remaining=winners;
  }
  assert.equal(t.st,'done');
  assert.equal(t.table[0].place,1);
  assert.deepEqual(t.table[0].members,remaining[0]);
  assert.equal(t.table[0].w,t.rounds);
  assert.equal(t.table[1].place,2);
  assert.equal(t.table.reduce((sum,row)=>sum+row.mp,0),n-2);
  for(let k=2;k<n/2;k*=2)assert.equal(t.table.filter(s=>s.place===k+1).length,k);
  assert.throws(()=>T.cupRound(t));
});

test('Cup requires a complete bracket and protects dates, seats and scores',async()=>{
  const {act,request}=await setup(6);
  assert.equal((await request('/api/t',{fmt:'cup',startsAt:'no'})).err,'date');
  assert.equal((await request('/api/t',{fmt:'cup'},'player0')).err,'owner');
  assert.equal((await act('start')).err,'cupsize');
  await act('leave',{},'player0');
  const {t:preview}=await act('leave',{},'player2');
  assert.equal(preview.table[0].n,'player1 / player3');
  assert.equal((await act('start',{},'player1')).err,'owner');
  await act('start');
  assert.equal((await act('join',{},'new')).err,'started');
  const where={r:0,m:0};
  assert.equal((await act('result',{...where,a:7,b:4},'player1')).err,'owner');
  for(const [a,b] of [[6,4],[12,-1],[6.5,4.5],[5,7],[6,'5']])
    assert.equal((await act('result',{...where,a,b})).err,'score');
  assert.equal((await act('sim',{r:0})).err,'nomatch');
  assert.equal((await act('sim',where)).t.st,'done');
});

test('Cup places depend on elimination, and published opponents cannot change',async()=>{
  const {act}=await setup(8);
  await act('start');
  const score=(r,m,a)=>act('result',{r,m,a,b:11-a});
  await score(0,0,4);
  const {t:semis}=await score(0,0,6);
  assert.throws(()=>T.cupRound(semis));
  await score(0,1,11);
  assert.equal((await score(0,0,1)).err,'locked');
  const {t}=await score(1,0,6);
  assert.deepEqual(t.table.map(s=>s.place),[1,2,3,3]);
  assert.deepEqual(t.table.slice(0,2).map(s=>s.pts),[12,16]);
  assert.equal(t.table[0].n,'player0 / player1');
  assert.equal((await score(1,0,3)).t.table[0].n,'player4 / player5','owner can correct manual finals');
});

test('Cup receives live points and a single final result from the authoritative simulation',async()=>{
  const {api,act,id,get}=await setup(4);
  await act('start');
  const tour={id,r:0,m:0};
  const g=new Match({slots:Array.from({length:4},()=>[0,'']),now:1,pts:11,seed:1,tour});
  g.tour=tour;
  assert.equal(api.recordGame(g,1),true);
  assert.equal((await act('result',{...tour,a:7,b:4})).err,'locked');
  assert.equal((await act('sim',tour)).err,'locked');
  assert.equal(api.recordGame({tour,winner:1,score:{p:[6,5]}},1),false);
  assert.equal(api.recordGame({tour,winner:0,score:{p:[6,4]}},1),false);
  for(let i=1;i<=20000 && g.winner<0;i++)g.tick(1+i/40);
  assert.ok(g.winner>=0);
  assert.equal(api.recordGame(g,g.now),true);
  assert.equal(api.recordGame(g,g.now),false);
  const t=await get();
  assert.equal(t.st,'done');
  assert.equal(t.table[0].i,g.winner);
  assert.equal(t.table[0].pts,Math.max(...g.score.p));
  assert.equal((await act('result',{...tour,a:1,b:10})).err,'locked');
});

test('Bots-only cup advances without a manual result, including the final',async()=>{
  const {act}=await setup(32,'cup',true);
  const {t}=await act('start');
  assert.equal(t.st,'done');
  assert.deepEqual(t.R.map(r=>r.m.length),[8,4,2,1]);
  assert.ok(t.R.every(r=>r.m.every(m=>m.sim && m.sa+m.sb===t.pts)));
  assert.equal(t.table[0].w,4);
});

test('Replacing every player on court does not overwrite an active server match',async()=>{
  const {act,api,id,get}=await setup(4);
  await act('start');
  const tour={id,r:0,m:0};
  assert.ok(api.recordGame({tour,winner:-1,score:{p:[3,2]}},1));
  for(let i=0;i<4;i++)await act('tobot',{pid:'player'+i});
  const t=await get();
  assert.equal(t.st,'live');
  assert.equal(t.R[0].m[0].live.a,3);
  assert.ok(api.recordGame({tour,winner:1,score:{p:[4,7]}},2));
  assert.equal((await get()).table[0].i,1);
});

for(const fmt of ['americano','mexicano'])test(fmt+' keeps rotating partners and individual standings',async()=>{
  const {act}=await setup(5,fmt);
  let {t}=await act('start');
  assert.equal(t.startsAt,undefined);
  assert.equal(t.R.length,fmt==='americano'?2:1);
  for(let r=0;r<2;r++)({t}=await act('result',{r,m:0,a:7,b:4}));
  assert.equal(t.st,'done');
  assert.equal(t.table.length,5);
  assert.equal(t.table.reduce((sum,row)=>sum+row.bye,0),2);
  assert.ok(t.table.every(row=>row.id && !row.members));
});
