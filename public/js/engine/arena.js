import {clubhouse} from './clubhouse.js';
import {pavilion} from './pavilion.js';
import * as F from './core/index.js';
import { FuegoGLB } from './core/index.js';
import { canvasTex, seededRandom } from './textures.js';

// Side-on scattering approximation. Both ends and silhouette fade to zero.
// The tilted shafts share a draw call and never require a depth texture.
function lightShafts(root) {
  const geo = new F.CylinderGeometry(0.25, 2.85, 1, 24, 1, true);
  const material=new F.MeshBasicMaterial({transparent:true,depthWrite:false,blending:F.AdditiveBlending});
  material.userData.fuego = 4;
  const beams = new F.InstancedMesh(geo, material, 4);
  const axis = new F.Vector3(0, 1, 0), tmp = new F.Object3D();
  let i = 0;
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const top = new F.Vector3(x * 4.48, 5.94, z * 6);
    const base = new F.Vector3(-x * 0.45, 0, z * 3.72);
    tmp.position.lerpVectors(base, top, 0.5);
    tmp.scale.y = top.distanceTo(base);
    tmp.quaternion.setFromUnitVectors(axis, top.sub(base).normalize());
    tmp.updateMatrix();
    beams.setMatrixAt(i, tmp.matrix);
    beams.setColorAt(i++, new F.Color(x < 0 ? 0xffaa57 : 0x5fdfff));
  }
  root.add(beams);
  return beams;
}

// Seated spectators occupy the two galleries beside the trophies.
function gallery(root){
  const seats=[],rand=seededRandom(2112);
  for(const s of [-1,1])for(const x of [-1,1]){
    for(let i=0;i<8;i++){
      seats.push([x*(1.1+i*.58),.78,s*15.42]);
      seats.push([x*(1.27+i*.58),1.08,s*15.83]);
    }
  }
  return crowd(seats,root,rand);
}

export function buildArena(scene) {
  const root = new F.Group();
  scene.add(root);
  const beams=lightShafts(root),seats=gallery(root),clubs=[];
  let level='high',current=-1;
  let hall,live = true;
  const trophies = new F.Group();
  root.add(trophies);
  // One TripoSR mesh shared by four plinths. Keep optional scenery independent
  // of the player asset promise so a missing trophy cannot block the match.
  new FuegoGLB().load('assets/models/fuego.glb', ({ scene: model }) => {
    const source = model.getObjectByProperty('isMesh', true);
    if (!source) return;
    source.material.dispose();
    if (!live) { source.geometry.dispose(); return; }
    source.geometry.computeVertexNormals();
    const material = new F.MeshStandardMaterial({
      vertexColors: true, metalness: 0.38, roughness: 0.32, envMapIntensity: 1.8, color: new F.Color(1.25,1.23,1.2)
    });
    const cups = new F.InstancedMesh(source.geometry, material, 4);
    cups.name = 'Fuego Cup';
    const tmp = new F.Object3D();
    let i = 0;
    for (const z of [-1,1]) for (const x of [-1,1]) {
      tmp.position.set(x * 7.75, 1.18, z * 15.5);
      tmp.rotation.y = (z > 0 ? Math.PI : 0) + x * z * 0.22;
      tmp.scale.setScalar(1.48);
      tmp.updateMatrix();
      cups.setMatrixAt(i++, tmp.matrix);
    }
    trophies.add(cups);
  }, undefined, () => console.warn('Fuego Cup unavailable'));
  return {
    venue(city) {
      if(city===3 && !hall){hall=pavilion();scene.add(hall)}
      root.visible=city!==3;
      if(hall)hall.visible=!root.visible;
      current=city;
      if(root.visible && !clubs[city]){
        const club=clubs[city]=clubhouse(city);
        root.add(club.root);
      }
      clubs.forEach((c,i)=>{c.root.visible=i===city;});
      clubs[city]?.quality(level);
      beams.visible=level==='high' && city===1;
    },
    view(cameraZ){clubs[current]?.view(cameraZ);},
    quality(value) {
      level=value;
      seats.visible=trophies.visible=level!=='low';
      beams.visible=level==='high' && current===1;
      clubs[current]?.quality(level);
    },
    dispose(){ live=false; }
  };
}

// A small atlas provides varied silhouettes for both banks of spectators.
// Each spectator is two triangles. All rows use one geometry and material.
function crowd(seats, root, rand) {
  const atlas = canvasTex(1024, 512, g => {
    const shirts = ['#142137','#1e334f','#21304c','#152136','#152740','#56303a','#19405b'];
    for (let i=0; i<32; i++) {
      g.save();
      g.translate((i%8)*128+64, Math.floor(i/8)*128);
      g.beginPath(); g.rect(-64,0,128,128); g.clip();
      const shirt = shirts[Math.floor(rand()*shirts.length)];
      const skin = ['#574038','#493535','#362938','#33334c'][i%4];
      const head = 31 + rand()*20;
      const ellipse = (x,y,w,h,fill) => {
        g.fillStyle = fill; g.beginPath(); g.ellipse(x,y,w,h,0,0,Math.PI*2); g.fill();
      };
      g.lineCap='round';
      g.lineWidth=12;
      for (const sign of [-1,1]) {
        const up = rand()>.78;
        g.strokeStyle=shirt;
        g.beginPath(); g.moveTo(20*sign,head+27);
        g.lineTo(39*sign,up?head+10:head+43);
        g.lineTo((30+rand()*19)*sign,up?8+rand()*12:head+61);g.stroke();
      }
      ellipse(0,head+63,32,48,shirt);
      ellipse(0,head,15,19,skin);
      ellipse(0,head-8,16,11,'#0e1221');
      ellipse(-5,head-16,9,2,'#495677');
      ellipse(-18,head+23,9,2,'#394971');
      if(i%9===1) ellipse(24,head+16,3,4,'#e6faff');
      g.restore();
    }
  });
  const pos=[], uv=[], indices=[],weights=[];
  for (const [x,y,z] of seats) {
    const side = Math.abs(z) < 15;
    const dx = side ? 0 : 0.39, dz = side ? 0.39 : 0;
    const low=y-0.31, high=low+0.89+rand()*0.22;
    const i=pos.length/3, tile=Math.floor(rand()*32);
    const u=(tile%8)/8, v=Math.floor(tile/8)/4;
    weights.push(0,0,0,0,0,0,1,0,0,1,0,0);
    pos.push(x-dx,low,z-dz,x+dx,low,z+dz,x+dx,high,z+dz,x-dx,high,z-dz);
    uv.push(u,v,u+0.125,v,u+0.125,v+0.25,u,v+0.25);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  const geo=new F.BufferGeometry();
  geo.setAttribute('position',new F.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new F.Float32BufferAttribute(weights,3));
  geo.setAttribute('uv',new F.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  const people=new F.Mesh(geo,new F.MeshBasicMaterial({
    map:atlas, color:0xb5c4db, side:F.DoubleSide, alphaTest:0.42, alphaToCoverage:true
  }));
  people.material.userData.fuego=5;
  root.add(people);
  return people;
}
