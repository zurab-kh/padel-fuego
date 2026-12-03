// PADEL FUEGO — three.js rendering: arena, court, players, ball, effects, broadcast camera.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { C, COURT, teamSign, OVER_KINDS } from './physics.js';
import { paintFace, FACE } from './rackets.js';

export const TEAM_COL = [0xff7a1a, 0x22d3ff];
const TEAM_CSS = ['#FF7A1A', '#22D3FF'];

function canvasTex(w, h, draw, opts = {}) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const radialTex = (inner, outer) => canvasTex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

export function createScene(canvas, opts = {}) {
  let quality = opts.quality || 'high';
  // antialias on the default framebuffer: nearly free on tile-based mobile GPUs, used when rendering without post-FX
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03050d);
  scene.fog = new THREE.FogExp2(0x060a1c, 0.012);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 300);
  if (/debug/.test(location.hash)) {   // hooks for the three.js devtools bridge (debug builds only)
    window.__THREE_SCENE__ = scene; window.__THREE_RENDERER__ = renderer; window.__THREE_CAMERA__ = camera;
    window.__THREEJS_DEVTOOLS_THREE__ = THREE;
  }

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  // Lights
  scene.add(new THREE.HemisphereLight(0x9ec4ff, 0x0c1024, 0.32));
  const sun = new THREE.DirectionalLight(0xfff3e4, 2.35);
  sun.position.set(4, 20, 7); sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.camera.left = -8; sun.shadow.camera.right = 8; sun.shadow.camera.top = 13; sun.shadow.camera.bottom = -13;
  sun.shadow.camera.near = 5; sun.shadow.camera.far = 40;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const fillA = new THREE.DirectionalLight(0x7fb2ff, 0.8); fillA.position.set(-8, 10, -12); scene.add(fillA);
  const fillB = new THREE.DirectionalLight(0xff9a5a, 0.35); fillB.position.set(9, 6, 14); scene.add(fillB);

  const glowTex = radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
  const shadowTex = radialTex('rgba(0,0,0,0.7)', 'rgba(0,0,0,0)');

  // ---------- Arena backdrop ----------
  const texLoader = new THREE.TextureLoader();
  const backdrop = new THREE.Mesh(
    new THREE.CylinderGeometry(34, 34, 26, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x8a93b8, side: THREE.BackSide, fog: false }),
  );
  backdrop.position.y = 9.5; backdrop.rotation.y = Math.PI / 2; scene.add(backdrop);
  texLoader.load('assets/arena.webp', (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(1, 1); t.anisotropy = 8;
    backdrop.material.map = t; backdrop.material.color.set(0x8f98bd); backdrop.material.needsUpdate = true;
  }, undefined, () => {});
  // Dark arena floor + stands front wall
  const ground = new THREE.Mesh(new THREE.CircleGeometry(34, 64), new THREE.MeshStandardMaterial({ color: 0x070b1c, roughness: 0.9 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.03; ground.receiveShadow = true; scene.add(ground);
  const standWall = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 2.2, 64, 1, true), new THREE.MeshStandardMaterial({ color: 0x0b1028, roughness: 0.7, side: THREE.BackSide }));
  standWall.position.y = 1.1; scene.add(standWall);
  // LED ribbon around stands
  const ribbonTex = canvasTex(2048, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 8; i++) gr.addColorStop(i / 8, ['#ff2d8a', '#ff7a1a', '#ffd23f', '#22d3ff'][i % 4]);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.35)'; for (let x = 0; x < w; x += 6) g.fillRect(x, 0, 2, h);
  }, { repeat: true });
  ribbonTex.repeat.set(3, 1);
  const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(25.9, 25.9, 0.35, 96, 1, true), new THREE.MeshBasicMaterial({ map: ribbonTex, color: new THREE.Color(2.2, 2.2, 2.2), side: THREE.BackSide, toneMapped: false }));
  ribbon.position.y = 2.05; scene.add(ribbon);

  // Roof truss with floodlights + light beams
  const steel = new THREE.MeshStandardMaterial({ color: 0x1c2236, roughness: 0.5, metalness: 0.7 });
  const beamMat = new THREE.MeshBasicMaterial({ color: 0x9fc6ff, transparent: true, opacity: 0.022, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide, fog: false });
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 4, 4), toneMapped: false });
  const arenaG = new THREE.Group(); scene.add(arenaG);
  const flareXYZ = [];
  for (const zs of [-1, 1]) {
    const truss = new THREE.Mesh(new THREE.BoxGeometry(22, 0.35, 0.35), steel); truss.position.set(0, 13, zs * 7); arenaG.add(truss);
    for (const x of [-7.5, -2.5, 2.5, 7.5]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.18, 0.7), lampMat); lamp.position.set(x, 12.75, zs * 7); arenaG.add(lamp);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 12.5, 24, 1, true), beamMat);
      cone.position.set(x * 0.6, 6.5, zs * 5.5); cone.lookAt(x * 0.5, 30, zs * 7.5); cone.rotateX(Math.PI / 2);
      arenaG.add(cone);
      flareXYZ.push(x, 12.6, zs * 7);
    }
  }
  // the eight floodlight flares are one draw call (camera-facing points) instead of eight sprites
  const flares = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(flareXYZ, 3)),
    new THREE.PointsMaterial({ map: glowTex, color: 0xdfeaff, size: 3.2, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  flares.frustumCulled = false; scene.add(flares);

  mergeStatic(arenaG);

  // ---------- Court ----------
  const court = new THREE.Group(); scene.add(court);
  const floorTex = canvasTex(1024, 2048, (g, W, H) => {
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#11469f'); gr.addColorStop(0.5, '#1653b8'); gr.addColorStop(1, '#11469f');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 20; k++) { g.fillStyle = k % 2 ? 'rgba(255,255,255,0.022)' : 'rgba(0,10,50,0.035)'; g.fillRect(0, k * H / 20, W, H / 20); }
    // worn, sandier patches where players live: behind the service lines and at the baselines
    const wear = (cx, cy, rx, ry, a) => { const rg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry)); rg.addColorStop(0, `rgba(170,190,225,${a})`); rg.addColorStop(1, 'rgba(170,190,225,0)'); g.save(); g.translate(cx, cy); g.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry)); g.translate(-cx, -cy); g.fillStyle = rg; g.fillRect(0, 0, W, H); g.restore(); };
    for (const yy of [0.1, 0.9]) for (const xx of [0.3, 0.7]) wear(W * xx, H * yy, W * 0.22, H * 0.06, 0.13);
    for (const yy of [0.33, 0.67]) for (const xx of [0.3, 0.7]) wear(W * xx, H * yy, W * 0.2, H * 0.05, 0.07);
    for (let i = 0; i < 60000; i++) { const r = Math.random(); g.fillStyle = r < 0.45 ? `rgba(255,255,255,${Math.random() * 0.06})` : r < 0.9 ? `rgba(0,10,60,${Math.random() * 0.07})` : `rgba(210,200,170,${Math.random() * 0.1})`; g.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 2 + Math.random() * 2); }
    const s = W / 10, Y = (z) => (z + 10) * s, X = (x) => (x + 5) * s;
    g.strokeStyle = '#d9e2f0'; g.lineWidth = 6;
    g.strokeRect(5, 5, W - 10, H - 10);
    g.beginPath();
    g.moveTo(0, Y(-C.SERVICE)); g.lineTo(W, Y(-C.SERVICE));
    g.moveTo(0, Y(C.SERVICE)); g.lineTo(W, Y(C.SERVICE));
    g.moveTo(X(0), Y(-C.SERVICE)); g.lineTo(X(0), Y(C.SERVICE));
    g.stroke();
  });
  // fibre detail: a tiled height field of short grass blades + sand grains → normal & roughness maps
  const turfN = (() => {
    const N = 256, hgt = new Float32Array(N * N);
    const add = (x, y, v) => { hgt[((y + N) % N) * N + ((x + N) % N)] += v; };
    for (let i = 0; i < 5200; i++) {            // blades: short strokes, mostly along the play direction
      let x = Math.random() * N, y = Math.random() * N; const a = Math.PI / 2 + (Math.random() - 0.5) * 1.1, l = 3 + Math.random() * 6, h = 0.5 + Math.random() * 0.5;
      for (let k = 0; k < l; k++) { add(Math.round(x), Math.round(y), h * (1 - k / l * 0.4)); x += Math.cos(a); y += Math.sin(a); }
    }
    for (let i = 0; i < 9000; i++) add(Math.floor(Math.random() * N), Math.floor(Math.random() * N), -0.35 * Math.random()); // sand between the blades
    const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'), im = g.createImageData(N, N);
    const cvR = document.createElement('canvas'); cvR.width = cvR.height = N; const gR = cvR.getContext('2d'), imR = gR.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const hL = hgt[y * N + (x + N - 1) % N], hR = hgt[y * N + (x + 1) % N], hU = hgt[((y + N - 1) % N) * N + x], hD = hgt[((y + 1) % N) * N + x];
      let nx = (hL - hR) * 1.4, ny = (hU - hD) * 1.4, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const o = (y * N + x) * 4;
      im.data[o] = (nx * 0.5 + 0.5) * 255; im.data[o + 1] = (ny * 0.5 + 0.5) * 255; im.data[o + 2] = (nz * 0.5 + 0.5) * 255; im.data[o + 3] = 255;
      const r = 200 + Math.max(-60, Math.min(50, -hgt[y * N + x] * 60));   // blade tips a touch glossier than the sand
      imR.data[o] = imR.data[o + 1] = imR.data[o + 2] = r; imR.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0); gR.putImageData(imR, 0, 0);
    const tn = new THREE.CanvasTexture(cv), tr = new THREE.CanvasTexture(cvR);
    for (const t of [tn, tr]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(14, 28); t.anisotropy = 8; }
    return { tn, tr };
  })();
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 20), new THREE.MeshStandardMaterial({ map: floorTex, normalMap: turfN.tn, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: turfN.tr, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.6 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; court.add(floor);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(23.4, 29.6), new THREE.MeshStandardMaterial({ color: 0x0d2560, roughness: 0.85 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -0.012; apron.receiveShadow = true; court.add(apron);

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x151b2e, roughness: 0.35, metalness: 0.85 });
  // ---- Enclosure built from the same layout the physics uses (FIP stepped variant) ----
  const glassMat2 = new THREE.MeshPhysicalMaterial({ color: 0xbfe6e0, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.07, envMapIntensity: 0.55, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1, side: THREE.DoubleSide, depthWrite: false });
  const glassEdge = new THREE.MeshStandardMaterial({ color: 0x7fd0b8, roughness: 0.15, transparent: true, opacity: 0.7, emissive: 0x0d3a30, emissiveIntensity: 0.6 });
  const steelF = new THREE.MeshStandardMaterial({ color: 0x1b2030, roughness: 0.45, metalness: 0.8 });
  // one 10 cm cell of welded wire (4 mm rods): alpha = metal, mip-mapping averages it into a light veil at range
  const wireTex = (() => {
    const N = 64, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d');
    g.clearRect(0, 0, N, N); g.fillStyle = '#ffffff';
    const tw = 3; g.fillRect(0, 0, tw, N); g.fillRect(0, 0, N, tw);
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(tw, 0, 1, N); g.fillRect(0, tw, N, 1);
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const wireMat = new THREE.MeshStandardMaterial({ map: wireTex, transparent: true, alphaTest: 0.02, roughness: 0.45, metalness: 0.75, color: 0x9aa6bd, side: THREE.DoubleSide, depthWrite: false });
  const fencePanels = [];
  // a panel is described in wall coordinates: along u (metres), up y; placed on a wall plane
  function place(obj, wall, u, y) {
    // wall: {axis:'x'|'z', at: coordinate of the plane}
    if (wall.axis === 'z') obj.position.set(u, y, wall.at);           // back wall: u = x
    else { obj.position.set(wall.at, y, u); obj.rotation.y = Math.PI / 2; } // side wall: u = z
    return obj;
  }
  function glassPanel2(wall, u0, u1, h, parent) {
    const w = u1 - u0 - 0.03, uc = (u0 + u1) / 2;
    const g = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(w, h - 0.02, 0.012), glassMat2); pane.renderOrder = 2; pane.position.y = h / 2;
    const edge = new THREE.Mesh(new THREE.BoxGeometry(w, 0.012, 0.014), glassEdge); edge.position.y = h - 0.01;
    g.add(pane, edge);
    for (const cu of [-w / 2 + 0.06, w / 2 - 0.06]) for (const cy of [0.25, h - 0.25]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.05), steelF); c.position.set(cu, cy, 0); g.add(c);
    }
    parent.add(place(g, wall, uc, 0));
  }
  function meshPanel2(wall, u0, u1, y0, y1, parent) {
    const w = u1 - u0, h = y1 - y0, uc = (u0 + u1) / 2;
    const g = new THREE.Group();
    const pg = new THREE.PlaneGeometry(w, h), uv = pg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 0.1, uv.getY(i) * h / 0.1);   // one 10 cm cell per texture repeat
    const wires = new THREE.Mesh(pg, wireMat);
    wires.position.y = h / 2; wires.renderOrder = 1; g.add(wires);
    const holder = new THREE.Group(); holder.add(g); g.position.y = 0; g.userData.dynamic = true;
    for (const yy of [0.02, h - 0.02]) { const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.04), steelF); r.position.y = yy; holder.add(r); }
    parent.add(place(holder, wall, uc, y0));
    fencePanels.push({ g, wall, u0, u1, y0, y1, amp: 0, t: 0 });
  }
  function post2(wall, u, h, parent) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, 0.08), steelF); p.castShadow = true;
    parent.add(place(p, wall, u, h / 2));
  }
  const ends = { 1: new THREE.Group(), '-1': new THREE.Group() };
  court.add(ends[1], ends[-1]);
  const D0 = COURT.doorZ[0], D1 = COURT.doorZ[1], DH = COURT.doorH;
  for (const zs of [1, -1]) {
    const back = { axis: 'z', at: zs * C.L };
    for (let k = 0; k < 5; k++) glassPanel2(back, -5 + k * 2, -3 + k * 2, 3, ends[zs]);
    meshPanel2(back, -5, 5, 3, 4, ends[zs]);
    for (let k = 0; k <= 5; k++) post2(back, -5 + k * 2, 4, ends[zs]);
    for (const xs of [1, -1]) {
      const side = { axis: 'x', at: xs * C.W };
      const Z = (a) => zs * a;                       // |z| → signed z on this half
      const span = (a, b) => (zs > 0 ? [a, b] : [-b, -a]);
      // panoramic glass returns at the corner: 4 m of 3 m glass, mesh to 4 m over the first 2 m
      glassPanel2(side, ...span(8, 10), 3, ends[zs]); meshPanel2(side, ...span(8, 10), 3, 4, ends[zs]);
      glassPanel2(side, ...span(6, 8), 3, ends[zs]);
      // welded mesh; the open access at the net (the net post stands in its middle), mesh above it
      meshPanel2(side, ...span(D1, 6), 0, 3, court);
      meshPanel2(side, ...span(0, D1), DH, 3, court);
      for (const a of [2, 4, 6, 8, 10]) post2(side, Z(a), a >= 8 ? 4 : 3, a >= 6 ? ends[zs] : court);
      post2(side, Z(D1), 3, court);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, D1), steelF); lintel.position.set(xs * C.W, DH, Z(D1 / 2)); court.add(lintel);
    }
  }
  // floodlight masts: 4 per court on the side fences, LED heads tilted into the court
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x20263a, roughness: 0.4, metalness: 0.85 });
  const ledMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5.5, 5.4, 5.0), toneMapped: false });
  const lampXYZ = [];
  for (const xs of [1, -1]) for (const zz of [-6, 6]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 6.2, 10), mastMat); pole.position.set(xs * (C.W + 0.12), 3.1, zz); pole.castShadow = true; court.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.06), mastMat); arm.position.set(xs * (C.W - 0.2), 6.1, zz); court.add(arm);
    const head = new THREE.Group(); head.position.set(xs * (C.W - 0.5), 6.0, zz);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.42), mastMat); head.add(housing);
    const led = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.34), ledMat); led.rotation.x = Math.PI / 2; led.position.y = -0.052; head.add(led);
    head.rotation.z = xs * 0.5; court.add(head);
    lampXYZ.push(xs * (C.W - 0.52), 5.93, zz);
  }
  { const pts = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lampXYZ, 3)), new THREE.PointsMaterial({ map: glowTex, color: 0xfff4e0, size: 0.75, sizeAttenuation: true, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); pts.frustumCulled = false; court.add(pts); }
  // players' benches with towels and bottles, outside the side fences
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x2a3150, roughness: 0.6, metalness: 0.3 });
  const towelMat = { [0xff7a1a]: new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.95 }), [0x22d3ff]: new THREE.MeshStandardMaterial({ color: 0x22d3ff, roughness: 0.95 }) };
  const bottleMat = new THREE.MeshPhysicalMaterial({ color: 0xbfe8ff, roughness: 0.1, transparent: true, opacity: 0.6 });
  const benchesG = new THREE.Group(); scene.add(benchesG);
  for (const xs of [1, -1]) {
    const bench = new THREE.Group(); bench.position.set(xs * 11.05, 0, xs * 4.2);   // against the ad boards, clear of the run-off
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 2.2), benchMat); seat.position.y = 0.45; seat.castShadow = true; bench.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 2.2), benchMat); back.position.set(xs * 0.2, 0.72, 0); bench.add(back);
    for (const zz of [-0.95, 0.95]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.45, 0.05), benchMat); leg.position.set(0, 0.225, zz); bench.add(leg); }
    [[0xff7a1a, -0.5], [0x22d3ff, 0.45]].forEach(([c, zz]) => {
      const towel = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.03, 0.5), towelMat[c]); towel.position.set(0, 0.49, zz); towel.rotation.y = 0.15; bench.add(towel);
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 10), bottleMat); bottle.position.set(-xs * 0.32, 0.11, zz + 0.25); bench.add(bottle);
    });
    benchesG.add(bench);
  }
  mergeStatic(benchesG);   // two benches: 16 parts → one mesh per material

  const _fp = new THREE.Vector3();
  function fenceHit(p, n, speed) {
    // find the mesh panel that took the ball and make it shiver
    for (const f of fencePanels) {
      const u = f.wall.axis === 'z' ? p[0] : p[2];
      const onWall = f.wall.axis === 'z' ? Math.abs(p[2] - f.wall.at) < 0.3 : Math.abs(p[0] - f.wall.at) < 0.3;
      if (onWall && u >= f.u0 - 0.05 && u <= f.u1 + 0.05 && p[1] >= f.y0 - 0.05 && p[1] <= f.y1 + 0.05) {
        f.amp = Math.min(0.06, 0.01 + speed * 0.003); f.t = 0; f.dir = f.wall.axis === 'z' ? Math.sign(-n[2] || 1) : Math.sign(-n[0] || 1);
      }
    }
  }
  function fenceUpdate(dt) {
    for (const f of fencePanels) {
      if (f.amp <= 0.0005) { if (f.g.position.z) f.g.position.z = 0; continue; }
      f.t += dt; f.amp *= Math.exp(-dt * 5);
      f.g.position.z = f.amp * Math.sin(f.t * 38) * (f.dir || 1);
    }
  }
  // LED ad boards outside the court
  const adTex = canvasTex(1024, 96, (g, w, h) => {
    g.fillStyle = '#05070f'; g.fillRect(0, 0, w, h);
    const words = ['PADEL FUEGO', '★', 'POR 3', '★', 'PUNTO DE ORO', '★'];
    g.font = 'italic 900 58px Rubik, Arial Black, sans-serif'; g.textBaseline = 'middle';
    let x = 20;
    words.forEach((wd, i) => {
      const gr = g.createLinearGradient(x, 0, x + 300, 0);
      gr.addColorStop(0, i % 2 ? '#ffd23f' : '#ff2d8a'); gr.addColorStop(1, i % 2 ? '#ffd23f' : '#ff9a2a');
      g.fillStyle = i === 4 ? '#22d3ff' : gr; g.fillText(wd, x, h / 2 + 3); x += g.measureText(wd).width + 34;
    });
  }, { repeat: true });
  const adMat = new THREE.MeshBasicMaterial({ map: adTex, toneMapped: false });
  const boards = [];
  function adBoard(w, x, z, rotY) {
    const t = adTex.clone(); t.needsUpdate = true; t.repeat.set(w / 9, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.9), new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: 0xbbbbbb }));
    m.position.set(x, 0.45, z); m.rotation.y = rotY; scene.add(m); boards.push(t);
  }
  adBoard(23, 0, -14.6, 0); adBoard(23, 0, 14.6, Math.PI); adBoard(29.2, -11.5, 0, Math.PI / 2); adBoard(29.2, 11.5, 0, -Math.PI / 2);
  void adMat;

  // Net — a living cloth: 4.5 cm mesh of real strings, simulated as a damped 2D wave field
  const NX = 111, NY = 12;                  // columns / rows of knots
  const netW = 10, netH = C.NET_H - 0.05;    // strings hang below the tape
  const nDisp = new Float32Array(NX * NY), nVel = new Float32Array(NX * NY);
  const kx = (i) => -netW / 2 + (i / (NX - 1)) * netW, ky = (j) => 0.03 + (j / (NY - 1)) * (netH - 0.03);
  // strings
  const segCount = (NX - 1) * NY + NX * (NY - 1);
  const linePos = new Float32Array(segCount * 6);
  const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const netLines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x1a1f2e, transparent: true, opacity: 0.95 }));
  netLines.frustumCulled = false; netLines.userData.dynamic = true; court.add(netLines);
  // fine-mesh fill (gives the net body at distance), deformed with the same field
  const fillGeo = new THREE.PlaneGeometry(netW, netH - 0.03, NX - 1, NY - 1);
  const fillTex = canvasTex(32, 32, (g, w, h) => { g.fillStyle = 'rgb(40,40,40)'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(0, 0, w, h); }, { repeat: true });
  fillTex.colorSpace = THREE.NoColorSpace; fillTex.repeat.set(netW / 0.045, netH / 0.045);
  const netFill = new THREE.Mesh(fillGeo, new THREE.MeshStandardMaterial({ color: 0x10131d, alphaMap: fillTex, transparent: true, opacity: 0.85, roughness: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  netFill.frustumCulled = false; netFill.userData.dynamic = true; court.add(netFill);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(10.1, 0.06, 0.025), new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.5 }));
  tape.position.set(0, C.NET_H - 0.02, 0); tape.castShadow = true; tape.userData.dynamic = true; court.add(tape);
  const cord = new THREE.Mesh(new THREE.BoxGeometry(10, 0.012, 0.012), new THREE.MeshStandardMaterial({ color: 0x222633 }));
  cord.position.set(0, 0.03, 0); court.add(cord);
  for (const xs of [1, -1]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.0, 14), frameMat); p.position.set(xs * 5.06, 0.5, 0); p.castShadow = true; court.add(p);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), frameMat); cap.position.set(xs * 5.06, 1.0, 0); court.add(cap);
  }
  // ---- draw-call diet: bake the static court hardware into one mesh per material ----
  function mergeStatic(root) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), M = new THREE.Matrix4();
    const buckets = new Map();
    const walk = (o) => {
      if (o.userData.dynamic) return;
      for (const c of o.children) walk(c);
      if (o !== root && o.isMesh && !o.isSkinnedMesh && !Array.isArray(o.material)) {
        const key = o.material.uuid + '|' + o.castShadow + '|' + o.receiveShadow + '|' + o.renderOrder;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(o);
      }
    };
    walk(root);
    let removed = 0;
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      const geos = list.map((m) => {
        let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        g.morphAttributes = {};
        return g.applyMatrix4(M.multiplyMatrices(inv, m.matrixWorld));
      });
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const a = list[0], mm = new THREE.Mesh(merged, a.material);
      mm.castShadow = a.castShadow; mm.receiveShadow = a.receiveShadow; mm.renderOrder = a.renderOrder;
      root.add(mm);
      for (const m of list) { m.parent.remove(m); removed++; }
    }
    return removed;
  }
  ends[1].userData.dynamic = ends[-1].userData.dynamic = true;   // toggled per view: merged on their own
  mergeStatic(court);
  ends[1].userData.dynamic = ends[-1].userData.dynamic = false;
  mergeStatic(ends[1]); mergeStatic(ends[-1]);

  let tapeWob = 0, tapeVel = 0, netAwake = true;
  function netUpdate(dt) {
    if (!netAwake) return;   // a still net is not simulated or re-uploaded every frame
    const steps = Math.min(6, Math.ceil(dt / 0.006));
    const h = dt / Math.max(1, steps);
    const c2 = 2600, spring = 30, damp = 5.2;
    for (let s = 0; s < steps; s++) {
      for (let j = 0; j < NY; j++) {
        for (let i = 1; i < NX - 1; i++) {
          const k = j * NX + i, d = nDisp[k];
          const up = j < NY - 1 ? nDisp[k + NX] : 0;            // top row tied to the tape
          const dn = j > 0 ? nDisp[k - NX] : d * 0.6;            // bottom loosely held
          const lap = (nDisp[k - 1] + nDisp[k + 1] - 2 * d) * 0.35 + (up + dn - 2 * d);
          nVel[k] += (c2 * lap * 0.02 - spring * d - damp * nVel[k]) * h;
        }
      }
      for (let k = 0; k < nDisp.length; k++) { nDisp[k] += nVel[k] * h; if (nDisp[k] > 0.45) nDisp[k] = 0.45; if (nDisp[k] < -0.45) nDisp[k] = -0.45; }
      tapeVel += (-400 * tapeWob - 9 * tapeVel) * h; tapeWob += tapeVel * h;
    }
    // write strings
    let o = 0;
    const tz = (i) => tapeWob * Math.sin((i / (NX - 1)) * Math.PI);
    const z = (i, j) => nDisp[j * NX + i] + (j === NY - 1 ? tz(i) : tz(i) * (j / (NY - 1)));
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX - 1; i++) {
      linePos[o++] = kx(i); linePos[o++] = ky(j); linePos[o++] = z(i, j);
      linePos[o++] = kx(i + 1); linePos[o++] = ky(j); linePos[o++] = z(i + 1, j);
    }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NY - 1; j++) {
      linePos[o++] = kx(i); linePos[o++] = ky(j); linePos[o++] = z(i, j);
      linePos[o++] = kx(i); linePos[o++] = ky(j + 1); linePos[o++] = z(i, j + 1);
    }
    lineGeo.attributes.position.needsUpdate = true;
    const fp = fillGeo.attributes.position;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const vi = (NY - 1 - j) * NX + i; // plane rows go top → bottom
      fp.setXYZ(vi, kx(i), ky(j), z(i, j));
    }
    fp.needsUpdate = true;
    tape.position.z = tapeWob * 0.9;
    let mx = Math.abs(tapeWob) + Math.abs(tapeVel);
    for (let k = 0; k < nDisp.length && mx < 1e-4; k++) mx = Math.max(mx, Math.abs(nDisp[k]), Math.abs(nVel[k]) * 0.1);
    if (mx < 1e-4) netAwake = false;
  }
  // ball strikes the net at (x, y) moving with vz: bulge outward around the impact
  function netHit(x, y, vz, speed) {
    netAwake = true;
    const ci = Math.round(((x + netW / 2) / netW) * (NX - 1)), cj = Math.round(((y - 0.03) / (netH - 0.03)) * (NY - 1));
    const amp = Math.sign(vz || 1) * Math.min(12, 1.5 + speed * 0.6);
    for (let j = 0; j < NY; j++) for (let i = Math.max(1, ci - 14); i <= Math.min(NX - 2, ci + 14); i++) {
      const dx = (i - ci) * (netW / (NX - 1)), dy = (j - cj) * (netH / (NY - 1));
      const f = Math.exp(-(dx * dx + dy * dy) / 0.045);
      nVel[j * NX + i] += amp * f;
    }
    if (y > netH - 0.15) tapeVel += Math.sign(vz || 1) * Math.min(1.6, speed * 0.08);
  }
  // ball skims the tape: a little tremble
  function netGraze(x, vz) { netAwake = true; tapeVel += Math.sign(vz || 1) * 0.5; netHit(x, netH - 0.04, vz * 0.2, 1.5); }
  netUpdate(0.016);

  // ---------- Players ----------
  const G_ = {
    thigh: new THREE.CapsuleGeometry(0.085, 0.3, 4, 10),
    shin: new THREE.CapsuleGeometry(0.068, 0.32, 4, 10),
    shoe: new THREE.BoxGeometry(0.13, 0.08, 0.27),
    hips: new THREE.CapsuleGeometry(0.17, 0.12, 4, 12),
    torso: new THREE.CapsuleGeometry(0.2, 0.34, 6, 14),
    neck: new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10),
    head: new THREE.SphereGeometry(0.125, 20, 16),
    hair: new THREE.SphereGeometry(0.132, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    band: new THREE.TorusGeometry(0.128, 0.02, 8, 24),
    upper: new THREE.CapsuleGeometry(0.052, 0.22, 4, 10),
    fore: new THREE.CapsuleGeometry(0.045, 0.22, 4, 10),
    wrist: new THREE.CylinderGeometry(0.052, 0.052, 0.06, 12),
    ring: new THREE.RingGeometry(0.44, 0.54, 48),
  };
  // padel paddle: rounded head with throat + handle
  const pShape = new THREE.Shape();
  pShape.moveTo(0, 0);
  pShape.bezierCurveTo(0.17, 0.02, 0.21, 0.2, 0.2, 0.3);
  pShape.bezierCurveTo(0.19, 0.44, 0.08, 0.47, 0, 0.47);
  pShape.bezierCurveTo(-0.08, 0.47, -0.19, 0.44, -0.2, 0.3);
  pShape.bezierCurveTo(-0.21, 0.2, -0.17, 0.02, 0, 0);
  for (let i = 0; i < 9; i++) {
    const hole = new THREE.Path(); const a = (i % 3 - 1) * 0.08, b = 0.18 + Math.floor(i / 3) * 0.08;
    hole.absarc(a, b, 0.012, 0, Math.PI * 2, false); pShape.holes.push(hole);
  }
  const paddleGeo = new THREE.ExtrudeGeometry(pShape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 18 });
  paddleGeo.translate(0, 0, -0.015);
  const handleGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.15, 10);
  const skinTones = [0xe0aa80, 0xc68a5e, 0x8d5a3b, 0xf0c3a0];
  const hairTones = [0x1b120c, 0x3b2414, 0x0d0d10, 0x6b4423];
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x121830, roughness: 0.75 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6ff, roughness: 0.45 });

  function labelSprite(text, css) {
    const t = canvasTex(256, 64, (g, w, h) => {
      g.font = '700 30px Rubik, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = Math.min(w - 8, g.measureText(text).width + 30);
      g.fillStyle = 'rgba(7,11,26,0.78)'; roundRect(g, (w - tw) / 2, 8, tw, 48, 24); g.fill();
      g.fillStyle = css; g.fillRect((w - tw) / 2 + 14, 52, tw - 28, 3);
      g.fillStyle = '#F2F6FF'; g.fillText(text, w / 2, 33, w - 30);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, toneMapped: false }));
    s.scale.set(1.25, 0.31, 1); s.renderOrder = 10;
    return s;
  }

  let seed = 1;
  function makeSimplePlayer(team, name, isMe) {
    seed = (seed * 7 + 3) % 97;
    const col = TEAM_COL[team];
    const shirt = new THREE.MeshStandardMaterial({ color: col, roughness: 0.45, emissive: col, emissiveIntensity: 0.12 });
    const shorts = new THREE.MeshStandardMaterial({ color: team === 0 ? 0x2a1208 : 0x07202c, roughness: 0.7 });
    const skin = new THREE.MeshStandardMaterial({ color: skinTones[seed % 4], roughness: 0.65 });
    const hairM = new THREE.MeshStandardMaterial({ color: hairTones[(seed >> 1) % 4], roughness: 0.8 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: col, emissiveIntensity: 0.5, roughness: 0.3 });
    const shoeM = new THREE.MeshStandardMaterial({ color: 0xf2f4fa, roughness: 0.5, emissive: col, emissiveIntensity: 0.08 });

    const g = new THREE.Group();
    const body = new THREE.Group(); g.add(body);
    const mk = (geo, mat, x, y, z, parent) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; (parent || body).add(m); return m; };
    const legs = [];
    for (const sx of [0.11, -0.11]) {
      const hip = new THREE.Group(); hip.position.set(sx, 0.86, 0); body.add(hip);
      mk(G_.thigh, shorts, 0, -0.2, 0, hip);
      const knee = new THREE.Group(); knee.position.set(0, -0.42, 0); hip.add(knee);
      mk(G_.shin, skin, 0, -0.2, 0, knee);
      mk(G_.shoe, shoeM, 0, -0.43, 0.04, knee);
      legs.push({ hip, knee });
    }
    mk(G_.hips, shorts, 0, 0.92, 0);
    const chest = new THREE.Group(); chest.position.y = 1.0; body.add(chest);
    mk(G_.torso, shirt, 0, 0.27, 0, chest);
    const stripe = mk(new THREE.BoxGeometry(0.405, 0.05, 0.3), accent, 0, 0.4, 0, chest); stripe.scale.z = 0.98;
    mk(G_.neck, skin, 0, 0.58, 0, chest);
    const headG = new THREE.Group(); headG.position.y = 0.73; chest.add(headG);
    mk(G_.head, skin, 0, 0, 0, headG);
    mk(G_.hair, hairM, 0, 0.012, -0.008, headG);
    const band = mk(G_.band, accent, 0, 0.045, 0, headG); band.rotation.x = Math.PI / 2;
    // right arm (racket) — model faces +z, right side is -x
    const armPivot = new THREE.Group(); armPivot.position.set(-0.25, 0.5, 0); chest.add(armPivot);
    mk(G_.upper, shirt, 0, -0.14, 0, armPivot);
    const elbow = new THREE.Group(); elbow.position.y = -0.3; armPivot.add(elbow);
    mk(G_.fore, skin, 0, -0.13, 0, elbow);
    mk(G_.wrist, accent, 0, -0.24, 0, elbow);
    const paddle = new THREE.Group(); paddle.position.y = -0.3; elbow.add(paddle);
    const head = new THREE.Mesh(paddleGeo, new THREE.MeshStandardMaterial({ color: 0x0c0f1a, roughness: 0.3, metalness: 0.3, emissive: col, emissiveIntensity: 0.25 }));
    head.rotation.x = Math.PI; head.position.y = -0.12; head.castShadow = true; paddle.add(head);
    const hdl = new THREE.Mesh(handleGeo, whiteMat); hdl.position.y = -0.04; paddle.add(hdl);
    // left arm
    const armL = new THREE.Group(); armL.position.set(0.25, 0.5, 0); chest.add(armL);
    mk(G_.upper, shirt, 0, -0.14, 0, armL);
    const elbowL = new THREE.Group(); elbowL.position.y = -0.3; armL.add(elbowL);
    mk(G_.fore, skin, 0, -0.13, 0, elbowL);
    armL.rotation.set(-0.5, 0, -0.25); elbowL.rotation.x = -0.9;

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.45 }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012; g.add(shadow);
    let ring = null;
    if (isMe) {
      ring = new THREE.Mesh(G_.ring, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
    }
    const label = labelSprite(name, TEAM_CSS[team]); label.position.y = 2.12; g.add(label);
    g.scale.setScalar(1.12);
    scene.add(g);
    return { g, body, legs, chest, armPivot, elbow, headG, ring, label, team, runPhase: Math.random() * 6 };
  }

  // GPU objects made for this one player are freed (each match built new ones: name label, shadow, ring, swoosh,
  // bone textures). The model's geometry and materials are shared with the loaded hero, so they stay.
  function removePlayer(pm) {
    if (!pm) return;
    scene.remove(pm.g); if (pm.paddle && pm.paddle.parent === scene) scene.remove(pm.paddle); if (pm.swoosh) scene.remove(pm.swoosh.m);
    if (pm.mixer) { pm.mixer.stopAllAction(); if (pm.model) pm.mixer.uncacheRoot(pm.model); }
    if (pm.label) { pm.label.material.map && pm.label.material.map.dispose(); pm.label.material.dispose(); }
    if (pm.shadow) { pm.shadow.geometry.dispose(); pm.shadow.material.dispose(); }
    if (pm.ring) pm.ring.material.dispose();
    if (pm.swoosh) { pm.swoosh.m.geometry.dispose(); pm.swoosh.m.material.dispose(); }
    if (pm.model) pm.model.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); });
  }

  function posePlayer(pm, st, dt) { if (pm.real) return poseRealPlayer(pm, st, dt); return poseSimplePlayer(pm, st, dt); }
  function makePlayer(team, name, isMe, variant = 0) { return assets.ok ? makeRealPlayer(team, name, isMe, variant) : makeSimplePlayer(team, name, isMe); }
  function poseSimplePlayer(pm, st, dt) {
    pm.g.position.set(st.x, 0, st.z);
    const face = pm.team === 0 ? Math.PI : 0;
    pm.body.rotation.y = face + (st.yaw || 0);
    const sp = Math.min(1, (st.speed || 0) / 5);
    pm.runPhase += dt * (5 + 9 * sp);
    const ph = pm.runPhase;
    // ready stance when idle: knees bent, slight bounce
    const idle = 1 - sp;
    const crouch = 0.25 * idle + 0.12;
    pm.legs.forEach((l, i) => {
      const s = Math.sin(ph + i * Math.PI);
      l.hip.rotation.x = -crouch + s * 0.8 * sp;
      l.knee.rotation.x = crouch * 1.8 + Math.max(0, -Math.cos(ph + i * Math.PI)) * 1.1 * sp;
    });
    pm.body.position.y = -crouch * 0.12 + Math.abs(Math.sin(ph)) * 0.05 * sp + Math.sin(ph * 0.5) * 0.01 * idle;
    pm.chest.rotation.x = 0.18 * idle + 0.25 * sp;
    // racket arm
    let ax = -0.7, ay = -0.3, az = 0, ex = -0.6, cy = 0;
    const s = st.swing;
    if (s && s.p < 1) {
      const e = s.p < 0.35 ? s.p / 0.35 : 1, f = s.p < 0.35 ? 0 : (s.p - 0.35) / 0.65;
      const k = s.kind;
      if (k === 'smash' || k === 'bandeja' || k === 'vibora' || k === 'por3') {
        ax = lerp(lerp(-0.7, -3.2, e), -0.4, ease(f)); ay = 0; ex = lerp(lerp(-0.6, -1.6, e), -0.1, ease(f));
        cy = lerp(lerp(0, 0.5, e), -0.4, ease(f));
        pm.body.position.y += Math.sin(Math.min(1, s.p * 1.3) * Math.PI) * 0.32;
      } else if (k === 'serve') {
        ax = lerp(lerp(-0.6, 0.9, e), -1.8, ease(f)); ay = -0.2; ex = -0.2;
      } else if (k === 'lob') {
        ax = lerp(lerp(-0.6, -0.1, e), -2.5, ease(f)); ay = (s.side || 1) * lerp(-1.0, 0.5, ease(f)); ex = -0.3;
      } else {
        const side = s.side || 1;
        ax = -1.4; ex = -0.25;
        if (side > 0) { ay = lerp(lerp(-0.3, -1.9, e), 1.4, ease(f)); cy = lerp(lerp(0, -0.6, e), 0.6, ease(f)); }
        else { ay = lerp(lerp(-0.3, 1.6, e), -1.0, ease(f)); az = 0.4; cy = lerp(lerp(0, 0.7, e), -0.5, ease(f)); }
      }
    }
    pm.armPivot.rotation.set(ax, ay, az, 'YXZ');
    pm.elbow.rotation.x = ex;
    pm.chest.rotation.y = cy;
    if (pm.ring) pm.ring.material.opacity = 0.6 + Math.sin(performance.now() / 260) * 0.3;
  }

  // ---------- Realistic rigged players (Meshy models, Mixamo skeleton) ----------
  const assets = { chars: [], clips: {}, paddle: null, ok: false, strokes: {}, loco: {}, cele: null, rest: null };
  // Heroes: hero 1 is the skeleton every mocap clip is baked on (tools/mocap/bake.js)
  const HERO_FILES = ['player1', 'player2', 'player3', 'player4', 'player5', 'player6', 'player7', 'player8'];
  const bakedClip = (j) => { const c = THREE.AnimationClip.parse(j); clipSrc.set(c, assets.rest && assets.rest[0]); return c; };
  // The clips were cut at the wrist's peak speed. On the forehand that peak comes ~0.1 s after the racket meets
  // the ball (the hand is already across the body there), so the contact frame is moved back to where the hand is
  // still beside the right hip, in front — where the game's contact point is.
  const CONTACT_SHIFT = { fh: -0.1 };
  const loadingManager = new THREE.LoadingManager();
  function loadAssets(onProgress) {
    const loader = new GLTFLoader(loadingManager);
    const files = [...HERO_FILES, 'paddle', 'anim_idle', 'anim_walk', 'anim_run', 'anim_sprint'];
    const NH = HERO_FILES.length;
    const prog = new Array(files.length).fill(0);
    const tick = () => onProgress && onProgress(prog.reduce((a, b) => a + b, 0) / files.length);
    // Models ship as binary glTF with quantized, meshopt-compressed geometry and embedded WebP textures
    // (about half the bytes of the old base64 JSON); GLTFLoader decodes them with the meshopt WASM decoder.
    loader.setMeshoptDecoder(MeshoptDecoder);
    const fetchModel = (f, i) => new Promise((res, rej) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', 'assets/models/' + f + '.glb');
      xhr.responseType = 'arraybuffer';
      xhr.onprogress = (e) => { if (e.total) { prog[i] = e.loaded / e.total * 0.95; tick(); } };
      xhr.onerror = () => rej(new Error('load ' + f));
      xhr.onload = () => {
        try {
          if (xhr.status && xhr.status >= 400) throw new Error('HTTP ' + xhr.status + ' ' + f);
          loader.parse(xhr.response, 'assets/models/', (g) => { prog[i] = 1; tick(); res(g); }, rej);
        } catch (err) { rej(err); }
      };
      xhr.send();
    });
    return Promise.all(files.map((f, i) => fetchModel(f, i)))
      .then((g) => {
        assets.chars = g.slice(0, NH);
        assets.rest = assets.chars.map((c) => restInfo(c.scene));   // bind poses, before anything poses them
        assets.paddle = g[NH].scene;
        ['idle', 'walk', 'run', 'sprint'].forEach((k, i) => {
          const clip = g[NH + 1 + i].animations[0];
          if (!clip) return;
          clip.name = k;
          clipSrc.set(clip, restInfo(g[NH + 1 + i].scene));
          // strip root motion: keep hips height, pin horizontal position
          for (const tr of clip.tracks) {
            if (/Hips\.position$/.test(tr.name)) {
              const v = tr.values, x0 = v[0], z0 = v[2];
              for (let j = 0; j < v.length; j += 3) { v[j] = x0; v[j + 2] = z0; }
            }
          }
          // drop position tracks that never move (every bone but the hips): they cost a blend per bone per frame
          clip.tracks = clip.tracks.filter((tr) => {
            if (!/\.position$/.test(tr.name) || /Hips\.position$/.test(tr.name)) return true;
            const v = tr.values, n = 3;
            for (let j = n; j < v.length; j++) if (Math.abs(v[j] - v[j % n]) > 1e-5) return true;
            return false;
          });
          assets.clips[k] = clip;
        });
        assets.chars.forEach((c) => c.scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
            const ms = Array.isArray(o.material) ? o.material : [o.material];
            ms.forEach((m) => { m.envMapIntensity = 0.7; if (m.map) m.map.anisotropy = 8; });
          }
        }));
        assets.chars.forEach((c) => { try { curlFist(c.scene); } catch (e) { console.warn('fist', e); } });
        assets.paddle.traverse((o) => { if (o.isMesh) { o.castShadow = true; const m = o.material; m.envMapIntensity = 1.2; } });
        assets.ok = true;
        // motion-captured strokes (video → MediaPipe → Mixamo skeleton); optional
        return fetch('assets/anims/manifest.json').then((r) => (r.ok ? r.json() : { strokes: ['fh', 'oh', 'vo'], loco: [], cele: false }))
          .catch(() => ({ strokes: ['fh', 'oh', 'vo'], loco: [], cele: false }))
          .then((mf) => Promise.all([
            ...mf.strokes.map((n) => fetch('assets/anims/stroke_' + n + '.json').then((r) => (r.ok ? r.json() : null))
              .then((j) => { if (j) assets.strokes[n] = { clip: bakedClip(j), contact: ((j.userData && j.userData.contact) || 2) + (CONTACT_SHIFT[n] || 0) }; }).catch(() => {})),
            ...mf.loco.map((n) => fetch('assets/anims/loco_' + n + '.json').then((r) => (r.ok ? r.json() : null))
              .then((j) => { if (j) assets.loco[n] = { clip: bakedClip(j), speed: (j.userData && j.userData.speed) || 1, reverse: !!(j.userData && j.userData.reverse) }; }).catch(() => {})),
            mf.cele ? fetch('assets/anims/cele.json').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) assets.cele = { clip: bakedClip(j) }; }).catch(() => {}) : null,
          ]));
      });
  }

  const RFU = (r, f, u) => new THREE.Vector3(-r, u, f); // right/forward/up → model space (model faces +z)
  const P = {
    ready: { ua: RFU(0.35, 0.35, -0.85), fa: RFU(0.1, 0.95, 0.25), pd: RFU(-0.1, 0.55, 0.85), la: RFU(-0.35, 0.35, -0.85), lf: RFU(0.25, 0.95, 0.15), tw: 0 },
    fhB: { ua: RFU(0.8, -0.35, -0.5), fa: RFU(0.6, -0.75, 0.2), pd: RFU(0.4, -0.6, 0.7), la: RFU(-0.2, 0.8, -0.5), lf: RFU(0.3, 0.9, 0.1), tw: 0.7 },
    fhC: { ua: RFU(0.6, 0.55, -0.55), fa: RFU(0.4, 0.9, 0.1), pd: RFU(0.75, 0.65, 0.1), la: RFU(-0.4, 0.3, -0.85), lf: RFU(-0.3, 0.6, -0.7), tw: 0 },
    fhF: { ua: RFU(-0.3, 0.8, 0.2), fa: RFU(-0.8, 0.5, 0.3), pd: RFU(-0.7, 0.2, 0.7), la: RFU(-0.5, -0.3, -0.8), lf: RFU(-0.4, -0.2, -0.9), tw: -0.7 },
    bhB: { ua: RFU(-0.7, -0.2, -0.4), fa: RFU(-0.9, -0.2, 0.2), pd: RFU(-0.5, -0.4, 0.75), la: RFU(-0.6, 0.5, -0.6), lf: RFU(-0.4, 0.8, 0.3), tw: -0.8 },
    bhC: { ua: RFU(-0.4, 0.6, -0.55), fa: RFU(-0.5, 0.85, 0), pd: RFU(-0.8, 0.55, 0.1), la: RFU(-0.6, -0.4, -0.7), lf: RFU(-0.7, -0.3, -0.6), tw: 0 },
    bhF: { ua: RFU(0.3, 0.6, 0.1), fa: RFU(0.7, 0.4, 0.5), pd: RFU(0.6, 0.1, 0.8), la: RFU(-0.7, -0.5, -0.4), lf: RFU(-0.8, -0.5, -0.2), tw: 0.6 },
    ohB: { ua: RFU(0.5, -0.3, 0.8), fa: RFU(0.1, -0.6, -0.7), pd: RFU(0.1, -0.5, -0.85), la: RFU(-0.2, 0.4, 0.9), lf: RFU(-0.1, 0.5, 0.85), tw: 0.5 },
    ohC: { ua: RFU(0.3, 0.25, 0.9), fa: RFU(0.15, 0.3, 0.95), pd: RFU(0.1, 0.35, 0.95), la: RFU(-0.4, 0.1, -0.9), lf: RFU(-0.3, 0.3, -0.9), tw: 0 },
    ohF: { ua: RFU(-0.2, 0.6, -0.5), fa: RFU(-0.5, 0.6, -0.6), pd: RFU(-0.6, 0.5, -0.6), la: RFU(-0.5, -0.2, -0.85), lf: RFU(-0.5, -0.1, -0.85), tw: -0.6 },
    svB: { ua: RFU(0.4, -0.6, -0.7), fa: RFU(0.3, -0.8, -0.5), pd: RFU(0.3, -0.6, -0.7), la: RFU(-0.1, 0.8, -0.5), lf: RFU(0.1, 0.9, 0.3), tw: 0.4 },
    svC: { ua: RFU(0.35, 0.4, -0.85), fa: RFU(0.25, 0.95, -0.2), pd: RFU(0.3, 0.9, -0.3), la: RFU(-0.3, 0.2, -0.9), lf: RFU(-0.2, 0.3, -0.9), tw: 0 },
    svF: { ua: RFU(0.1, 0.8, 0.4), fa: RFU(0, 0.6, 0.8), pd: RFU(0, 0.4, 0.9), la: RFU(-0.4, -0.2, -0.85), lf: RFU(-0.4, -0.1, -0.9), tw: -0.4 },
    lbC: { ua: RFU(0.6, 0.45, -0.65), fa: RFU(0.45, 0.85, -0.2), pd: RFU(0.7, 0.5, -0.2), la: RFU(-0.4, 0.3, -0.85), lf: RFU(-0.3, 0.6, -0.7), tw: 0 },
    lbF: { ua: RFU(0.2, 0.6, 0.7), fa: RFU(0.1, 0.5, 0.85), pd: RFU(0.1, 0.3, 0.95), la: RFU(-0.5, -0.2, -0.8), lf: RFU(-0.4, -0.1, -0.9), tw: -0.3 },
  };
  for (const k in P) for (const f of ['ua', 'fa', 'pd', 'la', 'lf']) P[k][f].normalize();
  const KEYS = ['ua', 'fa', 'pd', 'la', 'lf'];
  function blendPose(out, a, b, t) {
    for (const k of KEYS) out[k].copy(a[k]).lerp(b[k], t).normalize();
    out.tw = a.tw + (b.tw - a.tw) * t;
    return out;
  }
  const newPose = () => ({ ua: new THREE.Vector3(), fa: new THREE.Vector3(), pd: new THREE.Vector3(), la: new THREE.Vector3(), lf: new THREE.Vector3(), tw: 0 });
  function strokeSet(kind, side) {
    if (kind === 'smash' || kind === 'bandeja' || kind === 'vibora' || kind === 'por3') return [P.ohB, P.ohC, P.ohF];
    if (kind === 'serve') return [P.svB, P.svC, P.svF];
    if (kind === 'lob') return side < 0 ? [P.bhB, P.bhC, P.bhF] : [P.fhB, P.lbC, P.lbF];
    return side < 0 ? [P.bhB, P.bhC, P.bhF] : [P.fhB, P.fhC, P.fhF];
  }

  const _QI = Object.freeze(new THREE.Quaternion());
  const _shk = new THREE.Vector3();
  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _m = new THREE.Matrix4();
  function aimBone(bone, child, dirWorld, w) {
    if (w <= 0.001) return;
    bone.getWorldPosition(_v1); child.getWorldPosition(_v2);
    _v2.sub(_v1).normalize();
    _q1.setFromUnitVectors(_v2, dirWorld);
    if (w < 1) _q1.slerp(_QI, 1 - w);   // blend toward NO rotation (a constant: _qi is scratch space elsewhere)
    bone.getWorldQuaternion(_q2);
    _q1.multiply(_q2);
    bone.parent.getWorldQuaternion(_q3).invert();
    bone.quaternion.copy(_q3.multiply(_q1));
    bone.updateMatrixWorld(true);
  }
  function twistBone(bone, angle) {
    if (Math.abs(angle) < 1e-3) return;
    bone.getWorldQuaternion(_q2);
    _q1.setFromAxisAngle(_v3.set(0, 1, 0), angle).multiply(_q2);
    bone.parent.getWorldQuaternion(_q3).invert();
    bone.quaternion.copy(_q3.multiply(_q1));
    bone.updateMatrixWorld(true);
  }

  // Stroke library in body frame: x = right, y = forward, z = up (metres from the feet).
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const STROKES = {
    ready: { hand: V(0.22, 0.38, 1.02), rd: V(-0.25, 0.55, 0.8), lhand: V(-0.02, 0.42, 1.12), pole: V(0.5, -0.3, -0.8), tw: 0 },
    fh: [
      { hand: V(0.58, -0.32, 1.12), rd: V(0.25, -0.55, 0.8), lhand: V(-0.15, 0.5, 1.2), pole: V(0.6, -0.5, -0.6), tw: 0.95 },
      { hand: V(0.32, 0.3, 1.0), rd: V(0.72, 0.62, 0.12), lhand: V(-0.35, 0.25, 1.05), pole: V(0.4, -0.3, -0.85), tw: 0.05 },
      { hand: V(-0.38, 0.32, 1.38), rd: V(-0.45, -0.25, 0.85), lhand: V(-0.35, 0.0, 1.0), pole: V(0.2, -0.6, -0.6), tw: -0.75 },
    ],
    bh: [
      { hand: V(-0.45, -0.18, 1.08), rd: V(-0.3, -0.5, 0.8), lhand: V(-0.4, -0.05, 1.12), pole: V(-0.2, -0.3, -0.9), tw: -0.95 },
      { hand: V(-0.28, 0.32, 1.0), rd: V(-0.7, 0.62, 0.15), lhand: V(-0.45, -0.2, 1.0), pole: V(-0.1, -0.4, -0.85), tw: -0.05 },
      { hand: V(0.45, 0.32, 1.3), rd: V(0.5, -0.15, 0.85), lhand: V(-0.4, -0.25, 1.0), pole: V(0.3, -0.5, -0.7), tw: 0.65 },
    ],
    oh: [
      { hand: V(0.32, -0.25, 1.62), rd: V(0.1, -0.35, -0.9), lhand: V(-0.2, 0.35, 2.0), pole: V(0.9, -0.2, 0.2), tw: 0.7 },
      { hand: V(0.22, 0.25, 2.12), rd: V(0.05, 0.4, 0.92), lhand: V(-0.35, 0.1, 1.3), pole: V(0.8, 0, 0.3), tw: 0 },
      { hand: V(-0.25, 0.38, 0.95), rd: V(-0.35, 0.45, -0.8), lhand: V(-0.4, -0.1, 0.95), pole: V(0.3, -0.4, -0.6), tw: -0.6 },
    ],
    // underhand serve (FIP: struck at or below the waist): a compact pendulum on the right side of the body.
    // Take-back: hand beside and just behind the right hip, racket pointing BACK (wrist cocked, head level with the
    // hand) — never down along the forearm, which the wrist limit would fold across the lower back. Contact in
    // front of the right hip, racket pointing at the target. Follow-through forward and up toward the target to
    // chest height, arm long, racket head up-forward, out to the right of the face. The free arm stays in front
    // (it has just dropped the ball) and only then relaxes to the left side — never behind the back.
    sv: [
      { hand: V(0.5, -0.16, 0.8), rd: V(0.62, -0.76, -0.16), lhand: V(-0.02, 0.44, 1.02), pole: V(0.55, -0.3, -0.78), tw: 0.2 },
      { hand: V(0.32, 0.34, 0.8), rd: V(0.22, 0.95, -0.2), lhand: V(-0.3, 0.36, 1.08), pole: V(0.45, -0.25, -0.85), tw: 0 },
      { hand: V(0.3, 0.6, 1.14), rd: V(0.28, 0.78, 0.56), lhand: V(-0.38, 0.28, 1.04), pole: V(0.65, -0.2, -0.73), tw: -0.18 },
    ],
    lb: [
      { hand: V(0.52, -0.3, 0.82), rd: V(0.3, -0.55, -0.45), lhand: V(-0.2, 0.45, 1.1), pole: V(0.6, -0.4, -0.6), tw: 0.7 },
      { hand: V(0.38, 0.33, 0.86), rd: V(0.6, 0.62, -0.15), lhand: V(-0.35, 0.2, 1.0), pole: V(0.5, -0.3, -0.8), tw: 0 },
      { hand: V(0.1, 0.45, 1.6), rd: V(0.0, 0.3, 0.95), lhand: V(-0.35, 0.0, 1.0), pole: V(0.3, -0.5, -0.6), tw: -0.35 },
    ],
  };
  // cortado (slice): high take-back by the shoulder, contact in front at hip height with an open face, finish forward-low
  STROKES.sl = [
    { hand: V(0.55, -0.22, 1.48), rd: V(0.2, -0.45, 0.87), lhand: V(-0.2, 0.45, 1.25), pole: V(0.6, -0.4, -0.6), tw: 0.9 },
    { hand: V(0.36, 0.45, 0.95), rd: V(0.5, 0.82, 0.12), lhand: V(-0.35, 0.2, 1.05), pole: V(0.4, -0.4, -0.8), tw: 0.05 },
    { hand: V(-0.08, 0.66, 0.84), rd: V(0.12, 0.98, 0.02), lhand: V(-0.45, 0.0, 1.0), pole: V(0.3, -0.6, -0.6), tw: -0.45 },
  ];
  STROKES.bsl = [
    { hand: V(-0.5, -0.2, 1.46), rd: V(-0.2, -0.45, 0.87), lhand: V(-0.36, -0.08, 1.36), pole: V(-0.2, -0.3, -0.9), tw: -0.9 },
    { hand: V(-0.34, 0.45, 0.95), rd: V(-0.5, 0.82, 0.12), lhand: V(-0.62, -0.1, 1.05), pole: V(-0.1, -0.4, -0.85), tw: -0.05 },
    { hand: V(0.2, 0.62, 0.88), rd: V(-0.1, 0.98, 0.02), lhand: V(-0.62, -0.25, 1.0), pole: V(0.3, -0.5, -0.7), tw: 0.45 },
  ];
  // backhand volley / dejada: a short punch set in front of the left shoulder (free hand on the throat), contact
  // well in front, a firm finish that stops at chest height while the free arm draws back
  STROKES.bvo = [
    { hand: V(-0.42, 0.14, 1.22), rd: V(-0.35, -0.2, 0.9), lhand: V(-0.28, 0.2, 1.2), pole: V(-0.2, -0.3, -0.9), tw: -0.55 },
    { hand: V(-0.3, 0.5, 1.08), rd: V(-0.55, 0.75, 0.35), lhand: V(-0.5, -0.05, 1.05), pole: V(-0.1, -0.4, -0.85), tw: -0.05 },
    { hand: V(-0.14, 0.62, 1.06), rd: V(-0.3, 0.85, 0.42), lhand: V(-0.55, -0.2, 1.0), pole: V(0.1, -0.5, -0.8), tw: 0.12 },
  ];
  // the server's stance while bouncing the ball: racket hanging relaxed beside the right leg, so the take-back is a
  // pendulum swinging back below the hip (from the ready pose the racket head would swing up past the shoulder)
  STROKES.svR = { hand: V(0.34, 0.2, 0.9), rd: V(0.3, 0.45, -0.84), lhand: V(-0.02, 0.44, 1.02), pole: V(0.5, -0.2, -0.84), tw: 0.05 };
  STROKES.win = { hand: V(0.28, 0.12, 2.05), rd: V(0.05, 0.15, 0.98), lhand: V(-0.3, 0.2, 1.25), pole: V(0.9, -0.1, 0.1), tw: -0.2 };
  STROKES.lose = { hand: V(0.24, 0.12, 0.78), rd: V(0.1, 0.25, -0.95), lhand: V(-0.22, 0.1, 0.82), pole: V(0.3, -0.3, -0.9), tw: 0 };
  const _key = { hand: V(0, 0, 0), rd: V(0, 0, 0), lhand: V(0, 0, 0), pole: V(0, 0, 0), tw: 0, active: false };
  const _key2 = { hand: V(0, 0, 0), rd: V(0, 0, 0), lhand: V(0, 0, 0), pole: V(0, 0, 0), tw: 0 };
  function lerpKey(a, b, t, out = _key) {
    for (const k of ['hand', 'rd', 'lhand', 'pole']) out[k].copy(a[k]).lerp(b[k], t);
    out.rd.normalize(); out.tw = a.tw + (b.tw - a.tw) * t;
    return out;
  }
  function strokeOf(kind, side) {
    if (kind === 'smash' || kind === 'bandeja' || kind === 'vibora' || kind === 'por3') return STROKES.oh;
    if (kind === 'serve') return STROKES.sv;
    if (kind === 'lob') return side < 0 ? STROKES.bh : STROKES.lb;
    if (kind === 'slice') return side < 0 ? STROKES.bsl : STROKES.sl;
    if (side < 0 && (kind === 'volley' || kind === 'drop')) return STROKES.bvo;
    return side < 0 ? STROKES.bh : STROKES.fh;
  }
  // swing: p 0..1 starting at contact; prep: take-back weight before contact
  function strokeKeys(sw, prep, mood) {
    const R = STROKES.ready;
    if (mood && !(sw && sw.p < 1)) { const k = lerpKey(R, mood > 0 ? STROKES.win : STROKES.lose, Math.min(1, Math.abs(mood))); k.active = true; k.act = Math.min(1, Math.abs(mood) * 2.5); return k; }
    if (sw && sw.p < 1) {
      // the swing state starts AT contact: contact pose → follow-through → recover
      const [, Cc, F] = strokeOf(sw.kind, sw.side), p = sw.p;
      const k = p < 0.42 ? lerpKey(Cc, F, 1 - Math.pow(1 - p / 0.42, 2)) : lerpKey(F, R, easeIO((p - 0.42) / 0.58));
      k.active = true; k.act = 1 - smooth(0.85, 1, p); return k;
    }
    if (prep && prep.kind === 'serve' && !prep.over) {
      // the serve: stance (racket hanging by the right leg) → take-back as the ball drops → pendulum to contact
      const [B, Cc] = STROKES.sv;
      const stance = (prep.sk ?? 1) < 1 ? lerpKey(R, STROKES.svR, easeIO(prep.sk), _key2) : STROKES.svR;
      let k;
      if (prep.dt !== undefined && prep.dt < 0.22) k = lerpKey(B, Cc, Math.pow(1 - Math.max(0, prep.dt) / 0.22, 1.5));
      else k = lerpKey(stance, B, easeIO(prep.w));
      k.active = true; k.act = 0.55 + 0.45 * prep.w; return k;
    }
    if (prep && prep.w > 0) {
      // before contact: ready → take-back, then the forward swing lands on the contact pose as the ball arrives
      const [B, Cc] = strokeOf(prep.over && !OVER_KINDS.has(prep.kind) ? 'smash' : prep.kind || 'drive', prep.side);
      let k;
      if (prep.dt !== undefined && prep.dt < 0.16) k = lerpKey(B, Cc, Math.pow(1 - Math.max(0, prep.dt) / 0.16, 1.6));
      else k = lerpKey(R, B, easeIO(prep.w));
      k.active = prep.w > 0.3; k.act = smooth(0.1, 0.5, prep.w); return k;
    }
    const k = lerpKey(R, R, 0); k.active = false; k.act = 0; return k;
  }
  const _tA = new THREE.Vector3(), _tP = new THREE.Vector3(), _tO = new THREE.Vector3(), _tQ = new THREE.Vector3();
  const _S = new THREE.Vector3(), _E = new THREE.Vector3(), _H = new THREE.Vector3(), _d = new THREE.Vector3(), _pp = new THREE.Vector3(), _ET = new THREE.Vector3();
  // Two-bone IK: place the hand at target, bend the elbow toward the pole direction (world)
  function solveArm(upper, fore, hand, target, poleDir, w) {
    if (w <= 0.001) return;
    upper.getWorldPosition(_S); fore.getWorldPosition(_E); hand.getWorldPosition(_H);
    const L1 = _S.distanceTo(_E), L2 = _E.distanceTo(_H);
    _d.copy(target).sub(_S);
    let dist = _d.length();
    const maxR = (L1 + L2) * 0.995, minR = Math.abs(L1 - L2) + 0.02;
    dist = Math.min(maxR, Math.max(minR, dist));
    _d.normalize();
    const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    _pp.copy(poleDir).addScaledVector(_d, -poleDir.dot(_d));
    if (_pp.lengthSq() < 1e-6) _pp.set(0, -1, 0); _pp.normalize();
    _ET.copy(_S).addScaledVector(_d, a).addScaledVector(_pp, h);
    const T = _H.copy(_S).addScaledVector(_d, dist);
    aimBone(upper, fore, _v3.copy(_ET).sub(_S).normalize(), w);
    fore.getWorldPosition(_E);
    aimBone(fore, hand, _tQ.copy(T).sub(_E).normalize(), w);
  }

  // ---------- Right fist ----------
  // The rig has no finger bones (the hand is one open mitt), so the fingers are curled in the mesh itself:
  // every vertex past the knuckle line is wrapped around a cylinder — the racket handle — in hand-bone space.
  // The racket is then parented to the hand bone with its handle on that same cylinder axis.
  function handFrame(root) {
    let hand = null; root.traverse((o) => { if (o.isBone && /RightHand$/.test(o.name) && !hand) hand = o; });
    if (!hand) return null;
    const tip = hand.children.find((c) => c.isBone);
    let sk = null, mesh = null;
    root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton.bones.includes(hand) && !mesh) { mesh = o; sk = o.skeleton; } });
    if (!mesh) return null;
    const hi = sk.bones.indexOf(hand);
    const boneInv = sk.boneInverses[hi];
    const boneBind = boneInv.clone().invert();                    // hand bone in world-at-bind space
    const rq = new THREE.Quaternion(); boneBind.decompose(new THREE.Vector3(), rq, new THREE.Vector3());
    const inv = rq.clone().invert();
    const f = tip && tip.position.lengthSq() > 1e-8 ? tip.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const len = tip ? tip.position.length() : 0.18;
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(inv);
    const n = down.addScaledVector(f, -down.dot(f)).normalize();                                  // toward the palm
    const fw = new THREE.Vector3(0, 0, 1).applyQuaternion(inv);
    const t = fw.addScaledVector(f, -fw.dot(f)).addScaledVector(n, -fw.dot(n)).normalize();      // toward the thumb
    const kids = [hi]; sk.bones.forEach((bn, i) => { if (bn.parent === hand) kids.push(i); });
    return { hand, mesh, sk, hi, kids, boneInv, boneBind, f, n, t, len };
  }
  function curlFist(root) {
    const H = handFrame(root); if (!H) return;
    root.userData.fist = null;
    const meshes = []; root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton.bones.includes(H.hand)) meshes.push(o); });
    const P = new THREE.Vector3(), Q = new THREE.Vector3();
    // pass 1: hand-local coordinates (u along the fingers, v toward the palm, w toward the thumb) of hand vertices
    const recs = [];
    for (const m of meshes) {
      const g = m.geometry; if (g.userData.fisted) continue;
      const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      if (!si || !sw) continue;
      const hi = m.skeleton.bones.indexOf(H.hand);
      const kids = [hi]; m.skeleton.bones.forEach((bn, i) => { if (bn.parent === H.hand) kids.push(i); });
      const toLocal = new THREE.Matrix4().multiplyMatrices(m.skeleton.boneInverses[hi], m.bindMatrix);
      const toMesh = new THREE.Matrix4().multiplyMatrices(m.bindMatrixInverse, m.skeleton.boneInverses[hi].clone().invert());
      for (let i = 0; i < pos.count; i++) {
        let wh = 0;
        const ix = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], wx = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
        for (let k = 0; k < 4; k++) if (kids.includes(ix[k])) wh += wx[k];
        if (wh < 0.05) continue;
        P.fromBufferAttribute(pos, i).applyMatrix4(toLocal);
        recs.push({ m, i, wh, u: P.dot(H.f), v: P.dot(H.n), w: P.dot(H.t), toMesh, toLocal });
      }
    }
    const L = H.len;
    const dbg = root.userData.fistDbg = { meshes: meshes.length, recs: recs.length, L, uMax: 0, uMin: 0 };
    if (recs.length) { dbg.uMax = Math.max(...recs.map((r) => r.u)); dbg.uMin = Math.min(...recs.map((r) => r.u)); dbg.vR = [Math.min(...recs.map((r) => r.v)), Math.max(...recs.map((r) => r.v))]; dbg.wR = [Math.min(...recs.map((r) => r.w)), Math.max(...recs.map((r) => r.w))]; }
    if (recs.length < 20) return;
    const tips = recs.filter((r) => r.u > 0.88 * L && r.wh > 0.5);   // only the long fingers reach this far, not the thumb
    dbg.tips = tips.length;
    if (tips.length < 4) return;
    let wMin = 1e9, wMax = -1e9; for (const r of tips) { wMin = Math.min(wMin, r.w); wMax = Math.max(wMax, r.w); }
    // which side is the palm? the thumb sits on it. Thumb = hand vertices well out on the thumb side.
    const thumb = recs.filter((r) => r.w > wMax + 0.012 && r.wh > 0.5);
    const fing = recs.filter((r) => r.u > 0.55 * L && r.wh > 0.5);
    const avg = (a, k) => a.reduce((x, r) => x + r[k], 0) / Math.max(1, a.length);
    dbg.thumbN = thumb.length; dbg.thumbV = avg(thumb, 'v'); dbg.fingV = avg(fing, 'v'); dbg.thumbU = avg(thumb, 'u');
    if (thumb.length > 8 && dbg.thumbV < dbg.fingV) { H.n.negate(); for (const r of recs) r.v = -r.v; dbg.flipped = true; }
    // the palm plane: principal axes of the finger cross-section (v,w) — the mitt is usually rolled a bit
    const F = recs.filter((r) => r.u > 0.12 * L && r.u < 0.42 * L && r.wh > 0.5 && r.w > wMin - 0.01 && r.w < wMax + 0.01);  // the palm slab
    let mv = 0, mw = 0; for (const r of F) { mv += r.v; mw += r.w; } mv /= F.length; mw /= F.length;
    let cvv = 0, cww = 0, cvw = 0; for (const r of F) { const a = r.v - mv, b = r.w - mw; cvv += a * a; cww += b * b; cvw += a * b; }
    let phi = 0.5 * Math.atan2(2 * cvw, cww - cvv);                              // major axis angle from w toward v
    { const tr = cvv + cww, dt = cvv * cww - cvw * cvw, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - dt)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - dt));
      if (Math.sqrt(l1 / Math.max(1e-12, l2)) < 1.6) phi = 0; }                     // a cupped, roundish palm: keep the bind-pose axes
    const tN = H.t.clone().multiplyScalar(Math.cos(phi)).addScaledVector(H.n, Math.sin(phi)).normalize();
    const nN = H.n.clone().multiplyScalar(Math.cos(phi)).addScaledVector(H.t, -Math.sin(phi)).normalize();
    H.t.copy(tN); H.n.copy(nN);
    for (const r of recs) { const v = r.v, w = r.w; r.v = v * Math.cos(phi) - w * Math.sin(phi); r.w = w * Math.cos(phi) + v * Math.sin(phi); }
    dbg.phi = phi; { const tr = cvv + cww, dt = cvv * cww - cvw * cvw, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - dt)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - dt)); dbg.ecc = Math.sqrt(l1 / Math.max(1e-12, l2)); }
    const FF = recs.filter((r) => r.u > 0.74 * L && r.wh > 0.5);
    wMin = 1e9; wMax = -1e9; for (const r of tips) { wMin = Math.min(wMin, r.w); wMax = Math.max(wMax, r.w); }
    let vm = 0; for (const r of FF) vm += r.v; vm /= FF.length;
    let sd = 0; for (const r of FF) sd += (r.v - vm) * (r.v - vm); sd = Math.sqrt(sd / FF.length);
    const half = Math.min(0.016, Math.max(0.006, sd * 1.6));                     // finger half-thickness
    const k0 = FIST.knuckle * L;                                                 // knuckle line
    const R = FIST.handle + half;                                                // wrap radius at the finger midline
    const wc = (wMin + wMax) / 2;
    // pass 2: wrap the fingers (not the thumb) around the handle axis (parallel to w, through u=k0, v=vm+R)
    const N = new THREE.Vector3(), rot = new THREE.Quaternion();
    const nrmTo = new THREE.Matrix3(), nrmBack = new THREE.Matrix3();
    for (const r of recs) {
      const g = r.m.geometry, pos = g.attributes.position, nor = g.attributes.normal;
      if (r.u <= k0 || r.w < wMin - 0.03 || r.w > wMax + 0.012) continue;
      // fade out only toward the web of the thumb; the outside of the little finger curls with it whole (a faded
      // edge there stayed straight and stuck out of the fist like a thin spike)
      const edge = Math.min(1, Math.max(0, (wMax + 0.012 - r.w) / 0.012));
      const s0 = r.u - k0, d = r.v - vm;
      const th = Math.min(s0 / R, FIST.maxCurl);
      const rr = Math.max(0.004, R - d);
      const u2 = k0 + rr * Math.sin(th) + Math.max(0, s0 - th * R) * Math.cos(th);
      const v2 = vm + R - rr * Math.cos(th) + Math.max(0, s0 - th * R) * Math.sin(th);
      const a = (r.wh > 0.95 ? 1 : r.wh) * edge;
      const uu = r.u + (u2 - r.u) * a, vv = r.v + (v2 - r.v) * a;
      Q.copy(H.f).multiplyScalar(uu).addScaledVector(H.n, vv).addScaledVector(H.t, r.w).applyMatrix4(r.toMesh);
      pos.setXYZ(r.i, Q.x, Q.y, Q.z);
      if (nor) {
        // normals turn with the finger: rotation by th·a about +w (u → v)
        N.fromBufferAttribute(nor, r.i).transformDirection(r.toLocal);
        rot.setFromAxisAngle(H.t.clone().cross(H.f).dot(H.n) > 0 ? H.t : H.t.clone().negate(), th * a);
        // the axis sign is chosen so +u rotates toward +v
        N.applyQuaternion(rot).transformDirection(r.toMesh);
        nor.setXYZ(r.i, N.x, N.y, N.z);
      }
    }
    dbg.wMin = wMin; dbg.wMax = wMax; dbg.partial = recs.filter((r) => r.u > k0 && r.wh < 0.95).length; dbg.half = half; dbg.curled = recs.filter((r) => r.u > k0 && r.w >= wMin - 0.006 && r.w <= wMax + 0.006).length; dbg.k0 = k0; dbg.R = R; dbg.vm = vm;
    for (const m of meshes) { const g = m.geometry; g.attributes.position.needsUpdate = true; if (g.attributes.normal) g.attributes.normal.needsUpdate = true; g.computeBoundingSphere(); g.userData.fisted = true; }
    // the handle: axis ∥ w through (k0, vm + R) at the middle of the hand's width
    const centre = H.f.clone().multiplyScalar(k0).addScaledVector(H.n, vm + R).addScaledVector(H.t, wc);
    root.userData.fist = { centre, f: H.f.clone(), n: H.n.clone(), t: H.t.clone(), R, half };
  }
  const FIST = { knuckle: 0.5, handle: 0.0135, maxCurl: 4.0 };

  // Racket pose in hand-bone space: handle through the fist (axis ∥ thumb side, head out past the thumb, a slight
  // diagonal toward the fingers), face parallel to the palm.
  function gripFrame(srcRoot) {
    const F = srcRoot.userData.fist; if (!F) return null;
    const a = GRIP.tilt * Math.PI / 180;
    const ry = F.t.clone().multiplyScalar(Math.cos(a)).addScaledVector(F.f, Math.sin(a)).normalize();
    const rz = F.n.clone().addScaledVector(ry, -F.n.dot(ry)).normalize();
    const rx = new THREE.Vector3().crossVectors(ry, rz).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(rx, ry, rz));
    return { pos: F.centre.clone(), q };
  }
  const GRIP = { tilt: 12 };

  // ---- Retargeting: every clip is authored on one skeleton (the baked mocap on hero 1, the Meshy loops on their own
  // rig), but each hero's bind pose differs (shoulders, hips, height). Playing raw local rotations on another hero
  // bends the arms and sinks or lifts the feet. Instead each bone keeps the clip's WORLD rotation change from its
  // bind pose: W_t = W_s · inv(Bind_s) · Bind_t, then back to local; the hips' height scales with leg length.
  const boneKey = (n) => n.replace(/^mixamorig\d*[:_]?/, '');
  function restInfo(root) {
    root.updateMatrixWorld(true);
    const m = {}, order = [];
    root.traverse((o) => {
      if (!o.isBone) return;
      const k = boneKey(o.name);
      if (m[k]) return;
      // the bone's direction at bind (toward its main child): binds differ in pose (A-pose vs T-pose), not only in
      // proportions, so the retarget first lines each target bone up with the source bone
      const kids = o.children.filter((c) => c.isBone);
      const main = kids.find((c) => /Spine$/.test(c.name)) || kids.find((c) => /(Spine1|Spine2|Neck|Head|HeadTop_End|ForeArm|Hand|Middle\d?|Leg|Foot|ToeBase|Toe_End)$/.test(c.name) && !/UpLeg$/.test(c.name)) || kids[0];
      const wpos = o.getWorldPosition(new THREE.Vector3());
      const dir = main ? main.getWorldPosition(new THREE.Vector3()).sub(wpos).normalize() : null;
      m[k] = { q: o.quaternion.clone(), p: o.position.clone(), wq: o.getWorldQuaternion(new THREE.Quaternion()),
        parent: o.parent && o.parent.isBone ? boneKey(o.parent.name) : null, dir,
        pwq: o.parent ? o.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion(), node: o.name };
      order.push(k);
    });
    return { m, order };
  }
  const clipSrc = new WeakMap();   // clip → restInfo of the skeleton it was authored on
  const rtCache = new Map();       // hero → Map(clip → retargeted clip)
  function rtClip(hero, clip) {
    const S = clipSrc.get(clip), T = assets.rest && assets.rest[hero];
    if (!S || !T || S === T) return clip;
    let c = rtCache.get(hero); if (!c) rtCache.set(hero, (c = new Map()));
    let r = c.get(clip);
    if (!r) { try { r = retargetClip(clip, S, T); } catch (e) { console.warn('retarget', clip.name, e); r = clip; } c.set(clip, r); }
    return r;
  }
  function retargetClip(clip, S, T) {
    const qTr = {}, out = [];
    let times = null;
    for (const tr of clip.tracks) {
      const i = tr.name.lastIndexOf('.'), node = tr.name.slice(0, i), prop = tr.name.slice(i + 1), k = boneKey(node);
      if (prop === 'quaternion' && S.m[k] && T.m[k]) { qTr[k] = tr; if (!times || tr.times.length > times.length) times = tr.times; }
      else if (prop === 'position' && k === 'Hips' && S.m[k] && T.m[k]) {
        const s0 = S.m.Hips.p, t0 = T.m.Hips.p, ratio = t0.y / Math.max(1e-6, s0.y), v = tr.values.slice();
        for (let j = 0; j < v.length; j += 3) { v[j] = t0.x + (v[j] - s0.x) * ratio; v[j + 1] *= ratio; v[j + 2] = t0.z + (v[j + 2] - s0.z) * ratio; }
        out.push(new THREE.VectorKeyframeTrack(T.m.Hips.node + '.position', tr.times.slice(), v));
      } else if (T.m[k]) out.push(Object.assign(tr.clone(), { name: T.m[k].node + '.' + prop }));
    }
    if (!times) return clip;
    const N = times.length, keys = Object.keys(qTr), vals = {}, samp = {};
    for (const k of keys) {
      const tr = qTr[k];
      vals[k] = new Float32Array(N * 4);
      if (tr.times.length !== N) samp[k] = tr.createInterpolant(new Float32Array(4));
    }
    const Ws = {}, Wt = {}, L = new THREE.Quaternion(), tmp = new THREE.Quaternion();
    // per bone: W_t = W_s · corr, corr = inv(Bind_s) · R · Bind_t, R turning the target's bind direction onto the source's
    const corr = {};
    for (const k of keys) {
      const sb = S.m[k], tb = T.m[k], R = new THREE.Quaternion();
      if (sb.dir && tb.dir) R.setFromUnitVectors(tb.dir, sb.dir);
      corr[k] = sb.wq.clone().invert().multiply(R).multiply(tb.wq);
    }
    for (const k of S.order) Ws[k] = new THREE.Quaternion();
    for (const k of T.order) Wt[k] = new THREE.Quaternion();
    const prev = {};
    for (let f = 0; f < N; f++) {
      for (const k of S.order) {
        const b = S.m[k], tr = qTr[k];
        if (tr) { if (samp[k]) { const r = samp[k].evaluate(times[f]); L.set(r[0], r[1], r[2], r[3]); } else L.fromArray(tr.values, f * 4); L.normalize(); }
        else L.copy(b.q);
        Ws[k].copy(b.parent ? Ws[b.parent] : b.pwq).multiply(L);
      }
      for (const k of T.order) {
        const b = T.m[k], pw = b.parent ? Wt[b.parent] : b.pwq;
        if (qTr[k]) {
          Wt[k].copy(Ws[k]).multiply(corr[k]);
          tmp.copy(pw).invert().multiply(Wt[k]);
          if (prev[k] && prev[k].dot(tmp) < 0) tmp.set(-tmp.x, -tmp.y, -tmp.z, -tmp.w);
          (prev[k] || (prev[k] = new THREE.Quaternion())).copy(tmp);
          tmp.toArray(vals[k], f * 4);
        } else Wt[k].copy(pw).multiply(b.q);
      }
    }
    for (const k of keys) out.push(new THREE.QuaternionKeyframeTrack(T.m[k].node + '.quaternion', Array.from(times), vals[k]));
    return new THREE.AnimationClip(clip.name, clip.duration, out);
  }

  function makeRealPlayer(team, name, isMe, variant) {
    const src = assets.chars[variant % assets.chars.length];
    const model = SkeletonUtils.clone(src.scene);
    const g = new THREE.Group(); const body = new THREE.Group(); g.add(body); body.add(model);
    const bones = {};
    model.traverse((o) => { if (o.isBone) { const m = o.name.match(/(Hips|Spine1|Spine2|Spine|Neck|Head|RightArm|RightForeArm|RightHand|LeftArm|LeftForeArm|LeftHand|LeftUpLeg|LeftLeg|LeftFoot|RightUpLeg|RightLeg|RightFoot)$/); if (m && !bones[m[1]]) bones[m[1]] = o; } });
    const mixer = new THREE.AnimationMixer(model);
    const acts = {};
    for (const k of ['idle', 'walk', 'run', 'sprint']) {
      if (!assets.clips[k]) continue;
      const a = mixer.clipAction(rtClip(variant % assets.chars.length, assets.clips[k])); a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0); acts[k] = a;
      a.time = Math.random() * assets.clips[k].duration;
    }
    // paddle in the fist: a child of the hand bone, pivot at the middle of the handle
    const paddle = new THREE.Group();
    const pm = assets.paddle.clone(true);
    let bb = new THREE.Box3().setFromObject(pm);
    const sz = bb.getSize(new THREE.Vector3());
    if (sz.x < sz.z) { pm.rotation.y = Math.PI / 2; pm.updateMatrixWorld(true); bb = new THREE.Box3().setFromObject(pm); }  // face normal → local Z
    pm.position.set(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + (bb.max.y - bb.min.y) * 0.1), -(bb.min.z + bb.max.z) / 2);
    paddle.add(pm);
    const grip = bones.RightHand ? gripFrame(src.scene) : null;
    if (grip) { bones.RightHand.add(paddle); paddle.position.copy(grip.pos); paddle.quaternion.copy(grip.q); }
    else scene.add(paddle);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.6 }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012; g.add(shadow);
    let ring = null;
    if (isMe) {
      ring = new THREE.Mesh(G_.ring, new THREE.MeshBasicMaterial({ color: TEAM_COL[team], transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
    }
    const label = labelSprite(name, TEAM_CSS[team]); label.position.y = 2.15; g.add(label);
    scene.add(g);
    let finger = null; if (bones.RightHand) finger = bones.RightHand.children.find((c) => c.isBone) || null;
    let headUp = null;
    if (bones.Head) {
      model.traverse((o) => {
        if (headUp || !o.isSkinnedMesh) return;
        const i = o.skeleton.bones.indexOf(bones.Head); if (i < 0) return;
        const q = new THREE.Quaternion(); o.skeleton.boneInverses[i].clone().invert().decompose(new THREE.Vector3(), q, new THREE.Vector3());
        headUp = new THREE.Vector3(0, 1, 0).applyQuaternion(q.invert()).normalize();   // world-up at bind, in head space
      });
    }
    return { real: true, hero: variant % assets.chars.length, headUp, swoosh: makeSwoosh(), strokeActs: {}, strokeW: 0, strokeName: '', finger, g, body, model, bones, mixer, acts, paddle, ring, label, shadow, team, yaw: 0, w: { idle: 1, walk: 0, run: 0, sprint: 0 }, pose: newPose(), tmpA: newPose(), tmpB: newPose(), hop: 0 };
  }

  function strokeClipName(kind, side, over) {
    const has = (n) => !!assets.strokes[n];
    if (kind === 'vibora' && has('vi')) return 'vi';
    if ((kind === 'bandeja' || kind === 'vibora') && has('bd')) return 'bd';
    if (over || kind === 'smash' || kind === 'bandeja' || kind === 'vibora' || kind === 'por3') return has('oh') ? 'oh' : 'bd';
    if (kind === 'serve') return 'svp';   // procedural underhand serve (the mocap cut turned the body away and hid the racket behind the back)
    if (kind === 'slice') return 'sl';   // no mocap cut yet: the procedural high-to-low swing
    if (side < 0) return 'bh';
    if (kind === 'lob' && has('lb')) return 'lb';
    if (kind === 'volley' || kind === 'drop' || kind === 'chiquita') return 'vo';
    return 'fh';
  }
  // Which mocap stroke to show and at what clip time, so the clip's contact frame lands on the real contact.
  function strokePlan(st) {
    const sw = st.swing, prep = st.prep;
    if (sw && sw.t !== undefined && sw.t < 1.2) {
      const n = strokeClipName(sw.kind, sw.side, sw.over), S = assets.strokes[n];
      if (!S) return null;
      const t = S.contact + sw.t;
      const w = sw.t < 0.75 ? 1 : Math.max(0, 1 - (sw.t - 0.75) / 0.4);
      return { n, S, t, w };
    }
    if (prep && prep.w > 0 && prep.dt !== undefined) {
      const n = strokeClipName(prep.kind, prep.side, prep.over), S = assets.strokes[n];
      if (!S) return null;
      const lead = Math.min(S.contact, n === 'sv' ? 0.6 : 0.95);
      if (prep.dt > lead) return null;
      // blend in together with the preparation itself (never a step into the middle of the take-back)
      // the recorded take-back has to be on screen: the clip takes over early in the anticipation (by ~0.3 s before
      // contact), not only in the last instant when the racket is already coming forward
      return { n, S, t: S.contact - Math.max(0, prep.dt), w: Math.min(1, (lead - prep.dt) / 0.18) * smooth(0, 0.45, prep.w) };
    }
    return null;
  }
  const _fwd = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _hand = new THREE.Vector3(), _bodyQ = new THREE.Quaternion();
  const _upW = new THREE.Vector3(0, 1, 0);
  const _fl = new THREE.Vector3(), _fr = new THREE.Vector3(), _hw = new THREE.Vector3(), _knee = new THREE.Vector3();
  const _face = new THREE.Vector3(), _cpD = new THREE.Vector3(), _S2 = new THREE.Vector3(), _E2 = new THREE.Vector3(), _H2 = new THREE.Vector3(), _pole = new THREE.Vector3();
  const FACE_Y = 0.27;
  const _sR = new THREE.Vector3(), _sL = new THREE.Vector3(), _lat = new THREE.Vector3(), _chF = new THREE.Vector3(), _mid = new THREE.Vector3();
  const ARMS = (b) => [[b.RightArm, b.RightForeArm, b.RightHand, 1], [b.LeftArm, b.LeftForeArm, b.LeftHand, -1]];   // racket face centre along the handle axis (paddle local, m)
  const _leanAx = new THREE.Vector3(), _leanQ = new THREE.Quaternion(), _yawQ = new THREE.Quaternion(), _upAx = new THREE.Vector3(0, 1, 0);
  const _cx = new THREE.Vector3(), _cy = new THREE.Vector3(), _cz = new THREE.Vector3(), _pq = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
  function poseRealPlayer(pm, st, dt) {
    // every clip is bound once, up front, at zero weight: an action created mid-game snapshots the bones' current
    // (already animated) pose as its rest state, and the arms visibly jump on the first frame it plays
    if (!pm.clipsReady) {
      pm.clipsReady = true;
      for (const n in assets.strokes) if (!pm.strokeActs[n]) { const a = pm.strokeActs[n] = pm.mixer.clipAction(rtClip(pm.hero, assets.strokes[n].clip)); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); a.timeScale = 0; a.setEffectiveWeight(0); }
      pm.lacts = pm.lacts || {};
      for (const k in assets.loco) if (!pm.lacts[k]) { const a = pm.lacts[k] = pm.mixer.clipAction(rtClip(pm.hero, assets.loco[k].clip)); a.setLoop(THREE.LoopRepeat); a.play(); a.time = Math.random() * assets.loco[k].clip.duration; a.setEffectiveWeight(0); }
      if (assets.cele && !pm.celeAct) { const a = pm.celeAct = pm.mixer.clipAction(rtClip(pm.hero, assets.cele.clip)); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); a.timeScale = 0; a.setEffectiveWeight(0); }
    }
    const base = pm.team === 0 ? Math.PI : 0;
    const sp = st.speed || 0;
    // movement-relative facing: run where you go, backpedal when retreating, square up to hit
    let target = st.yaw || 0, back = false;
    const LC = assets.loco, hasLoco = !!(LC.shufR && LC.shufL && LC.back);
    // Retreating (a lob over the head): a few backpedal steps facing the net, but at real running speed the
    // player turns and runs to the glass like a real one, instead of moonwalking backwards at sprint pace.
    const a = st.mvx !== undefined && sp > 0.3 ? Math.atan2(st.mvx, st.mvz) : 0; // 0 = toward the net, ±π = away
    const goingBack = sp > 0.3 && Math.abs(a) > 1.9;
    if (!goingBack || sp < 2.3) pm.turnBack = false;
    else if (sp > 3.0 && !pm.turnBack) { pm.turnBack = true; pm.turnSign = Math.sign(a) || 1; }
    const turnRun = sp > 4.8 || !!pm.turnBack; // turn and run; otherwise stay square to the net
    if (pm.turnBack) target = pm.turnSign * Math.min(Math.PI - 0.12, Math.abs(a));
    else if (sp > 1.1 && st.mvx !== undefined && (!hasLoco || turnRun)) {
      if (goingBack) { back = true; target = a - Math.sign(a) * Math.PI; target = Math.max(-0.6, Math.min(0.6, target)); }
      else target = Math.max(-1.5, Math.min(1.5, a));
    }
    const prep = st.prep;
    const sw = st.swing;
    if (prep && prep.w > 0) target += (prep.over ? -0.45 : prep.side > 0 ? -0.9 : 0.9) * prep.w - target * prep.w * 0.6;
    if (sw && sw.p < 1) target *= 0.3;
    const plan = strokePlan(st);
    pm.sws = pm.sws || {};
    let wsum = 0;
    for (const n in assets.strokes) {
      const tw = plan && plan.n === n ? plan.w : 0;
      pm.sws[n] = (pm.sws[n] || 0) + (tw - (pm.sws[n] || 0)) * damp((tw > (pm.sws[n] || 0) ? 10 : 7), dt);
      wsum += pm.sws[n];
    }
    pm.strokeW = Math.min(1, wsum);
    target *= 1 - pm.strokeW;
    let d = target - pm.yaw; pm.yaw += d * damp(9, dt);
    pm.g.position.set(st.x, 0, st.z);
    // lean into acceleration (start, stop, cut) from the ankles; eased off while striking
    if (dt > 1e-4) {
      const vx = pm.px === undefined ? 0 : (st.x - pm.px) / dt, vz = pm.px === undefined ? 0 : (st.z - pm.pz) / dt;
      const okV = Math.abs(vx) < 12 && Math.abs(vz) < 12;
      if (okV && pm.pvx !== undefined) {
        const ax = (vx - pm.pvx) / dt, az = (vz - pm.pvz) / dt, k = damp(6, dt);
        pm.ax = (pm.ax || 0) + (Math.max(-25, Math.min(25, ax)) - (pm.ax || 0)) * k;
        pm.az = (pm.az || 0) + (Math.max(-25, Math.min(25, az)) - (pm.az || 0)) * k;
      }
      if (okV) { pm.pvx = vx; pm.pvz = vz; }
      pm.px = st.x; pm.pz = st.z;
    }
    {
      const sp2 = Math.hypot(pm.pvx || 0, pm.pvz || 0);
      // tilt vector (world xz): toward the acceleration, plus a little into the direction of a fast run
      let lx = (pm.ax || 0) * 0.006 + (sp2 > 0.5 ? (pm.pvx / sp2) * Math.min(0.05, sp2 * 0.01) : 0);
      let lz = (pm.az || 0) * 0.006 + (sp2 > 0.5 ? (pm.pvz / sp2) * Math.min(0.05, sp2 * 0.01) : 0);
      const lm = Math.hypot(lx, lz), cap = 0.11 * (1 - (pm.strokeW || 0) * 0.7) * (1 - (pm.celeW || 0));
      if (lm > cap) { lx *= cap / lm; lz *= cap / lm; }
      pm.lx = (pm.lx || 0) + (lx - (pm.lx || 0)) * damp(5, dt);
      pm.lz = (pm.lz || 0) + (lz - (pm.lz || 0)) * damp(5, dt);
      const ang = Math.hypot(pm.lx, pm.lz);
      _leanAx.set(pm.lz, 0, -pm.lx); if (ang > 1e-4) _leanAx.normalize(); else _leanAx.set(1, 0, 0);
      _leanQ.setFromAxisAngle(_leanAx, ang);
      _yawQ.setFromAxisAngle(_upAx, base + pm.yaw);
      pm.body.quaternion.copy(_leanQ).multiply(_yawQ);
    }
    // locomotion blend: idle / walk / run / sprint (Meshy) + mocap ready, shuffle L/R, backpedal
    const W = pm._W || (pm._W = {}), LW = pm._LW || (pm._LW = {});   // reused every frame (no garbage)
    W.idle = 1 - smooth(0.25, 1.3, sp); W.walk = tri(sp, 0.4, 1.5, 2.8); W.run = tri(sp, 2.0, 3.6, 5.2); W.sprint = smooth(4.0, 5.6, sp);
    for (const k in LW) LW[k] = 0;
    if (hasLoco && !turnRun) {
      const mv = smooth(0.25, 1.1, sp), inv = 1 / Math.max(sp, 1e-3);
      const fw = Math.max(0, st.mvz || 0) * inv, bw = Math.max(0, -(st.mvz || 0)) * inv;
      const lf = Math.max(0, st.mvx || 0) * inv, rt = Math.max(0, -(st.mvx || 0)) * inv;
      const ready = LC.ready ? 1 - mv : 0;
      W.idle *= LC.ready ? 0 : 1;
      W.walk *= fw; W.run *= fw; W.sprint *= fw;
      LW.ready = ready + (LC.ready ? 0 : 0);
      LW.shufL = mv * lf; LW.shufR = mv * rt; LW.back = mv * bw;
      if (!LC.ready) W.idle = 1 - mv;
      // forward at jogging pace with no Meshy weight left (very slow forward step): use walk
      if (fw > 0 && W.walk + W.run + W.sprint < 0.05) W.walk = mv * fw;
    }
    let sum = 0; for (const k in W) sum += W[k]; for (const k in LW) sum += LW[k];
    sum = Math.max(sum, 1e-3);
    const dir = back ? -1 : 1;
    for (const k in pm.acts) {
      const a = pm.acts[k];
      pm.w[k] += ((W[k] || 0) / sum - pm.w[k]) * damp(10, dt);
      const ewk = pm.w[k] * (1 - pm.strokeW) * (1 - (pm.celeW || 0));
      a.enabled = ewk > 1e-4;   // a clip at zero weight is not evaluated at all (it stays bound: no pop when it returns)
      a.setEffectiveWeight(ewk);
      a.timeScale = k === 'idle' ? 1 : dir * Math.max(0.6, sp / (k === 'walk' ? 1.4 : k === 'run' ? 3.6 : 5.6));
    }
    // celebration clip after a won point
    const celeOn = !!assets.cele && (st.mood || 0) > 0.05;
    if (celeOn && !pm.celeOn) pm.celeT = 0;
    pm.celeOn = celeOn;
    if (celeOn) pm.celeT += dt;
    pm.celeW = (pm.celeW || 0) + ((celeOn ? 1 : 0) - (pm.celeW || 0)) * damp(6, dt);
    if (assets.cele && (pm.celeAct || pm.celeW > 0.001)) {
      let a = pm.celeAct;
      if (!a) { a = pm.celeAct = pm.mixer.clipAction(rtClip(pm.hero, assets.cele.clip)); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); }
      a.timeScale = 0; a.enabled = pm.celeW > 1e-4; a.time = Math.min(assets.cele.clip.duration - 0.01, pm.celeT || 0); a.setEffectiveWeight(pm.celeW);
    }
    const keepW = (1 - pm.strokeW) * (1 - (pm.celeW || 0));
    pm.lw = pm.lw || {}; pm.lacts = pm.lacts || {};
    let mocapLocoW = 0;
    for (const k in LC) {
      const tw = (LW[k] || 0) / sum;
      pm.lw[k] = (pm.lw[k] || 0) + (tw - (pm.lw[k] || 0)) * damp(10, dt);
      let a = pm.lacts[k];
      if (!a && pm.lw[k] < 0.001) continue;
      if (!a) { a = pm.lacts[k] = pm.mixer.clipAction(rtClip(pm.hero, LC[k].clip)); a.setLoop(THREE.LoopRepeat); a.play(); a.time = Math.random() * LC[k].clip.duration; }
      const sp0 = LC[k].speed || 0;
      a.timeScale = (LC[k].reverse ? -1 : 1) * (k === 'ready' ? 0.75 : Math.max(0.6, Math.min(k === 'back' ? 1.9 : 3.2, sp / Math.max(0.4, sp0))));
      a.enabled = pm.lw[k] * keepW > 1e-4;
      a.setEffectiveWeight(pm.lw[k] * keepW);
      mocapLocoW += pm.lw[k];
    }
    pm.mocapLocoW = Math.min(1, mocapLocoW) * keepW;
    // mocap stroke layer: each clip scrubbed so its contact frame meets the real contact
    pm.stT = pm.stT || {};
    for (const n in assets.strokes) {
      let a = pm.strokeActs[n];
      const w = pm.sws[n] || 0;
      if (!a && w < 0.001) continue;
      if (!a) { a = pm.strokeActs[n] = pm.mixer.clipAction(rtClip(pm.hero, assets.strokes[n].clip)); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play(); }
      a.timeScale = 0; a.enabled = w > 1e-4;
      if (plan && plan.n === n) pm.stT[n] = plan.t; else if (pm.stT[n] !== undefined) pm.stT[n] += dt;
      if (pm.stT[n] !== undefined) a.time = Math.min(assets.strokes[n].clip.duration - 0.01, Math.max(0, pm.stT[n]));
      a.setEffectiveWeight(w);
    }
    // undo last frame's crouch (hips + leg IK) before the clips play: bones no clip rewrites must not accumulate it
    if (pm.legSaved && pm.bones.Hips) { pm.bones.Hips.position.copy(pm.hipsPre); for (let i = 0; i < pm.legBones.length; i++) pm.legBones[i].quaternion.copy(pm.legPre[i]); pm.legSaved = false; }
    pm.mixer.update(dt);
    // smash hop
    let hopT = 0;
    if (sw && sw.p < 1 && sw.over) hopT = Math.sin(Math.min(1, sw.p * 1.25) * Math.PI) * 0.28 * (1 - pm.strokeW);
    if (st.split > 0 && st.split < 1) hopT += Math.sin(st.split * Math.PI) * 0.05;
    if (st.mood > 0 && !assets.cele) hopT += Math.abs(Math.sin(performance.now() / 160)) * 0.12 * st.mood;
    pm.body.position.y = hopT;
    // step into the ball: ramp toward the real contact point on the take-back, ease back after the hit
    let rx = 0, rz = 0;
    if (sw && sw.reach) { const k = smooth(0.4, 0, sw.t); rx = sw.reach[0] * k; rz = sw.reach[1] * k; }
    else if (prep && prep.reach) { const k = smooth(0, 1, prep.w); rx = prep.reach[0] * k; rz = prep.reach[1] * k; }
    pm.reachX = (pm.reachX || 0) + (rx - (pm.reachX || 0)) * damp(18, dt);
    pm.reachZ = (pm.reachZ || 0) + (rz - (pm.reachZ || 0)) * damp(18, dt);
    pm.body.position.x = pm.reachX; pm.body.position.z = pm.reachZ;
    pm.model.updateMatrixWorld(true);

    // ---- knees: get down to a low ball (hips drop, two-bone leg IK keeps both feet planted) ----
    {
      let cr = 0;
      const lowK = (h) => (h === undefined ? 0 : clamp01((0.85 - h) / 0.55));
      if (sw && sw.p < 1 && !sw.over) cr = lowK(sw.h) * (sw.p < 0.5 ? 1 : 1 - (sw.p - 0.5) / 0.5);
      else if (prep && prep.w > 0 && !prep.over) cr = lowK(prep.h) * prep.w;
      if (prep && prep.kind === 'serve') cr = Math.max(cr, 0.35 * prep.w);
      cr = Math.max(cr, (st.split > 0 && st.split < 1 ? Math.sin(st.split * Math.PI) * 0.25 : 0)); // split-step landing
      pm.crouch = (pm.crouch || 0) + (cr * 0.16 - (pm.crouch || 0)) * damp(10, dt);
      const bb = pm.bones;
      if (pm.crouch > 0.004 && bb.Hips && bb.LeftUpLeg && bb.LeftLeg && bb.LeftFoot && bb.RightUpLeg && bb.RightLeg && bb.RightFoot) {
        if (!pm.legBones) { pm.legBones = [bb.LeftUpLeg, bb.LeftLeg, bb.LeftFoot, bb.RightUpLeg, bb.RightLeg, bb.RightFoot]; pm.legPre = pm.legBones.map(() => new THREE.Quaternion()); pm.hipsPre = new THREE.Vector3(); }
        pm.hipsPre.copy(bb.Hips.position); for (let i = 0; i < pm.legBones.length; i++) pm.legPre[i].copy(pm.legBones[i].quaternion); pm.legSaved = true;
        bb.LeftFoot.getWorldPosition(_fl); bb.RightFoot.getWorldPosition(_fr);
        bb.Hips.getWorldPosition(_hw); _hw.y -= pm.crouch;
        bb.Hips.parent.worldToLocal(_hw); bb.Hips.position.copy(_hw); bb.Hips.updateMatrixWorld(true);
        pm.body.getWorldQuaternion(_bodyQ); _knee.set(0, 0, 1).applyQuaternion(_bodyQ);
        solveArm(bb.LeftUpLeg, bb.LeftLeg, bb.LeftFoot, _fl, _knee, 1);
        solveArm(bb.RightUpLeg, bb.RightLeg, bb.RightFoot, _fr, _knee, 1);
        pm.model.updateMatrixWorld(true);
      }
    }

    // ---- arms: two-bone IK along a stroke path (hand position + racket direction, body frame) ----
    const b = pm.bones;
    if (!b.RightArm || !b.RightForeArm || !b.RightHand) return;
    const K = strokeKeys(sw, prep, st.mood || 0);
    const runK = Math.min(1, sp / 5);
    // procedural arm weight flows between the clip-driven pose and the stroke path (never a 0 → 1 step)
    const wBase = (0.85 - runK * 0.35) * (1 - (pm.mocapLocoW || 0));
    const wArm = (wBase + (1 - wBase) * (K.act || 0)) * (1 - pm.strokeW) * (1 - (pm.celeW || 0));
    // torso coil: shoulders turn back on the take-back and unwind through contact
    if (b.Spine) twistBone(b.Spine, K.tw * 0.45 * wArm);
    if (b.Spine2 || b.Spine1) twistBone(b.Spine2 || b.Spine1, K.tw * 0.55 * wArm);
    const toWorld = (v, out) => pm.body.localToWorld(out.set(-v.x, v.z, v.y)); // (R,F,U) → world
    solveArm(b.RightArm, b.RightForeArm, b.RightHand, toWorld(K.hand, _tA), toWorld(K.pole, _tP).sub(pm.body.getWorldPosition(_tO)), wArm);
    if (b.LeftArm && b.LeftForeArm && b.LeftHand)
      solveArm(b.LeftArm, b.LeftForeArm, b.LeftHand, toWorld(K.lhand, _tA), toWorld(_tQ.set(-0.6, -0.4, -0.7), _tP).sub(pm.body.getWorldPosition(_tO)), wArm * 0.9);
    // head follows the ball
    if (st.ball && (b.Neck || b.Head)) {
      pm.body.getWorldQuaternion(_bodyQ); _fwd.set(0, 0, 1).applyQuaternion(_bodyQ); _fwd.y = 0; _fwd.normalize();
      _v1.set(st.ball[0] - st.x, 0, st.ball[2] - st.z);
      if (_v1.lengthSq() > 0.04) { _v1.normalize(); const ang = Math.atan2(_fwd.x * _v1.z - _fwd.z * _v1.x, _fwd.dot(_v1)); twistBone(b.Neck || b.Head, -Math.max(-1.1, Math.min(1.1, ang)) * (st.mood < 0 ? 0 : 0.7)); }
    }
    // keep the head level: mocap clips and the body lean tip it; a player holds the head upright and turns it
    if (b.Head && pm.headUp) {
      const w = (st.mood > 0.05 ? 0.35 : 0.85) * (1 - (pm.celeW || 0) * 0.6);
      b.Head.getWorldQuaternion(_q2);
      _v3.copy(pm.headUp).applyQuaternion(_q2);                 // the head's own "up" in world space
      _q1.setFromUnitVectors(_v3, _upW);
      _qi.identity().slerp(_q1, w);
      _q1.copy(_qi).multiply(_q2);
      b.Head.parent.getWorldQuaternion(_q3).invert();
      b.Head.quaternion.copy(_q3.multiply(_q1));
      b.Head.updateMatrixWorld(true);
    }
    // racket lives in the fist; on procedural strokes the wrist turns it along the stroke's racket line
    pm.body.getWorldQuaternion(_bodyQ);
    if (wArm > 0.01 && pm.paddle.parent === b.RightHand) {
      _y.set(-K.rd.x, K.rd.z, K.rd.y).normalize().applyQuaternion(_bodyQ);          // desired handle → head
      // A hand holds the handle across the palm: the racket can't just continue the forearm (that is a wrist bent
      // back 90°+) nor point back along it. Keep the racket line within a natural cone around "across the arm".
      if (b.RightForeArm) {
        b.RightHand.getWorldPosition(_v1); b.RightForeArm.getWorldPosition(_v2); _v2.subVectors(_v1, _v2).normalize();
        const fd = _y.dot(_v2), lim = Math.max(-0.35, Math.min(0.42, fd));
        if (lim !== fd) {
          _v1.copy(_y).addScaledVector(_v2, -fd);
          if (_v1.lengthSq() < 1e-6) _v1.set(0, 0, 1).applyQuaternion(_bodyQ).addScaledVector(_v2, -_v2.z);
          _v1.normalize();
          _y.copy(_v1).multiplyScalar(Math.sqrt(1 - lim * lim)).addScaledVector(_v2, lim).normalize();
        }
      }
      _fwd.set(0, 0, 1).applyQuaternion(_bodyQ);
      _z.copy(_fwd).addScaledVector(_y, -_fwd.dot(_y));
      if (_z.lengthSq() < 1e-4) _z.set(0, 1, 0).addScaledVector(_y, -_y.y);
      _z.normalize();
      pm.paddle.getWorldQuaternion(_pq);
      _cy.set(0, 1, 0).applyQuaternion(_pq); _cz.set(0, 0, 1).applyQuaternion(_pq);
      if (_cz.dot(_z) < 0) _z.negate();                                                // the face has two sides: take the nearer
      _x.crossVectors(_y, _z).normalize(); _cx.crossVectors(_cy, _cz).normalize();
      _qa.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
      _qb.setFromRotationMatrix(_m.makeBasis(_cx, _cy, _cz)).invert();
      _qa.multiply(_qb);                                                               // world delta: current → desired
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_qa.w)));
      const k = wArm * Math.min(1, 1.9 / Math.max(ang, 1e-3));                       // wrist + forearm roll limit
      _qb.identity().slerp(_qa, k);
      b.RightHand.getWorldQuaternion(_pq); _pq.premultiply(_qb);
      b.RightHand.parent.getWorldQuaternion(_qa).invert();
      b.RightHand.quaternion.copy(_qa.multiply(_pq));
      b.RightHand.updateMatrixWorld(true);
    }
    // ---- the racket meets the ball: around contact the arm is pulled (two-bone IK on top of the clip) so the
    // face centre lands on the real contact point — mocap swings are recorded at one height and one stance ----
    let contactW = 0;
    {
      let cw = 0, cx = 0, cy = 0, cz = 0;
      if (sw && sw.cp && sw.t !== undefined && sw.t < 0.16) { cw = 1 - smooth(0.03, 0.16, sw.t); [cx, cy, cz] = sw.cp; }
      else if (prep && prep.w > 0 && prep.cp && prep.dt !== undefined && prep.dt < 0.22) { cw = 1 - smooth(0, 0.22, prep.dt); [cx, cy, cz] = prep.cp; }   // reach for where the ball WILL be met, never for the ball still in flight
      contactW = cw;
      if (cw > 0.01 && pm.paddle.parent === b.RightHand) {
        // tip the racket toward the ball (a low ball: the head drops to it), within what the wrist allows
        const isServe = (sw && sw.kind === 'serve') || (prep && prep.kind === 'serve');
        if (!isServe) {
        b.RightHand.getWorldPosition(_H2); b.RightForeArm.getWorldPosition(_E2);
        _cpD.set(cx - _H2.x, cy - _H2.y, cz - _H2.z).normalize();
        _E2.subVectors(_H2, _E2).normalize();
        const fd = _cpD.dot(_E2), lim = Math.max(-0.35, Math.min(0.42, fd));
        if (lim !== fd) { _S2.copy(_cpD).addScaledVector(_E2, -fd); if (_S2.lengthSq() > 1e-6) { _S2.normalize(); _cpD.copy(_S2).multiplyScalar(Math.sqrt(1 - lim * lim)).addScaledVector(_E2, lim).normalize(); } }
        pm.paddle.getWorldQuaternion(_pq); _face.set(0, 1, 0).applyQuaternion(_pq);
        _qa.setFromUnitVectors(_face, _cpD); _qb.identity().slerp(_qa, cw * 0.6);
        b.RightHand.getWorldQuaternion(_pq); _pq.premultiply(_qb);
        b.RightHand.parent.getWorldQuaternion(_qa).invert(); b.RightHand.quaternion.copy(_qa.multiply(_pq)); b.RightHand.updateMatrixWorld(true);
        }
        for (let it = 0; it < 2; it++) {
          pm.paddle.updateMatrixWorld(true);
          _face.set(0, FACE_Y, 0); pm.paddle.localToWorld(_face);
          _cpD.set(cx - _face.x, cy - _face.y, cz - _face.z);
          const m = _cpD.length(); if (m < 0.01) break;
          if (m > 0.6) _cpD.multiplyScalar(0.6 / m);
          b.RightArm.getWorldPosition(_S2); b.RightForeArm.getWorldPosition(_E2); b.RightHand.getWorldPosition(_H2);
          _pole.copy(_E2).sub(_tA.copy(_S2).add(_H2).multiplyScalar(0.5));       // keep the elbow bending the way it does now
          _H2.add(_cpD);
          solveArm(b.RightArm, b.RightForeArm, b.RightHand, _H2, _pole, cw);
        }
      }
    }
    // ---- anatomy guard: a hand may swing back only beside its own shoulder (the natural depth of a take-back);
    // it never passes behind the back or behind the spine. Measured in the chest's own frame (from the shoulders,
    // so it turns with the torso coil); a pose that breaks it is pulled forward by IK, elbow bending as before. ----
    if (b.LeftArm && b.LeftForeArm && b.LeftHand) {
      b.RightArm.getWorldPosition(_sR); b.LeftArm.getWorldPosition(_sL);
      _lat.subVectors(_sR, _sL); _lat.y = 0;
      const lw = _lat.length();
      if (lw > 1e-4) {
        _lat.divideScalar(lw);
        _chF.crossVectors(_lat, _upW);
        pm.body.getWorldQuaternion(_bodyQ); _fwd.set(0, 0, 1).applyQuaternion(_bodyQ);
        if (_chF.dot(_fwd) < 0) _chF.negate();
        _mid.addVectors(_sR, _sL).multiplyScalar(0.5);
        const runRelax = 0.14 * Math.min(1, sp / 5);
        // stroke envelope (racket arm, ground strokes): padel swings are compact — the recorded tennis loop that
        // lifts the racket behind the head on the take-back and wraps it over the head on the finish is kept
        // under the shoulder line; volleys and touch shots stay in front of the chest
        // (the swing state lives on after the hit while the recorded finish plays out: keep the envelope until it blends away)
        const inSwing = !!(sw && sw.t !== undefined && sw.t < 1.15);
        const ek = inSwing ? sw.kind : prep && prep.w > 0 ? prep.kind : null;
        const ew = inSwing ? 1 - smooth(0.8, 1.15, sw.t) : prep && prep.w > 0 ? Math.min(1, prep.w * 1.8) : 0;
        const ewR = ew * (1 - contactW);   // around contact the ball wins: the racket arm goes where the ball is
        const tb = inSwing ? 1 - smooth(0, 0.15, sw.t) : 1;          // take-back → finish limits flow over 0.15 s
        const takeBack = tb > 0.5;
        const overK = ek === 'smash' || ek === 'bandeja' || ek === 'vibora' || ek === 'por3' || (sw && sw.over) || (prep && prep.over);
        const touch = ek === 'volley' || ek === 'drop' || ek === 'chiquita';
        for (const [up, fo, ha, sgn] of (pm.arms || (pm.arms = ARMS(b)))) {
          ha.getWorldPosition(_H2); _cpD.subVectors(_H2, _mid);
          const x = _cpD.dot(_lat) * sgn, f = _cpD.dot(_chF);
          // allowed depth: in front of the chest across the body, down to ~0.24 m behind it beside the shoulder
          const deep = sgn > 0 ? -0.18 : ek ? -0.1 : -0.18;   // the free arm balances out to the side during a stroke, not back
          let fmin = x >= 0.3 ? deep : x > 0.05 ? 0.12 + (deep - 0.12) * (x - 0.05) / 0.25 : x > -0.25 ? 0.12 : 0.12 - 0.17 * Math.min(1, (-0.25 - x) / 0.15);
          fmin -= runRelax;
          let dy = 0;
          // the free arm balances at or below shoulder height on ground strokes (overheads point it at the ball)
          if (sgn < 0 && ek && !overK && ew > 0.01) { const maxL = _sL.y + 0.08; if (_H2.y > maxL) dy = (maxL - _H2.y) * ew; }
          if (sgn > 0 && ek && ek !== 'serve' && !overK && ew > 0.01) {
            if (touch) fmin = Math.max(fmin, 0.08 * ewR + fmin * (1 - ewR));
            // take-back at chest height (volleys and touch shots shorter still), the finish just under the shoulder
            const maxY = _sR.y + (ek === 'slice' ? 0.22 : lerp(touch ? -0.08 : -0.04, touch ? -0.2 : -0.12, tb));
            if (_H2.y > maxY) dy = (maxY - _H2.y) * ewR;
          }
          const df = f < fmin - 0.004 ? (fmin - f) * (sgn > 0 ? 1 - contactW : 1) : 0;   // at contact the racket hand goes to the ball
          if (df > 0 || dy < -0.004) {
            fo.getWorldPosition(_E2); up.getWorldPosition(_S2);
            _pole.copy(_E2).sub(_tA.copy(_S2).add(_H2).multiplyScalar(0.5));
            _H2.addScaledVector(_chF, df); _H2.y += dy;
            solveArm(up, fo, ha, _H2, _pole, 1);
          }
        }
        // the free arm on forehands and overheads. The recorded tennis arm, cut down to the shoulder line above,
        // stuck straight out sideways like a wing. A player points it at the ball on the take-back (forward on a
        // forehand, up at the ball on an overhead) and pulls it in to the body as the racket comes through, which
        // also turns the shoulders. Backhands keep the recorded one: there it balances back, as it should.
        const fside = inSwing ? sw.side : prep ? prep.side : 1;
        if (ek && ek !== 'serve' && ew > 0.01 && (overK || fside > 0) && b.LeftArm && b.LeftForeArm && b.LeftHand) {
          const pull = inSwing ? smooth(-0.02, overK ? 0.22 : 0.3, sw.t) : 0;
          if (overK) { _tQ.set(-0.14, 0.4, 1.9).lerp(_tO.set(-0.3, 0.22, 1.06), pull); _pole.set(0.75, -0.55, 0.1); }
          else { _tQ.set(-0.04, 0.48, 1.26).lerp(_tO.set(-0.3, 0.2, 1.1), pull); _pole.set(0.6, -0.62, -0.15); }
          pm.body.localToWorld(_tA.set(-_tQ.x, _tQ.z, _tQ.y));
          pm.body.getWorldQuaternion(_bodyQ); _pole.applyQuaternion(_bodyQ);   // elbow down and out to the left (body frame: x = left, y = up, z = forward)
          solveArm(b.LeftArm, b.LeftForeArm, b.LeftHand, _tA, _pole, ew * 0.85);
        }
        // racket angle on ground strokes: held at an angle, never stood straight up behind or over the head
        if (ek && ek !== 'serve' && !overK && ew > 0.01 && pm.paddle.parent === b.RightHand) {
          pm.paddle.getWorldQuaternion(_pq); _face.set(0, 1, 0).applyQuaternion(_pq);
          const maxEl = lerp(0.8, 0.6, tb);                      // ~35° on the take-back, ~45° on the finish
          const el = Math.asin(Math.max(-1, Math.min(1, _face.y)));
          if (el > maxEl) {
            _cpD.set(_face.x, 0, _face.z);
            if (_cpD.lengthSq() < 1e-6) _cpD.copy(_chF).negate();
            _cpD.normalize().multiplyScalar(Math.cos(maxEl)); _cpD.y = Math.sin(maxEl);
            _qa.setFromUnitVectors(_face, _cpD); _qb.identity().slerp(_qa, ewR);
            b.RightHand.getWorldQuaternion(_pq); _pq.premultiply(_qb);
            b.RightHand.parent.getWorldQuaternion(_qa).invert(); b.RightHand.quaternion.copy(_qa.multiply(_pq)); b.RightHand.updateMatrixWorld(true);
          }
        }
      }
    }
    pm.paddle.getWorldPosition(_hand); pm.paddle.getWorldQuaternion(_pq);
    _y.set(0, 1, 0).applyQuaternion(_pq);
    _v1.copy(_hand).addScaledVector(_y, 0.16); _v2.copy(_hand).addScaledVector(_y, 0.44);
    updateSwoosh(pm.swoosh, _v1, _v2, !!(sw && sw.p < 0.45 && sw.p > 0));
    if (pm.ring) pm.ring.material.opacity = 0.6 + Math.sin(performance.now() / 260) * 0.3;
  }

  // ---------- Ball: felt + seam, real spin, no glow ----------
  const BALL_R = 0.075;
  const feltTex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#cfe63a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? `rgba(255,255,200,${Math.random() * 0.18})` : `rgba(90,110,0,${Math.random() * 0.16})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.strokeStyle = 'rgba(250,250,240,0.95)'; g.lineWidth = 9; g.lineCap = 'round';
    for (const ph of [0, Math.PI]) { g.beginPath(); for (let x = 0; x <= w; x += 4) { const u = (x / w) * Math.PI * 2; const y = h / 2 + Math.sin(2 * u + ph) * h * 0.27; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 28, 18), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.95, metalness: 0, envMapIntensity: 0.4 }));
  ball.castShadow = true;
  // ballG carries squash & stretch (its local Y is the deformation axis); the ball inside spins freely
  const ballG = new THREE.Group(); ballG.add(ball); scene.add(ballG);
  let sqT = 1, sqAmp = 0; const sqAxis = new THREE.Vector3(0, 1, 0), _sqTmp = new THREE.Vector3(), _q = new THREE.Quaternion();
  function ballImpact(n, speed) {
    sqAxis.set(n[0], n[1], n[2]); if (sqAxis.lengthSq() < 1e-6) sqAxis.set(0, 1, 0); sqAxis.normalize();
    sqT = 0; sqAmp = Math.min(0.42, Math.max(0.1, (speed || 8) / 45));
  }
  // bounce marks: the felt leaves a faint scuff on the turf that fades after a couple of seconds
  const marks = [];
  const markTex = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(235,245,255,0.95)'); gr.addColorStop(0.55, 'rgba(235,245,255,0.45)'); gr.addColorStop(1, 'rgba(235,245,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.3), new THREE.MeshBasicMaterial({ map: markTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); marks.push({ m, t: 9 });
  }
  let markNext = 0;
  function bounceMark(p, vx, vz, speed) {
    const k = marks[markNext]; markNext = (markNext + 1) % marks.length;
    k.m.position.set(p[0], 0.014, p[2]); k.m.rotation.z = Math.atan2(vx || 0, vz || 1);
    const len = 1 + Math.min(1.2, (speed || 6) / 14); k.m.scale.set(1, len, 1);
    k.t = 0; k.m.visible = true;
  }
  function updateMarks(dt) {
    for (const k of marks) { if (!k.m.visible) continue; k.t += dt; k.m.material.opacity = 0.42 * Math.max(0, 1 - k.t / 2.6); if (k.t > 2.6) k.m.visible = false; }
  }
  const ballShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  ballShadow.rotation.x = -Math.PI / 2; ballShadow.position.y = 0.015; scene.add(ballShadow);
  // trail: a faint motion streak on fast balls; flames only on FUEGO shots
  const TRAIL = 22;
  const trailPos = []; const trail = [];
  for (let i = 0; i < TRAIL; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, depthWrite: false }));
    sp.visible = false; scene.add(sp); trail.push(sp);
  }
  const cFire1 = new THREE.Color(0xffd23f), cFire2 = new THREE.Color(0xff2d8a), cTmp = new THREE.Color();
  // FUEGO flame: two camera-facing tapered ribbons following the ball (a wide flame and a hot core), colour-graded
  // white-hot → amber → ember red → gone, gently flickering. Restrained intensity: only the core touches the bloom.
  const FR = 26;
  function makeRibbon(n) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 2 * 4), 4));
    const idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false }));
    m.frustumCulled = false; m.visible = false; scene.add(m);
    return m;
  }
  const flameOuter = makeRibbon(FR), flameCore = makeRibbon(FR), streakRib = makeRibbon(FR);
  streakRib.material.blending = THREE.NormalBlending;
  flameOuter.material.blending = THREE.NormalBlending;   // keeps its colour on the bright turf; only the core glows
  const fireHist = [];   // recent ball positions with timestamps, for a length-limited flame
  const _fa = new THREE.Vector3(), _fb = new THREE.Vector3(), _fs = new THREE.Vector3(), _fc = new THREE.Vector3();
  // colour ramp along the flame (u: 0 at the ball → 1 at the tail): [r,g,b,alpha]
  const rampOuter = [[1.0, 0.8, 0.38, 0.88], [1.0, 0.46, 0.08, 0.72], [0.86, 0.3, 0.05, 0.34], [0.5, 0.16, 0.03, 0.0]];
  const rampCore = [[1.6, 1.45, 1.15, 0.9], [1.3, 0.85, 0.35, 0.55], [0.9, 0.35, 0.1, 0.0], [0.9, 0.35, 0.1, 0.0]];
  const rampStreak = [[0.95, 1.0, 0.8, 0.32], [0.9, 0.95, 0.8, 0.16], [0.9, 0.95, 0.85, 0.05], [0.9, 0.95, 0.85, 0.0]];
  function ramp(R, u, out) {
    const f = Math.min(0.999, Math.max(0, u)) * (R.length - 1), i = Math.floor(f), k = f - i;
    for (let c = 0; c < 4; c++) out[c] = R[i][c] + (R[i + 1][c] - R[i][c]) * k;
    return out;
  }
  const _rc = [0, 0, 0, 0];
  function updateFlame(p, on, t, streak = 0) {
    if (!on && streak <= 0.02) { flameOuter.visible = flameCore.visible = streakRib.visible = false; fireHist.length = 0; return; }
    fireHist.unshift([p[0], p[1], p[2], t]);
    while (fireHist.length > 4 && t - fireHist[fireHist.length - 1][3] > 0.32) fireHist.pop();   // ~0.3 s of flight (≥ 4 points even at low fps)
    if (fireHist.length < 3) { flameOuter.visible = flameCore.visible = streakRib.visible = false; return; }
    flameOuter.visible = flameCore.visible = on; streakRib.visible = !on;
    camera.getWorldPosition(_fc);
    const pts = fireHist, n = pts.length;
    const layers = on ? [[flameOuter, 0.17, rampOuter, 1], [flameCore, 0.06, rampCore, 0.5]] : [[streakRib, 0.028 * Math.min(1, streak + 0.3), rampStreak, 0.45]];
    for (const [mesh, W, R, len] of layers) {
      const pos = mesh.geometry.attributes.position.array, col = mesh.geometry.attributes.color.array;
      for (let i = 0; i < FR; i++) {
        const u = i / (FR - 1);
        // sample the history at fraction u of its length (by index), clamped to the core's shorter length
        const f = Math.min(n - 1, u * len * (n - 1)), j = Math.floor(f), k = f - j, a = pts[j], b = pts[Math.min(n - 1, j + 1)];
        _fa.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
        const jj = Math.min(n - 1, j + 1), jp = Math.max(0, j - 1);
        _fb.set(pts[jp][0] - pts[jj][0], pts[jp][1] - pts[jj][1], pts[jp][2] - pts[jj][2]);
        if (_fb.lengthSq() < 1e-8) _fb.set(0, 0, 1);
        _fs.copy(_fc).sub(_fa).cross(_fb).normalize();
        const flick = 1 + Math.sin(t * 31 + i * 1.7) * 0.07 + Math.sin(t * 17 + i * 0.9) * 0.05;
        const w = W * Math.pow(1 - u, 0.9) * (0.55 + 0.45 * Math.min(1, u * 6)) * flick;   // narrow at the ball, fullest just behind it, tapering out
        pos[i * 6] = _fa.x + _fs.x * w; pos[i * 6 + 1] = _fa.y + _fs.y * w; pos[i * 6 + 2] = _fa.z + _fs.z * w;
        pos[i * 6 + 3] = _fa.x - _fs.x * w; pos[i * 6 + 4] = _fa.y - _fs.y * w; pos[i * 6 + 5] = _fa.z - _fs.z * w;
        ramp(R, u, _rc);
        for (const o of [0, 4]) { col[i * 8 + o] = _rc[0]; col[i * 8 + o + 1] = _rc[1]; col[i * 8 + o + 2] = _rc[2]; col[i * 8 + o + 3] = _rc[3]; }
      }
      mesh.geometry.attributes.position.needsUpdate = true; mesh.geometry.attributes.color.needsUpdate = true;
    }
  }
  let lastBz = 0, lastBx = 0, lastBy = 0, lastBT = 0, ballSpeed = 0;
  const _spinAx = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _vel = new THREE.Vector3();
  function setBall(p, visible, mode, spin) {
    if (visible && (lastBz > 0) !== (p[2] > 0) && Math.abs(p[2] - lastBz) < 3 && Math.abs(p[0]) < 5 && p[1] < C.NET_H + 0.16 && p[1] > C.NET_H - 0.02) netGraze(p[0], p[2] - lastBz);
    const now = performance.now() / 1000, dt = Math.max(1e-3, now - lastBT);
    _vel.set(p[0] - lastBx, p[1] - lastBy, p[2] - lastBz);
    const dist = _vel.length();
    if (dist < 2) ballSpeed += (dist / dt - ballSpeed) * 0.5;
    lastBz = p[2]; lastBx = p[0]; lastBy = p[1]; lastBT = now;
    ball.visible = true; ballShadow.visible = visible;
    if (!visible) { trailPos.length = 0; trail.forEach((s) => (s.visible = false)); ballG.visible = false; updateFlame(p, false, now); return; }
    ballG.visible = true;
    ballG.position.set(p[0], p[1], p[2]);
    // squash on impact, stretch along the flight when it's fast
    let axis = null, def = 0;
    if (sqT < 1) { sqT = Math.min(1, sqT + dt / 0.11); def = -sqAmp * Math.sin(Math.min(1, sqT * 2.2) * Math.PI) * (1 - sqT * 0.6); axis = sqAxis; }
    else if (ballSpeed > 14 && dist > 1e-4 && dist < 2) { def = Math.min(0.22, (ballSpeed - 14) / 90); axis = _sqTmp.copy(_vel).normalize(); }
    if (axis) { ballG.quaternion.copy(_q.setFromUnitVectors(_up, axis)); ballG.scale.set(1 - def * 0.45, 1 + def, 1 - def * 0.45); }
    else { ballG.scale.set(1, 1, 1); }
    if (dist > 1e-4 && dist < 2) {
      _spinAx.crossVectors(_up, _vel);
      if (_spinAx.lengthSq() > 1e-8) {
        _spinAx.normalize();
        const onFloor = p[1] < BALL_R + 0.02;
        const w = Array.isArray(spin) ? Math.hypot(spin[0], spin[1], spin[2]) : 0;
        if (onFloor || w < 5) ball.rotateOnWorldAxis(_spinAx, dist / BALL_R);   // rolling
        else {
          // the real spin vector from the physics; real rates (30+ rev/s) would strobe, so show ~1/8 speed
          _spinAx.set(spin[0] / w, spin[1] / w, spin[2] / w);
          ball.rotateOnWorldAxis(_spinAx, Math.min(0.6, w * dt * 0.13));
        }
      }
    }
    ballShadow.position.set(p[0], 0.015, p[2]);
    const hgt = Math.max(0, p[1]);
    const sc = 0.4 + hgt * 0.2; ballShadow.scale.set(sc, sc, 1);
    ballShadow.material.opacity = Math.max(0.12, 0.65 - hgt * 0.14);
    trailPos.unshift([p[0], p[1], p[2]]); if (trailPos.length > TRAIL) trailPos.length = TRAIL;
    const fireOn = mode === 'fire' || mode === 'por3';
    const streak = Math.min(1, Math.max(0, (ballSpeed - 16) / 14));
    updateFlame(p, fireOn, now, streak);
    ball.material.emissive.setRGB(fireOn ? 0.35 : 0, fireOn ? 0.12 : 0, 0);
    trail.forEach((sp) => (sp.visible = false));
  }

  // ---------- Racket swoosh: the swept area between throat and tip during a stroke ----------
  function makeSwoosh() {
    const N = 16;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 2 * 3), col = new Float32Array(N * 2 * 4), idx = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.visible = false; scene.add(m);
    return { m, N, pts: [] };
  }
  function updateSwoosh(sw, a, b, active) {
    if (active) { sw.pts.unshift([a.x, a.y, a.z, b.x, b.y, b.z]); if (sw.pts.length > sw.N) sw.pts.length = sw.N; }
    else if (sw.pts.length) sw.pts.pop();
    if (sw.pts.length < 2) { sw.m.visible = false; return; }
    sw.m.visible = true;
    const pos = sw.m.geometry.attributes.position.array, col = sw.m.geometry.attributes.color.array;
    for (let i = 0; i < sw.N; i++) {
      const q = sw.pts[Math.min(i, sw.pts.length - 1)];
      pos.set([q[0], q[1], q[2]], i * 6); pos.set([q[3], q[4], q[5]], i * 6 + 3);
      const al = i < sw.pts.length ? 0.32 * (1 - i / sw.pts.length) : 0;
      col.set([1, 1, 1, al * 0.25], i * 8); col.set([1, 1, 1, al], i * 8 + 4);
    }
    sw.m.geometry.attributes.position.needsUpdate = true; sw.m.geometry.attributes.color.needsUpdate = true;
    sw.m.geometry.computeBoundingSphere();
  }

  // ---------- Particles ----------
  const PN = 400;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3);
  const pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN), pMax = new Float32Array(PN), pBase = new Float32Array(PN * 3);
  for (let i = 0; i < PN; i++) pPos[i * 3 + 1] = -100;
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.14, map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  points.frustumCulled = false; scene.add(points);
  let pNext = 0;
  function sparks(p, color, n = 16, speed = 4, up = 1.5, glow = false) {
    const c = new THREE.Color(color); const gm = glow ? 3 : 0.55;
    for (let k = 0; k < n; k++) {
      const i = pNext; pNext = (pNext + 1) % PN;
      pPos[i * 3] = p[0]; pPos[i * 3 + 1] = p[1]; pPos[i * 3 + 2] = p[2];
      const a = Math.random() * Math.PI * 2, r = Math.random() * speed;
      pVel[i * 3] = Math.cos(a) * r; pVel[i * 3 + 1] = Math.random() * speed * 0.6 + up; pVel[i * 3 + 2] = Math.sin(a) * r;
      pMax[i] = pLife[i] = 0.35 + Math.random() * 0.5;
      pBase[i * 3] = c.r * gm; pBase[i * 3 + 1] = c.g * gm; pBase[i * 3 + 2] = c.b * gm;
    }
  }
  let pWas = true;
  function updateParticles(dt) {
    let any = false;
    for (let i = 0; i < PN; i++) {
      if (pLife[i] <= 0) continue;
      any = true;
      pLife[i] -= dt;
      if (pLife[i] <= 0) { pPos[i * 3 + 1] = -100; continue; }
      pVel[i * 3 + 1] -= 9 * dt;
      pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      if (pPos[i * 3 + 1] < 0.02) { pPos[i * 3 + 1] = 0.02; pVel[i * 3 + 1] *= -0.3; }
      const k = pLife[i] / pMax[i];
      pCol[i * 3] = pBase[i * 3] * k; pCol[i * 3 + 1] = pBase[i * 3 + 1] * k; pCol[i * 3 + 2] = pBase[i * 3 + 2] * k;
    }
    if (!any && !pWas) return;   // nothing alive: no upload of 400 points every frame
    pWas = any;
    pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
  }

  // ---------- Ripples & markers ----------
  const ripples = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.2, 48), new THREE.MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    m.visible = false; scene.add(m); ripples.push({ m, t: 1, size: 1 });
  }
  let rNext = 0;
  function ripple(p, n, color = 0x7fe9ff, size = 1) {
    const r = ripples[rNext]; rNext = (rNext + 1) % ripples.length;
    r.m.position.set(p[0] + n[0] * 0.03, p[1], p[2] + n[2] * 0.03);
    r.m.lookAt(p[0] + n[0], p[1] + n[1], p[2] + n[2]);
    r.m.material.color.set(color); r.t = 0; r.size = size; r.m.visible = true;
  }
  const flatRing = (color) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.46, 56), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); return m;
  };
  const landing = flatRing(0xffffff);
  const aimRing = flatRing(0xffffff);
  const spreadDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }));
  spreadDisc.rotation.x = -Math.PI / 2; spreadDisc.visible = false; scene.add(spreadDisc);
  function setAim(p, color, spread, risky) {
    spreadDisc.visible = !!(p && spread);
    if (p && spread) { spreadDisc.position.set(p[0], 0.019, p[1]); spreadDisc.scale.set(spread, spread, 1); spreadDisc.material.color.set(risky ? 0xff3b5c : color); spreadDisc.material.opacity = risky ? 0.26 : 0.14; }
    if (!p) { aimRing.visible = false; return; }
    aimRing.visible = true; aimRing.position.set(p[0], 0.022, p[1]);
    const k = 0.9 + Math.sin(performance.now() / 90) * 0.08; aimRing.scale.set(k * 1.3, k * 1.3, k * 1.3);
    aimRing.material.color.set(color); aimRing.material.opacity = 0.75; aimRing.material.blending = THREE.NormalBlending;
  }
  const timing = flatRing(0xffffff);
  const goldC = new THREE.Color(0xffd23f), whiteC = new THREE.Color(0xdfe8ff);
  // the service box the serve must land in: a soft pulsing panel on the turf while it's our serve
  const svBox = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x22d3ff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  svBox.rotation.x = -Math.PI / 2; svBox.position.y = 0.013; svBox.visible = false; scene.add(svBox);
  const svEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, toneMapped: false }));
  svBox.add(svEdge);
  function setServeBox(bx, zs, color) {
    if (bx === null) { svBox.visible = false; return; }
    svBox.visible = true; svBox.material.color.setHex(color);
    svBox.scale.set(C.W - 0.1, C.SERVICE - 0.1, 1);
    svBox.position.set(bx * C.W / 2, 0.013, zs * C.SERVICE / 2);
    const pulse = Math.sin(performance.now() / 320);
    svBox.material.opacity = 0.2 + 0.07 * pulse;
    svEdge.material.color.setHex(color); svEdge.material.opacity = 0.65 + 0.25 * pulse;
  }
  function setLanding(p, color) {
    if (!p) { landing.visible = false; return; }
    landing.visible = true; landing.position.set(p[0], 0.02, p[2]);
    const s = 0.75 + Math.sin(performance.now() / 120) * 0.12; landing.scale.set(s, s, s);
    landing.material.color.set(color || 0xffffff); landing.material.opacity = 0.4;
  }
  function setTiming(p, r, gold) {
    if (!p) { timing.visible = false; return; }
    timing.visible = true; timing.position.set(p[0], 0.025, p[1]);
    timing.scale.setScalar(r / 0.41);
    timing.material.color.copy(gold ? goldC : whiteC);
    timing.material.opacity = gold ? 0.85 : 0.3;
  }

  // ---------- Post-processing ----------
  const size = new THREE.Vector2();
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 1.6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------- Camera (broadcast, follows own player) ----------
  let viewTeam = 0, shakeAmp = 0, punch = 0, follow = 0, followZ = 8, followB = 0;
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpV = new THREE.Vector3();
  let camReady = false;
  // adaptive resolution: the render scale follows the measured frame rate
  let prMax = 2, prScale = 1, fpsEma = 60, fpsT = 0;
  const CAMW = { fov: 6, dy: -0.3, dz: -1.0, lz: 0.6 };   // wide-landscape camera trim (see camTargets / resize)
  function applyQuality() {
    const dpr = window.devicePixelRatio || 1;
    prMax = quality === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1.25);
    renderer.setPixelRatio(Math.max(0.75, prMax * prScale));
    const sh = quality !== 'low';
    if (renderer.shadowMap.enabled !== sh) {
      renderer.shadowMap.enabled = sh;
      // three.js only re-reads this when a material recompiles: without it shadows stayed off (or kept being sampled)
      scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
    }
    sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    // post-processing (MSAA target + bloom) costs over half the frame: only on «Максимум»; «Баланс»/«Эконом» render directly
    bloom.enabled = quality === 'high';
    resize();
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    renderer.getDrawingBufferSize(size);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    bloom.resolution.set(size.x / 4, size.y / 4);
    camera.aspect = w / h;
    // wide phone landscape: a narrower vertical angle and a lower aim fill the width with the court instead of sky
    const wide = clamp01((camera.aspect - 1.5) / 0.7);
    camera.fov = camera.aspect < 1 ? 62 : 48 - wide * CAMW.fov;
    camera.updateProjectionMatrix();
  }
  function camTargets(out, look) {
    const s = teamSign(viewTeam), portrait = camera.aspect < 1;
    const fx = Math.max(-4, Math.min(4, follow * 0.7 + followB * 0.3));
    const depthK = clamp01((s * followZ - 1) / 9); // 0 near net .. 1 at back wall
    if (portrait) {
      out.set(fx * 0.62, 6.0 - (1 - depthK) * 0.6, s * (15.0 - (1 - depthK) * 2.0));
      look.set(fx * 0.5, 0.7, -s * 1.4);
    } else {
      const wide = clamp01((camera.aspect - 1.5) / 0.7);
      out.set(fx * 0.35, 5.6 - wide * CAMW.dy, s * (16.5 - (1 - depthK) * 1.5 - wide * CAMW.dz));
      look.set(fx * 0.25, 0.6, s * (-1.2 + wide * CAMW.lz));
    }
    // out in the run-off beside the court: the camera swings out with the player so they stay in the picture
    // (a portrait screen is narrow, so it follows them almost all the way)
    const outK = clamp01((Math.abs(follow) - 5.2) / 2.5);
    if (outK > 0) {
      out.x += (follow * (portrait ? 0.78 : 0.5) - out.x) * outK;
      look.x += (follow * (portrait ? 0.9 : 0.62) - look.x) * outK;
    }
  }
  function setView(team) { viewTeam = team; camReady = false; const s = teamSign(team); ends[s].visible = false; ends[-s].visible = true; }
  function setFollow(x, z, bx = x) { follow = x; followZ = z; followB = bx; }
  window.addEventListener('resize', resize);
  // phones report the new size late after a rotation: re-measure a few times as it settles
  const settle = () => { resize(); setTimeout(resize, 120); setTimeout(resize, 400); };
  window.addEventListener('orientationchange', settle);
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', settle);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  applyQuality();

  function shake(a) { shakeAmp = Math.max(shakeAmp, a); }
  function zoomPunch(a) { punch = Math.max(punch, a); }
  function setQuality(q) { quality = q; applyQuality(); }

  let ftEma = 1 / 60;
  function adaptResolution(dt) {
    if (dt <= 0) return;
    // a lone long frame (notification banner, GC, app switch) says nothing about our own load: skip it, so the
    // picture does not get blurrier after every interruption and the buffers are not rebuilt (itself a hitch)
    if (dt > 0.034 && dt > ftEma * 2.2) return;
    ftEma += (dt - ftEma) * 0.05;
    fpsEma += (1 / Math.max(dt, 1e-3) - fpsEma) * 0.05;
    fpsT += dt;
    if (fpsT < 2.5) return;
    let next = prScale;
    if (fpsEma < 42 && prScale > 0.55) next = Math.max(0.55, prScale - 0.15);
    else if (fpsEma > 57 && prScale < 1) next = Math.min(1, prScale + 0.1);
    if (next !== prScale) { prScale = next; renderer.setPixelRatio(Math.max(0.75, prMax * prScale)); resize(); fpsT = 0; }
    else fpsT = 1.5;
  }

  // cinematic camera: match intro fly-over
  let introT = -1, introDur = 0, dbgCam = null;
  function debugCam(pos, look) { dbgCam = pos ? [new THREE.Vector3(...pos), new THREE.Vector3(...look)] : null; }
  function intro(dur) { introT = 0; introDur = dur; }
  function skipIntro() { if (introT >= 0 && introT < introDur) introT = introDur; }
  // First match without a hitch: build one of each player model behind the loading screen and draw it once with
  // the full pipeline (skinning, shadows, bloom), so shaders are compiled and textures uploaded before play starts.
  function prewarm() {
    if (!assets.ok) return 0;
    const t0 = performance.now(), tmp = [];
    for (let v = 0; v < assets.chars.length; v++) {
      const pm = makeRealPlayer(v % 2, ' ', v === 0, v);
      poseRealPlayer(pm, { x: -3 + v * 2, z: v % 2 ? -6 : 6, yaw: 0, speed: 0, mvx: 0, mvz: 0, swing: null, prep: null, split: 2, mood: 0, ball: [0, 1, 0] }, 0.016);
      tmp.push(pm);
    }
    setBall([0, 1, 0], true, '', null);
    try { renderer.compile(scene, camera); } catch (e) { /* older drivers */ }
    render(0.016);
    tmp.forEach(removePlayer);
    setBall([0, 0, 0], false);
    return performance.now() - t0;
  }
  function cinematic(dt, out, look) {
    if (introT >= 0) {
      introT += dt;
      const k = Math.min(1, introT / introDur), a = (1 - k) * Math.PI * 1.1 + 0.15;
      const s = teamSign(viewTeam);
      const final = new THREE.Vector3(), fLook = new THREE.Vector3(); camTargets(final, fLook);
      out.set(Math.sin(a) * 18 * (1 - k * 0.3), 9 - k * 2.5, s * Math.cos(a) * 18 * (1 - k * 0.3));
      out.lerp(final, k * k);
      look.set(0, 0.5, 0).lerp(fLook, k * k);
      if (k >= 1) introT = -1;
      return true;
    }
    return false;
  }

  let adOff = 0;
  const lookS = new THREE.Vector3();
  function render(dt, realDt = dt) {
    adaptResolution(realDt);   // the real frame time, not the slowed hit-stop time
    updateParticles(dt);
    netUpdate(Math.min(dt, 0.05));
    fenceUpdate(Math.min(dt, 0.05));
    updateMarks(dt);
    for (const r of ripples) {
      if (!r.m.visible) continue;
      r.t += dt / 0.5;
      if (r.t >= 1) { r.m.visible = false; continue; }
      const sc = (1 + r.t * 5) * r.size; r.m.scale.set(sc, sc, sc); r.m.material.opacity = (1 - r.t) * 0.4;
    }
    adOff += dt * 0.04; boards.forEach((t) => (t.offset.x = adOff)); ribbonTex.offset.x -= dt * 0.02;
    const cine = dbgCam ? (tmpV.copy(dbgCam[0]), camLook.copy(dbgCam[1]), true) : cinematic(dt, tmpV, camLook);
    if (!cine) camTargets(tmpV, camLook);
    if (!camReady || cine) { camPos.copy(tmpV); lookS.copy(camLook); camReady = true; }
    else { camPos.lerp(tmpV, damp(3.5, dt)); lookS.lerp(camLook, damp(6, dt)); camLook.copy(lookS); }   // no jerk when the ball turns
    shakeAmp *= Math.exp(-dt * 9); punch *= Math.exp(-dt * 6);
    camera.position.copy(camPos);
    if (punch > 0.001) camera.position.lerp(camLook, punch * 0.1);
    if (shakeAmp > 0.002 && dt > 0) camera.position.add(_shk.set((Math.random() - 0.5) * shakeAmp, (Math.random() - 0.5) * shakeAmp, (Math.random() - 0.5) * shakeAmp * 0.5));
    camera.lookAt(camLook);
    if (bloom.enabled) composer.render(dt); else renderer.render(scene, camera);
  }

  // debug: measure the GPU cost of the frame under different settings (gl.finish makes the timing honest)
  function bench(n = 6) {
    const gl = renderer.getContext(), px = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    render(0); sync();
    let tot = 0;
    for (let i = 0; i < n; i++) { const t = performance.now(); render(0.016); sync(); tot += performance.now() - t; }
    return tot / n;
  }
  function knob(o) {
    if (o.samples !== undefined) { rt.samples = o.samples; rt.dispose(); }
    if (o.bloom !== undefined) bloom.enabled = o.bloom;
    if (o.soft !== undefined) { renderer.shadowMap.type = o.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap; scene.traverse((m) => { if (m.material) [].concat(m.material).forEach((x) => (x.needsUpdate = true)); }); }
    if (o.shadows !== undefined) renderer.shadowMap.enabled = o.shadows;
    if (o.pr !== undefined) { renderer.setPixelRatio(o.pr); resize(); }
  }
  // world position of a player's left palm (where the server holds the ball), or null for the simple model
  const _lh = new THREE.Vector3(), _lf = new THREE.Vector3();
  function leftPalm(pm, out) {   // out: [x, y, z]
    const h = pm && pm.bones && pm.bones.LeftHand; if (!h) return null;
    h.getWorldPosition(_lh);
    const f = h.children.find((c) => c.isBone);   // toward the fingers: the palm centre
    if (f) { f.getWorldPosition(_lf); _lh.lerp(_lf, 0.55); }
    out[0] = _lh.x; out[1] = _lh.y - 0.035; out[2] = _lh.z;
    return out;
  }
  // ---------- Racket designs: the art is painted on both faces as a pair of thin decals ----------
  const rkTex = new Map();
  function racketTexture(r) {
    if (rkTex.has(r.id)) return rkTex.get(r.id);
    const w = 256, h = Math.round(w * (FACE.y1 - FACE.y0) / (FACE.x1 - FACE.x0));
    const t = canvasTex(w, h, (g) => paintFace(g, w, h, r));
    t.anisotropy = 4;
    rkTex.set(r.id, t);
    return t;
  }
  const rkGeo = new THREE.PlaneGeometry(FACE.x1 - FACE.x0, FACE.y1 - FACE.y0).translate((FACE.x0 + FACE.x1) / 2, (FACE.y0 + FACE.y1) / 2, 0);
  function setRacket(pm, r) {
    if (!pm || !pm.paddle || !r) return;
    pm.rkId = r.id;
    if (!pm.real) return;
    if (!pm.rkDecals) {
      // a touch of self-light from the art itself: the face reads in any light, like gloss paint under floodlights
      const mat = new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.35, roughness: 0.38, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.42, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const front = new THREE.Mesh(rkGeo, mat); front.position.z = -0.0716; front.rotation.y = Math.PI;
      const back = new THREE.Mesh(rkGeo, mat); back.position.z = -0.0184;
      pm.paddle.add(front, back);
      pm.rkDecals = { mat, front, back };
    }
    pm.rkDecals.mat.map = pm.rkDecals.mat.emissiveMap = racketTexture(r); pm.rkDecals.mat.needsUpdate = true;
  }
  return { setRacket, leftPalm, setServeBox, CAMW, resize, renderer, scene, camera, debugCam, bench, knob, prewarm, skipIntro, loadAssets, netHit, fenceHit, setAim, ballImpact, bounceMark, intro, fps: () => fpsEma, makePlayer, removePlayer, posePlayer, setBall, sparks, ripple, setLanding, setTiming, setView, setFollow, shake, zoomPunch, render, setQuality, resize };
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function tri(x, a, b, c) { return x <= a || x >= c ? 0 : x < b ? (x - a) / (b - a) : (c - x) / (c - b); }
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
// exponential smoothing factor: the same feel at any frame rate and no snap on a long frame
function damp(k, dt) { return 1 - Math.exp(-k * dt); }
function lerp(a, b, t) { return a + (b - a) * t; }
function easeIO(t) { t = Math.min(1, Math.max(0, t)); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
function ease(t) { return 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3); }
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
