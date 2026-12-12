import { motionMasks } from '../dynamics.js';
import { identity,product,axisLength,normals,sunMatrix,clippingPlanes,inView } from './math.js';

export const STRIDE = 20;
export const MAX_DRAWS = 512, MAX_SKINS = 16, BONES = 64;
const temp=new Float64Array(16);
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
        if(skin && a.shoe){out[k+10]=a.shoe.getX(i);out[k+11]=a.shoe.getY(i);}
        if(skin) motionMasks((out[k+1]-box.min.y)/height,out[k+2]/height,torso,head,out,k+8);
        // Negative fabric weights mark shorts. Pin the waist and knees.
        if(skin && thigh>0){
          const y=(out[k+1]-box.min.y)/height;
          if(y<.49)out[k+8]=-thigh*Math.max(0,Math.min(1,(y-.322)*24,(.49-y)*10));
        }
        // Share the hair lane: only elbow/knee blends carry negative values.
        if(skin && distal*proximal>0)out[k+9]=-4*distal*proximal;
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
  let indoor=null;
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
    if (!packet) {
      packet={o, geometry:api.geometry(o)};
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
        product(bones,(packet.skin*BONES+i)*16,temp,o.bindMatrix.elements);
      }
    }
    if(m.color)m.color.toArray(draws,k+32);else draws.fill(1,k+32,k+35);
    draws[k+35]=m.opacity;
    for(let c=0;c<3;c++) draws[k+36+c]=m.emissive ? (c===0 ? m.emissive.r : c===1 ? m.emissive.g : m.emissive.b)*m.emissiveIntensity : 0;
    draws[k+39]=m.alphaTest || 0;
    draws[k+40]=tex?.repeat.x ?? 1; draws[k+41]=tex?.repeat.y ?? 1;
    draws[k+42]=tex?.offset.x ?? 0; draws[k+43]=tex?.offset.y ?? 0;
    draws[k+44]=o.isSkinnedMesh ? 1 : 0;
    draws[k+45]=m.userData.fuego ?? (m.isMeshStandardMaterial ? 1 : 0);
    draws[k+46]=m.alphaMap ? 2 : tex?.colorSpace==='srgb' ? 1 : 0;
    draws[k+47]=m.emissiveMap ? 1 : 0;
    draws[k+48]=m.roughness ?? 1; draws[k+49]=m.metalness ?? 0;
    draws[k+50]=o.isSprite ? axisLength(mat,0) : o.isPoints ? m.size*0.42 : 0;
    draws[k+51]=o.isSprite ? axisLength(mat,4) : draws[k+50];
    draws[k+52]=o.receiveShadow ? 1 : 0;
    draws[k+53]=m.fog ? 1 : 0;
    draws[k+54]=m.polygonOffset ? -0.00006 : 0;
    draws[k+55]=m.vertexColors ? 1 : 0;
    if(o.userData.motion && !m.vertexColors) draws.set(o.userData.motion,k+56);
    else draws.fill(0,k+56,k+64);
  }
  function collect(scene,cam,quality,time) {
    camera=cam;
    const hall=scene.userData.venue===3;
    if(indoor!==hall){
      indoor=hall;
      if(hall)sunMatrix(view,16,-16,8,-9.28);
      else sunMatrix(view,16,-5.4,17,-4.8);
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
    if(quality==='high')reflectPlayers();
    items.sort(order);
    api.upload(view,draws,items.length,bones,palettes);
    return items;
  }
  return collect;
}
