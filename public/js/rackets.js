// PADEL FUEGO — rackets: catalog, progression (XP → levels → unlocks) and the procedural face art shared by
// the 3D paddle (as a decal on both faces) and the 2D cards in the locker.
//
// Stats run -2..+2 (0 = the starter). They are trade-offs, not upgrades: a power frame loses control, a control
// frame loses pace. Later rackets add at most a couple of points in total, so skill still wins matches.
//   pow  pace of drives, volleys, smashes and serves      (±3.5 % per point)
//   ctl  accuracy: smaller error on non-perfect shots    (±9 % per point)
//   spn  more topspin on topspin shots, more backspin on cut shots
//   swt  sweet spot: a wider PERFECT / good window
//   fue  FUEGO fills faster                              (±12 % per point)
export const RACKETS = [
  { id: 'start', name: 'Inicio', lvl: 1, st: { pow: 0, ctl: 0, spn: 0, swt: 0, fue: 0 }, desc: 'Ровная во всём и прощает ошибки — с неё начинают все.', d: { a: '#14284d', b: '#22d3ff', c: '#e9f6ff', pat: 'stripes', frame: '#1f2a44', ink: '#22d3ff' } },
  { id: 'cohete', name: 'Cohete', lvl: 2, st: { pow: 2, ctl: -1, spn: 0, swt: -1, fue: 0 }, desc: 'Ракета: самые быстрые удары, но меньше точности и узкая «сладкая зона».', d: { a: '#3a0b0b', b: '#ff4d2e', c: '#ffd23f', pat: 'speed', frame: '#2a1010', ink: '#ffd23f' } },
  { id: 'hielo', name: 'Hielo', lvl: 3, st: { pow: -1, ctl: 2, spn: 0, swt: 1, fue: 0 }, desc: 'Лёд: мяч летит ровно туда, куда целишься. Чуть медленнее.', d: { a: '#0b2a3d', b: '#7fe9ff', c: '#ffffff', pat: 'hex', frame: '#163247', ink: '#bff3ff' } },
  { id: 'torbellino', name: 'Torbellino', lvl: 5, st: { pow: -1, ctl: 0, spn: 2, swt: 0, fue: 0 }, desc: 'Вихрь: тяжёлый топспин и злая подрезка — мяч ныряет и умирает у стекла.', d: { a: '#1d0b3a', b: '#a24bff', c: '#ff7ad9', pat: 'swirl', frame: '#241040', ink: '#ff9be6' } },
  { id: 'fuego', name: 'Fuego', lvl: 7, st: { pow: 1, ctl: -1, spn: 0, swt: -1, fue: 2 }, desc: 'Огонь: шкала FUEGO наполняется заметно быстрее. Для тех, кто живёт огненными ударами.', d: { a: '#1a0606', b: '#ff2d8a', c: '#ff7a1a', pat: 'flames', frame: '#200a0a', ink: '#ffd23f' } },
  { id: 'carbono', name: 'Carbono', lvl: 9, st: { pow: 1, ctl: 1, spn: 0, swt: -1, fue: 0 }, desc: 'Карбон: сильная и точная, но «сладкая зона» узкая — требует точного попадания.', d: { a: '#0c0d10', b: '#3a3f4a', c: '#c8ccd6', pat: 'carbon', frame: '#121418', ink: '#e8ecf4' } },
  { id: 'neon', name: 'Neón', lvl: 12, st: { pow: -1, ctl: 1, spn: 1, swt: 1, fue: 0 }, desc: 'Неон: большая «сладкая зона» и вращение — для техничной игры у сетки.', d: { a: '#06140f', b: '#3dffa2', c: '#ff2d8a', pat: 'grid', frame: '#0c1f18', ink: '#3dffa2' } },
  { id: 'oro', name: 'Oro', lvl: 15, st: { pow: 1, ctl: 1, spn: 1, swt: 0, fue: 0 }, desc: 'Золото: чуть больше силы, контроля и вращения — без минусов. Награда за путь до 15-го уровня.', d: { a: '#2a1c05', b: '#ffd23f', c: '#fff3c4', pat: 'gold', frame: '#3a2808', ink: '#2a1c05' } },
];
export const STAT_NAMES = { pow: 'Сила', ctl: 'Контроль', spn: 'Вращение', swt: 'Сладкая зона', fue: 'FUEGO' };
export const racketById = (id) => RACKETS.find((r) => r.id === id) || RACKETS[0];

