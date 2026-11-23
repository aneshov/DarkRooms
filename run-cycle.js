// A hand-authored run, built on the fighter's own rig instead of borrowed from another one.
// The legs are solved with two-bone IK from foot paths on the ground, so the stance foot travels backward at
// exactly the fighter's speed (no skating), the hips can really drop (the knees bend to take it) and every clip
// fits the skeleton it plays on. The cycle starts at the left foot's contact; the right foot is half a cycle on.
//
// Space: the skinned mesh's bind space, +Z forward, +Y up, +X the character's left.
import * as THREE from 'three';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

// Angles in degrees. Arm: mid/amp swing the upper arm (+ forward), flex bends the elbow, out/in splay it.
export const RUN_STYLES = {
  // Light and fast: folded low over the hips, elbows tight, hands cutting short arcs close to the ribs
  shinobi: {
    beat: 0.52, stance: 0.24, crouch: 0.87, bob: 0.03, narrow: 0.55, toeOut: 5,
    hipPitch: 16, chestPitch: 37, headPitch: 7, hipTwist: 10, chestTwist: 15, sway: 0.012, roll: 3,
    knee: 0.58, kick: 0.66,
    left: { mid: -25, amp: 31, flex: 63, flexAmp: 7, out: 10, in: 20 },
    right: { mid: -25, amp: 31, flex: 63, flexAmp: 7, out: 10, in: 20 },
  },
  // Heavier and grounded: the same low line, longer strides, the free arm driving, the sword arm still and
  // trailing the blade low behind him
  samurai: {
    beat: 0.56, stance: 0.25, crouch: 0.85, bob: 0.026, narrow: 0.62, toeOut: 7,
    hipPitch: 15, chestPitch: 33, headPitch: 5, hipTwist: 8, chestTwist: 11, sway: 0.012, roll: 2.5,
    knee: 0.54, kick: 0.56,
    left: { mid: -22, amp: 26, flex: 62, flexAmp: 6, out: 12, in: 18 },
    right: { mid: -24, amp: 5, flex: 26, flexAmp: 3, out: 15, in: 0 },
    blade: [-0.24, -0.4, -0.88], // where the katana points while he runs
  },
};

const smooth = t => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const axisQ = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);
// yaw, then pitch (+ leans forward), then roll
const turn = (pitch, yaw = 0, roll = 0) => axisQ(Y, yaw).multiply(axisQ(X, pitch)).multiply(axisQ(Z, roll));

