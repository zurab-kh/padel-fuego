// The journal is local. It only records observed contacts from completed
// points, never a predicted landing or an unconfirmed online swing.
const empty=()=>Array(9).fill(0);
export class MatchBook {
  constructor(){this.reset()}
  reset(){
    this.shots=new Map();
    this.maps=[empty(),empty(),empty()];
    this.points=[];
    this.serve=[0,0];this.receive=[0,0];
    this.best=this.chain=this.longest=0;
    this.last=null;
    this.closedSeq=-1;
  }
  observe(shot){
    if(!shot?.p || !Number.isInteger(shot.s) || !Number.isInteger(shot.by))return;
    if(shot.s<=this.closedSeq)return;
    if(shot.sv && !this.shots.has(shot.s))this.shots.clear();
    // A contested hit may be re-assigned to the other partner.
    this.shots.set(shot.s,shot);
  }
  settle(msg,me,size){
    if(!msg || msg.id===this.last || me<0)return;
    this.last=msg.id;
    for(const s of this.shots.keys())this.closedSeq=Math.max(this.closedSeq,s);
    if(msg.k==='fault'||msg.k==='forfeit'||msg.w<0){this.shots.clear();return}
    const us=Math.floor(me/size),win=+(msg.w===us);
    if(!this.shots.size)return;
    for(const shot of this.shots.values()){
      const team=Math.floor(shot.by/size);
      if(shot.sv){
        const stat=team===us?this.serve:this.receive;
        stat[0]+=win;stat[1]++;
        continue;
      }
      const map=this.maps[shot.by===me?0:team===us?1:2];
      const x=shot.p[0]*(team===0?1:-1),z=Math.abs(shot.p[2]);
      if(!Number.isFinite(x+z) || z>10 || Math.abs(x)>5)continue;
      map[(z<10/3?0:z<20/3?3:6)+(x< -5/3?0:x<5/3?1:2)]++;
    }
    this.longest=Math.max(this.longest,this.shots.size);
    this.points.push(win);
    this.chain=win?this.chain+1:0;
    this.best=Math.max(this.chain,this.best);
    this.shots.clear();
  }
  finish(game,me,line,online){
    if(me<0 || game.practice || game.warmup || !this.points.length)return null;
    const pair=game.mode==='2v2',team=Math.floor(me/(pair?2:1));
    const mate=pair?game.slots[me^1]:null;
    const score=game.pts?game.score.p:game.score.g;
    return {
      date:Date.now(),city:game.city,online,
      mate:mate?.n||'',bot:mate?.k==='bot',line:pair?line:null,
      score:[score[team],score[1-team]],win:game.winner===2?null:game.winner===team,
      serve:this.serve,receive:this.receive,maps:this.maps,
      points:this.points,best:this.best,longest:this.longest
    };
  }
}
export function archive(records,record){
  return [record,...(Array.isArray(records)?records:[])].filter(r=>r &&
    Array.isArray(r.maps)&&r.maps.length===3&&r.maps.every(m=>Array.isArray(m)&&m.length===9)&&
    Array.isArray(r.score)&&Array.isArray(r.points)&&Array.isArray(r.serve)&&Array.isArray(r.receive)).slice(0,12);
}
export function pairTrend(records,record){
  if(!record.mate)return null;
  const same=records.filter(r=>r.mate===record.mate && r.bot===record.bot && r.online===record.online && r.date<=record.date);
  const previous=same.find(r=>r.date<record.date);
  return {games:same.length,wins:same.filter(r=>r.win===true).length,delta:previous?record.line-previous.line:null};
}
