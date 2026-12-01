import * as THREE from 'three';

// Retargets animation clips from one humanoid rig onto another with different bone names/axes.
// Uses world-space rotation deltas from each rig's rest pose, baked at a fixed frame rate.
//
// The two rigs rarely rest in the same pose (a T-posed skin borrowing from an A-posed rig, legs
// together vs. apart). Left alone, that difference is baked into every frame: arms held too high,
// elbows bent the wrong way. So the arm and leg segments are first lined up with the source rig's
// rest pose, which makes each limb point where the source limb points on every frame.
//
// Creature skins (golem, werewolf) are built very differently from the rig they borrow from, and
// matching its limbs exactly squeezes their stance. Those pass a hand-picked reference pose instead
// (see refPose below) and keep their own leg shape.

function canon(rawName) {
  let s = rawName.toLowerCase().replace(/mixamorig/g, '');
  let side = '';
  if (/left/.test(s) || /(^|[^a-z])l(?=[^a-z]|$)/.test(s)) side = 'L';
  else if (/right/.test(s) || /(^|[^a-z])r(?=[^a-z]|$)/.test(s)) side = 'R';
  s = s.replace(/left|right/g, '').replace(/(^|[^a-z])[lr](?=[^a-z]|$)/g, '$1').replace(/[^a-z0-9]/g, '');
  if (/finger|thumb|index|middle|ring|pinky|twist|end$|nub|ik|pole|ctrl/.test(s)) return null;
  let part = null;
  if (/hips|pelvis/.test(s)) part = 'hips';
  else if (/spine/.test(s)) part = 'spine' + (parseInt(s.replace(/\D/g, '') || '0', 10));
  else if (/chest/.test(s)) part = 'chest';
  else if (/neck/.test(s)) part = 'neck';
  else if (/head/.test(s)) part = 'head';
  else if (/shoulder|clavicle/.test(s)) part = 'shoulder';
  else if (/forearm|lowerarm/.test(s)) part = 'forearm';
  else if (/arm/.test(s)) part = 'arm';
  else if (/hand|wrist/.test(s)) part = 'hand';
  else if (/upleg|thigh|upperleg/.test(s)) part = 'upleg';
  else if (/toe/.test(s)) part = 'toe';
  else if (/foot|ankle/.test(s)) part = 'foot';
  else if (/leg|calf|shin|knee/.test(s)) part = 'leg';
  if (!part) return null;
  const sided = !/hips|spine|chest|neck|head/.test(part);
  if (sided && !side) return null;
  return part + side;
}

function collectBones(root) {
  const bones = [];
  root.traverse(o => { if (o.isBone) bones.push(o); });
  return bones; // traversal order: parents before children
}

// First bone of each canonical key. Spine bones are keyed by their order up the chain rather than
// by the number in their name: some rigs count from the hips (Spine, Spine1, Spine2) and others
// from the chest (Spine02, Spine01, Spine), and matching those by number turns the torso upside down.
function keyBones(bones) {
  const byKey = {};
  const spine = [];
  for (const b of bones) {
    const k = canon(b.name);
    if (!k) continue;
    if (/^(spine\d+|chest)$/.test(k)) {
      if (!spine.includes(b)) spine.push(b);
    } else if (!byKey[k]) byKey[k] = b;
  }
  const depth = b => { let d = 0; for (let p = b.parent; p; p = p.parent) d++; return d; };
  spine.sort((a, b) => depth(a) - depth(b));
  return { byKey, spine };
}

// Limb segments whose direction is matched to the source: bone -> the joint it points at
const LIMB_NEXT = { shoulder: 'arm', arm: 'forearm', forearm: 'hand', upleg: 'leg', leg: 'foot' };

