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

## Generated reference video + anatomy (v3)
1. Reference clips: one stroke per 6 s video, made with a video model from a key frame of the player (same court and
   camera for every stroke). `python extract2.py pose_heavy.task clip.mp4 lm.json 0 100 --pick 0.5,0.55` (start/end
   come before `--pick`, which chooses the person nearest that screen point).
2. `python cut1.py lm.json fh cut.json [--pre 1.0] [--post 1.2] [--at s]` — the stroke kind is known, so it just finds
   the contact (fastest wrist; highest hand for oh/bd/vi/sm) and cuts 1 s before to 1.2 s after.
3. `python clean.py cut.json cc.json`, then `node bakerun.js cc.json fh stroke_fh.json`.
4. bake.js v3 keeps the body inside human limits: rest bases are calibrated from the model, torso lean ≤ 38° (back
   half that), side bend ≤ 22°, chest bend ≤ 30°, head down 28° / up 22° / yaw 65° / roll 18°, wrist ≤ 55° from the
   forearm. The head is aimed from nose + ears tipped up 12° (the nose–ear line sits below the Frankfort plane, so
   using it raw makes every head droop); the neck takes half of the head's turn; the clavicle follows the arm above
   shoulder height.
5. The clips are baked on player1; the game retargets them at load for each hero (scene.js `retargetClip`: per-bone
   world delta plus a bind-direction alignment, so A-pose and T-pose rigs both stand right; hip height is scaled).

## Posture pass for clips without a source (posefix)
`node posefixrun.js in.json out.json lean headLo headHi roll mid` — keeps a baked clip's motion but limits the chest's
lean from vertical (the excess spread over Spine/Spine1/Spine2), shifts the head's pitch curve so its mean is `mid`
(the natural nods stay) and clamps it to [headLo, headHi], and limits head roll. Used for the ready stance and
shuffles (`20 -14 6 15 -5`), back-pedal (`18 -14 6 15 -4`) and the celebration (`15 -10 22 15 4`).