// A rotation frame from a bone's direction and its hinge axis
function frame(dir, hinge) {
  const y = dir.clone().normalize();
  const x = hinge.clone().addScaledVector(y, -hinge.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// Piecewise cubic through keys [t, ...values]; the end tangents are given, so a path can leave and join another
function hermite(keys, startTan, endTan) {
  const n = keys.length, dim = keys[0].length - 1;
  const tan = keys.map((k, i) => {
    if (i === 0) return startTan;
    if (i === n - 1) return endTan;
    const a = keys[i - 1], b = keys[i + 1];
    return k.slice(1).map((_, d) => (b[d + 1] - a[d + 1]) / (b[0] - a[0]));
  });
  return t => {
    let i = 0;
    while (i < n - 2 && t > keys[i + 1][0]) i++;
    const a = keys[i], b = keys[i + 1], h = b[0] - a[0], u = (t - a[0]) / h, u2 = u * u, u3 = u2 * u;
    const out = new Array(dim);
    for (let d = 0; d < dim; d++) {
      out[d] = (2 * u3 - 3 * u2 + 1) * a[d + 1] + (u3 - 2 * u2 + u) * h * tan[i][d]
        + (-2 * u3 + 3 * u2) * b[d + 1] + (u3 - u2) * h * tan[i + 1][d];
    }
    return out;
  };
}

/**
 * Build the looping 'Run' clip for a rig. `speed` is the fighter's running speed (m/s) and `height` their fitted
 * height: the stride is measured so the planted foot matches that speed. Returns null for a rig it cannot read.
 */
export function buildRunClip(scene, style, speed, height, name = 'Run') {
  let skin = null;
  scene.traverse(o => { if (!skin && o.isSkinnedMesh) skin = o; });
  if (!skin) return null;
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
  const need = ['Hips', 'Spine02', 'Spine01', 'Spine', 'neck', 'Head'];
  for (const s of ['Left', 'Right']) for (const part of ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase']) need.push(s + part);
  if (need.some(n => !bones[n])) return null;
  const P = n => rest.get(bones[n]).p, Q = n => rest.get(bones[n]).q;

  // The rig's measurements
  skin.geometry.computeBoundingBox();
  const meshTall = skin.geometry.boundingBox.max.y - skin.geometry.boundingBox.min.y;
  const unit = meshTall / height, floor = skin.geometry.boundingBox.min.y;
  const v = speed * unit;
  const limb = s => ({
    thigh: P(s + 'UpLeg').distanceTo(P(s + 'Leg')), shin: P(s + 'Leg').distanceTo(P(s + 'Foot')),
    upper: P(s + 'Arm').distanceTo(P(s + 'ForeArm')), fore: P(s + 'ForeArm').distanceTo(P(s + 'Hand')),
  });
  const L = limb('Left'), R = limb('Right');
  const leg = (L.thigh + L.shin + R.thigh + R.shin) / 2;

  // The foot's path, the same for both legs: a stance the toes hold to the ground, then a swing back to contact
  const T = style.beat, duty = style.stance;
  const travel = v * T * duty;                 // how far the planted toes move past the hips
  const land = travel * 0.5 + 0.05 * leg;      // ahead of the hips at contact
  const anklePos = (s, toeZ, pitch) => {
    const toe = P(s + 'ToeBase'), ank = P(s + 'Foot');
    const dy = ank.y - toe.y, dz = ank.z - toe.z;
    const c = Math.cos(pitch), sn = Math.sin(pitch);
    return [toeZ + dy * sn + dz * c, toe.y + dy * c - dz * sn];
  };
  const pitchOff = 46 * DEG, pitchLand = 7 * DEG;
  const stancePitch = u => pitchLand * (1 - smooth(u / 0.2)) + pitchOff * smooth((u - 0.34) / 0.66) ** 1.25;
  const swings = {};
  for (const s of ['Left', 'Right']) {
    const [z0, y0] = anklePos(s, land - travel, pitchOff);
    const [z1, y1] = anklePos(s, land, pitchLand);
    const groundRate = -travel / duty * (1 - duty);   // the foot's speed, per unit of swing, while it is planted
    swings[s] = hermite([
      [0, z0, y0, pitchOff],
      [0.24, -0.46 * leg, style.kick * leg * 0.82, 76 * DEG],  // heel flicks up behind
      [0.48, -0.03 * leg, style.kick * leg, 62 * DEG],         // folded, passing under the hips
      [0.72, style.knee * leg * 0.86, 0.5 * leg, 8 * DEG],     // knee driven, shin swinging through
      [0.9, (land + style.knee * leg * 0.7) * 0.62, 0.17 * leg, -8 * DEG], // reaching down
      [1, z1, y1, pitchLand],
    ], [groundRate, 0.9 * leg, 1.4], [groundRate, -0.5 * leg, 0.4]);
  }
  const footAt = (s, q) => {
    if (q < duty) {
      const u = q / duty, pitch = stancePitch(u), [z, y] = anklePos(s, land - travel * u, pitch);
      return { z, y, pitch, toe: 0 };
    }
    const [z, y, pitch] = swings[s]((q - duty) / (1 - duty));
    return { z, y, pitch, toe: pitch * 0.5 };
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

  function solveLeg(s, side, q) {
    const f = footAt(s, q);
    put(s + 'UpLeg', 'Hips', world.get(bones.Hips).clone().multiply(Q('Hips').clone().invert()).multiply(Q(s + 'UpLeg')));
    const hip = pos.get(bones[s + 'UpLeg']);
    const lm = side > 0 ? L : R;
    const ankle = new THREE.Vector3(side * Math.abs(P(s + 'Foot').x) * style.narrow, f.y, f.z);
    const d = ankle.clone().sub(hip);
    const reach = (lm.thigh + lm.shin) * 0.997;
    if (d.length() > reach) { d.setLength(reach); ankle.copy(hip).add(d); }
    const len = d.length(), dir = d.clone().normalize();
    const along = (lm.thigh ** 2 - lm.shin ** 2 + len ** 2) / (2 * len);
    const off = Math.sqrt(Math.max(1e-6, lm.thigh ** 2 - along ** 2));
    const pole = new THREE.Vector3(side * 0.16, 0, 1);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const knee = hip.clone().addScaledVector(dir, along).addScaledVector(pole, off);
    const h = hinge(pole, dir);
    const aim = (a, b, ra, rb, restQ) => {
      const restDir = rb.clone().sub(ra);
      const R0 = frame(restDir, X);
      return frame(b.clone().sub(a), h).multiply(R0.invert()).multiply(restQ);
    };
    put(s + 'UpLeg', 'Hips', aim(hip, knee, P(s + 'UpLeg'), P(s + 'Leg'), Q(s + 'UpLeg')));
    put(s + 'Leg', s + 'UpLeg', aim(knee, ankle, P(s + 'Leg'), P(s + 'Foot'), Q(s + 'Leg')));
    put(s + 'Foot', s + 'Leg', turn(f.pitch, side * style.toeOut * DEG).multiply(Q(s + 'Foot')));
    put(s + 'ToeBase', s + 'Foot', turn(f.toe, side * style.toeOut * DEG).multiply(Q(s + 'ToeBase')));
  }

  function solveArm(s, side, cfg, swing, chest) {
    const a = cfg.mid * DEG + cfg.amp * DEG * swing;
    const flex = (cfg.flex + cfg.flexAmp * swing) * DEG; // the arm driving forward folds tight, the one going back opens
    // Down, swung about the shoulder axis, then splayed: in the chest's frame
    const down = new THREE.Vector3(0, -1, 0);
    const upperDir = down.clone().applyQuaternion(axisQ(X, -a)).applyQuaternion(axisQ(Z, side * cfg.out * DEG)).applyQuaternion(chest);
    const foreDir = down.clone().applyQuaternion(axisQ(X, -(a + flex))).applyQuaternion(axisQ(Z, side * (cfg.out - cfg.in) * DEG)).applyQuaternion(chest);
    const lift = 1 + 0.05 * swing;
    put(s + 'Shoulder', 'Spine', axisQ(Y, side * -0.05 * swing * lift).premultiply(chest).multiply(Q(s + 'Shoulder')));
    const perp = foreDir.clone().addScaledVector(upperDir, -foreDir.dot(upperDir)).normalize();
    const h = hinge(perp, upperDir);
    const restU = P(s + 'ForeArm').clone().sub(P(s + 'Arm')), restF = P(s + 'Hand').clone().sub(P(s + 'ForeArm'));
    const restH = new THREE.Vector3().crossVectors(Z, restU).normalize();
    const upperQ = frame(upperDir, h).multiply(frame(restU, restH).invert()).multiply(Q(s + 'Arm'));
    const foreTurn = frame(foreDir, h).multiply(frame(restF, restH).invert());
    put(s + 'Arm', s + 'Shoulder', upperQ);
    put(s + 'ForeArm', s + 'Arm', foreTurn.clone().multiply(Q(s + 'ForeArm')));
    put(s + 'Hand', s + 'ForeArm', foreTurn.clone().multiply(Q(s + 'Hand')));
  }

  function poseAt(p) {
    const stride = Math.cos(TAU * (p - 0.92));          // +1: the left leg is driven forward
    const beat = Math.cos(2 * TAU * (p - (duty + 0.5) / 2)); // +1 at the top of the flight, -1 pressing into the ground
    const armBeat = Math.cos(TAU * (p - 0.95));
    const lean = beat * 1.2 * DEG;
    const hipQ = turn((style.hipPitch * DEG) - lean, -style.hipTwist * DEG * stride, style.roll * DEG * Math.sin(TAU * (p - 0.02)));
    const hipPos = P('Hips').clone();
    hipPos.y = floor + (P('Hips').y - floor) * style.crouch + style.bob * leg * beat;
    hipPos.x = style.sway * leg * Math.cos(TAU * (p - duty / 2));
    hipPos.z = 0;
    world.clear(); pos.clear();
    world.set(bones.Hips, hipQ.clone().multiply(Q('Hips')));
    pos.set(bones.Hips, hipPos);
    const k = i => style.hipPitch + (style.chestPitch - style.hipPitch) * i;
    const tw = i => -style.hipTwist + (style.hipTwist + style.chestTwist) * i;
    const seg = i => turn((k(i) * DEG) + lean * (1 - i) * 0.6, tw(i) * DEG * stride, -style.roll * DEG * 0.5 * i * Math.sin(TAU * (p - 0.02)));
    const spine = [['Spine02', 'Hips', 0.4], ['Spine01', 'Spine02', 0.72], ['Spine', 'Spine01', 1]];
    let chest = null;
    for (const [n, par, i] of spine) { chest = seg(i); put(n, par, chest.clone().multiply(Q(n))); }
    // The head stays level and on the target while the body works under it
    put('neck', 'Spine', turn((style.chestPitch + style.headPitch) * 0.5 * DEG, style.chestTwist * 0.35 * DEG * stride).multiply(Q('neck')));
    put('Head', 'neck', turn(style.headPitch * DEG - lean * 0.5, style.chestTwist * 0.08 * DEG * stride).multiply(Q('Head')));
    solveArm('Left', 1, style.left, -armBeat, chest);
    solveArm('Right', -1, style.right, armBeat, chest);
    solveLeg('Left', 1, p % 1);
    solveLeg('Right', -1, (p + 0.5) % 1);
  }

  // Bake: local rotations, plus the hips' position in their parent's space
  const FRAMES = 32;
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
      const up = b === bones.Hips ? parentQ : world.get(b.parent);
      const local = up.clone().invert().multiply(world.get(b)).normalize();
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
  clip.userData = { ...clip.userData, handAuthored: true, stance: duty, speed };
  return clip;
}

/**
 * Hold a carried weapon on one line through a clip: the wrist turns, every key, so the blade points along `dir`
 * (model space). `axis` is the weapon's tip direction in the hand bone's frame.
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
  for (let i = 0; i < track.times.length; i++) {
    mixer.setTime(Math.min(track.times[i], clip.duration - 1e-4));
    model.updateMatrixWorld(true);
    model.getWorldQuaternion(modelQ);
    hand.parent.getWorldQuaternion(fore);
    fore.premultiply(modelQ.clone().invert());
    l.fromArray(track.values, i * 4);
    w.copy(fore).multiply(l);
    cur.copy(axis).applyQuaternion(w).normalize();
    t.setFromUnitVectors(cur, target);
    w.premultiply(t);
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
