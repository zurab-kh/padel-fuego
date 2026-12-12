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

function stands(root) {
  const rand = seededRandom(2026);
  const boxes = [], seats = [];
  const amber = new F.Color(2.9, 0.51, 0.075), ice = new F.Color(0.05, 1.15, 2.1);
  for (const sign of [-1, 1]) {
    for (let row = 0; row < 9; row++) {
      const z = sign * (16.6 + row * 0.72), y = 0.64 + row * 0.42;
      boxes.push([0, y / 2, z, 32, y, 0.76, 0x0b1223]);
      for (let k = -25; k <= 25; k++) {
        const x = k * 0.6;
        if (Math.abs(k) % 12 === 6) {
          boxes.push([x, y + 0.015, z - sign * 0.34, 0.52, 0.032, 0.065, x < 0 ? amber : ice]);
        } else {
          seats.push([x, y + 0.27, z]);
        }
      }
      // A section along each sideline, beyond the playable run-off.
      const x = sign * (12.45 + row * 0.76);
      boxes.push([x, y / 2, 0, 0.8, y, 30, 0x0b1429]);
      for (let k = -23; k <= 23; k++) {
        if (k % 11 === 0) boxes.push([x - sign * 0.37, y, k * 0.63, 0.05, 0.04, 0.52, sign < 0 ? amber : ice]);
        else seats.push([x, y + 0.28, k * 0.63]);
      }
    }
    for (const x of [-7.75, 7.75]) {
      boxes.push([x, 0.58, sign * 15.5, 1.8, 1.16, 1.3, 0x101b2f]);
      boxes.push([x, 1.16, sign * 15.5, 1.8, 0.045, 1.3, x < 0 ? amber : ice]);
    }
    for (let k = 0; k < 2; k++) {
      boxes.push([0, 4.61 + 1.48*k, sign * 22.1, 31, 0.12, 0.2, 0x080d18]);
      for (const x of [-1,1]) boxes.push([x*9.8, 4.65 + 1.48*k, sign*21.95, 10.8, 0.055, 0.12, x < 0 ? amber : ice]);
    }
  }
  const geo = new F.BoxGeometry(), mat = new F.MeshBasicMaterial();
  const tmp = new F.Object3D(), color = new F.Color();
  function batch(items) {
    const m = new F.InstancedMesh(geo, mat, items.length);
    items.forEach(([x,y,z,w,h,d,c],i) => {
      tmp.position.set(x,y,z);
      tmp.scale.set(w,h,d);
      tmp.updateMatrix();
      m.setMatrixAt(i,tmp.matrix);
      m.setColorAt(i,color.set(c));
    });
    root.add(m);
    return m;
  }
  batch(boxes);
  const chairs = crowd(seats, root, rand);
  const logo = canvasTex(1024, 176, (g,w,h) => {
    g.fillStyle = '#090f20'; g.fillRect(0,0,w,h);
    g.font = 'italic 900 102px Arial Black, Arial, sans-serif';
    g.textBaseline = 'middle';
    g.textAlign = 'right'; g.fillStyle = '#e5faff'; g.fillText('PADEL', w/2-12, h/2+6, 365);
    g.textAlign = 'left'; g.fillStyle = '#ff742c'; g.fillText('FUEGO', w/2+12, h/2+6, 365);
    for (const x of [40, 918]) for (let i=0;i<3;i++) {
      g.fillStyle = x < 500 ? '#ff742c' : '#2edaff';
      g.save(); g.translate(x+i*21,54); g.transform(1,0,-0.23,1,0,0); g.fillRect(0,0,12,68); g.restore();
    }
  });
  const face = new F.MeshBasicMaterial({ map: logo, color: new F.Color(1.7,1.7,1.7) });
  const panel = new F.PlaneGeometry(8.7,1.5);
  for (const sign of [-1,1]) {
    const signboard = new F.Mesh(panel,face);
    signboard.position.set(0,5.37,sign*21.88);
    signboard.rotation.y = sign < 0 ? 0 : Math.PI;
    root.add(signboard);
  }
  return chairs;
}

// One shared sheet per venue. The upper seam stays attached to the rail.
function banners(root){
  const textures=[];
  const flags=new F.Group(),geo=new F.PlaneGeometry(1.42,3.8,5,14);
  const cloth=new F.MeshStandardMaterial({roughness:0.91,side:F.DoubleSide});
  cloth.userData.fuego=9;
  for(const end of [-1,1])for(const x of [-14,-10,-6,6,10,14]){
    const flag=new F.Mesh(geo,cloth);
    flag.rotation.y=end>0?Math.PI:0;
    flag.position.set(x,7.92,end*22.05);
    flags.add(flag);
  }
  root.add(flags);
  return {flags,set(city){
    cloth.map=textures[city]??(textures[city]=canvasTex(256,640,(g,w,h)=>{
      const [ink,accent,name]=[['#ff5820','#fff3c9','MIAMI'],['#492897','#73ffff','DUBAI'],['#005078','#d7ff70','BARCELONA']][city];
      g.fillStyle=ink;g.fillRect(0,0,w,h);
      g.fillStyle='#06152b';g.fillRect(22,0,w-44,h-36);
      g.fillStyle=accent;
      for(let i=0;i<3;i++){g.save();g.translate(57+51*i,30);g.transform(1,0,-0.23,1,0,0);g.fillRect(0,0,33,90);g.restore()}
      g.translate(w*.5,361);g.rotate(-Math.PI/2);
      g.font='italic 900 78px Arial, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(name,0,0,413);
    }));
  },dispose(){textures.forEach(t=>t.dispose())}};
}

export function buildArena(scene) {
  const root = new F.Group();
  scene.add(root);
  const beams = lightShafts(root), seats = stands(root), signs=banners(root);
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
      tmp.scale.setScalar(2.55);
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
      if(!root.visible)return;
      signs.set(city);
      root.scale.y=city===1?0.83:0.68;
      beams.scale.y=1/root.scale.y;
    },
    quality(level) {
      signs.flags.visible=seats.visible = trophies.visible = level !== 'low';
      beams.visible = level === 'high';
    },
    dispose() { live = false; signs.dispose(); }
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