// ---------------------------------------------------------------- progression
// XP to go from level L to L+1: 100, 140, 180, … (level 15 after ~20 matches)
export const xpForLevel = (L) => 100 + (L - 1) * 40;
export function levelOf(xp) {
  let L = 1, need = xpForLevel(1), left = Math.max(0, xp | 0);
  while (left >= need && L < 50) { left -= need; L++; need = xpForLevel(L); }
  return { level: L, into: left, need };
}
// XP for a finished match from its stats
export function matchXP(st, { won, diff, online }) {
  const parts = [];
  const add = (label, v) => { if (v > 0) parts.push([label, Math.round(v)]); };
  add('Матч сыгран', 30);
  if (won) add('Победа', 80);
  add('Выигранные очки', (st.won || 0) * 4);
  add('PERFECT-удары', (st.perfect || 0) * 2);
  add('Виннеры', (st.winners || 0) * 3);
  add('Эйсы', (st.aces || 0) * 5);
  add('Бахады', (st.bajadas || 0) * 3);
  add('Лучший розыгрыш', Math.min(30, st.maxRally || 0));
  const k = (diff === 0 ? 0.8 : diff === 2 ? 1.4 : 1) * (online ? 1.2 : 1);
  const raw = parts.reduce((a, p) => a + p[1], 0);
  return { total: Math.round(raw * k), parts, mult: k };
}

// ---------------------------------------------------------------- face art
// Face outline (paddle local, metres): half-width by height, measured on the model; y 0.15 → 0.405
export const OUT = [[0.15, 0.062], [0.17, 0.077], [0.2, 0.098], [0.25, 0.117], [0.3, 0.125], [0.35, 0.116], [0.38, 0.098], [0.395, 0.08], [0.405, 0.05]];
export const FACE = { x0: -0.125, x1: 0.125, y0: 0.15, y1: 0.41 };
export const hwAt = (y) => {
  if (y <= OUT[0][0]) return OUT[0][1];
  for (let i = 1; i < OUT.length; i++) if (y <= OUT[i][0]) { const [ya, a] = OUT[i - 1], [yb, b] = OUT[i]; return a + (b - a) * (y - ya) / (yb - ya); }
  return 0;
};
// trace the face outline in canvas space (w×h canvas covering FACE), inset by `ins` metres
function facePath(g, w, h, ins = 0) {
  const sx = w / (FACE.x1 - FACE.x0), sy = h / (FACE.y1 - FACE.y0);
  const X = (x) => (x - FACE.x0) * sx, Y = (y) => h - (y - FACE.y0) * sy;
  g.beginPath();
  const N = 40, ys = [];
  for (let i = 0; i <= N; i++) ys.push(FACE.y0 + 0.004 + ins + (0.403 - ins - (FACE.y0 + 0.004 + ins)) * i / N);
  ys.forEach((y, i) => { const x = Math.max(0, hwAt(y) - ins); i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)); });
  for (let i = ys.length - 1; i >= 0; i--) { const y = ys[i]; g.lineTo(X(-Math.max(0, hwAt(y) - ins)), Y(y)); }
  g.closePath();
}

