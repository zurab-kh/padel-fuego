import {normalizeRules} from './conditions.js';
import {validCity} from './tour.js';

export function voteResult(votes,home){
  const valid=votes.filter(Boolean);
  function top(values,fallback){
    const c=new Map();
    for(const v of values)c.set(v,(c.get(v)||0)+1);
    let winner=fallback,n=0;
    for(const [v,count] of c)if(count>n){winner=v;n=count}
    return winner;
  }
  const normalized=valid.map(normalizeRules);
  return {city:top(valid.map(v=>validCity(v.city)),home),surface:top(normalized.map(v=>v.surface),'club'),
    mod:top(normalized.map(v=>v.mod),'normal'),count:valid.length};
}
