import {Vector3, Quaternion, Matrix4} from './core/index.js';
import {aimBone,solveLimb,clearRibs} from './limb.js';
import {CENTRE,contactAngles} from './blade.js';
import {followCapture} from './performance.js';
import {transfer} from './transfer.js';
import {sampleStroke,predictTarget,swingFeel} from './kinematics.js';
import {strokes} from './strike.js';

export const SWEET_SPOT=CENTRE;
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
const mix=(a,b,t)=>a+(b-a)*t;
const V=()=>new Vector3(),Q=()=>new Quaternion();
const x=V(),y=V(),z=V(),across=V(),shoulder=V(),elbow=V(),wrist=V(),goal=V(),pole=V(),
  normal=V(),offset=V(),ray=V(),tangent=V(),upper=V(),target=V(),delta=V(),up=new Vector3(0,1,0);
const frame=new Matrix4(),turnStart=Q(),orientation=Q(),handQ=Q(),inv=Q(),turn=Q(),rest=Q(),difference=Q();
const angle=(a,b)=>2*Math.acos(Math.min(1,Math.abs(a.dot(b))));

// Allocate once per avatar. Never inherit arm roll from a locomotion clip.
export function createSwing(paddle,hand){
  const gripInverse=paddle.quaternion.clone().invert();
  const lever=paddle.position.clone().applyQuaternion(gripInverse);
  lever.y+=SWEET_SPOT;
  const foreAxis=hand.position.clone().normalize().applyQuaternion(hand.quaternion.clone().invert()).applyQuaternion(gripInverse);
  const shoulderY=hand.parent.parent.getWorldPosition(shoulder).y;
  return {gripInverse,lever,foreAxis,shoulderY,neutral:hand.quaternion.clone(),rotation:Q(),shown:Q(),reach:V(),pole:V(),bend:V(),
    predicted:new Float64Array(3),freeReach:V(),freePole:V(),freeBend:V(),freeRotation:Q(),
    initialized:false,load:0,turn:0,through:0,weight:0,lean:0,side:1};
}

