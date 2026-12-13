import {OUT,hwAt} from '../rackets.js';
import {strokes,impulseFactor} from './strike.js';

// Same outline as the painted face, origin at the mounted sweet spot.
// Local axes are width, shaft and the face pointing at the opposite side.
export const CENTRE=.294,HALF_DEPTH=.021;
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a,b,k)=>[a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

export function contactAngles(kind,h,over){
  const low=clamp((1.12-h)*.68,-.32,.52);
  return {
    pitch:(strokes[kind]||strokes.drive).pitch+Math.max(0,low)*.4,
    // Keep the head above the wrist on rising balls and chest-high
    // volleys. Open the shaft towards the floor only for low pickups.
    tilt:over?-.76:kind==='serve'?1.98:clamp(1.16+(1-h)*1.65-(kind==='volley'?.19:0),.43,2.1)
  };
}

function basis(sign,side,heading,pitch,tilt){
  const a=Math.sin(heading),b=Math.cos(heading);
  const x=[sign*b*side,0,sign*a*side];
  const normal=[sign*a*Math.cos(pitch),Math.sin(pitch),-sign*b*Math.cos(pitch)];
  const shaft=add(cross(x,normal).map(v=>v*side*Math.cos(tilt)),x,Math.sin(tilt));
  return [cross(shaft,normal),shaft,normal];
}

// Closest point on the extruded outline. End caps are flat, corners
// become rounded by the swept sphere's radius.
function nearest(x,y,z,out){
  const u=Math.abs(x),v=y+CENTRE;
  let px=u,py=v;
  if(v<OUT[0][0] || v>OUT.at(-1)[0] || u>hwAt(v)){
    let best=Infinity;
    for(let i=1;i<OUT.length;i++){
      const [ay,ax]=OUT[i-1],[by,bx]=OUT[i];
      const dx=bx-ax,dy=by-ay;
      const t=clamp(((u-ax)*dx+(v-ay)*dy)/(dx*dx+dy*dy),0,1);
      const tx=ax+dx*t,ty=ay+dy*t,d=(tx-u)**2+(ty-v)**2;
      if(d<best){best=d;px=tx;py=ty;}
    }
    if(v<OUT[0][0] && u<OUT[0][1]){px=u;py=OUT[0][0];}
    if(v>OUT.at(-1)[0] && u<OUT.at(-1)[1]){px=u;py=OUT.at(-1)[0];}
  }
  out[0]=x<0?-px:px;out[1]=py-CENTRE;out[2]=clamp(z,-HALF_DEPTH,HALF_DEPTH);
  return Math.hypot(x-out[0],y-out[1],z-out[2]);
}

// Continuous collision detection in the translating blade frame.
// Conservative advancement cannot step over a contact, even at smash speed.
export function sweepFace(from,to,radius){
  const travel=sub(to,from),length=Math.hypot(...travel);
  const point=[0,0,0];
  let u=0;
  for(let i=0;i<48 && u<=1+1e-7;i++){
    const x=from[0]+u*travel[0],y=from[1]+u*travel[1],z=from[2]+u*travel[2];
    const d=nearest(x,y,z,point);
    if(d<=radius+.000002){
      const normal=d>1e-8?[(x-point[0])/d,(y-point[1])/d,(z-point[2])/d]:[0,0,1];
      if(dot(normal,travel)>=0)return null;
      return {fraction:Math.min(u,1),point,normal};
    }
    if(length<1e-8)return null;
    u+=(d-radius)/length;
  }
  return null;
}

// Authoritative, assisted stroke. Predict the intercept before the last
// simulation tick, then sweep the actual ball segment against the face.
// A bounded step and swing can leave a glancing contact or a clean miss.
export function prepareBlade(player,team,kind,aim,power,predicted,radius){
  const profile=strokes[kind]||strokes.drive,sign=team?-1:1;
  const overhead=['smash','bandeja','vibora','por3'].includes(kind);
  const serve=kind==='serve';
  const side=overhead||serve?1:Math.sign((predicted[0]-player.x)*sign)||1;
  const {pitch,tilt}=contactAngles(kind,predicted[1],overhead);
  const yaw=clamp(aim||0,-1,1)*.27,effort=.8+.4*clamp(power??.5,0,1);
  const axes=basis(sign,side,yaw,pitch,tilt),n=axes[2];
  const anchor=[player.x+sign*side*(serve?.32:overhead?.2:.45),
    serve?.85:overhead?2.12:1,player.z-sign*.35];
  const reach=sub(predicted,anchor);
  // Footwork and height adjustment leave the last few cm to the face.
  const extent=Math.hypot(reach[0],reach[1]*.73,reach[2]);
  const assist=Math.min(.965-.12*clamp((extent-.26)/.72,0,1)**2,.88/Math.max(.001,extent));
  const centre=add(add(anchor,reach,assist),n,-radius-HALF_DEPTH);
  // Carry some of the player's court velocity through the shoulder.
  // Limit the vector as a whole so diagonal movement has no advantage.
  const vx=player.vx||0,vz=player.vz||0;
  const carry=serve?0:profile.grip*.3*Math.min(1,6.25/Math.max(.001,Math.hypot(vx,vz)));
  const velocity=[vx*carry-sign*side*profile.sweep*effort,profile.lift*effort,vz*carry-sign*profile.speed*effort];
  return {centre,axes,velocity,side,yaw,pitch,tilt,effort};
}

export function collideBlade({player,team,kind,aim,power,from,to,predicted,dt,radius}){
  const {centre,axes,velocity,side,yaw,pitch,tilt,effort}=prepareBlade(player,team,kind,aim,power,predicted,radius);
  const n=axes[2];
  const relative=sub(sub(to,from),velocity.map(v=>v*dt));
  const speed=-dot(relative,n)/dt;
  if(speed<=.1)return null;
  // Align the target time along the normal within a short timing window.
  // Never recenter laterally, which would turn every impact into a perfect one.
  const depth=dot(sub(to,centre),n)-radius-HALF_DEPTH;
  const end=add(centre,n,clamp(depth+Math.min(.003,speed*dt*.2),-.116,.116));
  const start=add(end,velocity,-dt);
  // Sweep in the rotating frame. At 240 Hz the maximum face turn over
  // a tick is under one degree. Interpolate the ball in blade-local space.
  const profile=strokes[kind]||strokes.drive;
  const anglesAt=back=>basis(team?-1:1,side,yaw-side*profile.yawRate*effort*back,
    pitch-profile.pitchRate*effort*back,tilt-profile.tiltRate*effort*back);
  const initial=anglesAt(dt);
  const local=(b,c,frame)=>frame.map(a=>dot(sub(b,c),a));
  const hit=sweepFace(local(from,start,initial),local(to,end,axes),radius);
  if(!hit)return null;
  const [x,y]=hit.point;
  const miss=Math.hypot(x,y);
  const oblique=clamp(hit.normal[2],0,1);
  if(oblique<.08)return null; // a scrape past the edge cannot reverse the ball
  const back=dt*(1-hit.fraction);
  const normal=anglesAt(back)[2];
  // Different parts of the face move at different speeds. Evaluate
  // v + omega cross r using the change of the three basis vectors.
  const surface=velocity.slice();
  for(let i=0;i<3;i++)for(let j=0;j<3;j++)
    surface[j]+=(axes[i][j]-initial[i][j])*hit.point[i]/dt;
  const normalSpeed=dot(surface,normal);
  const travel=sub(to,from);
  const closing=normalSpeed-dot(travel,normal)/dt;
  if(closing<=.1)return null;
  const impulse=.058*closing*oblique*impulseFactor(profile,miss);
  const centreAt=add(start,velocity,dt*hit.fraction);
  const timeBack=back;
  const ball=add(from,sub(to,from),hit.fraction);
  // Relative surface speed projected onto the plane. The tangential
  // impulse is limited by the normal impulse at grazing contacts.
  const slip=add(add(travel,surface,-dt),normal,closing*dt);
  const grip=Math.min(.11,impulse*2.7*dt/Math.max(1e-6,Math.hypot(...slip)));
  const friction=slip.map(v=>-v*grip/dt);
  return {centre:centreAt,ball,timeBack,x,y,side,effort,
    yaw:yaw-side*profile.yawRate*effort*back,tilt:tilt-profile.tiltRate*effort*back,
    pitch:pitch-profile.pitchRate*effort*back,
    oblique,normalSpeed,impulse,normal,velocity,surface,friction,closing};
}
