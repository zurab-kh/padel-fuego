import { Quaternion, Vector3, Matrix4 } from './space.js';
import { Mesh } from './graph.js';
import { product } from '../native/math.js';
export const LoopOnce = 1,
  LoopRepeat = 2;
class Palette {
  constructor(bones, inv) {
    this.bones = bones;
    this.boneInverses = inv;
    this.boneMatrices = new Float32Array(16 * bones.length);
  }
  update() {
    for (let i = 0; i < this.bones.length; i++)
      product(this.boneMatrices, 16 * i, this.bones[i].matrixWorld.elements, this.boneInverses[i].elements);
  }
  dispose() {
    this.boneMatrices = null;
  }
}
const joint = new Matrix4(),
  sample = new Vector3(),
  source = new Vector3();
export class Skin extends Mesh {
  constructor(g, m) {
    super(g, m);
    this.isSkinnedMesh = true;
    this.bindMatrix = new Matrix4();
    this.bindMatrixInverse = new Matrix4();
    this.frustumCulled = false;
  }
  bind(nodes, inverses) {
    this.skeleton = new Palette(nodes, inverses);
  }
  applyBoneTransform(i, v) {
    const { skinIndex: j, skinWeight: w } = this.geometry.attributes;
    source.copy(v).applyMatrix4(this.bindMatrix);
    v.setScalar(0);
    for (let k = i * 4; k < i * 4 + 4; k++) {
      const weight = w.array[k];
      if (!weight) continue;
      const slot = j.array[k],
        s = this.skeleton;
      joint.multiplyMatrices(s.bones[slot].matrixWorld, s.boneInverses[slot]);
      v.addScaledVector(sample.copy(source).applyMatrix4(joint), weight);
    }
    return v.applyMatrix4(this.bindMatrixInverse);
  }
}
export function cloneRig(root) {
  const map = new Map();
  function copy(src) {
    const node = src.clone(false);
    map.set(src, node);
    for (const child of src.children) node.add(copy(child));
    return node;
  }
  const result = copy(root);
  for (const [src, node] of map)
    if (src.isSkinnedMesh) {
      const s = src.skeleton;
      node.bind(
        s.bones.map((b) => map.get(b)),
        s.boneInverses,
      );
      node.bindMatrix.copy(src.bindMatrix);
    }
  result.updateMatrixWorld();
  return result;
}
const endQ = new Quaternion(),
  endP = new Vector3();
export class VectorKeyframeTrack {
  constructor(name, times, values) {
    this.name = name;
    this.times = Float32Array.from(times);
    this.values = Float32Array.from(values);
    this.rotation = name.endsWith('.quaternion');
  }
  sample(t, out) {
    const a = this.times,
      v = this.values,
      width = this.rotation ? 4 : 3;
    let lo = 0,
      hi = a.length - 1;
    if (t <= a[lo]) return out.fromArray(v);
    if (t >= a[hi]) return out.fromArray(v, hi * width);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (a[mid] <= t) lo = mid;
      else hi = mid;
    }
    const blend = (t - a[lo]) / (a[hi] - a[lo]);
    out.fromArray(v, lo * width);
    return this.rotation
      ? out.slerp(endQ.fromArray(v, hi * 4), blend)
      : out.lerp(endP.fromArray(v, hi * 3), blend);
  }
  createInterpolant(out) {
    const value = this.rotation ? new Quaternion() : new Vector3();
    return { evaluate: (t) => this.sample(t, value).toArray(out) };
  }
}
export class QuaternionKeyframeTrack extends VectorKeyframeTrack {}
export class AnimationClip {
  static toJSON({ name, duration, tracks }) {
    return {
      name,
      duration,
      tracks: tracks.map((t) => ({
        name: t.name,
        type: t.rotation ? 'quaternion' : 'vector',
        times: Array.from(t.times),
        values: Array.from(t.values),
      })),
    };
  }
  constructor(name, duration, tracks) {
    this.name = name;
    this.duration = duration;
    this.tracks = tracks;
  }
  static parse(j) {
    return new AnimationClip(
      j.name,
      j.duration,
      j.tracks.map((t) => new VectorKeyframeTrack(t.name, t.times, t.values)),
    );
  }
}
class Layer {
  constructor(clip) {
    this.clip = clip;
    this.time = 0;
    this.weight = 1;
    this.enabled = false;
    this.loop = LoopRepeat;
    this.timeScale = 1;
    this.bindings = [];
  }
  play() {
    this.enabled = true;
    return this;
  }
  setLoop(mode) {
    this.loop = mode;
    return this;
  }
  setEffectiveWeight(value) {
    this.weight = value;
    return this;
  }
}
// Bind a channel once. A layer writes into the per-player accumulator, never
// into the shared clip or the previous frame's post-IK bone pose.
export class AnimationMixer {
  constructor(root) {
    this.nodes = new Map();
    this.slots = new Map();
    this.layers = [];
    root.traverse((n) => this.nodes.set(n.name, n));
  }
  clipAction(clip) {
    const layer = new Layer(clip);
    for (const track of clip.tracks) {
      const [key, field] = track.name.split('.'),
        target = this.nodes.get(key)?.[field];
      if (!target) continue;
      if (!this.slots.has(target))
        this.slots.set(target, { target, rest: target.clone(), tmp: target.clone(), sum: 0 });
      layer.bindings.push({ track, slot: this.slots.get(target) });
    }
    this.layers.push(layer);
    return layer;
  }
  update(dt) {
    for (const s of this.slots.values()) s.sum = 0;
    for (const l of this.layers) {
      if (!l.enabled || l.weight <= 0) continue;
      const d = l.clip.duration,
        t = l.time + dt * l.timeScale;
      l.time = d <= 0 ? 0 : l.loop === LoopOnce ? Math.max(0, Math.min(d, t)) : ((t % d) + d) % d;
      for (const { track, slot: s } of l.bindings) {
        track.sample(l.time, s.tmp);
        const k = l.weight / (s.sum + l.weight);
        if (!s.sum) s.target.copy(s.tmp);
        else if (track.rotation) s.target.slerp(s.tmp, k);
        else s.target.lerp(s.tmp, k);
        s.sum += l.weight;
      }
    }
    for (const s of this.slots.values()) {
      if (!s.sum) s.target.copy(s.rest);
      else if (s.sum < 1) {
        if (s.target.slerp) s.target.slerp(s.rest, 1 - s.sum);
        else s.target.lerp(s.rest, 1 - s.sum);
      }
      if (s.target.slerp) s.target.normalize();
    }
  }
  setTime(t) {
    for (const layer of this.layers) layer.time = t;
    this.update(0);
  }
  stopAllAction() {
    this.layers.length = 0;
  }
  uncacheRoot() {
    this.nodes.clear();
    this.slots.clear();
  }
}