// refPose: optional { src: AnimationClip, tgt: AnimationClip } of matching motions, one per rig
// (e.g. both walk cycles). Their first frames are used as the shared pose for the arms, in place of
// the automatic limb line-up.
export function retargetClips(srcScene, srcClips, tgtScene, fps = 30, refPose = null) {
  srcScene.updateMatrixWorld(true);
  tgtScene.updateMatrixWorld(true);
  const srcBones = collectBones(srcScene);
  const tgtBones = collectBones(tgtScene);

  const src = keyBones(srcBones);
  const tgt = keyBones(tgtBones);
  const map = new Map(); // target bone -> source bone
  tgtBones.forEach(b => {
    const k = canon(b.name);
    if (k && tgt.byKey[k] === b && src.byKey[k]) map.set(b, src.byKey[k]);
  });
  // Spine: pair the chains bottom to top, spreading evenly when the bone counts differ
  tgt.spine.forEach((b, i) => {
    const n = src.spine.length;
    if (!n) return;
    const j = tgt.spine.length > 1 ? Math.round(i * (n - 1) / (tgt.spine.length - 1)) : n - 1;
    map.set(b, src.spine[j]);
  });
  if (map.size < 10) return null; // not enough of a match to look right

  const q = () => new THREE.Quaternion();
  const v = () => new THREE.Vector3();
  // Rest-pose data
  const srcRestWQ = new Map();
  srcBones.forEach(b => srcRestWQ.set(b, b.getWorldQuaternion(q())));
  const tgtRestWQ = new Map();
  const tgtRestLQ = new Map();
  tgtBones.forEach(b => { tgtRestWQ.set(b, b.getWorldQuaternion(q())); tgtRestLQ.set(b, b.quaternion.clone()); });
  const tgtRootParentWQ = new Map();
  tgtBones.forEach(b => { if (!b.parent?.isBone) tgtRootParentWQ.set(b, b.parent ? b.parent.getWorldQuaternion(q()) : q()); });

  const useRefPose = !!(refPose && refPose.src && refPose.tgt);
  if (useRefPose) {
    // Pose each rig with its own reference clip and measure the arms from there
    const posed = (scene, clip, bones) => {
      const snap = bones.map(b => [b, b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
      const m = new THREE.AnimationMixer(scene);
      const act = m.clipAction(clip);
      act.play();
      m.setTime(0);
      scene.updateMatrixWorld(true);
      const out = new Map();
      bones.forEach(b => out.set(b, b.getWorldQuaternion(q())));
      act.stop();
      m.uncacheRoot(scene);
      snap.forEach(([b, p, r, sc]) => { b.position.copy(p); b.quaternion.copy(r); b.scale.copy(sc); });
      scene.updateMatrixWorld(true);
      return out;
    };
    const sPosed = posed(srcScene, refPose.src, srcBones);
    const tPosed = posed(tgtScene, refPose.tgt, tgtBones);
    map.forEach((sb, tb) => {
      if (!/^(shoulder|arm|forearm|hand)/.test(canon(tb.name) || '')) return;
      srcRestWQ.set(sb, sPosed.get(sb));
      tgtRestWQ.set(tb, tPosed.get(tb));
    });
  }

  // Line the target's limbs up with the source's rest pose. Shoulders, arms and legs: the torso,
  // feet and head keep the skin's own shape and just receive the source's motion.
  const aligned = new Map(); // target bone -> world rotation applied on top of its rest orientation
  for (const side of useRefPose ? [] : ['L', 'R']) {
    for (const [part, next] of Object.entries(LIMB_NEXT)) {
      const tb = tgt.byKey[part + side], tc = tgt.byKey[next + side];
      const sb = src.byKey[part + side], sc = src.byKey[next + side];
      if (!tb || !tc || !sb || !sc || map.get(tb) !== sb) continue;
      const td = tc.getWorldPosition(v()).sub(tb.getWorldPosition(v()));
      const sd = sc.getWorldPosition(v()).sub(sb.getWorldPosition(v()));
      if (td.lengthSq() < 1e-12 || sd.lengthSq() < 1e-12) continue;
      aligned.set(tb, q().setFromUnitVectors(td.normalize(), sd.normalize()));
    }
    // The hand stays in line with the forearm, as it is at rest
    const hand = tgt.byKey['hand' + side], fore = tgt.byKey['forearm' + side];
    if (hand && fore && aligned.has(fore)) aligned.set(hand, aligned.get(fore));
  }
  aligned.forEach((rot, tb) => tgtRestWQ.set(tb, rot.clone().multiply(tgtRestWQ.get(tb))));

  // Writes the target pose for one frame; delta(sb) is the source bone's world rotation away from rest
  const curWQ = new Map();
  const tmp = q();
  const solve = (deltaOf, store) => {
    curWQ.clear();
    for (const tb of tgtBones) {
      const parentWQ = tb.parent?.isBone ? curWQ.get(tb.parent) : tgtRootParentWQ.get(tb);
      const sb = map.get(tb);
      let wq;
      if (sb) {
        wq = deltaOf(sb).multiply(tgtRestWQ.get(tb));
        store(tb, q().copy(parentWQ).invert().multiply(wq));
      } else {
        wq = q().copy(parentWQ).multiply(tgtRestLQ.get(tb));
      }
      curWQ.set(tb, wq);
    }
  };

  // Hips vertical motion
  const tgtHips = tgt.byKey.hips && map.get(tgt.byKey.hips) ? tgt.byKey.hips : null;
  const srcHips = tgtHips ? map.get(tgtHips) : null;
  let hipsData = null;
  if (tgtHips && srcHips) {
    const sRest = srcHips.getWorldPosition(v());
    const tRest = tgtHips.getWorldPosition(v());
    const srcFloor = new THREE.Box3().setFromObject(srcScene).min.y;
    const tgtFloor = new THREE.Box3().setFromObject(tgtScene).min.y;
    const parentInv = tgtHips.parent ? tgtHips.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
    // Re-posing the legs changes how far the feet reach. Stand the lined-up pose back on the ground.
    const feet = ['footL', 'footR', 'toeL', 'toeR'].map(k => tgt.byKey[k]).filter(Boolean);
    const lowest = () => Math.min(...feet.map(b => b.getWorldPosition(v()).y));
    if (feet.length && aligned.size) {
      const before = lowest();
      solve(() => q(), (tb, local) => tb.quaternion.copy(local));
      tgtScene.updateMatrixWorld(true);
      const lift = before - lowest();
      tgtBones.forEach(b => b.quaternion.copy(tgtRestLQ.get(b)));
      tgtScene.updateMatrixWorld(true);
      if (Number.isFinite(lift)) tRest.y += lift;
    }
    const ratio = Math.abs(tRest.y - tgtFloor) / Math.max(1e-6, Math.abs(sRest.y - srcFloor));
    hipsData = { sRest, tRest, ratio, parentInv };
  }

  const mixer = new THREE.AnimationMixer(srcScene);
  const out = [];

  for (const clip of srcClips) {
    const action = mixer.clipAction(clip);
    action.reset().play();
    const frames = Math.max(2, Math.ceil(clip.duration * fps) + 1);
    const times = new Float32Array(frames);
    const qVals = new Map();
    map.forEach((_, tb) => qVals.set(tb, new Float32Array(frames * 4)));
    const posVals = hipsData ? new Float32Array(frames * 3) : null;

    for (let f = 0; f < frames; f++) {
      const t = Math.min(clip.duration, f / fps);
      times[f] = t;
      // Stop just short of the end: at exactly clip.duration the looping action wraps round to its
      // first frame, which would bake the starting pose in as the last key (a fallen body snapping upright).
      mixer.setTime(Math.min(t, clip.duration * (1 - 1e-6)));
      srcScene.updateMatrixWorld(true);
      solve(
        sb => sb.getWorldQuaternion(q()).multiply(tmp.copy(srcRestWQ.get(sb)).invert()),
        (tb, local) => local.toArray(qVals.get(tb), f * 4));
      if (hipsData) {
        const sp = srcHips.getWorldPosition(v());
        const dy = (sp.y - hipsData.sRest.y) * hipsData.ratio;
        const wp = hipsData.tRest.clone();
        wp.y += dy; // keep x/z fixed: the physics controller owns movement
        wp.applyMatrix4(hipsData.parentInv).toArray(posVals, f * 3);
      }
    }
    action.stop();
    mixer.uncacheClip(clip);

    const tracks = [];
    qVals.forEach((vals, tb) => tracks.push(new THREE.QuaternionKeyframeTrack(tb.name + '.quaternion', times, vals)));
    if (posVals) tracks.push(new THREE.VectorKeyframeTrack(tgtHips.name + '.position', times, posVals));
    out.push(new THREE.AnimationClip(clip.name, clip.duration, tracks));
  }

  // Leave both rigs in rest pose
  mixer.stopAllAction();
  mixer.uncacheRoot(srcScene);
  tgtBones.forEach(b => b.quaternion.copy(tgtRestLQ.get(b)));
  tgtScene.updateMatrixWorld(true);
  return out;
}

// Where the borrowed attack clips wind up and connect, as fractions of the clip: [ready, contact].
// Measured from the striking hand: it is drawn back at `ready` and moving fastest at `contact`.
export const STRIKE = {
  Sword_Regular_A: [0.36, 0.54], Sword_Regular_B: [0.36, 0.5], Sword_Regular_C: [0.29, 0.35],
  Sword_Attack: [0.2, 0.3], Sword_Dash: [0.17, 0.25], OverhandThrow: [0.17, 0.3],
  Punch_Jab: [0.12, 0.19], Punch_Cross: [0.16, 0.24], Melee_Hook: [0.46, 0.58],
  // Spell gestures are short: hold the gathered pose, then release at contact
  Spell_Simple_Shoot: [0.12, 0.28], Spell_Simple_Enter: [0.35, 0.62], Spell_Simple_Exit: [0.2, 0.42],
  // Frost Giant (his own Meshy clips; measured from hand positions): fist drawn back -> fist lands
  // Caelum (measured from the sword hand's speed, on the trimmed subclips main.js cuts)
  Duel_SlashR: [0.31, 0.44], Duel_SlashL: [0.38, 0.56], Duel_Thrust: [0.35, 0.45], Duel_Charged: [0.48, 0.59],
  Duel_Judgment: [0.41, 0.47], Duel_Upward: [0.38, 0.52], Duel_Reap: [0.56, 0.74], Duel_Spin: [0.29, 0.44],
  Shep_ClawL: [0.33, 0.55], Shep_ClawR: [0.31, 0.44], Shep_Slam: [0.52, 0.58],
  Frost_SwipeL: [0.4, 0.58], Frost_SwipeR: [0.23, 0.37], Frost_Slam: [0.45, 0.6], Frost_Smash: [0.57, 0.86],
  Frost_Throw: [0.59, 0.83],
  // Ossian (his own clips: the pole's swing measured from the hand)
  Lamp_Sweep: [0.2, 0.28], Lamp_Thrust: [0.15, 0.27], Lamp_Slam: [0.24, 0.28],
  // Velmoor (his own clips: the glaive hand's speed)
  Hour_Sweep: [0.12, 0.19], Hour_Slam: [0.24, 0.3], Hour_Spin: [0.3, 0.44],
  Star_Sweep: [0.46, 0.54], Star_Slam: [0.63, 0.71], Star_Spin: [0.3, 0.44], Star_Plant: [0.69, 0.73],
};

// Clips that should play at their own speed and freeze on the last frame when a move lasts longer
// than the clip (stretched spell casts look like a slowly melting elbow).
export function isGestureClip(name) {
  return /^(Spell_|OverhandThrow$)/.test(name || '');
}

// Clip time (seconds) for an attack that deals its damage `hitAt` seconds after it starts and lasts
// `total`, so the swing connects when the hit does: settle into the ready pose, swing through over
// `lead` seconds, then play out the recovery. Returns null for clips without strike marks.
// maxStretch limits how far a short wind-up may be slowed down; past that the swing starts early
// and the follow-through is held until the hit lands.
export function strikeClipTime(name, duration, t, hitAt, total, { lead, maxStretch = Infinity } = {}) {
  const mark = STRIKE[name];
  if (!mark || !(hitAt > 0)) return null;
  const ready = mark[0] * duration, contact = mark[1] * duration;
  const swing = Math.min(lead ?? contact - ready, hitAt * 0.5);
  const windup = Math.min(hitAt - swing, ready * maxStretch);
  const held = hitAt - swing - windup; // time spent holding the follow-through before the hit
  const last = duration - 1e-3;
  if (t <= windup) {
    // Slower than the clip was made: front-load the motion so it eases into the ready pose and waits there
    const p = THREE.MathUtils.clamp(windup / Math.max(1e-3, ready), 1, 2);
    return ready * (1 - Math.pow(1 - t / windup, p));
  }
  if (t <= windup + swing) return ready + (contact - ready) * (t - windup) / swing;
  const creep = 0.15;
  if (t <= hitAt) return Math.min(last, contact + creep * (t - windup - swing));
  const from = contact + creep * held;
  const rate = THREE.MathUtils.clamp((duration - from) / Math.max(0.05, total - hitAt), 0.7, 1.5);
  return Math.min(last, from + rate * (t - hitAt));
}

// Sample separately fitted form clips at the driver's exact playheads and blend weights.
// A creature transformation needs its own neutral stance: copying the already-retargeted
// skin's pose compounds bent knees and a twisted sword idle. Bake the form from the
// original animation source instead, then follow the controller's existing actions.
// `pace`: { clip: rate } lets a looping clip run slower than its driver (a bigger body takes fewer, longer strides)
export function createAnimationFollower(sourceMixer, sourceClips, targetRoot, targetClips, pace = {}) {
  if (!sourceMixer || !targetClips?.length) return null;
  const mixer = new THREE.AnimationMixer(targetRoot);
  const pairs = [];
  for (const clip of targetClips) {
    const source = sourceClips.find(c => c.name === clip.name);
    if (!source) continue;
    const driver = sourceMixer.clipAction(source);
    const action = mixer.clipAction(clip);
    action.play();
    action.paused = true;
    action.setEffectiveWeight(0);
    pairs.push({ driver, action, ratio: clip.duration / Math.max(1e-6, source.duration), pace: pace[clip.name], length: source.duration, seen: 0, at: 0 });
  }
  if (!pairs.length) { mixer.uncacheRoot(targetRoot); return null; }
  return function syncPose() {
    for (const p of pairs) {
      const { driver, action, ratio } = p;
      action.setEffectiveWeight(driver.enabled && driver.isScheduled() ? driver.getEffectiveWeight() : 0);
      if (p.pace) {
        const d = driver.time - p.seen; // how far the driver moved, across the end of its loop
        p.at = (p.at + (d < 0 ? d + p.length : d) * p.pace) % p.length;
        p.seen = driver.time;
        action.time = p.at * ratio;
      } else action.time = driver.time * ratio;
    }
    // No independent clock: hitstop, attack retiming, crossfades and pause stay identical.
    mixer.update(0);
  };
}
