// Fuego runtime. Time is in seconds except browser timestamps and gaps (ms).
// The match clock stays authoritative. Only the local presentation clock can slow down.
export class FrameClock {
  constructor(now = 0) {
    this.last = this.sim = now;
    this.gaps = new Float64Array(31).fill(1000 / 60);
    this.sorted = new Float64Array(31);
    this.cursor = 0;
    this.until = this.slowStart = 0;
    this.rate = 1;
    this.sample = { t: now, dt: 0, gap: 0, median: 0, hitchMs: 80, hitch: false };
  }

  resetSimulation(t) { this.sim = t; this.until = 0; }

  slow(t, duration, rate) {
    this.slowStart = t;
    this.until = t + duration * 1000;
    this.rate = Math.max(0, Math.min(1, rate));
  }

  tick(t, limit = false) {
    const gap = t - this.last;
    if (gap <= 0 || (limit && gap < 10)) return null;
    this.last = t;
    this.gaps[this.cursor++ % this.gaps.length] = Math.min(gap, 1000);
    this.sorted.set(this.gaps);
    this.sorted.sort();
    const f = this.sample;
    f.t = t;
    f.gap = gap;
    f.median = this.sorted[15];
    f.hitchMs = Math.max(80, f.median * 2.5);
    f.hitch = gap > f.hitchMs;
    f.dt = Math.min(0.05, gap / 1000);
    return f;
  }

  // Account for fractional frames at both ends of a short impact.
  lostSeconds(f, online) {
    if (online || this.rate === 1) return 0;
    const overlap = Math.min(f.t, this.until) - Math.max(f.t - f.dt * 1000, this.slowStart);
    return Math.max(0, overlap) * (1 - this.rate) / 1000;
  }

  advance(t, now, lost, update) {
    const elapsed = Math.max(0, Math.min(0.25, (t - this.sim) / 1000) - lost);
    this.sim = t;
    const count = Math.max(1, Math.ceil(elapsed / 0.04));
    const step = elapsed / count;
    for (let k = count - 1; k >= 0; --k) update(step, now - k * step, k === 0 ? elapsed : 0);
    return elapsed;
  }
}

// One owner for RAF, the clock and the active renderer. start/stop are idempotent.
export class FuegoEngine {
  constructor({ clock, view, update, input, scheduler = window, online = null, active = null }) {
    this.clock = clock;
    this.view = view;
    this.scheduler = scheduler;
    this.id = null;
    this.disposed = false;
    this.online = online;
    this.active = active;
    this.lastRAF = 0;
    this.rescued = 0;
    this.watch = null;
    this.frame = () => {
      this.id = scheduler.requestAnimationFrame(this.frame);
      this.lastRAF = performance.now();
      this.step(true);
    };
    this.step = draw => {
      // Poll holds before the frame cap. Touch gestures stay responsive on 120 Hz phones.
      const t = performance.now();
      if (draw) input(t);
      if (active && t-clock.last < 7.8) return;
      const f = clock.tick(t, view.quality() !== 'high');
      if (!f) return;
      const drawDt = update(f);
      // Only a displayed frame counts towards the render budget. Network
      // catch-up ticks may have advanced the simulation clock in between.
      if(draw && drawDt!=null){
        const gap=this.lastDraw==null?0:(t-this.lastDraw)/1000;
        this.lastDraw=t;
        view.render(drawDt,gap);
      }else if(draw)this.lastDraw=null;
    };
  }
  start() {
    if (this.disposed || this.id !== null) return;
    this.id = this.scheduler.requestAnimationFrame(this.frame);
    // Some compositors stop RAF even while a game reports itself visible.
    // Keep this separate from the benchmark (which counts real RAF only).
    this.lastRAF=performance.now();
    this.lastDraw=null;
    if(this.online || this.active)this.watch=this.scheduler.setInterval(()=>{
      const now=performance.now(), gap=now-this.clock.last;
      if(this.active?.() && now-this.lastRAF>90 && gap>12) {
        this.rescued++; this.step(true);
      } else if(this.online?.() && gap>=75)this.step(false);
    },this.active?16:40);
  }
  stop() {
    if (this.watch !== null) this.scheduler.clearInterval(this.watch);
    this.watch = null;
    if (this.id !== null) this.scheduler.cancelAnimationFrame(this.id);
    this.id = null;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.view.dispose();
  }
}