// One clock for foot pressure, pelvis, shoulders, both arms and the face.
// Hold a consistent side during the last few centimetres of an interception.
export function windUp(pm,st,dt){
  const s=pm.swingRig, action=st.swing || st.prep;
  const t=st.swing?st.swing.t:st.prep?-Math.max(0,st.prep.dt??.48):-1;
  const over=!!action?.over;
  const kind=over && !['smash','bandeja','vibora','por3'].includes(action.kind)?'smash':action?.kind;
  const p=strokes[kind] || strokes.drive;
  const load=st.swing?1:ease((st.prep?.w||0)*1.32);
  const weight=sampleStroke(s,p,t,load);
  s.target=predictTarget(s,action,dt,!!st.swing);
  const side=over||kind==='serve'?1:action?.side||1;
  if(action?.contact && st.swing)s.side=action.contact.side;
  else if(!s.initialized || weight<.1 || t<-.13 || Math.abs((action?.cp?.[0]??st.x)-st.x)>.16)s.side=side;
  const sign=s.side;
  s.profile=p;s.kind=kind;s.t=t;s.over=over;s.action=action;
  // A finishing smash winds up beside the head. High slices use a
  // wider, lower preparation and transfer the load to the front shoe.
  s.powerOver=kind==='smash'||kind==='por3';
  s.highSlice=kind==='bandeja'||kind==='vibora'||kind==='bajada';
  s.short=kind==='volley'||kind==='drop'||kind==='chiquita';
  // Damped torsional impulse. Use elapsed shot time rather than
  // integrating from the first rendered frame (which may arrive late).
  const hit=action?.contact;
  const impulse=hit?.impulse?clamp(hit.impulse,0,3.8):0;
  const torque=impulse?clamp((hit.y+.4*hit.x)*impulse/.021,-5,5):0;
  s.recoil=t>0?torque*Math.sin(40*t)*Math.exp(-18*t)/40:0;
  s.kick=t>0?impulse*.043*Math.sin(32*t)*Math.exp(-19*t):0;
  // Establish the server's resting arm before the ball is released.
  // The live wind-up then blends directly from this pose to the take-back.
  s.serveReady=kind==='serve' && st.prep?ease(st.prep.sk||0):0;
  const hipLead=ease((t+p.load)/(.9*p.load));
  const response=dt>0&&dt<.15?1-Math.exp(-dt*17):1;
  if(st.swing && hit)s.effort=hit.effort;
  if(!st.swing){
    s.aim=(s.aim||0)+(clamp(action?.aim||0,-1,1)*.27-(s.aim||0))*response;
    s.effort=(s.effort??1)+(.8+clamp(action?.power??.5,0,1)*.4-(s.effort??1))*response;
  }
  const technique=pm.style;
  const strength=(s.short?.46:over?.93:1)*(s.effort??1);
  const gain=dt>0&&dt<.15?1-Math.exp(-dt*29):1;
  s.turn+=(-sign*weight*strength*mix(.44*(technique?.coil??1),-.26*(technique?.follow??1),hipLead)-s.turn)*gain;
  // Bring the hitting shoulder through on the backhand before extending
  // the elbow. This preserves bend for the first part of the follow-through.
  const forward=sign<0?.075*ease((t+.23)/.17)*(1-ease((t-.05)/.21)):0;
  // A taller player needs more space under the ball. Shorter reaches
  // keep the shoulder closer to the contact plane during a jump.
  const space=over?ease((s.shoulderY-1.36)/.15):0;
  const lean=mix(-.044-.046*space,over?-.065*space:.063,ease((t+.16)/.26));
  s.lean+=(weight*(strength*lean+forward)-s.lean)*gain;
  s.pressure=sign*(s.load-.66*s.through)*strength;
  const twist=sign*strength*(-.36*s.load*(technique?.coil??1)+.31*s.through*(technique?.follow??1))+(sign<0?.44:.07)*s.contact;
  const settle=s.initialized && dt>0 && dt<.15 ? 1-Math.exp(-swingFeel.shoulderRate*dt) : 1;
  s.twist=twist;
  // Let the striking shoulder lead on the backhand and chase a low ball
  // with the hips, instead of asking the wrist to make up the distance.
  s.shift=sign*(s.load*(technique?.balance??.041)+s.contact*(sign<0?.103:.036))-(s.through*.034*sign);
  if(s.highSlice){
    const shift=weight*ease((t+.15)/.23);
    s.lean+=.052*shift*gain;
    s.shift-=.046*shift*ease((t+.03)/.145);
  }
  transfer(s,st,dt);
  followCapture(s,pm.style);
  // Smooth the complete pose. Adding the captured offset after the filter
  // would feed it back every tick and amplify it on high refresh displays.
  s.filteredTwist=mix(s.filteredTwist??s.twist,s.twist,settle);
  s.twist=s.filteredTwist;
  return s;
}

// Court-space face frame. Y points out of the grip. Z is one signed
// face for the whole motion, including the opposite side on backhands.
// Unlike projecting "forward" onto the shaft, this has no pole at contact.
function blade(sign,yaw,pitch,tilt){
  const a=Math.sin(yaw),b=Math.cos(yaw);
  across.set(sign*b,0,sign*a);
  z.set(sign*a*Math.cos(pitch),Math.sin(pitch),-sign*b*Math.cos(pitch));
  y.crossVectors(across,z).multiplyScalar(Math.cos(tilt)).addScaledVector(across,Math.sin(tilt));
  x.crossVectors(y,z);
  orientation.setFromRotationMatrix(frame.makeBasis(x,y,z)).normalize();
}

