import {Vector3,Quaternion} from './core/index.js';

// Scratch storage is reused by both arms and both legs, one limb at a time.
const _v1=new Vector3(),_v2=new Vector3(),_v3=new Vector3(),_tQ=new Vector3();
const _q1=new Quaternion(),_q2=new Quaternion(),_q3=new Quaternion(),_QI=new Quaternion();
export function aimBone(bone, child, dirWorld, w) {
  if (w <= 0.001) return;
  bone.getWorldPosition(_v1); child.getWorldPosition(_v2);
  _v2.sub(_v1).normalize();
  _q1.setFromUnitVectors(_v2, dirWorld);
  if (w < 1) _q1.slerp(_QI, 1 - w);
  bone.getWorldQuaternion(_q2);
  _q1.multiply(_q2);
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(_q1));
  bone.updateMatrixWorld(true);
}
const _S = new Vector3(), _E = new Vector3(), _H = new Vector3(), _d = new Vector3(), _pp = new Vector3(), _ET = new Vector3();
// Two-bone IK: place the hand at target, bend the elbow toward the pole direction (world)
export function solveLimb(upper, fore, hand, target, poleDir, w) {
  if (w <= 0.001) return;
  upper.getWorldPosition(_S); fore.getWorldPosition(_E); hand.getWorldPosition(_H);
  const L1 = _S.distanceTo(_E), L2 = _E.distanceTo(_H);
  _d.copy(target).sub(_S);
  let dist = _d.length();
  if (dist < 1e-6 || Math.min(L1,L2)<1e-5) return;
  // Law of cosines. Keep flexion inside the joint's range even when
  // a target crosses the shoulder or hip. Leave a small extension margin.
  const knee=!!fore.name?.endsWith('Leg');
  const fold=knee?2.49:2.68;
  const maxR=(L1+L2)*.995;
  const minR=Math.sqrt(L1*L1+L2*L2+2*L1*L2*Math.cos(fold));
  dist = Math.min(maxR, Math.max(minR, dist));
  _d.normalize();
  const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _pp.copy(poleDir).addScaledVector(_d, -poleDir.dot(_d));
  if (_pp.lengthSq() < 1e-6) {
    // Prefer the current bend if the knee/elbow pole is parallel to the limb.
    _pp.copy(_E).sub(_S);
    _pp.addScaledVector(_d,-_pp.dot(_d));
    if (_pp.lengthSq()<1e-6) {
      if(Math.abs(_d.y)<0.9) _pp.set(0,-1,0); else _pp.set(0,0,1);
      _pp.addScaledVector(_d,-_pp.dot(_d));
    }
  }
  _pp.normalize();
  _ET.copy(_S).addScaledVector(_d, a).addScaledVector(_pp, h);
  const T = _H.copy(_S).addScaledVector(_d, dist);
  aimBone(upper, fore, _v3.copy(_ET).sub(_S).normalize(), w);
  fore.getWorldPosition(_E);
  aimBone(fore, hand, _tQ.copy(T).sub(_E).normalize(), w);
}

// The elbow moves on a circle normal to the shoulder-wrist axis. Keep the
// nearest admissible bend on that circle, without moving the racket target.
// Also test a point one third down the forearm against the ribcage.
const chest=new Vector3(),out=new Vector3(),cross=new Vector3();
function required(r,z,len){return (.187**2-len*len-r*r-z*z)/(2*r*len)}
export function clearRibs(arm,other,fore,hand,goal,pole){
  if(!other)return;
  arm.getWorldPosition(_S);other.getWorldPosition(chest);
  chest.lerp(_S,.5);chest.y-=.14;
  fore.getWorldPosition(_E);hand.getWorldPosition(_H);
  const a=_S.distanceTo(_E),b=_E.distanceTo(_H);
  const d=Math.min(.995*(a+b),_d.subVectors(goal,_S).length());
  if(d<.01)return;
  _d.normalize();
  const along=(a*a-b*b+d*d)/(2*d);
  const radius=Math.sqrt(Math.max(0,a*a-along*along));
  if(radius<1e-4)return;
  _pp.copy(pole).addScaledVector(_d,-pole.dot(_d)).normalize();
  if(_pp.lengthSq()<.5)return;
  _ET.subVectors(_S,chest).addScaledVector(_d,along);
  const axial=_ET.dot(_d);
  out.copy(_ET).addScaledVector(_d,-axial);
  const len=out.length();
  if(len<.001)return;
  out.divideScalar(len);
  const limit=Math.max(required(radius,axial,len),required(.68*radius,axial+.32*(d-along),len));
  if(_pp.dot(out)>=limit)return;
  const angle=Math.acos(Math.min(1,limit));
  cross.crossVectors(out,_pp);
  pole.copy(out).applyAxisAngle(_d,cross.dot(_d)<0?-angle:angle);
}
