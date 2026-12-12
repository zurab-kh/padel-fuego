import { Vector3, Box3 } from './space.js';
let uid = 0;
export class Resource {
  constructor() {
    this.uuid = ++uid;
    this.userData = {};
  }
  addEventListener(type, f) {
    if (type === 'dispose') (this.listeners ??= new Set()).add(f);
  }
  removeEventListener(type, f) {
    this.listeners?.delete(f);
  }
  dispose() {
    this.listeners?.forEach((f) => f());
    this.listeners?.clear();
  }
}
export class BufferAttribute {
  constructor(array, itemSize) {
    this.array = array;
    this.itemSize = itemSize;
    this.count = array.length / itemSize;
    this.version = 0;
  }
  set needsUpdate(value) {
    if (value) this.version++;
  }
  getX(i) {
    return this.array[i * this.itemSize];
  }
  getY(i) {
    return this.array[i * this.itemSize + 1];
  }
  getZ(i) {
    return this.array[i * this.itemSize + 2];
  }
  getW(i) {
    return this.array[i * this.itemSize + 3];
  }
  setY(i, y) {
    this.array[i * this.itemSize + 1] = y;
  }
  setXY(i, x, y) {
    const k = i * this.itemSize;
    this.array[k] = x;
    this.array[k + 1] = y;
  }
  setXYZ(i, x, y, z) {
    this.setXY(i, x, y);
    this.array[i * this.itemSize + 2] = z;
  }
  clone() {
    return new BufferAttribute(this.array.slice(), this.itemSize);
  }
}
export class Float32BufferAttribute extends BufferAttribute {
  constructor(a, n) {
    super(a instanceof Float32Array ? a : new Float32Array(a), n);
  }
}
const floats = (a, n = 3) => new Float32BufferAttribute(a, n);
export class BufferGeometry extends Resource {
  constructor() {
    super();
    this.attributes = {};
    this.index = null;
  }
  setAttribute(name, a) {
    this.attributes[name] = a;
    return this;
  }
  deleteAttribute(name) {
    delete this.attributes[name];
    return this;
  }
  setIndex(i) {
    this.index = i == null || i instanceof BufferAttribute ? i : new BufferAttribute(new Uint32Array(i), 1);
    return this;
  }
  clone() {
    const g = new BufferGeometry();
    for (const k in this.attributes) g.attributes[k] = this.attributes[k].clone();
    g.index = this.index?.clone();
    g.userData = { ...this.userData };
    return g;
  }
  computeBoundingBox() {
    const p = this.attributes.position,
      b = (this.boundingBox = new Box3()),
      v = new Vector3();
    for (let i = 0; i < p.count; i++) b.include(v.fromBufferAttribute(p, i));
  }
  computeBoundingSphere() {
    this.computeBoundingBox();
    const { min, max } = this.boundingBox;
    this.boundingSphere = { center: min.clone().lerp(max, 0.5), radius: max.distanceTo(min) / 2 };
  }
  computeVertexNormals() {
    const p = this.attributes.position,
      n = floats(new Float32Array(p.count * 3)),
      idx = this.index?.array;
    const a = new Vector3(),
      b = new Vector3(),
      c = new Vector3(),
      v = new Vector3();
    for (let i = 0; i < (idx?.length ?? p.count); i += 3) {
      a.fromBufferAttribute(p, idx?.[i] ?? i);
      b.fromBufferAttribute(p, idx?.[i + 1] ?? i + 1).sub(a);
      c.fromBufferAttribute(p, idx?.[i + 2] ?? i + 2).sub(a);
      b.cross(c);
      for (let j = i; j < i + 3; j++) {
        const k = idx?.[j] ?? j;
        v.fromBufferAttribute(n, k)
          .add(b)
          .toArray(n.array, k * 3);
      }
    }
    for (let i = 0; i < n.count; i++)
      v.fromBufferAttribute(n, i)
        .normalize()
        .toArray(n.array, 3 * i);
    this.setAttribute('normal', n);
  }
  toNonIndexed() {
    if (!this.index) return this.clone();
    const g = new BufferGeometry(),
      idx = this.index.array;
    for (const [k, a] of Object.entries(this.attributes)) {
      const d = a.itemSize,
        arr = new Float32Array(idx.length * d);
      for (let i = 0; i < idx.length; i++)
        for (let j = 0; j < d; j++) arr[i * d + j] = a.array[idx[i] * d + j];
      g.setAttribute(k, floats(arr, d));
    }
    return g;
  }
  translate(x, y, z) {
    const p = this.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z);
    return this;
  }
  applyMatrix4(m) {
    const { position: p, normal: n } = this.attributes,
      v = new Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
        .applyMatrix4(m)
        .toArray(p.array, i * 3);
      if (n)
        v.fromBufferAttribute(n, i)
          .transformDirection(m)
          .toArray(n.array, i * 3);
    }
    return this;
  }
}
export function mergeGeometries(list) {
  const g = new BufferGeometry();
  for (const k of Object.keys(list[0].attributes)) {
    const all = list.map((g) => g.attributes[k]);
    if (!all.every(Boolean)) continue;
    const a = new Float32Array(all.reduce((s, p) => s + p.array.length, 0));
    let i = 0;
    for (const p of all) {
      a.set(p.array, i);
      i += p.array.length;
    }
    g.setAttribute(k, floats(a, all[0].itemSize));
  }
  return g;
}
// A grid patch has u cross v facing outward. Each patch owns its boundary
// vertices so caps and hard corners never share shading normals.
const tau = 2 * Math.PI,
  { sin, cos } = Math;
