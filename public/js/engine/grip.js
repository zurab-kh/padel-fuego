import * as Fuego from './core/index.js';

// ---------- Right fist ----------
// The rig has no finger bones (the hand is one open mitt), so the fingers are curled in the mesh itself:
// every vertex past the knuckle line is wrapped around a cylinder — the racket handle — in hand-bone space.
// The racket is then parented to the hand bone with its handle on that same cylinder axis.
function handFrame(root) {
  let hand = null; root.traverse((o) => { if (o.isBone && /RightHand$/.test(o.name) && !hand) hand = o; });
  if (!hand) return null;
  const tip = hand.children.find((c) => c.isBone);
  let sk = null, mesh = null;
  root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton.bones.includes(hand) && !mesh) { mesh = o; sk = o.skeleton; } });
  if (!mesh) return null;
  const hi = sk.bones.indexOf(hand);
  const boneInv = sk.boneInverses[hi];
  const boneBind = boneInv.clone().invert();                    // hand bone in world-at-bind space
  const rq = new Fuego.Quaternion(); boneBind.decompose(new Fuego.Vector3(), rq, new Fuego.Vector3());
  const inv = rq.clone().invert();
  const f = tip && tip.position.lengthSq() > 1e-8 ? tip.position.clone().normalize() : new Fuego.Vector3(0, 1, 0);
  const len = tip ? tip.position.length() : 0.18;
  const down = new Fuego.Vector3(0, -1, 0).applyQuaternion(inv);
  const n = down.addScaledVector(f, -down.dot(f)).normalize();                                  // toward the palm
  const fw = new Fuego.Vector3(0, 0, 1).applyQuaternion(inv);
  const t = fw.addScaledVector(f, -fw.dot(f)).addScaledVector(n, -fw.dot(n)).normalize();      // toward the thumb
  const kids = [hi]; sk.bones.forEach((bn, i) => { if (bn.parent === hand) kids.push(i); });
  return { hand, mesh, sk, hi, kids, boneInv, boneBind, f, n, t, len };
}
export function curlFist(root) {
  const H = handFrame(root); if (!H) return;
  root.userData.fist = null;
  const meshes = []; root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton.bones.includes(H.hand)) meshes.push(o); });
  const P = new Fuego.Vector3(), Q = new Fuego.Vector3();
  // pass 1: hand-local coordinates (u along the fingers, v toward the palm, w toward the thumb) of hand vertices
  const recs = [];
  for (const m of meshes) {
    const g = m.geometry; if (g.userData.fisted) continue;
    const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (!si || !sw) continue;
    const hi = m.skeleton.bones.indexOf(H.hand);
    const kids = [hi]; m.skeleton.bones.forEach((bn, i) => { if (bn.parent === H.hand) kids.push(i); });
    const toLocal = new Fuego.Matrix4().multiplyMatrices(m.skeleton.boneInverses[hi], m.bindMatrix);
    const toMesh = new Fuego.Matrix4().multiplyMatrices(m.bindMatrixInverse, m.skeleton.boneInverses[hi].clone().invert());
    for (let i = 0; i < pos.count; i++) {
      let wh = 0;
      const ix = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], wx = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
      for (let k = 0; k < 4; k++) if (kids.includes(ix[k])) wh += wx[k];
      if (wh < 0.05) continue;
      P.fromBufferAttribute(pos, i).applyMatrix4(toLocal);
      recs.push({ m, i, wh, u: P.dot(H.f), v: P.dot(H.n), w: P.dot(H.t), toMesh, toLocal });
    }
  }
  const L = H.len;
  const dbg = root.userData.fistDbg = { meshes: meshes.length, recs: recs.length, L, uMax: 0, uMin: 0 };
  if (recs.length) { dbg.uMax = Math.max(...recs.map((r) => r.u)); dbg.uMin = Math.min(...recs.map((r) => r.u)); dbg.vR = [Math.min(...recs.map((r) => r.v)), Math.max(...recs.map((r) => r.v))]; dbg.wR = [Math.min(...recs.map((r) => r.w)), Math.max(...recs.map((r) => r.w))]; }
  if (recs.length < 20) return;
  const tips = recs.filter((r) => r.u > 0.88 * L && r.wh > 0.5);   // only the long fingers reach this far, not the thumb
  dbg.tips = tips.length;
  if (tips.length < 4) return;
  let wMin = 1e9, wMax = -1e9; for (const r of tips) { wMin = Math.min(wMin, r.w); wMax = Math.max(wMax, r.w); }
  // which side is the palm? the thumb sits on it. Thumb = hand vertices well out on the thumb side.
  const thumb = recs.filter((r) => r.w > wMax + 0.012 && r.wh > 0.5);
  const fing = recs.filter((r) => r.u > 0.55 * L && r.wh > 0.5);
  const avg = (a, k) => a.reduce((x, r) => x + r[k], 0) / Math.max(1, a.length);
  dbg.thumbN = thumb.length; dbg.thumbV = avg(thumb, 'v'); dbg.fingV = avg(fing, 'v'); dbg.thumbU = avg(thumb, 'u');
  if (thumb.length > 8 && dbg.thumbV < dbg.fingV) { H.n.negate(); for (const r of recs) r.v = -r.v; dbg.flipped = true; }
  // the palm plane: principal axes of the finger cross-section (v,w) — the mitt is usually rolled a bit
  const F = recs.filter((r) => r.u > 0.12 * L && r.u < 0.42 * L && r.wh > 0.5 && r.w > wMin - 0.01 && r.w < wMax + 0.01);  // the palm slab
  let mv = 0, mw = 0; for (const r of F) { mv += r.v; mw += r.w; } mv /= F.length; mw /= F.length;
  let cvv = 0, cww = 0, cvw = 0; for (const r of F) { const a = r.v - mv, b = r.w - mw; cvv += a * a; cww += b * b; cvw += a * b; }
  let phi = 0.5 * Math.atan2(2 * cvw, cww - cvv);                              // major axis angle from w toward v
  { const tr = cvv + cww, dt = cvv * cww - cvw * cvw, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - dt)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - dt));
    if (Math.sqrt(l1 / Math.max(1e-12, l2)) < 1.6) phi = 0; }                     // a cupped, roundish palm: keep the bind-pose axes
  const tN = H.t.clone().multiplyScalar(Math.cos(phi)).addScaledVector(H.n, Math.sin(phi)).normalize();
  const nN = H.n.clone().multiplyScalar(Math.cos(phi)).addScaledVector(H.t, -Math.sin(phi)).normalize();
  H.t.copy(tN); H.n.copy(nN);
  for (const r of recs) { const v = r.v, w = r.w; r.v = v * Math.cos(phi) - w * Math.sin(phi); r.w = w * Math.cos(phi) + v * Math.sin(phi); }
  dbg.phi = phi; { const tr = cvv + cww, dt = cvv * cww - cvw * cvw, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - dt)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - dt)); dbg.ecc = Math.sqrt(l1 / Math.max(1e-12, l2)); }
  const FF = recs.filter((r) => r.u > 0.74 * L && r.wh > 0.5);
  wMin = 1e9; wMax = -1e9; for (const r of tips) { wMin = Math.min(wMin, r.w); wMax = Math.max(wMax, r.w); }
  let vm = 0; for (const r of FF) vm += r.v; vm /= FF.length;
  let sd = 0; for (const r of FF) sd += (r.v - vm) * (r.v - vm); sd = Math.sqrt(sd / FF.length);
  const half = Math.min(0.016, Math.max(0.006, sd * 1.6));                     // finger half-thickness
  const k0 = FIST.knuckle * L;                                                 // knuckle line
  const R = FIST.handle + half;                                                // wrap radius at the finger midline
  const wc = (wMin + wMax) / 2;
  // A diagonal grip crosses the palm from the heel to the index knuckle.
  // Bend the fingers about that same line in the palm plane.
  const skew=.18, sin=Math.sin(skew), cos=Math.cos(skew);
  const shaft=H.t.clone().multiplyScalar(cos).addScaledVector(H.f,sin);
  // Wrap the fingers around the handle axis, leaving the thumb free.
  const N = new Fuego.Vector3(), rot = new Fuego.Quaternion();
  const curlAxis=H.t.clone().cross(H.f).dot(H.n)>0?shaft:shaft.clone().negate();
  for (const r of recs) {
    const g = r.m.geometry, pos = g.attributes.position, nor = g.attributes.normal;
    const u=(r.u-k0)*cos-(r.w-wc)*sin;
    const w=(r.w-wc)*cos+(r.u-k0)*sin;
    if (u<=0 || r.w < wMin - 0.03 || r.w > wMax + 0.012) continue;
    // fade out only toward the web of the thumb; the outside of the little finger curls with it whole (a faded
    // edge there stayed straight and stuck out of the fist like a thin spike)
    const edge = Math.min(1, Math.max(0, (wMax + 0.012 - r.w) / 0.012));
    const s0 = u, d = r.v - vm;
    const th = Math.min(s0 / R, FIST.maxCurl);
    const rr = Math.max(0.004, R - d);
    const u2 = rr * Math.sin(th) + Math.max(0, s0 - th * R) * Math.cos(th);
    const v2 = vm + R - rr * Math.cos(th) + Math.max(0, s0 - th * R) * Math.sin(th);
    const a = (r.wh > 0.95 ? 1 : r.wh) * edge;
    const along=u+(u2-u)*a;
    const uu=k0+along*cos+w*sin, vv=r.v+(v2-r.v)*a;
    const ww=wc+w*cos-along*sin;
    Q.copy(H.f).multiplyScalar(uu).addScaledVector(H.n, vv).addScaledVector(H.t, ww).applyMatrix4(r.toMesh);
    pos.setXYZ(r.i, Q.x, Q.y, Q.z);
    if (nor) {
      // normals turn with the finger: rotation by th·a about +w (u → v)
      N.fromBufferAttribute(nor, r.i).transformDirection(r.toLocal);
      rot.setFromAxisAngle(curlAxis, th * a);
      // the axis sign is chosen so +u rotates toward +v
      N.applyQuaternion(rot).transformDirection(r.toMesh);
      nor.setXYZ(r.i, N.x, N.y, N.z);
    }
  }
  dbg.wMin = wMin; dbg.wMax = wMax; dbg.partial = recs.filter((r) => r.u > k0 && r.wh < 0.95).length; dbg.half = half; dbg.curled = recs.filter((r) => r.u > k0 && r.w >= wMin - 0.006 && r.w <= wMax + 0.006).length; dbg.k0 = k0; dbg.R = R; dbg.vm = vm;
  for (const m of meshes) { const g = m.geometry; g.attributes.position.needsUpdate = true; if (g.attributes.normal) g.attributes.normal.needsUpdate = true; g.computeBoundingSphere(); g.userData.fisted = true; }
  // Handle anchor at the centre of the curled fingers.
  const centre = H.f.clone().multiplyScalar(k0).addScaledVector(H.n, vm + R).addScaledVector(H.t, wc);
  root.userData.fist = { centre, f: H.f.clone(), n: H.n.clone(), t: shaft, R, half };
}
const FIST = { knuckle: 0.5, handle: 0.0135, maxCurl: 4.0 };


