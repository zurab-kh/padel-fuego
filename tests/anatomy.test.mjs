import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FuegoGLB,Matrix4,Vector3} from '../public/js/engine/core/index.js';
import {fitLimbs} from '../public/js/engine/anatomy.js';

// Intersect the actual triangle edges with the plane normal to the tibia.
// The other leg and loose shorts must not contribute to a calf measurement.
function width(vertices,indices,bone,t){
  const at=bone.getWorldPosition(new Vector3());
  const axis=bone.children[0].getWorldPosition(new Vector3()).sub(at);
  at.addScaledVector(axis,t);
  axis.normalize();
  const side=new Vector3(-axis.y,axis.x,0).normalize();
  const p=new Vector3();
  const plane=vertices.map(v=>p.subVectors(v,at).dot(axis));
  let min=Infinity,max=-Infinity;
  for(let i=0;i<indices.length;i+=3)for(let k=0;k<3;k++){
    const a=indices[i+k],b=indices[i+(k+1)%3];
    if(plane[a]<0 || plane[b]>=0)continue;
    p.copy(vertices[a]).lerp(vertices[b],plane[a]/(plane[a]-plane[b])).sub(at);
    if(p.lengthSq()>.125**2)continue;
    const d=p.dot(side);
    min=Math.min(min,d);max=Math.max(max,d);
  }
  return max-min;
}

test('limb fit preserves all eight rigs, shoes and triangle winding while shaping the joints',async()=>{
  for(let id=1;id<=8;id++){
    const file=readFileSync('public/assets/models/player'+id+'.glb');
    const {scene}=await new FuegoGLB().parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength));
    const mesh=scene.getObjectByProperty('isSkinnedMesh',true);
    const {bones,boneInverses}=mesh.skeleton;
    const {position,normal,skinWeight,skinIndex}=mesh.geometry.attributes;
    const indices=mesh.geometry.index.array;
    const bind=new Matrix4().multiplyMatrices(bones[0].matrixWorld,boneInverses[0]).multiply(mesh.bindMatrix);
    const capture=()=>Array.from({length:position.count},(_,i)=>new Vector3().fromBufferAttribute(position,i).applyMatrix4(bind));
    const before=capture(),weights=skinWeight.array.slice(),joints=skinIndex.array.slice();
    fitLimbs(mesh);
    const after=capture();
    assert.deepEqual(skinWeight.array,weights);
    assert.deepEqual(skinIndex.array,joints);
    assert.ok(normal.array.every(Number.isFinite));
    const moved=new Set();
    for(let i=0;i<position.count;i++){
      const delta=before[i].distanceTo(after[i]);
      assert.ok(delta<=.00901,'unbounded deformation on rig '+id);
      const bone=bones[joints[i*4]].name;
      if(before[i].y<.178 || /Head|Neck/.test(bone))assert.equal(delta,0);
      if(delta>.001)moved.add(bone.replace(/^mixamorig/,''));
    }
    const a=new Vector3(),b=new Vector3(),cross=new Vector3();
    function area(out,v,k){
      const o=v[indices[k]];
      return out.crossVectors(a.subVectors(v[indices[k+1]],o),b.subVectors(v[indices[k+2]],o));
    }
    const oldArea=new Vector3();
    for(let i=0;i<indices.length;i+=3){
      area(oldArea,before,i);
      if(oldArea.lengthSq()>1e-16)assert.ok(area(cross,after,i).dot(oldArea)>0,'inverted face on rig '+id);
    }
    for(const side of ['Left','Right']){
      for(const part of ['UpLeg','Leg','Arm','ForeArm'])assert.ok(moved.has(side+part),side+part+' on rig '+id);
      const shin=bones.find(b=>b.name.endsWith(side+'Leg'));
      const knee=width(after,indices,shin,0),calf=width(after,indices,shin,.36);
      assert.ok(knee>.08 && knee<calf,'knee silhouette on rig '+id);
      assert.ok(knee<width(before,indices,shin,0),'knee taper on rig '+id);
    }
  }
});
