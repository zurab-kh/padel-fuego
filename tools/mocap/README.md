# Mocap pipeline (video → game animation)

1. Generate a short video of one stroke with a locked-off camera (Creative Claw, `video/gemini-omni-flash`, from one key frame).
2. `python extract.py pose_landmarker_heavy.task stroke.mp4 lm.json` — MediaPipe Pose world landmarks per frame, smoothed.
3. Serve the repo root (`python3 -m http.server 8770`) and run `bake.html` in a browser (Playwright): `window.bake(lm, 'fh', '/public/assets/models/player1.json')` retargets onto the Mixamo skeleton and returns `THREE.AnimationClip` JSON.
4. Save as `public/assets/anims/stroke_<name>.json` and set `userData.contact` (seconds) to the frame where the racket meets the ball.
5. Locomotion loops (`loco_*.json`) are cut with `cut_loops.py`, which picks the start/end frames with the closest poses and blends the seam. `userData.speed` is the clip's natural ground speed (m/s), `reverse` plays it backwards. List every clip in `public/assets/anims/manifest.json`.

The game scrubs each clip so its contact frame lands on the real ball contact.
