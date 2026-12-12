import {division} from './competition.js';

export function leagueUI({account,net,loadout,show,expired,play}) {
  const el=id=>document.getElementById(id);
  let searching=false,revision=0;
  const note=text=>el('leagueNote').textContent=text;
  function wait(on){
    searching=on;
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
    if(net.room?.arena('find',{...loadout(),token:account.tok}))wait(true);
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
