import {solveLimb} from './limb.js';
import {Float32BufferAttribute,Matrix4,Quaternion,Vector3} from './core/index.js';
import {pinFoot} from './stride.js';

const up=new Vector3(0,1,0);
const clamp=v=>Math.max(0,Math.min(1,v));
const smooth=v=>clamp(v)**2*(3-2*clamp(v));

// Reshape the soft tissue in bind space. Radial corrections do not alter
// segment lengths, joint locations or the centre of the gripping palm.
function fitLimbs(mesh){
  const {position,skinWeight,skinIndex}=mesh.geometry.attributes;
  const {bones,boneInverses}=mesh.skeleton;
  const segments=bones.map((b,i)=>{
    const type=b.name.match(/(UpLeg|ForeArm|Leg|Hand)$/)?.[1];
    const end=b.children.find(c=>c.isBone);
    if(!type || !end)return null;
    const origin=b.getWorldPosition(new Vector3());
    const axis=end.getWorldPosition(new Vector3()).sub(origin);
    const length=axis.length();
    if(length<.035)return null;
    const matrix=new Matrix4().multiplyMatrices(b.matrixWorld,boneInverses[i]).multiply(mesh.bindMatrix);
    return {type,axis:axis.normalize(),length,origin,matrix,inverse:matrix.clone().invert()};
  });
  const point=new Vector3(),radial=new Vector3(),result=new Vector3(),source=new Vector3();
  for(let i=0;i<position.count;i++){
    source.fromBufferAttribute(position,i);result.copy(source);
    for(let j=0;j<4;j++){
      const index=i*4+j,s=segments[skinIndex.array[index]];
      if(!s)continue;
      const weight=skinWeight.array[index]/(skinWeight.normalized?255:1);
      if(!weight)continue;
      point.copy(source).applyMatrix4(s.matrix);
      radial.subVectors(point,s.origin);
      const along=radial.dot(s.axis),u=along/s.length;
      radial.addScaledVector(s.axis,-along);
      const ramp=smooth((u+.05)/.26)*(1-smooth((u-.75)/.27));
      let delta=0;
      if(s.type==='Leg')delta=.032*Math.sin(2*Math.PI*u)-.062*smooth((u-.27)/.45);
      if(s.type==='UpLeg')delta=-.042*smooth((u-.22)/.43);
      if(s.type==='ForeArm')delta=.026-.106*smooth((u-.23)/.55);
      if(s.type==='Hand')delta=-.055*(1-smooth((u-.18)/.29));
      point.addScaledVector(radial,delta*ramp).applyMatrix4(s.inverse).sub(source);
      result.addScaledVector(point,weight);
    }
    position.setXYZ(i,result.x,result.y,result.z);
  }
}

