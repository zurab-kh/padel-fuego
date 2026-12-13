import {Vector3,Quaternion} from './core/index.js';

// Target slopes in the player's forward / lateral frame. The actual lean
// also includes the acceleration of the root and a share of the source clip.
export const posture={
  ready:.22, lowBall:.32, serve:.10, overheadTilt:.20,
  lateralReach:.15, bendRate:17, recoverRate:11
};
const lumbar=new Vector3(),line=new Vector3(),target=new Vector3();
const parent=new Quaternion(),bend=new Quaternion(),turn=new Quaternion();
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

function distribute(bone,weight){
  bone.parent.getWorldQuaternion(parent);
  turn.identity().slerp(bend,weight);
  // Express the world correction in the current parent frame. Keep the
  // rotation from the stroke, including the separation of hips and chest.
  turn.multiply(parent).premultiply(parent.invert());
  bone.quaternion.premultiply(turn).normalize();
  bone.updateMatrixWorld(true);
}

export function balanceChest(pm,st,s,dt){
  const b=pm.bones;
  if(!b.Spine || !b.Spine1 || !b.Neck)return;
  const {ready,lowBall,serve,overheadTilt,lateralReach,bendRate,recoverRate}=posture;
  const active=!st.preview && !st.salute && !st.mood;
  const overhead=s.over?s.weight:0;
  const reach=clamp(s.wide+s.low*.42,0,1)*s.weight;
  const load=clamp((pm.crouch||0)*4,0,1);
  // Torso follows the pelvis into the lunge and stays loaded as the
  // racket leaves the ball. A high hitting shoulder frees the overhead arm.
  let pitch=ready+.085*load+.052*s.brake+.055*s.run;
  pitch+=s.weight*(s.kind==='serve'?serve:lowBall*s.low);
  pitch-=overhead*(.19+.105*s.load-.16*s.through);
  pitch-=.075*s.compact*s.weight;
  // The pointing shoulder starts high, then yields as the striking arm
  // reaches overhead. Keep the lean through the first part of the finish.
  const roll=overheadTilt*overhead*(s.powerOver?
    1.18-1.83*s.load+.44*s.through:.61+.36*s.contact)-
    s.side*lateralReach*reach+.035*s.chase;
  const gain=dt>0 && dt<.15 ? -Math.expm1(-(pitch>(pm.hinge??0)?bendRate:recoverRate)*dt):1;
  pm.hinge??=pitch;
  pm.tilt??=roll;
  pm.hinge+=(pitch-pm.hinge)*gain;
  pm.tilt+=(roll-pm.tilt)*gain;
  const blend=active?1:0;
  pm.balance??=blend;
  pm.balance+=(blend-pm.balance)*gain;
  if(pm.balance<.001)return;
  b.Spine.getWorldPosition(lumbar);
  b.Neck.getWorldPosition(line).sub(lumbar).normalize();
  target.set(pm.tilt,1,pm.hinge).normalize().applyQuaternion(pm.body.quaternion);
  bend.setFromUnitVectors(line,target);
  const influence=pm.balance*(.84-.35*s.run);
  distribute(b.Spine,influence*.78);
  distribute(b.Spine1,influence*.29);
}
