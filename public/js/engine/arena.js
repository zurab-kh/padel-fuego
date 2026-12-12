import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { canvasTex, seededRandom } from './textures.js';

// Side-on scattering approximation. Both ends and silhouette fade to zero.
// The tilted shafts share a draw call and never require a depth texture.
function lightShafts(root) {
  const geo = new THREE.CylinderGeometry(0.25, 2.85, 1, 24, 1, true);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 vNormal, vEye, vTint;
      varying float vHeight;
      void main() {
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position,1.);
        vEye = -mv.xyz;
        vNormal = normalMatrix * mat3(instanceMatrix) * vec3(normal.x,0.,normal.z);
        vHeight = uv.y;
        vTint = instanceColor;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vNormal, vEye, vTint;
      varying float vHeight;
      void main() {
        float fade = smoothstep(0.,0.87,vHeight) * (1.-smoothstep(.97,1.,vHeight));
        float rim = max(dot(normalize(vNormal),normalize(vEye)),0.);
        float scatter = fade * rim * rim * .052;
        gl_FragColor = vec4(vTint, scatter);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  material.userData.fuego = 4;
  const beams = new THREE.InstancedMesh(geo, material, 4);
  const axis = new THREE.Vector3(0, 1, 0), tmp = new THREE.Object3D();
  let i = 0;
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const top = new THREE.Vector3(x * 4.48, 5.94, z * 6);
    const base = new THREE.Vector3(-x * 0.45, 0, z * 3.72);
    tmp.position.lerpVectors(base, top, 0.5);
    tmp.scale.y = top.distanceTo(base);
    tmp.quaternion.setFromUnitVectors(axis, top.sub(base).normalize());
    tmp.updateMatrix();
    beams.setMatrixAt(i, tmp.matrix);
    beams.setColorAt(i++, new THREE.Color(x < 0 ? 0xffaa57 : 0x5fdfff));
  }
  root.add(beams);
  return beams;
}

function stands(root) {
  const rand = seededRandom(2026);
  const boxes = [], seats = [];
  const amber = new THREE.Color(2.9, 0.51, 0.075), ice = new THREE.Color(0.05, 1.15, 2.1);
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
  const geo = new THREE.BoxGeometry(), mat = new THREE.MeshBasicMaterial();
  const tmp = new THREE.Object3D(), color = new THREE.Color();
  function batch(items) {
    const m = new THREE.InstancedMesh(geo, mat, items.length);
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
  const face = new THREE.MeshBasicMaterial({ map: logo, color: new THREE.Color(1.7,1.7,1.7) });
  const panel = new THREE.PlaneGeometry(8.7,1.5);
  for (const sign of [-1,1]) {
    const signboard = new THREE.Mesh(panel,face);
    signboard.position.set(0,5.37,sign*21.88);
    signboard.rotation.y = sign < 0 ? 0 : Math.PI;
    root.add(signboard);
  }
  return chairs;
}

export function buildArena(scene) {
  const root = new THREE.Group();
  scene.add(root);
  const beams = lightShafts(root), seats = stands(root);
  let live = true;
  const trophies = new THREE.Group();
  root.add(trophies);
  // One TripoSR mesh shared by four plinths. Keep optional scenery independent
  // of the player asset promise so a missing trophy cannot block the match.
  new GLTFLoader().load('assets/models/fuego.glb', ({ scene: model }) => {
    const source = model.getObjectByProperty('isMesh', true);
    if (!source) return;
    source.material.dispose();
    if (!live) { source.geometry.dispose(); return; }
    source.geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true, metalness: 0.38, roughness: 0.32, envMapIntensity: 1.8, color: new THREE.Color(1.25,1.23,1.2)
    });
    const cups = new THREE.InstancedMesh(source.geometry, material, 4);
    cups.name = 'Fuego Cup';
    const tmp = new THREE.Object3D();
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
    quality(level) {
      seats.visible = trophies.visible = level !== 'low';
      beams.visible = level === 'high';
    },
    dispose() { live = false; }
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
  const pos=[], uv=[], indices=[];
  for (const [x,y,z] of seats) {
    const side = Math.abs(z) < 15;
    const dx = side ? 0 : 0.39, dz = side ? 0.39 : 0;
    const low=y-0.31, high=low+0.89+rand()*0.22;
    const i=pos.length/3, tile=Math.floor(rand()*32);
    const u=(tile%8)/8, v=Math.floor(tile/8)/4;
    pos.push(x-dx,low,z-dz,x+dx,low,z+dz,x+dx,high,z+dz,x-dx,high,z-dz);
    uv.push(u,v,u+0.125,v,u+0.125,v+0.25,u,v+0.25);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);
  const people=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({
    map:atlas, color:0xb5c4db, side:THREE.DoubleSide, alphaTest:0.42, alphaToCoverage:true
  }));
  root.add(people);
  return people;
}
