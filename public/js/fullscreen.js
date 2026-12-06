// Browser chrome out of the way when the game is played in a browser tab (not installed on the home screen).
//
//  • Android (Chrome, Samsung Internet, Firefox, Edge…) and iPad: the Fullscreen API. Browsers allow it only from a
//    tap, so it is requested when a match starts and on the first tap after the phone is turned sideways.
//  • iPhone Safari has no Fullscreen API for pages. Its bars collapse when the page is scrolled, so during a match in
//    landscape the page becomes scrollable and a hint asks for one swipe up; once the bars are gone the hint disappears.
//    Only during play: under a scrolled page iOS hit-tests the fixed, scrollable menu screens at the wrong place, so
//    buttons in landscape menus (Создать комнату, Реванш…) would sometimes ignore a tap.
//    Adding the game to the home screen gives a true full screen, and the hint says how.
const doc = document, root = doc.documentElement;
const mm = (q) => window.matchMedia && matchMedia(q).matches;
export const standalone = () => mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') || navigator.standalone === true;
const isIOS = /iP(hone|od|ad)/.test(navigator.platform || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || /iPhone|iPad|iPod/.test(navigator.userAgent);
const canFS = () => !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled) && !!(root.requestFullscreen || root.webkitRequestFullscreen);
const isFS = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);
const land = () => innerWidth > innerHeight;
const touchDevice = () => mm('(pointer: coarse)');

let armed = false, userExited = false, hint = null, dismissed = false, playing = false;

export function requestFullscreen() {
  if (standalone() || !canFS() || isFS()) return Promise.resolve(false);
  try {
    const p = root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen();
    return Promise.resolve(p).then(() => true, () => false);
  } catch (e) { return Promise.resolve(false); }
}
export function exitFullscreen() {
  try { if (doc.exitFullscreen) return doc.exitFullscreen(); if (doc.webkitExitFullscreen) doc.webkitExitFullscreen(); } catch (e) { /* ignore */ }
  return Promise.resolve();
}
export const fullscreenState = () => ({ standalone: standalone(), api: canFS(), on: isFS(), ios: isIOS });

// A match is starting (always from a tap): on a phone or tablet in a browser tab, take the whole screen
export function wantFullscreen() {
  if (!touchDevice() || standalone() || userExited) return;
  if (canFS()) requestFullscreen();
}

// ---- iPhone Safari: swipe-up hint ----
function barsVisible() {
  // in landscape the screen's short side is the full height the page could have; Safari's bars take ~50–90 px
  const full = Math.min(screen.width, screen.height);
  const h = window.visualViewport ? visualViewport.height : innerHeight;
  return h < full * 0.92;
}
function makeHint() {
  const el = doc.createElement('div');
  el.id = 'fsHint';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Во весь экран');
  el.innerHTML = '<div class="fs-card"><div class="fs-hand" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></div>' +
    '<b>Смахни вверх</b><p>Панели Safari спрячутся, и игра займёт весь экран.</p>' +
    '<p class="fs-tip">Ещё лучше — добавить игру на экран «Домой»: <span>Поделиться</span> → <span>На экран «Домой»</span>. Она будет открываться во весь экран, как приложение.</p>' +
    '<button type="button" class="fs-skip">Играть так</button></div>';
  el.querySelector('.fs-skip').addEventListener('click', (e) => { e.stopPropagation(); dismissed = true; try { sessionStorage.setItem('pf_fsHint', '1'); } catch (er) { /* ignore */ } update(); });
  doc.body.appendChild(el);
  return el;
}
function update() {
  if (!isIOS || canFS() || standalone()) return;
  const need = playing && land() && barsVisible();
  // the page can scroll (that is what collapses the bars) only in a match, in landscape, on iPhone Safari
  root.classList.toggle('ios-scroll', playing && land());
  if (!playing && hint && !hint.classList.contains('manual')) hint.classList.remove('on');
  const show = need && !dismissed;
  if (show && !hint) hint = makeHint();
  if (hint) hint.classList.toggle('on', show);
}
// the court is on screen (a match, or its pause menu): only then may the page scroll to hide Safari's bars
export function setPlaying(on) {
  on = !!on;
  if (on === playing) return;
  playing = on;
  if (!on && root.classList.contains('ios-scroll')) { root.classList.remove('ios-scroll'); try { scrollTo(0, 0); } catch (e) { /* ignore */ } }
  update();
}
// the hint, opened on purpose (settings button)
export function showFullscreenHelp() {
  dismissed = false;
  if (!hint) hint = makeHint();
  hint.classList.add('on', 'manual');
  // the bars collapse only by scrolling in landscape: in portrait the swipe does nothing, so say to turn first
  hint.querySelector('b').textContent = land() ? 'Смахни вверх' : 'Поверни телефон и смахни вверх';
  const off = () => { hint.classList.remove('on', 'manual'); };
  hint.querySelector('.fs-skip').addEventListener('click', off, { once: true });
}

export function initFullscreen() {
  try { dismissed = sessionStorage.getItem('pf_fsHint') === '1'; } catch (e) { /* ignore */ }
  root.classList.toggle('in-browser', !standalone());
  const onTurn = () => {
    if (land()) armed = true;
    update();
  };
  // after turning sideways, the first tap anywhere takes the full screen (a tap is required by every browser)
  const tap = () => {
    if (!armed || !land() || isFS() || standalone() || !canFS() || !touchDevice() || userExited) return;
    armed = false;
    requestFullscreen();
  };
  addEventListener('pointerup', tap, { capture: true, passive: true });
  addEventListener('touchend', tap, { capture: true, passive: true });
  const onFS = () => {
    // the player left full screen themselves (back gesture, Esc): respect it until they turn the phone again
    if (!isFS()) { userExited = true; setTimeout(() => { userExited = false; }, 600000); }
    else userExited = false;
  };
  doc.addEventListener('fullscreenchange', onFS);
  doc.addEventListener('webkitfullscreenchange', onFS);
  addEventListener('resize', update);
  addEventListener('orientationchange', () => { userExited = false; setTimeout(onTurn, 300); });
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', () => { userExited = false; onTurn(); });
  if (window.visualViewport) visualViewport.addEventListener('resize', update);
  onTurn();
}
