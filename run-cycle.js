// The run, played from real motion capture on the fighter's own rig (the strides are in run-mocap.js), styled into a
// low dash: the trunk leans as one straight line (the recording's own lean curls the back over the hips, which reads
// as a hunch), the feet land behind the hips so the legs angle back under it, and the arms pump low.
// The trunk keeps the recorded sway and twist. The legs follow the recorded foot paths through two-bone IK,
// scaled to the rig, with the knee where the runner's knee was. A recorded runner is about half as fast as a fighter,
// so each foot's contact is shortened in time, as a sprinter's is, until the planted foot moves back at exactly the
// fighter's speed. The shape of the stride never changes, so nothing has to crouch or overreach to keep up.
//
// Space: the skinned mesh's bind space, +Z forward, +Y up, +X the character's left.
import * as THREE from 'three';
import { MOCAP_RUNS } from './run-mocap.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

// take: which recorded stride. beat: seconds per full stride at the fighter's base speed.
// trunk: the forward lean of each trunk bone in degrees. The recording's own lean is replaced (the runner tips his
//   pelvis forward and curls his back up over it, which on these rigs reads as a hunch); his sway and twist stay.
// back: the feet land this far (× leg) behind the hips, so the legs angle back under the lean.
// drop: lowers the hips (× leg), the knees bending to take it.
// reach: the foot path's length front to back (1 = as recorded). bob: how much of the recorded bounce to keep.
// arms: both arms held low and a little back, swinging gently in the recorded rhythm (degrees in the chest's frame:
//   mid/amp swing the upper arm, + forward; flex bends the elbow; out splays it). right: the sword arm's carry.
const DASH = { Hips: 27, Spine02: 29, Spine01: 30, Spine: 29, neck: 14, Head: 4 };
const LOW_ARMS = { mid: 10, amp: 17, flex: 42, flexAmp: 8, out: 9, in: 6 };
export const RUN_STYLES = {
  shinobi: { take: 'steady', beat: 0.54, trunk: DASH, back: 0.11, drop: 0.04, reach: 1.0, bob: 0.6, arms: LOW_ARMS },
  samurai: {
    take: 'steady', beat: 0.56, trunk: DASH, back: 0.11, drop: 0.04, reach: 1.0, bob: 0.6, arms: LOW_ARMS,
    right: { mid: -12, amp: 7, flex: 41, flexAmp: 5, out: 24, in: 4, upperRoll: -52, foreRoll: -82 },
    blade: [-0.28, -0.22, -0.94],
  },
};

const smooth = t => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const axisQ = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);
const wrap = x => x - Math.floor(x + 0.5); // to [-0.5, 0.5)

// A rotation frame from a bone's direction and its hinge axis
function frame(dir, hinge) {
  const y = dir.clone().normalize();
  const x = hinge.clone().addScaledVector(y, -hinge.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// Catmull-Rom around a looping table of `size`-wide rows
function loopSample(values, size, phase, out) {
  const n = values.length / size, f = ((phase % 1) + 1) % 1 * n, i = Math.floor(f), u = f - i, u2 = u * u, u3 = u2 * u;
  for (let d = 0; d < size; d++) {
    const at = k => values[((i + k + n) % n) * size + d];
    const a = at(-1), b = at(0), c = at(1), e = at(2);
    out[d] = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - e) * u2 + (3 * b - a - 3 * c + e) * u3);
  }
  return out;
}

const BONE_MAP = { Hips: 'root', Spine02: 'lowerback', Spine01: 'upperback', Spine: 'thorax', neck: 'lowerneck', Head: 'head' };
const LIMB_MAP = { Shoulder: 'clavicle', Arm: 'humerus', ForeArm: 'radius', Hand: 'wrist', UpLeg: 'femur', Leg: 'tibia', Foot: 'foot', ToeBase: 'toes' };
const LIMB_NEXT = { Shoulder: 'Arm', Arm: 'ForeArm', ForeArm: 'Hand', UpLeg: 'Leg', Leg: 'Foot', Foot: 'ToeBase' };

/**
 * Build the looping 'Run' clip for a rig. `speed` is the fighter's running speed (m/s) and `height` their fitted
 * height. Returns null for a rig it cannot read.
 */