// Set a fixed bevel angle, opening the knuckles toward the forehand.
// Some source hands have an inverted palm normal. The two sides of the
// blade are equivalent, so orient X toward the wrist on all eight rigs.
function gripFrame(srcRoot) {
  const F=srcRoot.userData.fist;
  if(!F)return null;
  const ry=F.t.clone().normalize(),rz=F.n.clone().normalize();
  const rx=new Fuego.Vector3().crossVectors(ry,rz).normalize();
  if(rx.dot(F.f)>0){rx.negate();rz.negate();}
  const q=new Fuego.Quaternion().setFromRotationMatrix(new Fuego.Matrix4().makeBasis(rx,ry,rz)).normalize();
  q.multiply(new Fuego.Quaternion().setFromAxisAngle(new Fuego.Vector3(0,1,0),-.21));
  return {pos:F.centre.clone(),q};
}

// The scanned lanyard originally extends 14 cm sideways like a rigid
// rod. Bend just the cord back around the wrist in grip space. Cache
// the corrected mesh once because every rig uses the same shaft frame.
const fitted=new WeakMap();
function fitLoop(paddle,mesh){
  const source=mesh.geometry;
  if(fitted.has(source)){mesh.geometry=fitted.get(source);return;}
  const geometry=source.clone(),a=geometry.attributes.position;
  const point=new Fuego.Vector3();
  for(let i=0;i<a.count;i++){
    point.fromBufferAttribute(a,i);
    paddle.worldToLocal(mesh.localToWorld(point));
    if(point.y>-.028)continue;
    const r=Math.hypot(point.x,point.z);
    if(r<=.022)continue;
    const u=Math.min(1,(r-.022)/.118);
    const x=point.x,z=point.z;
    // Rotate the loop toward the wrist while preserving the butt cap.
    point.x+=(.72*x+.38*z-x)*u;
    point.y+=.045*u*u;
    point.z+=(-.59*x+.68*z-z)*u;
    mesh.worldToLocal(paddle.localToWorld(point));
    a.setXYZ(i,point.x,point.y,point.z);
  }
  geometry.computeBoundingSphere();
  fitted.set(source,geometry);
  mesh.geometry=geometry;
}

export function mountPaddle(asset,hand,root){
  const paddle=new Fuego.Group(),shell=new Fuego.Group(),model=asset.clone(true);
  // The wrist strap widens the GLB bounds. Fit to the central shaft
  // (-3.5, -41 mm) and blade (-4, -45 mm) instead of those bounds.
  model.rotation.y=Math.PI/2;
  model.position.set(.0035,.18,.041);
  shell.rotation.x=.014;
  shell.add(model);
  const casing=new Fuego.Group();
  casing.scale.z=.77;
  casing.add(shell);
  paddle.add(casing);
  paddle.updateMatrixWorld(true);
  model.traverse(o=>{if(o.isMesh)fitLoop(paddle,o)});
  const grip=gripFrame(root);
  hand.add(paddle);
  if(grip){paddle.position.copy(grip.pos);paddle.quaternion.copy(grip.q);}
  else paddle.position.y=.075;
  return paddle;
}
