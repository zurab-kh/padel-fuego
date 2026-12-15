import {Quaternion} from '../core/space.js';
import { motionMasks } from '../dynamics.js';
import {venueSun} from '../sun.js';
import { identity,product,axisLength,normals,sunMatrix,clippingPlanes,inView } from './math.js';

export const STRIDE = 20;
export const MAX_DRAWS = 512, MAX_SKINS = 16, BONES = 64;
const temp=new Float64Array(16);
const transform={elements:new Float64Array(16)},rotation=new Quaternion();
// The original rigs have one uniform scale per player. Store that scale
// separately so the rotation stays unit length even on the shortest rig.
// The first two columns store the rotation and translation dual.
export function encodeRigidPose(palette,k){
  const scale=Math.hypot(palette[k],palette[k+1],palette[k+2])||1;
  for(let col=0;col<12;col+=4){
    for(let i=col;i<col+3;i++)transform.elements[i]=palette[k+i]/scale;
  }
  palette[k+8]=scale;
  const {x,y,z,w}=rotation.setFromRotationMatrix(transform).normalize();
  const a=.5*palette[k+12],b=.5*palette[k+13],c=.5*palette[k+14];
  palette[k]=x;palette[k+1]=y;palette[k+2]=z;palette[k+3]=w;
  palette[k+4]=a*w+b*z-c*y;
  palette[k+5]=b*w+c*x-a*z;
  palette[k+6]=c*w+a*y-b*x;
  palette[k+7]=-a*x-b*y-c*z;
}
// Material codes of imported scene assets.
const additive=2, doubleSide=2, backSide=1;
const channels = ['getX','getY','getZ','getW'];
const corners = [0,0,1,0,1,1,0,1];
const quad = [0,1,2,0,2,3];

// Convert interleaved or quantized GLB data once. Animated meshes retain their
// bind-pose vertices on the GPU. Only the palette is streamed for each pose.
export function packVertices(o, out) {
  const a = o.geometry.attributes;
  const n = o.isSprite ? 1 : a.position.count;
  const copies = o.isPoints || o.isSprite ? 4 : 1;
  const skin=o.isSkinnedMesh && !o.material.vertexColors;
  if(skin && !o.geometry.boundingBox)o.geometry.computeBoundingBox();
  const box=o.geometry.boundingBox, height=skin ? box.max.y-box.min.y : 1;
  const types=skin ? o.skeleton.bones.map(({name})=>{
    if(/Spine|Hips/.test(name))return 1;
    if(/Head/.test(name))return 2;
    if(/ForeArm$/.test(name))return 3;
    if(/UpLeg$/.test(name))return 5;
    if(/Arm$/.test(name))return 4;
    return /Leg$/.test(name)?3:0;
  }) : null;
  out ??= new Float32Array(STRIDE * n * copies);
  for (let i=0, k=0; i<n; i++) {
    for (let j=0; j<copies; j++, k+=STRIDE) {
      if (!o.isSprite) {
        out[k]=a.position.getX(i); out[k+1]=a.position.getY(i); out[k+2]=a.position.getZ(i);
      }
      out[k+3]=a.normal?.getX(i) ?? 0;
      out[k+4]=a.normal?.getY(i) ?? 1;
      out[k+5]=a.normal?.getZ(i) ?? 0;
      out[k+6]=copies===4 ? corners[j*2] : a.uv?.getX(i) ?? 0;
      out[k+7]=copies===4 ? corners[j*2+1] : a.uv?.getY(i) ?? 0;
      out[k+8]=a.color?.getX(i) ?? 1;
      out[k+9]=a.color?.getY(i) ?? 1;
      out[k+10]=a.color?.getZ(i) ?? 1;
      out[k+11]=a.color?.itemSize===4 ? a.color.getW(i) : 1;
      if (a.skinWeight) {
        let thigh=0, torso=0, head=0, proximal=0, distal=0;
        for (let c=0;c<4;c++) {
          out[k+12+c]=a.skinIndex[channels[c]](i);
          out[k+16+c]=a.skinWeight[channels[c]](i);
          const type=types?.[out[k+12+c]];
          if(type===1)torso+=out[k+16+c];
          if(type===2)head+=out[k+16+c];
          if(type===3)distal+=out[k+16+c];
          if(type===5)thigh+=out[k+16+c];
          if(type===4 || type===5)proximal+=out[k+16+c];
        }
        if(skin && a.shoe){
          const detail=a.shoe;
          out[k+10]=detail.getX(i);out[k+11]=detail.getY(i);
        }
        if(skin && a.part){
          out[k+10]=a.part.getX(i);
          out[k+11]=a.occlusion?.getX(i)??1;
        }
        if(skin) motionMasks((out[k+1]-box.min.y)/height,out[k+2]/height,torso,head,out,k+8);
        // Negative fabric weights mark shorts. Pin the waist and knees.
        if(skin && thigh>0){
          const y=(out[k+1]-box.min.y)/height;
          if(y<.49)out[k+8]=-thigh*Math.max(0,Math.min(1,(y-.322)*24,(.49-y)*10));
        }
        // Share the hair lane: only elbow/knee blends carry negative values.
        if(skin && distal*proximal>0)out[k+9]=-4*distal*proximal;
        // Reuse the two footwear lanes above the ankles and the fabric
        // lane above the neck. No extra vertex stride or skinned draws.
        if(skin && a.athlete && a.athlete.getY(i)>0){
          out[k+10]=a.athlete.getX(i);out[k+11]=a.athlete.getY(i);
          if(out[k+11]>=2.5)out[k+8]=2+a.athlete.getZ(i);
        }
        if(skin && a.lid && (out[k+10]===0 || out[k+10]===1 || out[k+10]===5)){
          // Skin/lashes carry blink deltas and hair carries edge distance.
          const travel=a.lid.getX(i);
          const scalp=out[k+10]===0 && travel>.049;
          out[k+8]=scalp?0:travel;
          if(out[k+10]!==1)out[k+9]=scalp?travel-.05:0;
        }
      }
    }
  }
  return out;
}

