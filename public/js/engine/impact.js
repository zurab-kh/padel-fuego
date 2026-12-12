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
