import { product, identity, normals, axisLength } from '../native/math.js';
export class Vector2 {
  constructor(x = 0, y = 0) {
    this.set(x, y);
  }
  set(x, y) {
    this.x = x;
    this.y = y;
    return this;
  }
  clone() {
    return new Vector2(this.x, this.y);
  }
}
export class Vector3 {
  constructor(x = 0, y = 0, z = 0) {
    this.set(x, y, z);
  }
  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  setScalar(n) {
    return this.set(n, n, n);
  }
  copy(p) {
    return this.set(p.x, p.y, p.z);
  }
  clone() {
    return new Vector3().copy(this);
  }
  fromArray(a, i = 0) {
    return this.set(a[i], a[i + 1], a[i + 2]);
  }
  toArray(a = [], i = 0) {
    a[i] = this.x;
    a[i + 1] = this.y;
    a[i + 2] = this.z;
    return a;
  }
  fromBufferAttribute(a, i) {
    return this.set(a.getX(i), a.getY(i), a.getZ(i));
  }
  addVectors(a, b) {
    return this.set(a.x + b.x, a.y + b.y, a.z + b.z);
  }
  add(p) {
    return this.addVectors(this, p);
  }
  addScaledVector(p, k) {
    return this.set(this.x + p.x * k, this.y + p.y * k, this.z + p.z * k);
  }
  subVectors(a, b) {
    return this.set(a.x - b.x, a.y - b.y, a.z - b.z);
  }
  sub(p) {
    return this.subVectors(this, p);
  }
  multiplyScalar(k) {
    return this.set(k * this.x, k * this.y, k * this.z);
  }
  divideScalar(k) {
    return this.multiplyScalar(1 / k);
  }
  negate() {
    return this.multiplyScalar(-1);
  }
  dot(p) {
    return this.x * p.x + this.y * p.y + this.z * p.z;
  }
  crossVectors(a, b) {
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
  cross(b) {
    return this.crossVectors(this, b);
  }
  lengthSq() {
    return this.dot(this);
  }
  length() {
    return Math.sqrt(this.lengthSq());
  }
  normalize() {
    return this.divideScalar(this.length() || 1);
  }
  distanceTo(p) {
    return Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z);
  }
  lerpVectors(a, b, t) {
    return this.set(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y), a.z + t * (b.z - a.z));
  }
  lerp(p, t) {
    return this.lerpVectors(this, p, t);
  }
  setY(y) {
    this.y = y;
    return this;
  }
  angleTo(v) {
    const d = this.length() * v.length();
    return d ? Math.acos(Math.max(-1, Math.min(1, this.dot(v) / d))) : Math.PI / 2;
  }
  applyAxisAngle(axis, angle) {
    return this.applyQuaternion(turn.setFromAxisAngle(axis, angle));
  }
  applyQuaternion(q) {
    const { x, y, z } = this,
      u = q.y * z - q.z * y,
      v = q.z * x - q.x * z,
      w = q.x * y - q.y * x;
    return this.set(
      x + 2 * (q.w * u + q.y * w - q.z * v),
      y + 2 * (q.w * v + q.z * u - q.x * w),
      z + 2 * (q.w * w + q.x * v - q.y * u),
    );
  }
  applyMatrix4(m) {
    const a = m.elements,
      { x, y, z } = this;
    const w = a[3] * x + a[7] * y + a[11] * z + a[15];
    return this.set(
      a[0] * x + a[4] * y + a[8] * z + a[12],
      a[1] * x + a[5] * y + a[9] * z + a[13],
      a[2] * x + a[6] * y + a[10] * z + a[14],
    ).divideScalar(w);
  }
  transformDirection(m) {
    const a = m.elements,
      { x, y, z } = this;
    return this.set(
      a[0] * x + a[4] * y + a[8] * z,
      a[1] * x + a[5] * y + a[9] * z,
      a[2] * x + a[6] * y + a[10] * z,
    ).normalize();
  }
}
export class Quaternion {
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.set(x, y, z, w);
  }
  set(x, y, z, w) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }
  clone() {
    return new Quaternion().copy(this);
  }
  copy(q) {
    return this.set(q.x, q.y, q.z, q.w);
  }
  identity() {
    return this.set(0, 0, 0, 1);
  }
  equals(q) {
    return this.x === q.x && this.y === q.y && this.z === q.z && this.w === q.w;
  }
  fromArray(a, i = 0) {
    return this.set(a[i], a[i + 1], a[i + 2], a[i + 3]);
  }
  toArray(a = [], i = 0) {
    a[i] = this.x;
    a[i + 1] = this.y;
    a[i + 2] = this.z;
    a[i + 3] = this.w;
    return a;
  }
  dot(q) {
    return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w;
  }
  normalize() {
    const d = Math.sqrt(this.dot(this));
    return d ? this.set(this.x / d, this.y / d, this.z / d, this.w / d) : this.identity();
  }
  invert() {
    return this.set(-this.x, -this.y, -this.z, this.w);
  }
  combine(a, b) {
    return this.set(
      a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      a.w * b.y + a.y * b.w + a.z * b.x - a.x * b.z,
      a.w * b.z + a.z * b.w + a.x * b.y - a.y * b.x,
      a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    );
  }
  multiply(q) {
    return this.combine(this, q);
  }
  premultiply(q) {
    return this.combine(q, this);
  }
  setFromAxisAngle(v, t) {
    const k = Math.sin(t / 2);
    return this.set(v.x * k, v.y * k, v.z * k, Math.cos(t / 2));
  }
  setFromUnitVectors(a, b) {
    const w = 1 + a.dot(b);
    if (w < 1e-8)
      return (Math.abs(a.x) > 0.7 ? this.set(-a.y, a.x, 0, 0) : this.set(0, -a.z, a.y, 0)).normalize();
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x, w).normalize();
  }
  setFromRotationMatrix(m) {
    const e = m.elements,
      a = e[0],
      b = e[5],
      c = e[10],
      t = a + b + c;
    if (t > 0) {
      const k = 2 * Math.sqrt(t + 1);
      return this.set((e[6] - e[9]) / k, (e[8] - e[2]) / k, (e[1] - e[4]) / k, k / 4);
    }
    if (a > b && a > c) {
      const k = 2 * Math.sqrt(1 + a - b - c);
      return this.set(k / 4, (e[4] + e[1]) / k, (e[2] + e[8]) / k, (e[6] - e[9]) / k);
    }
    if (b > c) {
      const k = 2 * Math.sqrt(1 + b - a - c);
      return this.set((e[4] + e[1]) / k, k / 4, (e[6] + e[9]) / k, (e[8] - e[2]) / k);
    }
    const k = 2 * Math.sqrt(1 + c - a - b);
    return this.set((e[2] + e[8]) / k, (e[6] + e[9]) / k, k / 4, (e[1] - e[4]) / k);
  }
  slerp(b, t) {
    if (t <= 0) return this;
    const d = this.dot(b),
      k = Math.abs(d);
    let u = 1 - t,
      v = t;
    if (k < 0.9995) {
      const r = Math.acos(k),
        s = Math.sin(r);
      u = Math.sin(r * u) / s;
      v = Math.sin(r * v) / s;
    }
    if (d < 0) v = -v;
    return this.set(
      this.x * u + b.x * v,
      this.y * u + b.y * v,
      this.z * u + b.z * v,
      this.w * u + b.w * v,
    ).normalize();
  }
}
const temp = new Float64Array(16);
export class Matrix4 {
  constructor() {
    this.elements = new Float64Array(identity);
  }
  identity() {
    this.elements.set(identity);
    return this;
  }
  copy(m) {
    this.elements.set(m.elements);
    return this;
  }
  clone() {
    return new Matrix4().copy(this);
  }
  toArray(a = [], i = 0) {
    if (a.set) a.set(this.elements, i);
    else for (let j = 0; j < 16; j++) a[i + j] = this.elements[j];
    return a;
  }
  multiplyMatrices(l, r) {
    const out = this === l || this === r ? temp : this.elements;
    product(out, 0, l.elements, r.elements);
    if (out === temp) this.elements.set(temp);
    return this;
  }
  multiply(m) {
    return this.multiplyMatrices(this, m);
  }
  makeRotationY(t) {
    return this.compose(zero, turn.setFromAxisAngle(up, t), one);
  }
  makeScale(x, y, z) {
    this.identity();
    const a = this.elements;
    a[0] = x;
    a[5] = y;
    a[10] = z;
    return this;
  }
  setPosition(x, y, z) {
    if (typeof x === 'object') return this.setPosition(x.x, x.y, x.z);
    const a = this.elements;
    a[12] = x;
    a[13] = y;
    a[14] = z;
    return this;
  }
  makeBasis(x, y, z) {
    this.identity();
    x.toArray(this.elements);
    y.toArray(this.elements, 4);
    z.toArray(this.elements, 8);
    return this;
  }
  compose(p, q, s) {
    const { x, y, z, w } = q,
      a = this.elements;
    a[0] = (1 - 2 * (y * y + z * z)) * s.x;
    a[1] = 2 * (x * y + w * z) * s.x;
    a[2] = 2 * (x * z - w * y) * s.x;
    a[3] = 0;
    a[4] = 2 * (x * y - w * z) * s.y;
    a[5] = (1 - 2 * (x * x + z * z)) * s.y;
    a[6] = 2 * (y * z + w * x) * s.y;
    a[7] = 0;
    a[8] = 2 * (x * z + w * y) * s.z;
    a[9] = 2 * (y * z - w * x) * s.z;
    a[10] = (1 - 2 * (x * x + y * y)) * s.z;
    a[11] = 0;
    a[15] = 1;
    return this.setPosition(p);
  }
  decompose(p, q, s) {
    const e = this.elements;
    s.set(axisLength(e, 0), axisLength(e, 4), axisLength(e, 8));
    p.fromArray(e, 12);
    for (let i = 0; i < 3; i++) {
      temp[i] = e[i] / s.x;
      temp[4 + i] = e[4 + i] / s.y;
      temp[8 + i] = e[8 + i] / s.z;
    }
    q.setFromRotationMatrix(scratch).normalize();
    return this;
  }
  // Scene matrices are affine. The existing GPU normal transform gives A^-T.
  invert() {
    const m = this.elements,
      x = m[12],
      y = m[13],
      z = m[14];
    normals(temp, 0, m);
    for (let i = 0; i < 3; i++) {
      const j = i * 4;
      m[i] = temp[j];
      m[i + 4] = temp[j + 1];
      m[i + 8] = temp[j + 2];
      m[12 + i] = -x * m[i] - y * m[4 + i] - z * m[8 + i];
    }
    return this;
  }
}
const scratch = { elements: temp },
  zero = new Vector3(),
  one = new Vector3(1, 1, 1),
  up = new Vector3(0, 1, 0),
  turn = new Quaternion();
export class Matrix3 {
  constructor() {
    this.elements = new Float64Array(9);
  }
  getNormalMatrix(m) {
    normals(temp, 0, m.elements);
    for (let i = 0; i < 9; i++) this.elements[i] = temp[i + Math.floor(i / 3)];
    return this;
  }
}
export class Box3 {
  constructor() {
    this.min = new Vector3().setScalar(Infinity);
    this.max = new Vector3().setScalar(-Infinity);
  }
  include(p) {
    const a = this.min,
      b = this.max;
    a.set(Math.min(a.x, p.x), Math.min(a.y, p.y), Math.min(a.z, p.z));
    b.set(Math.max(b.x, p.x), Math.max(b.y, p.y), Math.max(b.z, p.z));
  }
  setFromObject(root) {
    root.updateMatrixWorld();
    const v = new Vector3();
    root.traverse((n) => {
      const p = n.geometry?.attributes.position;
      if (p)
        for (let i = 0; i < p.count; i++)
          this.include(v.fromBufferAttribute(p, i).applyMatrix4(n.matrixWorld));
    });
    return this;
  }
  getSize(p) {
    return p.subVectors(this.max, this.min);
  }
}
