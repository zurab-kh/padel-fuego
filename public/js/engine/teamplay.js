import {startingPositions} from './competition.js';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const buildOptions={
  role:['balance','net','defense','spin'],form:['classic','australian'],
  shape:['drop','round','diamond'],foam:['medium','soft','hard'],
  shoes:['all','grip','light'],wrap:['stock','ice','coral','gold'],uniform:['stock','ice','coral'],
  cheer:['vamos','clap','fire']
};
export function cleanBuild(raw){
  const out={};
  for(const [k,v] of Object.entries(buildOptions))out[k]=v.includes(raw?.[k])?raw[k]:v[0];
  return out;
}
export function playerBuild(rk,build){
  if(!build)return rk;
  const {role,shape,foam}=build;
  const pow=Number(shape==='diamond')-Number(shape==='round');
  const rigid=Number(foam==='hard')-Number(foam==='soft');
  const net=Number(role==='net'),back=Number(role==='defense'),spin=Number(role==='spin');
  return {...rk,pow:(rk.pow||0)+pow+.5*rigid+.5*net-.5*back,
    swt:(rk.swt||0)-pow-.5*rigid+.5*back-.5*spin,
    ctl:(rk.ctl||0)-.5*net,spn:(rk.spn||0)+.5*spin};
}
export function energyStep(e,vx,vz,dt){
  const run=clamp(Math.hypot(vx,vz)/5.6,0,1);
  return clamp((e??1)+clamp(dt,0,.25)*(.115*(1-run)-.095*run*run),0,1);
}
export function moveScale(e,build){
  return (1-.08*clamp((.36-(e??1))/.36,0,1))*
    (build?.shoes==='light'?1.025:build?.shoes==='grip'?.975:1);
}
export function shoeGrip(build){
  return build?.shoes==='grip'?1.08:build?.shoes==='light'?.92:1;
}
// Final quality can only fall. A claimed timing cannot convert a bad hit
// into a winner, and the face must have already intersected the ball.
export function shotQuality(base,impact,p,timing){
  if(!impact||base==='stretch')return base;
  const t=Number.isFinite(timing)?clamp(Math.abs(timing),0,1):0;
  const run=clamp(Math.hypot(p.vx||0,p.vz||0)/5.6,0,1);
  const miss=Math.hypot(impact.x||0,impact.y||0);
  const quality=.45*Math.exp(-((t/.095)**2))+.3*Math.exp(-((miss/.058)**2))+.15*(1-run)+.1*(p.energy??1);
  return quality<.31?'stretch':base==='perfect' && quality<.62?'good':base;
}
export const dive=Object.freeze({seconds:.30,speed:8.1});
export function canDive(g,slot,team,charge){
  const s=g.slots[slot];
  return !g.competitive && charge>=1 && (s?.build||s?.[7])?.role==='defense' &&
    g.phase==='rally' && !!g.shot && g.shot.team!==team && !g.shot.sv;
}
export function arcadeSkill(build,fx,spin,kind){
  if(fx==='fire' && build?.role==='spin' && kind!=='serve')return {fx:'',spin:spin<0?-5:5};
  return {fx,spin};
}

export function formationPositions(count,srv,points,slots){
  const state=startingPositions(count,srv,points);
  if(count!==4)return state;
  const server=slots?.[srv],form=(server?.build||server?.[7])?.form;
  // Default formation keeps the partner on the opposite side.
  // Australian locks the net player to their lane through service changes.
  if(form){
    const x=state.positions[srv][0],partner=srv^1;
    const lane=(partner%2?-1:1)*(partner<2?1:-1);
    state.positions[partner][0]=form==='australian'?
      lane*(lane===Math.sign(x)?3:2.3):-Math.sign(x)*2.3;
  }
  return state;
}
export function applyCall(g,slot,code,now){
  if(!g.traj || g.phase!=='rally' || g.slots.length!==4)return false;
  const handoff=code==='mine'||code==='yours';
  if(handoff && (g.shot.sv||g.shot.team===Math.floor(slot/2)))return false;
  const mate=slot^1;
  if(g.slots[mate].k==='human'||g.slots[mate][0])return false;
  g.traj.call={slot:mate,code};
  if(g.planBots && handoff){
    g.planBots(now,true);
    if(code==='mine')g.plan=null;
  }
  return true;
}
export function pairShape(a,b){
  const width=Math.abs(a.x-b.x),depth=Math.abs(a.z-b.z);
  const spacing=clamp(1-Math.max(0,Math.abs(width-4.3)-1)/2.4,0,1);
  const line=clamp(1-Math.max(0,depth-1.6)/3.3,0,1);
  const together=a.vz*b.vz>1.5 && Math.abs(a.vz-b.vz)<2.5;
  return {quality:spacing*line,together};
}
export class Chemistry{
  constructor(){this.reset()}
  reset(){this.seconds=this.shape=this.sync=this.meter=this.high=this.shared=0;this.last=null;this.seen=0;this.rid=-1;}
  tick(g,players,me,dt){
    if(me<0||g.mode!=='2v2'||g.phase!=='rally'||g.warmup||!g.shot||!players[me^1])return;
    if(this.rid!==g.rid){this.last=null;this.rid=g.rid;this.seen=-1;}
    const {quality,together}=pairShape(players[me],players[me^1]);
    const d=Math.min(dt,.1);
    this.seconds+=d;this.shape+=quality*d;
    if(together && quality>.6){this.sync+=d;this.meter+=d*.06}
    const sh=g.shot;
    if(sh.s!==this.seen){
      this.seen=sh.s;
      if(sh.by===me || sh.by===(me^1)){
        if(this.last!==null && this.last!==sh.by){this.shared++;this.meter+=.12*quality+.06}
        if(sh.kind==='bajada'||Math.abs(sh.p[0])>5)this.meter+=.16;
        this.last=sh.by;
      }
    }
    this.meter=Math.min(1,this.meter);
    this.high=Math.max(this.high,this.meter);
  }
  result(){return Math.round(100*this.shape/Math.max(.001,this.seconds))}
}
