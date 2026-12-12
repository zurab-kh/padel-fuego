export const division = r => r>=1600?'Мастер':r>=1400?'Алмаз':r>=1200?'Золото':r>=1000?'Серебро':'Бронза';

// Each point rotates the service box. Doubles partners keep their lane.
export function startingPositions(count,srv,points) {
  const size=count/2, team=Math.floor(srv/size), sign=1-team*2;
  const even=(points[0]+points[1])%2===0;
  const x=2.3*sign*(even?1:-1);
  const receiver=(1-team)*size+(even||size===1?0:1);
  const positions=Array(count);
  positions[srv]=[x,sign*7.6];
  positions[receiver]=[-x,-sign*8.6];
  if(size===2) {
    const lane=(srv%2?1:-1)*sign;
    positions[srv^1]=[lane*(Math.sign(x)===lane?3:2.3),sign*3.6];
    positions[receiver^1]=[x,-sign*7];
  }
  return {positions,receiver};
}

// Mutates only the score fields. This is shared by the browser and the server.
export function point(state,winner,size) {
  let {p,g,tb}=state.score;
  const pass=()=>{
    const team=Math.floor(state.srv/size);
    state.tsi[team]=(state.tsi[team]+1)%size;
    state.srv=(1-team)*size+state.tsi[1-team];
  };
  p[winner]++;
  const total=p[0]+p[1];
  if(state.pts) {
    if(total>=state.pts)state.winner=p[0]===p[1]?2:p[0]>p[1]?0:1;
    else if(total%2===0)pass();
    return state.winner>=0?'match':'point';
  }
  if(tb ? p[winner]<7 || p[winner]-p[1-winner]<2 : p[winner]<4) {
    if(tb && total%2===1)pass();
    return 'point';
  }
  g[winner]++;
  state.score.p=[0,0];
  state.score.tb=false;
  if(!tb)pass();
  if(tb || (g[winner]>=state.len && g[winner]-g[1-winner]>=2)) {
    state.winner=winner;
    return 'match';
  }
  state.score.tb=g[0]===state.len && g[1]===state.len;
  return 'game';
}

export function shotRandom(seed) {
  let v=seed>>>0;
  return ()=>{v=(Math.imul(v,1664525)+1013904223)>>>0;return v/4294967296};
}
