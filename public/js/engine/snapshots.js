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
