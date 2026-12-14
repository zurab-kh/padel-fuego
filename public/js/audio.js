// PADEL FUEGO — audio (Creative Claw generated SFX + music) over Web Audio.
export class Sound {
  constructor() {
    this.ctx = null; this.buf = {}; this.enabled = true; this.musicOn = true;
    this.loops = {}; this.mode = 'menu';
  }
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 1 : 0;
    // a gentle bus compressor: a smash over the crowd and a glass knock at once never clip, quiet touches stay audible
    if (this.ctx.createDynamicsCompressor) {
      const k = this.ctx.createDynamicsCompressor();
      k.threshold.value = -14; k.knee.value = 10; k.ratio.value = 4; k.attack.value = 0.002; k.release.value = 0.18;
      this.master.connect(k).connect(this.ctx.destination);
    } else this.master.connect(this.ctx.destination);
    // a notification sound or a call interrupts Web Audio on phones: pick it back up as soon as we are allowed to
    const wake = () => { if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed' && !document.hidden) this.ctx.resume().catch(() => {}); };
    this.ctx.onstatechange = () => setTimeout(wake, 300);
    document.addEventListener('visibilitychange', wake);
    addEventListener('focus', wake);
    const names = ['hit', 'hit2', 'smash', 'glass', 'bounce', 'cheer', 'crowd', 'music', 'mesh', 'post'];
    names.forEach(async (n) => {
      try {
        const r = await fetch('assets/' + n + '.mp3');
        const ab = await r.arrayBuffer();
        this.buf[n] = await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
        if (n === 'music' || n === 'crowd') this.apply();
      } catch (e) { /* audio optional */ }
    });
  }
  unlock() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.05);
  }
  setMusic(on) { this.musicOn = on; this.apply(); }
  setMode(m) { this.mode = m; this.apply(); }
  loop(name) {
    if (this.loops[name] || !this.buf[name]) return this.loops[name];
    const src = this.ctx.createBufferSource(); src.buffer = this.buf[name]; src.loop = true;
    const g = this.ctx.createGain(); g.gain.value = 0;
    src.connect(g).connect(this.master); src.start();
    this.loops[name] = { src, g };
    return this.loops[name];
  }
  apply() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = this.loop('music'), c = this.loop('crowd');
    const mv = !this.musicOn ? 0 : this.mode === 'menu' ? 0.5 : 0.13;
    const cv = this.mode === 'game' ? 0.32 : 0;
    if (m) m.g.gain.setTargetAtTime(mv, t, 0.4);
    if (c) c.g.gain.setTargetAtTime(cv, t, 0.6);
  }
  // Two very short inharmonic modes of the racket face. No samples to
  // load, no new audio context or recurring timer, and no server echo.
  sweetSpot(impact, quality) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || ctx.state !== 'running' || quality !== 'perfect' || !impact) return;
    const miss = Math.hypot(impact.x, impact.y);
    if (!(miss < .022) || !Number.isFinite(impact.impulse) || impact.impulse <= 0) return;
    const t = ctx.currentTime;
    if (t < this.sweetUntil) return;
    this.sweetUntil = t + .095;
    const force = Math.min(1, impact.impulse / 2.25);
    const peak = (.074 + .10 * force) * (1 - .5 * (miss / .022) ** 2);
    const tone = (hz, volume, duration) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz * (1.14 + .14 * force), t);
      osc.frequency.exponentialRampToValueAtTime(hz, t + duration * .36);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(volume, t + .0016);
      gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + duration + .002);
    };
    tone(768, peak, .068);
    tone(2130, peak * (.35 + .26 * force), .034);
  }
  // A short two-note cue above the crowd, rising on a win.
  score(won) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || ctx.state !== 'running') return;
    const notes = won ? [659.25, 987.77] : [392, 293.66];
    for (let i = 0; i < notes.length; i++) {
      const t = ctx.currentTime + 0.085 * i;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = notes[i];
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.29);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.3);
    }
  }
  // pos: { pan -1…1 (left…right on screen), far 0…1 (our end … the far end) } — a far sound is quieter and duller
  play(name, vol = 1, rate = 1, pos = null) {
    if (!this.ctx || !this.buf[name] || !this.enabled || this.ctx.state !== 'running') return;
    const s = this.ctx.createBufferSource(); s.buffer = this.buf[name];
    s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol * (pos ? 1 - 0.4 * pos.far : 1);
    let out = s.connect(g);
    if (pos) {
      if (pos.far > 0.05) {
        const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.value = 16000 - 11000 * pos.far; lp.Q.value = 0.5;
        out = out.connect(lp);
      }
      if (this.ctx.createStereoPanner && pos.pan) {
        const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-0.75, Math.min(0.75, pos.pan));
        out = out.connect(p);
      }
    }
    out.connect(this.master); s.start();
  }
}
