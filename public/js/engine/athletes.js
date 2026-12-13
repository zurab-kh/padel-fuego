import {CanvasTexture,Float32BufferAttribute,Matrix4,Vector3} from './core/index.js';

// Front orthographic landmarks, 1600 px/m relative to the head joint.
// Rig: centre, pupil span, eye line, nostrils, lips, chin, hairline, temple Z (mm).
// Texture: centre, pupil span, eye line, nostrils, lips and chin in atlas pixels.
const profiles=[
  [[161,101,128,195,240,321,20,67], [220,115,171,254,310,406]],
  [[156,101,144,210,251,318,46,87], [631,116,184,266,319,403]],
  [[158,112,114,177,224,299,38,86], [1059,121,183,268,321,405]],
  [[164,116,135,202,250,337,27,106],[1480,120,171,255,310,411]],
  [[159,102,135,202,243,306,22,83], [219,119,656,735,790,879]],
  [[160,121,100,169,221,321,17,125],[637,126,640,706,774,874]],
  [[161,106,127,194,242,346,10,109],[1058,123,640,730,780,879]],
  [[159,103,140,201,245,309,20,98], [1486,119,657,742,796,878]]
];
const clamp=x=>Math.max(0,Math.min(1,x));
const smooth=x=>clamp(x)**2*(3-2*clamp(x));

export async function loadComplexions(){
  const image=new Image();
  image.src='assets/models/athletes.webp';
  await image.decode();
  const map=new CanvasTexture(image);
  map.flipY=false;
  return map;
}

// Weld normals across duplicated UV vertices without touching the skin weights,
// UV seams, skeleton, or the topology used for grip and foot placement.
function polish(geometry,weights){
  const {position,normal}=geometry.attributes;
  const groups=new Map(),vertices=new Array(position.count),v=new Vector3();
  for(let i=0;i<position.count;i++){
    if(!weights[i])continue;
    // Quantized GLB coordinates, 17 bits per component including
    // headroom for the wrist fitting pass. Exact within JS integer range.
    const key=(Math.round(position.getX(i)*32767)*131072+
      Math.round(position.getY(i)*32767))*131072+Math.round(position.getZ(i)*32767);
    let g=groups.get(key);
    if(!g){g={n:new Vector3(),sum:new Vector3()};groups.set(key,g)}
    g.n.add(v.fromBufferAttribute(normal,i));vertices[i]=g;
  }
  for(const g of groups.values())g.n.normalize();
  const idx=geometry.index.array;
  for(let j=0;j<idx.length;j+=3){
    for(let k=0;k<3;k++){
      const a=vertices[idx[j+k]],b=vertices[idx[j+(k+1)%3]];
      if(!a || !b || a===b)continue;
      const w=smooth((a.n.dot(b.n)+.18)*1.45);
      a.sum.addScaledVector(b.n,w);b.sum.addScaledVector(a.n,w);
    }
  }
  for(let i=0;i<vertices.length;i++){
    const g=vertices[i];
    if(!g)continue;
    v.copy(g.n).lerp(g.sum.normalize(),weights[i]).normalize();
    if(v.lengthSq()>.5)normal.setXYZ(i,v.x,v.y,v.z);
  }
  normal.needsUpdate=true;
}

export function prepareAthlete(root,id,atlas){
  const [[cx,span,eye,nose,lip,jaw,brow,depth],[tx,dist,ty,tn,tl,tj]]=profiles[id];
  const headScale=dist/span;
  root.updateMatrixWorld(true);
  root.traverse(mesh=>{
    if(!mesh.isSkinnedMesh)return;
    const geo=mesh.geometry,mat=mesh.material;
    const {bones,boneInverses}=mesh.skeleton;
    const h=bones.findIndex(b=>b.name.endsWith('Head'));
    if(h<0 || !geo.attributes.shoe)return;
    const pivot=bones[h].getWorldPosition(new Vector3());
    const bind=new Matrix4().multiplyMatrices(bones[h].matrixWorld,boneInverses[h]).multiply(mesh.bindMatrix);
    const p=new Vector3(),pos=geo.attributes.position;
    const layout=new Float32Array(pos.count*3),blend=new Float32Array(pos.count);
    for(let i=0;i<pos.count;i++){
      p.fromBufferAttribute(pos,i).applyMatrix4(bind);
      const k=i*3;
      // Preserve footwear coordinates. On the torso use metres in the
      // rest frame so the print follows the cloth through the whole swing.
      if(geo.attributes.shoe.getY(i)<.2)continue;
      layout[k]=p.x;
      layout[k+1]=1+p.y/pivot.y;
      p.sub(pivot);
      const u=p.x*1600+160-cx,y=320-p.y*1600,z=p.z*1000;
      // Keep visible UVs valid on the ring just beyond the blend.
      if(y>jaw+45 || Math.abs(u)>165 || z<depth-52){
        blend[i]=p.y>-.11?.44:.235;
        continue;
      }
      const x=Math.abs(u);
      const edge=1.0-smooth((x-71)/52);
      const top=smooth((y-brow-.0026*x*x)/37);
      const bottom=smooth((jaw-y-.0061*x*x)/28);
      const front=smooth((z-depth+12)/35);
      const mask=top*bottom*edge*front;
      const py=y<eye ? ty+(y-eye)*headScale :
        y<nose ? ty+(tn-ty)*(y-eye)/(nose-eye) :
        y<lip ? tn+(tl-tn)*(y-nose)/(lip-nose) :
        tl+(tj-tl)*(y-lip)/(jaw-lip);
      const wrap=u*(1+.085*smooth((x-63)/48));
      layout[k]=(tx+wrap*headScale)/1683;
      layout[k+1]=3+py/935;
      layout[k+2]=atlas?mask:0;
      blend[i]=.26+.41*mask;
    }
    polish(geo,blend);
    geo.setAttribute('athlete',new Float32BufferAttribute(layout,3));
    mat.userData.fuego=14;
    mat.userData.athlete=id+1;
    mat.userData.eyes=[tx,ty,dist];
    mat.roughness=.74;
    mat.metalness=.01;
  });
}
