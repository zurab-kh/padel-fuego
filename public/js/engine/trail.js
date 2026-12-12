import * as THREE from 'three';

export function createTrail(scene, camera) {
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
    m.material.forceSinglePass = true;
    m.frustumCulled = false; m.visible = false; scene.add(m);
    return m;
  }
  const flameOuter = makeRibbon(FR), flameCore = makeRibbon(FR), streakRib = makeRibbon(FR);
  streakRib.material.blending = THREE.NormalBlending;
  flameOuter.material.blending = THREE.NormalBlending;   // keeps its colour on the bright turf; only the core glows
  const history = Array.from({length: 64}, () => new Float64Array(4));
  let count = 0;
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

  const top = [[0.38,1.8,1.5,0.82],[0.12,1,1,0.55],[0,0.7,1,0.21],[0,0.4,1,0]];
  const smash = [[2.3,1.55,0.5,0.9],[2.2,0.63,0.04,0.8],[1,0.16,0,0.44],[1,0,0,0]];
  const fire = [[flameOuter,0.15,rampOuter,1],[flameCore,0.055,rampCore,0.5]];
  const regular = [[streakRib,0,rampStreak,0]];
  function clear() {
    flameOuter.visible = flameCore.visible = streakRib.visible = false;
    count = 0;
  }
  function update(p, on, t, speed, kind, spin) {
    const power = kind === 'smash' || kind === 'por3';
    const streak = Math.min(1, Math.max(0, (speed - 6) / 23));
    if (!on && streak < 0.02) return clear();
    if (count && t - history[0][3] > 0.18) clear();
    // Rotate references to fixed slots. The history never grows on high-refresh displays.
    const point = history[history.length - 1];
    for (let i=history.length-1;i>0;i--) history[i] = history[i-1];
    history[0] = point;
    point[0]=p[0]; point[1]=p[1]; point[2]=p[2]; point[3]=t;
    count = Math.min(history.length, count+1);
    const age = on ? 0.23 : 0.045 + streak * (power ? 0.115 : 0.07);
    while (count > 2 && t - history[count-2][3] > age) count--;
    if (count < 2) return;
    flameOuter.visible = flameCore.visible = on;
    streakRib.visible = !on;
    camera.getWorldPosition(_fc);
    const pts = history, n = count;
    regular[0][1] = (power ? 0.065 : 0.044) * Math.sqrt(streak);
    regular[0][2] = power ? smash : spin >= 1.15 ? top : rampStreak;
    regular[0][3] = 1;
    const layers = on ? fire : regular;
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
        for (let o = 0; o <= 4; o += 4) { col[i * 8 + o] = _rc[0]; col[i * 8 + o + 1] = _rc[1]; col[i * 8 + o + 2] = _rc[2]; col[i * 8 + o + 3] = _rc[3]; }
      }
      mesh.geometry.attributes.position.needsUpdate = true; mesh.geometry.attributes.color.needsUpdate = true;
    }
  }
  return { update, clear };
}
