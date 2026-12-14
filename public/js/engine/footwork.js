import {fitLimbs} from './anatomy.js';
import {solveLimb} from './limb.js';
import {Float32BufferAttribute,Matrix4,Quaternion,Vector3} from './core/index.js';
import {pinFoot} from './stride.js';

const up=new Vector3(0,1,0);
const clamp=v=>Math.max(0,Math.min(1,v));
const smooth=v=>clamp(v)**2*(3-2*clamp(v));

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
    // Cache true segment lengths in metres, independent of the model scale.
    const knee=lower.getWorldPosition(new Vector3());
    const femur=knee.distanceTo(hip),shin=knee.distanceTo(ankle);
    const inv=q.clone().invert();
    axis.y=0;axis.normalize();
    const sole=z=>axis.clone().multiplyScalar(z).addScaledVector(up,-ankle.y).applyQuaternion(inv);
    legs.push({upper,lower,foot,toe,heel:sole(-0.06),tip:sole(0.17),sign:side==='Left'?1:-1,bind,height:ankle.y,
      toeQ:toe.quaternion.clone(),hipY:hip.y,
      // Limit flexion to 119 degrees and leave a slight bend at extension.
      minSq:femur*femur+shin*shin+2*femur*shin*Math.cos(2.08),
      maxSq:((femur+shin)*.989)**2,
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

const hip=new Vector3(),goal=new Vector3(),pole=new Vector3(),right=new Vector3(1,0,0);
const q=new Quaternion(),parent=new Quaternion(),heading=new Quaternion(),pitch=new Quaternion();
const footFrame=new Quaternion();
const shortest=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));
export function plantLegs(pm,st,dt,yaw,jump){
  const s=pm.stance;
  if(!s)return;
  const hips=pm.bones.Hips,sp=st.speed||0;
  const preview=!!st.preview;
  const reset=!(dt>0 && dt<=.1) || s.soleYaw===undefined ||
    Math.hypot(st.x-s.x,st.z-s.z)>.85;
  s.x=st.x;s.z=st.z;
  const air=smooth(jump/.13);
  const control=(1-(pm.celeW||0))*(1-smooth(Math.abs(st.mood||0)*2));
  // Store the actual jump apex. A full overhead needs a soft catch on
  // landing, a small split step already has its own recovery curve.
  if(reset || preview){
    s.apex=0;s.touch=0;s.catch=0;
  }else if(jump>.006){
    s.apex=Math.max(s.apex,jump);
    s.touch=0;s.catch=0;
  }else if(s.apex>0){
    s.touch=smooth((s.apex-.045)/.16);
    s.catch=0;s.apex=0;
  }
  s.catch=clamp(s.catch+dt/.22);
  const settle=s.touch*smooth(s.catch/.30)*(1-smooth((s.catch-.30)/.70));
  const moving=preview?0:smooth((sp-.12)/1.2);
  s.run=reset?moving:s.run+(moving-s.run)*(1-Math.exp(-dt*20));
  const run=s.run*(1-air),stand=(1-run)*control;
  s.hips.copy(hips.position);s.pelvisPre.copy(hips.quaternion);
  for(let i=0;i<s.bones.length;i++)s.rest[i].copy(s.bones[i].quaternion);
  s.saved=true;
  // During a stationary stroke the pelvis rotates over planted shoes.
  // Unlock on a step or jump, then settle the heel before the next turn.
  const held=stand>.45 && (pm.swingRig?.weight||0)>.06;
  if(reset)s.soleYaw=yaw;
  if(!held || air>0 || sp>1.3){
    s.soleYaw+=shortest(yaw-s.soleYaw)*(1-Math.exp(-dt*(12+air*13+run*10)));
  }
  heading.setFromAxisAngle(up,s.soleYaw);
  // Absorb a change of direction through the outside leg. Filter load
  // separately so short corrections from online snapshots cannot snap a knee.
  const forward=Math.sin(yaw),side=Math.cos(yaw);
  const impulse=preview?0:((pm.ax||0)*side-(pm.az||0)*forward);
  const load=Math.max(-1,Math.min(1,-impulse/14))*(1-smooth(jump/.025));
  s.load=(s.load||0)+(load-(s.load||0))*(1-Math.exp(-dt*15));
  // Open the free hip toward the glass while the other shoe is taking
  // weight. Rotate the knee with its toe, never twist a pinned shin.
  const opening=preview?0:Math.min(1,Math.max(-1,st.prep?.glassTurn||0));
  s.open=reset?0:(s.open||0)+(opening-(s.open||0))*(1-Math.exp(-dt*15));
  const pressure=pm.swingRig?.pressure||0;
  // A right-handed server stands side-on with the left foot ahead.
  // Ease back into the split step as the racket recovers.
  const serving=pm.swingRig?.kind==='serve' && !preview && sp<.25;
  const target=serving?1-smooth(Math.max(0,pm.swingRig.t-.11)/.34):0;
  s.stagger=(s.stagger||0)+(target-(s.stagger||0))*(1-Math.exp(-dt*13));
  // A high forehand slice opens the stance before the racket comes
  // through. On the way back unload the lead shoe before drawing it in.
  const strike=pm.swingRig;
  const cut=strike?.highSlice && !preview ? strike.weight*stand*(1-smooth(jump/.03)):0;
  const stepIn=cut*smooth(((strike?.t??0)+.36)/.235);
  const release=cut*smooth(((strike?.t??0)+.119)/.17);
  const rate=reset?1:1-Math.exp(-dt*27);
  s.cutStep??=0;s.cutRoll??=0;
  s.cutStep+=(stepIn-s.cutStep)*rate;
  s.cutRoll+=(release-s.cutRoll)*rate;
  const halfWidth=preview?0.191:0.235+Math.abs(s.load)*0.022-.048*s.stagger;
  const extend=strike?.over?s.cutStep*(1-smooth((strike.t-.01)/.16)):0;
  const tiptoe=extend?.325*smooth((1.405-strike.shoulderY)/.052)*extend:0;
  const bend=preview?0.022:0.055-.044*extend;
  const sway=preview?.025+Math.sin(st.previewTime*1.6)*0.012:s.load*0.038;
  const contact=jump<.008 && sp>.24 && sp<7.5 && control>.98;
  // Track horizontal speed in court coordinates. A cycle consists of
  // two steps. The support phase cancels the centre's translation, then
  // a cubic carries the foot forward with continuous touchdown speed.
  const vx=pm.pvx??st.vx??0,vz=pm.pvz??st.vz??0;
  const follow=reset?1:1-Math.exp(-dt*24);
  s.vx=(s.vx||0)*(1-follow)+vx*follow;
  s.vz=(s.vz||0)*(1-follow)+vz*follow;
  const speed=Math.hypot(s.vx,s.vz);
  const pace=Math.min(speed,6.5);
  const stride=run*smooth(pace/.55);
  const tx=s.vx/Math.max(.1,speed),tz=s.vz/Math.max(.1,speed);
  const lateral=tx*Math.cos(s.soleYaw)-tz*Math.sin(s.soleYaw);
  const shuffle=clamp(Math.abs(lateral));
  const tempo=Math.max(.89+Math.min(1.48,pace*(.31+.22*shuffle)),shuffle*pace*.63)*(pm.style?.cadence||1);
  const span=pace/tempo;
  const hold=Math.min(.52,(.552-.282*shuffle)/Math.max(span,.01));
  if(reset || s.run<.015)s.gait=lateral>0?.75:.25;
  else s.gait=(s.gait+tempo*dt)%1;
  const width=halfWidth+stride*((.116+.168*shuffle)-halfWidth);
  const bob=stride*Math.cos(4*Math.PI*(s.gait-hold*.5));
  // A lunge starts over the support leg. Place the leading shoe, then
  // bring the trailing foot under the hips only on the widest reaches.
  const dx=pm.reachX||0,dz=pm.reachZ||0,distance=Math.hypot(dx,dz);
  const localX=dx*Math.cos(s.soleYaw)-dz*Math.sin(s.soleYaw);
  const localZ=dx*Math.sin(s.soleYaw)+dz*Math.cos(s.soleYaw);
  if(!s.lead || (s.span||0)<.05 || reset){
    s.lead=Math.abs(localX)>.25*Math.abs(localZ)?Math.sign(localX):Math.sign(localZ)||1;
  }
  s.span=distance;
  const reach=st.prep?.reach||st.swing?.reach;
  if(reset || distance<.05)s.stepLength=0;
  s.stepLength=Math.max(s.stepLength||0,Math.min(.55,reach?Math.hypot(reach[0],reach[1]):distance));
  // Pivot with one support shoe at a time instead of sliding both shoes
  // around the pelvis. On a new plant the strike takes precedence.
  const pivoting=!reset && !preview && !held && run<.01 && control>.98 && distance<.05 && jump<.005;
  if(!pivoting)s.pivot=null;
  else if(!s.pivot){
    const first=s.legs[0],second=s.legs[1];
    const a=shortest(s.soleYaw-first.heading),b=shortest(s.soleYaw-second.heading);
    if(Math.max(Math.abs(a),Math.abs(b))>.13){
      const leg=Math.abs(a)>Math.abs(b) ? first : second;
      leg.turn=shortest(s.soleYaw-leg.heading);
      leg.from=leg.heading;leg.progress=0;s.pivot=leg;
    }
  }
  for(const l of s.legs){
    l.foot.getWorldPosition(l.goal);
    l.foot.getWorldQuaternion(l.orientation);
    // Front foot steps first. Keep its landing spot fixed while the
    // torso finishes reaching, then unwind in reverse on recovery.
    const lead=l.sign===s.lead;
    const start=lead?.05:.30;
    const end=Math.min(lead?.275:.485,Math.max(start+.035,s.stepLength-.034));
    const phase=smooth((distance-start)/(end-start));
    const length=Math.max(0,s.stepLength-(lead?.048:.315));
    const step=run+(1-run)*phase*length/Math.max(.001,distance);
    const arc=(1-run)*(lead?.052:.035)*Math.sqrt(4*phase*(1-phase))*smooth(length/.126);
    const cycle=(s.gait+(l.sign<0?.5:0))%1;
    const swing=clamp((cycle-hold)/(1-hold));
    let advance=stride*span*(hold*.5-cycle+smooth(swing));
    // Preserve a channel between both shoes even at full lateral speed.
    // Ease the inward part of the shuffle where the trailing shoe closes.
    const inward=-l.sign*advance*lateral;
    const free=width-.089;
    if(inward>.72*free){
      advance*=free*(.72+.28*Math.tanh((inward/free-.72)/.28))/inward;
    }
    const loft=Math.sin(Math.PI*swing);
    const recovery=loft*smooth(loft/.23);
    const lift=stride*recovery*(.058+(.129-.087*shuffle)*smooth(pace/5));
    // The ankle plantar-flexes in flight and meets the floor toe first.
    // Raise it by the toe's vertical excursion so the sole cannot dig in.
    l.pitch=air*(lead?.11:.19)+stride*recovery*(1-shuffle)*.24*(1-smooth(swing));
    // Shorter athletes rise onto the balls of their feet to meet the
    // high slice without losing ground contact.
    l.pitch+=Math.max(l.sign<0?.215*s.cutRoll:0,tiptoe)*(1-run)*(1-air);
    let pivotLift=0;
    if(!pivoting)l.heading=s.soleYaw;
    else if(s.pivot===l){
      l.progress=clamp(l.progress+dt/.097);
      l.heading=l.from+l.turn*smooth(l.progress);
      pivotLift=.043*Math.sin(Math.PI*l.progress);
      if(l.progress===1)s.pivot=null;
    }
    const outside=clamp(l.sign*s.open);
    const turnToe=outside*(1-air)*(.21+.11*recovery);
    l.toeTurn=(l.toeTurn||0)+(turnToe-(l.toeTurn||0))*(reset?1:1-Math.exp(-dt*19));
    l.yaw=l.heading+l.sign*(.145-.091*stride*(1-shuffle)+l.toeTurn);
    footFrame.setFromAxisAngle(up,l.heading);
    goal.set(l.sign*width,l.height+.003,l.sign*(.044+.104*s.stagger)*(1-stride)-.024).applyQuaternion(footFrame);
    if(l.sign>0 && s.cutStep>.001){
      const inStep=s.cutStep*(1-run)*(1-air);
      goal.addScaledVector(pole.set(.054,0,.129).applyQuaternion(footFrame),inStep);
      goal.y+=.043*4*inStep*(1-inStep);
    }
    goal.x+=st.x+step*dx+advance*tx;
    goal.z+=st.z+step*dz+advance*tz;
    goal.y+=jump+air*(l.sign<0?.018:.034)+arc+lift+pivotLift+.17*Math.sin(l.pitch);
    l.goal.lerp(goal,control);
    if(reset)l.anchor.locked=l.anchor.released=false;
    pinFoot(l.anchor,l.goal,dt,!reset && contact && !preview && distance<.05 && cycle<hold,l.goal.y-l.height);
  }
  // Blend the pelvic reference independently from the locomotion clip;
  // that clip still drives the natural swing of the hips and upper body.
  hips.quaternion.slerp(s.pelvis,stand*(preview?0.86:0.56));
  if(pm.swingRig?.pelvis){
    hips.rotateY(pm.swingRig.pelvis);
    hips.updateMatrixWorld(true);
  }
  hips.getWorldPosition(hip);
  const startX=hip.x,startZ=hip.z;
  const centreWeight=stand+.66*run*control;
  goal.set(sway,0,-.05+.048*stride).applyQuaternion(heading);
  hip.x+=(st.x+goal.x+pm.body.position.x-hip.x)*centreWeight;
  hip.z+=(st.z+goal.z+pm.body.position.z-hip.z)*centreWeight;
  // Extend out of the ready crouch at takeoff and flex again on landing.
  // Preserve the shallow load used to match the service/strike contact.
  // Past 73 mm deepen the squat one-for-one, then respect both knees.
  const loadBend=(pm.crouch+Math.abs(s.load)*.028)*(1-smooth(jump/.245))*(1-.82*extend);
  const crouch=1.83*Math.min(.073,loadBend)+Math.max(0,loadBend-.073)+.029*settle;
  let desired=Infinity,ceiling=Infinity,floor=-Infinity;
  for(const l of s.legs){
    l.upper.getWorldPosition(goal);
    desired=Math.min(desired,l.hipY+jump-bend+.17*Math.sin(tiptoe)-goal.y);
    // Intersect the two legs' reachable vertical intervals. The knee
    // must not fold through the thigh or pull either ankle off its mark.
    const x=goal.x+hip.x-startX-l.goal.x;
    const z=goal.z+hip.z-startZ-l.goal.z;
    const lateralSq=x*x+z*z;
    const base=l.goal.y-goal.y;
    floor=Math.max(floor,base+Math.sqrt(Math.max(0,l.minSq-lateralSq)));
    ceiling=Math.min(ceiling,base+Math.sqrt(Math.max(0,l.maxSq-lateralSq)));
  }
  // Absorb weight at mid-stance, then extend through toe-off. A small
  // amount of the retargeted clip's vertical motion survives at speed.
  const drop=Math.max(floor,Math.min(ceiling,desired*(1-.12*run)-crouch-.023*bob));
  hip.y+=drop*control;
  hips.position.copy(hips.parent.worldToLocal(hip));hips.updateMatrixWorld(true);
  for(const l of s.legs){
    // Follow the toe line and bias the loaded knee toward the lead shoe.
    const turn=l.sign*(.18+l.toeTurn+.32*smooth(distance/.45)*(l.sign===s.lead?1:0)*Math.abs(localX)/Math.max(.001,distance));
    footFrame.setFromAxisAngle(up,l.heading);
    pole.set(turn+s.load*.082-pressure*.06,0,1).applyQuaternion(footFrame);
    solveLimb(l.upper,l.lower,l.foot,l.goal,pole,control);
    q.setFromAxisAngle(up,l.yaw).multiply(pitch.setFromAxisAngle(right,l.pitch)).multiply(l.bind);
    l.orientation.slerp(q,control);
    l.lower.getWorldQuaternion(parent).invert();
    l.foot.quaternion.copy(parent.multiply(l.orientation));
    l.toe.quaternion.slerp(l.toeQ,control);
    l.foot.updateMatrixWorld(true);
    if(l.patch){
      l.patch.position.set(0,0,0.058).applyQuaternion(footFrame).add(l.goal).sub(pm.g.position);
      l.patch.position.y=0.006;
      l.patch.rotation.set(-Math.PI/2,l.yaw,0,'YXZ');
    }
  }
}