// Keep the artist's textured sneakers. Work once per source GLB in metres,
// before cloning the rig. The packed position attribute is in mesh units.
export function fitShoes(root){
  root.updateMatrixWorld(true);
  root.traverse(mesh=>{
    if(!mesh.isSkinnedMesh || mesh.geometry.userData.fitted)return;
    fitLimbs(mesh);
    const geo=mesh.geometry,pos=geo.attributes.position;
    const {bones,boneInverses}=mesh.skeleton;
    const p=new Vector3(),delta=new Vector3();
    const shoe=new Float32Array(pos.count*2).fill(1);
    for(const side of ['Left','Right']){
      const index=bones.findIndex(b=>b.name.endsWith(side+'Foot'));
      const foot=bones[index],toe=foot?.children.find(b=>b.isBone);
      if(!toe)continue;
      const ankle=foot.getWorldPosition(new Vector3());
      const axis=toe.getWorldPosition(new Vector3()).sub(ankle);
      axis.y=0;axis.normalize();
      const lateral=up.clone().cross(axis);
      const toWorld=new Matrix4().multiplyMatrices(foot.matrixWorld,boneInverses[index]).multiply(mesh.bindMatrix);
      const inverse=toWorld.clone().invert();
      const vertices=[];
      let heel=Infinity,tip=-Infinity,inner=Infinity,outer=-Infinity;
      for(let i=0;i<pos.count;i++){
        p.fromBufferAttribute(pos,i).applyMatrix4(toWorld);
        if(p.y>ankle.y+0.02 || p.x*ankle.x<0)continue;
        const h=p.y;
        p.sub(ankle);
        const x=p.dot(lateral),z=p.dot(axis);
        if(Math.abs(x)>0.15 || Math.abs(z)>0.30)continue;
        vertices.push({i,h,x,z});
        if(h>0.08)continue;
        heel=Math.min(heel,z);tip=Math.max(tip,z);
        inner=Math.min(inner,x);outer=Math.max(outer,x);
      }
      if(!(tip-heel>0.15 && outer-inner>0.05))continue;
      const leg=foot.position.length()+foot.parent.position.length();
      const length=Math.max(.232,Math.min(.267,leg*.338));
      const sx=Math.min(1,0.101/(outer-inner)),sz=Math.min(1,length/(tip-heel));
      for(const {i,h,x,z} of vertices){
        const blend=smooth((ankle.y+0.02-h)/0.08);
        shoe[2*i]=(z-heel)/(tip-heel);
        shoe[2*i+1]=h;
        delta.copy(lateral).multiplyScalar((x-(inner+outer)/2)*(sx-1))
          .addScaledVector(axis,(z-(heel+tip)/2)*(sz-1));
        p.fromBufferAttribute(pos,i).applyMatrix4(toWorld).addScaledVector(delta,blend).applyMatrix4(inverse);
        pos.setXYZ(i,p.x,p.y,p.z);
      }
    }
    geo.setAttribute('shoe',new Float32BufferAttribute(shoe,2));
    pos.needsUpdate=true;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData.fitted=true;
  });
}

// Sample the ankle frame in the model's rest pose. Each rig has a different
// foot pitch, toe-out angle and ankle height above the bottom of its shoe.
export function createStance(b){
  if(!b.Hips)return null;
  const legs=[];
  for(const side of ['Left','Right']){
    const upper=b[side+'UpLeg'],lower=b[side+'Leg'],foot=b[side+'Foot'];
    const toe=foot?.children.find(o=>o.isBone);
    if(!upper||!lower||!toe)return null;
    const ankle=foot.getWorldPosition(new Vector3());
    const axis=toe.getWorldPosition(new Vector3()).sub(ankle);
    const q=foot.getWorldQuaternion(new Quaternion());
    const bind=new Quaternion().setFromAxisAngle(up,-Math.atan2(axis.x,axis.z)).multiply(q);
    const hip=upper.getWorldPosition(new Vector3());
    const inv=q.clone().invert();
    axis.y=0;axis.normalize();
    const sole=z=>axis.clone().multiplyScalar(z).addScaledVector(up,-ankle.y).applyQuaternion(inv);
    legs.push({upper,lower,foot,toe,heel:sole(-0.06),tip:sole(0.17),sign:side==='Left'?1:-1,bind,height:ankle.y,
      toeQ:toe.quaternion.clone(),hipY:hip.y,
      goal:new Vector3(),orientation:new Quaternion(),anchor:{}});
  }
  const bones=legs.flatMap(l=>[l.upper,l.lower,l.foot,l.toe]);
  return {legs,bones,rest:bones.map(b=>b.quaternion.clone()),hips:new Vector3(),
    pelvis:b.Hips.quaternion.clone(),pelvisPre:new Quaternion(),saved:false};
}

export function resetStance(s,hips){
  if(!s?.saved)return;
  hips.position.copy(s.hips);hips.quaternion.copy(s.pelvisPre);
  for(let i=0;i<s.bones.length;i++)s.bones[i].quaternion.copy(s.rest[i]);
  s.saved=false;
}

