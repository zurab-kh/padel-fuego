import * as Fuego from './core/index.js';

import {bindDigits} from './hands.js';

// Fit a neutral palm frame before adding articulations to the source rig.
function handFrame(root,side) {
  let hand = null; root.traverse((o) => { if (o.isBone && o.name.endsWith(side+'Hand') && !hand) hand = o; });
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
  // The athletic bind distributes pronation along the right forearm.
  // Use that same frame for the finger wrap and the rigid handle.
  if(side==='Right' && mesh.geometry.attributes.part){
    n.applyAxisAngle(f,1.72);t.applyAxisAngle(f,1.72);
  }
  const kids = [hi]; sk.bones.forEach((bn, i) => { if (bn.parent === hand) kids.push(i); });
  return { hand, mesh, sk, hi, kids, boneInv, boneBind, f, n, t, len };
}
export function curlFist(root) {
  fitHand(root,'Left');
  fitHand(root,'Right');
}
function fitHand(root,side){
  const H=handFrame(root,side);if(!H)return;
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
      const id=g.attributes.digit?.getX(i);
      recs.push({ m, i, wh, digit:id?id-1:null, u: P.dot(H.f), v: P.dot(H.n), w: P.dot(H.t), toMesh, toLocal });
    }
  }
  if(side==='Left'){bindDigits(H,recs,false);return;}
  if(H.mesh.geometry.attributes.digit)return wrapGrip(root,H,recs);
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
  const skew=.36, sin=Math.sin(skew), cos=Math.cos(skew);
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
  bindDigits(H,recs,true);
  root.userData.fist = { centre, f: H.f.clone(), n: H.n.clone(), t: shaft, R, half };
}
// The anatomical mesh carries finger IDs from the original bone weights.
// Preserve each finger's cross section while wrapping its centre line
// around the diagonal grip. Oppose the thumb across the index finger.
function wrapGrip(root,H,recs){
  const g=H.mesh.geometry, {position,normal}=g.attributes;
  const scale=H.len/.184;
  const shaft=H.t.clone().multiplyScalar(Math.cos(.36)).addScaledVector(H.f,Math.sin(.36));
  const across=H.f.clone().multiplyScalar(Math.cos(.36)).addScaledVector(H.t,-Math.sin(.36));
  const centre=H.f.clone().multiplyScalar(.080*scale).addScaledVector(H.n,.009);
  const clamp=x=>Math.max(0,Math.min(1,x));
  const q=new Fuego.Vector3(),p=q.clone(),n=q.clone(),a=q.clone(),b=q.clone(),c=q.clone();
  const adjusted=new Uint8Array(position.count);
  for(const r of recs){
    const d=r.digit;
    if(d==null)continue;
    const u=r.u/scale;
    let mix;
    if(d===4){
      const t=clamp((u-.039)/.068);
      mix=clamp((u-.031)/.041);
      const y=r.v-(.060*t-.012*t*t);
      const z=r.w-(.033+.035*t);
      q.copy(centre).addScaledVector(across,-.046+.041*t+y*.48)
        .addScaledVector(H.n,.002+.039*t+y*.80)
        .addScaledVector(shaft,.023+.026*Math.sin(t*2.7)+z);
    }else{
      const k=[.086,.092,.096,.098][d],tip=[.146,.179,.19,.18][d];
      const t=clamp((u-k)/(tip-k));
      const angle=.49+t*[2.95,3.54,3.82,3.38][d];
      const y=r.v-([-.014,-.019,-.018,-.015][d]+.015*t);
      const z=r.w-([-.032,-.013,.005,.030][d]+[-.016,-.016,-.004,.009][d]*t);
      const radius=Math.min(.036,Math.max(.0145,.024-y));
      mix=clamp((u-.067)/.038);
      q.copy(centre).addScaledVector(across,radius*Math.sin(angle))
        .addScaledVector(H.n,-radius*Math.cos(angle))
        .addScaledVector(shaft,(d-1.5)*.0215+z*.87+.003*t);
    }
    p.fromBufferAttribute(position,r.i).lerp(q.applyMatrix4(r.toMesh),mix*mix*(3-2*mix));
    position.setXYZ(r.i,p.x,p.y,p.z);
    adjusted[r.i]=1;
    normal.setXYZ(r.i,0,0,0);
  }
  const ids=g.index.array;
  for(let i=0;i<ids.length;i+=3){
    if(!(adjusted[ids[i]]||adjusted[ids[i+1]]||adjusted[ids[i+2]]))continue;
    a.fromBufferAttribute(position,ids[i]);
    b.fromBufferAttribute(position,ids[i+1]).sub(a);
    c.fromBufferAttribute(position,ids[i+2]).sub(a);
    n.crossVectors(b,c);
    for(let j=i;j<i+3;j++)if(adjusted[ids[j]]){
      p.fromBufferAttribute(normal,ids[j]).add(n);
      normal.setXYZ(ids[j],p.x,p.y,p.z);
    }
  }
  for(const r of recs)if(adjusted[r.i]){
    n.fromBufferAttribute(normal,r.i).normalize();
    normal.setXYZ(r.i,n.x,n.y,n.z);
  }
  position.needsUpdate=normal.needsUpdate=true;
  g.computeBoundingSphere();
  g.userData.fisted=true;
  bindDigits(H,recs,true);
  root.userData.fist={centre,f:H.f.clone(),n:H.n.clone(),t:shaft,R:.024,half:.010};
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
  q.multiply(new Fuego.Quaternion().setFromAxisAngle(new Fuego.Vector3(0,1,0),-.68));
  // The last finger sits above the butt cap. Leave the security cord
  // outside the fist and the thumb against the upper bevel.
  return {pos:F.centre.clone().addScaledVector(ry,-.027),q};
}

// Remove the rigid scanned loop. wristGear connects a flexible cord
// to the actual forearm, independently of the paddle's orientation.
const fitted=new WeakMap();
function fitLoop(paddle,mesh){
  const source=mesh.geometry;
  if(fitted.has(source)){mesh.geometry=fitted.get(source);return;}
  const geometry=source.clone(),a=geometry.attributes.position;
  const point=new Fuego.Vector3(),keep=new Uint8Array(a.count);
  for(let i=0;i<a.count;i++){
    point.fromBufferAttribute(a,i);
    paddle.worldToLocal(mesh.localToWorld(point));
    keep[i]=point.y>-.028 || (point.y>=-.043 && Math.hypot(point.x,point.z)<.022);
  }
  const ids=geometry.index.array,faces=[];
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2];
    if(keep[a] && keep[b] && keep[c])faces.push(a,b,c);
  }
  geometry.setIndex(faces);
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
