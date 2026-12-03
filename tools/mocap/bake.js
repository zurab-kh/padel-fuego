// Retarget MediaPipe world landmarks onto the game's Mixamo skeleton and bake an AnimationClip.
// window.bake(landmarksJson, name) -> clip JSON with userData.contact (seconds)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

async function loadModel(url) {
  if (/\.glb$/.test(url)) { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); return l.loadAsync(url); }   // the game's meshopt GLBs
  const json = await (await fetch(url)).json();
  const m = /^data:[^,]*;base64,(.*)$/.exec(json.buffers[0].uri);
  const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  json.buffers = [{ byteLength: bin.length }];
  (json.images || []).forEach((im) => { delete im.uri; }); json.images = []; json.textures = [];
  (json.materials || []).forEach((mt) => { const p = mt.pbrMetallicRoughness || {}; delete p.baseColorTexture; delete p.metallicRoughnessTexture; delete mt.normalTexture; delete mt.occlusionTexture; delete mt.emissiveTexture; });
  let jt = JSON.stringify(json); while (jt.length % 4) jt += ' ';
  const jb = new TextEncoder().encode(jt), pad = Math.ceil(bin.length / 4) * 4;
  const glb = new ArrayBuffer(28 + jb.length + pad), dv = new DataView(glb);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, glb.byteLength, true);
  dv.setUint32(12, jb.length, true); dv.setUint32(16, 0x4E4F534A, true); new Uint8Array(glb, 20, jb.length).set(jb);
  dv.setUint32(20 + jb.length, pad, true); dv.setUint32(24 + jb.length, 0x004E4942, true); new Uint8Array(glb, 28 + jb.length, bin.length).set(bin);
  return new Promise((res, rej) => new GLTFLoader().parse(glb, '', res, rej));
}

const L = { nose: 0, lEar: 7, rEar: 8, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lPi: 17, rPi: 18, lIn: 19, rIn: 20, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28, lHe: 29, rHe: 30, lFt: 31, rFt: 32 };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

