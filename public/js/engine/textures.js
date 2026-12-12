import * as F from './core/index.js';

export function canvasTex(w, h, draw, opts = {}) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new F.CanvasTexture(cv);
  t.colorSpace = F.SRGBColorSpace;
  if (opts.repeat) t.wrapS = t.wrapT = F.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
