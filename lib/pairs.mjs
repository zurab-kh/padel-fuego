import {createHash} from 'node:crypto';
const idFor=ids=>createHash('sha256').update(JSON.stringify([...ids].sort())).digest('hex').slice(0,24);
export function settlePairs(store,g){
  if(!g.ranked || g.size!==2 || g.winner<0 || g.winner>1 || !g.entries?.every(e=>e.uid))return;
  const pairs=[0,2].map(i=>{
    const ids=g.entries.slice(i,i+2).map(p=>p.uid),id=idFor(ids);
    return {...(store.get('pair',id) || {rating:1000,played:0,wins:0}),id,ids};
  });
  if(g.id && pairs.some(p=>p.last===g.id))return;
  const delta=Math.round(24*(Number(g.winner===0)-1/(1+10**((pairs[1].rating-pairs[0].rating)/400))));
  pairs.forEach((p,i)=>{
    p.rating=Math.max(100,p.rating+(i===0?delta:-delta));
    p.wins+=Number(g.winner===i);p.played++;p.last=g.id;
    store.put('pair',p.id,p);
  });
}
export function pairStandings(store,user){
  if(!user?.id)return [];
  return store.all('pair').filter(p=>p.ids.includes(user.id))
    .sort((a,b)=>b.played-a.played || b.rating-a.rating).slice(0,8)
    .map(p=>({partner:store.get('user',p.ids.find(id=>id!==user.id))?.name||'Напарник',
      rating:p.rating,played:p.played,wins:p.wins}));
}