function facePose(pm,st,s,sign){
  const p=s.profile,side=s.side,w=s.weight,t=s.t;
  const turnIn=ease((t+p.load)/p.load),finish=ease(t/p.finish);
  const h=s.action?.h??1;
  const serve=s.kind==='serve',slice=s.kind==='slice',lob=s.kind==='lob';
  const recoil=s.recoil||0;
  const contact=s.action?.contact;
  const angles=contact || contactAngles(s.kind,h,s.over);
  const hitTilt=angles.tilt;
  const backTilt=s.highSlice?.46:s.powerOver?-.09:serve?2.16:s.short?.96:slice?.82:1.26;
  const endTilt=s.kind==='bajada'?1.91:s.powerOver?1.32:s.over?1.02:slice?1.81:lob?.51:s.short?1.27:.85;
  const velocity=s.action?.velocity;
  const heading=velocity?clamp(Math.atan2(sign*velocity[0],Math.max(1,-sign*velocity[2])),-.55,.55):0;
  const aim=mix((contact?.yaw??s.aim??0)*turnIn,heading*.75,ease(t/.13));
  const brush=clamp(s.action?.top||0,-3,3)*.045*ease(t/.105);
  let yaw=(side<0?-Math.PI:0)+side*((1-turnIn)*(s.short?.12:s.over?-.22:.35)-finish*(s.short?.22:s.over?.48:.63))+aim;
  let tilt=mix(mix(backTilt,hitTilt,turnIn),endTilt,finish);
  let pitch=side*(angles.pitch+(1-turnIn)*.08-finish*.07-brush+recoil);
  const rotation=t*Math.exp(-t*t/.0036)*(contact?.effort??s.effort??1);
  yaw+=side*p.yawRate*rotation;
  pitch+=side*p.pitchRate*rotation;
  tilt+=p.tiltRate*rotation;
  // Blend authored angles, never the two equivalent normals of a plane.
  const ready=s.serveReady;
  yaw=mix(mix(-1.35-(pm.yaw||0),-.68,ready),yaw,w);
  pitch=mix(mix(.05,.22,ready),pitch,w);
  tilt=mix(mix(.42+Math.min(.2,st.speed*.024||0),.92,ready),tilt,w);
  yaw+=side*s.lag;
  tilt+=s.lag*.64;
  yaw+=.18*(s.pump||0);
  tilt+=.12*(s.pump||0);
  if(st.preview){yaw=-.54;pitch=-.06;tilt=2.15;}
  if(st.mood && w<.2)tilt=mix(tilt,st.mood>0?.24:1.96,Math.abs(st.mood));
  blade(sign,yaw,pitch,tilt);
}

// Project the desired wrist-to-face offset onto the reachable cone.
// Only rotate as much as required, preserving the selected face and roll.
function projectReach(s,radius){
  ray.subVectors(target,shoulder);
  const d=ray.length(),len=s.lever.length();
  if(d<1e-5)return;
  ray.divideScalar(d);
  offset.copy(s.lever).normalize().applyQuaternion(orientation);
  const cos=offset.dot(ray),min=(d*d+len*len-radius*radius)/(2*d*len);
  if(cos>=min)return;
  tangent.copy(offset).addScaledVector(ray,-cos);
  if(tangent.lengthSq()<1e-8){
    tangent.copy(up);
    if(Math.abs(ray.y)>.9)tangent.set(1,0,0);
    tangent.addScaledVector(ray,-tangent.dot(ray));
  }
  tangent.normalize().multiplyScalar(Math.sqrt(Math.max(0,1-min*min))).addScaledVector(ray,Math.min(1,min));
  turn.setFromUnitVectors(offset,tangent);
  orientation.premultiply(turn).normalize();
}

// Near full extension the wrist can move only a millimetre while the
// elbow snaps several centimetres. Ease in joint angle rather than radius.
function elbowFlex(d,a,b){
  return Math.acos(clamp((d*d-a*a-b*b)/(2*a*b),-1,.98));
}
function setFlex(v,a,b,angle){
  const len=v.length();
  if(len>1e-6)v.multiplyScalar(Math.sqrt(a*a+b*b+2*a*b*Math.cos(angle))/len);
}

// Parallel transport the previous bend into the new shoulder-to-hand
// plane. A rate limit prevents pole flips when the wrist crosses the body.
function followPole(pole,previous,axis,step){
  pole.addScaledVector(axis,-axis.dot(pole));
  tangent.copy(previous).addScaledVector(axis,-axis.dot(previous));
  if(pole.lengthSq()<.0001)pole.copy(tangent);
  pole.normalize();
  if(step>0 && tangent.lengthSq()>.001){
    tangent.normalize();
    const swivel=Math.atan2(normal.crossVectors(tangent,pole).dot(axis),tangent.dot(pole));
    pole.copy(tangent).applyAxisAngle(axis,clamp(swivel,-step,step));
  }
}

