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
    this.master.connect(this.ctx.destination);
    // a notification sound or a call interrupts Web Audio on phones: pick it back up as soon as we are allowed to
    const wake = () => { if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed' && !document.hidden) this.ctx.resume().catch(() => {}); };
    this.ctx.onstatechange = () => setTimeout(wake, 300);
    document.addEventListener('visibilitychange', wake);
    addEventListener('focus', wake);
    const names = ['hit', 'smash', 'glass', 'bounce', 'cheer', 'crowd', 'music', 'mesh', 'post'];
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
  play(name, vol = 1, rate = 1) {
    if (!this.ctx || !this.buf[name] || !this.enabled) return;
    const s = this.ctx.createBufferSource(); s.buffer = this.buf[name];
    s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol;
    s.connect(g).connect(this.master); s.start();
  }
}
