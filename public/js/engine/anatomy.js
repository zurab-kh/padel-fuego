import {Matrix4,Vector3} from './core/index.js';

const clamp=x=>Math.min(1,Math.max(0,x));
const ramp=x=>{const t=clamp(x);return t*t*(3-2*t)};
const bulge=(u,centre,radius)=>ramp(1-Math.abs(u-centre)/radius);

// The knee joint is up to 35 mm in front of the centre of its cross
// section. Scaling about the bone alone pushes the shin through the knee.
// Estimate the soft-tissue centre from both flanks, independently per limb.
function section(){
  return {left:Infinity,right:-Infinity,back:Infinity,front:-Infinity,n:0};
}
function include(r,x,z){
  r.left=Math.min(r.left,x);r.right=Math.max(r.right,x);
  r.back=Math.min(r.back,z);r.front=Math.max(r.front,z);r.n++;
}
function centre(r,side,forward){
  if(r.n<5)return new Vector3();
  return side.clone().multiplyScalar((r.left+r.right)/2)
    .addScaledVector(forward,(r.back+r.front)/2);
}

function frame(start,end,sign){
  const origin=start.getWorldPosition(new Vector3());
  const axis=end.getWorldPosition(new Vector3()).sub(origin);
  const length=axis.length();
  axis.normalize();
  const outside=new Vector3(-axis.y,axis.x,0).normalize().multiplyScalar(sign);
  const front=new Vector3(0,0,1).addScaledVector(axis,-axis.z).normalize();
  return {origin,axis,length,outside,front};
}

// In the bind pose, each side has its own longitudinal, lateral and
// anterior axes. This supports both the A- and T-posed source skeletons.
function measure(mesh,position,bind){
  const {bones}=mesh.skeleton;
  const {skinIndex:j,skinWeight:w}=mesh.geometry.attributes;
  const bonesToFrames=[];
  const limbs=[];
  for(const name of ['Left','Right'])for(const arm of [true,false]){
    const find=part=>bones.find(b=>b.name.endsWith(name+part));
    const a=find(arm?'Arm':'UpLeg'),b=find(arm?'ForeArm':'Leg'),c=find(arm?'Hand':'Foot');
    if(!a||!b||!c)continue;
    const sign=name==='Left'?1:-1;
    const upper=frame(a,b,sign),lower=frame(b,c,sign);
    if(upper.length<.05||lower.length<.05)continue;
    const limb={arm,upper,lower,joint:section(),belly:section()};
    limbs.push(limb);
    bonesToFrames[bones.indexOf(a)]={limb,frame:upper};
    bonesToFrames[bones.indexOf(b)]={limb,frame:lower};
    const finger=arm&&c.children.find(node=>node.isBone);
    if(finger){
      const hand=frame(c,finger,sign);
      if(hand.length>.035)bonesToFrames[bones.indexOf(c)]={hand:true,frame:hand};
    }
  }
  const p=new Vector3();
  for(let i=0;i<position.count;i++){
    let best=i*4;
    for(let k=best+1;k<4*i+4;k++)if(w.array[k]>w.array[best])best=k;
    const limb=bonesToFrames[j.array[best]]?.limb;
    if(!limb)continue;
    const f=limb.lower;
    p.fromBufferAttribute(position,i).applyMatrix4(bind).sub(f.origin);
    const u=p.dot(f.axis)/f.length;
    const r=Math.abs(u)<.095?limb.joint:Math.abs(u-.36)<.12?limb.belly:null;
    if(r)include(r,p.dot(f.outside),p.dot(f.front));
  }
  for(const limb of limbs){
    const {upper,lower,joint,belly}=limb;
    const a=centre(joint,lower.outside,lower.front),b=centre(belly,lower.outside,lower.front);
    for(const f of [upper,lower]){
      f.jointX=a.dot(f.outside);f.jointZ=a.dot(f.front);
      f.bellyX=b.dot(f.outside);f.bellyZ=b.dot(f.front);
    }
  }
  return bonesToFrames;
}

// Transport the existing artist normals with the area-weighted change in
// adjacent face normals. Keep unmodified skin, mouth, fingers and UV splits.
function updateNormals({index,attributes:{position,normal}},before,moved){
  if(!normal||!index)return;
  const {array:ids}=index,correction=new Float32Array(position.count*4);
  const a=new Vector3(),u=new Vector3(),v=new Vector3(),d=new Vector3();
  function area(out,points,i,j,k){
    a.fromArray(points,3*i);
    u.fromArray(points,3*j).sub(a);
    v.fromArray(points,3*k).sub(a);
    return out.crossVectors(u,v);
  }
  const prev=new Vector3();
  for(let i=0;i<ids.length;i+=3){
    const j=ids[i],k=ids[i+1],l=ids[i+2];
    if(!moved[j]&&!moved[k]&&!moved[l])continue;
    const weight=area(prev,before,j,k,l).length();
    if(weight<1e-10)continue;
    area(d,position.array,j,k,l).normalize().multiplyScalar(weight).sub(prev);
    for(let n=i;n<i+3;n++){
      const offset=ids[n]*4;
      correction[offset]+=d.x;
      correction[offset+1]+=d.y;
      correction[offset+2]+=d.z;
      correction[offset+3]+=weight;
    }
  }
  for(let i=0;i<normal.count;i++){
    const weight=correction[4*i+3];
    if(!moved[i]||!weight)continue;
    a.fromBufferAttribute(normal,i).addScaledVector(d.fromArray(correction,4*i),1/weight).normalize();
    normal.setXYZ(i,a.x,a.y,a.z);
  }
  normal.needsUpdate=true;
}

