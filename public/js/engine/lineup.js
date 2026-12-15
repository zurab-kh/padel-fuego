import {rosterHero,rosterSize} from './stride.js';

// Index order matches player1.glb ... player8.glb and the locker portraits.
// Aliases describe computer players only. Never infer a user's model from a nickname.
export const HEROES = [
  {n:'Пабло',  d:'Мадрид',       group:'men',   bots:['Пако','Тео']},
  {n:'Лусия',  d:'Севилья',      group:'women', bots:['Лола']},
  {n:'Марта',  d:'Барселона',    group:'women', bots:['Кармен']},
  {n:'Диего',  d:'Буэнос-Айрес', group:'men',   bots:['Хави']},
  {n:'Ана',    d:'Валенсия',     group:'women', bots:['София','Сара']},
  {n:'Самуэль',d:'Малага',       group:'men',   bots:['Начо','Нико']},
  {n:'Хорхе',  d:'Бильбао',      group:'men',   bots:['Рауль','Raul','Raúl']},
  {n:'Ирене',  d:'Пальма',       group:'women', bots:['Пепа']},
];
const aliases=new Map();
HEROES.forEach(({n,bots},id)=>{
  for(const name of [n,...bots])aliases.set(name.toLowerCase(),id);
});
function botHero(name){
  // Cup entries can be numbered, e.g. "Бот Рауль 22".
  const key=String(name??'').trim().toLowerCase().replace(/^бот\s+/,'').replace(/\s+\d+$/,'');
  return aliases.get(key);
}

// Resolve the entire lineup once, before instantiating any rigs. Human choices,
// authored career opponents and confirmed server snapshots always take priority.
export function lineupHeroes(seats){
  const used=new Set();
  const ids=seats.map(s=>{
    if(!s.fixed)return null;
    const id=rosterHero(s.hero);
    used.add(id);
    return id;
  });
  const preferred=seats.map(s=>s.fixed?undefined:botHero(s.name));
  const take=(i,id)=>{ids[i]=id;used.add(id)};
  // Reserve unique first choices before filling any gaps. Each group has
  // four rigs, so every remaining seat can use a distinct compatible model.
  preferred.forEach((id,i)=>{
    if(id!==undefined && !used.has(id))take(i,id);
  });
  preferred.forEach((id,i)=>{
    if(id===undefined || ids[i]!==null)return;
    const other=HEROES.findIndex((h,j)=>h.group===HEROES[id].group && !used.has(j));
    take(i,other<0?id:other);
  });
  // Unnamed placeholders and the practice launcher retain the previous rotation.
  seats.forEach((s,i)=>{
    if(ids[i]!==null)return;
    const first=rosterHero(s.hero,i);
    for(let n=0;n<rosterSize;n++){
      const id=(first+5*n)%rosterSize;
      if(!used.has(id)){take(i,id);break}
    }
  });
  return ids;
}
