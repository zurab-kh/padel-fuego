import {Group,Matrix4,Vector3} from './core/index.js';

const names=['Little','Ring','Middle','Index','Thumb'];
const clamp=x=>Math.max(0,Math.min(1,x));
const percentile=(sorted,u)=>sorted[Math.floor((sorted.length-1)*u)];

// Fit before cloning a player. Use the original outstretched coordinates
// for finger assignment and the final (curled or open) mesh for pivots.
// The old Middle4 marker stays in place for the ball-in-palm animation.
export function bindDigits(frame,records,right){
  const {hand,boneBind,f,n,t}=frame;
  const points=records.filter(r=>r.wh>.62 && r.u>0);
  if(points.length<30)return;
  const lengths=points.map(r=>r.u).sort((a,b)=>a-b);
  const length=percentile(lengths,.985);
  const tips=points.filter(r=>r.u>length*.7).map(r=>r.w).sort((a,b)=>a-b);
  const lo=percentile(tips,.015),hi=percentile(tips,.985);
  if(!(hi-lo>.008))return;
  const buckets=names.map(()=>[]);
  for(const r of points){
    const across=(r.w-lo)/(hi-lo);
    const thumb=r.digit!=null?r.digit===4:across>.96 && r.u<.71*length;
    if(r.m.geometry.attributes.digit && (r.digit==null || (thumb && r.u<length*.28)))continue;
    if(r.u<length*(thumb?.12:.36))continue;
    const digit=r.digit??(thumb?4:Math.min(3,Math.floor(clamp(across)*4)));
    r.p=new Vector3().fromBufferAttribute(r.m.geometry.attributes.position,r.i).applyMatrix4(r.toLocal);
    r.along=thumb?Math.hypot(r.w-(hi+lo)/2,r.u-.11*length):r.u;
    buckets[digit].push(r);
  }
  const flex=f.clone().cross(n).normalize();
  const links=[],inverse=[];
  for(let d=0;d<5;d++){
    const list=buckets[d].sort((a,b)=>a.along-b.along);
    const thumb=d===4;
    const first=thumb?(list[0]?.along||0):length*.43;
    const end=Math.max(first+.015,list.at(-1)?.along||length);
    const range=end-first;
    const axis=thumb?t.clone().cross(n).normalize():flex;
    let parent=hand;
    const last=new Vector3();
    for(let j=0;j<3;j++){
      const pivot=new Vector3(),u=[0,.44,.74][j];
      let total=0;
      for(const r of list){
        const w=Math.exp(-(((r.along-first)/range-u)**2)*85);
        pivot.addScaledVector(r.p,w);
        total+=w;
      }
      if(total>1e-6)pivot.divideScalar(total);
      else pivot.copy(f).multiplyScalar(first+range*u).addScaledVector(t,lo+(hi-lo)*(.125+.25*d));
      const bone=new Group();
      bone.name='Fuego'+(right?'Right':'Left')+names[d]+(j+1);
      bone.isBone=true;
      bone.position.copy(pivot).sub(last);
      bone.userData.digit={d,j,right,axis};
      parent.add(bone);parent=bone;last.copy(pivot);
      links.push(bone);
      inverse.push(boneBind.clone().multiply(new Matrix4().setPosition(pivot)).invert());
    }
  }
  for(const mesh of new Set(points.map(r=>r.m))){
    const sk=mesh.skeleton,base=sk.bones.length,palm=sk.bones.indexOf(hand);
    const {skinIndex:ids,skinWeight:weights}=mesh.geometry.attributes;
    for(let d=0;d<5;d++){
      const list=buckets[d];
      if(!list.length)continue;
      const start=d===4?list[0].along:length*.43,span=Math.max(.015,list.at(-1).along-start);
      for(const r of list){
        if(r.m!==mesh)continue;
        const u=(r.along-start)/span;
        const k=r.i*4;
        const j=u<.37?0:u<.68?1:2;
        const blend=clamp((u-[0,.37,.68][j])/.13);
        const index=base+3*d+j;
        ids.array[k]=j?index-1:palm;ids.array[k+1]=index;
        ids.array[k+2]=ids.array[k+3]=0;
        weights.array[k]=1-blend;weights.array[k+1]=blend;
        weights.array[k+2]=weights.array[k+3]=0;
      }
    }
    mesh.bind(sk.bones.concat(links),sk.boneInverses.concat(inverse));
  }
}

export function animateHands(pm,s,dt){
  if(!pm.digits){
    pm.digits=[];
    pm.model.traverse(o=>{if(o.userData.digit)pm.digits.push(o)});
    pm.squeeze=0;
    pm.curls=new Float32Array(5);
  }
  // Load the fingers before impact. A soft block stays loose for longer.
  const effort=clamp(((s.effort??1)-.8)*2.5);
  const pulse=s.contact*s.profile.grip*(.87+.28*effort);
  const shock=s.t>=0?(s.action?.contact?.impulse||0)*.085*Math.exp(-16*s.t):0;
  const demand=clamp((.15+.18*effort)*s.load+pulse+.24*s.through+shock);
  pm.squeeze+=(demand-pm.squeeze)*(1-Math.exp(-dt*(demand>pm.squeeze?38:14)));
  // Little and ring fingers anchor the handle, index and thumb guide it.
  for(let d=0;d<5;d++){
    const current=pm.curls[d];
    const rate=demand>current?53-d*6:12+d*2;
    pm.curls[d]+=(demand-current)*(1-Math.exp(-dt*rate));
  }
  for(const bone of pm.digits){
    const {right,d,j,axis}=bone.userData.digit;
    // Right-hand rest geometry already wraps the handle. Only release
    // outward from that stop. The free hand opens during the take-back.
    const curl=right?(pm.studioRig?-.026:-.09)*(1-pm.curls[d]):.14+.08*s.through-.12*s.load+.06*s.serveReady+.04*(s.run||0)+s.twoHand*(.28+.12*pulse);
    const weight=d===4?.65:1.13-d*.11;
    const angle=Math.max(-.12,Math.min(.29+(right?0:.23*s.twoHand),curl*weight*(j===1?1.12:j===2?.62:1)));
    bone.quaternion.setFromAxisAngle(axis,angle);
  }
}
