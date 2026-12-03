# Mocap pipeline (video → game animation)

1. Generate a short video of one stroke with a locked-off camera (Creative Claw, `video/gemini-omni-flash`, from one key frame).
2. `python extract.py pose_landmarker_heavy.task stroke.mp4 lm.json` — MediaPipe Pose world landmarks per frame, smoothed.
3. Serve the repo root (`python3 -m http.server 8770`) and run `bake.html` in a browser (Playwright): `window.bake(lm, 'fh', '/public/assets/models/player1.json')` retargets onto the Mixamo skeleton and returns `THREE.AnimationClip` JSON.
4. Save as `public/assets/anims/stroke_<name>.json` and set `userData.contact` (seconds) to the frame where the racket meets the ball.
5. Locomotion loops (`loco_*.json`) are cut with `cut_loops.py`, which picks the start/end frames with the closest poses and blends the seam. `userData.speed` is the clip's natural ground speed (m/s), `reverse` plays it backwards. List every clip in `public/assets/anims/manifest.json`.

The game scrubs each clip so its contact frame lands on the real ball contact.

## Real footage (v2)

Any video of a player (a match broadcast, a training clip, phone footage):

1. `python extract2.py pose_landmarker_heavy.task match.mp4 lm.json [start_s end_s] [--pick x,y]` — tracks one player
   (crop around them, upscaled), MediaPipe Pose heavy, world landmarks, smoothed. `--pick` chooses the player
   (position 0..1 in the first frame) when several are in view.
2. `python segment.py lm.json seg [--hand L]` — finds every stroke (wrist-speed peaks), classifies it
   (oh / fh / bh / vo) and cuts one clip per stroke with its contact time.
3. `python clean.py seg_3_fh.json seg_3_fh_c.json` — per-region low-pass (torso 3 Hz, legs 6 Hz, arms 11 Hz),
   floor pinning and foot plants (no skating). Method after the WHAM footwork notes in caioebueno/padel's
   docs/decisions/0012 (ideas only; that repository has no licence and its clips are not public).
4. `node bakerun.js seg_3_fh_c.json fh stroke_fh.json` — retargets onto the game's player skeleton (player1.glb).
5. `node filmclip.js stroke_fh.json film.png` — filmstrip on the 3D model to check it before it goes in the game.