// Skin is altered only once, before the rig is copied. Retain all original
// weights, seam pairs, bone lengths and end effectors.
export function fitLimbs(mesh){
  const {position,skinWeight:w,skinIndex:j}=mesh.geometry.attributes;
  const {bones,boneInverses}=mesh.skeleton;
  const bind=new Matrix4().multiplyMatrices(bones[0].matrixWorld,boneInverses[0]).multiply(mesh.bindMatrix);
  const inverse=bind.clone().invert();
  const frames=measure(mesh,position,bind);
  const before=position.array.slice(),moved=new Uint8Array(position.count);
  const origin=new Vector3(),p=new Vector3(),delta=new Vector3();
  for(let i=0;i<position.count;i++){
    origin.fromBufferAttribute(position,i).applyMatrix4(bind);
    // The following pass owns the shoes. Fade out before the ankle.
    if(origin.y<=.178)continue;
    delta.set(0,0,0);
    for(let k=4*i;k<4*i+4;k++){
      const seg=frames[j.array[k]],weight=w.array[k];
      if(!seg||!weight)continue;
      const {limb,frame:f}=seg;
      p.subVectors(origin,f.origin);
      const along=p.dot(f.axis),u=along/f.length;
      // Preserve the grip fit at the base of each palm.
      if(seg.hand){
        const scale=-.055*ramp((u+.05)/.26)*(1-ramp((u-.18)/.29));
        delta.addScaledVector(p.addScaledVector(f.axis,-along),weight*scale);
        continue;
      }
      const upper=f===limb.upper;
      const t=upper?u-1:u;
      if(t< -1.05||t>1)continue;
      const belly=ramp(t/.36);
      const proximal=ramp((t+.66)/.56);
      const cx=proximal*(f.jointX+(f.bellyX-f.jointX)*belly);
      const cz=proximal*(f.jointZ+(f.bellyZ-f.jointZ)*belly);
      const x=p.dot(f.outside)-cx,z=p.dot(f.front)-cz;
      const joint=bulge(t,0,.24);
      let dx,dz;
      if(limb.arm){
        const outside=ramp((x+.012)/.05),front=ramp((z+.014)/.05);
        const shoulder=bulge(t,-.78,.26)*outside;
        const biceps=bulge(t,-.44,.32)*front;
        const triceps=bulge(t,-.55,.34)*(1-front);
        const forearm=bulge(t,.27,.25);
        const wrist=ramp((t-.36)/.39)*(1-ramp((t-.77)/.19));
        dx=x*(.052*shoulder-.071*joint+.023*forearm-.09*wrist)-.18*cx*joint;
        dz=z*(.048*biceps+.036*triceps-.085*joint*front+.04*forearm-.092*wrist);
      }else{
        // Broader lower medial head of the calf, flatter front of the shin.
        const medial=1-ramp((x+.022)/.044),back=1-ramp((z+.04)/.065);
        const calf=bulge(t,.30+.09*medial,.27);
        const achilles=ramp((t-.40)/.33)*(1-ramp((t-.76)/.15));
        const thigh=ramp((t+.58)/.28)*(1-ramp((t+.17)/.17));
        const patella=bulge(t,-.01,.16)*bulge(x,0,.044)*(1-back);
        dx=x*(-.032*thigh-.112*joint+.032*calf-.112*achilles)-.15*cx*joint;
        dz=z*(-.037*thigh-.086*joint+.042*calf*back-.088*achilles)
          +.003*patella-.132*cz*joint;
      }
      delta.addScaledVector(f.outside,dx*weight).addScaledVector(f.front,dz*weight);
    }
    delta.multiplyScalar(ramp((origin.y-.178)/.052));
    const length=delta.length();
    if(length<1e-8)continue;
    if(length>.009)delta.multiplyScalar(.009/length);
    p.copy(origin).add(delta).applyMatrix4(inverse);
    position.setXYZ(i,p.x,p.y,p.z);
    moved[i]=1;
  }
  position.needsUpdate=true;
  updateNormals(mesh.geometry,before,moved);
}