class Surface extends BufferGeometry {
  constructor() {
    super();
    this.p = [];
    this.n = [];
    this.uv = [];
    this.tri = [];
  }
  patch(w, h, sample) {
    const base = this.p.length / 3;
    for (let j = 0; j <= h; j++)
      for (let i = 0; i <= w; i++) {
        const u = i / w,
          v = j / h,
          [x, y, z, a, b, c, s = u, t = v] = sample(u, v);
        this.p.push(x, y, z);
        this.n.push(a, b, c);
        this.uv.push(s, t);
        if (i < w && j < h) {
          const k = base + j * (w + 1) + i,
            l = k + w + 1;
          this.tri.push(k, k + 1, l, l, k + 1, l + 1);
        }
      }
  }
  finish() {
    this.setAttribute('position', floats(this.p))
      .setAttribute('normal', floats(this.n))
      .setAttribute('uv', floats(this.uv, 2))
      .setIndex(this.tri);
    this.p = this.n = this.uv = this.tri = null;
  }
}
export class PlaneGeometry extends Surface {
  constructor(w = 1, h = 1, n = 1, m = 1) {
    super();
    this.patch(n, m, (u, v) => [w * (u - 0.5), h * (v - 0.5), 0, 0, 0, 1]);
    this.finish();
  }
}
export class BoxGeometry extends Surface {
  constructor(w = 1, h = 1, d = 1) {
    super();
    for (const s of [-1, 1]) {
      this.patch(1, 1, (u, v) => [s * w * (u - 0.5), h * (v - 0.5), s * d * 0.5, 0, 0, s]);
      this.patch(1, 1, (u, v) => [s * w * 0.5, h * (v - 0.5), -s * d * (u - 0.5), s, 0, 0]);
      this.patch(1, 1, (u, v) => [w * (u - 0.5), s * h * 0.5, -s * d * (v - 0.5), 0, s, 0]);
    }
    this.finish();
  }
}
export class CylinderGeometry extends Surface {
  constructor(top = 1, bottom = 1, h = 1, n = 32, m = 1, open = false) {
    super();
    const k = (bottom - top) / h,
      f = 1 / Math.hypot(1, k);
    this.patch(n, m, (u, v) => {
      const a = tau * u,
        r = bottom + (top - bottom) * v;
      return [sin(a) * r, h * (v - 0.5), cos(a) * r, f * sin(a), k * f, f * cos(a)];
    });
    if (!open)
      for (const side of [-1, 1]) {
        const r = side > 0 ? top : bottom;
        this.patch(n, 1, (u, v) => {
          const a = tau * u * side,
            x = sin(a) * (1 - v),
            z = cos(a) * (1 - v);
          return [r * x, h * 0.5 * side, r * z, 0, side, 0, 0.5 + x * 0.5, 0.5 + z * 0.5];
        });
      }
    this.finish();
  }
}
export class SphereGeometry extends Surface {
  constructor(r = 1, n = 24, m = 16, lon = 0, arc = tau, lat = 0, span = Math.PI, body = 0) {
    super();
    this.patch(n, m, (u, v) => {
      const a = lon + arc * u,
        b = lat + span * (1 - v),
        x = -cos(a) * sin(b),
        y = cos(b),
        z = sin(a) * sin(b);
      return [x * r, y * r + (v >= 0.5 ? 1 : -1) * body * 0.5, z * r, x, y, z];
    });
    this.finish();
  }
}
export class CapsuleGeometry extends SphereGeometry {
  constructor(r, h, m, n) {
    super(r, n, 2 * m + 1, 0, tau, 0, Math.PI, h);
  }
}
export class RingGeometry extends Surface {
  constructor(inner, outer, n = 32) {
    super();
    this.patch(n, 1, (u, v) => {
      const a = u * tau,
        r = outer + v * (inner - outer),
        x = r * cos(a),
        y = r * sin(a);
      return [x, y, 0, 0, 0, 1, 0.5 + x / (2 * outer), 0.5 + y / (2 * outer)];
    });
    this.finish();
  }
}
export class CircleGeometry extends RingGeometry {
  constructor(r, n) {
    super(0, r, n);
  }
}
export class TorusGeometry extends Surface {
  constructor(r, t, m, n) {
    super();
    this.patch(n, m, (u, v) => {
      const a = tau * u,
        b = tau * v,
        k = r + t * cos(b);
      return [k * cos(a), k * sin(a), t * sin(b), cos(a) * cos(b), sin(a) * cos(b), sin(b)];
    });
    this.finish();
  }
}
export class EdgesGeometry extends BufferGeometry {
  constructor(plane) {
    super();
    const p = plane.attributes.position,
      a = [];
    for (const i of [0, 1, 1, 3, 3, 2, 2, 0]) a.push(p.getX(i), p.getY(i), p.getZ(i));
    this.setAttribute('position', floats(a));
  }
}
// Lightweight backup racket, only used if the textured GLB cannot be fetched.
export class BladeGeometry extends Surface {
  constructor() {
    super();
    const xy = (u, r) => [0.198 * cos(tau * u) * r, 0.235 + 0.235 * sin(tau * u) * r];
    for (const s of [-1, 1]) this.patch(48, 1, (u, v) => [...xy(u * s, 1 - v), 0.015 * s, 0, 0, s]);
    this.patch(48, 1, (u, v) => [...xy(u, 1), 0.03 * (v - 0.5), cos(tau * u), sin(tau * u), 0]);
    this.finish();
  }
}
