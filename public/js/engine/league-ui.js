import {division} from './competition.js';

export function leagueUI({account,lastPair,net,loadout,show,expired,play,call}) {
  const el=id=>document.getElementById(id);
  let searching=false,revision=0;
  const note=text=>el('leagueNote').textContent=text;
  const duo=el('duoKey'),drill=el('drill'),cursor=drill.querySelector('i');
  let chain=0,raf=0,start=0;
  const phase=t=>.5+.5*Math.sin((t-start)/340);
  function train(t){
    if(!searching)return;
    cursor.style.setProperty('--shot',(100*phase(t))+'%');
    raf=requestAnimationFrame(train);
  }
  drill.onclick=()=>{
    if(!searching)return;
    const good=Math.abs(.5-phase(performance.now()))<=.08;
    chain=good?chain+1:0;
    drill.firstElementChild.textContent=good?'Точно! Серия · '+chain:'Попробуй ещё · целься в центр';
    start=performance.now()+280;
  };
  el('newDuo').onclick=()=>{
    duo.value=Array.from(crypto.getRandomValues(new Uint8Array(6)),v=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[v%32]).join('');
    note('Передай код другу. Введите его вдвоём и запустите поиск.');
    duo.select();
  };
  function wait(on){
    searching=on;
    cancelAnimationFrame(raf);drill.hidden=!on;
    if(on){chain=0;start=performance.now();drill.firstElementChild.textContent='Смэш · коснись в зелёной зоне';train(start)}
    duo.disabled=el('newDuo').disabled=on;
    el('findMatch').firstElementChild.textContent=on?'Отменить поиск':'Найти соперника';
    el('findMatch').setAttribute('aria-pressed',String(on));
    el('createRoom').disabled=on||!net.available;
    el('watchBtn').disabled=el('joinBtn').disabled=on||!net.available;
    for(const b of document.querySelectorAll('#modeOnline button,#online [data-step],#rooms button'))b.disabled=on;
    el('rooms').inert=on;el('codeIn').disabled=on;
    note(on?'Ищем игроков · '+(loadout().mode==='2v2'?'2 на 2':'1 на 1'):'Лига · 11 очков за матч');
  }
  function cancel(){
    if(searching){net.room?.arena('cancel');wait(false)}
  }
  async function board(){
    const token=++revision;
    const table=el('ladder');
    try{
      const response=await fetch('/api/ladder',{cache:'no-store',headers:{'x-pf-tok':account.tok||''}});
      const data=await response.json();
      if(token!==revision)return;
      const stats=el('duoStats');
      const prev=lastPair?.();
      const line=prev?'Последний матч 2 на 2 · в линии '+prev.line+'% · обменов '+prev.swaps+'\n':'';
      stats.textContent=line+(data.pairs||[]).map(d=>'С '+d.partner+' · '+d.rating+' Elo · '+d.wins+' из '+d.played).join('\n');
      const p=data.self || {rating:1000,played:0,wins:0,streak:0};
      el('leagueRank').textContent=division(p.rating)+' · '+p.rating;
      el('leagueStats').textContent=(p.place?'№ '+p.place+' в лиге  ·  ':'')+p.wins+' побед из '+p.played+'  ·  Серия '+p.streak;
      table.replaceChildren(...data.top.map(e=>{
        const row=document.createElement('li');
        if(e.me)row.className='current';
        for(const v of [e.place,e.name,e.division,e.rating]){
          const cell=document.createElement('span');cell.textContent=v;row.append(cell);
        }
        return row;
      }));
      el('emptyLadder').hidden=!!data.top.length;
    }catch{el('leagueStats').textContent='Таблица временно недоступна'}
  }
  el('findMatch').onclick=()=>{
    if(searching)return cancel();
    if(!account.tok){note('Для лиги нужен профиль на сервере');return}
    const group=loadout().mode==='2v2'?duo.value.trim().toUpperCase():'';
    if(group&&!/^[A-Z0-9]{6}$/.test(group)){note('Код пары — 6 латинских букв или цифр');return}
    if(net.room?.arena('find',{...loadout(),token:account.tok,duo:group}))wait(true);
    else note('Сервер недоступен');
  };
  let from='online';
  el('viewRank').onclick=()=>{from='online';cancel();show('profile')};
  el('viewProfile').onclick=()=>{from='menu';show('profile')};
  el('profileBack').onclick=()=>show(from);
  return {board,cancel,get searching(){return searching},
    connect(room){
      room.onConnection(connected=>{if(!connected && searching){wait(false);note('Соединение прервано. Повтори поиск.')}});
      room.onArena((packet,peer)=>{
        if(packet.op==='call')return call?.(packet);
        if(packet.op==='error'){
          net.starting=false;wait(false);note(packet.reason);
          el('lobbyStatus').textContent=packet.reason;
        }
        if(packet.op==='ended' && net.arena===packet.id){
          expired();
        }
        if(packet.op!=='state')return;
        if(!net.arena&&!net.game&&!searching&&!net.starting&&!packet.restored){room.arena('leave');return}
        if(searching)wait(false);
        net.starting=false;play(packet,peer);
      });
    }
  };
}
