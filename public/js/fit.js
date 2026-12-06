// Adaptive layout for every screen: phones (compact → Pro Max), foldables, tablets and desktops, in both
// orientations. It classifies the viewport, then sets two scale factors that the CSS uses through `zoom`:
//   --k   menus and screens: sized against a reference phone (400 wide in portrait, 400 tall in landscape)
//   --hk  the in-game HUD (score, FUEGO meter, joystick): grows on tablets, never shrinks below phone size
// Screens that must not scroll (menu, pause) are then measured, and their own scale is reduced until they fit.
const root = document.documentElement;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const NOSCROLL = ['menu', 'pause'];

let probe = null;
function insets() {
  if (!probe) {
    probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:var(--sat,0px) var(--sar,0px) var(--sab,0px) var(--sal,0px)';
    document.body.appendChild(probe);
  }
  const s = getComputedStyle(probe);
  return { t: parseFloat(s.paddingTop) || 0, r: parseFloat(s.paddingRight) || 0, b: parseFloat(s.paddingBottom) || 0, l: parseFloat(s.paddingLeft) || 0 };
}

export const fit = { k: 1, hk: 1, lay: 'port', form: 'phone' };

// When the layout moves (rotation, resize), a tap aimed at the old layout must not press whatever button is
// under the finger now: clicks whose touch began before the move, or that land right after it, are dropped.
let layoutKey = '', layoutAt = -1e9, downAt = -1e9;
function classify() {
  const w = innerWidth, h = innerHeight, ins = insets();
  const uw = Math.max(1, w - ins.l - ins.r), uh = Math.max(1, h - ins.t - ins.b);
  const land = w > h * 1.12;
  // only a real turn of the phone counts (portrait ↔ landscape). iOS reports late or in-between sizes for a while
  // after a rotation and while Safari's bars move; treating every width change as a new layout swallowed taps on
  // buttons in landscape. The on-screen keyboard changes only the height and never counts.
  const key = land ? 'land' : 'port';
  if (layoutKey && key !== layoutKey) { layoutAt = performance.now(); window.dispatchEvent(new Event('pf-relayout')); }
  layoutKey = key;
  const short = Math.min(w, h);
  const form = short < 520 ? 'phone' : (matchMedia('(pointer: fine)').matches && short >= 700 ? 'desk' : 'tablet');
  // reference layouts: a 400×820 phone in portrait, an 860×400 phone in landscape
  const k = land ? clamp(Math.min(uh / 400, uw / 860), 0.7, 1.4) : clamp(Math.min(uw / 400, uh / 800), 0.7, 1.5);
  const hk = clamp(short / 410, 1, 1.45);
  fit.k = +k.toFixed(3); fit.hk = +hk.toFixed(3); fit.lay = land ? 'land' : 'port'; fit.form = form;
  root.dataset.lay = fit.lay;
  root.dataset.form = form;
  root.style.setProperty('--k', fit.k);
  root.style.setProperty('--hk', fit.hk);
}

// Shrink a non-scrolling screen until its content fits the visible area. Content size is the union of the
// children's boxes (in screen pixels, zoom included), minus any entrance-animation offset still in flight.
function contentBox(inner, z) {
  let t = Infinity, b = -Infinity, w = 0;
  const kids = [];
  const collect = (el) => { for (const c of el.children) { const d = getComputedStyle(c).display; if (d === 'contents') collect(c); else if (d !== 'none') kids.push(c); } };
  collect(inner);   // wrappers with display:contents have no box of their own: measure what is inside them
  for (const c of kids) {
    const cs = getComputedStyle(c);
    const q = c.getBoundingClientRect();
    if (!q.width && !q.height) continue;
    const ty = (parseFloat((cs.translate || '').split(' ')[1]) || 0) * z;
    t = Math.min(t, q.top - ty); b = Math.max(b, q.bottom - ty);
    // width from layout, not the painted box: a skewed full-width logo pokes out a few px at every zoom, and
    // measuring that made the menu shrink on every pass (~78 % on a normal phone)
    w = Math.max(w, c.offsetWidth, c.scrollWidth);
  }
  return t === Infinity ? { h: 0, w: 0 } : { h: b - t, w: Math.max(w, inner.scrollWidth) * z };
}
function fitScreen(el) {
  const inner = el.querySelector('.screen-inner');
  if (!inner) return;
  inner.style.removeProperty('--k');
  const cs = getComputedStyle(el);
  const avail = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const availW = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  let kf = 1;
  for (let i = 0; i < 4; i++) {
    const box = contentBox(inner, fit.k * kf);
    // (margins sit outside the boxes: the screen's own scroll height catches what the box union misses)
    const over = Math.max(box.h / avail, box.w / availW, el.scrollHeight / Math.max(1, el.clientHeight));
    if (over <= 1.004) break;
    kf = Math.max(0.6 / fit.k, (kf / over) * 0.99);
    inner.style.setProperty('--k', (fit.k * kf).toFixed(3));
  }
}

let raf = 0;
export function refit() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    classify();
    for (const id of NOSCROLL) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) fitScreen(el);
    }
  });
}

function guardInput() {
  addEventListener('pointerdown', () => { downAt = performance.now(); }, { capture: true });
  addEventListener('click', (e) => {
    const now = performance.now();
    if (downAt < layoutAt || now - layoutAt < 300) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, { capture: true });
  // no pinch / double-tap zoom anywhere in the game (iOS ignores the viewport tag and touch-action for pinch)
  const stop = (e) => e.preventDefault();
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, stop, { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
  document.addEventListener('dblclick', stop, { passive: false });
  addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  // already zoomed somehow: snap back to 1x
  const vp = document.querySelector('meta[name=viewport]');
  if (window.visualViewport && vp) visualViewport.addEventListener('resize', () => {
    if (visualViewport.scale > 1.01) { const c = vp.content; vp.content = c + ',minimum-scale=1'; setTimeout(() => { vp.content = c; }, 60); }
  });
}

export function initFit() {
  guardInput();
  classify();
  refit();
  addEventListener('resize', refit);
  addEventListener('orientationchange', () => { refit(); setTimeout(refit, 250); setTimeout(refit, 700); });
  if (window.visualViewport) visualViewport.addEventListener('resize', refit);
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', refit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
  // a screen being shown: fit it on the next frame
  const mo = new MutationObserver(refit);
  for (const id of NOSCROLL) { const el = document.getElementById(id); if (el) mo.observe(el, { attributes: true, attributeFilter: ['class'] }); }
  window.__pfFit = fit;
}
