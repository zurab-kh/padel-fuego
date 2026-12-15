import {rosterHero as hero} from '../public/js/engine/stride.js';
import {randomBytes} from 'node:crypto';
import {Match} from './match.mjs';
import {PRO} from '../public/js/tactics.js';
import {division} from '../public/js/engine/competition.js';
import {cleanBuild,applyCall,botCallMs} from '../public/js/engine/teamplay.js';
import {voteResult} from '../public/js/engine/vote.js';
import {settlePairs,pairStandings} from './pairs.mjs';

const clock=()=>Date.now()/1000;
const city=v=>[0,1,2,3].includes(v)?v:0;
const kit=v=>typeof v==='string'?v.slice(0,20):'start';
const key=()=>randomBytes(8).toString('hex');
const teamCalls=new Set(['mine','yours','lob','net','glass']);
const CALL_INTERVAL_MS=1200;
export function standings(store,user){
  const list=store.all('ladder').sort((a,b)=>b.rating-a.rating || b.wins-a.wins || a.id.localeCompare(b.id));
  const entry=(p,i)=>({name:store.get('user',p.id)?.name||p.name,rating:p.rating,division:division(p.rating),
    wins:p.wins,played:p.played,place:i+1,streak:p.streak||0,me:p.id===user?.id});
  const i=user?list.findIndex(p=>p.id===user.id):-1;
  return {top:list.slice(0,50).map(entry),self:i<0?null:entry(list[i],i),pairs:pairStandings(store,user)};
}

export function settle(store,game){
  if(!game.ranked || game.paid || game.winner<0)return;
  const records=game.entries.map(({uid,name})=>({...store.get('ladder',uid),name,id:uid}));
  const size=game.size;
  const mean=t=>records.slice(t*size,t*size+size).reduce((sum,p)=>sum+(p.rating??1000),0)/size;
  const delta=Math.round(32*((game.winner===0?1:0)-1/(1+10**((mean(1)-mean(0))/400))));
  game.changes=records.map((p,i)=>{
    const team=game.team(i),won=team===game.winner,prev=p.rating??1000;
    p.rating=Math.max(100,prev+(team===0?delta:-delta));
    p.wins=(p.wins||0)+Number(won);p.played=(p.played||0)+1;
    p.streak=won?(p.streak||0)+1:0;
    store.put('ladder',p.id,p);
    return p.rating-prev;
  });
  game.paid=true;
  settlePairs(store,game);
}

