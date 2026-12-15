// Resolution is controlled by wall time, independent of replay speed and hit-stop.
// Sustained load costs resolution. A long pause or individual spike does not.
export class FrameBudget {
  constructor() {
    this.bins=new Uint16Array(501);
    this.reset();
  }

  percentile(q){
    let left=Math.ceil(this.samples*q);
    for(let i=1;i<this.bins.length;i++)if((left-=this.bins[i])<=0)return i;
    return this.bins.length-1;
  }

  measure(dt,reflections=false) {
    // Include real slow frames in the readout, but exclude long background
    // pauses. Two bad windows are still required to change the render path.
    if (!(dt > 0) || dt > 0.5) return false;
    this.elapsed += dt;
    this.samples++;
    this.bins[Math.max(1,Math.round(dt*1000))]++;
    if (this.elapsed < 1) return false;
    this.fps = this.samples / this.elapsed;
    this.p50=this.percentile(.5);
    this.p95=this.percentile(.95);
    this.p99=this.percentile(.99);
    this.bins.fill(0);
    this.elapsed = this.samples = 0;
    // A bursty 60 Hz average can hide a missed frame in every ten.
    const strained=this.fps<55 || this.p95>27;
    this.slowWindows = strained ? this.slowWindows + 1 : 0;
    this.fastWindows = this.fps > 58 && this.p95<=21 ? this.fastWindows + 1 : 0;
    // Drop the extra mirror draws before lowering resolution on High.
    // Re-enable them last, after a longer stretch at full resolution.
    if(reflections && !this.lean && this.slowWindows>=2){
      this.lean=true;this.slowWindows=0;
      return false;
    }
    const prev = this.scale;
    if(this.lean && prev===1 && this.fastWindows>=8){
      this.lean=false;this.fastWindows=0;
    }
    if (this.slowWindows >= 2) this.scale = Math.max(0.55, prev - 0.15);
    if (this.fastWindows >= 4) this.scale = Math.min(1, prev + 0.1);
    if (prev === this.scale) return false;
    this.slowWindows = this.fastWindows = 0;
    return true;
  }

  reset() {
    this.fps=60;this.lean=false;
    this.p50=this.p95=this.p99=0;
    this.bins.fill(0);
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
