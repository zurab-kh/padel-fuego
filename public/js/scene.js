import {loadComplexions,prepareAthlete} from './engine/athletes.js';
import {wristGear} from './engine/wrist.js';
import {createBodyController} from './engine/body.js';
import {createSwing} from './engine/impact.js';
import {mountPaddle,curlFist} from './engine/grip.js';
import {fitShoes,createStance} from './engine/footwork.js';
import { variantStyle, rosterHero } from './engine/stride.js';
import { accessory, dress } from './engine/roster.js';
import { makeMotion } from './engine/dynamics.js';
import { openDisplay } from './engine/native/display.js';
import { frameWidth, windRibbons, CourtFrame } from './engine/court-read.js';
import { FrameBudget } from './engine/budget.js';
import { createTrail } from './engine/trail.js';
// PADEL FUEGO — Fuego scene: arena, court, players, ball, effects, broadcast camera.
import * as Fuego from './engine/core/index.js';
import { courtLight } from './engine/irradiance.js';
import { addTurf, courtGlass } from './engine/surfaces.js';
import { canvasTex } from './engine/textures.js';
import { buildArena } from './engine/arena.js';
import { courtFx, SURFACE_IDS } from './engine/court-fx.js';
import { courtSettings } from './engine/conditions.js';
import { FuegoGLB } from './engine/core/index.js';
import { cloneRig } from './engine/core/index.js';
import { mergeGeometries } from './engine/core/index.js';
import { C, COURT, teamSign, netH as tapeAt } from './physics.js';
import { paintFace, FACE } from './rackets.js';

export const TEAM_COL = [0xff7a1a, 0x22d3ff];
const TEAM_CSS = ['#FF7A1A', '#22D3FF'];

const radialTex = (inner, outer) => canvasTex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

export async function openScene(canvas,opts={}) {
  const request = new URLSearchParams(location.search).get('renderer') ?? 'auto';
  const display = await openDisplay(canvas,request);
  return createScene(canvas,{...opts,display});
}

