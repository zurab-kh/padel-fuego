// Posture pass for an existing baked clip: keep the motion, put the spine and head inside a natural range.
// Used on clips whose landmark source is gone (ready stance, shuffles, back-pedal, celebration): the old bake let
// the chest fold forward and the head hang down. Per frame: the chest's lean from vertical is limited (the excess is
// taken out evenly over Spine/Spine1/Spine2, so the back stays a curve, not a kink), then the head's pitch is put
// inside a band (half on the neck, half on the head) and its roll limited. Yaw — where the player looks — is kept.
// node posefixrun.js in.json out.json lean headLo headHi roll mid   (degrees; e.g. 20 -14 6 15 -5 for a ready stance)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const DEG = Math.PI / 180, Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const powQ = (q, k) => new THREE.Quaternion().slerp(q, k);   // a fraction of a rotation (from identity)
// rotate a bone by a world-space rotation d (children follow)
function worldRot(bone, d) {
  const wq = bone.getWorldQuaternion(new THREE.Quaternion());
  const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  bone.quaternion.copy(pq.multiply(d.clone().multiply(wq)));
  bone.updateMatrixWorld(true);
}

window.posefix = async (clipJson, opt) => {
  const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
  const g = await l.loadAsync('/public/assets/models/player1.glb');
  const root = g.scene; root.updateMatrixWorld(true);
  const B = {}; root.traverse((o) => { if (o.isBone) { const m = o.name.match(/(Spine2|Spine1|Spine|Neck|Head)$/); if (m && !B[m[1]] && !/HeadTop|headfront/i.test(o.name)) B[m[1]] = o; } });
  // bind-pose axes in each bone's own space: the chest's "up", the head's "forward" and "up"
  const inv = (b) => b.getWorldQuaternion(new THREE.Quaternion()).invert();
  const chestUp = Y.clone().applyQuaternion(inv(B.Spine2)), headFwd = Z.clone().applyQuaternion(inv(B.Head)), headUp = Y.clone().applyQuaternion(inv(B.Head));
  const mixer = new THREE.AnimationMixer(root), clip = THREE.AnimationClip.parse(clipJson);
  mixer.clipAction(clip).play();
  const names = ['Spine', 'Spine1', 'Spine2', 'Neck', 'Head'];
  const tr = {}; for (const n of names) tr[n] = clipJson.tracks.find((t) => t.name === B[n].name + '.quaternion');
  const times = tr.Spine.times, stat = { lean0: 0, lean1: 0, pitch0: [90, -90], pitch1: [90, -90] };
  // pass 1 measures the head's pitch after the lean fix; the whole curve is then shifted so its mean sits at opt.mid
  // (keeps the natural nods and bobs) and only what still leaves [lo, hi] is clamped
  let shift = 0;
  for (const pass of [1, 2]) {
  let sum = 0;
  times.forEach((t, f) => {
    mixer.setTime(t); root.updateMatrixWorld(true);
    // 1) chest lean
    const u = chestUp.clone().applyQuaternion(B.Spine2.getWorldQuaternion(new THREE.Quaternion()));
    const a = u.angleTo(Y);
    if (pass === 2) stat.lean0 = Math.max(stat.lean0, a / DEG);
    if (a > opt.lean * DEG) {
      const ax = new THREE.Vector3().crossVectors(u, Y).normalize();
      const d = new THREE.Quaternion().setFromAxisAngle(ax, a - opt.lean * DEG);
      const part = powQ(d, 1 / 3);
      for (const n of ['Spine', 'Spine1', 'Spine2']) worldRot(B[n], part);
    }
    stat.lean1 = Math.max(stat.lean1, chestUp.clone().applyQuaternion(B.Spine2.getWorldQuaternion(new THREE.Quaternion())).angleTo(Y) / DEG);
    // 2) head pitch inside [lo, hi], keeping where it looks sideways
    const hq = B.Head.getWorldQuaternion(new THREE.Quaternion());
    const fw = headFwd.clone().applyQuaternion(hq);
    const p = Math.asin(Math.max(-1, Math.min(1, fw.y))) / DEG;
    stat.pitch0 = [Math.min(stat.pitch0[0], p), Math.max(stat.pitch0[1], p)];
    if (pass === 1) { sum += p; return; }
    const pc = Math.max(opt.lo, Math.min(opt.hi, p + shift));
    if (pc !== p) {
      const h = Math.hypot(fw.x, fw.z) || 1e-6;
      const fw2 = new THREE.Vector3(fw.x / h * Math.cos(pc * DEG), Math.sin(pc * DEG), fw.z / h * Math.cos(pc * DEG));
      const d = new THREE.Quaternion().setFromUnitVectors(fw, fw2);
      worldRot(B.Neck, powQ(d, 0.5)); worldRot(B.Head, powQ(d, 0.5));
    }
    // 3) head roll: the up axis may tip sideways at most opt.roll degrees
    {
      const hq2 = B.Head.getWorldQuaternion(new THREE.Quaternion());
      const f2 = headFwd.clone().applyQuaternion(hq2), up = headUp.clone().applyQuaternion(hq2);
      const side = new THREE.Vector3().crossVectors(f2, Y).normalize();        // horizontal-ish right axis
      const roll = Math.asin(Math.max(-1, Math.min(1, up.dot(side)))) / DEG;
      const rc = Math.max(-opt.roll, Math.min(opt.roll, roll));
      if (pass === 2) stat.roll0 = Math.max(stat.roll0 || 0, Math.abs(roll));
      // up·side = sin(roll) for a turn about +forward, so turning back by (roll - rc) means a negative angle
      if (rc !== roll) worldRot(B.Head, new THREE.Quaternion().setFromAxisAngle(f2, -(roll - rc) * DEG));
    }
    const fw3 = headFwd.clone().applyQuaternion(B.Head.getWorldQuaternion(new THREE.Quaternion()));
    const p3 = Math.asin(fw3.y) / DEG; stat.pitch1 = [Math.min(stat.pitch1[0], p3), Math.max(stat.pitch1[1], p3)];
    for (const n of names) { const q = B[n].quaternion; tr[n].values.splice(f * 4, 4, q.x, q.y, q.z, q.w); }
  });
  if (pass === 1) { shift = Number.isFinite(opt.mid) ? opt.mid - sum / times.length : 0; stat.pitch0 = [90, -90]; }
  }
  // keep neighbouring frames on the same quaternion hemisphere (no flips when the mixer interpolates)
  for (const n of names) { const v = tr[n].values; for (let i = 4; i < v.length; i += 4) if (v[i] * v[i - 4] + v[i + 1] * v[i - 3] + v[i + 2] * v[i - 2] + v[i + 3] * v[i - 1] < 0) for (let k = 0; k < 4; k++) v[i + k] = -v[i + k]; }
  for (const n of names) tr[n].values = tr[n].values.map((x) => Math.round(x * 1e4) / 1e4);
  clipJson.userData = Object.assign({}, clipJson.userData, { posture: { lean: opt.lean, head: [opt.lo, opt.hi], mid: opt.mid, roll: opt.roll } });
  return { clip: clipJson, stat };
};
window.posefixReady = true;
