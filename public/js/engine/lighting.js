import * as THREE from 'three';
import { C } from '../physics.js';

// Bake a single specular probe. The warm and cool banks stay fixed in world
// space when the teams change ends. No per-frame cube camera or HDR download.
function arenaProbe(renderer) {
  const probe = new THREE.Scene();
  probe.background = new THREE.Color(0x677897);
  const panel = new THREE.PlaneGeometry(1, 1);
  function card(x, y, z, width, height, r, g, b) {
    const m = new THREE.Mesh(panel, new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) }));
    m.position.set(x, y, z);
    m.scale.set(width, height, 1);
    m.lookAt(0, 0, 0);
    probe.add(m);
  }
  card(0, -4, 0, 22, 32, 0.02, 0.075, 0.12);
  for (const sign of [-1, 1]) {
    card(sign * 8, 2, 0, 25, 4, 0.025, 0.036, 0.075);
    card(sign * 8, 3.2, 0, 24, 0.28, ...(sign > 0 ? [0.4, 3, 5] : [5, 1.2, 0.24]));
    card(0, 8, sign * 5, 8, 2, 4.5, 4.8, 5.3);
    for (const x of [-4, 4]) card(x, 5.5, sign * 6, 2, 0.85, 11, 12, 14);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const result = pmrem.fromScene(probe, 0.025, 0.1, 60);
  pmrem.dispose();
  panel.dispose();
  for (const m of probe.children) m.material.dispose();
  return result;
}

export function lightArena(scene, renderer) {
  const probe = arenaProbe(renderer);
  scene.environment = probe.texture;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const sky = new THREE.HemisphereLight(0xc9e2ff, 0x253453, 0.68);
  const key = new THREE.DirectionalLight(0xffeed9, 2.1);
  key.position.set(-5.4, 17, -4.8);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -12, right: 12, bottom: -12, top: 12, near: 4, far: 36 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.016;
  const rim = new THREE.DirectionalLight(0x9bdcff, 0.92);
  rim.position.set(6, 7, 11);
  scene.add(sky, key, key.target, rim);
  const banks = [];
  for (const side of [-1, 1]) for (const z of [-6, 6]) {
    const lamp = new THREE.SpotLight(side < 0 ? 0xffc991 : 0x99deff, 90, 17, 0.72, 0.72, 2);
    lamp.position.set(side * (C.W - 0.52), 5.93, z);
    lamp.target.position.set(-side * 0.45, 0, z * 0.62);
    scene.add(lamp, lamp.target);
    banks.push(lamp);
  }

  function quality(level) {
    const high = level === 'high', low = level === 'low';
    const pixels = high ? 2048 : 1024;
    for (const lamp of banks) lamp.visible = high;
    key.intensity = high ? 2.05 : 2.65;
    sky.intensity = high ? 0.57 : 0.92;
    if (key.shadow.map && (low || key.shadow.mapSize.x !== pixels)) {
      key.shadow.map.dispose();
      key.shadow.map = null;
    }
    key.shadow.mapSize.set(pixels, pixels);
    renderer.shadowMap.enabled = !low;
  }

  function dispose() {
    scene.environment = null;
    probe.dispose();
    key.shadow.dispose();
  }
  return { quality, dispose };
}