export function createScene(canvas, opts = {}) {
  const display = opts.display;
  let quality = opts.quality || 'high';
  if(!display) throw Error("Fuego requires WebGPU or WebGL2");
  const scene = new Fuego.Scene();
  const wind=windRibbons(scene);
  scene.background = new Fuego.Color(0x03050d);
  scene.fog = new Fuego.FogExp2(0x060a1c, 0.016);
  const camera = new Fuego.PerspectiveCamera(55, 1, 0.1, 300);
  const arena = buildArena(scene);
  const fx=courtFx(scene);
  let conditions=courtSettings(null);

  const glowTex = radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
  const shadowTex = radialTex('rgba(0,0,0,0.7)', 'rgba(0,0,0,0)');

  // ---------- Arena backdrop ----------
  const texLoader = new Fuego.TextureLoader();
  const backdrop = new Fuego.Mesh(
    new Fuego.CylinderGeometry(42, 42, 38, 96, 4, true),
    new Fuego.MeshBasicMaterial({ color: 0x8a93b8, side: Fuego.BackSide, fog: false }),
  );
  // Continue the top of the panorama above the portrait camera frustum.
  const skyUV=backdrop.geometry.attributes.uv;
  for(let i=0;i<skyUV.count;i++){
    const v=skyUV.getY(i);
    skyUV.setY(i,v<=0.5?v*1.89:0.945+(v-0.5)*0.108);
  }
  backdrop.material.userData.fuego=6;
  backdrop.position.y = 20.9;
  backdrop.rotation.y = Math.PI*0.25;
  scene.add(backdrop);
  let currentCity=-1;
  const skies={}, lighting=[];
  function setVenue(city=0) {
    if(![0,1,2,3].includes(city))city=0;
    if(currentCity===city)return;
    currentCity=city;scene.userData.venue=city;
    const filename=['miami','dubai','barcelona','barcelona'][city];
    const sky=skies[filename]??(skies[filename]=texLoader.load('assets/tour/'+filename+'.webp'));
    sky.colorSpace=Fuego.SRGBColorSpace;
    sky.wrapS=Fuego.RepeatWrapping;
    sky.repeat.set(4,1);
    scene.userData.skyline=sky;
    scene.userData.indirect=lighting[city]??=courtLight(city);
    turf.venue(city);
    backdrop.material.map=sky;
    // Keep the horizon just above the roof rather than at the camera's
    // eye line. The four panoramas contain different amounts of water.
    backdrop.position.y=[20.9,19.5,17.8,20.9][city];
    backdrop.material.color.setScalar([.68,.92,.78,.8][city]);
    arena.venue(city);
    fx.surface(SURFACE_IDS[conditions.surface],city);
    ground.material.color.setHex([0x301c27,0x070b1c,0x355868,0x33231b][city]);
  }
  function cheer(strength=1){scene.userData.cheer=strength;}
  // Dark arena floor + stands front wall
  const ground = new Fuego.Mesh(new Fuego.CircleGeometry(34, 64), new Fuego.MeshStandardMaterial({ color: 0x070b1c, roughness: 0.9 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.03; ground.receiveShadow = true; scene.add(ground);

  // ---------- Court ----------
  const court = new Fuego.Group(); scene.add(court);
  const turf = addTurf(court);
  const frameMat = new Fuego.MeshStandardMaterial({ color: 0x151b2e, roughness: 0.35, metalness: 0.85 });
  // ---- Enclosure built from the same layout the physics uses (FIP stepped variant) ----
  const glassMat2 = courtGlass();
  // Shared between the merged side/back panes. A world-space impulse
  // distorts only the reflected light near the actual contact.
  const wave=glassMat2.userData.wave=new Float32Array(4);
  const glassEdge = new Fuego.MeshStandardMaterial({ color: 0x81dffa, roughness: 0.15, transparent: true, opacity: 0.7, emissive: 0x10496a, emissiveIntensity: 0.6 });
  const steelF = new Fuego.MeshStandardMaterial({ color: 0x1b2030, roughness: 0.45, metalness: 0.8 });
  // one 10 cm cell of welded wire (4 mm rods): alpha = metal, mip-mapping averages it into a light veil at range
  const wireTex = (() => {
    const N = 64, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d');
    g.clearRect(0, 0, N, N); g.fillStyle = '#ffffff';
    const tw = 3; g.fillRect(0, 0, tw, N); g.fillRect(0, 0, N, tw);
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(tw, 0, 1, N); g.fillRect(0, tw, N, 1);
    const t = new Fuego.CanvasTexture(cv); t.wrapS = t.wrapT = Fuego.RepeatWrapping; t.anisotropy = 8; t.colorSpace = Fuego.SRGBColorSpace;
    return t;
  })();
  const wireMat = new Fuego.MeshStandardMaterial({ map: wireTex, transparent: true, alphaTest: 0.02, roughness: 0.45, metalness: 0.75, color: 0x9aa6bd, side: Fuego.DoubleSide, depthWrite: false });
  wireMat.forceSinglePass = true;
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
    const g = new Fuego.Group();
    const pane = new Fuego.Mesh(new Fuego.PlaneGeometry(w, h - 0.02), glassMat2); pane.renderOrder = 2; pane.position.y = h / 2;
    const edge = new Fuego.Mesh(new Fuego.BoxGeometry(w, 0.012, 0.014), glassEdge); edge.position.y = h - 0.01;
    g.add(pane, edge);
    for (const cu of [-w / 2 + 0.06, w / 2 - 0.06]) for (const cy of [0.25, h - 0.25]) {
      const c = new Fuego.Mesh(new Fuego.BoxGeometry(0.07, 0.1, 0.05), steelF); c.position.set(cu, cy, 0); g.add(c);
    }
    parent.add(place(g, wall, uc, 0));
  }
  function meshPanel2(wall, u0, u1, y0, y1, parent) {
    const w = u1 - u0, h = y1 - y0, uc = (u0 + u1) / 2;
    const g = new Fuego.Group();
    const pg = new Fuego.PlaneGeometry(w, h), uv = pg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 0.1, uv.getY(i) * h / 0.1);   // one 10 cm cell per texture repeat
    const wires = new Fuego.Mesh(pg, wireMat);
    wires.position.y = h / 2; wires.renderOrder = 1; g.add(wires);
    const holder = new Fuego.Group(); holder.add(g); g.position.y = 0; g.userData.dynamic = true;
    for (const yy of [0.02, h - 0.02]) { const r = new Fuego.Mesh(new Fuego.BoxGeometry(w, 0.04, 0.04), steelF); r.position.y = yy; holder.add(r); }
    parent.add(place(holder, wall, uc, y0));
    fencePanels.push({ g, wall, u0, u1, y0, y1, amp: 0, t: 0 });
  }
  function post2(wall, u, h, parent) {
    const p = new Fuego.Mesh(new Fuego.BoxGeometry(0.08, h, 0.08), steelF); p.castShadow = true;
    parent.add(place(p, wall, u, h / 2));
  }
  const ends = { 1: new Fuego.Group(), '-1': new Fuego.Group() };
  court.add(ends[1], ends[-1]);
  const D1 = COURT.doorZ[1], DH = COURT.doorH;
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
      const lintel = new Fuego.Mesh(new Fuego.BoxGeometry(0.06, 0.06, D1), steelF); lintel.position.set(xs * C.W, DH, Z(D1 / 2)); court.add(lintel);
    }
  }
  // floodlight masts: 4 per court on the side fences, LED heads tilted into the court
  const mastMat = new Fuego.MeshStandardMaterial({ color: 0x20263a, roughness: 0.4, metalness: 0.85 });
  const ledMat = new Fuego.MeshBasicMaterial({ color: new Fuego.Color(5.5, 5.4, 5.0), toneMapped: false });
  const lampXYZ = [];
  for (const xs of [1, -1]) for (const zz of [-6, 6]) {
    const pole = new Fuego.Mesh(new Fuego.CylinderGeometry(0.05, 0.07, 6.2, 10), mastMat); pole.position.set(xs * (C.W + 0.12), 3.1, zz); pole.castShadow = true; court.add(pole);
    const arm = new Fuego.Mesh(new Fuego.BoxGeometry(0.7, 0.06, 0.06), mastMat); arm.position.set(xs * (C.W - 0.2), 6.1, zz); court.add(arm);
    const head = new Fuego.Group(); head.position.set(xs * (C.W - 0.5), 6.0, zz);
    const housing = new Fuego.Mesh(new Fuego.BoxGeometry(0.62, 0.1, 0.42), mastMat); head.add(housing);
    const led = new Fuego.Mesh(new Fuego.PlaneGeometry(0.54, 0.34), ledMat); led.rotation.x = Math.PI / 2; led.position.y = -0.052; head.add(led);
    head.rotation.z = xs * 0.5; court.add(head);
    lampXYZ.push(xs * (C.W - 0.52), 5.93, zz);
  }
  { const pts = new Fuego.Points(new Fuego.BufferGeometry().setAttribute('position', new Fuego.Float32BufferAttribute(lampXYZ, 3)), new Fuego.PointsMaterial({ map: glowTex, color: 0xfff4e0, size: 0.75, sizeAttenuation: true, transparent: true, opacity: 0.22, blending: Fuego.AdditiveBlending, depthWrite: false, fog: false })); pts.frustumCulled = false; court.add(pts); }
  // players' benches with towels and bottles, outside the side fences
  const benchMat = new Fuego.MeshStandardMaterial({ color: 0x2a3150, roughness: 0.6, metalness: 0.3 });
  const towelMat = { [0xff7a1a]: new Fuego.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.95 }), [0x22d3ff]: new Fuego.MeshStandardMaterial({ color: 0x22d3ff, roughness: 0.95 }) };
  const bottleMat = new Fuego.MeshPhysicalMaterial({ color: 0xbfe8ff, roughness: 0.1, transparent: true, opacity: 0.6 });
  const benchesG = new Fuego.Group(); scene.add(benchesG);
  for (const xs of [1, -1]) {
    const bench = new Fuego.Group(); bench.position.set(xs * 11.05, 0, xs * 4.2);   // against the ad boards, clear of the run-off
    const seat = new Fuego.Mesh(new Fuego.BoxGeometry(0.42, 0.05, 2.2), benchMat); seat.position.y = 0.45; seat.castShadow = true; bench.add(seat);
    const back = new Fuego.Mesh(new Fuego.BoxGeometry(0.05, 0.45, 2.2), benchMat); back.position.set(xs * 0.2, 0.72, 0); bench.add(back);
    for (const zz of [-0.95, 0.95]) { const leg = new Fuego.Mesh(new Fuego.BoxGeometry(0.4, 0.45, 0.05), benchMat); leg.position.set(0, 0.225, zz); bench.add(leg); }
    [[0xff7a1a, -0.5], [0x22d3ff, 0.45]].forEach(([c, zz]) => {
      const towel = new Fuego.Mesh(new Fuego.BoxGeometry(0.36, 0.03, 0.5), towelMat[c]); towel.position.set(0, 0.49, zz); towel.rotation.y = 0.15; bench.add(towel);
      const bottle = new Fuego.Mesh(new Fuego.CylinderGeometry(0.035, 0.035, 0.22, 10), bottleMat); bottle.position.set(-xs * 0.32, 0.11, zz + 0.25); bench.add(bottle);
    });
    benchesG.add(bench);
  }
  mergeStatic(benchesG);   // two benches: 16 parts → one mesh per material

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
  setVenue(0);
  // Net — a living cloth: 4.5 cm mesh of real strings, simulated as a damped 2D wave field
  const NX = 111, NY = 12;                  // columns / rows of knots
  const netW = 10;    // strings hang below the tape
  let netH=C.NET_H-.05;
  const heights=new Float32Array(NX);
  const nDisp = new Float32Array(NX * NY), nVel = new Float32Array(NX * NY);
  const kx = (i) => -netW / 2 + (i / (NX - 1)) * netW, ky = (i,j) => 0.03 + (j / (NY - 1)) * (heights[i] - 0.03);
  // strings
  const segCount = (NX - 1) * NY + NX * (NY - 1);
  const linePos = new Float32Array(segCount * 6);
  const lineGeo = new Fuego.BufferGeometry(); lineGeo.setAttribute('position', new Fuego.BufferAttribute(linePos, 3));
  const netLines = new Fuego.LineSegments(lineGeo, new Fuego.LineBasicMaterial({ color: 0x1a1f2e, transparent: true, opacity: 0.95 }));
  netLines.frustumCulled = false; netLines.userData.dynamic = true; court.add(netLines);
  // fine-mesh fill (gives the net body at distance), deformed with the same field
  const fillGeo = new Fuego.PlaneGeometry(netW, netH - 0.03, NX - 1, NY - 1);
  const fillTex = canvasTex(32, 32, (g, w, h) => { g.fillStyle = 'rgb(40,40,40)'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(0, 0, w, h); }, { repeat: true });
  fillTex.colorSpace = Fuego.NoColorSpace; fillTex.repeat.set(netW / 0.045, netH / 0.045);
  const netFill = new Fuego.Mesh(fillGeo, new Fuego.MeshStandardMaterial({ color: 0x10131d, alphaMap: fillTex, transparent: true, opacity: 0.85, roughness: 0.9, side: Fuego.DoubleSide, depthWrite: false }));
  netFill.frustumCulled = false; netFill.userData.dynamic = true; court.add(netFill);
  const tape = new Fuego.Mesh(new Fuego.PlaneGeometry(netW,.05,NX-1,1),
    new Fuego.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.5, side:Fuego.DoubleSide }));
  tape.name='Net tape';tape.castShadow=true;tape.userData.dynamic=true;court.add(tape);
  const cord = new Fuego.Mesh(new Fuego.BoxGeometry(10, 0.012, 0.012), new Fuego.MeshStandardMaterial({ color: 0x222633 }));
  cord.position.set(0, 0.03, 0); court.add(cord);
  for (const xs of [1, -1]) {
    const p = new Fuego.Mesh(new Fuego.CylinderGeometry(0.045, 0.05, 1.0, 14), frameMat); p.position.set(xs * 5.06, 0.5, 0); p.castShadow = true; court.add(p);
    const cap = new Fuego.Mesh(new Fuego.SphereGeometry(0.06, 12, 8), frameMat); cap.position.set(xs * 5.06, 1.0, 0); court.add(cap);
  }
  // ---- draw-call diet: bake the static court hardware into one mesh per material ----
  function mergeStatic(root) {
    root.updateMatrixWorld(true);
    const inv = new Fuego.Matrix4().copy(root.matrixWorld).invert(), M = new Fuego.Matrix4();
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
        if (!g.attributes.uv) g.setAttribute('uv', new Fuego.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        g.morphAttributes = {};
        return g.applyMatrix4(M.multiplyMatrices(inv, m.matrixWorld));
      });
      const merged = mergeGeometries(geos, false);
      if (!merged) continue;
      const a = list[0], mm = new Fuego.Mesh(merged, a.material);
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
  // Match progress, not the local wall clock, drives the venue transition.
  function advanceLight(progress,dt){
    const from=scene.userData.lightShift||0;
    const goal=Number.isFinite(progress)?Math.min(1,Math.max(0,progress)):0;
    scene.userData.lightShift=from+(goal-from)*-Math.expm1(-Math.min(.1,Math.max(0,dt))*.65);
  }
  function setConditions(rules){
    scene.userData.lightShift=0;
    conditions=courtSettings(rules);
    const surface=scene.userData.surface=SURFACE_IDS[conditions.surface];
    scene.userData.lowNet=conditions.netScale<1;
    fx.surface(surface,currentCity);
    fx.setWallHint(null);fx.setStamina(null);fx.setPower(null);
    wave.fill(0);
    netH=tapeAt(0,conditions)-.05;
    for(let i=0;i<NX;i++)heights[i]=tapeAt(kx(i),conditions)-.05;
    fillTex.repeat.y=netH/.045;
    nVel.fill(0);nDisp.fill(0);tapeWob=tapeVel=0;
    netAwake=true;netUpdate(0);
  }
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
      linePos[o++] = kx(i); linePos[o++] = ky(i,j); linePos[o++] = z(i, j);
      linePos[o++] = kx(i + 1); linePos[o++] = ky(i+1,j); linePos[o++] = z(i + 1, j);
    }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NY - 1; j++) {
      linePos[o++] = kx(i); linePos[o++] = ky(i,j); linePos[o++] = z(i, j);
      linePos[o++] = kx(i); linePos[o++] = ky(i,j+1); linePos[o++] = z(i, j + 1);
    }
    lineGeo.attributes.position.needsUpdate = true;
    const fp = fillGeo.attributes.position;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const vi = (NY - 1 - j) * NX + i; // plane rows go top → bottom
      fp.setXYZ(vi, kx(i), ky(i,j), z(i, j));
    }
    fp.needsUpdate = true;
    const edge=tape.geometry.attributes.position;
    for(let i=0;i<NX;i++){
      const offset=z(i,NY-1);
      edge.setXYZ(i,kx(i),heights[i],offset);
      edge.setXYZ(i+NX,kx(i),heights[i]+.05,offset);
    }
    edge.needsUpdate=true;
    let mx = Math.abs(tapeWob) + Math.abs(tapeVel);
    for (let k = 0; k < nDisp.length && mx < 1e-4; k++) mx = Math.max(mx, Math.abs(nDisp[k]), Math.abs(nVel[k]) * 0.1);
    if (mx < 1e-4) netAwake = false;
  }
  // ball strikes the net at (x, y) moving with vz: bulge outward around the impact
  function netHit(x, y, vz, speed) {
    netAwake = true;
    const ci = Math.round(clamp01((x+netW/2)/netW)*(NX-1)),cj = Math.round(clamp01((y-.03)/(heights[ci]-.03))*(NY-1));
    const amp = Math.sign(vz || 1) * Math.min(12, 1.5 + speed * 0.6);
    for (let j = 0; j < NY; j++) for (let i = Math.max(1, ci - 14); i <= Math.min(NX - 2, ci + 14); i++) {
      const dx = (i - ci) * (netW / (NX - 1)), dy = (j - cj) * (netH / (NY - 1));
      const f = Math.exp(-(dx * dx + dy * dy) / 0.045);
      nVel[j * NX + i] += amp * f;
    }
    if (y > netH - 0.15) tapeVel += Math.sign(vz || 1) * Math.min(1.6, speed * 0.08);
  }
  setConditions(null);

  // ---------- Players ----------
  const G_ = {
    thigh: new Fuego.CapsuleGeometry(0.085, 0.3, 4, 10),
    shin: new Fuego.CapsuleGeometry(0.068, 0.32, 4, 10),
    shoe: new Fuego.BoxGeometry(0.13, 0.08, 0.27),
    hips: new Fuego.CapsuleGeometry(0.17, 0.12, 4, 12),
    torso: new Fuego.CapsuleGeometry(0.2, 0.34, 6, 14),
    neck: new Fuego.CylinderGeometry(0.05, 0.06, 0.1, 10),
    head: new Fuego.SphereGeometry(0.125, 20, 16),
    hair: new Fuego.SphereGeometry(0.132, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    band: new Fuego.TorusGeometry(0.128, 0.02, 8, 24),
    upper: new Fuego.CapsuleGeometry(0.052, 0.22, 4, 10),
    fore: new Fuego.CapsuleGeometry(0.045, 0.22, 4, 10),
    wrist: new Fuego.CylinderGeometry(0.052, 0.052, 0.06, 12),
    ring: new Fuego.RingGeometry(0.44, 0.54, 48),
  };
  // padel paddle: rounded head with throat + handle
  const paddleGeo = new Fuego.BladeGeometry();
  const handleGeo = new Fuego.CylinderGeometry(0.022, 0.026, 0.15, 10);
  const skinTones = [0xe0aa80, 0xc68a5e, 0x8d5a3b, 0xf0c3a0];
  const hairTones = [0x1b120c, 0x3b2414, 0x0d0d10, 0x6b4423];
  const whiteMat = new Fuego.MeshStandardMaterial({ color: 0xf4f6ff, roughness: 0.45 });

  function labelSprite(text, css) {
    const t = canvasTex(256, 64, (g, w, h) => {
      g.font = '700 30px Rubik, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const tw = Math.min(w - 8, g.measureText(text).width + 30);
      g.fillStyle = 'rgba(7,11,26,0.78)'; roundRect(g, (w - tw) / 2, 8, tw, 48, 24); g.fill();
      g.fillStyle = css; g.fillRect((w - tw) / 2 + 14, 52, tw - 28, 3);
      g.fillStyle = '#F2F6FF'; g.fillText(text, w / 2, 33, w - 30);
    });
    const s = new Fuego.Sprite(new Fuego.SpriteMaterial({ map: t, transparent: true, depthTest: false, toneMapped: false }));
    s.scale.set(1.25, 0.31, 1); s.renderOrder = 10;
    return s;
  }

  let seed = 1;
  function makeSimplePlayer(team, name, isMe) {
    seed = (seed * 7 + 3) % 97;
    const col = TEAM_COL[team];
    const shirt = new Fuego.MeshStandardMaterial({ color: col, roughness: 0.45, emissive: col, emissiveIntensity: 0.12 });
    const shorts = new Fuego.MeshStandardMaterial({ color: team === 0 ? 0x2a1208 : 0x07202c, roughness: 0.7 });
    const skin = new Fuego.MeshStandardMaterial({ color: skinTones[seed % 4], roughness: 0.65 });
    const hairM = new Fuego.MeshStandardMaterial({ color: hairTones[(seed >> 1) % 4], roughness: 0.8 });
    const accent = new Fuego.MeshStandardMaterial({ color: 0xffffff, emissive: col, emissiveIntensity: 0.5, roughness: 0.3 });
    const shoeM = new Fuego.MeshStandardMaterial({ color: 0xf2f4fa, roughness: 0.5, emissive: col, emissiveIntensity: 0.08 });

    const g = new Fuego.Group();
    const body = new Fuego.Group(); g.add(body);
    const mk = (geo, mat, x, y, z, parent) => { const m = new Fuego.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; (parent || body).add(m); return m; };
    const legs = [];
    for (const sx of [0.11, -0.11]) {
      const hip = new Fuego.Group(); hip.position.set(sx, 0.86, 0); body.add(hip);
      mk(G_.thigh, shorts, 0, -0.2, 0, hip);
      const knee = new Fuego.Group(); knee.position.set(0, -0.42, 0); hip.add(knee);
      mk(G_.shin, skin, 0, -0.2, 0, knee);
      mk(G_.shoe, shoeM, 0, -0.43, 0.04, knee);
      legs.push({ hip, knee });
    }
    mk(G_.hips, shorts, 0, 0.92, 0);
    const chest = new Fuego.Group(); chest.position.y = 1.0; body.add(chest);
    mk(G_.torso, shirt, 0, 0.27, 0, chest);
    const stripe = mk(new Fuego.BoxGeometry(0.405, 0.05, 0.3), accent, 0, 0.4, 0, chest); stripe.scale.z = 0.98;
    mk(G_.neck, skin, 0, 0.58, 0, chest);
    const headG = new Fuego.Group(); headG.position.y = 0.73; chest.add(headG);
    mk(G_.head, skin, 0, 0, 0, headG);
    mk(G_.hair, hairM, 0, 0.012, -0.008, headG);
    const band = mk(G_.band, accent, 0, 0.045, 0, headG); band.rotation.x = Math.PI / 2;
    // right arm (racket) — model faces +z, right side is -x
    const armPivot = new Fuego.Group(); armPivot.position.set(-0.25, 0.5, 0); chest.add(armPivot);
    mk(G_.upper, shirt, 0, -0.14, 0, armPivot);
    const elbow = new Fuego.Group(); elbow.position.y = -0.3; armPivot.add(elbow);
    mk(G_.fore, skin, 0, -0.13, 0, elbow);
    mk(G_.wrist, accent, 0, -0.24, 0, elbow);
    const hand=new Fuego.Group();hand.position.y=-.3;elbow.add(hand);
    const paddle=new Fuego.Group();paddle.position.x=-.06;hand.add(paddle);
    mk(new Fuego.SphereGeometry(.052,10,8),skin,0,0,0,paddle);
    const head = new Fuego.Mesh(paddleGeo, new Fuego.MeshStandardMaterial({ color: 0x0c0f1a, roughness: 0.3, metalness: 0.3, emissive: col, emissiveIntensity: 0.25 }));
    head.scale.set(.62,.54,1); head.position.y = .167; head.castShadow = true; paddle.add(head);
    const hdl = new Fuego.Mesh(handleGeo, whiteMat); hdl.position.y = 0.045; paddle.add(hdl);
    // left arm
    const armL = new Fuego.Group(); armL.position.set(0.25, 0.5, 0); chest.add(armL);
    mk(G_.upper, shirt, 0, -0.14, 0, armL);
    const elbowL = new Fuego.Group(); elbowL.position.y = -0.3; armL.add(elbowL);
    mk(G_.fore, skin, 0, -0.13, 0, elbowL);
    armL.rotation.set(-0.5, 0, -0.25); elbowL.rotation.x = -0.9;

    const shadow = new Fuego.Mesh(new Fuego.PlaneGeometry(0.9, 0.9), new Fuego.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.45 }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012; g.add(shadow);
    let ring = null;
    if (isMe) {
      ring = new Fuego.Mesh(G_.ring, new Fuego.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, blending: Fuego.AdditiveBlending, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
    }
    const label = labelSprite(name, TEAM_CSS[team]); label.position.y = 2.12; g.add(label);
    g.userData.athlete=true;
    scene.add(g);
    return { g, body, legs, chest, paddle, accent, bones:{RightArm:armPivot,RightForeArm:elbow,RightHand:hand},swingRig:createSwing(paddle,hand), headG, ring, label, team, runPhase: Math.random() * 6 };
  }

  // GPU objects made for this one player are freed (each match built new ones: name label, shadow, ring, swoosh,
  // bone textures). The model's geometry and materials are shared with the loaded hero, so they stay.
  function removePlayer(pm) {
    if (!pm) return;
    pm.wrist?.rope.geometry.dispose();
    scene.remove(pm.g); if (pm.paddle && pm.paddle.parent === scene) scene.remove(pm.paddle); if (pm.swoosh) scene.remove(pm.swoosh.m);
    if (pm.mixer) { pm.mixer.stopAllAction(); if (pm.model) pm.mixer.uncacheRoot(pm.model); }
    if (pm.label) { pm.label.material.map && pm.label.material.map.dispose(); pm.label.material.dispose(); }
    if (pm.shadow) { pm.shadow.geometry.dispose(); pm.shadow.material.dispose(); }
    if (pm.ring) pm.ring.material.dispose();
    if (pm.swoosh) { pm.swoosh.m.geometry.dispose(); pm.swoosh.m.material.dispose(); }
    if (pm.model) pm.model.traverse((o) => { if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose(); });
  }

  function makePlayer(team,name,isMe,variant=0,cap=false){
    if(!assets.ok)return makeSimplePlayer(team,name,isMe);
    return makeRealPlayer(team,name,isMe,rosterHero(variant),cap);
  }

  // ---------- Realistic rigged players (Meshy models, Mixamo skeleton) ----------
  const assets = { chars: [], clips: {}, paddle: null, ok: false, strokes: {}, loco: {}, cele: null, rest: null };
  // Heroes: hero 1 is the skeleton every mocap clip is baked on (tools/mocap/bake.js)
  const BASE_FILES = ['player1', 'player2', 'player3', 'player4', 'player5', 'player6', 'player7', 'player8'];
  const bakedClip = (j) => { const c = Fuego.AnimationClip.parse(j); clipSrc.set(c, assets.rest && assets.rest[0]); return c; };
  // The clips were cut at the wrist's peak speed. On the forehand that peak comes ~0.1 s after the racket meets
  // the ball (the hand is already across the body there), so the contact frame is moved back to where the hand is
  // still beside the right hip, in front — where the game's contact point is.
  const CONTACT_SHIFT = { fh: -0.1 };
  function loadAssets(onProgress) {
    const loader = new FuegoGLB();
    const files = [...BASE_FILES, 'paddle', 'anim_idle', 'anim_walk', 'anim_run', 'anim_sprint', 'cap'];
    const NH = BASE_FILES.length;
    const prog = new Array(files.length).fill(0);
    const tick = () => onProgress && onProgress(prog.reduce((a, b) => a + b, 0) / files.length);
    // Models ship as binary glTF with quantized, meshopt-compressed geometry and embedded WebP textures
    // (about half the bytes of the old base64 JSON); FuegoGLB decodes them with the meshopt WASM decoder.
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
    const complexions=loadComplexions().catch(e=>{console.warn('Original face textures in use',e);return null});
    return Promise.all([Promise.all(files.map((f, i) => fetchModel(f, i))),complexions])
      .then(([g,atlas]) => {
        scene.userData.complexions=atlas;
        assets.chars = g.slice(0, NH);
        assets.rest = assets.chars.map((c) => restInfo(c.scene));   // bind poses, before anything poses them
        assets.paddle = g[NH].scene;
        assets.cap=accessory(g[NH+5]);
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
        assets.chars.forEach((c,i)=>{fitShoes(c.scene);prepareAthlete(c.scene,i,atlas)});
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

  const _shk = new Fuego.Vector3();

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
      const wpos = o.getWorldPosition(new Fuego.Vector3());
      const dir = main ? main.getWorldPosition(new Fuego.Vector3()).sub(wpos).normalize() : null;
      m[k] = { q: o.quaternion.clone(), p: o.position.clone(), wq: o.getWorldQuaternion(new Fuego.Quaternion()),
        parent: o.parent && o.parent.isBone ? boneKey(o.parent.name) : null, dir,
        pwq: o.parent ? o.parent.getWorldQuaternion(new Fuego.Quaternion()) : new Fuego.Quaternion(), node: o.name };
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
        out.push(new Fuego.VectorKeyframeTrack(T.m.Hips.node + '.position', tr.times.slice(), v));
      } else if (T.m[k]) out.push(Object.assign(tr.clone(), { name: T.m[k].node + '.' + prop }));
    }
    if (!times) return clip;
    const N = times.length, keys = Object.keys(qTr), vals = {}, samp = {};
    for (const k of keys) {
      const tr = qTr[k];
      vals[k] = new Float32Array(N * 4);
      if (tr.times.length !== N) samp[k] = tr.createInterpolant(new Float32Array(4));
    }
    const Ws = {}, Wt = {}, L = new Fuego.Quaternion(), tmp = new Fuego.Quaternion();
    // per bone: W_t = W_s · corr, corr = inv(Bind_s) · R · Bind_t, R turning the target's bind direction onto the source's
    const corr = {};
    for (const k of keys) {
      const sb = S.m[k], tb = T.m[k], R = new Fuego.Quaternion();
      if (sb.dir && tb.dir) R.setFromUnitVectors(tb.dir, sb.dir);
      corr[k] = sb.wq.clone().invert().multiply(R).multiply(tb.wq);
    }
    for (const k of S.order) Ws[k] = new Fuego.Quaternion();
    for (const k of T.order) Wt[k] = new Fuego.Quaternion();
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
          (prev[k] || (prev[k] = new Fuego.Quaternion())).copy(tmp);
          tmp.toArray(vals[k], f * 4);
        } else Wt[k].copy(pw).multiply(b.q);
      }
    }
    for (const k of keys) out.push(new Fuego.QuaternionKeyframeTrack(T.m[k].node + '.quaternion', Array.from(times), vals[k]));
    return new Fuego.AnimationClip(clip.name, clip.duration, out);
  }

  function makeRealPlayer(team, name, isMe, variant,cap=false) {
    const style=variantStyle(variant);
    const src = assets.chars[variant % assets.chars.length];
    const model = cloneRig(src.scene);
    const g = new Fuego.Group(); const body = new Fuego.Group(); g.add(body); body.add(model);
    g.userData.athlete=true;
    const bones = {};
    model.traverse((o) => { if (o.isBone) { const m = o.name.match(/(Hips|Spine1|Spine2|Spine|Neck|Head|RightArm|RightForeArm|RightHand|LeftArm|LeftForeArm|LeftHand|LeftUpLeg|LeftLeg|LeftFoot|RightUpLeg|RightLeg|RightFoot)$/); if (m && !bones[m[1]]) bones[m[1]] = o; } });
    const mixer = new Fuego.AnimationMixer(model);
    const acts = {};
    for (const k of ['idle', 'walk', 'run', 'sprint']) {
      if (!assets.clips[k]) continue;
      const a = mixer.clipAction(rtClip(variant % assets.chars.length, assets.clips[k])); a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0); acts[k] = a;
      a.time = Math.random() * assets.clips[k].duration;
    }
    const paddle=mountPaddle(assets.paddle,bones.RightHand,src.scene);
    const shadow = new Fuego.Mesh(new Fuego.PlaneGeometry(0.75, 0.75), new Fuego.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.6 }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012; g.add(shadow);
    let ring = null;
    if (isMe) {
      ring = new Fuego.Mesh(G_.ring, new Fuego.MeshBasicMaterial({ color: TEAM_COL[team], transparent: true, opacity: 0.9, blending: Fuego.AdditiveBlending, depthWrite: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);
    }
    const label = labelSprite(name, TEAM_CSS[team]); label.position.y = 2.15; g.add(label);
    scene.add(g);
    let finger = null; if (bones.RightHand) finger = bones.RightHand.children.find((c) => c.isBone) || null;
    let headUp = null, headForward = null;
    if (bones.Head) {
      model.traverse((o) => {
        if (headUp || !o.isSkinnedMesh) return;
        const i = o.skeleton.bones.indexOf(bones.Head); if (i < 0) return;
        const q = new Fuego.Quaternion(); o.skeleton.boneInverses[i].clone().invert().decompose(new Fuego.Vector3(), q, new Fuego.Vector3());
        headUp = new Fuego.Vector3(0, 1, 0).applyQuaternion(q.invert()).normalize();   // world-up at bind, in head space
        headForward = new Fuego.Vector3(0,0,1).applyQuaternion(q).normalize();
      });
    }
    dress(model,bones.Head,cap?assets.cap:null);
    const stance=createStance(bones);
    const motion=makeMotion();
    model.traverse(o=>{
      if(o.isSkinnedMesh){
        o.userData.motion=motion.offset;
      }
    });
    return { wrist:wristGear(g,bones,paddle), swingRig:createSwing(paddle,bones.RightHand), stance, motion, style, real: true, hero: variant % assets.chars.length, headUp, headForward, swoosh: makeSwoosh(), strokeActs: {}, strokeW: 0, strokeName: '', finger, g, body, model, bones, mixer, acts, paddle, ring, label, shadow, team, yaw: 0, w: { idle: 1, walk: 0, run: 0, sprint: 0 }, hop: 0 };
  }

  const posePlayer=createBodyController(assets,rtClip,updateSwoosh);

  // ---------- Ball: felt + seam, real spin, HDR highlights ----------
  const BALL_R = 0.075;
  const feltTex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#cfe63a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? `rgba(255,255,200,${Math.random() * 0.18})` : `rgba(90,110,0,${Math.random() * 0.16})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.strokeStyle = 'rgba(250,250,240,0.95)'; g.lineWidth = 9; g.lineCap = 'round';
    for (const ph of [0, Math.PI]) { g.beginPath(); for (let x = 0; x <= w; x += 4) { const u = (x / w) * Math.PI * 2; const y = h / 2 + Math.sin(2 * u + ph) * h * 0.27; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  });
  const ball = new Fuego.Mesh(new Fuego.SphereGeometry(BALL_R, 28, 18), new Fuego.MeshStandardMaterial({ map: feltTex, roughness: 0.95, metalness: 0, envMapIntensity: 0.4 }));
  ball.castShadow = true;
  ball.material.userData.fuego=15;
  ball.name='Match ball';
  // ballG carries squash & stretch (its local Y is the deformation axis); the ball inside spins freely
  const ballG = new Fuego.Group(); ballG.add(ball); scene.add(ballG);
  let sqT = 1, sqAmp = 0; const sqAxis = new Fuego.Vector3(0, 1, 0), _sqTmp = new Fuego.Vector3(), _q = new Fuego.Quaternion();
  function ballImpact(n, speed) {
    sqAxis.set(n[0], n[1], n[2]); if (sqAxis.lengthSq() < 1e-6) sqAxis.set(0, 1, 0); sqAxis.normalize();
    sqT = 0; sqAmp = Math.min(0.42, Math.max(0.1, (speed || 8) / 45));
  }
  // bounce marks: the felt leaves a faint scuff on the turf that fades after a couple of seconds
  const marks = [];
  const markTex = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(235,245,255,0.95)'); gr.addColorStop(0.55, 'rgba(235,245,255,0.45)'); gr.addColorStop(1, 'rgba(235,245,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  for (let i = 0; i < 6; i++) {
    const m = new Fuego.Mesh(new Fuego.PlaneGeometry(0.16, 0.3), new Fuego.MeshBasicMaterial({ map: markTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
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
  const ballShadow = new Fuego.Mesh(new Fuego.PlaneGeometry(0.5, 0.5), new Fuego.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  ballShadow.rotation.x = -Math.PI / 2; ballShadow.position.y = 0.015; scene.add(ballShadow);
  const trail = createTrail(scene, camera);
  let lastBz = 0, lastBx = 0, lastBy = 0, lastBT = 0, ballSpeed = 0;
  const _spinAx = new Fuego.Vector3(), _up = new Fuego.Vector3(0, 1, 0), _vel = new Fuego.Vector3();
  function setBall(p, visible, mode, spin, kind = '', top = 0) {
    // Only the simulation's net/tape event deforms the net. A close
    // pass between render frames must never create a second impulse.
    volley=visible && (kind==='volley' || kind==='chiquita');
    const now = performance.now() / 1000, dt = Math.max(1e-3, now - lastBT);
    _vel.set(p[0] - lastBx, p[1] - lastBy, p[2] - lastBz);
    const dist = _vel.length();
    if (!visible || !ballG.visible || dist >= 2 || dt > 0.18) {
      ballSpeed = 0;
      trail.clear();
    } else ballSpeed += (Math.min(50, dist / dt) - ballSpeed) * damp(35, dt);
    lastBz = p[2]; lastBx = p[0]; lastBy = p[1]; lastBT = now;
    ball.visible = true; ballShadow.visible = visible;
    // At the far baseline maintain a legible silhouette on short
    // landscape screens. Never change the collision radius or position.
    const distance=Math.hypot(camera.position.x-p[0],camera.position.y-p[1],camera.position.z-p[2]);
    const radius=distance*Math.tan(camera.fov*Math.PI/360)*(markers==='sharp'?8.1:5.8)/Math.max(1,window.innerHeight);
    ball.scale.setScalar(mode==='studio'?C.RS/BALL_R:Math.max(1,Math.min(markers==='sharp'?1.84:1.48,radius/BALL_R)));
    if (!visible) { ballG.visible = false; return; }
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
    const fireOn = mode === 'fire' || mode === 'por3';
    trail.update(p, fireOn, now, ballSpeed, kind, top);
    ball.material.emissive.setRGB(fireOn ? 2.6 : 1.05, fireOn ? 0.61 : 1.21, 0.018);
  }

  // ---------- Racket swoosh: the swept area between throat and tip during a stroke ----------
  function makeSwoosh() {
    const N = 16;
    const geo = new Fuego.BufferGeometry();
    const pos = new Float32Array(N * 2 * 3), col = new Float32Array(N * 2 * 4), idx = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx); geo.setAttribute('position', new Fuego.BufferAttribute(pos, 3)); geo.setAttribute('color', new Fuego.BufferAttribute(col, 4));
    const m = new Fuego.Mesh(geo, new Fuego.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: Fuego.DoubleSide }));
    m.frustumCulled = false; m.visible = false; scene.add(m);
    return {m,N,age:new Float32Array(N),count:0};
  }
  function updateSwoosh(sw,a,b,active,dt) {
    // Time-based, allocation-free history. A 30 Hz device must not show
    // half a second of ghost rackets just because the buffer has 16 slots.
    const {N,m,age}=sw,attrs=m.geometry.attributes;
    const pos=attrs.position.array,col=attrs.color.array;
    const lifetime=.084;
    let count=sw.count;
    for(let i=0;i<count;i++)age[i]+=dt;
    while(count && age[count-1]>=lifetime)count--;
    if(active){
      if(count && Math.hypot(pos[3]-b.x,pos[4]-b.y,pos[5]-b.z)>.53)count=0;
      count=Math.min(N,count+1);
      age.copyWithin(1,0,count-1);age[0]=0;
      pos.copyWithin(6,0,6*(count-1));
      a.toArray(pos,0);b.toArray(pos,3);
    }
    sw.count=count;
    m.visible=count>=2;
    if(!m.visible)return;
    for(let i=0;i<N;i++){
      const k=i*8,alpha=i<count?.19*(1-age[i]/lifetime)**2:0;
      if(i>=count)pos.copyWithin(6*i,(count-1)*6,count*6);
      col[k]=col[k+1]=col[k+2]=col[k+4]=col[k+5]=col[k+6]=1;
      col[k+3]=alpha*.17;col[k+7]=alpha;
    }
    attrs.position.needsUpdate=attrs.color.needsUpdate=true;
    m.geometry.computeBoundingSphere();
  }

  // ---------- Particles ----------
  const PN = 400;
  const pGeo = new Fuego.BufferGeometry();
  const pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3);
  const pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN), pMax = new Float32Array(PN), pBase = new Float32Array(PN * 3);
  for (let i = 0; i < PN; i++) pPos[i * 3 + 1] = -100;
  pGeo.setAttribute('position', new Fuego.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new Fuego.BufferAttribute(pCol, 3));
  const points = new Fuego.Points(pGeo, new Fuego.PointsMaterial({ size: 0.14, map: glowTex, vertexColors: true, transparent: true, blending: Fuego.AdditiveBlending, depthWrite: false, toneMapped: false }));
  points.frustumCulled = false; scene.add(points);
  let pNext = 0;
  const sparkColor = new Fuego.Color();
  function sparks(p, color, n = 16, speed = 4, up = 1.5, glow = false) {
    const c = sparkColor.set(color); const gm = glow ? 3 : 0.55;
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
    const m = new Fuego.Mesh(new Fuego.RingGeometry(0.12, 0.2, 48), new Fuego.MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0, blending: Fuego.AdditiveBlending, depthWrite: false, side: Fuego.DoubleSide, toneMapped: false }));
    m.visible = false; scene.add(m); ripples.push({ m, t: 1, size: 1 });
  }
  let rNext = 0;
  function ripple(p, n, color = 0x7fe9ff, size = 1) {
    if(color===0x7fe9ff && Math.abs(n[1])<.1 && !reducedMotion.matches){
      wave.set(p);wave[3]=.36;
    }
    const r = ripples[rNext]; rNext = (rNext + 1) % ripples.length;
    r.m.position.set(p[0] + n[0] * 0.03, p[1], p[2] + n[2] * 0.03);
    r.m.lookAt(p[0] + n[0], p[1] + n[1], p[2] + n[2]);
    r.m.material.color.set(color); r.t = 0; r.size = size; r.m.visible = true;
  }
  const flatRing = (color) => {
    const m = new Fuego.Mesh(new Fuego.RingGeometry(0.36, 0.46, 56), new Fuego.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: Fuego.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); return m;
  };
  const landing = flatRing(0xffffff);
  const diamond=flatRing(0xffffff);
  diamond.geometry.dispose();
  diamond.geometry=new Fuego.RingGeometry(.34,.48,4);
  diamond.material.blending=Fuego.NormalBlending;
  const edge=flatRing(0x07172b);
  edge.geometry.dispose();
  edge.geometry=new Fuego.RingGeometry(.305,.508,4);
  edge.material.blending=Fuego.NormalBlending;edge.material.opacity=.93;
  edge.renderOrder=2;diamond.renderOrder=3;
  const aimRing = flatRing(0xffffff);
  const spreadDisc = new Fuego.Mesh(new Fuego.CircleGeometry(1, 48), new Fuego.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }));
  spreadDisc.rotation.x = -Math.PI / 2; spreadDisc.visible = false; scene.add(spreadDisc);
  const aimDot=new Fuego.Mesh(new Fuego.CircleGeometry(.069,20),new Fuego.MeshBasicMaterial({color:0xffffff,depthWrite:false,toneMapped:false}));
  aimDot.rotation.x=-Math.PI/2;aimDot.visible=false;scene.add(aimDot);
  function setAim(p, color, spread, risky, serving=false) {
    aimDot.visible=!!p && serving;
    if(aimDot.visible)aimDot.position.set(p[0],.024,p[1]);
    spreadDisc.visible = !!(p && spread);
    if (p && spread) { spreadDisc.position.set(p[0], 0.019, p[1]); spreadDisc.scale.set(spread, spread, 1); spreadDisc.material.color.set(risky ? 0xff3b5c : color); spreadDisc.material.opacity = risky ? 0.26 : 0.14; }
    if (!p) { aimRing.visible = false; return; }
    aimRing.visible = true; aimRing.position.set(p[0], 0.022, p[1]);
    const k = 0.9 + Math.sin(performance.now() / 90) * 0.08; aimRing.scale.setScalar(serving?.72:k*1.3);
    aimRing.material.color.set(color); aimRing.material.opacity = 0.75; aimRing.material.blending = Fuego.NormalBlending;
  }
  const timing = flatRing(0xffffff);
  const goldC = new Fuego.Color(0xffd23f), whiteC = new Fuego.Color(0xdfe8ff);
  // the service box the serve must land in: a soft pulsing panel on the turf while it's our serve
  const svBox = new Fuego.Mesh(new Fuego.PlaneGeometry(1, 1), new Fuego.MeshBasicMaterial({ color: 0x22d3ff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  svBox.rotation.x = -Math.PI / 2; svBox.position.y = 0.013; svBox.visible = false; scene.add(svBox);
  const svEdge = new Fuego.LineSegments(new Fuego.EdgesGeometry(new Fuego.PlaneGeometry(1, 1)), new Fuego.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, toneMapped: false }));
  svBox.add(svEdge);
  function setServeBox(bx, zs, color) {
    netFill.material.opacity=bx===null?.85:.19;
    netLines.material.opacity=bx===null?.95:.32;
    if (bx === null) { svBox.visible = false; return; }
    svBox.visible = true; svBox.material.color.setHex(color);
    svBox.scale.set(C.W - 0.1, C.SERVICE - 0.1, 1);
    svBox.position.set(bx * C.W / 2, 0.013, zs * C.SERVICE / 2);
    const pulse = Math.sin(performance.now() / 320);
    svBox.material.opacity = 0.2 + 0.07 * pulse;
    svEdge.material.color.setHex(color); svEdge.material.opacity = 0.65 + 0.25 * pulse;
  }
  function setLanding(p, color, seconds=1) {
    const sharp=markers==='sharp',shown=!!p && markers!=='off';
    diamond.visible=edge.visible=shown && sharp;landing.visible=shown && !sharp;
    if(!shown)return;
    const ring=sharp?diamond:landing;
    const close=1-clamp01(seconds/.68);
    const size=(sharp?1.12:.96)-close*.34;
    ring.position.set(p[0],.022,p[2]);
    ring.scale.setScalar(size);
    ring.material.color.set(sharp?0xffffff:color||0xffffff);
    ring.material.opacity=sharp?1:.48+close*.34;
    if(sharp){edge.position.copy(ring.position);edge.scale.copy(ring.scale)}
  }
  const setPower=fx.setPower;
  function setTiming(p, r, gold) {
    if (!p) { timing.visible = false; return; }
    timing.visible = true; timing.position.set(p[0], 0.025, p[1]);
    timing.scale.setScalar(r / 0.41);
    timing.material.color.copy(gold ? goldC : whiteC);
    timing.material.opacity = gold ? 0.85 : 0.3;
  }

  // ---------- Post-processing ----------

  let visualTime=0;

  // ---------- Camera (broadcast, follows own player) ----------
  let viewTeam = 0, shakeAmp = 0, punch = 0, follow = 0, followZ = 8, followB = 0;
  let backRead=0,netRead=0,volley=false,mate=null,widthRead=0;
  let markers='standard',intensity=1,wallRead=null;
  const framing=new CourtFrame();
  function setBroadcast(strength,mode){
    intensity=[0,.5,1].includes(strength)?strength:1;
    markers=mode==='sharp'||mode==='off'?mode:'standard';
    if(!intensity)shakeAmp=punch=netRead=backRead=speedFov=0;
    setLanding(null);fx.setWallHint(null);
  }
  function setWallHint(e,dt){
    wallRead=e?.p??null;
    fx.setWallHint(markers==='off'?null:e,markers==='sharp',dt);
  }
  const camPos = new Fuego.Vector3(), camLook = new Fuego.Vector3(), tmpV = new Fuego.Vector3();
  let camReady = false;
  // adaptive resolution: the render scale follows the measured frame rate
  const budget = new FrameBudget();
  const CAMW = { fov: 6, dy: -0.3, dz: -1.0, lz: 0.6 };   // wide-landscape camera trim (see camTargets / resize)
  let baseFov = 55, speedFov = 0, debugRatio = null;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  function applyQuality() {
    arena.quality(quality);
    turf.detail(quality);
    resize();
  }
  function resize() {
    const w = opts.phoneBenchmark ? 956 : Math.max(1, window.innerWidth);
    const h = opts.phoneBenchmark ? 440 : Math.max(1, window.innerHeight);
    if ((w > h) !== (camera.aspect > 1)) budget.reset();
    const ratio = debugRatio ?? budget.pixelRatio(quality, w, h, opts.phoneBenchmark ? 3 : window.devicePixelRatio || 1);
    display.resize(Math.max(1,Math.floor(w*ratio)), Math.max(1,Math.floor(h*ratio)),quality,quality==='low'?null:turf.fibers);
    camera.aspect = w / h;
    // wide phone landscape: a narrower vertical angle and a lower aim fill the width with the court instead of sky
    const wide = clamp01((camera.aspect - 1.5) / 0.7);
    baseFov = camera.aspect < 1 ? 62 : 48 - wide * CAMW.fov;
    camera.fov = scene.userData.portraitFov || baseFov + speedFov;
    camera.updateProjectionMatrix();
  }
  function camTargets(out, look) {
    const s = teamSign(viewTeam), portrait = camera.aspect < 1;
    const fx = Math.max(-4, Math.min(4, follow * 0.7 + followB * 0.3));
    const depthK = clamp01((s * followZ - 1) / 9); // 0 near net .. 1 at back wall
    if(portrait && svBox.visible){
      // Frame both the server and the far diagonal corner on tall phones.
      const side=-Math.sign(svBox.position.x);
      out.set(side*3.1,8.05,s*(16.1+Math.max(0,.44-camera.aspect)*22));
      look.set(-side*1.26,.45,0);
    }else if (portrait) {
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
    if(!svBox.visible){
      out.y+=backRead*.86;
      out.z+=s*backRead*(portrait?1.52:1.04);
      look.z+=s*backRead*1.72;
      look.x+=(followB-look.x)*backRead*.11;
      if(widthRead>.01){
        const back=Math.max(0,widthRead);
        const mid=(follow+(mate?.x??follow))*.5;
        const spread=clamp01(back*.45);
        out.z+=s*back;
        out.y+=back*.34;
        out.x+=(mid-out.x)*spread;
        look.x+=(mid-look.x)*spread*.76;
        look.y+=back*.24;
      }
    }
  }
  function setView(team) { viewTeam = team; camReady = false; framing.reset();wallRead=null;mate=null;widthRead=netRead=backRead=0; const s = teamSign(team); ends[s].visible = false; ends[-s].visible = true; }
  function setFollow(x,z,bx=x,other=null) { mate=other;follow = x; followZ = z; followB = bx; }
  window.addEventListener('resize', resize);
  // phones report the new size late after a rotation: re-measure a few times as it settles
  let early, late;
  const settle = () => {
    resize();
    clearTimeout(early); clearTimeout(late);
    early = setTimeout(resize, 120); late = setTimeout(resize, 400);
  };
  window.addEventListener('orientationchange', settle);
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', settle);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  applyQuality();

  function shake(a) { if (reducedMotion.matches) return; shakeAmp = Math.max(shakeAmp, a*intensity); }
  function zoomPunch(a) { if (reducedMotion.matches) return; punch = Math.max(punch, a*intensity); }
  function setQuality(q) { if (q !== quality) { quality = q; budget.reset(); applyQuality(); } }

  // cinematic camera: match intro fly-over
  let introT = -1, introDur = 0, dbgCam = null;
  const camPair=[new Fuego.Vector3(),new Fuego.Vector3()];
  function setPortrait(fov){
    scene.userData.portrait=fov>0;
    scene.userData.portraitFov=fov;
    camera.fov=fov || baseFov+speedFov;
    camera.updateProjectionMatrix();
  }
  function debugCam(pos, look) {
    dbgCam=pos?camPair:null;
    if(pos){camPair[0].fromArray(pos);camPair[1].fromArray(look);}
  }
  function intro(dur) { introT = 0; introDur = dur; }
  function skipIntro() { if (introT >= 0 && introT < introDur) introT = introDur; }
  // First match without a hitch: build one of each player model behind the loading screen and draw it once with
  // the full pipeline (skinning, shadows, bloom), so shaders are compiled and textures uploaded before play starts.
  function prewarm() {
    if (!assets.ok) return 0;
    const t0 = performance.now(), tmp = [];
    for (let v = 0; v < (quality==='high'?4:2); v++) {
      const pm = makeRealPlayer(v % 2, ' ', v === 0, v);
      posePlayer(pm, { x: -3 + v * 2, z: v % 2 ? -6 : 6, yaw: 0, speed: 0, mvx: 0, mvz: 0, swing: null, prep: null, split: 2, mood: 0, ball: [0, 1, 0] }, 0.016);
      tmp.push(pm);
    }
    setBall([0, 1, 0], true, '', null);
    render(0.016);
    tmp.forEach(removePlayer);
    setBall([0, 0, 0], false);
    return performance.now() - t0;
  }
  const final = new Fuego.Vector3(), fLook = new Fuego.Vector3();
  function cinematic(dt, out, look) {
    if (introT >= 0) {
      introT += dt;
      const k = Math.min(1, introT / introDur), blend=smooth(0.06,1,k);
      const s = teamSign(viewTeam);
      camTargets(final, fLook);
      out.set(s*(4.25-2.8*k),2.15+1.6*k,s*(12.4+1.4*k));
      out.lerp(final,blend);
      look.set(0,1.05,s*6.9).lerp(fLook,blend);
      if (k >= 1) introT = -1;
      return true;
    }
    return false;
  }

  const lookS = new Fuego.Vector3();
  function render(dt, realDt = dt) {
    if (!dbgCam && budget.measure(realDt,quality==='high')) resize();   // the real frame time independent of hit-stop
    updateParticles(dt);
    netUpdate(Math.min(dt, 0.05));
    if(wave[3]>0)wave[3]=Math.max(0,wave[3]-dt);
    fenceUpdate(Math.min(dt, 0.05));
    updateMarks(dt);
    for (const r of ripples) {
      if (!r.m.visible) continue;
      r.t += dt / 0.5;
      if (r.t >= 1) { r.m.visible = false; continue; }
      const sc = (1 + r.t * 5) * r.size; r.m.scale.set(sc, sc, sc); r.m.material.opacity = (1 - r.t) * 0.4;
    }
    const cine = dbgCam ? (tmpV.copy(dbgCam[0]), camLook.copy(dbgCam[1]), true) : cinematic(dt, tmpV, camLook);
    // Read a lob travelling behind the player and hold the wider framing
    // briefly after the glass return. Serve and replay cameras own their shot.
    const sign=teamSign(viewTeam),bz=sign*ballG.position.z;
    const active=!cine && !svBox.visible && ballG.visible && !reducedMotion.matches;
    const targetWidth=!cine && !svBox.visible && ballG.visible && mate ?
      frameWidth(follow,mate,ballG.position,sign,camera.aspect):0;
    widthRead=lerp(widthRead,targetWidth,damp(targetWidth>widthRead?10:2.6,dt));
    const retreat=active?intensity*smooth(6.6,9.3,bz)*smooth(-.7,.95,bz-sign*followZ):0;
    const close=active && volley?intensity*(1-smooth(2,5,Math.abs(bz)))*(1-smooth(3.2,6,Math.abs(followZ))):0;
    backRead=lerp(backRead,retreat,damp(retreat>backRead?14:3.5,dt));
    netRead=lerp(netRead,close,damp(close>netRead?10:4,dt));
    if (!cine) camTargets(tmpV, camLook);
    if (!camReady || cine) { camPos.copy(tmpV); lookS.copy(camLook); camReady = true; }
    else { camPos.lerp(tmpV, damp(3.5, dt)); lookS.lerp(camLook, damp(6, dt)); camLook.copy(lookS); }   // no jerk when the ball turns
    shakeAmp *= Math.exp(-dt * 9); punch *= Math.exp(-dt * 6);
    camera.position.copy(camPos);
    if (punch > 0.001) camera.position.lerp(camLook, punch * 0.1);
    if (shakeAmp > 0.002 && dt > 0) camera.position.add(_shk.set((Math.random() - 0.5) * shakeAmp, (Math.random() - 0.5) * shakeAmp, (Math.random() - 0.5) * shakeAmp * 0.5));
    const targetFov = cine || reducedMotion.matches ? 0 : intensity*1.65 * clamp01((ballSpeed - 12) / 18)+1.85*backRead-1.6*netRead;
    speedFov = lerp(speedFov, targetFov, damp(targetFov > speedFov ? 8 : 4, dt));
    const displayFov=scene.userData.portraitFov || baseFov+speedFov;
    if (Math.abs(camera.fov - displayFov) > 0.005) {
      camera.fov = displayFov;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(camLook);
    if(!cine && !svBox.visible && ballG.visible && !scene.userData.portrait && camera.aspect<1)
      framing.fit(camera,dt,follow,followZ,ballG.position,wallRead,mate);
    else framing.reset();
    scene.userData.cheer=Math.max(0,(scene.userData.cheer||0)-dt*0.83);
    visualTime += dt;
    wind(conditions.windX,visualTime,reducedMotion.matches,sign);
    scene.userData.leanGlass=budget.lean && !dbgCam && !scene.userData.portrait;
    arena.view(camera.position.z);
    display.render(scene,camera,visualTime);
  }

  function knob(o){if(o.pr!==undefined){debugRatio=o.pr;resize();}}
  // world position of a player's left palm (where the server holds the ball), or null for the simple model
  const _lh = new Fuego.Vector3(), _lf = new Fuego.Vector3();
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
  const rkGeo = new Fuego.PlaneGeometry(FACE.x1 - FACE.x0, FACE.y1 - FACE.y0).translate((FACE.x0 + FACE.x1) / 2, (FACE.y0 + FACE.y1) / 2, 0);
  function setUniform(pm,id){
    if(!pm)return;
    const kit=id==='ice'?1:id==='coral'?2:0;
    if(pm.uniform===kit)return;
    pm.uniform=kit;
    // Two players may share the same GLB, colour map and material.
    // Keep this selection on the individual rig, including reflections.
    pm.model?.traverse(o=>{if(o.isSkinnedMesh)o.userData.uniform=kit;});
    pm.accent?.color.setHex(kit===1?0x5de9ff:kit===2?0xff613d:0xffffff);
  }
  function setRacket(pm, r) {
    if (!pm || !pm.paddle || !r) return;
    pm.rkId = r.id;
    if (!pm.real) return;
    if (!pm.rkDecals) {
      // a touch of self-light from the art itself: the face reads in any light, like gloss paint under floodlights
      const mat = new Fuego.MeshStandardMaterial({ transparent: true, alphaTest: 0.35, roughness: 0.38, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.42, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const front = new Fuego.Mesh(rkGeo, mat); front.position.z = -0.021; front.rotation.y = Math.PI;
      const back = new Fuego.Mesh(rkGeo, mat); back.position.z = 0.021;
      pm.paddle.add(front, back);
      pm.rkDecals = { mat, front, back };
    }
    pm.rkDecals.mat.map = pm.rkDecals.mat.emissiveMap = racketTexture(r); pm.rkDecals.mat.needsUpdate = true;
  }
  function dispose() {
    fx.dispose();
    clearTimeout(early); clearTimeout(late);
    window.removeEventListener('resize', resize);
    window.removeEventListener('orientationchange', settle);
    screen.orientation?.removeEventListener?.('change', settle);
    window.visualViewport?.removeEventListener('resize', resize);
    for(const map of lighting)map?.dispose();
    scene.userData.complexions?.dispose();
    turf.dispose();
    for(const sky of Object.values(skies))sky?.dispose();
    arena.dispose();
    display?.dispose();
    const resources = new Set();
    scene.traverse(m => {
      if (m.isInstancedMesh) resources.add(m);
      if (m.geometry) resources.add(m.geometry);
      if (m.skeleton) resources.add(m.skeleton);
      if (m.material) for (const mat of [].concat(m.material)) {
        resources.add(mat);
        for (const tex of Object.values(mat)) if (tex?.isTexture) resources.add(tex);
      }
    });
    resources.forEach(asset => asset.dispose());
  }
  return { dispose, advanceLight, setVenue, setConditions, setUniform, setWrap:fx.setWrap, setStamina:fx.setStamina, setWallHint, setBroadcast,
    cheer, quality: () => quality, metrics:()=>({...display.metrics(),fps:budget.fps,p50:budget.p50,p95:budget.p95,p99:budget.p99,leanGlass:!!scene.userData.leanGlass}), setRacket, leftPalm, setServeBox, CAMW, resize, scene, camera, debugCam, knob, prewarm, skipIntro, loadAssets, netHit, fenceHit, setAim, ballImpact, bounceMark, intro, fps: () => budget.fps, makePlayer, removePlayer, posePlayer, setBall, sparks, ripple, setLanding, setTiming, setPower, setView, setPortrait, setFollow, shake, zoomPunch, render, setQuality };
}

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
// exponential smoothing factor: the same feel at any frame rate and no snap on a long frame
function damp(k, dt) { return 1 - Math.exp(-k * dt); }
function lerp(a, b, t) { return a + (b - a) * t; }
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