function driveHand(pm,st,s,sign,dt){
  const b=pm.bones,arm=b.RightArm,fore=b.RightForeArm,hand=b.RightHand;
  arm.getWorldPosition(shoulder);fore.getWorldPosition(elbow);hand.getWorldPosition(wrist);
  const humerus=shoulder.distanceTo(elbow),forearm=elbow.distanceTo(wrist);
  const radius=(humerus+forearm)*.993;
  const continuous=s.initialized && dt>0 && dt<.15;
  const t=s.t,w=s.weight,p=s.profile,side=s.side;
  const cp=s.target;
  const contact=cp?w*ease(1-Math.abs(t)/(t<0?p.load:p.finish)):0;
  // Wrist path outside impact is relative to the moving ribcage.
  const bob=st.preview?.009*Math.sin(st.previewTime*1.6):0;
  goal.set(-.055,-.295,.43);
  if(st.preview)goal.set(.18,-.91+bob,.31).multiplyScalar(radius);
  if(s.support)goal.lerp(delta.set(-.165,-.47,.72).multiplyScalar(radius),s.support);
  if(s.run){
    const pump=pm.pump;
    goal.lerp(delta.set(.22,-.65+.13*pump,.60+.25*pump).multiplyScalar(radius),s.run);
  }
  // Scale by arm length so the shorter rigs keep a bend at the elbow.
  if(s.serveReady)goal.lerp(delta.set(.33,-.60,.55).multiplyScalar(radius),s.serveReady);
  if(st.mood)goal.lerp(delta.set(.14,st.mood>0?.36:-.52,.15),Math.abs(st.mood));
  if(w>0){
    const high=s.over,short=s.short;
    const back=s.load/w,follow=s.through/w;
    const height=clamp((s.action.h??1)-shoulder.y,-.49,.32);
    upper.set(high?.1:side*.19-.13,high?.32:height,.36);
    upper.lerp(delta.set(high?.21:side*(short?.31:.46)*(pm.style?.takeBack??1)-.18,
      high?.18:s.kind==='serve'?-.39:s.kind==='slice'?.01:short?-.15:-.25,
      high?-.12:short?.355:.025),back);
    upper.lerp(delta.set(-side*(short?.03:.26)*(pm.style?.follow??1)-.1,
      high?-.32:s.kind==='slice'?-.4:short?-.17:.035,short?.48:.39),follow);
    if(s.powerOver){
      // Lead with a bent elbow and let the hand trail it until the
      // upward drive. Release down on the racket side after extension.
      const set=ease((t+.33)/.19)*(1-ease((t+.145)/.13));
      upper.lerp(delta.set(.16,.18,-.115),set);
      upper.x+=.43*follow;
      upper.y-=.078*follow;
    }else if(s.highSlice){
      upper.lerp(delta.set(.375,s.kind==='bajada'?.065:.125,-.04),back);
      if(s.kind==='bajada')upper.y-=.38*follow;
    }
    // Keep the crossed forearm in front of the sternum on a backhand.
    if(side<0){upper.x+=.297*back;upper.z+=.255*back;}
    upper.x+=side*(.064*s.wide-.115*s.compact)*back;
    upper.y+=(-.108*s.low+.07*s.compact)*back+.072*s.low*follow;
    upper.z+=.14*s.compact*back+.08*s.wide*follow;
    upper.y+=s.wristPath+s.finishLift;
    upper.x-=side*s.block*.09*back;
    upper.z+=s.block*.085*back;
    goal.lerp(upper,w);
  }
  goal.x*=sign;goal.z*=-sign;
  if(s.run)goal.applyAxisAngle(up,(pm.yaw||0)*s.run);
  goal.add(shoulder);
  if(contact>0){
    // Continuous, finite arc through the predicted contact point. At t=0
    // all offsets vanish, also when the shot packet changes the exit speed.
    const v=s.action.velocity;
    const power=v?clamp(Math.hypot(...v)/19,.68,1.3):1;
    const scale=mix(s.action.contact?.effort??s.effort??1,power,ease(t/.08));
    const arc=.061*Math.tanh(t/.061);
    const bladeVelocity=s.action.contact?.velocity;
    if(bladeVelocity){
      const blend=ease(t/.08);
      target.set(cp[0]+mix(bladeVelocity[0],-sign*side*p.sweep*scale,blend)*arc,
        cp[1]+mix(bladeVelocity[1],p.lift*scale,blend)*arc,
        cp[2]+mix(bladeVelocity[2],-sign*p.speed*scale,blend)*arc);
    }else target.set(cp[0]-sign*side*p.sweep*arc*scale,cp[1]+p.lift*arc*scale,cp[2]-sign*p.speed*arc*scale);
    target.z+=sign*s.kick;
    if(contact>.1){
      turnStart.copy(orientation);
      // Reserve a small extension margin before a serve. A short arm
      // needs time to turn the blade as the ball moves away from it.
      // Reserve elbow travel for the last frames of a high cut as
      // well. At 120 Hz the face can only turn a few degrees per tick.
      const reserve=s.highSlice && s.over?.018*ease((.031-t)/.074):
        s.kind==='serve' && pm.studioRig?.024*ease((-t+.016)/.052):0;
      projectReach(s,radius-reserve);
      orientation.slerp(turnStart,1-ease((contact-.1)/.75));
    }
  }
  if(continuous){
    const limit=(w>.015?10.2:5.2)*dt;
    const a=angle(s.rotation,orientation);
    const soften=Math.exp(-swingFeel.armRate*dt)*(1-ease(w/.44))*.66;
    orientation.slerp(s.rotation,Math.max(soften,a>limit?1-limit/a:0));
  }
  s.rotation.copy(orientation);
  if(contact>0){
    offset.copy(s.lever).applyQuaternion(orientation);
    // A linear extrapolation of smash speed puts the racket above
    // the head too early. Join the path only on the final elbow drive.
    const drive=s.powerOver && t<0?.21+.79*ease(1+t/.15):1;
    goal.lerp(target.sub(offset),contact*drive);
  }
  if(side<0 && w>.01 && b.LeftArm){
    b.LeftArm.getWorldPosition(upper).lerp(shoulder,.5);
    const depth=sign*(upper.z-goal.z);
    const pad=ease(-t/.033);
    goal.z-=sign*Math.max(0,.260-depth)*w*pad;
  }
  // Limit late network arrivals in shoulder space, without slowing a
  // correctly anticipated contact. A teleport resets pose history.
  delta.subVectors(goal,shoulder);
  if(contact>0 && t<0 && t>-.082){
    // Anticipate the radial demand of the locked contact. Preserve the
    // incoming path direction, face rotation and exact t=0 target.
    const hit=s.action.contact || contactAngles(s.kind,s.action.h??1,s.over);
    turnStart.copy(orientation);
    blade(sign,(side<0?-Math.PI:0)+(hit.yaw??s.aim??0),side*hit.pitch,hit.tilt);
    target.set(cp[0],cp[1],cp[2]);
    projectReach(s,radius);
    const remaining=angle(orientation,turnStart);
    if(remaining>-10.2*t)orientation.slerp(turnStart,1+10.2*t/remaining);
    offset.copy(s.lever).applyQuaternion(orientation);
    orientation.copy(turnStart);
    const reach=target.sub(offset).sub(shoulder).length();
    const flex=elbowFlex(delta.length(),humerus,forearm);
    const expected=elbowFlex(Math.min(radius,reach),humerus,forearm);
    setFlex(delta,humerus,forearm,mix(flex,expected,contact*ease(1+t/.082)));
  }
  if(continuous && t!==0){
    const prev=elbowFlex(s.reach.length(),humerus,forearm);
    const flex=elbowFlex(delta.length(),humerus,forearm);
    const step=(w>.1?19:12)*dt;
    const limited=prev+clamp(Math.min(flex,2.44)-prev,-step,step);
    // Let the confirmed ball take priority over the rate limit in the
    // last 45 ms. On recovery there is no hard endpoint.
    setFlex(delta,humerus,forearm,mix(limited,flex,t<0?ease(1+t/.045):0));
  }
  if(continuous){
    const bound=dt*(s.over?13:w>.01?9.8:3.1),distance=delta.distanceTo(s.reach);
    if(distance>bound)delta.lerp(s.reach,1-bound/distance);
  }
  goal.copy(shoulder).add(delta);
  // Match the arm's bind direction in hand space, independent of how
  // far the curled mesh moves the grip away from the original palm.
  // Keep the outside bias strongest during preparation and recovery.
  tangent.copy(s.foreAxis).applyQuaternion(orientation);
  const over=s.over?w:0;
  pole.set(sign*((pm.style?.outside??.61)+.45*over),-.37+.59*over,sign*(.36+.35*over));
  if(st.preview)pole.set(sign*.04,-.65,sign*.91);
  if(s.run)pole.applyAxisAngle(up,(pm.yaw||0)*s.run);
  pole.multiplyScalar(1-.8*contact).addScaledVector(tangent,-1+.14*over);
  if(s.support)pole.lerp(upper.set(sign*.47,-.75,sign*.67),.52*s.support);
  // Drop the upper arm beside the ribs, keeping the wrist outside the elbow.
  if(s.serveReady)pole.lerp(upper.set(sign*.04,-1,sign*.55),s.serveReady*(1-w));
  if(!s.over && side>0 && contact>.01){
    // Within the cone allowed by the wrist, choose the lower elbow.
    // The forearm direction is axial*ray - radial*pole.
    ray.copy(delta).normalize();
    const d=Math.max(.001,delta.length()),a=shoulder.distanceTo(elbow),b=elbow.distanceTo(wrist);
    const axial=clamp((d*d+b*b-a*a)/(2*d*Math.max(.001,b)),-1,1);
    const dot=tangent.dot(ray),radial=Math.sqrt((1-axial*axial)*Math.max(0,1-dot*dot));
    const limit=Math.acos(clamp((.57-axial*dot)/Math.max(.001,radial),-1,1));
    upper.set(sign*.22,-1,sign*.77);
    upper.addScaledVector(ray,-upper.dot(ray)).normalize();
    tangent.addScaledVector(ray,-dot).negate().normalize();
    const angle=Math.atan2(normal.crossVectors(tangent,upper).dot(ray),tangent.dot(upper));
    const lower=contact*(1-ease(((s.action?.h??1)-1)/(s.short?.31:.24)));
    const swivel=Math.min(s.kind==='serve'?(pm.studioRig?1.1:.78):.96,limit);
    if(tangent.lengthSq()>.01)pole.lerp(tangent.applyAxisAngle(ray,clamp(angle,-swivel,swivel)),lower);
  }
  if(side<0)pole.lerp(upper.set(sign*.37,-.35,-sign*.92),w*ease(-t/.05));
  pole.normalize();
  if(continuous)pole.lerp(s.pole,Math.exp(-dt*37));
  s.pole.copy(pole);
  // Transport last frame's elbow plane to the new shoulder-wrist axis.
  // Limit swivel even when the preferred pole crosses that axis.
  ray.copy(delta).normalize();
  followPole(pole,s.bend,ray,continuous?(w>.1?15:9)*dt:0);
  // Below the shoulder, rotate the pole on its circle to keep a low
  // elbow even when a short athlete is almost at full extension.
  if(!s.over && side>0 && contact>.1 && s.kind!=='serve' && Math.abs(cp[0]-st.x)>.48){
    const a=shoulder.distanceTo(elbow),b=elbow.distanceTo(wrist);
    const d=Math.min(delta.length(),.995*(a+b));
    const axial=(d*d+a*a-b*b)/(2*Math.max(.001,d));
    const radius=Math.sqrt(Math.max(0,a*a-axial*axial));
    upper.set(0,-1,0).addScaledVector(ray,ray.y);
    const len=upper.length();
    const h=radius*len;
    if(h>.001){
      upper.divideScalar(len);
      const min=clamp((.068+axial*ray.y)/h,-1,1);
      const dot=clamp(upper.dot(pole),-1,1);
      if(dot<min){
        const angle=(Math.acos(dot)-Math.acos(min))*ease((contact-.1)/.8);
        const dir=normal.crossVectors(pole,upper).dot(ray)<0?-1:1;
        pole.applyAxisAngle(ray,dir*Math.min(angle,.68)*ease((Math.abs(cp[0]-st.x)-.48)/.12));
      }
    }
  }
  clearRibs(arm,b.LeftArm,fore,hand,goal,pole);
  s.bend.copy(pole);
  solveLimb(arm,fore,hand,goal,pole,1);
  hand.getWorldPosition(wrist);fore.getWorldPosition(elbow);
  s.reach.subVectors(wrist,shoulder);
  normal.subVectors(wrist,elbow).normalize();
  // Ease the racket toward a neutral wrist outside the contact window.
  // Keep the solved point and the opening of the face at impact intact.
  tangent.copy(s.foreAxis).applyQuaternion(orientation);
  const flex=Math.acos(clamp(normal.dot(tangent),-1,1));
  if(flex>.82){
    const relax=cp?(t>0?ease(t/.074):ease((-t-.012)/.090)):1;
    const correction=(flex-.82)*relax*.86;
    ray.crossVectors(tangent,normal);
    if(ray.lengthSq()>1e-8){
      turn.setFromAxisAngle(ray.normalize(),correction);
      orientation.premultiply(turn).normalize();
    }
  }
  if(continuous){
    const limit=(w>.015?10.2:5.2)*dt;
    const a=angle(s.shown,orientation);
    if(a>limit)orientation.slerp(s.shown,1-limit/a);
  }
  s.shown.copy(orientation);
  handQ.copy(orientation).multiply(s.gripInverse).normalize();
  // Swing-twist decomposition about the current forearm. Keep only a
  // small, continuous share of axial rotation in the hand. A sine avoids
  // a change of sign at the +/- pi boundary of the source clip.
  fore.getWorldQuaternion(rest);
  inv.copy(rest).multiply(s.neutral).invert();
  difference.copy(handQ).multiply(inv);
  const twist=normal.x*difference.x+normal.y*difference.y+normal.z*difference.z;
  const roll=2*Math.atan2(twist,difference.w);
  const share=.18*Math.sin(roll);
  s.roll=continuous?s.roll+(share-s.roll)*(1-Math.exp(-dt*20)):share;
  turn.setFromAxisAngle(normal,roll-s.roll);
  rest.premultiply(turn);
  arm.getWorldQuaternion(inv).invert();
  fore.quaternion.copy(inv.multiply(rest)).normalize();
  hand.quaternion.copy(rest.invert().multiply(handQ)).normalize();
  fore.updateMatrixWorld(true);
  s.initialized=true;
}

