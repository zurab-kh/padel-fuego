import * as F from './core/index.js';
import { C } from '../physics.js';
import { canvasTex, seededRandom } from './textures.js';

export function addTurf(court) {
  const random = seededRandom(127);
  const floorTex = canvasTex(1024, 2048, (g, W, H) => {
    const gr = g.createRadialGradient(W/2, H/2, 0, W/2, H/2, H*0.61);
    gr.addColorStop(0, '#037e9e'); gr.addColorStop(0.52, '#046e97'); gr.addColorStop(1, '#044461');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 20; k++) { g.fillStyle = k % 2 ? 'rgba(255,255,255,0.022)' : 'rgba(0,10,50,0.035)'; g.fillRect(0, k * H / 20, W, H / 20); }
    // worn, sandier patches where players live: behind the service lines and at the baselines
    const wear = (cx, cy, rx, ry, a) => { const rg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry)); rg.addColorStop(0, `rgba(170,190,225,${a})`); rg.addColorStop(1, 'rgba(170,190,225,0)'); g.save(); g.translate(cx, cy); g.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry)); g.translate(-cx, -cy); g.fillStyle = rg; g.fillRect(0, 0, W, H); g.restore(); };
    for (const yy of [0.1, 0.9]) for (const xx of [0.3, 0.7]) wear(W * xx, H * yy, W * 0.22, H * 0.06, 0.13);
    for (const yy of [0.33, 0.67]) for (const xx of [0.3, 0.7]) wear(W * xx, H * yy, W * 0.2, H * 0.05, 0.07);
    for (let i = 0; i < 60000; i++) { const r = random(); g.fillStyle = r < 0.45 ? `rgba(255,255,255,${random() * 0.06})` : r < 0.9 ? `rgba(0,10,60,${random() * 0.07})` : `rgba(210,200,170,${random() * 0.1})`; g.fillRect(random() * W, random() * H, 1 + random() * 2, 2 + random() * 2); }
    const s = W / 10, Y = (z) => (z + 10) * s, X = (x) => (x + 5) * s;
    g.strokeStyle = '#e9fcff'; g.lineWidth = 6;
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
      let x = random() * N, y = random() * N; const a = Math.PI / 2 + (random() - 0.5) * 1.1, l = 3 + random() * 6, h = 0.5 + random() * 0.5;
      for (let k = 0; k < l; k++) { add(Math.round(x), Math.round(y), h * (1 - k / l * 0.4)); x += Math.cos(a); y += Math.sin(a); }
    }
    for (let i = 0; i < 9000; i++) add(Math.floor(random() * N), Math.floor(random() * N), -0.35 * random()); // sand between the blades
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
    const tn = new F.CanvasTexture(cv), tr = new F.CanvasTexture(cvR);
    for (const t of [tn, tr]) { t.wrapS = t.wrapT = F.RepeatWrapping; t.repeat.set(14, 28); t.anisotropy = 8; }
    return { tn, tr };
  })();
  const floor = new F.Mesh(new F.PlaneGeometry(10, 20), new F.MeshStandardMaterial({ map: floorTex, normalMap: turfN.tn, normalScale: new F.Vector2(0.42, 0.42), roughnessMap: turfN.tr, roughness: 0.91, metalness: 0, envMapIntensity: 0.48 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; court.add(floor);
  // Paint is the only part of the linear albedo with a bright red channel.
  // Read the existing texture sample so line radiance follows filtering and wear.
  floor.material.userData.fuego = 2;


  const apronMap = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#090f22';
    g.fillRect(0, 0, w, h);
    // pools of bounced light surrounding the playing surface
    for (const sign of [-1, 1]) {
      const col = sign < 0 ? '241,92,32' : '5,176,236';
      for (const y of [0.27, 0.73]) {
        const x = w * (0.5 + sign * 0.29);
        const pool = g.createRadialGradient(x, h*y, 0, x, h*y, 305);
        pool.addColorStop(0, 'rgba(' + col + ',.33)');
        pool.addColorStop(1, 'rgba(' + col + ',0)');
        g.fillStyle = pool;
        g.fillRect(0, 0, w, h);
      }
    }
    for (let i=0; i<3; i++) {
      const x = 225 - i * 8, y = 116 - i * 6;
      g.strokeStyle = 'rgba(126,185,219,' + (0.35 - i*0.1) + ')';
      g.lineWidth = i === 0 ? 2 : 1;
      g.beginPath();
      g.roundRect(x, y, w-2*x, h-2*y, 38 + i * 6);
      g.stroke();
    }
  });
  const apron = new F.Mesh(new F.PlaneGeometry(23.4, 29.6),
    new F.MeshStandardMaterial({ map: apronMap, roughness: 0.64, metalness: 0.16, envMapIntensity: 0.38 }));
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.012;
  apron.receiveShadow = true;
  court.add(apron);

  function detail(level) {
    const detailed = level !== 'low';
    if (detailed === !!floor.material.normalMap) return;
    floor.material.normalMap = detailed ? turfN.tn : null;
    floor.material.roughnessMap = detailed ? turfN.tr : null;
    floor.material.needsUpdate = true;
  }
  // Bind the pair atomically so a slow normal map can never be replaced
  // by a cached white texture. Keep the painted apron on decode failure.
  let stone, hall=false, disposed=false;
  function applyApron(){
    const use=hall && stone?.image && stone.detail.image;
    apron.material.map=use?stone:apronMap;
    apron.material.userData.fuego=use?11:1;
  }
  function venue(city){
    hall=city===3;
    if(hall && !stone){
      stone=new F.CanvasTexture(null);
      stone.detail=new F.CanvasTexture(null);
      stone.colorSpace=F.SRGBColorSpace;
      stone.wrapS=stone.wrapT=F.RepeatWrapping;
      stone.repeat.set(23.4/4.2,29.6/4.2);
      for(const [texture,name] of [[stone,'diff'],[stone.detail,'nor_gl']]){
        const image=new Image();
        image.onload=()=>{if(!disposed){texture.image=image;applyApron();}};
        image.src='assets/stone/stone_'+name+'.jpg';
      }
    }
    applyApron();
  }
  function dispose(){
    disposed=true;stone?.detail.dispose();stone?.dispose();apronMap.dispose();
  }
  return { detail, venue, dispose, fibers: turfN.tn };
}

export function courtGlass() {
  // A single pane is enough. Grazing angles catch the arena lights while a
  // straight-on view through the back wall stays clear for reading play.
  const mat = new F.MeshStandardMaterial({
    color: 0x67b4c6, roughness: 0.14, metalness: 0.22, transparent: true,
    opacity: 0.068, envMapIntensity: 1.5, side: F.DoubleSide, depthWrite: false
  });
  mat.userData.fuego = 3;
  mat.forceSinglePass = true;

  return mat;
}
