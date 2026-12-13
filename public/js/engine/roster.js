import { Vector3, Quaternion, MeshStandardMaterial } from './core/index.js';

// Mixamo body, head height and forward offset in bind-pose metres.
// All variants share the original rest pose, clip retargeting and reach.
export const challengers = [
  {rig:5,height:0.31,forward:0.046},
  {rig:2,height:0.292,forward:0.024},
  {rig:0,height:0.304,forward:0.013},
  {rig:2,height:0.312,forward:0.025},
  {rig:6,height:0.304,forward:0.044},
  {rig:7,height:0.288,forward:0.038}
];

const cuts = new WeakMap();
function bodyMesh(skin, neck) {
  const geo=skin.geometry;
  if(cuts.has(geo))return cuts.get(geo);
  const { position }=geo.attributes, indices=geo.index.array;
  const keep=new Uint8Array(position.count), p=new Vector3();
  for(let i=0;i<keep.length;i++){
    p.fromBufferAttribute(position,i);
    skin.applyBoneTransform(i,p).applyMatrix4(skin.matrixWorld);
    keep[i]=p.y <= neck.y+0.009 ? 1 : 0;
  }
  const clipped=[];
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    if(keep[a] && keep[b] && keep[c])clipped.push(a,b,c);
  }
  const body=geo.clone();
  body.setIndex(clipped);
  cuts.set(geo,body);
  return body;
}

export function accessory(asset, brightness=1) {
  const mesh=asset.scene.getObjectByProperty('isMesh',true);
  mesh.geometry.computeVertexNormals();
  mesh.material=new MeshStandardMaterial({vertexColors:true,roughness:0.78});
  mesh.material.color.setScalar(brightness);
  mesh.castShadow=true;
  mesh.userData.attachment=true;
  return mesh;
}

export function dress(model,head,hero,face,cap) {
  if(!head || (!cap && !face))return;
  model.updateMatrixWorld(true);
  const orient=head.getWorldQuaternion(new Quaternion()).invert();
  const pivot=head.getWorldPosition(new Vector3());
  if(hero && face) {
    // Crop once in bind space. Never mutate the base player's shared index.
    model.traverse(o=>{if(o.isSkinnedMesh)o.geometry=bodyMesh(o,pivot);});
    const part=face.clone();
    part.quaternion.copy(orient);
    part.position.set(0,-0.052,hero.forward).applyQuaternion(orient);
    part.scale.setScalar(hero.height);
    part.material.userData.fuego=8;
    head.add(part);model.userData.portrait=part;
  }
  if(cap) {
    const hat=cap.clone();
    const length=head.children.find(b=>/HeadTop/.test(b.name))?.position.length()||0.25;
    hat.quaternion.copy(orient);
    hat.rotateY(1.12);
    hat.scale.set(0.236,0.177,0.23);
    hat.position.set(0,hero ? hero.height-0.18 : length-0.126,(hero?.forward??0.026)+0.029).applyQuaternion(orient);
    head.add(hat);
  }
}
