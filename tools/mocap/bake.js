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
const V = () => new THREE.Vector3();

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

  const tracks = {}; const names = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
  names.forEach((n) => (tracks[n] = []));
  const hipPos = [];
  let prevQ = {};
  for (let k = 0; k < N; k++) {
    const f = F[k];
    for (const n in bones) { bones[n].quaternion.copy(rest[n].q); bones[n].position.copy(rest[n].p); }
    root.updateMatrixWorld(true);
    const hipC = mid(f[L.lHip], f[L.rHip]), shC = mid(f[L.lSh], f[L.rSh]);
    const up = V().subVectors(shC, hipC);
    const qHip = basisQ(V().subVectors(f[L.rHip], f[L.lHip]), up);
    const qChest = basisQ(V().subVectors(f[L.rSh], f[L.lSh]), up);
    // hips height from the lowest foot point
    const footMin = Math.min(...[L.lAn, L.rAn, L.lHe, L.rHe, L.lFt, L.rFt].map((j) => f[j].y));
    const hipH = (hipC.y - footMin) * hScale + 0.04;
    bones.Hips.position.y = rest.Hips.p.y * (hipH / restHipY);
    setWorldQ(bones.Hips, qHip.clone().multiply(rest.Hips.wq));
    const sl = (t) => qHip.clone().slerp(qChest, t);
    setWorldQ(bones.Spine, sl(0.35).multiply(rest.Spine.wq));
    setWorldQ(bones.Spine1, sl(0.7).multiply(rest.Spine1.wq));
    setWorldQ(bones.Spine2, sl(1).multiply(rest.Spine2.wq));
    // head: ears give its yaw/roll, ear-midpoint gives its lean
    const earC = mid(f[L.lEar], f[L.rEar]);
    const qHead = basisQ(V().subVectors(f[L.rEar], f[L.lEar]), V().subVectors(earC, shC));
    setWorldQ(bones.Neck, qChest.clone().slerp(qHead, 0.4).multiply(rest.Neck.wq));
    setWorldQ(bones.Head, qHead.clone().multiply(rest.Head.wq));
    // limbs
    for (const [s, S] of [['l', 'Left'], ['r', 'Right']]) {
      aim(bones[S + 'Arm'], bones[S + 'ForeArm'], V().subVectors(f[L[s + 'El']], f[L[s + 'Sh']]));
      aim(bones[S + 'ForeArm'], bones[S + 'Hand'], V().subVectors(f[L[s + 'Wr']], f[L[s + 'El']]));
      const handC = mid(f[L[s + 'In']], f[L[s + 'Pi']]);
      const hc = bones[S + 'Hand'].children.find((c) => c.isBone);
      if (hc) aim(bones[S + 'Hand'], hc, V().subVectors(handC, f[L[s + 'Wr']]));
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