export function packIndices(o) {
  if (o.isSprite || o.isPoints) {
    const n = o.isSprite ? 1 : o.geometry.attributes.position.count;
    const arr = new Uint32Array(6*n);
    for(let i=0;i<n;i++) for(let j=0;j<6;j++) arr[i*6+j] = quad[j]+4*i;
    return arr;
  }
  const geo=o.geometry;
  if (geo.index) return new Uint32Array(geo.index.array);
  const arr = new Uint32Array(geo.attributes.position.count);
  for(let i=0;i<arr.length;i++) arr[i]=i;
  return arr;
}

export function packInstances(o) {
  const count=o.isInstancedMesh ? o.count : 1;
  const data=new Float32Array(count*20);
  for (let i=0;i<count;i++) {
    data.set(o.isInstancedMesh?o.instanceMatrix.array.subarray(i*16,i*16+16):identity,i*20);
    const c=o.instanceColor;
    data[i*20+16]=c?.getX(i) ?? 1;
    data[i*20+17]=c?.getY(i) ?? 1;
    data[i*20+18]=c?.getZ(i) ?? 1;
    data[i*20+19]=1;
  }
  return data;
}

const order = (a,b) => a.layer-b.layer || (a.blend && b.blend ? b.dist-a.dist : a.blend-b.blend) || a.o.id-b.o.id;
export function createDrawList(api) {
  const view = new Float32Array(64), draws=new Float32Array(MAX_DRAWS*64);
  const bones=new Float32Array(MAX_SKINS*BONES*16);
  const frustum=new Float32Array(24);
  let shadowVenue=-1;
  const items=[], cache=new WeakMap();
  let camera, palettes, athlete;
  const mirrors=[];
  function reflectPlayers() {
    // Reuse the bone palette and geometry. Reflect in world space, then
    // clip the view ray against the actual pane in the fragment shader.
    const count=items.length;
    let used=0;
    for(let i=0;i<count;i++){
      const actor=items[i];
      if(!actor.skin && !actor.o.userData.attachment)continue;
      const e=actor.o.matrixWorld.elements;
      for(let j=0;j<2 && items.length<MAX_DRAWS;j++){
        const side=j===1;
        if(side && (Math.abs(e[12])<1.6 || Math.abs(e[14])<4)) continue;
        const plane=side?Math.sign(e[12])*5:-Math.sign(camera.position.z)*10;
        if(!plane || (!side && e[14]*plane<0))continue;
        const r=mirrors[used]??(mirrors[used]={});
        used++;
        Object.assign(r,actor);
        r.mirror=true;r.slot=items.length;r.cull=2;r.depth=1;r.blend=1;r.layer=101;
        const offset=r.slot*64;
        draws.copyWithin(offset,actor.slot*64,actor.slot*64+64);
        draws[offset+51]=plane;
        draws[offset+52]=0;
        items.push(r);
      }
    }
  }

  function visit(o) {
    if(o.userData.athlete && athlete<64){
      const e=o.matrixWorld.elements;
      view[athlete++]=e[12];view[athlete++]=e[14];
      view[athlete++]=Math.max(0,e[13]);view[athlete++]=1;
    }
    if (!(o.isMesh || o.isSprite || o.isPoints || o.isLine)) return;
    const m=o.material;
    if (!m.visible || m.opacity<=0) return;
    // Keep off-screen casters if their shadow can fall inside the court.
    if (!o.castShadow && !o.isSprite && o.frustumCulled && !inView(frustum,o)) return;
    if (items.length>=MAX_DRAWS) throw Error('Fuego draw capacity exceeded');
    const g=o.geometry, a=g.attributes, index=items.length;
    let packet=cache.get(o);
    if (!packet || packet.source!==g) {
      packet={o,source:g,geometry:api.geometry(o)};
      cache.set(o, packet);
    }
    const version=(a.position.version || 0)+(a.color?.version || 0);
    if (packet.geometry.version!==version) {
      api.refresh(packet.geometry,o);
      packet.geometry.version=version;
    }
    const tex=m.map || m.alphaMap;
    packet.texture=api.texture(tex);
    packet.mat=m;
    packet.layer=(m.transparent ? 100 : 0)+o.renderOrder;
    const mat=o.matrixWorld.elements,pos=camera.position;
    packet.dist=m.transparent || o.isSkinnedMesh || o.userData.attachment ? (mat[12]-pos.x)**2+(mat[13]-pos.y)**2+(mat[14]-pos.z)**2 : 0;
    packet.slot=index; packet.skin=0;
    packet.lines=!!o.isLine;
    packet.blend=m.transparent ? (m.blending===additive ? 2 : 1) : 0;
    packet.cull=m.side===doubleSide || o.isPoints || o.isSprite ? 0 : m.side===backSide ? 2 : 1;
    packet.depth=m.depthTest ? m.depthWrite ? 2 : 1 : 0;
    items.push(packet);
    const k=64*index;
    o.matrixWorld.toArray(draws,k);
    normals(draws,k+16,mat);
    if (o.isSkinnedMesh) {
      const sk=o.skeleton;
      if (palettes>=MAX_SKINS || sk.bones.length>BONES) throw Error('Fuego skin capacity exceeded');
      packet.skin=palettes++;
      sk.update();
      for (let i=0;i<sk.bones.length;i++) {
        product(temp,0,o.bindMatrixInverse.elements,sk.boneMatrices,i*16);
        const offset=(packet.skin*BONES+i)*16;
        product(bones,offset,temp,o.bindMatrix.elements);
        if(m.userData.fuego===12 || (m.userData.fuego===14 && view[39]>0))encodeRigidPose(bones,offset);
      }
    }
    if(m.color)m.color.toArray(draws,k+32);else draws.fill(1,k+32,k+35);
    draws[k+35]=m.opacity;
    for(let c=0;c<3;c++) draws[k+36+c]=m.emissive ? (c===0 ? m.emissive.r : c===1 ? m.emissive.g : m.emissive.b)*m.emissiveIntensity : 0;
    draws[k+39]=m.alphaTest || 0;
    draws[k+40]=tex?.repeat.x ?? 1; draws[k+41]=tex?.repeat.y ?? 1;
    draws[k+42]=tex?.offset.x ?? 0; draws[k+43]=tex?.offset.y ?? 0;
    if(m.userData.eyes){
      const eyes=m.userData.eyes;
      draws[k+40]=eyes[0];draws[k+41]=eyes[1];draws[k+42]=eyes[2];
      const cycle=(view[35]+m.userData.athlete*.73)%4.53;
      const blink=Math.max(0,1-Math.abs(cycle-2.7)/(cycle<2.7?.083:.126));
      draws[k+43]=blink*blink*(3-2*blink);
    }
    // Mode 12 uses fixed UVs and reserves the scroll pair for the eyes.
    if(o.userData.gaze && m.userData.fuego===12){
      const face=o.userData.gaze;
      draws[k+40]=face[2];draws[k+41]=face[3];
      draws[k+42]=face[0];draws[k+43]=face[1];
    }
    draws[k+44]=o.isSkinnedMesh ? 1 : 0;
    draws[k+45]=m.userData.fuego ?? (m.isMeshStandardMaterial ? 1 : 0);
    draws[k+46]=m.alphaMap ? 2 : tex?.colorSpace==='srgb' ? 1 : 0;
    // Signed one-based athlete index. Negative means no normal map.
    draws[k+47]=m.userData.athlete ? m.userData.athlete*(tex?.detail?1:-1) :
      m.userData.away ? -1 : m.emissiveMap ? 1 : 0;
    draws[k+48]=m.roughness ?? 1; draws[k+49]=m.metalness ?? 0;
    draws[k+50]=o.isSprite ? axisLength(mat,0) : o.isPoints ? m.size*0.42 : 0;
    draws[k+51]=o.isSprite ? axisLength(mat,4) : draws[k+50];
    // Sprite width is always positive. Its negative half is available
    // for the shirt style, leaving the mirror plane in w untouched.
    if(o.isSkinnedMesh && o.userData.uniform)draws[k+50]=-o.userData.uniform;
    draws[k+52]=o.receiveShadow ? 1 : 0;
    draws[k+53]=m.fog ? 1 : 0;
    draws[k+54]=m.polygonOffset ? -0.00006 : 0;
    draws[k+55]=m.vertexColors ? 1 : 0;
    if(o.userData.motion && !m.vertexColors) draws.set(o.userData.motion,k+56);
    else {
      draws.fill(0,k+56,k+64);
      if(m.userData.wave)draws.set(m.userData.wave,k+56);
    }
  }
  function collect(scene,cam,quality,time) {
    camera=cam;
    const city=scene.userData.venue||0;
    if(shadowVenue!==city){
      shadowVenue=city;
      sunMatrix(view,16,...venueSun[city]);
    }
    scene.updateMatrixWorld(); camera.updateMatrixWorld();
    product(view,0,camera.projectionMatrix.elements,camera.matrixWorldInverse.elements);
    clippingPlanes(frustum,view);
    camera.position.toArray(view,32); view[35]=time;
    for(let i=0;i<3;i++){view[36+i]=camera.matrixWorld.elements[i];view[40+i]=camera.matrixWorld.elements[4+i];}
    view[39]=quality==='high'?2:quality==='mid'?1:0;
    view[43]=quality==='high'?2048:1024;
    items.length=0; palettes=1;
    athlete=48;view.fill(0,48);
    scene.traverseVisible(visit);
    view[44]=scene.userData.venue||0;
    view[45]=scene.userData.cheer||0;
    // Portrait stays above .5. The fractional part carries a slow lighting transition.
    view[46]=(scene.userData.portrait?1:0)+.25*(scene.userData.lightShift||0);
    view[47]=(scene.userData.surface||0)+(scene.userData.lowNet?8:0);
    if(quality==='high' && !scene.userData.leanGlass)reflectPlayers();
    items.sort(order);
    api.upload(view,draws,items.length,bones,palettes);
    return items;
  }
  return collect;
}
