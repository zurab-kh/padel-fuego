---
name: game-animation
description: Use when working on character animation, strokes, locomotion, blending/transitions, IK, mocap cleanup or game feel (hit-stop, responsiveness) in Padel Fuego's three.js players.
---

# Game animation & game feel — Padel Fuego knowledge base

Technique-dense reference for a mobile three.js game: Mixamo skeleton, `AnimationMixer` clips baked from
video pose estimation (`tools/mocap/`), procedural IK on top (`public/js/scene.js`), swipe-to-hit input
(`public/js/main.js`). Every technique names its source.

**Source tags.** `[code]` = read directly in the author's published source code (most reliable).
`[talk]`/`[book]` = the original talk or book, known here only through the cited summaries.
`[2nd]` = secondary write-up. `[heur]` = an engineering default proposed here, not taken from a source.
Network note: theorangeduck.com, gdcvault.com and most blogs were unreachable from the research sandbox. Holden's
techniques were therefore read in his GitHub code (same algorithms as the articles). Talks are summarised from
search-indexed write-ups. Check the `[talk]` and `[2nd]` numbers against the original before you rely on them.

---

## 0. Frame pipeline (order matters)

Run these steps each frame, in this order (`[heur]`, with the order from Holden's controller, `[code]`
github.com/orangeduck/Motion-Matching/blob/main/controller.cpp):

1. Read input. Update the **simulation object** (code-driven position and velocity, spring-smoothed). Predict its trajectory.
2. Pick and advance the clips: locomotion phase, stroke clip time warped to the contact.
3. `mixer.update(dt)` produces the base pose.
4. **Inertialization / dead-blend offsets** go on the base pose (transition smoothing).
5. Synchronise the root: adjust or clamp the character toward the simulation (§2.3).
6. Procedural layers: lean, torso coil, look-at (head to ball), additive breathing.
7. IK last: legs and foot locks, then the racket arm to the ball, then the off-hand. Re-run FK between IK stages.
8. Render. Read IK targets in world space **after** `updateMatrixWorld()`.

**three.js gotchas** (`[code]` github.com/mrdoob/three.js/blob/dev/src/animation/PropertyMixer.js):
- If the action weights on a property sum to **< 1**, `PropertyMixer.apply` mixes in the bone's *original
  (bind) state* for the remainder. A crossfade whose weights dip below 1 sags toward the T/bind pose. Keep
  the weights normalised (Σw = 1 per layer), or hold a full-weight base layer underneath.
- `apply` only calls `setValue` when the blended value **changed** since the last frame. A bone driven by a
  paused clip (`timeScale = 0`, same weight) is *not rewritten*, so procedural edits from the last frame
  **accumulate**. Snapshot each IK-touched bone's local quaternion right after `mixer.update` and restore it
  next frame before you write, or write absolute values computed from that snapshot.
- `crossFadeFrom/To` fade the weights **linearly** (`_scheduleFading`, a 2-key linear interpolant) and evaluate
  **both** clips for the whole fade. A linear weight ramp gives a velocity discontinuity at both ends, which
  you see as the "pop". `warp=true` also ramps the timeScales between the clip-duration ratio and 1
  (github.com/mrdoob/three.js/blob/dev/src/animation/AnimationAction.js).
- An action with `enabled = false` skips evaluation but stays in the active list. An action with weight 0
  skips the interpolants (`if (weight > 0)`). Call `stop()` on actions you won't need for a while.

---

## 1. Blending and transitions

### 1.1 Frame-rate-independent smoothing (use everywhere instead of `lerp(a, b, k*dt)`)
Holden, "Spring-It-On" `[code]` github.com/orangeduck/Spring-It-On/blob/main/common.h
(article: theorangeduck.com/page/spring-roll-call):
```js
const LN2 = 0.69314718056;
const fastNegExp = x => 1 / (1 + x + 0.48*x*x + 0.235*x*x*x);          // ≈ e^-x, cheap
// halflife = time to close 50% of the gap. Exact for any dt (variable mobile frame times).
const damper = (x, g, halflife, dt) => x + (g - x) * (1 - fastNegExp(LN2 * dt / (halflife + 1e-5)));
```
- `lerp(x, g, dt*k)` is frame-rate dependent and overshoots when `dt*k > 1`. A damper with half-life h is
  equivalent to `k = ln2 / h`, so `dt*3.5` ≈ a 0.2 s half-life.
- **lag = halflife / ln2** (≈1.44·h): the time constant by which a smoothed signal trails its input (`halflife_to_lag`).

### 1.2 Critically damped spring (smooth velocity too — use for weights, camera, look-at, yaw)
`[code]` Spring-It-On `simple_spring_damper_exact`:
```js
// state {x, v}; converges to g with no overshoot; damping d = 4·ln2/halflife, y = d/2
function springDamper(s, g, halflife, dt) {
  const y = (4 * LN2 / (halflife + 1e-5)) / 2, j0 = s.x - g, j1 = s.v + j0 * y, e = fastNegExp(y * dt);
  s.x = e * (j0 + j1 * dt) + g;  s.v = e * (s.v - j1 * y * dt);
}
```
- Decay-to-zero variant (`decay_spring_damper_exact`): the same with g = 0. This is the core of inertialization.
- **Timed spring** (reach g at time t_goal, e.g. "racket at contact point exactly at contact"),
  `timed_spring_damper_exact`: track an intermediate goal that moves linearly from x_i to g over t_goal. Aim the
  spring at the point *lag* seconds ahead on that line, so it arrives on time despite smoothing.
- Damping ratio form (`spring_damper_exact_ratio`): `stiffness = (d/(2·ratio))²`. A ratio < 1 gives a
  controlled overshoot. Use it for secondary motion (racket wobble, hair, shirt) and keep ratio = 1 for the body.

