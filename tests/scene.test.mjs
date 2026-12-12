import { createScene } from '../public/js/scene.js';
import { readFileSync } from 'node:fs';
import { createDrawList } from '../public/js/engine/native/draw-list.js';
import { resources } from '../public/js/engine/native/resources.js';
import assert from 'node:assert/strict';
import test from 'node:test';
const bytes = (url) => new Uint8Array(readFileSync('public/' + url)).buffer;
const noop = () => {};
function setup() {
  const ctx = new Proxy(
    {
      measureText: () => ({ width: 42 }),
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    },
    { get: (o, k) => o[k] ?? (() => ctx) },
  );
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  globalThis.window = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener: noop,
    removeEventListener: noop,
  };
  globalThis.screen = {};
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.Image = class {
    async decode() {}
  };
  globalThis.fetch = async (url) => ({
    ok: true,
    json: () => JSON.parse(readFileSync('public/' + url, 'utf8')),
    arrayBuffer: () => bytes(url),
  });
  globalThis.XMLHttpRequest = class {
    open(method, url) {
      this.url = url;
    }
    send() {
      this.response = bytes(this.url);
      this.onload();
    }
  };
}
test('scene loads the complete roster and blends poses into independent GPU palettes', async () => {
  setup();
  const scene = createScene({ style: {} }, { display: { resize: noop, dispose: noop } });
  await scene.loadAssets();
  const gpu = resources({
    mesh: () => ({}),
    image: () => ({}),
    writeMesh: noop,
    freeImage: noop,
    freeMesh: noop,
    upload: (view, draws, n, palettes, count) => {
      assert.ok(view.every(Number.isFinite));
      assert.ok(draws.subarray(0, n * 64).every(Number.isFinite));
      assert.ok(palettes.subarray(0, count * 32 * 16).every(Number.isFinite));
      assert.equal(count, 5);
    },
  });
  const draw = createDrawList(gpu);
  for (let start = 0; start < 14; start += 4) {
    const players = Array.from({ length: 4 }, (_, i) =>
      scene.makePlayer(i % 2, 'Player', i === 0, (i + start) % 14, i === 3),
    );
    assert.ok(players.every((pm) => pm.real));
    assert.notEqual(players[0].bones.Hips, players[1].bones.Hips);
    for (let f = 0; f < 18; f++) {
      players.forEach((pm, i) =>
        scene.posePlayer(
          pm,
          {
            x: i - 2,
            z: i % 2 ? 4 : -4,
            preview: f < 3,
            previewTime: f / 60,
            yaw: 0.1,
            speed: f < 3 ? 0 : 3,
            mvx: 3,
            mvz: 0,
            split: 2,
            mood: 0,
            ball: [0, 1.3, 1],
          },
          1 / 60,
        ),
      );
      draw(scene.scene, scene.camera, 'high', f / 60);
    }
    players.forEach((p) => scene.removePlayer(p));
  }
  scene.dispose();
  gpu.dispose();
});

import { Vector3 } from '../public/js/engine/core/index.js';
test('contact distance for 14 players on both ends of the court', async () => {
  setup();
  const scene = createScene({ style: {} }, { display: { resize: noop, dispose: noop } });
  await scene.loadAssets();
  for (const [kind, h, side] of [
    ['drive', 1, 1],
    ['drive', 1, -1],
    ['volley', 1.25, 1],
    ['smash', 2.12, 1],
    ['serve', 0.85, 1],
  ]) {
    const distances = [];
    for (let id = 0; id < 14; id++) {
      const team = id % 2,
        s = team ? -1 : 1,
        over = kind === 'smash',
        pm = scene.makePlayer(team, '', false, id);
      const cp = [s * side * (over ? 0.2 : kind === 'serve' ? 0.32 : 0.45), h, s * 4.65];
      const plan = { kind, h, side, over, cp, w: 1 };
      const running = kind === 'volley';
      for (let f = -24; f <= 0; f++) {
        scene.posePlayer(
          pm,
          {
            x: running ? f / 20 : 0,
            z: s * 5,
            yaw: 0,
            speed: running ? 3 : 0,
            mvx: running ? -3 * s : 0,
            mvz: 0,
            split: 2,
            mood: 0,
            ball: cp,
            prep: f ? { ...plan, dt: -f / 60 } : null,
            swing: f ? null : { ...plan, t: 0, p: 0 },
          },
          1 / 60,
        );
      }
      const actual = pm.paddle.localToWorld(new Vector3(0, 0.294, 0));
      distances.push(actual.distanceTo(new Vector3(...cp)));
      scene.removePlayer(pm);
    }
    assert.ok(Math.max(...distances) < 0.001, kind + ' ' + side + ' ' + Math.max(...distances));
  }
  scene.dispose();
});
