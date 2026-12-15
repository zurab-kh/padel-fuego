import {archive,pairTrend} from './matchbook.js';
import {cities} from './tour.js';

const el=id=>document.getElementById(id);
const score=r=>r.score.join(' — ');
const result=r=>r.win==null?'Ничья':r.win?'Победа':'Поражение';
const date=new Intl.DateTimeFormat('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const venue=r=>(cities[r.city]?.name||'Корт')+' · '+(r.mate?'2 на 2':'1 на 1');
const side=['Слева','По центру','Справа'],row=['у сетки','в середине','у стекла'];
const count=map=>map.reduce((a,b)=>a+b,0);
function node(parent,tag,text){
  const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;
}
export function reviewUI(store){
  const dialog=el('review');
  let session;
  const recent=()=>archive(store.get('matchBook',[]),null);
  function open(record){
    if(!record)return;
    const r=record;
    el('reviewTitle').textContent=result(r)+'  '+score(r);
    el('reviewWhere').textContent=venue(r)+' · '+date.format(r.date);
    const trend=pairTrend(recent(),r);
    const pair=el('reviewPair');
    pair.hidden=!trend;
    if(trend){
      const parts=['Сыгранность '+r.line+'%','Побед '+trend.wins+' из '+trend.games];
      if(trend.delta!=null)parts.push((trend.delta>0?'+':'')+trend.delta+' п. п. к прошлой игре');
      pair.textContent=r.mate+(r.bot?' · бот':'')+' · '+parts.join(' · ');
    }
    const metrics=el('reviewRates');
    metrics.replaceChildren();
    for(const [name,[won,total]] of [['На подаче',r.serve],['На приёме',r.receive]]){
      const ratio=total?Math.round(100*won/total):0;
      const label=node(metrics,'div',name);
      node(label,'span',total?won+' из '+total:'—');
      node(label,'b',total?ratio+'%':'');
      const track=node(metrics,'div','');track.className='reviewBar';
      node(track,'i','').style.width=ratio+'%';
    }
    const run=el('reviewRun');run.replaceChildren();
    const last=r.points.slice(-24);
    for(const v of last)node(run,'i',v?'+':'−').className=v?'won':'lost';
    run.setAttribute('aria-label','Последние очки. '+last.map(x=>x?'выиграно':'проиграно').join(', '));
    el('reviewStreak').textContent='Лучшая серия · '+r.best;
    el('reviewLength').textContent='Ударов в самом длинном розыгрыше · '+r.longest;
    const tabs=el('reviewTabs');
    tabs.lastElementChild.textContent=r.mate?'Соперники':'Соперник';
    function show(i){
      const map=r.maps[i],max=Math.max(...map),total=count(map);
      Array.from(tabs.children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
      const court=el('reviewCourt');
      court.replaceChildren();
      map.forEach((value,k)=>{
        const c=node(court,'span',value||'·');
        const pct=max?value/max:0;
        c.className=pct===1?'hot':pct>.5?'warm':value?'cool':'';
        c.setAttribute('role','img');
        c.setAttribute('aria-label',side[k%3]+' '+row[Math.floor(k/3)]+' — '+value);
      });
      const n=map[0]+map[1]+map[2];
      el('reviewRead').textContent=total?'У сетки '+Math.round(n/total*100)+'% · Всего '+total:'Нет ударов в розыгрыше';
    }
    Array.from(tabs.children).forEach((b,i)=>{
      b.hidden=i===1&&!r.mate;
      b.onclick=()=>show(i);
    });
    show(r.maps[0].some(Boolean)?0:r.maps[1].some(Boolean)?1:r.maps[2].some(Boolean)?2:0);
    dialog.showModal();dialog.scrollTop=0;
  }
  el('reviewClose').onclick=()=>dialog.close();
  el('reviewOpen').onclick=()=>open(session);
  function history(){
    const list=el('matchLog');list.replaceChildren();
    const rec=recent();
    el('logWrap').hidden=!rec.length;
    for(const r of rec){
      const b=node(list,'button','');b.className='matchLink';
      const text=node(b,'span',venue(r)+(r.mate?' · '+r.mate:''));
      node(text,'small',date.format(r.date)+' · '+(r.online?'Онлайн':'На устройстве'));
      node(b,'strong',score(r)).className=r.win?'won':'';
      node(b,'b','›');b.onclick=()=>open(r);
    }
  }
  return {
    history,
    close(){if(dialog.open)dialog.close()},
    finish(game,report){
      if(!game.recordedBook && report){
        game.recordedBook=report;
        store.set('matchBook',archive(recent(),report));
      }
      session=game.recordedBook||null;
      el('reviewOpen').classList.toggle('hidden',!session);
    }
  };
}
