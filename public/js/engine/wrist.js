import {CylinderGeometry,Mesh,MeshStandardMaterial,Vector3} from './core/index.js';

const v=()=>new Vector3();
const up=v().set(0,1,0),axis=v(),start=v(),end=v(),point=v(),along=v(),side=v(),out=v(),sag=v();
const band=new CylinderGeometry(.039,.043,.053,20);
const terry=new CylinderGeometry(.038,.041,.055,20);
const dark=new MeshStandardMaterial({color:0x101827,roughness:.97});
const light=new MeshStandardMaterial({color:0xe9eff5,roughness:.94});
const braid=new MeshStandardMaterial({color:0x192132,roughness:.99});
const rings=9,sides=6;
const circle=Array.from({length:sides+1},(_,i)=>[Math.sin(i*Math.PI/3),Math.cos(i*Math.PI/3)]);

function cuff(hand,geometry,mat){
  const mesh=new Mesh(geometry,mat);
  axis.copy(hand.position).normalize();
  mesh.position.copy(hand.position).addScaledVector(axis,-.008);
  mesh.quaternion.setFromUnitVectors(up,axis);
  hand.parent.add(mesh);
  return mesh;
}

// Rigid cuffs follow the forearm, so twisting the hand cannot pinch the
// fabric. The tether is the only mutable geometry, 70 vertices per player.
export function wristGear(root,b,paddle){
  const loop=cuff(b.RightHand,band,dark);
  cuff(b.LeftHand,terry,light);
  const rope=new Mesh(new CylinderGeometry(1,1,1,sides,rings,true),braid);
  rope.frustumCulled=false;
  root.add(rope);
  const {position,normal}=rope.geometry.attributes;
  function update(){
    // Work in the actor frame. The lanyard leaves the centre of the
    // butt cap and meets the nearest side of the cuff.
    root.worldToLocal(paddle.localToWorld(start.set(0,-.041,0)));
    root.worldToLocal(loop.getWorldPosition(end));
    root.worldToLocal(b.RightHand.getWorldPosition(axis)).sub(end).normalize();
    out.subVectors(start,end);
    out.addScaledVector(axis,-out.dot(axis)).normalize();
    end.addScaledVector(out,.040);
    along.subVectors(end,start);
    const slack=.018+Math.max(0,.118-along.length())*.42;
    sag.copy(out).multiplyScalar(.016).addScaledVector(up,-slack);
    side.crossVectors(along,sag);
    if(side.lengthSq()<1e-10)side.crossVectors(along,axis);
    side.normalize();
    let k=0;
    for(let i=0;i<=rings;i++){
      const t=i/rings;
      point.copy(start).addScaledVector(along,t).addScaledVector(sag,4*t*(1-t));
      axis.copy(along).addScaledVector(sag,4-8*t).normalize();
      out.crossVectors(axis,side).normalize();
      for(let j=0;j<=sides;j++){
        const [u,w]=circle[j];
        const x=out.x*u+side.x*w,y=out.y*u+side.y*w,z=out.z*u+side.z*w;
        position.setXYZ(k,point.x+x*.004,point.y+y*.004,point.z+z*.004);
        normal.setXYZ(k++,x,y,z);
      }
    }
    position.needsUpdate=true;
  }
  return {update,loop,rope};
}
