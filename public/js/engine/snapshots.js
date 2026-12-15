// Shared-clock positions in metres. Only insert out-of-order packets that
// can still help with a nearby segment. Recycle the oldest slot at capacity.
export function insertSnapshot(b,t,x,z) {
  if(!Number.isFinite(t)||!Number.isFinite(x)||!Number.isFinite(z)) return false;
  let i=b.length;
  if(i && t<b[i-1].t-0.4) return false;
  while(i && b[i-1].t>t)i--;
  if((i && b[i-1].t===t) || (!i && b.length===40))return false;
  let v;
  if(b.length===40){v=b.shift();i--;}
  else v={};
  v.t=t;v.x=x;v.z=z;
  if(i===b.length)b.push(v);
  else b.splice(i,0,v);
  return true;
}

// Shape-preserving Hermite. At a reversal the tangent vanishes so the
// player stays inside both samples, even if they are unevenly spaced.
function slope(u,v) {return u*v<=0 ? 0 : 2*u*v/(u+v);}
function hermite(pr,a,c,nx,k,key) {
  const h=c.t-a.t, delta=(c[key]-a[key])/h;
  const m0=pr?slope((a[key]-pr[key])/(a.t-pr.t),delta):delta;
  const m1=nx?slope(delta,(nx[key]-c[key])/(nx.t-c.t)):delta;
  return a[key]+(c[key]-a[key])*k*k*(3-2*k)+h*k*(1-k)*((1-k)*m0-k*m1);
}

export function sampleRemote(p,rt,out) {
  const b=p.nb;
  if(!b?.length || !Number.isFinite(rt)) return false;
  let i=b.length-1;
  while(i && b[i].t>rt)i--;
  const a=b[i], pr=b[i-1], c=b[i+1];
  if(rt<=a.t) {out[0]=a.x;out[1]=a.z;}
  else if(c) {
    const k=(rt-a.t)/(c.t-a.t);
    out[0]=hermite(pr,a,c,b[i+2],k,'x');
    out[1]=hermite(pr,a,c,b[i+2],k,'z');
  } else {
    out[0]=a.x;out[1]=a.z;
    if(pr) {
      const dt=Math.min(0.16,rt-a.t), dx=a.x-pr.x, dz=a.z-pr.z;
      const scale=dt*(1-dt/0.32)/Math.max(a.t-pr.t,Math.hypot(dx,dz)/10);
      out[0]+=dx*scale;out[1]+=dz*scale;
    }
  }
  return true;
}

// Bound the presentation clock to 82–118% of simulation speed even if
// a remote player's interpolation buffer changes mid-flight.
export function advanceBallDelay(debt,target,dt){
  const delta=Math.min(.18,Math.max(0,target))-debt;
  const step=Math.max(0,dt)*.18;
  return Math.max(0,debt+Math.max(-step,Math.min(step,delta * -Math.expm1(-dt*5))));
}

// Finite-time critically damped correction. Flat initial derivative prevents
// a late shot from imparting a sudden extra velocity to the rendered ball.
export function ballCorrection(ms,tau) {
  const x=Math.max(0,ms)/tau;
  if (x>=3) return 0;
  const tail=Math.max(0,x-2);
  return (1+2*x)*Math.exp(-2*x)*(1-tail*tail*(3-2*tail));
}

// Snapshot timestamps and receipt times have separate origins, but identical
// units. Measure the variation in transit time once per source packet. A burst
// of extra server frames on contact is not network jitter.
export class Playout {
  constructor(){this.reset()}
  reset(){
    this.stamp=this.receipt=this.age=null;
    this.deferred=false;
    this.jitter=.006;
    this.target=.08;
  }
  observe(stamp,receipt,age,stalled=false){
    if(!Number.isFinite(stamp)||!Number.isFinite(receipt)||(this.stamp!=null && stamp<=this.stamp))return;
    const sent=this.stamp==null?0:stamp-this.stamp;
    const elapsed=receipt-this.receipt;
    this.stamp=stamp;this.receipt=receipt;
    if(stalled||elapsed<0){this.deferred=true;return}
    const skip=this.deferred;
    this.deferred=false;
    if(sent>.5 || (sent>0 && elapsed>.5)){this.jitter=.006;this.age=null}
    else if(sent>0 && !skip){
      const diff=Math.min(.14,Math.abs(elapsed-sent));
      this.jitter+=(diff-this.jitter)*(diff>this.jitter?.22:.07);
    }
    if(Number.isFinite(age)){
      const sample=Math.min(.35,Math.max(0,age));
      this.age=this.age==null?sample:this.age+(sample-this.age)*(sample>this.age?.24:.045);
    }
    // A normal update covers 50 ms. Reserve substantially more space only
    // when the arrival stream actually needs it.
    this.target=Math.min(.32,Math.max(.063,(this.age??.025)+.049+this.jitter*1.7));
  }
}
// Slew just the presentation of remote actors. A late clock sync may adjust
// serverNow between frames. Never feed a negative delta to the animation.
export function remoteTime(p,now,delay,dt){
  const wanted=now-delay,prev=p.lastRt;
  if(prev==null||Math.abs(wanted-prev)>.48)return wanted;
  const step=Math.max(0,dt);
  return prev+Math.max(.78*step,Math.min(1.18*step,wanted-prev));
}

// Bring the visual ball back to the physical path *by* the next impact.
// Otherwise a long correction makes it appear to bounce off thin air.
export function correctionDuration(events,elapsed,tau){
  for(const e of events){
    if(e.t<=elapsed || !['floor','glass','mesh','post','net','tape'].includes(e.type))continue;
    return Math.max(1,Math.min(tau,(e.t-elapsed)*1000/(3*1.18)));
  }
  return tau;
}
