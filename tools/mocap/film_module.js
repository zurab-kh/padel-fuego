
    import * as THREE from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
    window.film = async (clipJson, n) => {
      const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
      const g = await l.loadAsync('/public/assets/models/player1.glb');
      const W = 220, H = 330;
      const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W * n, H); document.body.appendChild(r.domElement);
      r.setScissorTest(true);
      const sc = new THREE.Scene(); sc.background = new THREE.Color(0x1a2240);
      sc.add(new THREE.HemisphereLight(0xffffff, 0x334466, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(2, 4, 3); sc.add(dl);
      const grid = new THREE.GridHelper(4, 8, 0x4466aa, 0x334477); sc.add(grid);
      sc.add(g.scene);
      const mixer = new THREE.AnimationMixer(g.scene);
      const clip = THREE.AnimationClip.parse(clipJson); const a = mixer.clipAction(clip); a.play();
      const cam = new THREE.PerspectiveCamera(35, W / H, 0.1, 50);
      const c = clipJson.userData.contact;
      for (let k = 0; k < n; k++) {
        const t = Math.max(0, Math.min(clip.duration - 0.01, c - 0.75 + (k / (n - 1)) * 1.2));
        mixer.setTime(t);
        const side = k % 2 === 0;
        cam.position.set(side ? 3.2 : 1.6, 1.4, side ? 1.2 : 3.2); cam.lookAt(0, 1.0, 0);
        r.setViewport(k * W, 0, W, H); r.setScissor(k * W, 0, W, H); r.render(sc, cam);
      }
      return true;
    };