export function buildRunClip(scene, style, speed, height, name = 'Run') {
  const take = MOCAP_RUNS[style.take];
  let skin = null;
  scene.traverse(o => { if (!skin && o.isSkinnedMesh) skin = o; });
  if (!skin || !take) return null;
  scene.updateWorldMatrix(true, true);
  const bones = {};
  const rest = new Map();
  const m = new THREE.Matrix4();
  skin.skeleton.bones.forEach((b, i) => {
    bones[b.name] = b;
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    m.copy(skin.skeleton.boneInverses[i]).invert().decompose(p, q, new THREE.Vector3());
    rest.set(b, { p, q });
  });
  const need = Object.keys(BONE_MAP);
  for (const s of ['Left', 'Right']) for (const part of Object.keys(LIMB_MAP)) need.push(s + part);
  if (need.some(n => !bones[n])) return null;
  const P = n => rest.get(bones[n]).p, Q = n => rest.get(bones[n]).q;

  // The rig against the recorded runner
  skin.geometry.computeBoundingBox();
  const meshTall = skin.geometry.boundingBox.max.y - skin.geometry.boundingBox.min.y;
  const unit = meshTall / height;
  const v = speed * unit, T = style.beat;
  const limb = s => ({
    thigh: P(s + 'UpLeg').distanceTo(P(s + 'Leg')), shin: P(s + 'Leg').distanceTo(P(s + 'Foot')),
    upper: P(s + 'Arm').distanceTo(P(s + 'ForeArm')), fore: P(s + 'ForeArm').distanceTo(P(s + 'Hand')),
  });
  const lengths = { Left: limb('Left'), Right: limb('Right') };
  const k = (lengths.Left.thigh + lengths.Left.shin + lengths.Right.thigh + lengths.Right.shin) / 2 / take.leg;

  // Recorded rotations and paths at a phase of the stride
  const row = [0, 0, 0, 0];
  const rotAt = (bone, phase) => { loopSample(take.rot[bone], 4, phase, row); return new THREE.Quaternion(row[0], row[1], row[2], row[3]).normalize(); };
  const posAt = (joint, phase) => { loopSample(take.pos[joint], 3, phase, row); return new THREE.Vector3(row[0], row[1], row[2]); };
  const series = (joint, axis) => { const v3 = take.pos[joint], out = []; for (let i = axis; i < v3.length; i += 3) out.push(v3[i]); return out; };
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

  // The turn that lays the rig's rest bone along the recording's rest bone
  const align = {};
  const cmuDir = key => new THREE.Vector3(...take.dirs[key]).normalize();
  for (const [s, c] of [['Left', 'l'], ['Right', 'r']]) {
    for (const [part, next] of Object.entries(LIMB_NEXT)) {
      const d = P(s + next).clone().sub(P(s + part)).normalize();
      align[s + part] = new THREE.Quaternion().setFromUnitVectors(d, cmuDir(c + LIMB_MAP[part]));
    }
    align[s + 'Hand'] = align[s + 'ForeArm'];
    align[s + 'ToeBase'] = align[s + 'Foot'];
  }

  // Each foot: when it is down, how far it travels, and how much the contact has to shorten
  const ballFloor = Math.min(...series('lfoot', 1), ...series('rfoot', 1));
  const hipOffset = mean(series('root', 1)) - (mean(series('lhipjoint', 1)) + mean(series('rhipjoint', 1))) / 2;
  const legs = {};
  const reach = style.reach ?? 1, back = (style.back ?? 0) * (lengths.Left.thigh + lengths.Left.shin);
  for (const [s, c, key] of [['Left', 'l', 'L'], ['Right', 'r', 'R']]) {
    const [a, b] = take.contact[key], D = b - a, centre = (a + b) / 2;
    const travel = (posAt(c + 'foot', a).z - posAt(c + 'foot', b).z) * reach;
    const duty = THREE.MathUtils.clamp(k * travel / (v * T), 0.14, D);
    const zMid = mean(series(c + 'foot', 2));
    // a recorded foot z, lengthened about the foot's own middle and set back behind the hips
    const footZ = z => k * (zMid + (z - zMid) * reach) - back;
    legs[s] = { c, D, centre, duty, footZ, zAt: footZ((posAt(c + 'foot', a).z + posAt(c + 'foot', b).z) / 2), hipX: mean(series(c + 'hipjoint', 0)) };
  }
  // Game phase to recording phase for one leg: the contact runs fast, the swing takes up the rest, with no jump in rate
  const legPhase = (p, g) => {
    const x = wrap(p - g.centre), side = Math.sign(x) || 1, ax = Math.abs(x), hd = g.duty / 2, hD = g.D / 2;
    if (ax <= hd) return g.centre + x * (g.D / g.duty);
    const u = (ax - hd) / (0.5 - hd), m0 = (g.D / g.duty) * (0.5 - hd) / (0.5 - hD), m1 = 0.6;
    const f = (u * u * u - 2 * u * u + u) * m0 + (-2 * u * u * u + 3 * u * u) + (u * u * u - u * u) * m1;
    return g.centre + side * (hD + (0.5 - hD) * f);
  };

  // One frame: a world (bind space) rotation per bone, solved from the hips outward
  const world = new Map();
  const pos = new Map();
  const put = (n, parent, q) => {
    const b = bones[n];
    world.set(b, q);
    const pb = bones[parent], pr = rest.get(pb);
    const delta = world.get(pb).clone().multiply(pr.q.clone().invert());
    pos.set(b, pos.get(pb).clone().add(rest.get(b).p.clone().sub(pr.p).applyQuaternion(delta)));
  };
  const hinge = (poleV, d) => new THREE.Vector3().crossVectors(poleV, d).normalize();
  const limbTurn = (s, part, cmu, phase) => rotAt(cmu, phase).multiply(align[s + part]);

  function solveLeg(s, p) {
    const g = legs[s], c = g.c, lp = legPhase(p, g), L = lengths[s];
    const footTurn = limbTurn(s, 'Foot', c + 'foot', lp), thighTurn = limbTurn(s, 'UpLeg', c + 'femur', lp), shinTurn = limbTurn(s, 'Leg', c + 'tibia', lp);
    put(s + 'UpLeg', 'Hips', thighTurn.clone().multiply(Q(s + 'UpLeg')));
    const hip = pos.get(bones[s + 'UpLeg']);
    // The ball of the foot, on its recorded path and held to the ground for the contact
    const rec = posAt(c + 'foot', lp), restBall = P(s + 'ToeBase');
    const ball = new THREE.Vector3(P(s + 'UpLeg').x + k * (rec.x - g.hipX), restBall.y + k * Math.max(0, rec.y - ballFloor), P('Hips').z + g.footZ(rec.z));
    const x = wrap(p - g.centre), edge = Math.abs(x) - g.duty / 2, hold = edge <= 0 ? 1 : 1 - smooth(edge / 0.07);
    ball.z += (P('Hips').z + g.zAt - v * T * x - ball.z) * hold;
    ball.y += (restBall.y - ball.y) * hold;
    const ankle = ball.clone().sub(P(s + 'ToeBase').clone().sub(P(s + 'Foot')).applyQuaternion(footTurn));
    // Two bones, with the knee on the side the runner's knee was
    const d = ankle.clone().sub(hip), reach = (L.thigh + L.shin) * 0.997;
    if (d.length() > reach) { d.setLength(reach); ankle.copy(hip).add(d); }
    const len = d.length(), dir = d.clone().normalize();
    const along = (L.thigh ** 2 - L.shin ** 2 + len ** 2) / (2 * len), off = Math.sqrt(Math.max(1e-6, L.thigh ** 2 - along ** 2));
    const pole = cmuDir(c + 'femur').applyQuaternion(rotAt(c + 'femur', lp));
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-5) pole.copy(Z).addScaledVector(dir, -dir.z);
    pole.normalize();
    const knee = hip.clone().addScaledVector(dir, along).addScaledVector(pole, off);
    const onto = (turn, from, to) => new THREE.Quaternion().setFromUnitVectors(from.clone().applyQuaternion(turn).normalize(), to).multiply(turn);
    const restThigh = P(s + 'Leg').clone().sub(P(s + 'UpLeg')).normalize(), restShin = P(s + 'Foot').clone().sub(P(s + 'Leg')).normalize();
    put(s + 'UpLeg', 'Hips', onto(thighTurn, restThigh, knee.clone().sub(hip).normalize()).multiply(Q(s + 'UpLeg')));
    put(s + 'Leg', s + 'UpLeg', onto(shinTurn, restShin, ankle.clone().sub(knee).normalize()).multiply(Q(s + 'Leg')));
    put(s + 'Foot', s + 'Leg', footTurn.clone().multiply(Q(s + 'Foot')));
    put(s + 'ToeBase', s + 'Foot', limbTurn(s, 'ToeBase', c + 'toes', lp).multiply(Q(s + 'ToeBase')));
  }

  function recordedArm(s, c, p) {
    put(s + 'Shoulder', 'Spine', limbTurn(s, 'Shoulder', c + 'clavicle', p).multiply(Q(s + 'Shoulder')));
    put(s + 'Arm', s + 'Shoulder', limbTurn(s, 'Arm', c + 'humerus', p).multiply(Q(s + 'Arm')));
    put(s + 'ForeArm', s + 'Arm', limbTurn(s, 'ForeArm', c + 'radius', p).multiply(Q(s + 'ForeArm')));
    put(s + 'Hand', s + 'ForeArm', limbTurn(s, 'Hand', c + 'wrist', p).multiply(Q(s + 'Hand')));
  }

  // A held arm, for the hand with the sword: posed in the chest's frame with only a little swing
  function carryArm(s, side, cfg, swing, chest) {
    const a = cfg.mid * DEG + cfg.amp * DEG * swing;
    const flex = (cfg.flex + cfg.flexAmp * swing) * DEG;
    const down = new THREE.Vector3(0, -1, 0);
    const upperDir = down.clone().applyQuaternion(axisQ(X, -a)).applyQuaternion(axisQ(Z, side * cfg.out * DEG)).applyQuaternion(chest);
    const foreDir = down.clone().applyQuaternion(axisQ(X, -(a + flex))).applyQuaternion(axisQ(Z, side * (cfg.out - cfg.in) * DEG)).applyQuaternion(chest);
    put(s + 'Shoulder', 'Spine', chest.clone().multiply(Q(s + 'Shoulder')));
    const perp = foreDir.clone().addScaledVector(upperDir, -foreDir.dot(upperDir)).normalize();
    const h = hinge(perp, upperDir);
    const restU = P(s + 'ForeArm').clone().sub(P(s + 'Arm')), restF = P(s + 'Hand').clone().sub(P(s + 'ForeArm'));
    const restH = new THREE.Vector3().crossVectors(Z, restU).normalize();
    const upperQ = frame(upperDir, h).multiply(frame(restU, restH).invert()).multiply(Q(s + 'Arm'));
    const foreTurn = frame(foreDir, h).multiply(frame(restF, restH).invert());
    if (cfg.upperRoll) {
      const roll = axisQ(upperDir, cfg.upperRoll * DEG);
      upperQ.premultiply(roll);
      foreDir.applyQuaternion(roll);
      foreTurn.premultiply(roll);
    }
    if (cfg.foreRoll) foreTurn.premultiply(axisQ(foreDir, cfg.foreRoll * DEG));
    put(s + 'Arm', s + 'Shoulder', upperQ);
    put(s + 'ForeArm', s + 'Arm', foreTurn.clone().multiply(Q(s + 'ForeArm')));
    put(s + 'Hand', s + 'ForeArm', foreTurn.clone().multiply(Q(s + 'Hand')));
  }

  const upLegY = (P('LeftUpLeg').y + P('RightUpLeg').y) / 2, ballY = (P('LeftToeBase').y + P('RightToeBase').y) / 2;
  // Each trunk bone's average forward lean in the recording, to swap for the style's
  const pitchOf = q => { const u = new THREE.Vector3(0, 1, 0).applyQuaternion(q); return Math.atan2(u.z, u.y); };
  const lean = {};
  for (const [n, cmu] of Object.entries(BONE_MAP)) {
    let sum = 0;
    for (let i = 0; i < take.frames; i++) sum += pitchOf(rotAt(cmu, i / take.frames));
    lean[n] = axisQ(X, (style.trunk ? style.trunk[n] * DEG : sum / take.frames) - sum / take.frames);
  }
  const trunkAt = (n, p) => lean[n].clone().multiply(rotAt(BONE_MAP[n], p));
  // The recorded arm rhythm: the phase where the left upper arm is furthest forward
  let armPhase = 0, best = -Infinity;
  for (let i = 0; i < take.frames; i++) {
    const z = cmuDir('lhumerus').applyQuaternion(rotAt('lhumerus', i / take.frames)).z;
    if (z > best) { best = z; armPhase = i / take.frames; }
  }
  const restRootY = mean(series('root', 1)), drop = (style.drop ?? 0) * (lengths.Left.thigh + lengths.Left.shin);
  function poseAt(p) {
    world.clear(); pos.clear();
    const root = posAt('root', p);
    root.y = restRootY + (root.y - restRootY) * (style.bob ?? 1);
    const hipPos = new THREE.Vector3(P('Hips').x + k * root.x, ballY + k * (root.y - ballFloor - hipOffset) + (P('Hips').y - upLegY) - drop, P('Hips').z + k * root.z);
    world.set(bones.Hips, trunkAt('Hips', p).multiply(Q('Hips')));
    pos.set(bones.Hips, hipPos);
    let up = 'Hips';
    for (const n of ['Spine02', 'Spine01', 'Spine', 'neck', 'Head']) { put(n, up, trunkAt(n, p).multiply(Q(n))); up = n; }
    const chest = trunkAt('Spine', p), swing = Math.cos(TAU * (p - armPhase));
    if (style.arms) carryArm('Left', 1, style.arms, swing, chest);
    else recordedArm('Left', 'l', p);
    if (style.right) carryArm('Right', -1, style.right, Math.cos(TAU * (p - take.contact.L[0])), chest);
    else if (style.arms) carryArm('Right', -1, style.arms, -swing, chest);
    else recordedArm('Right', 'r', p);
    solveLeg('Left', p);
    solveLeg('Right', p);
  }

  // Bake: local rotations, plus the hips' position in their parent's space
  const FRAMES = 60;
  const times = Array.from({ length: FRAMES + 1 }, (_, i) => T * i / FRAMES);
  const chain = need.map(n => bones[n]);
  const tracks = new Map(chain.map(b => [b, []]));
  const hipValues = [];
  const toMesh = bones.Hips.parent.matrixWorld.clone(); // the rig's bind pose is in the unfitted scene's world space
  const parentQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(toMesh));
  const fromMesh = toMesh.clone().invert();
  for (let i = 0; i <= FRAMES; i++) {
    poseAt((i % FRAMES) / FRAMES);
    for (const b of chain) {
      const parentWorld = b === bones.Hips ? parentQ : world.get(b.parent);
      const local = parentWorld.clone().invert().multiply(world.get(b)).normalize();
      const out = tracks.get(b), n = out.length;
      if (n && out[n - 4] * local.x + out[n - 3] * local.y + out[n - 2] * local.z + out[n - 1] * local.w < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      out.push(local.x, local.y, local.z, local.w);
    }
    const h = pos.get(bones.Hips).clone().applyMatrix4(fromMesh);
    hipValues.push(h.x, h.y, h.z);
  }
  const list = chain.map(b => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, tracks.get(b)));
  list.push(new THREE.VectorKeyframeTrack(`${bones.Hips.name}.position`, times, hipValues));
  const clip = new THREE.AnimationClip(name, T, list);
  const plants = {};
  for (const s of ['Left', 'Right']) plants[s] = [legs[s].centre - legs[s].duty / 2, legs[s].duty];
  clip.userData = { ...clip.userData, handAuthored: true, plants, speed };
  return clip;
}

