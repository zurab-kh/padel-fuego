import {rosterSize} from './stride.js';

// Cycle through the other players without a mirror match or repeated opponents.
export function tourOpponent(stage,hero){
  return (hero+1+stage%(rosterSize-1))%rosterSize;
}

export const cities=[
  {name:'Майами',art:'miami',time:'Закат'},
  {name:'Дубай',art:'dubai',time:'Ночь'},
  {name:'Барселона',art:'barcelona',time:'Утро'},
  {name:'Лиссабон',art:'lisboa',time:'Павильон'}
];
export const validCity=x=>Number.isInteger(x)&&x>=0&&x<cities.length?x:0;
export const stops=[
  {city:0,mode:'1v1',diff:0,pts:5,name:'Открытие'},
  {city:0,mode:'2v2',diff:0,pts:7,name:'Парный кубок'},
  {city:2,mode:'1v1',diff:1,pts:7,name:'Средиземноморский тур'},
  {city:2,mode:'2v2',diff:1,pts:9,name:'Мастерс'},
  {city:1,mode:'2v2',diff:2,pts:9,name:'Полуфинал'},
  {city:1,mode:'1v1',diff:2,pts:11,name:'Финал Fuego'}
];
const uint=(n,max)=>Number.isInteger(n)?Math.min(max,Math.max(0,n)):0;
export function readTour(value){
  return {cleared:uint(value?.cleared,stops.length),played:uint(value?.played,999999),
    wins:uint(value?.wins,999999),rating:uint(value?.rating,9999)||1000};
}
export function recordTour(state,stage,won){
  const next=readTour(state);
  if(!Number.isInteger(stage)||!stops[stage]||stage>next.cleared)return next;
  const expected=1/(1+10**((950+stops[stage].diff*150-next.rating)/400));
  next.rating=Math.max(100,Math.round(next.rating+32*(Number(won)-expected)));
  next.played++;
  if(won){next.wins++;if(next.cleared===stage)next.cleared++;}
  return next;
}

export function mountTour({store,show,play}) {
  const el=id=>document.getElementById(id);
  let city=validCity(store.get('venue',0)), progress=readTour(store.get('career',null));
  let chosen=Math.min(progress.cleared,stops.length-1);
  function paint(){
    const a=cities[city];
    document.documentElement.style.setProperty('--pic',city===3?'repeating-linear-gradient(115deg,#33221d 0 8px,#b98853 9px 13px,#ffd697 14px 34px,#6f4528 35px 38px)':'url("assets/tour/'+a.art+'.webp")');
    document.querySelectorAll('[data-venue]').forEach(label=>{
      label.textContent=a.name;
      label.previousElementSibling.textContent='Корт · '+a.time;
    });
  }
  function select(step) {
    city=(city+step+cities.length)%cities.length;
    store.set('venue',city);paint();
  }
  function schedule(){
    el('tourStanding').innerHTML='<strong>'+progress.rating+'</strong>  ·  Рейтинг карьеры<br>Победы '+progress.wins+' из '+progress.played+'  ·  '+(progress.cleared===stops.length?'Кубок завоёван':'Этапы '+progress.cleared+' / '+stops.length);
    el('fixtures').replaceChildren(...stops.map((stage,i)=>{
      const b=document.createElement('button'),city=cities[stage.city];
      b.className='fixture'+(i===chosen?' active':'');
      b.setAttribute('aria-pressed',String(i===chosen));b.disabled=i>progress.cleared;
      b.style.setProperty('--pic','url("assets/tour/'+city.art+'.webp")');
      b.innerHTML='<small>0'+(i+1)+' / '+stage.name+(b.disabled?' · Закрыто':i<progress.cleared?' · Победа':'')+'</small><b>'+city.name+'</b><small>'+stage.mode.replace('v',' на ')+' · '+['Лёгкий','Средний','Про'][stage.diff]+' · '+stage.pts+' очков за матч</small>';
      b.onclick=()=>{chosen=i;schedule();el('tourPlay').scrollIntoView({block:'nearest'});};
      return b;
    }));
    el('tourPlay').firstElementChild.textContent='Играть · '+cities[stops[chosen].city].name;
  }
  el('careerBtn').onclick=()=>{chosen=Math.min(progress.cleared,stops.length-1);schedule();show('career');};
  el('careerBack').onclick=el('quickBack').onclick=()=>show('menu');
  el('quick').onclick=()=>show('setup');
  el('tourPlay').onclick=()=>play(chosen);
  document.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>select(Number(b.dataset.step)));
  paint();
  return {get city(){return city;},finish(stage,won){
    const previous=progress.rating;
    progress=recordTour(progress,stage,won);
    store.set('career',progress);
    const delta=progress.rating-previous;
    return 'Рейтинг '+progress.rating+' ('+(delta>=0?'+':'')+delta+')'+(won&&stage===stops.length-1?' · Кубок Fuego!':'');
  }};
}