export function swingArms(pm,st,dt){
  const s=pm.swingRig,b=pm.bones,sign=pm.team===0?1:-1;
  if(!s || pm.paddle.parent!==b.RightHand)return;
  const free=pm.real && !st.preview && !st.mood && !st.salute && s.kind!=='serve';
  const brace=free?(1-ease(s.weight/.58))*(1-ease((st.speed||0)/1.8)):0;
  s.support=free?(s.support||0)+(brace-(s.support||0))*(1-Math.exp(-dt*(brace>s.support?12:28))):0;
  // Clear the axial twist inherited from a foreign capture skeleton.
  // Studio rigs store identity local bind rotations, so each two-link
  // solve can start at the shoulder's natural A pose.
  if(pm.studioRig && !st.salute && !(pm.celeW>.02)){
    for(const bone of [b.RightArm,b.RightForeArm,b.RightHand,b.LeftArm,b.LeftForeArm,b.LeftHand]){
      bone.quaternion.identity();
    }
    b.RightArm.updateMatrixWorld(true);
    b.LeftArm.updateMatrixWorld(true);
  }
  facePose(pm,st,s,sign);
  driveHand(pm,st,s,sign,dt);
  if(!b.LeftHand)return;
  // Counterbalance the take-back, then retract the free arm as the hips
  // unwind. Stay clear of the hand on a one-handed backhand.
  b.LeftArm.getWorldPosition(shoulder);
  goal.set(-.05,-.28,.39);
  if(st.preview)goal.set(-.11,-.50,.085);
  else if(st.salute)goal.lerp(delta.set(-.14,.36,.25),st.salute);
  else {
    goal.lerp(delta.set(s.side<0?-.3:.12,s.over?.32:-.11,.41),s.load);
    goal.lerp(delta.set(-.25-.15*s.defence,-.32+.14*s.defence,.11),s.contact);
    goal.lerp(delta.set(-.19,-.31,.15),s.through);
    if(s.powerOver){
      // Track the lob with the free palm. Fold the arm toward the ribs
      // as the hitting elbow extends, before the racket starts descending.
      const point=s.weight*(1-ease((s.t+.19)/.155));
      goal.lerp(delta.set(.075,.466,.304),point);
      goal.lerp(delta.set(.078,-.325,.195),s.weight*ease((s.t+.16)/.14));
    }else if(s.highSlice){
      // Open laterally, clearing the lane for a high, sweeping strike.
      const open=ease((s.t+.31)/.18);
      const clear=ease((s.t+.115)/.16);
      goal.lerp(delta.set(-.04-.39*open,.152-.125*open,.49-.29*open),
        s.weight*(1-clear));
    }
    // After letting go of the ball, clear the non-racket arm gradually
    // through the take-back instead of switching targets at impact.
    if(s.kind==='serve' && st.prep)goal.lerp(delta.set(.25,-.26,.36),(st.prep.sk||0)*(1-s.weight));
  }
  if(s.run)goal.lerp(delta.set(-.10,-.31-.105*pm.pump,.205-.225*pm.pump),s.run);
  goal.x*=sign;goal.z*=-sign;
  pole.set(-sign*.61,-.77,sign*.46);
  if(s.run){
    goal.applyAxisAngle(up,(pm.yaw||0)*s.run);
    pole.applyAxisAngle(up,(pm.yaw||0)*s.run);
  }
  goal.add(shoulder);
  // Non-dominant hand steadies the throat until the take-back.
  const braceWeight=s.support*(1-s.weight)*(1-s.twoHand);
  if(braceWeight>.001){
    target.set(0,.165,0);
    pm.paddle.localToWorld(target);
    goal.lerp(delta.set(-sign*.101,-.008,sign*.052).add(target),braceWeight);
  }
  const grip=s.twoHand;
  if(grip>.001){
    // Solve against the final, post-recoil handle. Calibrate the wrist
    // offset to this skeleton's hand length, including model scale.
    target.set(0,.106,0);
    pm.paddle.localToWorld(target);
    const tip=b.LeftHand.children.find(c=>c.isBone);
    b.LeftHand.getWorldPosition(wrist);
    const span=tip?tip.getWorldPosition(delta).distanceTo(wrist)*.55:.075;
    // Approach from the outside and behind, moving toward the shoulder
    // on deep balls so shorter forearms still reach the grip.
    tangent.subVectors(shoulder,target).normalize();
    tangent.addScaledVector(delta.set(-sign*.75,.13,sign*.55),.66).normalize();
    goal.lerp(delta.copy(target).addScaledVector(tangent,span),grip);
    pole.lerp(delta.set(-sign*.85,-.63,sign*.52),grip);
  }
  // Filter in shoulder space, so the support hand follows the torso even
  // during a sprint. Release the filter before a two-handed grip closes.
  delta.subVectors(goal,shoulder);
  const continuous=s.freeReady && dt>0 && dt<.15;
  const hold=Math.max(grip,braceWeight);
  if(continuous){
    const lag=Math.exp(-swingFeel.armRate*dt)*(1-Math.max(grip,braceWeight));
    delta.lerp(s.freeReach,lag);
    pole.lerp(s.freePole,lag).normalize();
  }
  b.LeftForeArm.getWorldPosition(elbow);
  b.LeftHand.getWorldPosition(wrist);
  const a=shoulder.distanceTo(elbow),c=elbow.distanceTo(wrist);
  if(continuous && hold<.999 && !st.salute){
    const prev=elbowFlex(s.freeReach.length(),a,c);
    const flex=elbowFlex(delta.length(),a,c);
    const limit=13*dt;
    setFlex(delta,a,c,mix(prev+clamp(flex-prev,-limit,limit),flex,hold));
  }
  s.freeReady=true;
  s.freeReach.copy(delta);
  s.freePole.copy(pole);
  goal.copy(shoulder).add(delta);
  followPole(pole,s.freeBend,ray.copy(delta).normalize(),continuous?dt*(10+5*hold):0);
  clearRibs(b.LeftArm,b.RightArm,b.LeftForeArm,b.LeftHand,goal,pole);
  s.freeBend.copy(pole);
  const blend=st.preview?1:mix(.86,.94,s.run||0);
  solveLimb(b.LeftArm,b.LeftForeArm,b.LeftHand,goal,pole,mix(blend,1,Math.max(grip,s.weight,braceWeight))*(1-(pm.celeW||0)));
  // Don't inherit an unrelated left wrist rotation from a locomotion
  // clip. Let the fingers continue the forearm when the hand is free.
  const finger=b.LeftHand.children.find(c=>c.isBone);
  if(finger && !st.salute && !pm.celeW){
    b.LeftForeArm.getWorldPosition(elbow);
    b.LeftHand.getWorldPosition(wrist);
    tangent.subVectors(wrist,elbow).normalize();
    tangent.y-=.20;
    aimBone(b.LeftHand,finger,tangent.normalize(),1);
  }
  if(Math.max(grip,braceWeight)>.001){
    const tip=b.LeftHand.children.find(c=>c.isBone);
    if(tip){
      b.LeftHand.getWorldPosition(wrist);
      aimBone(b.LeftHand,tip,tangent.subVectors(target,wrist).normalize(),Math.max(grip,braceWeight));
    }
  }
  // Absorb a sudden change in palm orientation on release without
  // introducing any drift once the second hand is on the grip.
  b.LeftHand.getWorldQuaternion(orientation);
  const palmLock=Math.max(braceWeight,grip*ease((s.t+.255)/.11));
  if(continuous && !pm.celeW && !st.salute && palmLock<.97){
    const diff=angle(s.freeRotation,orientation);
    const limit=(10+7*hold)*dt;
    if(diff>limit){
      orientation.slerp(s.freeRotation,(1-limit/diff)*(1-ease((palmLock-.6)/.37)));
      b.LeftForeArm.getWorldQuaternion(inv).invert();
      b.LeftHand.quaternion.copy(inv.multiply(orientation)).normalize();
      b.LeftHand.updateMatrixWorld(true);
    }
  }
  s.freeRotation.copy(orientation);
}