const hip=new Vector3(),rayFoot=new Vector3(),goal=new Vector3(),pole=new Vector3();
const q=new Quaternion(),parent=new Quaternion(),heading=new Quaternion();
export function plantLegs(pm,st,dt,yaw,jump){
  const s=pm.stance;
  if(!s)return;
  const hips=pm.bones.Hips,sp=st.speed||0;
  // Release the two planted feet into a real stride or jump.
  const still=1-smooth((sp-0.12)/1.15);
  s.idle=s.idle===undefined || dt>0.1?still:s.idle+(still-s.idle)*(1-Math.exp(-dt*23));
  // The airborne ankle targets travel with the centre of mass. Dropping
  // IK mid-jump would expose the vertical root motion of the source clip.
  const air=smooth(jump/.13);
  const stand=Math.max(s.idle,air)*(1-(pm.celeW||0))*(1-smooth(Math.abs(st.mood||0)*2));
  s.hips.copy(hips.position);s.pelvisPre.copy(hips.quaternion);
  for(let i=0;i<s.bones.length;i++)s.rest[i].copy(s.bones[i].quaternion);
  s.saved=true;
  // During a stationary stroke the pelvis rotates over planted shoes.
  // Unlock on a step or jump, then settle the heel before the next turn.
  const held=stand>.45 && (pm.swingRig?.weight||0)>.06;
  if(s.soleYaw===undefined||dt>.12||jump>.015||sp>1.3)s.soleYaw=yaw;
  if(!held)s.soleYaw+=(yaw-s.soleYaw)*(1-Math.exp(-dt*12));
  heading.setFromAxisAngle(up,s.soleYaw);
  const preview=!!st.preview;
  // Absorb a change of direction through the outside leg. Filter load
  // separately so short corrections from online snapshots cannot snap a knee.
  const forward=Math.sin(yaw),side=Math.cos(yaw);
  const impulse=preview?0:((pm.ax||0)*side-(pm.az||0)*forward);
  const load=Math.max(-1,Math.min(1,-impulse/14))*(1-smooth(jump/.025));
  s.load=(s.load||0)+(load-(s.load||0))*(1-Math.exp(-dt*15));
  const pressure=pm.swingRig?.pressure||0;
  // A right-handed server stands side-on with the left foot ahead.
  // Ease back into the split step as the racket recovers.
  const serving=pm.swingRig?.kind==='serve' && !preview && sp<.25;
  const target=serving?1-smooth(Math.max(0,pm.swingRig.t-.11)/.34):0;
  s.stagger=(s.stagger||0)+(target-(s.stagger||0))*(1-Math.exp(-dt*13));
  const halfWidth=preview?0.191:0.235+Math.abs(s.load)*0.022-.048*s.stagger;
  const bend=preview?0.022:0.055;
  const sway=preview?.025+Math.sin(st.previewTime*1.6)*0.012:s.load*0.038;
  const contact=jump<0.015 && sp>0.24 && sp<7.5 && Math.abs(st.mood||0)<0.05;
  // A lunge starts over the support leg. Place the leading shoe, then
  // bring the trailing foot under the hips only on the widest reaches.
  const dx=pm.reachX||0,dz=pm.reachZ||0,distance=Math.hypot(dx,dz);
  const localX=dx*Math.cos(s.soleYaw)-dz*Math.sin(s.soleYaw);
  const localZ=dx*Math.sin(s.soleYaw)+dz*Math.cos(s.soleYaw);
  if(!s.lead || (s.span||0)<.085 || dt>.12){
    s.lead=Math.abs(localX)>.25*Math.abs(localZ)?Math.sign(localX):Math.sign(localZ)||1;
  }
  s.span=distance;
  let lift=0;
  for(const l of s.legs){
    l.foot.getWorldPosition(l.goal);
    l.foot.getWorldQuaternion(l.orientation);
    const low=Math.min(goal.copy(l.heel).applyQuaternion(l.orientation).y,
      goal.copy(l.tip).applyQuaternion(l.orientation).y)+l.goal.y;
    lift=Math.max(lift,-low);
    goal.set(l.sign*halfWidth,l.height+0.003,l.sign*(.044+.104*s.stagger)-.024).applyQuaternion(heading);
    const lead=l.sign===s.lead;
    const phase=smooth((distance-(lead?.085:.34))/(lead?.19:.18));
    const step=phase*Math.max(0,distance-(lead?.035:.32))/Math.max(.001,distance);
    goal.x+=st.x+step*dx;goal.z+=st.z+step*dz;
    goal.y+=jump+air*(l.sign<0?.035:.065)+(lead?.052:.035)*4*phase*(1-phase);
    l.goal.lerp(goal,stand);
    // Anchor the final blended target, not the clip before stance blending.
    pinFoot(l.anchor,l.goal,dt,contact && !preview && distance<.085,low);
  }
  // Correct only ground penetration. Never lower a jumping or swinging foot.
  pm.lift=Math.max(Math.min(lift,0.07),(pm.lift||0)*Math.exp(-dt*22))*(1-stand);
  if(pm.lift>0.0005){
    pm.body.position.y+=pm.lift;
    pm.body.updateMatrixWorld(true);
    for(const l of s.legs)l.goal.y+=pm.lift;
  }
  hips.quaternion.slerp(s.pelvis,stand*(preview?0.86:0.56));
  if(pm.swingRig?.pelvis){
    hips.rotateY(pm.swingRig.pelvis);
    hips.updateMatrixWorld(true);
  }
  hips.getWorldPosition(hip);
  const startX=hip.x,startZ=hip.z;
  goal.set(sway,0,-0.05).applyQuaternion(heading);
  hip.x+=(st.x+goal.x+pm.body.position.x-hip.x)*stand;
  hip.z+=(st.z+goal.z+pm.body.position.z-hip.z)*stand;
  // Extend out of the ready crouch at takeoff and flex again on landing.
  const crouch=(pm.crouch+Math.abs(s.load)*.028)*(1-smooth(jump/.245));
  hip.y-=crouch;
  // Retain a little flexion in both knees even on the shorter rigs.
  let correction=Infinity;
  for(const l of s.legs){
    l.upper.getWorldPosition(goal);
    correction=Math.min(correction,l.hipY+jump-bend-goal.y);
  }
  // Lower the pelvis over a wide base instead of pulling a grounded
  // ankle sideways when the trailing knee reaches full extension.
  if(stand>.01 && distance>.08){
    for(const l of s.legs){
      l.upper.getWorldPosition(goal);
      l.lower.getWorldPosition(pole);
      const thigh=goal.distanceTo(pole);
      l.foot.getWorldPosition(rayFoot);
      const span=.988*(thigh+pole.distanceTo(rayFoot));
      const x=goal.x+hip.x-startX-l.goal.x;
      const z=goal.z+hip.z-startZ-l.goal.z;
      const drop=goal.y-l.goal.y-Math.sqrt(Math.max(0,span*span-x*x-z*z));
      correction=Math.min(correction,Math.max(-.15,-drop));
    }
  }
  hip.y+=correction*stand-crouch*stand*.83;
  hips.position.copy(hips.parent.worldToLocal(hip));hips.updateMatrixWorld(true);
  for(const l of s.legs){
    pole.set(l.sign*0.29+s.load*.09-pressure*.085,0,1).applyQuaternion(heading);
    const weight=Math.max(stand, l.anchor.locked?1:0, smooth(crouch/0.04));
    solveLimb(l.upper,l.lower,l.foot,l.goal,pole,weight);
    // Preserve the ankle's world orientation across knee IK. A planted
    // sole is level. A running foot retains the roll from the animation.
    q.setFromAxisAngle(up,s.soleYaw+l.sign*0.145).multiply(l.bind);
    l.orientation.slerp(q,stand);
    l.lower.getWorldQuaternion(parent).invert();
    l.foot.quaternion.copy(parent.multiply(l.orientation));
    l.toe.quaternion.slerp(l.toeQ,stand);
    l.foot.updateMatrixWorld(true);
    if(l.patch){
      l.patch.position.set(0,0,0.058).applyQuaternion(heading).add(l.goal).sub(pm.g.position);
      l.patch.position.y=0.006;
      l.patch.rotation.set(-Math.PI/2,yaw+l.sign*0.145,0,'YXZ');
    }
  }
}