// paint one face: base gradient, pattern, drilled holes, small wordmark
export function paintFace(g, w, h, r) {
  const d = r.d;
  g.clearRect(0, 0, w, h);
  g.save();
  facePath(g, w, h, 0.006); g.clip();
  const gr = g.createLinearGradient(0, h, w, 0); gr.addColorStop(0, d.a); gr.addColorStop(0.55, d.a); gr.addColorStop(1, d.b);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  pattern(g, w, h, d);
  // holes: the drilled grid every padel racket has
  g.fillStyle = 'rgba(0,0,0,0.55)';
  const hs = w / 13;
  for (let yy = h * 0.12; yy < h * 0.95; yy += hs) for (let xx = (Math.round(yy / hs) % 2 ? hs / 2 : 0) + hs * 0.5; xx < w; xx += hs) {
    if (Math.hypot(xx - w / 2, yy - h * 0.52) > w * 0.42) continue;
    g.beginPath(); g.arc(xx, yy, w * 0.011, 0, Math.PI * 2); g.fill();
  }
  // wordmark low on the face
  g.fillStyle = d.ink; g.globalAlpha = 0.9;
  g.font = `900 ${Math.round(w * 0.085)}px Rubik, system-ui, sans-serif`; g.textAlign = 'center';
  g.fillText(r.name.toUpperCase(), w / 2, h * 0.86);
  g.globalAlpha = 1;
  g.restore();
  // rim highlight
  g.strokeStyle = d.b; g.lineWidth = w * 0.018; facePath(g, w, h, 0.007); g.stroke();
}

function pattern(g, w, h, d) {
  g.save();
  switch (d.pat) {
    case 'stripes':
      g.strokeStyle = d.b; g.globalAlpha = 0.55; g.lineWidth = w * 0.05;
      for (let k = -2; k < 6; k++) { g.beginPath(); g.moveTo(k * w * 0.28, h); g.lineTo(k * w * 0.28 + w * 0.9, 0); g.stroke(); }
      g.strokeStyle = d.c; g.globalAlpha = 0.35; g.lineWidth = w * 0.012;
      for (let k = -2; k < 6; k++) { g.beginPath(); g.moveTo(k * w * 0.28 + w * 0.06, h); g.lineTo(k * w * 0.28 + w * 0.96, 0); g.stroke(); }
      break;
    case 'speed':
      for (let k = 0; k < 14; k++) {
        const y = h * (0.1 + k * 0.06), len = w * (0.3 + ((k * 37) % 11) / 16);
        const gr = g.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, d.c); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.strokeStyle = gr; g.lineWidth = h * (0.012 + (k % 3) * 0.008); g.beginPath(); g.moveTo(w * 0.05, y); g.lineTo(w * 0.05 + len, y - len * 0.25); g.stroke();
      }
      break;
    case 'hex': {
      g.strokeStyle = d.b; g.globalAlpha = 0.5; g.lineWidth = w * 0.008;
      const s = w * 0.07;
      for (let row = 0; row < 16; row++) for (let col = 0; col < 10; col++) {
        const cx = col * s * 1.75 + (row % 2) * s * 0.87, cy = row * s * 1.5;
        g.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; const px = cx + s * Math.cos(a), py = cy + s * Math.sin(a); i ? g.lineTo(px, py) : g.moveTo(px, py); } g.closePath(); g.stroke();
      }
      g.globalAlpha = 0.6; const gl = g.createRadialGradient(w * 0.7, h * 0.3, 0, w * 0.7, h * 0.3, w * 0.6); gl.addColorStop(0, 'rgba(255,255,255,0.5)'); gl.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gl; g.fillRect(0, 0, w, h);
      break;
    }
    case 'swirl':
      g.lineWidth = w * 0.03;
      for (let k = 0; k < 7; k++) { g.strokeStyle = k % 2 ? d.c : d.b; g.globalAlpha = 0.55; g.beginPath(); for (let t = 0; t < 7; t += 0.05) { const rr = w * 0.04 * t + k * w * 0.02; const x = w / 2 + rr * Math.cos(t + k), y = h * 0.5 + rr * Math.sin(t + k); t ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
      break;
    case 'flames': {
      for (let k = 0; k < 9; k++) {
        const x0 = w * (0.02 + k * 0.12), hh = h * (0.45 + ((k * 53) % 7) / 14);
        const gr = g.createLinearGradient(0, h, 0, h - hh); gr.addColorStop(0, d.c); gr.addColorStop(0.6, d.b); gr.addColorStop(1, 'rgba(255,45,138,0)');
        g.fillStyle = gr; g.globalAlpha = 0.85;
        g.beginPath(); g.moveTo(x0, h); g.quadraticCurveTo(x0 + w * 0.12, h - hh * 0.5, x0 + w * 0.05, h - hh); g.quadraticCurveTo(x0 + w * 0.2, h - hh * 0.45, x0 + w * 0.16, h); g.closePath(); g.fill();
      }
      break;
    }
    case 'carbon': {
      const s = w * 0.04;
      for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
        const on = ((x / s) + (y / s)) % 2 < 1;
        const gr = g.createLinearGradient(x, y, x + (on ? s : 0), y + (on ? 0 : s)); gr.addColorStop(0, '#16181d'); gr.addColorStop(0.5, '#3a3f4a'); gr.addColorStop(1, '#16181d');
        g.fillStyle = gr; g.fillRect(x, y, s, s);
      }
      g.strokeStyle = d.c; g.globalAlpha = 0.8; g.lineWidth = w * 0.012; g.beginPath(); g.moveTo(0, h * 0.62); g.lineTo(w, h * 0.38); g.stroke();
      break;
    }
    case 'grid':
      g.strokeStyle = d.b; g.globalAlpha = 0.6; g.lineWidth = w * 0.006;
      for (let x = 0; x < w; x += w / 12) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = 0; y < h; y += w / 12) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.globalAlpha = 0.85; g.strokeStyle = d.c; g.lineWidth = w * 0.03; g.beginPath(); g.moveTo(w * 0.1, h * 0.7); g.lineTo(w * 0.45, h * 0.35); g.lineTo(w * 0.6, h * 0.5); g.lineTo(w * 0.92, h * 0.15); g.stroke();
      break;
    case 'gold': {
      const gr = g.createRadialGradient(w * 0.35, h * 0.3, 0, w * 0.5, h * 0.5, w * 0.8); gr.addColorStop(0, '#fff7d6'); gr.addColorStop(0.35, '#ffd23f'); gr.addColorStop(0.75, '#b8860b'); gr.addColorStop(1, '#5a3d06');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(90,61,6,0.45)'; g.lineWidth = w * 0.01;
      for (let k = 0; k < 8; k++) { g.beginPath(); g.arc(w / 2, h * 0.5, w * (0.08 + k * 0.06), 0, Math.PI * 2); g.stroke(); }
      break;
    }
  }
  g.restore();
}

