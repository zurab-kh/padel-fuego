import { MeshoptDecoder } from '../../vendor/meshopt.js';
import { Matrix4 } from './space.js';
import { BufferAttribute, BufferGeometry } from './geometry.js';
import { Skin, AnimationClip, VectorKeyframeTrack } from './motion.js';
import { Mesh, Group, MeshStandardMaterial, CanvasTexture } from './graph.js';

const formats = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const widths = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const semantics = {
  POSITION: 'position',
  NORMAL: 'normal',
  TEXCOORD_0: 'uv',
  COLOR_0: 'color',
  JOINTS_0: 'skinIndex',
  WEIGHTS_0: 'skinWeight',
};
const channels = { translation: 'position', rotation: 'quaternion', scale: 'scale' };
async function texture(bytes, type) {
  const image = new Image(),
    url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    image.src = url;
    await image.decode();
  } finally {
    URL.revokeObjectURL(url);
  }
  const map = new CanvasTexture(image);
  map.flipY = false;
  map.colorSpace = 'srgb';
  return map;
}
// Embedded GLB 2.0 subset for the Fuego asset library. Accessors are
// de-interleaved once. Geometry, decoded images and bind transforms are shared.
export class FuegoGLB {
  async loadAsync(path) {
    const r = await fetch(path);
    if (!r.ok) throw Error(path + ' ' + r.status);
    return this.parseAsync(await r.arrayBuffer());
  }
  async load(path, ok, progress, fail) {
    try {
      ok(await this.loadAsync(path));
    } catch (e) {
      if (fail) fail(e);
      else console.warn(e);
    }
  }
  parse(buffer, path, ok, fail) {
    this.parseAsync(buffer).then(ok, fail);
  }
  async parseAsync(buffer) {
    const u = new DataView(buffer);
    if (
      u.byteLength < 28 ||
      u.getUint32(0, true) !== 0x46546c67 ||
      u.getUint32(4, true) !== 2 ||
      u.getUint32(8, true) !== buffer.byteLength ||
      u.getUint32(16, true) !== 0x4e4f534a
    )
      throw Error('Invalid GLB header');
    const length = u.getUint32(12, true),
      j = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
    if (u.getUint32(24 + length, true) !== 0x004e4942) throw Error('Missing binary chunk');
    const bin = new Uint8Array(buffer, length + 28, u.getUint32(20 + length, true));
    await MeshoptDecoder.ready;
    const views = new Map(),
      arrays = new Map();
    function view(i) {
      if (views.has(i)) return views.get(i);
      const v = j.bufferViews[i],
        c = v.extensions?.EXT_meshopt_compression,
        h = c || v;
      const start = h.byteOffset || 0;
      if (h.buffer !== 0 || start + h.byteLength > bin.length || v.byteLength > 64 * 1024 * 1024)
        throw Error('Invalid buffer view');
      let bytes = bin.subarray(start, start + h.byteLength);
      if (c) {
        if (c.count * c.byteStride !== v.byteLength) throw Error('Invalid mesh block');
        const out = new Uint8Array(v.byteLength);
        MeshoptDecoder.decodeGltfBuffer(out, c.count, c.byteStride, bytes, c.mode, c.filter);
        bytes = out;
      }
      views.set(i, bytes);
      return bytes;
    }
    function access(i) {
      if (arrays.has(i)) return arrays.get(i);
      const a = j.accessors[i],
        data = view(a.bufferView),
        size = widths[a.type],
        Type = formats[a.componentType],
        b = Type.BYTES_PER_ELEMENT;
      const step = (j.bufferViews[a.bufferView].byteStride || b * size) / b,
        start = a.byteOffset || 0;
      if (
        !size ||
        !Number.isInteger(step) ||
        step < size ||
        a.sparse ||
        start + ((a.count - 1) * step + size) * b > data.byteLength
      )
        throw Error('Unsupported accessor');
      const raw = new Type(data.buffer, data.byteOffset + start, Math.floor((data.byteLength - start) / b));
      const div = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 1;
      const out = new (a.normalized ? Float32Array : Type)(a.count * size);
      for (let r = 0; r < a.count; r++)
        for (let k = 0; k < size; k++) {
          const x = raw[r * step + k];
          out[r * size + k] = a.normalized ? Math.max(-1, x / div) : x;
        }
      const result = new BufferAttribute(out, size);
      arrays.set(i, result);
      return result;
    }
    const mats = await Promise.all(
      (j.materials || []).map(async (material) => {
        const p = material.pbrMetallicRoughness || {},
          tex = j.textures?.[p.baseColorTexture?.index];
        const image = j.images?.[tex?.extensions?.EXT_texture_webp?.source ?? tex?.source];
        const m = new MeshStandardMaterial({
          roughness: p.roughnessFactor ?? 1,
          metalness: p.metallicFactor ?? 1,
        });
        if (image && typeof Image !== 'undefined')
          m.map = await texture(view(image.bufferView), image.mimeType);
        const normals = j.textures?.[material.normalTexture?.index];
        const detail = j.images?.[normals?.extensions?.EXT_texture_webp?.source ?? normals?.source];
        if (m.map && detail) {
          m.map.detail = await texture(view(detail.bufferView), detail.mimeType);
          m.map.detail.colorSpace = '';
          m.userData.fuego = 7;
          m.metalness = 0.01;
          m.roughness = 0.72;
        }
        if (p.baseColorFactor) m.color.setRGB(...p.baseColorFactor);
        return m;
      }),
    );
    function makeMesh(n) {
      const parts = j.meshes[n.mesh].primitives,
        p = parts[0];
      if (parts.length !== 1 || (p.mode ?? 4) !== 4) throw Error('Expected single triangle primitive');
      const g = new BufferGeometry();
      for (const [key, i] of Object.entries(p.attributes))
        if (semantics[key]) g.setAttribute(semantics[key], access(i));
      if (p.indices != null) g.setIndex(access(p.indices));
      const m = mats[p.material] || new MeshStandardMaterial({ vertexColors: !!g.attributes.color });
      return n.skin == null ? new Mesh(g, m) : new Skin(g, m);
    }
    const nodes = j.nodes.map((n) => {
      const o = n.mesh == null ? new Group() : makeMesh(n);
      o.name = (n.name || '').replaceAll(':', '');
      o.isBone = o.name.startsWith('mixamorig');
      if (n.translation) o.position.fromArray(n.translation);
      if (n.rotation) o.quaternion.fromArray(n.rotation).normalize();
      if (n.scale) o.scale.fromArray(n.scale);
      if (n.matrix) {
        const m = new Matrix4();
        m.elements.set(n.matrix);
        m.decompose(o.position, o.quaternion, o.scale);
      }
      return o;
    });
    const scene = new Group();
    j.nodes.forEach((n, i) => {
      for (const k of n.children || []) nodes[i].add(nodes[k]);
      if (n.skin != null) {
        const skin = j.skins[n.skin],
          a = access(skin.inverseBindMatrices).array;
        nodes[i].bind(
          skin.joints.map((k) => nodes[k]),
          skin.joints.map((_, k) => {
            const m = new Matrix4();
            m.elements.set(a.subarray(k * 16, k * 16 + 16));
            return m;
          }),
        );
      }
    });
    for (const k of j.scenes[j.scene ?? 0].nodes) scene.add(nodes[k]);
    scene.updateMatrixWorld();
    const animations = (j.animations || []).map((a) => {
      const tracks = a.channels.map((c) => {
        const sam = a.samplers[c.sampler],
          field = channels[c.target.path];
        if (!field || (sam.interpolation ?? 'LINEAR') !== 'LINEAR') throw Error('Unsupported motion channel');
        return new VectorKeyframeTrack(
          nodes[c.target.node].name + '.' + field,
          access(sam.input).array,
          access(sam.output).array,
        );
      });
      return new AnimationClip(a.name, Math.max(...tracks.map((t) => t.times.at(-1))), tracks);
    });
    return { scene, animations };
  }
}
