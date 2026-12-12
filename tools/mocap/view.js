import {
  AnimationClip,
  AnimationMixer,
  FuegoGLB,
  PerspectiveCamera,
  Scene,
  LoopOnce,
} from '/public/js/engine/core/index.js';
import { webGL } from '/public/js/engine/native/webgl.js';

// Draw each requested pose into the same GPU surface, then copy immediately
// into the caller's contact sheet before the swap chain advances.
export async function makeView(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const driver = webGL(canvas);
  driver.resize(w, h, 'high', null);
  const { scene: model } = await new FuegoGLB().loadAsync('/public/assets/models/player1.glb');
  const scene = new Scene(),
    cam = new PerspectiveCamera(35, w / h, 0.1, 50);
  scene.add(model);
  const mixer = new AnimationMixer(model);
  return (json, time, x, y, z) => {
    mixer.stopAllAction();
    mixer.clipAction(AnimationClip.parse(json)).setLoop(LoopOnce).play();
    mixer.setTime(time);
    cam.position.set(x, y, z);
    cam.lookAt(0, 0.98, 0);
    driver.render(scene, cam, time);
    return canvas;
  };
}
