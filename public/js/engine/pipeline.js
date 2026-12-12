import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Three r160 creates its bright pass at half the supplied size. Constrain the
// actual render targets, including on orientation changes, not just resolution.
class CourtBloom extends UnrealBloomPass {
  setSize(w, h) {
    const scale = Math.min(0.65, 960 / Math.max(w, h));
    super.setSize(Math.max(32, Math.round(w * scale)), Math.max(32, Math.round(h * scale)));
  }
  dispose() {
    this.materialHighPassFilter.dispose();
    super.dispose();
  }
}

export function createPipeline(renderer, scene, camera) {
  const size = new THREE.Vector2();
  const gl = renderer.getContext();
  const hdr = renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
  const supported = hdr ? gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) : [];
  let samples = supported?.find(n => n <= 4) || 0;
  let composer = null, bloom = null;

  function dispose() {
    if (!composer) return;
    for (const pass of composer.passes) pass.dispose();
    composer.dispose();
    composer = bloom = null;
  }

  function enable(on, msaa = samples) {
    if (!on || !hdr) { dispose(); return; }
    if (composer && msaa === samples) return;
    dispose();
    samples = msaa;
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });
    composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(1); // all sizes below are physical pixels
    composer.addPass(new RenderPass(scene, camera));
    bloom = new CourtBloom(new THREE.Vector2(32, 32), 0.26, 0.29, 1.2);
    bloom.highPassUniforms.smoothWidth.value = 0.28;
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    resize();
  }

  function resize() {
    if (!composer) return;
    renderer.getDrawingBufferSize(size);
    composer.setSize(size.x, size.y);
  }

  function render(dt) {
    if (composer) composer.render(dt);
    else renderer.render(scene, camera);
  }

  function metrics() {
    const bright = bloom?.renderTargetBright;
    return { bloom: bright ? [bright.width, bright.height] : null, samples: composer ? samples : 0 };
  }
  return { enable, resize, render, dispose, metrics };
}
