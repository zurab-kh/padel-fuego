// Damped secondary motion in world metres. Four lanes per response are
// packed directly into the per-draw uniform block, including wave phase.
export function makeMotion() {
  return { offset:new Float32Array(8), velocity:new Float32Array(8) };
}

export function advanceMotion(motion, dt, ax, az, vx, vz, turn) {
  if (!(dt>0)) return;
  const x=motion.offset, v=motion.velocity;
  if (dt>0.2) { x.fill(0);v.fill(0);return; }
  const speed=Math.min(9,Math.hypot(vx,vz));
  const n=Math.ceil(dt*120), h=dt/n;
  for(let i=0;i<n;i++) {
    for(let k=0;k<=4;k+=4) {
      const w=k?21:34, drag=k?0.35:0.65, cap=k?0.027:0.016;
      x[k+3]=(x[k+3]+h*(6+speed*3.2))%(Math.PI*2);
      const flutter=Math.sin(x[k+3])*speed;
      for(let j=0;j<3;j++) {
        const a=j===1 ? flutter*0.55 :
          (j===0 ? -ax-vx*drag-vz*turn*0.12 : -az-vz*drag+vx*turn*0.12);
        const p=k+j;
        v[p]+=h*(a*0.55-w*w*x[p]-1.3*w*v[p]);
        x[p]+=v[p]*h;
        if(Math.abs(x[p])>cap) {x[p]=Math.sign(x[p])*cap;v[p]=0;}
      }
    }
  }
}

// The rigs are single meshes. Pin the neckline, face, limbs and waistband.
// Infer continuous weights from bind-pose height, depth and bone influences.
const ramp=t=>Math.max(0,Math.min(1,t));
export function motionMasks(y,z,torso,head,out,k) {
  out[k]=torso*ramp((y-0.49)*26)*ramp((0.76-y)*6);
  out[k+1]=head*ramp((y-0.865)*24)*ramp((0.018-z)*24)*
    Math.max(ramp((y-0.949)*28),ramp((-z-0.029)*38));
}
