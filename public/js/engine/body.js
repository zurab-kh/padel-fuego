import * as Fuego from './core/index.js';
import {animateHands} from './hands.js';
import {windUp,swingArms} from './impact.js';
import {aimBone} from './limb.js';
import {resetStance,plantLegs} from './footwork.js';
import {movement} from './stride.js';
import {turnBody,receiveStep} from './kinematics.js';
import {balanceChest} from './posture.js';
import {advanceMotion} from './dynamics.js';

function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function tri(x, a, b, c) { return x <= a || x >= c ? 0 : x < b ? (x - a) / (b - a) : (c - x) / (c - b); }
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
// exponential smoothing factor: the same feel at any frame rate and no snap on a long frame
function damp(k, dt) { return 1 - Math.exp(-k * dt); }

export function createBodyController(assets,rtClip,updateSwoosh){
  const _v1 = new Fuego.Vector3(), _v2 = new Fuego.Vector3(), _v3 = new Fuego.Vector3(), _q1 = new Fuego.Quaternion(), _q2 = new Fuego.Quaternion(), _q3 = new Fuego.Quaternion(), _qi = new Fuego.Quaternion();
  function twistBone(bone, angle) {
    if (Math.abs(angle) < 1e-3) return;
    bone.getWorldQuaternion(_q2);
    _q1.setFromAxisAngle(_v3.set(0, 1, 0), angle).multiply(_q2);
    bone.parent.getWorldQuaternion(_q3).invert();
    bone.quaternion.copy(_q3.multiply(_q1));
    bone.updateMatrixWorld(true);
  }
  function strokeClipName(kind, side, over) {
    const has = (n) => !!assets.strokes[n];
    if (kind === 'vibora' && has('vi')) return 'vi';
    if ((kind === 'bandeja' || kind === 'vibora') && has('bd')) return 'bd';
    if (over || kind === 'smash' || kind === 'bandeja' || kind === 'vibora' || kind === 'por3') return has('oh') ? 'oh' : 'bd';
    if (kind === 'serve') return 'svp';   // procedural underhand serve (the mocap cut turned the body away and hid the racket behind the back)
    if (kind === 'slice') return 'sl';   // no mocap cut yet: the procedural high-to-low swing
    if (side < 0) return 'bh';
    if (kind === 'lob' && has('lb')) return 'lb';
    if (kind === 'volley' || kind === 'drop' || kind === 'chiquita') return 'vo';
    return 'fh';
  }
  // Which mocap stroke to show and at what clip time, so the clip's contact frame lands on the real contact.
  function strokePlan(st) {
    const sw = st.swing, prep = st.prep;
    if (sw && sw.t !== undefined && sw.t < 1.2) {
      const n = strokeClipName(sw.kind, sw.side, sw.over), S = assets.strokes[n];
      if (!S) return null;
      const t = S.contact + sw.t;
      const w = sw.t < 0.75 ? 1 : Math.max(0, 1 - (sw.t - 0.75) / 0.4);
      return { n, S, t, w };
    }
    if (prep && prep.w > 0 && prep.dt !== undefined) {
      const n = strokeClipName(prep.kind, prep.side, prep.over), S = assets.strokes[n];
      if (!S) return null;
      const lead = Math.min(S.contact, n === 'sv' ? 0.6 : 0.95);
      if (prep.dt > lead) return null;
      // blend in together with the preparation itself (never a step into the middle of the take-back)
      // the recorded take-back has to be on screen: the clip takes over early in the anticipation (by ~0.3 s before
      // contact), not only in the last instant when the racket is already coming forward
      return { n, S, t: S.contact - Math.max(0, prep.dt), w: Math.min(1, (lead - prep.dt) / 0.18) * smooth(0, 0.45, prep.w) };
    }
    return null;
  }
  const _fwd = new Fuego.Vector3(), _y = new Fuego.Vector3(), _hand = new Fuego.Vector3(), _bodyQ = new Fuego.Quaternion();
  const _upW = new Fuego.Vector3(0, 1, 0);
  const _leanAx = new Fuego.Vector3(), _leanQ = new Fuego.Quaternion(), _yawQ = new Fuego.Quaternion(), _upAx = new Fuego.Vector3(0, 1, 0);
  const _pq=new Fuego.Quaternion();
  const previewBones=['Spine','Spine1','Spine2','Neck','Head'];
  function poseRealPlayer(pm, st, dt) {
    // every clip is bound once, up front, at zero weight: an action created mid-game snapshots the bones' current
    // (already animated) pose as its rest state, and the arms visibly jump on the first frame it plays
    if (!pm.clipsReady) {
      pm.clipsReady = true;
      for (const n in assets.strokes) if (!pm.strokeActs[n]) { const a = pm.strokeActs[n] = pm.mixer.clipAction(rtClip(pm.hero, assets.strokes[n].clip)); a.setLoop(Fuego.LoopOnce, 1); a.clampWhenFinished = true; a.play(); a.timeScale = 0; a.setEffectiveWeight(0); }
      pm.lacts = pm.lacts || {};
      for (const k in assets.loco) if (!pm.lacts[k]) { const a = pm.lacts[k] = pm.mixer.clipAction(rtClip(pm.hero, assets.loco[k].clip)); a.setLoop(Fuego.LoopRepeat); a.play(); a.time = Math.random() * assets.loco[k].clip.duration; a.setEffectiveWeight(0); }
      if (assets.cele && !pm.celeAct) { const a = pm.celeAct = pm.mixer.clipAction(rtClip(pm.hero, assets.cele.clip)); a.setLoop(Fuego.LoopOnce, 1); a.clampWhenFinished = true; a.play(); a.timeScale = 0; a.setEffectiveWeight(0); }
    }
    const base = pm.team === 0 ? Math.PI : 0;
    const sp = st.speed || 0;
    // movement-relative facing: run where you go, backpedal when retreating, square up to hit
    let target = st.yaw || 0, back = false;
    const LC = assets.loco, hasLoco = !!(LC.shufR && LC.shufL && LC.back);
    // Retreating (a lob over the head): a few backpedal steps facing the net, but at real running speed the
    // player turns and runs to the glass like a real one, instead of moonwalking backwards at sprint pace.
    const a = st.mvx !== undefined && sp > 0.3 ? Math.atan2(st.mvx, st.mvz) : 0; // 0 = toward the net, ±π = away
    const goingBack = sp > 0.3 && Math.abs(a) > 1.9;
    if (!goingBack || sp < 2.3) pm.turnBack = false;
    else if (sp > 3.0 && !pm.turnBack) { pm.turnBack = true; pm.turnSign = Math.sign(a) || 1; }
    const turnRun = sp > 4.8 || !!pm.turnBack; // turn and run; otherwise stay square to the net
    if (pm.turnBack) target = pm.turnSign * Math.min(Math.PI - 0.12, Math.abs(a));
    else if (sp > 1.1 && st.mvx !== undefined && (!hasLoco || turnRun)) {
      if (goingBack) { back = true; target = a - Math.sign(a) * Math.PI; target = Math.max(-0.6, Math.min(0.6, target)); }
      else target = Math.max(-1.5, Math.min(1.5, a));
    }
    const prep = st.prep;
    const sw = st.swing;
    const swing=windUp(pm,st,dt);
    target=target*(1-swing.weight)+swing.turn+(prep?.glassTurn||0)*(1-.55*swing.weight);
    const plan = strokePlan(st);
    pm.sws = pm.sws || {};
    let wsum = 0;
    for (const n in assets.strokes) {
      const tw = plan && plan.n === n ? plan.w*swing.weight*.24 : 0;
      pm.sws[n] = (pm.sws[n] || 0) + (tw - (pm.sws[n] || 0)) * damp((tw > (pm.sws[n] || 0) ? 10 : 7), dt);
      wsum += pm.sws[n];
    }
    pm.strokeW = Math.min(1, wsum);
    // The clip contributes footwork and posture only. The rig owns the swing.
    // Aim through the anticipated intercept before the forward stroke.
    if(prep && swing.target && !swing.serveReady){
      const look=Math.atan2((swing.target[0]-st.x)*(pm.team===0?-1:1),
        .85+Math.abs(swing.target[2]-st.z));
      target+=look*.24*swing.load;
    }
    turnBody(pm,target,movement.turnRate,dt);
    receiveStep(pm,st.split??2,sp,swing.weight,dt,!st.preview && !st.mood);
    pm.g.position.set(st.x, 0, st.z);
    // lean into acceleration (start, stop, cut) from the ankles; eased off while striking
    if (dt > 1e-4) {
      const vx = st.vx ?? (pm.px === undefined ? 0 : (st.x - pm.px) / dt);
      const vz = st.vz ?? (pm.pz === undefined ? 0 : (st.z - pm.pz) / dt);
      const okV = Math.abs(vx) < 12 && Math.abs(vz) < 12;
      if (okV && pm.pvx !== undefined) {
        const ax = (vx - pm.pvx) / dt, az = (vz - pm.pvz) / dt, k = damp(6, dt);
        pm.ax = (pm.ax || 0) + (Math.max(-25, Math.min(25, ax)) - (pm.ax || 0)) * k;
        pm.az = (pm.az || 0) + (Math.max(-25, Math.min(25, az)) - (pm.az || 0)) * k;
      }
      if (okV) { pm.pvx = vx; pm.pvz = vz; }
      pm.px = st.x; pm.pz = st.z;
    }
    {
      const sp2 = Math.hypot(pm.pvx || 0, pm.pvz || 0);
      // tilt vector (world xz): toward the acceleration, plus a little into the direction of a fast run
      let lx = (pm.ax || 0) * 0.006 + (sp2 > 0.5 ? (pm.pvx / sp2) * Math.min(0.05, sp2 * 0.01) : 0);
      let lz = (pm.az || 0) * 0.006 + (sp2 > 0.5 ? (pm.pvz / sp2) * Math.min(0.05, sp2 * 0.01) : 0);
      const lm = Math.hypot(lx, lz), cap = movement.lean * (1 - swing.weight * .65) * (1 - (pm.celeW || 0));
      if (lm > cap) { lx *= cap / lm; lz *= cap / lm; }
      pm.lx = (pm.lx || 0) + (lx - (pm.lx || 0)) * damp(5, dt);
      pm.lz = (pm.lz || 0) + (lz - (pm.lz || 0)) * damp(5, dt);
      const ang = Math.hypot(pm.lx, pm.lz);
      _leanAx.set(pm.lz, 0, -pm.lx); if (ang > 1e-4) _leanAx.normalize(); else _leanAx.set(1, 0, 0);
      _leanQ.setFromAxisAngle(_leanAx, ang);
      _yawQ.setFromAxisAngle(_upAx, base + pm.yaw);
      pm.body.quaternion.copy(_leanQ).multiply(_yawQ);
    }
    advanceMotion(pm.motion,dt,pm.ax||0,pm.az||0,pm.pvx||0,pm.pvz||0,pm.yawV||0,
      swing.side*(swing.through*6-swing.load*5+swing.contact*(swing.over?14:8)));
    // locomotion blend: idle / walk / run / sprint (Meshy) + mocap ready, shuffle L/R, backpedal
    const W = pm._W || (pm._W = {}), LW = pm._LW || (pm._LW = {});   // reused every frame (no garbage)
    W.idle = 1 - smooth(0.25, 1.3, sp); W.walk = tri(sp, 0.4, 1.5, 2.8); W.run = tri(sp, 2.0, 3.6, 5.2); W.sprint = smooth(4.0, 5.6, sp);
    for (const k in LW) LW[k] = 0;
    if (hasLoco && !turnRun && !st.preview) {
      const mv = smooth(0.25, 1.1, sp), inv = 1 / Math.max(sp, 1e-3);
      const fw = Math.max(0, st.mvz || 0) * inv, bw = Math.max(0, -(st.mvz || 0)) * inv;
      const lf = Math.max(0, st.mvx || 0) * inv, rt = Math.max(0, -(st.mvx || 0)) * inv;
      const ready = LC.ready ? 1 - mv : 0;
      W.idle *= LC.ready ? 0 : 1;
      W.walk *= fw; W.run *= fw; W.sprint *= fw;
      LW.ready = ready + (LC.ready ? 0 : 0);
      LW.shufL = mv * lf; LW.shufR = mv * rt; LW.back = mv * bw;
      if (!LC.ready) W.idle = 1 - mv;
      // forward at jogging pace with no Meshy weight left (very slow forward step): use walk
      if (fw > 0 && W.walk + W.run + W.sprint < 0.05) W.walk = mv * fw;
    }
    let sum = 0; for (const k in W) sum += W[k]; for (const k in LW) sum += LW[k];
    sum = Math.max(sum, 1e-3);
    const dir = back ? -1 : 1;
    for (const k in pm.acts) {
      const a = pm.acts[k];
      pm.w[k] += ((W[k] || 0) / sum - pm.w[k]) * damp(10, dt);
      const ewk = pm.w[k] * (1 - pm.strokeW) * (1 - (pm.celeW || 0));
      a.enabled = ewk > 1e-4;   // a clip at zero weight is not evaluated at all (it stays bound: no pop when it returns)
      a.setEffectiveWeight(ewk);
      a.timeScale = k === 'idle' ? 1 : dir * pm.style.cadence * Math.max(0.6, sp / (k === 'walk' ? 1.4 : k === 'run' ? 3.6 : 5.6));
    }
    // celebration clip after a won point
    const celeOn = !!assets.cele && (st.mood || 0) > 0.05;
    if (celeOn && !pm.celeOn) pm.celeT = 0;
    pm.celeOn = celeOn;
    if (celeOn) pm.celeT += dt;
    pm.celeW = (pm.celeW || 0) + ((celeOn ? 1 : 0) - (pm.celeW || 0)) * damp(6, dt);
    if (assets.cele && (pm.celeAct || pm.celeW > 0.001)) {
      let a = pm.celeAct;
      if (!a) { a = pm.celeAct = pm.mixer.clipAction(rtClip(pm.hero, assets.cele.clip)); a.setLoop(Fuego.LoopOnce, 1); a.clampWhenFinished = true; a.play(); }
      a.timeScale = 0; a.enabled = pm.celeW > 1e-4; a.time = Math.min(assets.cele.clip.duration - 0.01, pm.celeT || 0); a.setEffectiveWeight(pm.celeW);
    }
    const keepW = (1 - pm.strokeW) * (1 - (pm.celeW || 0));
    pm.lw = pm.lw || {}; pm.lacts = pm.lacts || {};
    let mocapLocoW = 0;
    for (const k in LC) {
      const tw = (LW[k] || 0) / sum;
      pm.lw[k] = (pm.lw[k] || 0) + (tw - (pm.lw[k] || 0)) * damp(10, dt);
      let a = pm.lacts[k];
      if (!a && pm.lw[k] < 0.001) continue;
      if (!a) { a = pm.lacts[k] = pm.mixer.clipAction(rtClip(pm.hero, LC[k].clip)); a.setLoop(Fuego.LoopRepeat); a.play(); a.time = Math.random() * LC[k].clip.duration; }
      const sp0 = LC[k].speed || 0;
      a.timeScale = (LC[k].reverse ? -1 : 1) * (k === 'ready' ? 0.75 : Math.max(0.6, Math.min(k === 'back' ? 1.9 : 3.2, sp / Math.max(0.4, sp0))));
      a.enabled = pm.lw[k] * keepW > 1e-4;
      a.setEffectiveWeight(pm.lw[k] * keepW);
      mocapLocoW += pm.lw[k];
    }
    pm.mocapLocoW = Math.min(1, mocapLocoW) * keepW;
    // mocap stroke layer: each clip scrubbed so its contact frame meets the real contact
    pm.stT = pm.stT || {};
    for (const n in assets.strokes) {
      let a = pm.strokeActs[n];
      const w = pm.sws[n] || 0;
      if (!a && w < 0.001) continue;
      if (!a) { a = pm.strokeActs[n] = pm.mixer.clipAction(rtClip(pm.hero, assets.strokes[n].clip)); a.setLoop(Fuego.LoopOnce, 1); a.clampWhenFinished = true; a.play(); }
      a.timeScale = 0; a.enabled = w > 1e-4;
      if (plan && plan.n === n) {
        // a clip already on screen never jumps in time (the prep's arrival estimate and the real swing rarely
        // agree to the frame: a 0.15 s skip around contact threw the hand ~1 m in one frame) — it plays
        // between 0.3x and 2.6x speed until it is back on the plan; a clip still fading in just snaps
        const prev = pm.stT[n];
        if (prev === undefined || w < 0.08 || dt <= 0 || dt > 0.1) pm.stT[n] = plan.t;
        else pm.stT[n] = Math.max(prev + dt * 0.3, Math.min(prev + dt * 2.6, plan.t));
      } else if (pm.stT[n] !== undefined) pm.stT[n] += dt;
      if (pm.stT[n] !== undefined) a.time = Math.min(assets.strokes[n].clip.duration - 0.01, Math.max(0, pm.stT[n]));
      a.setEffectiveWeight(w);
    }
    // undo last frame's crouch (hips + leg IK) before the clips play: bones no clip rewrites must not accumulate it
    resetStance(pm.stance,pm.bones.Hips);
    pm.mixer.update(dt);
    if(st.preview){
      const rest=assets.rest[pm.hero].m;
      for(const name of previewBones){
        const bone=pm.bones[name];
        if(bone && rest[name])bone.quaternion.slerp(rest[name].q,0.86);
      }
      pm.bones.Spine1?.rotateX(0.026+Math.sin(st.previewTime*1.6)*0.012);
    }else if(!st.mood){
      const breath=Math.sin(pm.breathTime*2*Math.PI/movement.breathPeriod)
        *(1-smooth(.2,1.35,sp))*(1-swing.weight);
      pm.bones.Spine1?.rotateX(.013*breath);
      pm.bones.Spine2?.rotateX(.008*breath);
    }
    // smash hop
    let hopT = 0;
    // Start the jump before impact and preserve the height reached at
    // contact. A late change of shot must never teleport a player upward.
    if (prep?.over && !sw) {
      // Higher balls require a full push off the court. Keep the centre
      // of mass on a parabola through impact, with a bounded peak.
      const reach=pm.studioRig?Math.max(0,.503-pm.bones.RightForeArm.position.length()-pm.bones.RightHand.position.length()):0;
      const rise=pm.style.jump+.04+(1.41-swing.shoulderY)*.88+reach;
      // A high slice usually has a planted lead foot. Leave the court
      // only for a lob too high to cut from the ground.
      const lift=swing.highSlice?smooth(2,2.22,prep.h):smooth(1.8,2.12,prep.h);
      const height=Math.min(.38,Math.max(.14,rise)+Math.max(0,prep.h-2.12)*.72)*lift;
      const u=clamp01(1-Math.max(0,prep.dt)/Math.max(0.14,Math.sqrt(2*height/9.81)));
      hopT=height*u*(2-u);
      pm.takeoff=hopT;
    } else if (sw?.over) {
      const u=clamp01(sw.t/Math.max(0.14,Math.sqrt(2*(pm.takeoff||0)/9.81)));
      hopT=(pm.takeoff||0)*(1-u*u);
      if(!pm.takeoff && !swing.highSlice) hopT=0.12*4*u*(1-u)*(1-pm.strokeW);
    } else {
      pm.takeoff=0;
      hopT=Math.max(0,(pm.hop||0)-dt*1.6);
    }
    // The airborne torso keeps its take-off momentum during a change
    // of direction. Bleed the offset into bent knees on landing.
    if(hopT>.012 && !(pm.hop>.012)){
      pm.launchX=pm.pvx||0;pm.launchZ=pm.pvz||0;
    }
    const flight=smooth(.008,.11,hopT)*(1-swing.contact);
    const airDrag=damp(hopT>.01?12:21,dt);
    pm.driftX=(pm.driftX||0)+(Math.tanh(((pm.launchX||0)-(pm.pvx||0))*.28)*flight*.10-(pm.driftX||0))*airDrag;
    pm.driftZ=(pm.driftZ||0)+(Math.tanh(((pm.launchZ||0)-(pm.pvz||0))*.28)*flight*.10-(pm.driftZ||0))*airDrag;
    pm.hop=hopT;
    hopT += pm.splitRise;
    if (st.mood > 0 && !assets.cele) hopT += Math.abs(Math.sin(performance.now() / 160)) * 0.12 * st.mood;
    pm.body.position.y = hopT;
    // step into the ball: ramp toward the real contact point on the take-back, ease back after the hit
    let rx = 0, rz = 0;
    if (sw && sw.reach) { const k = smooth(0.4, 0, sw.t); rx = sw.reach[0] * k; rz = sw.reach[1] * k; }
    else if (prep && prep.reach) { const k = smooth(0, 1, prep.w); rx = prep.reach[0] * k; rz = prep.reach[1] * k; }
    pm.reachX = (pm.reachX || 0) + (rx - (pm.reachX || 0)) * damp(18, dt);
    pm.reachZ = (pm.reachZ || 0) + (rz - (pm.reachZ || 0)) * damp(18, dt);
    pm.body.position.x = pm.reachX+(pm.team===0?1:-1)*swing.shift;
    pm.body.position.z = pm.reachZ-(pm.team===0?1:-1)*(swing.lean-.055*swing.serveSpace);
    const inertia=.045*(1-swing.contact)*(1-smooth(0,.08,hopT));
    pm.body.position.x+=swing.brakeX*inertia+pm.driftX*(1-swing.contact);
    pm.body.position.z+=swing.brakeZ*inertia+pm.driftZ*(1-swing.contact);
    pm.g.updateMatrixWorld(true);
    // ---- knees: get down to a low ball (hips drop, two-bone leg IK keeps both feet planted) ----
    {
      let cr = 0;
      const lowK = (h) => (h === undefined ? 0 : clamp01((0.85 - h) / 0.55));
      if (sw && sw.p < 1 && !sw.over) cr = lowK(sw.h) * (sw.p < 0.5 ? 1 : 1 - (sw.p - 0.5) / 0.5);
      else if (prep && prep.w > 0 && !prep.over) cr = lowK(prep.h) * prep.w;
      if (prep && prep.kind === 'serve') cr = Math.max(cr, 0.35 * prep.w);
      cr = Math.max(cr,.88*(st.dive||0),pm.splitBend,.10*smooth(.5,3,sp)*(1-swing.weight));
      if(sw?.over && pm.takeoff>0){
        // Brace just before touchdown. Absorb the descent, then extend.
        const land=sw.t-Math.sqrt(2*pm.takeoff/9.81);
        const load=smooth(-.065,.024,land)*(1-smooth(.024,.23,land));
        cr=Math.max(cr,load*(.23+.62*pm.takeoff));
      }
      if(st.mood<0) cr=Math.max(cr,-st.mood*0.4);
      cr=Math.max(cr,swing.load*(swing.over?.46:.24));
      if(!swing.over)cr=Math.max(cr,clamp01((1.07-(swing.action?.h??1))/.53)*swing.weight);
      // Extend the knees as the player pushes off, before leaving the floor.
      if(prep?.over && prep.h>1.8)cr*=.25+.75*smooth(.22,.37,prep.dt??.4);
      pm.crouch = (pm.crouch || 0) + ((cr * 0.16 + .026*swing.defence + swing.dip + .067*swing.brake + pm.style.stance*clamp01(1-sp/2)) - (pm.crouch || 0)) * damp(10, dt);
      plantLegs(pm,st,dt,base+pm.yaw,hopT);
    }

    // ---- arms: two-bone IK along a stroke path (hand position + racket direction, body frame) ----
    const b = pm.bones;
    if (!b.RightArm || !b.RightForeArm || !b.RightHand) return;
    // Drive the opposite shoulder from the actual planted feet. A shuffle
    // moves mostly across the body and needs a smaller counter-swing.
    swing.run=st.preview||st.mood?0:smooth(.35,4.2,sp)*(1-swing.weight)*(1-swing.serveReady);
    if(swing.run>0 && b.RightFoot && b.LeftFoot){
      b.RightFoot.getWorldPosition(_v1);
      b.LeftFoot.getWorldPosition(_v2);
      _v1.sub(_v2);
      const stride=-(_v1.x*Math.sin(base+pm.yaw)+_v1.z*Math.cos(base+pm.yaw));
      pm.pump??=0;
      pm.pump+=(Math.tanh(stride*2.1)-pm.pump)*damp(32,dt);
      b.Spine1?.rotateY(-pm.pump*.082*swing.run);
      b.Spine2?.rotateX(.046*swing.run);
    }else pm.pump=0;
    swing.pump=pm.pump*swing.run;
    if(b.Spine)twistBone(b.Spine,swing.twist*.43-swing.pelvis*.55+swing.chase*.32);
    if(b.Spine2 || b.Spine1)twistBone(b.Spine2 || b.Spine1,swing.twist*.57+swing.chase*.68);
    balanceChest(pm,st,swing,dt);
    if(pm.studioRig && !st.mood && !st.salute && !(pm.celeW>.02)){
      // Match the spine to the stance. Retargeted thoracic extension
      // used to put the neck behind the pelvis during a low strike.
      const ground=1-(swing.over?.46*swing.weight:0);
      _fwd.set(0,1,st.preview?.055:.13+.12*swing.low).normalize().applyQuaternion(pm.body.quaternion);
      aimBone(b.Spine,b.Neck,_fwd,.87*ground);
      _q1.identity();
      b.RightArm.parent.quaternion.slerp(_q1,.78*ground);
      b.LeftArm.parent.quaternion.slerp(_q1,.78*ground);
      b.Spine.updateMatrixWorld(true);
    }
    animateHands(pm,swing,dt);
    swingArms(pm,st,dt);
    pm.wrist?.update();
    if(st.preview && b.LeftHand && swing.support<.01){
      const tip=b.LeftHand.children.find(c=>c.isBone);
      if(tip)aimBone(b.LeftHand,tip,_v3.set(-0.14,-0.97,0.18).normalize().applyQuaternion(pm.body.quaternion),1);
    }
    // head follows the ball
    if (st.ball && b.Head) {
      pm.body.getWorldQuaternion(_bodyQ); _fwd.set(0, 0, 1).applyQuaternion(_bodyQ); _fwd.y = 0; _fwd.normalize();
      // Measure from the eyes, including the lunge. Hold the gaze near
      // the predicted impact as the ball leaves the blade.
      b.Head.getWorldPosition(_v2);
      _v1.fromArray(st.ball);
      if(swing.target)_v1.lerp(_v3.fromArray(swing.target),swing.contact);
      _v1.sub(_v2);
      const dy=_v1.y;
      _v1.y=0;
      const range=_v1.length();
      let yaw=0,pitch=0;
      if(range>.2 && !(st.mood<0)){
        _v1.divideScalar(range);
        const ang=Math.atan2(_fwd.x*_v1.z-_fwd.z*_v1.x,_fwd.dot(_v1));
        yaw=-Math.max(-1.22,Math.min(1.22,ang))*.82;
        pitch=Math.atan2(dy,Math.max(.66,range))*.54;
      }
      if(st.preview){pitch=-.059+.019*Math.sin(st.previewTime*1.1);yaw=.14+.095*Math.sin(st.previewTime*.67);}
      const step=Math.min(.35,dt*6.4);
      pm.gaze=(pm.gaze||0)+Math.max(-step,Math.min(step,(yaw-(pm.gaze||0))*damp(15,dt)));
      pm.nod=(pm.nod||0)+(pitch-(pm.nod||0))*damp(12,dt);
      // Counter the chest rotation before adding the ball tracking angle.
      // Without this the head turns twice on a cross-body backhand.
      let compensation=0;
      if(pm.headForward && !st.preview && !st.mood){
        b.Head.getWorldQuaternion(_q2);
        _v2.copy(pm.headForward).applyQuaternion(_q2);
        compensation=.84*Math.atan2(_fwd.x*_v2.z-_fwd.z*_v2.x,_fwd.dot(_v2));
      }
      twistBone(b.Neck || b.Head,Math.max(-1.16,Math.min(1.16,pm.gaze+compensation)));
    }
    // keep the head level: mocap clips and the body lean tip it; a player holds the head upright and turns it
    if (b.Head && pm.headUp) {
      const w = (st.mood > 0.05 ? 0.35 : 0.85) * (1 - (pm.celeW || 0) * 0.6);
      b.Head.getWorldQuaternion(_q2);
      _v3.copy(pm.headUp).applyQuaternion(_q2);                 // the head's own "up" in world space
      if(st.mood<0) {
        _fwd.set(0,0,1).applyQuaternion(pm.body.quaternion).multiplyScalar(-st.mood*0.38).add(_upW).normalize();
        _q1.setFromUnitVectors(_v3, _fwd);
      } else {
        _fwd.set(0,0,1).applyQuaternion(pm.body.quaternion).multiplyScalar(-(pm.nod||0)).add(_upW).normalize();
        _q1.setFromUnitVectors(_v3,_fwd);
      }
      _qi.identity().slerp(_q1, w);
      _q1.copy(_qi).multiply(_q2);
      // Clamp the final world-space turn as well as the gaze target.
      // A new locomotion clip may move the neck in the same frame.
      if(pm.lastHead && dt>0 && dt<.15){
        const a=2*Math.acos(Math.min(1,Math.abs(_q1.dot(pm.lastHead))));
        if(a>dt*11)_q1.slerp(pm.lastHead,1-dt*11/a);
      }
      (pm.lastHead??=new Fuego.Quaternion()).copy(_q1);
      b.Head.parent.getWorldQuaternion(_q3).invert();
      b.Head.quaternion.copy(_q3.multiply(_q1));
      b.Head.updateMatrixWorld(true);
      if(pm.motion.gaze){
        // Resolve the remaining gaze in head space after neck and torso IK.
        // Shift the iris by at most 3.6 mm even on a passing ball.
        const gaze=pm.motion.gaze;
        let x=0,y=0;
        if(st.preview){
          x=-.12+.053*Math.sin(st.previewTime*1.41);
          if(pm.hero===9)x+=.105*Math.tanh(7*Math.sin(st.previewTime*1.57-.4));
          y=.035+.018*Math.cos(st.previewTime*1.82);
        }else if(st.ball && !st.mood){
          b.Head.worldToLocal(_v1.set(st.ball[0],st.ball[1],st.ball[2]));
          _v1.y-=.088;
          _v1.normalize();
          x=Math.max(-.33,Math.min(.33,_v1.x));
          y=Math.max(-.28,Math.min(.26,_v1.y));
        }
        const k=damp(23,dt);
        gaze[0]+=(x-gaze[0])*k;
        gaze[1]+=(y-gaze[1])*k;
        const expression=st.preview?.34+.26*Math.sin(st.previewTime*1.13):Math.max(-.55,Math.min(1,st.mood||0));
        gaze[2]+=(expression-gaze[2])*damp(5,dt);
        gaze[3]+=(Math.min(1,swing.load*.58+swing.contact+.24*swing.run)-gaze[3])*damp(11,dt);
      }
    }
    pm.paddle.getWorldPosition(_hand); pm.paddle.getWorldQuaternion(_pq);
    _y.set(0, 1, 0).applyQuaternion(_pq);
    _v1.copy(_hand).addScaledVector(_y, 0.16); _v2.copy(_hand).addScaledVector(_y, 0.402);
    updateSwoosh(pm.swoosh, _v1, _v2, swing.weight>.55 && swing.t>-.07 && swing.t<.15, dt);
    if (pm.ring) pm.ring.material.opacity = 0.6 + Math.sin(performance.now() / 260) * 0.3;
  }

  function poseSimplePlayer(pm, st, dt) {
    pm.g.position.set(st.x, 0, st.z);
    const face = pm.team === 0 ? Math.PI : 0;
    pm.yaw ??= st.yaw||0;
    turnBody(pm,st.yaw||0,movement.turnRate,dt);
    pm.body.rotation.y = face + pm.yaw;
    const swing=windUp(pm,st,dt);
    receiveStep(pm,st.split??2,st.speed||0,swing.weight,dt,!st.preview && !st.mood);
    const sp = Math.min(1, (st.speed || 0) / 5);
    pm.runPhase += dt * (5 + 9 * sp);
    const ph = pm.runPhase;
    // ready stance when idle: knees bent, slight bounce
    const idle = 1 - sp;
    const crouch = 0.25 * idle + 0.12 + pm.splitBend*.55;
    pm.legs.forEach((l, i) => {
      const s = Math.sin(ph + i * Math.PI);
      l.hip.rotation.x = -crouch + s * 0.8 * sp;
      l.knee.rotation.x = crouch * 1.8 + Math.max(0, -Math.cos(ph + i * Math.PI)) * 1.1 * sp;
    });
    pm.body.position.y = -crouch * 0.12 + Math.abs(Math.sin(ph)) * 0.05 * sp + Math.sin(ph * 0.5) * 0.01 * idle;
    pm.body.position.y+=pm.splitRise;
    const k=damp(10,dt);
    pm.chest.rotation.x+=(.18*idle+.25*sp+.04*(st.mvz||0)/movement.speed-pm.chest.rotation.x)*k;
    pm.chest.rotation.z+=(-movement.lean*(st.mvx||0)/movement.speed-pm.chest.rotation.z)*k;
    pm.chest.rotation.y=swing.turn+swing.twist;
    if(swing.over)pm.body.position.y+=.21*swing.weight*(1-smooth(0,.24,Math.abs(swing.t)));
    pm.g.updateMatrixWorld(true);
    swingArms(pm,st,dt);
    if (pm.ring) pm.ring.material.opacity = 0.6 + Math.sin(performance.now() / 260) * 0.3;
  }
  return (pm,st,dt)=>pm.real?poseRealPlayer(pm,st,dt):poseSimplePlayer(pm,st,dt);
}