/**
 * Guide the blade toward its carry direction in model space. The arm establishes the grip and the wrist
 * takes up part of the remaining angle, leaving the blade free to follow the step.
 */
export function aimWeaponInClip(clip, model, hand, axis, dir) {
  const track = clip.tracks.find(t => t.name === `${hand.name}.quaternion`);
  if (!track) return false;
  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.play();
  const target = new THREE.Vector3(...dir).normalize();
  const modelQ = new THREE.Quaternion(), fore = new THREE.Quaternion(), l = new THREE.Quaternion(), w = new THREE.Quaternion(), t = new THREE.Quaternion();
  const baked = new Float32Array(track.values);
  const cur = new THREE.Vector3();
  const neutral = new THREE.Quaternion(), bend = new THREE.Quaternion();
  for (let i = 0; i < track.times.length; i++) {
    mixer.setTime(i === track.times.length - 1 ? 0 : track.times[i]);
    model.updateMatrixWorld(true);
    model.getWorldQuaternion(modelQ);
    hand.parent.getWorldQuaternion(fore);
    fore.premultiply(modelQ.clone().invert());
    l.fromArray(track.values, i * 4);
    w.copy(fore).multiply(l);
    cur.copy(axis).applyQuaternion(w).normalize();
    t.setFromUnitVectors(cur, target);
    const angle = 2 * Math.acos(THREE.MathUtils.clamp(t.w, -1, 1));
    bend.slerpQuaternions(neutral, t, angle > 0 ? Math.min(0.78, 38 * DEG / angle) : 0);
    w.premultiply(bend);
    l.copy(fore).invert().multiply(w).normalize();
    if (i && l.x * baked[i * 4 - 4] + l.y * baked[i * 4 - 3] + l.z * baked[i * 4 - 2] + l.w * baked[i * 4 - 1] < 0) l.set(-l.x, -l.y, -l.z, -l.w);
    l.toArray(baked, i * 4);
  }
  track.values.set(baked);
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  model.updateMatrixWorld(true);
  return true;
}
