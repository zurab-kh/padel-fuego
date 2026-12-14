import {clampHalf,isInside} from './bounds.js';

// The wire protocol carries absolute waypoints. Reapply the movement
// between waypoints from the server-accepted pose, including any unsent
// fraction of the present frame. This preserves manual input and inertia.
const CAPACITY=40;
export class MovementSync {
  constructor(){this.queue=[];this.reset();}

  reset(){
    this.queue.length=0;
    this.confirmed=-Infinity;
    this.dx=this.dz=0;
  }

  sent(ts,p){
    const q=this.queue;
    if(!Number.isFinite(ts) || ts<=(q.at(-1)?.ts??this.confirmed))return;
    const a=q.length<CAPACITY?{}:q.shift();
    a.ts=ts;a.x=p.x;a.z=p.z;
    q.push(a);
  }

  receive(ack,p,team){
    if(!p || !Array.isArray(ack) || ack.length!==3 || !ack.every(Number.isFinite))return;
    const [ts,x,z]=ack;
    if(ts<=this.confirmed)return;
    const q=this.queue,index=q.findIndex(a=>a.ts===ts);
    if(index<0)return; // pre-reload, previous rally, or expired history
    this.confirmed=ts;
    const projected={x,z,vx:0,vz:0};
    for(let i=index;i<q.length;i++){
      const next=q[i+1]||p, ox=projected.x,oz=projected.z;
      projected.x+=next.x-q[i].x;
      projected.z+=next.z-q[i].z;
      clampHalf(projected,team,ox,oz);
    }
    q.splice(0,index+1);
    this.dx=projected.x-p.x;this.dz=projected.z-p.z;
    const distance=Math.hypot(this.dx,this.dz);
    // At 50 Hz a superseded target can lag a normal sprint by ~10 cm.
    // Never interpolate across a solid pane on a hard resync.
    if(distance>.12 && (distance>1.5 || isInside(p.x,p.z)!==isInside(projected.x,projected.z))){
      p.x=projected.x;p.z=projected.z;
      this.dx=this.dz=0;
    }else if(distance<=.12)this.dx=this.dz=0;
  }

  step(p,team,dt){
    if(!p || !(dt>0) || !(this.dx || this.dz))return;
    const ox=p.x,oz=p.z;
    const k=-Math.expm1(-dt/.075);
    p.x+=k*this.dx;p.z+=k*this.dz;
    clampHalf(p,team,ox,oz);
    this.dx*=1-k;this.dz*=1-k;
    if(Math.hypot(this.dx,this.dz)<.001)this.dx=this.dz=0;
  }
}
