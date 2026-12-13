import { Quaternion, MeshStandardMaterial } from './core/index.js';

export function accessory(asset, brightness=1) {
  const mesh=asset.scene.getObjectByProperty('isMesh',true);
  mesh.geometry.computeVertexNormals();
  mesh.material=new MeshStandardMaterial({vertexColors:true,roughness:0.78});
  mesh.material.color.setScalar(brightness);
  mesh.material.userData.fuego=8;
  mesh.castShadow=true;
  mesh.userData.attachment=true;
  return mesh;
}

export function dress(model,head,cap) {
  if(!head || !cap)return;
  model.updateMatrixWorld(true);
  const orient=head.getWorldQuaternion(new Quaternion()).invert();
  const hat=cap.clone();
  const length=head.children.find(b=>/HeadTop/.test(b.name))?.position.length()||0.25;
  hat.quaternion.copy(orient);
  hat.rotateY(1.12);
  hat.scale.set(0.236,0.177,0.23);
  hat.position.set(0,length-0.126,0.055).applyQuaternion(orient);
  head.add(hat);
}
