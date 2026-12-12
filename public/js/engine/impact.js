import { Vector3, Quaternion } from './core/space.js';
import { solveLimb } from './limb.js';
const shoulder = new Vector3(),
  elbow = new Vector3(),
  wrist = new Vector3(),
  pole = new Vector3();
const axis = new Vector3(),
  offset = new Vector3(),
  tangent = new Vector3(),
  goal = new Vector3();
const palm = new Quaternion(),
  adjust = new Quaternion(),
  inverse = new Quaternion();

// Solve the wrist on the intersection of two spheres: reach of both arm
// segments from the shoulder and the rigid distance from wrist to sweet spot.
// Keep as much of the recorded face angle as reach allows.
export function meetBall(b, paddle, faceY, target, weight) {
  const upper = b.RightArm,
    lower = b.RightForeArm,
    hand = b.RightHand;
  upper.getWorldPosition(shoulder);
  lower.getWorldPosition(elbow);
  hand.getWorldPosition(wrist);
  hand.getWorldQuaternion(palm);
  const a = shoulder.distanceTo(elbow),
    c = elbow.distanceTo(wrist);
  paddle.localToWorld(offset.set(0, faceY, 0)).sub(wrist);
  const r = offset.length(),
    d = axis.subVectors(target, shoulder).length();
  if (Math.min(a, c, r, d) < 1e-5) return;
  axis.divideScalar(d);
  offset.divideScalar(r);
  const cos = axis.dot(offset);
  const front = (d * d + r * r - ((a + c) * 0.994) ** 2) / (2 * d * r);
  const back = (d * d + r * r - (Math.abs(a - c) + 0.026) ** 2) / (2 * d * r);
  const along = Math.min(1, Math.max(-1, Math.max(front, Math.min(back, cos))));
  tangent.copy(offset).addScaledVector(axis, -cos);
  if (tangent.lengthSq() < 1e-9) {
    tangent.set(0, 1, 0);
    if (Math.abs(axis.y) > 0.96) tangent.set(1, 0, 0);
    tangent.addScaledVector(axis, -axis.dot(tangent));
  }
  tangent
    .normalize()
    .multiplyScalar(Math.sqrt(1 - along * along))
    .addScaledVector(axis, along);
  adjust.setFromUnitVectors(offset, tangent);
  palm.premultiply(adjust);
  goal.copy(target).addScaledVector(tangent, -r);
  pole.copy(elbow).addScaledVector(wrist, -0.5).addScaledVector(shoulder, -0.5);
  hand.getWorldQuaternion(adjust).slerp(palm, weight);
  solveLimb(upper, lower, hand, goal, pole, weight);
  lower.getWorldQuaternion(inverse).invert();
  hand.quaternion.copy(inverse.multiply(adjust));
  hand.updateMatrixWorld();
}


// Bound the *final* pose after retargeting and IK. The handle never moves
// relative to the fingers. Below the speed limits there is no filter delay.
const wanted=new Quaternion(),relative=new Vector3(),previous=new Vector3();
function constrain(b,state,step,spin,speed){
  const hand=b.RightHand,lower=b.RightForeArm;
  hand.getWorldQuaternion(wanted).normalize();
  const angle=2*Math.acos(Math.min(1,Math.abs(state.rotation.dot(wanted))));
  if(angle>spin*step)wanted.slerp(state.rotation,1-spin*step/angle);
  hand.getWorldPosition(wrist);
  relative.subVectors(wrist,shoulder);
  const distance=relative.distanceTo(state.reach);
  if(distance>speed*step){
    lower.getWorldPosition(elbow);
    pole.copy(elbow).addScaledVector(wrist,-0.5).addScaledVector(shoulder,-0.5);
    previous.copy(state.reach).lerp(relative,speed*step/distance).add(shoulder);
    solveLimb(b.RightArm,lower,hand,previous,pole,1);
  }else if(angle<=spin*step)return;
  lower.getWorldQuaternion(inverse).invert();
  hand.quaternion.copy(inverse.multiply(wanted)).normalize();
  hand.updateMatrixWorld(true);
}

export function settleGrip(pm,dt,active,faceY,target,impact,following){
  const b=pm.bones,hand=b.RightHand;
  if(!hand || pm.paddle.parent!==hand)return;
  b.RightArm.getWorldPosition(shoulder);
  const state=pm.gripState??(pm.gripState={
    rotation:hand.getWorldQuaternion(new Quaternion()),
    reach:hand.getWorldPosition(new Vector3()).sub(shoulder)
  });
  const step=Math.min(dt,1/30);
  const continuous=step>0 && dt<0.16;
  if(continuous)constrain(b,state,step,active?15:6,active?7.5:3.2);
  if(impact>0){
    // When the network skips preparation keep the same limits for the
    // whole follow-through, not only the first late snapshot.
    if(!following)state.anticipated=true;
    meetBall(b,pm.paddle,faceY,target,impact);
    if(continuous)constrain(b,state,step,19,state.anticipated?Infinity:9);
  }else state.anticipated=false;
  hand.getWorldQuaternion(state.rotation).normalize();
  hand.getWorldPosition(state.reach).sub(shoulder);
}
