import { Matrix4, Quaternion, Vector2, Vector3, Box3 } from './space.js';
import { Resource, BufferGeometry, BufferAttribute } from './geometry.js';
export const DoubleSide = 2,
  BackSide = 1,
  AdditiveBlending = 2,
  NormalBlending = 1,
  SRGBColorSpace = 'srgb',
  NoColorSpace = '',
  RepeatWrapping = 1000;
const linear = (n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
export class Color {
  constructor(r = 0xffffff, g, b) {
    if (g === undefined) this.set(r);
    else this.setRGB(r, g, b);
  }
  set(n) {
    return typeof n === 'object' ? this.copy(n) : this.setHex(n);
  }
  setHex(n) {
    return this.setRGB(
      linear(((n >> 16) & 255) / 255),
      linear(((n >> 8) & 255) / 255),
      linear((n & 255) / 255),
    );
  }
  setRGB(r, g, b) {
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
  setScalar(x) {
    return this.setRGB(x, x, x);
  }
  copy(c) {
    return this.setRGB(c.r, c.g, c.b);
  }
  clone() {
    return new Color(this);
  }
  multiplyScalar(k) {
    return this.setRGB(this.r * k, this.g * k, this.b * k);
  }
  lerp(c, t) {
    return this.setRGB(this.r + (c.r - this.r) * t, this.g + (c.g - this.g) * t, this.b + (c.b - this.b) * t);
  }
  toArray(a = [], i = 0) {
    a[i] = this.r;
    a[i + 1] = this.g;
    a[i + 2] = this.b;
    return a;
  }
}
export class CanvasTexture extends Resource {
  constructor(image) {
    super();
    this.isTexture = true;
    this.image = image;
    this.flipY = true;
    this.offset = new Vector2();
    this.repeat = new Vector2(1, 1);
  }
  clone() {
    const t = new CanvasTexture(this.image);
    t.offset = this.offset.clone();
    t.repeat = this.repeat.clone();
    for (const k of ['flipY', 'wrapS', 'wrapT', 'colorSpace']) t[k] = this[k];
    return t;
  }
}
export class TextureLoader {
  load(path) {
    const t = new CanvasTexture(null),
      img = new Image();
    img.onload = () => (t.image = img);
    img.src = path;
    return t;
  }
}
export class MeshBasicMaterial extends Resource {
  constructor(options = {}) {
    super();
    Object.assign(
      this,
      { depthTest: true, depthWrite: true, visible: true, opacity: 1, emissiveIntensity: 1, fog: true },
      options,
    );
    this.color = new Color(options.color ?? 0xffffff);
    this.emissive = new Color(options.emissive ?? 0);
  }
  clone() {
    const m = new this.constructor(this);
    m.uuid = ++seq;
    m.userData = { ...this.userData };
    return m;
  }
}
export class MeshStandardMaterial extends MeshBasicMaterial {
  isMeshStandardMaterial = true;
}
export class MeshPhysicalMaterial extends MeshStandardMaterial {}
export class SpriteMaterial extends MeshBasicMaterial {}
export class PointsMaterial extends MeshBasicMaterial {}
export class LineBasicMaterial extends MeshBasicMaterial {}
export class FogExp2 {
  constructor(color, density) {
    this.color = new Color(color);
    this.density = density;
  }
}
const axis = { X: new Vector3(1, 0, 0), Y: new Vector3(0, 1, 0), Z: new Vector3(0, 0, 1) };
const rot = new Quaternion(),
  tmp = new Matrix4(),
  pos = new Vector3(),
  size = new Vector3(),
  right = new Vector3(),
  dir = new Vector3(),
  up = new Vector3();
class Angles {
  constructor(q) {
    this.q = q;
    this.order = 'XYZ';
    this._x = this._y = this._z = 0;
  }
  get x() {
    return this._x;
  }
  set x(x) {
    this.set(x, this._y, this._z);
  }
  get y() {
    return this._y;
  }
  set y(y) {
    this.set(this._x, y, this._z);
  }
  get z() {
    return this._z;
  }
  set z(z) {
    this.set(this._x, this._y, z);
  }
  set(x, y, z, order = this.order) {
    this._x = x;
    this._y = y;
    this._z = z;
    this.order = order;
    this.q.identity();
    for (const ch of order)
      this.q.multiply(rot.setFromAxisAngle(axis[ch], ch === 'X' ? x : ch === 'Y' ? y : z));
    return this;
  }
}
let seq = 1000000;
export class Object3D {
  constructor() {
    this.id = ++seq;
    this.name = '';
    this.parent = null;
    this.children = [];
    this.userData = {};
    this.position = new Vector3();
    this.scale = new Vector3(1, 1, 1);
    this.quaternion = new Quaternion();
    this.rotation = new Angles(this.quaternion);
    this.matrix = new Matrix4();
    this.matrixWorld = new Matrix4();
    this.visible = true;
    this.renderOrder = 0;
    this.frustumCulled = true;
  }
  add(...nodes) {
    for (const node of nodes) {
      node.parent?.remove(node);
      this.children.push(node);
      node.parent = this;
    }
    return this;
  }
  remove(...nodes) {
    for (const n of nodes) {
      const i = this.children.indexOf(n);
      if (i >= 0) {
        this.children.splice(i, 1);
        n.parent = null;
      }
    }
    return this;
  }
  traverse(fn) {
    fn(this);
    for (const n of this.children) n.traverse(fn);
  }
  traverseVisible(fn) {
    if (!this.visible) return;
    fn(this);
    for (const n of this.children) n.traverseVisible(fn);
  }
  getObjectByProperty(key, value) {
    if (this[key] === value) return this;
    for (const c of this.children) {
      const found = c.getObjectByProperty(key, value);
      if (found) return found;
    }
  }
  updateMatrix() {
    this.matrix.compose(this.position, this.quaternion, this.scale);
  }
  sync() {
    this.updateMatrix();
    if (this.parent) this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
    else this.matrixWorld.copy(this.matrix);
    if (this.isCamera) this.matrixWorldInverse.copy(this.matrixWorld).invert();
    if (this.isSkinnedMesh) this.bindMatrixInverse.copy(this.matrixWorld).invert();
  }
  updateMatrixWorld() {
    this.sync();
    for (const n of this.children) n.updateMatrixWorld();
  }
  refresh() {
    this.parent?.refresh();
    this.sync();
  }
  getWorldPosition(out) {
    this.refresh();
    return out.fromArray(this.matrixWorld.elements, 12);
  }
  getWorldQuaternion(out) {
    this.refresh();
    this.matrixWorld.decompose(pos, out, size);
    return out;
  }
  worldToLocal(v) {
    this.refresh();
    return v.applyMatrix4(tmp.copy(this.matrixWorld).invert());
  }
  localToWorld(v) {
    this.refresh();
    return v.applyMatrix4(this.matrixWorld);
  }
  rotateOnWorldAxis(a, t) {
    this.quaternion.premultiply(rot.setFromAxisAngle(a, t));
    return this;
  }
  rotateX(t) {
    this.quaternion.multiply(rot.setFromAxisAngle(axis.X, t));
    return this;
  }
  rotateY(t) {
    this.quaternion.multiply(rot.setFromAxisAngle(axis.Y, t));
    return this;
  }
  lookAt(x, y, z) {
    if (typeof x === 'object') dir.copy(x);
    else dir.set(x, y, z);
    dir.sub(this.position).normalize();
    if (this.isCamera) dir.negate();
    right.crossVectors(axis.Y, dir);
    if (right.lengthSq() < 1e-10) right.set(1, 0, 0);
    else right.normalize();
    up.crossVectors(dir, right);
    this.quaternion.setFromRotationMatrix(tmp.makeBasis(right, up, dir));
  }
  clone(deep = true) {
    const n = new this.constructor(this.geometry, this.material);
    n.position.copy(this.position);
    n.scale.copy(this.scale);
    n.rotation.set(this.rotation.x, this.rotation.y, this.rotation.z, this.rotation.order);
    n.quaternion.copy(this.quaternion);
    for (const key of [
      'name',
      'visible',
      'isBone',
      'renderOrder',
      'castShadow',
      'receiveShadow',
      'frustumCulled',
    ])
      n[key] = this[key];
    n.userData = { ...this.userData };
    if (deep) for (const child of this.children) n.add(child.clone());
    return n;
  }
}
export class Group extends Object3D {}
export class Scene extends Group {}
export class Mesh extends Object3D {
  constructor(g, m) {
    super();
    this.geometry = g;
    this.material = m;
    this.isMesh = true;
  }
}
export class Sprite extends Object3D {
  constructor(m) {
    super();
    this.isSprite = true;
    this.material = m;
    this.geometry = new BufferGeometry().setAttribute(
      'position',
      new BufferAttribute(new Float32Array(3), 3),
    );
    this.frustumCulled = false;
  }
}
export class Points extends Mesh {
  isPoints = true;
  isMesh = false;
}
export class LineSegments extends Mesh {
  isLine = true;
  isMesh = false;
}
export class InstancedMesh extends Mesh {
  addEventListener(type, f) {
    Resource.prototype.addEventListener.call(this, type, f);
  }
  removeEventListener(type, f) {
    Resource.prototype.removeEventListener.call(this, type, f);
  }
  dispose() {
    Resource.prototype.dispose.call(this);
  }
  constructor(g, m, n) {
    super(g, m);
    this.isInstancedMesh = true;
    this.count = n;
    this.instanceMatrix = new BufferAttribute(new Float32Array(16 * n), 16);
  }
  setMatrixAt(i, m) {
    m.toArray(this.instanceMatrix.array, i * 16);
    this.boundingSphere = null;
  }
  setColorAt(i, c) {
    this.instanceColor ??= new BufferAttribute(new Float32Array(this.count * 3), 3);
    c.toArray(this.instanceColor.array, i * 3);
  }
  computeBoundingSphere() {
    const g = this.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const b = new Box3(),
      v = new Vector3(),
      { center, radius } = g.boundingSphere;
    for (let i = 0; i < this.count; i++) {
      const k = i * 16;
      tmp.elements.set(this.instanceMatrix.array.subarray(k, k + 16));
      tmp.decompose(pos, rot, size);
      v.copy(center).applyMatrix4(tmp);
      const r = radius * Math.max(size.x, size.y, size.z);
      b.include(pos.setScalar(-r).add(v));
      b.include(pos.setScalar(r).add(v));
    }
    this.boundingSphere = { center: b.min.clone().lerp(b.max, 0.5), radius: b.max.distanceTo(b.min) / 2 };
  }
}
export class PerspectiveCamera extends Object3D {
  constructor(fov, aspect, near, far) {
    super();
    Object.assign(this, {
      fov,
      aspect,
      near,
      far,
      isCamera: true,
      matrixWorldInverse: new Matrix4(),
      projectionMatrix: new Matrix4(),
    });
    this.updateProjectionMatrix();
  }
  updateProjectionMatrix() {
    const { near: n, far: f, aspect, fov } = this,
      k = 1 / Math.tan((fov * Math.PI) / 360),
      a = this.projectionMatrix.elements;
    a[0] = k / aspect;
    a[5] = k;
    a[10] = (n + f) / (n - f);
    a[11] = -1;
    a[14] = (2 * n * f) / (n - f);
    a[15] = 0;
  }
}
