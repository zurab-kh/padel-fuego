// Resolution is controlled by wall time, independent of replay speed and hit-stop.
// Sustained load costs resolution. A long pause or individual spike does not.
export class FrameBudget {
  constructor() {
    this.scale = 1;
    this.fps = 60;
    this.elapsed = 0;
    this.samples = 0;
    this.slowWindows = 0;
    this.fastWindows = 0;
  }

  measure(dt) {
    if (!(dt > 0) || dt > 0.1) return false;
    this.elapsed += dt;
    this.samples++;
    if (this.elapsed < 1) return false;
    this.fps = this.samples / this.elapsed;
    this.elapsed = this.samples = 0;
    this.slowWindows = this.fps < 55 ? this.slowWindows + 1 : 0;
    this.fastWindows = this.fps > 58 ? this.fastWindows + 1 : 0;
    const prev = this.scale;
    if (this.slowWindows >= 2) this.scale = Math.max(0.55, prev - 0.15);
    if (this.fastWindows >= 4) this.scale = Math.min(1, prev + 0.1);
    if (prev === this.scale) return false;
    this.slowWindows = this.fastWindows = 0;
    return true;
  }

  reset() {
    this.scale = 1;
    this.elapsed = this.samples = this.slowWindows = this.fastWindows = 0;
  }

  pixelRatio(level, width, height, dpr) {
    // Retina phones can have fewer CSS pixels than a laptop even at 3x.
    // Keep silhouettes legible when Safari is capped at 30 Hz (Low Power Mode).
    if (level !== 'low' && dpr >= 2 && Math.min(width, height) <= 600) {
      const high = level === 'high';
      const target = Math.min(dpr, high ? 3 : 2.5);
      const limit = Math.sqrt((high ? 3900000 : 2700000) / (width * height));
      return Math.min(limit, target * Math.max(high ? 0.8 : 0.72, this.scale));
    }
    const maxPixels = level === 'high' ? 3500000 : level === 'mid' ? 2100000 : 1100000;
    const cap = level === 'high' ? 2 : level === 'mid' ? 1.25 : 1;
    const ratio = Math.min(dpr, cap, Math.sqrt(maxPixels / (width * height)));
    return ratio * this.scale;
  }
}
