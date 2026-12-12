import { Mesh, BufferGeometry, Float32BufferAttribute, Vector3, Quaternion, MeshStandardMaterial } from 'three';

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
    model.traverse(o=>{if(o.isSkinnedMesh)o.geometry=bodyMesh(o,pivot)});
    const part=face.clone();
    part.quaternion.copy(orient);
    part.position.set(0,-0.052,hero.forward).applyQuaternion(orient);
    part.scale.setScalar(hero.height);
    head.add(part);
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

// Cross sections from outsole to ankle collar. A single shared indexed mesh
// per colourway follows the foot's bind orientation, including toe-out.
const pairs=new Map();
export function footwear(bones,team){
  if(!pairs.has(team)){
    const pos=[],rgb=[],idx=[],N=18;
    const accent=team===0?[1,0.12,0.02]:[0.01,0.65,1];
    const navy=[0.009,0.021,0.055],white=[0.88,0.94,1];
    const rings=[
      [0,0.001,0.002,0,navy],[0.001,0.058,0.146,0.071,navy],
      [0.012,0.062,0.152,0.072,accent],[0.019,0.064,0.154,0.072,white],
      [0.038,0.064,0.152,0.072,white],[0.044,0.062,0.148,0.071,navy],
      [0.066,0.062,0.146,0.069,navy],[0.075,0.059,0.137,0.062,accent],
      [0.089,0.058,0.107,0.038,navy],[0.119,0.056,0.075,0.008,navy],
      [0.132,0.05,0.063,0.004,accent],[0.129,0.034,0.044,0,navy]
    ];
    for(const [h,w,d,z,col] of rings){
      const offset=pos.length/3;
      for(let j=0;j<N;j++){
        const a=j*2*Math.PI/N,x=Math.sin(a),f=Math.cos(a);
        pos.push(w*x*(1+0.12*f*f),h,z+d*f);
        rgb.push(...col);
        if(offset){
          const k=offset+j,l=offset+(j+1)%N;
          idx.push(k-N,l-N,k,k,l-N,l);
        }
      }
    }
    const geo=new BufferGeometry();
    geo.setAttribute('position',new Float32BufferAttribute(pos,3));
    geo.setAttribute('color',new Float32BufferAttribute(rgb,3));
    geo.setIndex(idx);geo.computeVertexNormals();
    pairs.set(team,new Mesh(geo,new MeshStandardMaterial({vertexColors:true,roughness:0.63})));
  }
  const shoes=[];
  for(const foot of [bones.LeftFoot,bones.RightFoot]){
    const toe=foot?.children.find(b=>b.isBone);
    if(!toe)continue;
    const p=foot.getWorldPosition(new Vector3());
    const dir=toe.getWorldPosition(new Vector3()).sub(p);
    const shoe=pairs.get(team).clone(),inv=foot.getWorldQuaternion(new Quaternion()).invert();
    shoe.position.set(0,0.008-p.y,0).applyQuaternion(inv);
    shoe.quaternion.copy(inv);
    shoe.rotateY(Math.atan2(dir.x,dir.z));
    shoe.scale.setScalar(Math.min(1.09,Math.max(0.9,p.y/0.134)));
    shoe.castShadow=true;
    foot.add(shoe);shoes.push(shoe);
  }
  return shoes;
}

// Ellipse support along the world Y axis. Preserve flight and toe roll,
// correcting only the part of a stride that would go below the turf.
export function floorLift(shoes){
  let lift=0;
  for(const shoe of shoes){
    const m=shoe.matrixWorld.elements;
    const min=m[13]+0.071*m[9]-Math.hypot(0.058*m[1],0.146*m[9]);
    lift=Math.max(lift,0.002-min);
  }
  return Math.min(lift,0.095);
}