export function createLeague({store,rooms,send,account,recordGame}){
  const watching=new Map(),active=new Map(), seats=new Map(),queue=new Map(),sockets=new Map(),away=new Map();
  function notify(ws,op,data={}){if(ws?.readyState===1)send(ws,{t:'arena',op,...data})}
  const error=(ws,reason)=>notify(ws,'error',{reason});
  function publish(g,now){
    const packet={id:g.id,previousId:g.previousId,ranked:g.ranked,h:g.snapshot(now),changes:g.changes,tour:g.tour,viewers:g.audience.size};
    for(const peer of g.audience){
      const ws=sockets.get(peer);
      if(ws && ws.bufferedAmount<=16384)notify(ws,'state',{...packet,spectator:true,nextSeat:g.standby?.get(peer)?.i});
    }
    for(const entry of g.entries){
      const ws=sockets.get(entry.peer);
      if(!ws || ws.bufferedAmount>16384)continue;
      notify(ws,'state',packet);
    }
  }
  function launch(entries,config,audience=new Set()){
    const now=clock(),id=key(),seed=randomBytes(4).readUInt32LE();
    // Online seats can become bots at any time, including on a leave.
    // Never inherit the host's solo difficulty or trust a client override.
    const game=new Match({id,now,seed,...config,diff:PRO});
    game.entries=entries;game.tour=config.tour;game.audience=audience;
    for(const peer of audience)watching.set(peer,game);
    game.room=config.room;
    if(game.warmup)game.standby=new Map();
    game.captain=config.captain;
    game.previousId=config.previousId;
    active.set(id,game);
    entries.forEach((p,i)=>{
      if(!p.peer)return;
      queue.delete(p.peer);
      seats.set(p.peer,{game,i});
    });
    publish(game,now);
    return game;
  }
  function retire(g){
    active.delete(g.id);
    for(const peer of g.audience){
      watching.delete(peer);
      notify(sockets.get(peer),'ended',{id:g.id});
    }
    for(const p of g.entries)if(seats.get(p.peer)?.game===g)seats.delete(p.peer);
  }
  function leave(peer,room){
    const watched=watching.get(peer);
    if(watched && (!room || (watched.room===room && watched.standby?.has(peer)))){
      watched.standby?.delete(peer);
      watched.audience.delete(peer);watching.delete(peer);
    }
    const seat=seats.get(peer);
    if(!seat || (room && room!==seat.game.room))return;
    const {game:g,i}=seat;
    seats.delete(peer);
    if(g.ranked && g.winner<0){
      g.winner=1-g.team(i);g.phase='over';g.at=clock();
      g.msg={id:g.rid+1,k:'forfeit',a:'МАТЧ!',b:'Игрок вышел',w:g.winner};
      settle(store,g);g.dirty=true;
    }
    g.entries[i].peer='';
    if(g.captain===peer)g.captain=g.entries.find(p=>p.peer)?.peer;
    if(!g.ranked){
      g.slots[i][0]=0;g.slots[i][1]='';if(!g.tour)g.slots[i][2]='Бот '+g.slots[i][2].slice(0,11);
      if(g.phase==='rally')g.planBots(clock());
      g.dirty=true;
    }
    if(!g.tour && !g.entries.some(e=>e.peer))retire(g);
  }
  function rankedMatch(members,city){
    const slots=members.map(p=>[1,p.peer,p.name,p.r,'',p.hero,p.cap]);
    launch(members,{code:'ЛИГА',ranked:true,slots,city,pts:11});
  }
  function pair(now){
    // Reserve a duo atomically. Neither member enters the individual
    // candidate pool, even after the rating search widens or one leaves.
    const parties=new Map();
    for(const entry of queue.values())if(entry.duo){
      if(!parties.has(entry.duo))parties.set(entry.duo,[]);
      parties.get(entry.duo).push(entry);
    }
    const complete=[...parties.values()].filter(a=>a.length===2);
    const average=a=>(a[0].rating+a[1].rating)/2;
    for(const pair of complete){
      if(!queue.has(pair[0].peer))continue;
      const age=now-pair[0].at, target=average(pair);
      const eligible=r=>age>45 || Math.abs(target-r)<200+age*18;
      const gap=p=>Math.abs(p.rating-target);
      const opponent=complete.filter(a=>a!==pair && queue.has(a[0].peer) && eligible(average(a)))
        .sort((a,b)=>Math.abs(target-average(a))-Math.abs(target-average(b)))[0];
      const rivals=opponent || [...queue.values()].filter(p=>!p.duo && p.mode==='2v2' && eligible(p.rating))
        .sort((a,b)=>gap(a)-gap(b)).slice(0,2);
      if(rivals.length===2)rankedMatch([...pair,...rivals],pair[0].city);
    }
    for(const player of queue.values()){
      if(player.duo || !queue.has(player.peer))continue;
      const n=player.mode==='2v2'?4:2;
      const gap=p=>Math.abs(p.rating-player.rating);
      const others=[...queue.values()].filter(p=>!p.duo && p!==player && p.mode===player.mode &&
        (gap(p)<200+(now-player.at)*18 || now-player.at>45)).sort((a,b)=>gap(a)-gap(b));
      if(others.length<n-1)continue;
      const pool=[player,...others.slice(0,n-1)].sort((a,b)=>b.rating-a.rating);
      const members=n===2?pool:[pool[0],pool[3],pool[1],pool[2]];
      rankedMatch(members,player.city);
    }
  }
  function start(ws,m) {
    const room=m.room,members=rooms.get(room);
    if(typeof room!=='string'||!/^pf-[a-z0-9]{4}$/.test(room)||!members||members.values().next().value!==ws)
      return error(ws,'Комната больше недоступна');
    const slots=m.sl;
    if(!Array.isArray(slots)||![2,4].includes(slots.length) || !slots.every(Array.isArray))return error(ws,'Проверь состав');
    const peers=slots.filter(s=>s[0]).map(s=>s[1]);
    if(!peers.includes(ws.peer)||new Set(peers).size!==peers.length||peers.some(p=>!members.has(p)||seats.has(p)||watching.has(p)||queue.has(p)))
      return error(ws,'Состав изменился. Попробуй ещё раз');
    if([...active.values()].some(g=>g.room===room))return error(ws,'Матч уже идёт');
    // Read each guest's own latest lobby presence. Seat order settles ties
    // even if the host moved to the other half of the court before launch.
    const guests=slots.map(s=>s[0] && s[1]!==ws.peer?members.get(s[1]).rooms.get(room)?.c:null);
    const votes=slots.map((s,i)=>s[0] && s[1]===ws.peer?m.vote:guests[i]?.vote);
    const ballot=voteResult(votes,city(m.city));
    const lineup=slots.map((s,i)=>{
      const guest=guests[i],name=guest?.n??s[2];
      const label=typeof name==='string' && name.trim()?name.trim().slice(0,16):'Игрок '+(i+1);
      return [s[0]?1:0,s[0]?s[1]:'',label,kit(guest?.r??s[3]),'',hero(guest?.h??s[5]),
        (guest?.cap??s[6])===true,cleanBuild(guest?.build??s[7])];
    });
    launch(lineup.map(s=>({peer:s[1]})),{room,captain:ws.peer,slots:lineup,code:room.slice(3).toUpperCase(),city:ballot.city,
      len:[2,4,6].includes(m.len)?m.len:4,rules:ballot.count?ballot:m.rules,warmup:m.warmup===true});
    // A guest may still be opening the lobby when the captain taps Start.
    for(const [peer,member] of members)if(!seats.has(peer))notify(member,'admission',{room,check:true});
  }
  function joinWarmup(ws,m){
    const room=m.room,peer=ws.peer;
    const reply=reason=>notify(ws,'admission',{room,reason});
    if(typeof room!=='string' || !/^pf-[a-z0-9]{4}$/.test(room) || rooms.get(room)?.get(peer)!==ws)
      return reply('Сначала войди в комнату');
    const g=[...active.values()].find(game=>game.room===room);
    if(!g)return reply(); // Normal lobby. The host still allocates seats there.
    if(!g.warmup)return reply('Матч уже идёт. Можно войти зрителем.');
    const taken=new Set([...g.standby.values()].map(s=>s.i));
    const available=i=>!g.slots[i][0] && !taken.has(i);
    const captain=g.entries.findIndex(p=>p.peer===g.captain);
    const i=g.size===2 && captain>=0 && available(captain^1)?captain^1:g.slots.findIndex((s,j)=>available(j));
    if(i<0)return reply('Все места на разминке заняты. Можно войти зрителем.');
    const name=typeof m.n==='string' && m.n.trim()?m.n.trim().slice(0,16):'Игрок '+(i+1);
    const slot=[1,peer,name,kit(m.r),'',hero(m.h),m.cap===true,cleanBuild(m.build)];
    // Waiting guests see the court but cannot send movement or team calls.
    g.standby.set(peer,{i,slot});
    watching.set(peer,g);g.audience.add(peer);g.dirty=true;
    if(g.phase==='serve')seatGuests(g);
  }
  function seatGuests(g){
    for(const [peer,{i,slot}] of g.standby){
      g.audience.delete(peer);watching.delete(peer);
      if(g.slots[i][0] || !rooms.get(g.room)?.has(peer)){
        notify(sockets.get(peer),'ended',{id:g.id});
        continue;
      }
      g.entries[i]={peer};
      g.slots[i]=slot;g.assignHeroes(slot[5]);
      g.charge[i]=0;
      // Discard the previous occupant's input watermark and acknowledgments.
      const p=g.players[i];
      Object.assign(p,{tx:p.x,tz:p.z,vx:0,vz:0,stamp:-Infinity,pending:null,ack:null});
      seats.set(peer,{game:g,i});
      g.dirty=true;
    }
    g.standby.clear();
  }
  function tournament(ws,m) {
    const u=typeof m.token==='string' && account(m.token);
    if(!u || typeof m.id!=='string' || !Number.isInteger(m.r) || !Number.isInteger(m.m))
      return error(ws,'Нужен профиль участника');
    const t=store.get('tour',m.id), match=t?.R[m.r]?.m[m.m];
    if(!match || t.st!=='live' || match.sa!=null)return error(ws,'Матч недоступен');
    const roster=[...match.a,...match.b].map(j=>t.players[j]);
    const i=roster.findIndex(p=>p.id===u.id && !p.bot && !p.guest);
    if(i<0)return error(ws,'Тебя нет в составе этой встречи');
    const code='T-'+t.id+'-'+(m.r+1)+'-'+(m.m+1);
    const existing=[...active.values()].find(g=>g.code===code);
    if([...queue.values()].some(p=>p.uid===u.id) || [...active.values()].some(g=>g.entries.some(e=>e.uid===u.id && e.peer && g.winner<0)))
      return error(ws,'Этот профиль уже играет');
    const slot=[1,ws.peer,roster[i].n,kit(m.kit),u.id,hero(m.hero),m.cap===true];
    if(existing){
      if(existing.winner>=0)return error(ws,'Матч завершён');
      existing.entries[i].peer=ws.peer;
      existing.slots[i]=slot;
      existing.assignHeroes(slot[5]);
      seats.set(ws.peer,{game:existing,i});
      if(existing.phase==='rally')existing.planBots(clock());
      existing.dirty=true;
      return;
    }
    const tour={id:t.id,r:m.r,m:m.m,name:t.name,pts:t.pts,ids:roster.map(p=>p.id)};
    const slots=roster.map((p,j)=>i===j?slot:[0,'',p.n,'start',p.id,j,false]);
    launch(roster.map((p,j)=>({peer:slots[j][1],uid:p.id})),{tour,code,slots,city:city(m.city),pts:t.pts});
  }
  function watch(ws,m){
    const game=[...active.values()].find(g=>g.room && g.code===m.code && g.winner<0);
    if(!game)return error(ws,'Матч с этим кодом ещё не начался или уже завершён');
    if(game.audience.size>=32)return error(ws,'Все места зрителей заняты');
    watching.set(ws.peer,game);
    game.audience.add(ws.peer);
    game.dirty=true;
  }
  function relayCall(seat,m){
    if(!seat || !teamCalls.has(m.code))return;
    const {game:g,i}=seat;
    if(g.size!==2 || m.id!==g.id || m.rid!==g.rid ||
       (g.phase!=='serve' && g.phase!=='rally'))return;
    // Keep tactical information off public snapshots and spectator feeds.
    // Seat identity survives a socket reconnect and owns the cooldown.
    const now=performance.now();
    if(now<(seat.nextCallAt??0))return;
    const mate=i^1;
    if(!g.slots[mate][0]){
      // Hand-offs belong to one ball, not the next one after a slow uplink.
      if((m.code==='mine'||m.code==='yours') &&
         ((m.seq!=null && m.seq!==g.seq)||(m.rev!=null && m.rev!==g.rev)))return;
      if(applyCall(g,i,m.code,clock()))seat.nextCallAt=now+botCallMs;
      return;
    }
    const target=sockets.get(g.entries[mate].peer);
    if(target?.readyState!==1 || target.bufferedAmount>16384)return;
    seat.nextCallAt=now+CALL_INTERVAL_MS;
    notify(target,'call',{id:g.id,rid:g.rid,code:m.code,from:i});
  }
  function handle(ws,m){
    const peer=ws.peer, seat=seats.get(peer);
    if(m.op==='cancel'){queue.delete(peer);return notify(ws,'cancelled')}
    if(m.op==='leave'){queue.delete(peer);leave(peer);return}
    if(watching.has(peer))return;
    if(m.op==='call')return relayCall(seat,m);
    if((m.op==='begin' || m.op==='rematch') && seat && seat.game.room && !seat.game.tour && !seat.game.ranked){
      const g=seat.game;
      if(m.op==='begin' ? !g.warmup || m.id!==g.id : g.phase!=='over')return;
      if(g.captain!==peer)return;
      // The room persists through warm-up. Spectators should see the
      // opening serve without an intervening "match ended" message.
      const audience=g.warmup?g.audience:undefined;
      if(audience){
        seatGuests(g);
        g.audience=new Set();
      }
      retire(g);
      launch(g.entries,{room:g.room,captain:g.captain,previousId:g.id,slots:g.slots,city:g.city,len:g.len,code:g.code,rules:g.rules},audience);
      return;
    }
    if(m.op==='input'){
      if(seat && m.id===seat.game.id && seat.game.input(seat.i,m,clock(),ws.lag))publish(seat.game,clock());
      return;
    }
    if(seat)return error(ws,'Матч уже идёт');
    if(queue.has(peer) && m.op!=='find')return error(ws,'Сначала отмени поиск');
    if(m.op==='joinWarmup')return joinWarmup(ws,m);
    if(m.op==='watch')return watch(ws,m);
    if(m.op==='tournament')return tournament(ws,m);
    if(m.op==='start')return start(ws,m);
    if(m.op!=='find')return;
    const u=typeof m.token==='string' && account(m.token);
    if(!u)return error(ws,'Выбери имя для игры в лиге');
    if([...queue.values()].some(p=>p.uid===u.id)||[...active.values()].some(g=>(g.ranked || g.tour) && g.winner<0 && g.entries.some(p=>p.uid===u.id && p.peer)))
      return error(ws,'Этот профиль уже играет или ищет соперника');
    const raw=m.duo??'';
    if(raw!=='' && (m.mode!=='2v2' || typeof raw!=='string' || !/^[a-zA-Z0-9]{6}$/.test(raw)))
      return error(ws,'Код пары должен состоять из шести латинских букв или цифр');
    const duo=raw.toUpperCase();
    if(duo && [...queue.values()].filter(p=>p.duo===duo).length>=2)
      return error(ws,'Эта пара уже в сборе');
    queue.set(peer,{peer,uid:u.id,name:u.name,at:clock(),duo,mode:m.mode==='2v2'?'2v2':'1v1',city:city(m.city),
      rating:store.get('ladder',u.id)?.rating??1000,r:kit(m.r),hero:hero(m.hero),cap:m.cap===true});
    notify(ws,'waiting');pair(clock());
  }
  let nextPair=0;
  // Use a deadline instead of adding timer rounding to every snapshot.
  let timer,nextTick=performance.now();
  function pump(){
    const now=clock();
    if(now>=nextPair){pair(now);nextPair=now+1;}
    for(const [peer,until] of away)if(now>=until){away.delete(peer);leave(peer)}
    for(const g of active.values()){
      if(now-g.created>3600 || (g.phase==='over' && now-g.at>90)){
        for(const e of g.entries)notify(sockets.get(e.peer),'ended',{id:g.id});
        retire(g);continue;
      }
      // Finalize the roster before formationPositions runs, never during flight.
      if(g.standby?.size && g.phase==='point' && now>=g.next)seatGuests(g);
      g.tick(now);
      if(g.tour && !g.recorded && !recordGame(g,now)){
        for(const e of g.entries)notify(sockets.get(e.peer),'ended',{id:g.id});
        retire(g);continue;
      }
      if(g.winner>=0)settle(store,g);
      if(g.dirty || now>=(g.nextSend||0)){
        publish(g,now);
        const period=g.phase==='over'?1:0.05;
        g.nextSend=Math.max((g.nextSend||now)+period,now+period*0.5);
        if(g.nextSend>now+period*1.1)g.nextSend=now+period;
      }
    }
    const stamp=performance.now();
    nextTick=Math.max(nextTick+20,stamp+1);
    timer=setTimeout(pump,Math.max(1,nextTick-stamp));
    timer.unref();
  }
  pump();
  return {handle,leave,holds:peer=>seats.has(peer)||watching.has(peer),
    connect(ws,oldPeer){
      if(oldPeer)sockets.delete(oldPeer);
      sockets.set(ws.peer,ws);away.delete(ws.peer);
      const seat=seats.get(ws.peer);
      if(seat)seat.game.dirty=true;
    },
    disconnect(ws){
      if(sockets.get(ws.peer)!==ws)return;
      sockets.delete(ws.peer);queue.delete(ws.peer);
      if(seats.has(ws.peer)||watching.has(ws.peer))away.set(ws.peer,clock()+15);
    },
    board:user=>standings(store,user),
    stats:()=>({active:active.size,waiting:queue.size}),
    stop:()=>clearTimeout(timer)};
}