// a whole racket for the UI cards: face + throat + handle, drawn upright in a w×h canvas
export function paintRacketCard(g, w, h, r, locked = false) {
  g.clearRect(0, 0, w, h);
  const fw = w * 0.86, fh = fw * (FACE.y1 - FACE.y0) / (FACE.x1 - FACE.x0);
  const ox = (w - fw) / 2, oy = h * 0.04;
  // handle and throat
  g.fillStyle = r.d.frame;
  const hx = w / 2;
  g.beginPath(); g.moveTo(hx - fw * 0.2, oy + fh * 0.93); g.quadraticCurveTo(hx, oy + fh * 1.12, hx + fw * 0.2, oy + fh * 0.93); g.lineTo(hx + fw * 0.07, oy + fh * 1.18); g.lineTo(hx - fw * 0.07, oy + fh * 1.18); g.closePath(); g.fill();
  g.fillStyle = '#e9eef8'; g.fillRect(hx - fw * 0.075, oy + fh * 1.16, fw * 0.15, h - (oy + fh * 1.16) - h * 0.03);
  g.fillStyle = r.d.b; g.fillRect(hx - fw * 0.075, h - h * 0.07, fw * 0.15, h * 0.04);
  // frame then face art
  g.save(); g.translate(ox, oy);
  g.fillStyle = r.d.frame; facePath(g, fw, fh, -0.004); g.fill();
  paintFace(g, fw, fh, r);
  g.restore();
  if (locked) { g.fillStyle = 'rgba(6,10,24,0.62)'; g.fillRect(0, 0, w, h); }
}