window.bake = async function bake(data, name, modelUrl) {
  const gltf = await loadModel(modelUrl);
  const root = gltf.scene; root.updateMatrixWorld(true);
  const bones = {};
  root.traverse((o) => { if (o.isBone) { const m = o.name.match(/mixamorig:?(\w+)$/); if (m) bones[m[1]] = o; } });
  const need = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot', 'LeftToeBase', 'RightToeBase'];
  const missing = need.filter((n) => !bones[n]); if (missing.length) throw new Error('missing bones ' + missing);
  const rest = {}; for (const n in bones) rest[n] = { q: bones[n].quaternion.clone(), p: bones[n].position.clone(), wq: bones[n].getWorldQuaternion(new THREE.Quaternion()) };
  const restHipY = bones.Hips.getWorldPosition(V()).y;
  const legLenModel = bones.LeftUpLeg.getWorldPosition(V()).distanceTo(bones.LeftLeg.getWorldPosition(V())) + bones.LeftLeg.getWorldPosition(V()).distanceTo(bones.LeftFoot.getWorldPosition(V()));

  const F = data.frames.map((fr) => fr.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const fps = data.fps, N = F.length;
  // yaw-align: pelvis forward of the first frames -> +Z
  const fwdOf = (f) => { const r = V().subVectors(f[L.rHip], f[L.lHip]); const u = V().addVectors(f[L.lSh], f[L.rSh]).multiplyScalar(0.5).sub(V().addVectors(f[L.lHip], f[L.rHip]).multiplyScalar(0.5)); return V().crossVectors(u, r).setY(0).normalize(); };
  const f0 = V(); for (let k = 0; k < Math.min(6, N); k++) f0.add(fwdOf(F[k])); f0.normalize();
  const yaw = Math.atan2(f0.x, f0.z), align = new THREE.Quaternion().setFromAxisAngle(V().set(0, 1, 0), -yaw);
  F.forEach((f) => f.forEach((p) => p.applyQuaternion(align)));
  const mid = (a, b) => V().addVectors(a, b).multiplyScalar(0.5);
  const legLenLM = (f) => f[L.lHip].distanceTo(f[L.lKn]) + f[L.lKn].distanceTo(f[L.lAn]);
  let lmLeg = 0; for (let k = 0; k < N; k++) lmLeg += (legLenLM(F[k]) + F[k][L.rHip].distanceTo(F[k][L.rKn]) + F[k][L.rKn].distanceTo(F[k][L.rAn])) / 2; lmLeg /= N;
  const hScale = legLenModel / lmLeg;

  const basisQ = (right, up) => { // model axes: right=-X, up=+Y, forward=+Z
    const u = up.clone().normalize(); const f = V().crossVectors(u, right).normalize(); const r = V().crossVectors(f, u).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(r.clone().negate(), u, f));
  };
  const setWorldQ = (bone, wq) => { const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion()); bone.quaternion.copy(pq.invert().multiply(wq)); bone.updateMatrixWorld(true); };
  const aim = (bone, child, dir) => {
    const a = bone.getWorldPosition(V()), b = child.getWorldPosition(V());
    const cur = b.sub(a).normalize(); const q = new THREE.Quaternion().setFromUnitVectors(cur, dir.clone().normalize());
    setWorldQ(bone, q.multiply(bone.getWorldQuaternion(new THREE.Quaternion())));
  };
  const toModel = (v) => v; // landmarks already in a y-up, model-facing frame after alignment

  // Calibration: the landmark frames are measured against the model's own rest pose (its hip line, shoulder line and
  // torso axis are not exactly the canonical axes), so a neutral human stance maps onto a neutral model stance.
  const wp = (n) => bones[n].getWorldPosition(V());
  const restUp = V().subVectors(mid(wp('LeftArm'), wp('RightArm')), mid(wp('LeftUpLeg'), wp('RightUpLeg')));
  const restHipB = basisQ(V().subVectors(wp('RightUpLeg'), wp('LeftUpLeg')), restUp).invert();
  const restChestB = basisQ(V().subVectors(wp('RightArm'), wp('LeftArm')), restUp).invert();
  const DEG = Math.PI / 180;
  // Anatomical limits (degrees). Sources: AAOS normal range of motion; cervical spine ~45° flexion / ~45° extension
  // / ~70-80° rotation, thoracolumbar ~60° flexion; we keep well inside them because video depth is noisy.
  const LIM = { torsoLean: 38, torsoSide: 22, chestBend: 30, headDown: 28, headUp: 22, headYaw: 65, headRoll: 18, wrist: 55 };
  // MediaPipe's ear landmarks sit near the tragus; the nose tip is ~15-20° below the tragus line when a person
  // looks straight ahead (Frankfort plane horizontal). Without this the head always pitches down onto the chest.
  const NOSE_PITCH = 12 * DEG;
  const tmpQ = new THREE.Quaternion();
  // limit a direction expressed in a parent frame: yaw about +Y, pitch about the right axis
  const clampDir = (d, yawMax, pitchDown, pitchUp) => {
    const yaw = Math.max(-yawMax, Math.min(yawMax, Math.atan2(d.x, d.z)));
    const pitch = Math.max(-pitchDown, Math.min(pitchUp, Math.atan2(d.y, Math.hypot(d.x, d.z))));
    return V().set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  };
  // keep a torso "up" vector within lean limits (forward/back about the hip line, sideways about forward)
  const clampUp = (u, fwd, side) => {
    const r = V().crossVectors(V(0, 1, 0), fwd).normalize();   // world right-ish
    let a = Math.atan2(u.dot(fwd), u.y), b = Math.atan2(u.dot(r), u.y);
    a = Math.max(-LIM.torsoLean * DEG * 0.5, Math.min(LIM.torsoLean * DEG, a));
    b = Math.max(-side * DEG, Math.min(side * DEG, b));
    return V().set(0, 1, 0).addScaledVector(fwd, Math.tan(a)).addScaledVector(r, Math.tan(b)).normalize();
  };
  const tracks = {}; const names = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'].filter((n) => bones[n]);
  names.forEach((n) => (tracks[n] = []));
  const hipPos = [];
  let prevQ = {};
  const restShDir = {};
  for (const S of ['Left', 'Right']) if (bones[S + 'Shoulder']) restShDir[S] = V().subVectors(wp(S + 'Arm'), wp(S + 'Shoulder')).normalize();
  for (let k = 0; k < N; k++) {
    const f = F[k];
    for (const n in bones) { bones[n].quaternion.copy(rest[n].q); bones[n].position.copy(rest[n].p); }
    root.updateMatrixWorld(true);
    const hipC = mid(f[L.lHip], f[L.rHip]), shC = mid(f[L.lSh], f[L.rSh]);
    const hipR = V().subVectors(f[L.rHip], f[L.lHip]), shR = V().subVectors(f[L.rSh], f[L.lSh]);
    const pelvisFwd = V().crossVectors(V(0, 1, 0), hipR.clone().setY(0).normalize());   // fwd = up x right
    if (pelvisFwd.lengthSq() < 1e-6) pelvisFwd.set(0, 0, 1);
    pelvisFwd.normalize();
    const up = clampUp(V().subVectors(shC, hipC).normalize(), pelvisFwd, LIM.torsoSide);
    const qHip = basisQ(hipR, up).multiply(restHipB);
    let qChest = basisQ(shR, up).multiply(restChestB);
    // the chest may twist against the pelvis (that is the stroke's power), but not bend more than LIM.chestBend
    { const rel = qHip.clone().invert().multiply(qChest); const ang = 2 * Math.acos(Math.min(1, Math.abs(rel.w)));
      if (ang > (LIM.chestBend + 40) * DEG) qChest = qHip.clone().slerp(qChest, (LIM.chestBend + 40) * DEG / ang); }
    // hips height from the lowest foot point
    const footMin = Math.min(...[L.lAn, L.rAn, L.lHe, L.rHe, L.lFt, L.rFt].map((j) => f[j].y));
    const hipH = (hipC.y - footMin) * hScale + 0.04;
    bones.Hips.position.y = rest.Hips.p.y * (hipH / restHipY);
    setWorldQ(bones.Hips, qHip.clone().multiply(rest.Hips.wq));
    const sl = (t) => qHip.clone().slerp(qChest, t);
    setWorldQ(bones.Spine, sl(0.3).multiply(rest.Spine.wq));
    setWorldQ(bones.Spine1, sl(0.65).multiply(rest.Spine1.wq));
    setWorldQ(bones.Spine2, sl(1).multiply(rest.Spine2.wq));
    // head: ears give the left-right axis, nose (corrected to the Frankfort plane) the facing; limited to the
    // cervical range relative to the chest, the neck takes half of it
    {
      const earC = mid(f[L.lEar], f[L.rEar]);
      const hr = V().subVectors(f[L.rEar], f[L.lEar]).normalize();
      let hf = V().subVectors(f[L.nose], earC); hf.addScaledVector(hr, -hf.dot(hr)).normalize();
      hf.applyAxisAngle(hr.clone().negate(), -NOSE_PITCH);   // tip the facing up to the neutral line
      const chestInv = qChest.clone().invert();
      const fl = hf.clone().applyQuaternion(chestInv);       // facing in the chest frame (+Z fwd, +Y up)
      const fc = clampDir(fl, LIM.headYaw * DEG, LIM.headDown * DEG, LIM.headUp * DEG);
      const xr = hr.clone().applyQuaternion(chestInv).negate();   // model +X = the subject's left
      xr.addScaledVector(fc, -xr.dot(fc)).normalize();
      // roll: pull the head's left-right axis toward the chest's horizontal
      const flat = xr.clone().setY(0); flat.addScaledVector(fc, -flat.dot(fc));
      if (flat.lengthSq() > 1e-6) { flat.normalize(); const rollA = xr.angleTo(flat); if (rollA > LIM.headRoll * DEG) xr.copy(flat.lerp(xr, LIM.headRoll * DEG / rollA)).normalize(); }
      const uu = V().crossVectors(fc, xr).normalize();   // Y = Z x X
      xr.crossVectors(uu, fc).normalize();
      const qHeadL = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xr, uu, fc));
      const qHead = qChest.clone().multiply(qHeadL);
      setWorldQ(bones.Neck, qChest.clone().slerp(qHead, 0.5).multiply(rest.Neck.wq));
      setWorldQ(bones.Head, qHead.multiply(rest.Head.wq));
    }
    // limbs
    for (const [s, S] of [['l', 'Left'], ['r', 'Right']]) {
      const armDir = V().subVectors(f[L[s + 'El']], f[L[s + 'Sh']]).normalize();
      // scapulohumeral rhythm: the collarbone follows the upper arm a little (raising the arm lifts the shoulder,
      // reaching forward protracts it); hanging arms leave it at rest
      if (bones[S + 'Shoulder'] && restShDir[S]) {
        const up = Math.max(0, armDir.y), fw = Math.max(0, armDir.z);
        const tgt = restShDir[S].clone().add(V(0, up * 0.28, fw * 0.18)).normalize();
        aim(bones[S + 'Shoulder'], bones[S + 'Arm'], tgt);
      }
      aim(bones[S + 'Arm'], bones[S + 'ForeArm'], armDir);
      const foreDir = V().subVectors(f[L[s + 'Wr']], f[L[s + 'El']]).normalize();
      aim(bones[S + 'ForeArm'], bones[S + 'Hand'], foreDir);
      const handC = mid(f[L[s + 'In']], f[L[s + 'Pi']]);
      const hc = bones[S + 'Hand'].children.find((c) => c.isBone);
      if (hc) {
        let hd = V().subVectors(handC, f[L[s + 'Wr']]).normalize();
        const a = hd.angleTo(foreDir);
        if (a > LIM.wrist * DEG) hd = foreDir.clone().lerp(hd, LIM.wrist * DEG / a).normalize();
        aim(bones[S + 'Hand'], hc, hd);
      }
      aim(bones[S + 'UpLeg'], bones[S + 'Leg'], V().subVectors(f[L[s + 'Kn']], f[L[s + 'Hip']]));
      aim(bones[S + 'Leg'], bones[S + 'Foot'], V().subVectors(f[L[s + 'An']], f[L[s + 'Kn']]));
      aim(bones[S + 'Foot'], bones[S + 'ToeBase'], V().subVectors(f[L[s + 'Ft']], f[L[s + 'He']]).multiplyScalar(1).add(V().set(0, -0.02, 0)));
    }
    for (const n of names) {
      const q = bones[n].quaternion.clone();
      if (prevQ[n] && prevQ[n].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); // keep hemisphere continuous
      prevQ[n] = q; tracks[n].push(q.x, q.y, q.z, q.w);
    }
    hipPos.push(rest.Hips.p.x, bones.Hips.position.y, rest.Hips.p.z);
  }
  // contact: forehand-type strokes meet the ball where the hitting hand is furthest in front of the body;
  // the smash where it is highest. Searched around the fastest part of the swing.
  let best = 0, kPeak = 0;
  for (let k = 1; k < N - 1; k++) { const sp = F[k + 1][L.rWr].distanceTo(F[k - 1][L.rWr]); if (sp > best) { best = sp; kPeak = k; } }
  const lo = Math.max(1, kPeak - Math.round(fps * 0.45)), hi = Math.min(N - 1, kPeak + Math.round(fps * 0.15));
  let kc = kPeak, bestV = -1e9;
  for (let k = lo; k <= hi; k++) {
    const hc = mid(F[k][L.lHip], F[k][L.rHip]);
    const v = name === 'oh' ? F[k][L.rWr].y - hc.y : name === 'sv' ? F[k][L.rWr].z - hc.z - Math.max(0, F[k][L.rWr].y - hc.y) : F[k][L.rWr].z - hc.z;
    if (v > bestV) { bestV = v; kc = k; }
  }
  const contact = typeof data.contact === 'number' ? data.contact : kc / fps;   // segment.py already found it
  const times = Array.from({ length: N }, (_, k) => k / fps);
  const kt = names.map((n) => new THREE.QuaternionKeyframeTrack(bones[n].name + '.quaternion', times, tracks[n]));
  kt.push(new THREE.VectorKeyframeTrack(bones.Hips.name + '.position', times, hipPos));
  const clip = new THREE.AnimationClip(name, N / fps, kt);
  const out = THREE.AnimationClip.toJSON(clip);
  out.userData = { contact: +contact.toFixed(3), fps, frames: N, peakWristSpeed: +(best * fps / 2).toFixed(2) };
  return out;
};
window.bakeReady = true;