### 1.3 Inertialization (offset-decay transitions)
Bollo, "Inertialization: High-Performance Animation Transitions in Gears of War", GDC 2018 `[talk]`
gdcvault.com/play/1025331 (slides media.gdcvault.com/gdc2018/presentations/bollo_david_inertialization_high_performance.pdf).
Holden's spring formulation `[code]` github.com/orangeduck/Motion-Matching/blob/main/spring.h and controller.cpp.
- Idea: switch to the new clip **instantly** (evaluate only one pose, so it costs less than a crossfade). Store per bone
  the offset *(old pose − new pose)* and its velocity, then decay that offset to 0. The motion stays
  continuous in position **and** velocity.
- Transition (per bone; src = the pose currently shown, dst = the new clip's first pose):
  ```
  off_x = (src_x + off_x) − dst_x ;  off_v = (src_v + off_v) − dst_v          // vectors (root/hips pos)
  off_q = abs( off_q · src_q · inv(dst_q) ) ;  off_w = (src_w + off_w) − dst_w // quats (abs = shortest arc)
  ```
- Update each frame: `decaySpring(off, halflife, dt)`, output `x = in_x + off_x`, `q = off_q · in_q`
  (decay the quaternion offset in scaled-angle-axis space: `j0 = 2·log(off_q)`, then expmap back).
- **Default halflife 0.1 s** (`inertialize_blending_halflife = 0.1f` in Holden's demo). You need bone velocities. In
  three.js, finite-difference the previous two output poses: `w ≈ 2·log(q_t · inv(q_{t−1})) / dt`.
- Bollo's version `[2nd]` (animforgesystems.com/blog/inertialization-and-dead-blending.html): fit a **quintic**
  `x(t)` from (x0, v0, a0) to (0, 0, 0) over the blend time, per bone along the offset axis. Two safeguards: if v0
  points away from 0, set it to 0 (no overshoot). If it heads toward 0 too fast, shorten the blend
  (commonly `t1 = min(t1, −5·x0/v0)` `[heur]`; this exact expression was not verified in the slides).
- Use for: idle↔stroke, stroke→recovery, reaction interrupts, any time the game *cuts* to a clip.
  Pairs naturally with "evaluate only one clip" mobile budgets.

### 1.4 Dead blending (safer alternative when poses differ a lot)
Holden, dead blending `[code]` github.com/orangeduck/Spring-It-On/blob/main/deadblending.c
(article theorangeduck.com/page/dead-blending):
```
on transition: ext_x = current_x; ext_v = current_v; t = 0
each frame while t < blendtime:
  ext_v = decay(ext_v, decay_halflife, dt)       // optional: extrapolated velocity dies off
  ext_x += ext_v·dt ; t += dt
  α = smoothstep(t / blendtime)                   // 3α²−2α³
  out = lerp(ext_x, in_x, α)  (slerp for quats)
```
- Like a crossfade, but from an **extrapolation of the old pose** instead of a second playing clip. Only one
  clip is evaluated. It cannot overshoot the way inertialization can when src and dst velocities are opposed.
  Use a smoothstep weight, never linear.
- Starting values `[heur]`: blendtime 0.15–0.25 s, decay_halflife 0.05–0.1 s. Unreal ships it as an engine
  primitive ("dead blend" in SpringMath, dev.epicgames.com/documentation/unreal-engine/API/Runtime/Core/SpringMath).

### 1.5 Blend-time guidance (sports)
`[heur]`, anchored on Holden's demo defaults where noted:
| Transition | Method | Time |
|---|---|---|
| any clip switch | inertialize | halflife 0.08–0.12 s (Holden default 0.1) |
| locomotion loop ↔ loop (walk/run/shuffle) | phase-synced weights, spring-damped | halflife 0.1–0.2 s |
| ready → stroke take-back | inertialize / dead blend | 0.06–0.1 s (must read < 100 ms, §4.1) |
| stroke follow-through → ready | dead blend | 0.2–0.3 s (no input pressure, can be soft) |
| IK weight on/off (foot lock, racket-to-ball) | damper | halflife 0.1 s (Holden `ik_blending_halflife`) |
| gait speed change | spring on desired velocity | halflife 0.27 s (Holden `simulation_velocity_halflife`) |

### 1.6 Pop checklist
- Σ weights per layer = 1 (bind-pose bleed, §0). Normalise after every weight edit.
- Quaternion hemisphere: before a lerp/slerp, `if (dot(a,b) < 0) b = −b`. Inertialization offsets need `abs()`.
- Phase-match loops: when you swap walk→run, start the new clip at the same normalised foot phase (§2.4).
- Weights driven by a spring, not a linear ramp. A linear ramp has a C1 break at both ends.
- Clip ends: `LoopOnce + clampWhenFinished` freezes the last frame, which looks dead. Inertialize into the next state instead.
- Hips/root channels: blend them in the character's local frame, not world, or turns snap.

---

## 2. Motion matching ideas a small game can borrow

### 2.1 What MM is
Clavet, "Motion Matching and The Road to Next-Gen Animation", GDC 2016 (For Honor) `[talk]`
gdcvault.com/play/1023280. Topics: pose/velocity matching, trajectory matching, pose/trajectory/event
matching, procedural touch-ups (summary: gamedeveloper.com/programming/most-inspiring-game-animation-tech-talks-of-2016 `[2nd]`).
Matched features are mostly foot positions and velocities. **For Honor also matched the weapon position** `[2nd]`
(jiahaoli.org/blog/2023/05/02/motion-matching-in-unreal-engine-52-motion-matching-in-for-honor/).
For padel the analogue is the racket-head position and velocity.

### 2.2 Holden's reference feature vector `[code]` (Motion-Matching/database.h, controller.cpp)
| Feature | Dim | Weight |
|---|---|---|
| left/right foot position (root space) | 6 | 0.75 |
| left/right foot velocity | 6 | 1.0 |
| hip velocity | 3 | 1.0 |
| future trajectory positions at +20/+40/+60 frames (xz, root space) | 6 | 1.0 |
| future trajectory directions at +20/+40/+60 frames (xz) | 6 | 1.5 |
- Normalisation: per feature *group*, `scale = mean std of its dims / weight`, `f' = (f − mean)/scale`. Groups
  are comparable and the weights mean what they say.
- Search when **0.1 s** have passed (`search_time`), when the input changes sharply (velocity/rotation change
  thresholds), or at the end of an animation. Exclude the ±20 frames around the current frame and clip ends.
- Transition to the best match by **inertialization (halflife 0.1 s)**, never a crossfade.
- The data is **mirrored** at build time (`generate_database.py`), doubling the coverage for free.
  A forehand clip mirrored gives a left-hander's forehand.

### 2.3 Simulation object, trajectory prediction, sync `[code]` (controller.cpp; article
theorangeduck.com/page/code-vs-data-driven-displacement)
- The character position is a **code-driven spring** on velocity (gameplay owns it). Animation follows:
  ```js
  // critically damped velocity spring with halflife h: integrates position exactly
  function springCharacter(s, vGoal, h, dt) { const y = 2*LN2/h, j0 = s.v - vGoal, j1 = s.a + j0*y, e = fastNegExp(y*dt);
    s.x = e*((-j1)/(y*y) + (-j0 - j1*dt)/y) + j1/(y*y) + j0/y + vGoal*dt + s.x;
    s.v = e*(j0 + j1*dt) + vGoal;  s.a = e*(s.a - j1*y*dt); }
  ```
  Predict the future trajectory by calling it with dt = i·Δ from the current state (no loop integration).
  The same function gives "where will I be at contact time" for stroke selection.
- Holden's defaults: velocity and rotation halflife **0.27 s**. Run speeds fwd/side/back **4.0/3.0/2.5 m/s**, walk
  **1.75/1.5/1.25 m/s**. Sideways and backward are slower, and padel shuffles are sideways.
- **Strafe mode**: facing comes from a separate desired direction (camera or target), not from the velocity.
  This is the "face the net/ball while shuffling" mode.
- Keep animation and simulation together:
  - *Adjustment by velocity*: move the character toward the simulation, but by at most `ratio·|v|·dt`
    (ratio 0.5, halflives pos 0.1 s / rot 0.2 s). It never moves while standing still, so you get no visible sliding.
  - *Clamping*: hard limit of 0.15 m and 90° between the character and the simulation.
  - After any root edit, shift the inertializer's transition frames too (`inertialize_root_adjust`).

### 2.4 Mini-MM for Padel Fuego (no database) `[heur]`
- **Stroke selection as nearest-neighbour**. For each stroke clip, store features at its contact marker: racket-head
  position relative to the pelvis (height, lateral, forward), racket velocity direction, stance (open or closed), and
  the time from clip start to contact. At swing time, query with the predicted ball position at contact (in the
  pelvis frame of the *predicted* character position), the required time-to-contact, and the shot type. Normalise per group as in §2.2
  and pick the lowest cost. Add a small bias toward the current clip family to avoid flicker.
- **Locomotion as tiny MM**. Features = local velocity (fwd, side) plus foot phase. Choose the loop and its start time
  whose foot phase matches the current feet (left-foot-down ↔ left-foot-down). Inertialize the switch.
- **Re-query cadence**: every 0.1 s, or immediately when the ball trajectory changes (a bounce, a glass rebound, the
  opponent's hit). The same cadence as Holden's `search_time`.
- Learned MM (Holden et al., SIGGRAPH 2020, dl.acm.org/doi/abs/10.1145/3386569.3392440; code in the same repo)
  swaps the database for decompressor, stepper and projector nets to save memory. It is not needed at a few dozen clips.

---

## 3. Procedural animation and IK

### 3.1 Two-bone IK (arm: shoulder-elbow-wrist; leg: hip-knee-ankle) `[code]` controller.cpp `ik_two_bone`
```
clamp target: if |t−a| > (lab+lcb − buffer) pull t onto that sphere      // buffer 0.015 m: never fully straight
ac_ab_0 = acos(dot(n(c−a), n(b−a)))        ba_bc_0 = acos(dot(n(a−b), n(c−b)))
ac_ab_1 = acos((lab²+lat²−lcb²)/(2·lab·lat))   ba_bc_1 = acos((lab²+lcb²−lat²)/(2·lab·lcb))
axis0 = n(cross(c−a, pole))   // pole: e.g. knee-forward / elbow-down-back
a_rot = rot(axis0, ac_ab_1−ac_ab_0) ; b_rot = rot(axis0, ba_bc_1−ba_bc_0)   (in local frames)
then rotate a so (c−a) points at (t−a):  rot(n(cross(c−a,t−a)), acos(dot(n(c−a),n(t−a))))
```
- Clamp every `acos` input to [−1, 1]. The extension buffer kills the knee/elbow "snap" at full reach.
- Pole choice: elbows bend down and back (behind the swing plane). Knees point over the toes. Blend the pole with
  the animated elbow or knee direction so the clip's style survives.
- **Look-at** (`ik_look_at`): rotate a bone so a child point aims at a target. Use it for the head/eyes to the ball,
  the hand-to-racket roll, and the toe-to-contact.

### 3.2 Foot locking / planting `[code]` controller.cpp `contact_update` + IK section
- Contact detection (offline, `generate_database.py`): toe speed **< 0.15 m/s** → contact. Then **median filter
  size 6** (majority vote) to remove flicker.
- Runtime lock: on contact start, lock the point at the foot position with y = foot height (**0.02 m**). While
  locked, feed the lock point with zero velocity. **Unlock** when the animated foot drifts more than **0.2 m** from the
  lock (`ik_unlock_radius`) or the contact ends. Every lock and unlock is an **inertialized** transition of the
  foot target, so feet never teleport.
- Apply: two-bone IK hip→knee→heel to (lock + heel−toe offset), then look-at to aim the heel at the toe contact, then
  rotate the toe so its tip (toe length **0.15 m**) stays above the foot height.
- Blend the IK on and off with a halflife of **0.1 s**.
- Hip adjustment `[2nd]`: when the planted feet can't reach (crouch to a low ball, wide stance), lower the pelvis
  first, then solve the legs. A Mixamo pipeline that plants feet by solving **hip height only** (Mixamo rigs are
  FK-only offline): github.com/squall01337/mixamo-llm-mocap. Runtime rule `[heur]`:
  `pelvisDrop = max(0, max over feet(|hip→target| − (legLen − 0.015)))`, damped with halflife 0.08 s.

### 3.3 Rosen / Overgrowth: few poses plus procedural layers
Rosen, "Animation Bootcamp: An Indie Approach to Procedural Animation", GDC 2014 `[talk]`
youtube.com/watch?v=LNidsMesxSE (summaries: gamedeveloper.com/design/video-an-indie-approach-to-procedural-animation,
blog.littlepolygon.com/posts/loco1/, letsbuild.gg/sketchpunk/overgrowth-gdc-inspired-animation-system-12im `[2nd]`).
- **Responsiveness first**: the character controller and physics come first and feel right with a capsule.
  Animation is layered on top and never gates movement.
- Locomotion is built from very few key poses (a walk cycle of 2–4 keys), interpolated with **cubic**
  (not linear) interpolation and driven by movement, so stride matches speed and no foot slides.
- Complexity comes from **separate layers** (lean, bob, arm swing, head look, ragdoll reaction), each togglable
  and visualisable. Debug them one at a time.
- Borrowable: drive the loop phase by **distance travelled / stride length**, not by time:
  `phase += |v_ground|·dt / strideLen`. Lean into acceleration: `lean = clamp(k·a_local, ±12°)` `[heur]`,
  spring-smoothed.

### 3.4 Additive and partial-body layering in three.js `[code]` (AnimationUtils.js, AnimationAction.js)
- Additive: `THREE.AnimationUtils.makeClipAdditive(clip, refFrame=0, refClip=clip, fps=30)`, then
  `mixer.clipAction(clip, root, THREE.AdditiveAnimationBlendMode)`. It accumulates on top of the normal layers
  (`accumulateAdditive`). Use it for breathing, fatigue slump, "pumped" chest-out after a winner, and a hit-reaction recoil.
  The reference frame must be a neutral pose of the same skeleton.
- Partial-body (no built-in masks): build a clip copy whose `tracks` are filtered by bone name.
  Lower body = hips + legs from locomotion. Upper body = spine and above from the stroke. Spread the stroke's spine
  influence across the spine chain `[heur]`: Spine 0.3, Spine1 0.6, Spine2 1.0. Otherwise the hips twist
  against the run. Hips **translation** always comes from locomotion.
- `AnimationUtils.subclip(clip, name, startFrame, endFrame, fps)` cuts the take-back, swing and recovery phases
  from one baked stroke, so each phase can be time-warped differently (§5.1).

### 3.5 Root motion vs in-place
- Holden's rule `[code]`: gameplay owns the root (simulation). Animation is pulled toward it by adjustment and
  clamping (§2.3). Root motion that must hit a target is better **warped** than trusted.
- Unreal Motion Warping, "Skew Warp" `[2nd]` dev.epicgames.com/documentation/unreal-engine/motion-warping-in-unreal-engine:
  inside a marked **warp window**, root motion is scaled and rotated so the root reaches a target transform
  (position and/or rotation) at the window's end. Translation and rotation can be warped separately. "Subtract remaining
  root motion" makes the actor arrive when the animation ends. Padel: the window is from the take-back to contact, and
  the target is the stance point that puts the racket's contact point on the ball.
- FIFA, "Animation Warping for Responsiveness in FIFA Soccer" (McComas & Sanmiya, EA) `[talk]`
  gdcvault.com/play/1012342: warp mocap turns at runtime for responsiveness. Extend warping to any animation
  that must reach a point at a time. Warping vs blending trade-offs.

---

## 4. Animation principles applied to games

### 4.1 Responsiveness thresholds (Swink, *Game Feel*, 2008) `[book]` via
lizengland.com/blog/review-game-feel-by-steve-swink/, arxiv.org/pdf/2011.09201 `[2nd]`
- Real-time control rests on three thresholds: impression of motion, **perceived instantaneous response**, and
  **continuity of response**.
- Input → visible response **≤ 100 ms** feels instant (the machine's part of the correction cycle). Beyond
  **~240 ms** control feels broken.
- Continuity: a < 100 ms response still breaks continuity if further input is locked out until an animation
  ends. Street Fighter II answers within ~100 ms even mid-move.
- Budget for a mobile swipe `[heur]`: touch event → next rAF (≤16 ms) + 1–2 frames of pipeline latency. The **first
  visible pose change must happen in the same or next frame**: start the take-back instantly (inertialize, §1.3),
  even if the shot is resolved later.

### 4.2 Anticipation, follow-through, readability (Cooper, *Game Anim*) `[book]`
linkedin.com/pulse/12-principles-animation-video-games-jonathan-cooper,
gamedeveloper.com/production/the-12-principles-of-animation-in-video-games `[2nd]`
- Every frame of player anticipation is input lag. Designers want ~0 and animators want more. **Put weight and power
  in the follow-through**: hold strong, readable poses *after* the action.
- Define a **control-return frame**. Before it the follow-through plays. After it, any input cancels into the next
  action. With no input the whole follow-through plays out.
- Don't *blend* into an anticipation pose (that's slow). Snap or inertialize into it.
- **AI opponents may have more anticipation**, which reads as telegraphing and makes the game fair and readable. For
  the player, keep it short.
- Readability: avoid single-axis motion (characters are seen from many angles). Use a clear silhouette at contact
  (racket away from the body, extended arm). The five fundamentals are feel, fluidity, readability, context, elegance.

### 4.3 Timing and spacing (Williams, *The Animator's Survival Kit*) `[book]`
schoolofmotion.com/blog/photoshop-animation-eases, pluralsight.com/resources/blog/software-development/character-animation-fundamentals-timing-spacing `[2nd]`
- Timing = how many frames. Spacing = how the poses are distributed across them. Slow-out/slow-in cluster
  in-betweens near the extremes. A strike is the opposite: **sparse spacing through contact** (fast) and dense around the
  extreme take-back and the finish.
- For a procedural swing: take-back `easeOut` (fast start, settle), forward swing `easeIn` accelerating into
  contact (max racket speed **at** contact, never decelerating into it), follow-through `easeOut` with a hold.
- Breakdowns and arcs: hand paths must arc (shoulder-centred), never straight-line lerps between keys. Interpolate the
  racket target on a circle or Bézier around the shoulder.

### 4.4 Hit-stop, shake, squash `[2nd]` (gamedesign.gg/glossary/hit-stop/, swordarcade.xyz/guides/game-feel-hitstop-and-screen-shake/)
- Hit-stop: light **2–3 frames**, medium **4–6**, heavy **6–10** at 60 fps (~35–90 ms in other guides). Freeze
  **both** striker and struck object (racket and ball). Never stack consecutive stops. Too much feels gluey or laggy.
- For a racket sport `[heur]`: 0 ms for ordinary shots, 40–60 ms on a flat smash or a perfect-timing hit, 80–120 ms only
  for a "por tres" or winner moment. Keep the camera and particles running during the freeze (time-scale gameplay only).
- Juice canon: Jonasson & Purho, "Juice it or lose it" (2012), gdcvault.com/play/1016789. Nijman, "The art of
  screenshake" (2013): screen shake, slow motion for emphasis, **permanence** (marks that stay, e.g. ball
  scuffs on glass), bigger impacts (medienwissenschaft.uni-bayreuth.de/wp-content/uploads/GxD-10-Game-Feel.pdf `[2nd]`).
- Squash and stretch on the ball at contact and bounce: scale along the velocity by `1 + k·|Δv|`, preserve volume
  (`s_perp = 1/sqrt(s_par)`), 2–3 frames `[heur]`.

### 4.5 Input forgiveness (platformer analogues) `[2nd]` gamemaker.io/fr/blog/flynn-advanced-jump-mechanics
- **Input buffer**: a press up to N frames *early* is stored and fires when legal (example: a 10-frame jump buffer).
  **Coyote time**: grace *after* the window closes (example: 2 frames at 30 fps). A comment suggests scaling it with speed.
- Padel mapping `[heur]`: an **early swipe** (ball not yet in reach) is buffered up to ~150 ms and the swing is auto-timed to
  contact. A **late swipe** is accepted up to ~80 ms after the ideal contact, graded "late" (wider, weaker shot), not
  rejected. Visual timing feedback (perfect/early/late) must match what the animation shows.

---

## 5. Sports-game specifics (contact sync, footwork)

### 5.1 Syncing a swing clip to ball contact
- **Contact marker** per clip (`userData.contact` seconds) plus phase markers `[heur]`: `prepStart`,
  `swingStart` (forward swing begins), `contact`, `controlReturn`, `end`.
- **Time-warp the forward-swing phase only** (racket speed reads from it). Given the predicted contact time `T`
  and now `t`, with clip time `c` before contact: `rate = (contact − c) / (T − t)`. Clamp to **[0.7, 1.4]** `[heur]`.
  If outside, adjust the *take-back* (hold at the top, or skip in by starting the clip later) rather than over-speeding
  the swing. After contact, play at rate 1 so the follow-through reads naturally.
- **Choose clips by geometry**: bucket by contact height (low < 0.6 m, mid 0.6–1.2 m, high 1.2–1.8 m, overhead
  > 1.8 m `[heur]`), side (forehand/backhand from the ball's lateral offset to the pelvis), and distance
  (reach/lunge vs set). Then nearest-neighbour inside the bucket (§2.4).
- **Procedural fix-up near contact**: blend a two-bone arm IK in over the last ~0.1–0.15 s before contact. The hand
  target is `ballPos − R_hand·racketFaceOffset`, so the *face centre*, not the hand, meets the ball. Blend it out
  over ~0.15 s after. This "IK when the ball is near" pattern is from gamedev.net/forums/topic/675001-how-to-adjust-the-players-animation-for-a-3d-tennis-game/ `[2nd]`.
- Read the racket head's **world position each frame** and launch the ball from the strings, so the visual contact
  equals the gameplay contact (pattern from github.com/scarsymmetry899/deuces_interactive_invite `[2nd]`).
- Intercepting a moving ball's future position is an EA technique (Henry Allen, "Environmental and Motion Matched
  Interactions; Madden, FIFA and Beyond", gdcvault.com/play/1027465 `[talk]`). Plan the approach from the predicted
  interception point (§2.3 trajectory prediction), not the current ball position.
- Move the **feet/root into the stance point** during the approach (warp window §3.5). Don't stretch the arm past the
  IK extension buffer. If the ball is out of reach, pick a lunge or reach clip, or accept a miss.

### 5.2 Split-step, shuffle, recovery
- Split-step timing (tennis return of serve) `[2nd]`: take-off **~40 ms before** the opponent's contact, landing
  **~160 ms after** (Avilès et al. 2002, cited in Mecheri et al. 2019, pure.port.ac.uk/ws/files/13666713/Mecheri_et_al._Accepted.pdf).
  A split step reached targets sooner (764 vs 868 ms) (pmc.ncbi.nlm.nih.gov/articles/PMC5304278). Elite players
  delay their commitment (johk.pl/?p=4117).
- Game rule `[heur]`: trigger a small hop clip (or a procedural 3–5 cm pelvis dip-and-pop) so the landing lands
  ≤ 0.16 s after the opponent's contact. Start the first move step from the landing with the knees loaded.
- Shuffle facing the net: use strafe mode (§2.3). Side speed is lower than forward (Holden 3.0 vs 4.0 m/s run). Use
  crossover steps for long lateral runs and turn-and-run only toward the back glass.
- Recovery: after `controlReturn`, inertialize toward the ready pose. Move the root back to the formation spot
  (net or back, partner-relative) with the velocity spring, halflife ~0.27 s.
- Ready pose: knees flexed, racket up in front (head height at the net, chest height at the back) `[heur]`.

---

## 6. Padel stroke biomechanics for animators

All strokes use a **continental grip** as the default (serve, volley, bandeja, chiquita; most players
groundstrokes too). The swing is **compact**: a full tennis loop sends the ball into the glass. Most players hit a
**one-handed backhand** for reach to the glass. Contact is **in front of the front hip, about waist height** on groundstrokes.
Sources (all `[2nd]`, coaching sites): racketrise.co.uk/blog/padel-forehand-technique, racketrise.co.uk/blog/padel-backhand-guide,
studypadel.com/articles/padel-vs-tennis, tennisoverload.com/differences-between-tennis-and-padel/, padelmad.co.uk/gameplay/mastering-the-padel-bandeja-guide/,
pelotista.com/blog/the-bandeja-shot-in-padel, padelvs.com/blog/en/como-aprender-la-bandeja-en-padel, simplepadel.com/padel-bandeja/,
padel.how/techniques/bandeja-vs-vibora-vs-smash/, padelmad.co.uk/gameplay/mastering-the-vibora/, padelcoachfinder.com/learn/padel-vibora,
padel-rules.com/techniques/bajada/, actu-padel.com/en/bajada-padel-definition-use-mistakes/, padel-rules.com/techniques/chiquita/,
thepadelbrief.com/en/blog/how-to-serve-in-padel, studypadel.com/how-to-play/rules/serve. The sources disagree on
exact heights. The ranges below are the consensus. Heights are for a 1.80 m player `[heur]` conversion.

| Stroke | Preparation / backswing | Contact (rel. body) | Face / spin | Follow-through |
|---|---|---|---|---|
| **Drive** (forehand) | unit turn, racket back to ~shoulder height, short, no loop | front hip, waist height (0.8–1.1 m), arm ~extended | slightly open → flat/slice | forward toward target, finish ~shoulder, short |
| **Revés** (backhand, 1-handed) | shoulder turn so the back faces the side wall, racket at the opposite hip/shoulder | in front of the front foot, waist, a bit further forward than the forehand | open, slice-heavy | forward-up, arm extends, non-racket arm back for balance |
| **Volea** (volley) | almost none: racket stays in front, turn shoulders | well in front, chest–head height at the net | open, punch/block with slice | very short (≤ 30 cm), stop, back to ready |
| **Bandeja** | sideways under the lob, racket up behind the head, off-arm points at the ball | in front, ~1 o'clock, from shoulder to ~0.2–0.3 m above head | open, slice/backspin | across and down to the opposite hip, shorter than a smash, then step in to the net |
| **Víbora** | like the bandeja, more coil, racket drops further behind | higher or further in front (sources conflict: some say lower and more to the side) | strong sidespin + slice, cuts across the side of the ball | across the body, hip → opposite side, faster wrist snap |
| **Remate / smash** (flat, "por 3") | full overhead, trophy pose, deep knee bend, jump allowed | highest point, in front of the hitting shoulder, arm fully extended | flat (or topspin "kick") | down toward the floor and across, full pronation |
| **Bajada** (off the back glass) | run back past the ball, freeze, racket head high, sideways | after the rebound as the ball drops, in front of the body, shoulder height or higher | slice/flat, hit **down** to the feet | across-down like a bandeja/smash. Leave space from the glass |
| **Chiquita** | same backswing as a drive or lob (disguise), short | in front, low–waist, soft | open, under the ball → dips over the net | very short, "soft hands" |
| **Globo** (lob) | drive-like, lower start | in front, below the ball, low–waist | very open, lift (slice or topspin) | **upward** finish, high above the head |
| **Saque** (serve) | bounce the ball beside the front foot, short take-back beside the hip | at or **below waist** (FIP max **1.06 m**, `[2nd]` studypadel), in front | open/slice or flat | forward and up toward the diagonal box |

Animator rules (derived):
- Contact pose: arm near full extension, racket face perpendicular to the intended direction, **wrist firm (laid back)**.
  Padel uses less wrist than tennis, except the víbora snap and smash pronation.
- Overheads (bandeja, víbora, smash) share a preparation (sideways, off-arm pointing at the ball). Make them the **same
  take-back clip + three different swings**, so the opponent can't read the shot early (disguise = readability trade-off).
- Footwork: side-step or shuffle to set up, small adjustment steps, weight transfer forward through contact. After
  overheads, step forward to retake the net.
- Kinetic chain for power shots (legs → trunk rotation "X-factor" → shoulder internal rotation → elbow extension →
  forearm pronation). In smashes across racket sports, trunk rotation and joint-angle factors had the largest effect
  (meta-analysis, tmfv.com.ua/journal/article/view/2720 `[2nd]`). Animate the pelvis leading the shoulders by ~2–4 frames `[heur]`.

---

## 7. Cleaning mocap from video pose estimation

### 7.1 Filtering
- **One Euro filter** (Casiez, Roussel, Vogel, CHI 2012) `[code]` github.com/casiez/OneEuroFilter/blob/main/javascript/OneEuroFilter.js:
  ```
  α(fc) = 1 / (1 + τ/Te),  τ = 1/(2π·fc), Te = 1/freq
  dx = (x − x̂_prev)·freq ;  dx̂ = lowpass(dx, α(dcutoff))          // dcutoff default 1 Hz
  fc = mincutoff + β·|dx̂| ;  x̂ = lowpass(x, α(fc))
  ```
  Defaults: mincutoff 1.0, β 0, dcutoff 1.0. **Tuning** (authors, cristal.univ-lille.fr/~casiez/1euro): set
  β = 0 and mincutoff ≈ 1 Hz. Hold still or move slowly and lower mincutoff until the jitter is gone with acceptable lag.
  Then move fast and raise β (try 0.001, 0.01, 0.1… ×10 steps; the scale depends on units) until the lag is gone.
  - Best for **causal/online** use: live pose, IK targets, touch input smoothing. For offline clips a zero-phase filter is better.
- **Butterworth, zero-lag** (`filtfilt`, forward + backward: phase-free, effective order doubled). Winter's biomechanics
  standard is **2nd-order at 6 Hz** for marker data in gait (pmc.ncbi.nlm.nih.gov/articles/PMC3916920 `[2nd]`). Faster
  segments need higher cutoffs. Per-region cutoffs matching `tools/mocap/clean.py` (torso 3, legs 6, arms 11 Hz) are
  sensible. The racket wrist/hand in a smash can need 12–15 Hz `[heur]`, or a swing gets blunted and contact speed is lost.
  - Residual analysis can choose the cutoff per signal, but it doesn't always match the true optimum
    (ojs.ub.uni-konstanz.de/cpa/article/view/2197 `[2nd]`). Check by eye on the filmstrip.
- Filter **positions before IK/retarget**, then filter **rotations** lightly in log space (quaternion → rotation vector,
  hemisphere-fixed, filter, exp back). Never filter quaternion components directly.
- Never smooth across contact: drop the cutoff around the contact frame or pin the contact pose afterwards.

### 7.2 Contacts and planting
- Contact = low **and** slow. Holden: toe speed < **0.15 m/s** + median filter size 6 `[code]`. MotioNet uses height
  plus velocity labels (arxiv.org/pdf/2006.12075 `[2nd]`). Add **hysteresis** `[heur]`: enter at
  h < 0.05 m && v < 0.15 m/s, exit at h > 0.08 m || v > 0.4 m/s.
- Quality metrics (Rempe et al. 2020, arxiv.org/pdf/2007.11678 `[2nd]`): **skate** = the fraction of contact frames where the
  foot moves > 2 cm. **Float** = the fraction of contact frames > 3 cm above the ground. Target ~0 on both after cleaning.
- Plant: hold the contact position (mean or first-frame) for the contact span. Blend in and out over ~0.1 s
  (`clean.py` uses 0.12 s). Fix the leg with two-bone IK or the pelvis height. Pin the floor to the lowest foot point,
  smoothed at ~1.5 Hz (as `clean.py` does).

### 7.3 Skeleton, retarget
- **Bone lengths constant**: set each bone to the **median joint distance over the clip** (Rempe et al.). Re-project the joints
  root-outwards along their filtered directions. MotioNet makes the same point with a single inferred skeleton.
- Retarget by **directions, not positions**: per bone, the rotation aligns the rest direction with the observed parent→child
  direction. Use a twist reference (e.g. the hand plane from wrist/index/pinky, hips from the L/R hip vector, chest
  from the shoulder line) to fix roll.
- Mapping sparse pose-estimator joints (17–33) onto Mixamo's 22+ bones creates **zero-length or unconstrained bones**
  (spine split, neck, toes) (Neural Kinematic Networks, arxiv.org/pdf/1804.05653 `[2nd]`). Distribute the spine bend
  over Spine/Spine1/Spine2 (e.g. 0.3/0.35/0.35) and derive the toes from the heel→foot_index line.
- **Mirror** every clip to double the set (L↔R bone swap, negate x position, quaternion (x, −y, −z, w) for a mirror across the
  YZ plane), as Holden does `[code]`. This gives a left-handed player or a backhand variant.
- Loops: choose the cut frames with the closest pose and velocity, then blend the seam (as `cut_loops.py` does). Set
  `userData.speed` to the clip's ground speed so the playback rate = v_actual / v_clip (clamp 0.6–1.6 `[heur]`; outside
  that switch clips).

---

## 8. Mobile WebGL performance (three.js skinned characters)

- **Bone texture**: three.js packs each skeleton's matrices into a float DataTexture,
  `size = max(4, ceil(sqrt(bones·4)/4)·4)` texels per side, re-uploaded every frame (`Skeleton.computeBoneTexture`
  `[code]` github.com/mrdoob/three.js/blob/dev/src/objects/Skeleton.js). Mixamo ≈ 65 bones → a 20×20 texture. Cheap for 4
  players, but **one skeleton per character**: meshes of one character must share the skeleton, or it is posed and
  uploaded N times (github.com/MrityunjayBhardwaj/TheBasher/issues/1737 `[2nd]`).
- **Mixer CPU** cost ≈ (active actions × tracks evaluated) + (bindings applied). `AnimationMixer.update` is the main CPU cost
  with many skinned meshes. Bone visibility doesn't matter. Throttling animation updates helps
  (discourse.threejs.org/t/optimization-of-large-amounts-100-1000-of-skinned-meshes-cpu-bottlenecks/58196 `[2nd]`).
  - One mixer per character. Keep the active action count small: `stop()` unused strokes. Weight-0 actions skip
    interpolation but are still iterated.
  - Strip unused tracks (fingers, face, scale tracks, end bones) from clips at load. Mixamo clips carry
    position tracks on every bone; keep position only on Hips. Rotation-only tracks cut cost by ~40% `[heur]`.
  - Resample/dedupe keys: `clip.optimize()` / glTF-Transform `resample` (lossless dedupe, tolerance 1e-4;
    gltf-transform.dev/modules/functions/functions/resample) plus `meshopt` keyframe compression for downloads.
- **Animation LOD** `[heur]`: far or off-screen bots update the mixer every 2nd frame (accumulate dt) and skip IK and foot locks.
  The camera-near player gets full IK at the full frame rate. Never LOD the human player's racket arm.
- **Bounds**: SkinnedMesh bounding spheres are computed once from the bind pose (`[code]` SkinnedMesh.js: "should be
  recomputed per frame" if animated, which is expensive). Set a generous fixed `boundingSphere` (radius ~1.3 m around the
  hips) or `frustumCulled = false` for the 4 players. Never recompute per frame on mobile.
- **Budgets** `[2nd]` (abratabia.com/game-animation/animate-3d-characters.php): < 10k triangles and ~30 bones per
  character as a web guideline, 8–10 bones for distant crowd characters. For 4 hero players on modern phones, 10–20k tris
  each with a ≤ 65-bone Mixamo rig is fine `[heur]`. Use 4 influences per vertex and run `normalizeSkinWeights()` after edits.
- **GC**: no per-frame allocation in animation code. Preallocate the scratch `Vector3`/`Quaternion` (already the
  pattern in scene.js: `_qa`, `_qb`...). Cache bone references by name once.
- **Fixed-step vs variable dt**: use exact dampers and springs (§1) so the feel is the same at 30, 60 and 120 Hz. Clamp
  `dt ≤ 1/20` after a tab switch.

---

## 9. Apply to Padel Fuego: the 10 highest-impact changes

Ordered by impact/effort for `public/js/scene.js` (poses, IK), `public/js/main.js` (input, hit-stop) and `tools/mocap/`.

1. **Inertialize every clip switch** (stroke start, stroke→ready, loco family swaps, celebration). After
   `mixer.update`, compute per-bone offsets as in §1.3 (halflife 0.08–0.12 s) and apply them before IK. This replaces weight
   fades for discrete switches, so only one stroke clip is evaluated. It removes the pops and stays continuous in velocity.
2. **Replace frame-rate-dependent lerps with exact dampers/springs** (§1.1–1.2). Examples: the camera's
   `camPos.lerp(tmpV, min(1, dt*3.5))` → `damper(.., halflife 0.2)`, plus every weight and IK-weight ramp → a spring with halflife
   0.1 s. The feel then stays identical at 30, 60 and 120 fps on phones.
3. **Normalise layer weights to Σ = 1** (or keep a full-weight ready/idle base under the strokes) so `PropertyMixer` never
   bleeds the bind pose into a blend (§0). Restore the snapshotted local quaternions before IK every frame so paused clips
   don't accumulate procedural edits.
4. **Zero-latency take-back on swipe start**: on `pointerdown` or the first swipe sample, inertialize into the
   stroke's take-back that frame (≤ 1 frame visible response, §4.1). Resolve the shot type on release. Add an early-swipe buffer
   (~150 ms) and a late grace (~80 ms) graded as early or late rather than missed (§4.5).
5. **Phase-marked strokes + forward-swing-only time warp**: add `swingStart` and `controlReturn` markers to each stroke JSON
   next to `contact`. Warp only the swing segment (rate clamped 0.7–1.4), hold or skip on the take-back, and play the follow-through
   at 1.0 (§5.1). After `controlReturn` any input cancels (Cooper).
6. **Stroke choice by nearest neighbour on contact geometry** (§2.4): per-clip features at contact (racket-head height,
   lateral, forward offset in the pelvis frame, time-to-contact), normalised per group, queried with the *predicted* contact point
   from the spring trajectory (§2.3). Mirror the clips to fill the backhand and left-handed gaps cheaply (§7.3).
7. **Foot locking with unlock radius** at runtime (§3.2): toe contacts from the clips (speed < 0.15 m/s, median 6), lock at
   y = 0.02 m, unlock at 0.2 m drift, inertialized lock transitions, IK blend halflife 0.1 s. Most valuable during shuffles and
   when the root is adjusted toward the simulation, where feet visibly slide.
8. **Simulation-led root with velocity-limited adjustment** (§2.3): the gameplay position is a critically damped velocity spring
   (halflife ~0.27 s, side speed < forward). The visual root follows with `adjustment ≤ 0.5·|v|·dt` and a 0.15 m clamp, and loop phase
   is driven by distance travelled. This removes sliding at low speed and keeps the hitboxes exact.
9. **Split-step keyed to the opponent's contact** (§5.2): fire a split-step hop timed so landing is ≤ 160 ms after the opponent
   strikes. Then the first step launches from loaded knees. Bots get the same, with a slightly later commit for readability.
10. **Contact juice tuned per shot** (§4.4): ball squash and stretch on contact and bounce (2–3 frames). Hit-stop 40–60 ms on
    smashes and perfect hits, freezing both the racket and the ball, with the camera and particles running. Never stack it. Keep
    the existing slow-mo for big moments. Strings and glass "permanence" (a brief scuff mark) where the ball hits.

Also queued for the mocap tools: hysteresis on contacts (§7.2), median-length bone fixing before the retarget (§7.3), a
12–15 Hz cutoff for the racket hand on overheads (§7.1), and rotation-space (log-quaternion) smoothing after the retarget.
