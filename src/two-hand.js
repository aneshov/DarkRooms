// Two-handed grip: after the animation has posed the skeleton, an analytic two-bone IK reaches the off hand
// (upper arm, forearm, hand) to a point on the weapon's grip, so a greatsword is held in both hands through
// every clip. The weapon itself stays seated in the main hand (weapon-grip.js); only the off arm moves.
// Applied right before a frame is drawn, with a weight that eases out for rolls, drinking and hit reactions.
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const _ac = new THREE.Vector3(), _ab = new THREE.Vector3(), _ba = new THREE.Vector3(), _bc = new THREE.Vector3(), _at = new THREE.Vector3();
const _ax0 = new THREE.Vector3(), _ax1 = new THREE.Vector3();
const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _wq = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const clamp1 = x => Math.min(1, Math.max(-1, x));

function findBone(root, re) {
  let found = null;
  root.traverse(o => { if (!found && o.isBone && re.test(o.name)) found = o; });
  return found;
}

// Rotate a bone by a world-space rotation q, keeping its parent where it is
function rotateWorld(bone, q) {
  bone.getWorldQuaternion(_wq);
  bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(q).multiply(_wq));
  bone.updateMatrixWorld(true);
}

/** Solve the arm (a: shoulder joint, b: elbow, c: wrist) so the wrist reaches t. Bones are posed in place. */
export function solveTwoBone(upper, lower, hand, target, weight = 1) {
  upper.getWorldPosition(_a); lower.getWorldPosition(_b); hand.getWorldPosition(_c); _t.copy(target);
  const lab = _b.distanceTo(_a), lcb = _c.distanceTo(_b);
  if (lab < 1e-5 || lcb < 1e-5) return false;
  const lat = THREE.MathUtils.clamp(_t.distanceTo(_a), 0.01, (lab + lcb) * 0.999);
  _ac.subVectors(_c, _a).normalize(); _ab.subVectors(_b, _a).normalize();
  _ba.subVectors(_a, _b).normalize(); _bc.subVectors(_c, _b).normalize(); _at.subVectors(_t, _a).normalize();
  const acab0 = Math.acos(clamp1(_ac.dot(_ab))), babc0 = Math.acos(clamp1(_ba.dot(_bc))), acat0 = Math.acos(clamp1(_ac.dot(_at)));
  const acab1 = Math.acos(clamp1((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat)));
  const babc1 = Math.acos(clamp1((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb)));
  _ax0.crossVectors(_ac, _ab);
  if (_ax0.lengthSq() < 1e-8) _ax0.set(0, 0, 1); // a straight arm: bend it about any axis
  _ax0.normalize();
  _ax1.crossVectors(_ac, _at);
  const hasAx1 = _ax1.lengthSq() > 1e-8;
  if (hasAx1) _ax1.normalize();
  _q0.setFromAxisAngle(_ax0, (acab1 - acab0) * weight);
  _q1.setFromAxisAngle(_ax0, (babc1 - babc0) * weight);
  _q2.set(0, 0, 0, 1);
  if (hasAx1) _q2.setFromAxisAngle(_ax1, acat0 * weight);
  // The elbow first (in the arm's current frame), then the shoulder carries the whole arm
  rotateWorld(lower, _q1);
  rotateWorld(upper, _q2.multiply(_q0));
  return true;
}

// The part of rotation q that turns about a unit axis
function twistAbout(q, axis) {
  const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const t = new THREE.Quaternion(axis.x * d, axis.y * d, axis.z * d, q.w);
  return t.lengthSq() > 1e-9 ? t.normalize() : t.identity();
}
// Its signed angle, in degrees
function twistAngle(t, axis) {
  const a = 2 * Math.atan2(t.x * axis.x + t.y * axis.y + t.z * axis.z, t.w) * 180 / Math.PI;
  return ((a + 540) % 360) - 180;
}
const FOREARM_ROLL = 0.7; // how much of a hand's roll the forearm takes, as a real one does

/**
 * Put a closed hand on a handle: the palm (not the wrist) at `point`, the handle leaving it on the thumb side along
 * `dir`, with the least bend of the wrist from neutral. grip: { centre, shaft, rest } from weapon-grip's gripHand.
 * swivel: turn the elbow about the shoulder-to-wrist line to wherever the wrist is most natural, kept near the way
 * `pole` points (world space). Returns the wrist's { bend, roll } in degrees and how far the palm missed (metres).
 */
export function solveGrip(upper, lower, hand, grip, point, dir, weight = 1, pole = null) {
  const was = hand.getWorldQuaternion(new THREE.Quaternion()), fore = new THREE.Quaternion(), q = new THREE.Quaternion();
  const turn = new THREE.Quaternion(), wrist = new THREE.Vector3(), scale = hand.getWorldScale(new THREE.Vector3()).x;
  const A = new THREE.Vector3(), E = new THREE.Vector3(), W = new THREE.Vector3(), line = new THREE.Vector3(), out = new THREE.Vector3();
  const along = () => line.subVectors(hand.getWorldPosition(W), lower.getWorldPosition(E)).normalize();
  // The hand's turn that lines the handle up, from a neutral wrist; and how far that bends and rolls it
  const place = () => {
    lower.getWorldQuaternion(fore);
    q.copy(fore).multiply(grip.rest);
    turn.setFromUnitVectors(wrist.copy(grip.shaft).applyQuaternion(q).normalize(), dir);
    q.premultiply(turn);
    const roll = twistAbout(turn, along()), bend = turn.clone().multiply(roll.clone().invert());
    return { roll, bendDeg: 2 * Math.acos(clamp1(Math.abs(bend.w))) * 180 / Math.PI, rollDeg: 2 * Math.acos(clamp1(Math.abs(roll.w))) * 180 / Math.PI };
  };
  // Where the wrist goes depends on the forearm, which depends on where the wrist goes: a few passes settle it
  // An elbow only folds about its own hinge: roll the upper arm and the forearm so theirs lie across the bend
  const onHinge = () => {
    if (!grip.hinge || !pole) return 0;
    const S = upper.getWorldPosition(new THREE.Vector3()), M = lower.getWorldPosition(new THREE.Vector3()), H = hand.getWorldPosition(new THREE.Vector3());
    const u = M.clone().sub(S).normalize(), f = H.clone().sub(M).normalize(), real = u.clone().cross(f);
    if (real.lengthSq() < 1e-4) return 0;
    real.normalize();
    const about = (bone, axis, local) => {
      const h = local.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion())); h.addScaledVector(axis, -h.dot(axis)).normalize();
      return Math.atan2(h.clone().cross(real).dot(axis), h.dot(real));
    };
    const a = about(upper, u, grip.hinge.upper), q1 = new THREE.Quaternion().setFromAxisAngle(u, a);
    rotateWorld(upper, q1); rotateWorld(lower, q1.clone().invert()); // the forearm stays where it was
    rotateWorld(lower, new THREE.Quaternion().setFromAxisAngle(f, about(lower, f, grip.hinge.lower)));
    return a;
  };
  const reach = passes => {
    for (let i = 0; i < passes; i++) {
      onHinge();
      place();
      wrist.copy(grip.centre).multiplyScalar(-scale).applyQuaternion(q).add(point);
      solveTwoBone(upper, lower, hand, wrist, weight);
      if (weight < 1) break;
    }
  };
  const miss = () => wrist.copy(grip.centre).multiplyScalar(scale).applyQuaternion(q).add(hand.getWorldPosition(W)).distanceTo(point);
  reach(6);
  if (pole && weight === 1) {
    const u0 = upper.quaternion.clone(), l0 = lower.quaternion.clone();
    let best = null, bestCost = Infinity;
    for (let k = -18; k < 18; k++) {
      upper.quaternion.copy(u0); lower.quaternion.copy(l0); upper.updateMatrixWorld(true);
      upper.getWorldPosition(A); hand.getWorldPosition(W);
      rotateWorld(upper, new THREE.Quaternion().setFromAxisAngle(line.subVectors(W, A).normalize(), k * Math.PI / 18));
      reach(5);
      onHinge();
      const p = place();
      const sup = twistAngle(p.roll, along()) * (grip.supine || 1), limit = grip.hinge ? Math.max(0, sup - 115, -15 - sup) * 0.9 : Math.max(0, p.rollDeg - 60) * 0.7;
      upper.getWorldPosition(A); hand.getWorldPosition(W); lower.getWorldPosition(E);
      line.subVectors(W, A).normalize();
      out.subVectors(E, A); out.addScaledVector(line, -out.dot(line)).normalize();
      const cost = Math.max(0, p.bendDeg - 25) + limit + miss() * 600 + (1 - out.dot(pole)) * 28 + Math.max(0, E.y - A.y + 0.04) * 700
        + Math.max(0, A.distanceTo(W) / (A.distanceTo(E) + E.distanceTo(W)) - 0.95) * 900; // no elbow hoisted over the shoulder, no arm locked straight
      if (cost < bestCost) { bestCost = cost; best = [upper.quaternion.clone(), lower.quaternion.clone()]; }
    }
    upper.quaternion.copy(best[0]); lower.quaternion.copy(best[1]); upper.updateMatrixWorld(true);
    reach(8);
    onHinge();
  }
  const p = place(), result = { bend: p.bendDeg, roll: p.rollDeg, miss: miss() };
  rotateWorld(lower, new THREE.Quaternion().slerp(p.roll, (pole ? 0.5 : FOREARM_ROLL) * weight));
  hand.parent.getWorldQuaternion(fore);
  hand.quaternion.copy(fore.invert().multiply(was.slerp(q, weight))).normalize();
  hand.updateMatrixWorld(true);
  return result;
}

/**
 * root: the fighter's model; weapon: the fitted weapon object (its local +Y runs pommel to tip);
 * at: where on the weapon (metres from the pommel) the off hand closes.
 */
export function createTwoHandGrip(root, weapon, { at = 0.2, side = 'Left', grip = null } = {}) {
  const re = s => new RegExp(`(^|[:_|])${side}${s}$`, 'i');
  const upper = findBone(root, re('Arm')), lower = findBone(root, re('ForeArm')), hand = findBone(root, re('Hand'));
  if (!upper || !lower || !hand) return null;
  // The weapon's own extent along its length (its origin is not necessarily the pommel): find the pommel end
  // in the weapon's local frame and convert `at` (metres) into local units
  weapon.updateMatrixWorld(true);
  const toLocal = new THREE.Matrix4().copy(weapon.matrixWorld).invert(), _p = new THREE.Vector3();
  let minY = Infinity;
  weapon.traverse(o => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position, m = new THREE.Matrix4().multiplyMatrices(toLocal, o.matrixWorld);
    for (let i = 0; i < pos.count; i++) minY = Math.min(minY, _p.fromBufferAttribute(pos, i).applyMatrix4(m).y);
  });
  if (!Number.isFinite(minY)) minY = 0;
  const unit = weapon.getWorldScale(new THREE.Vector3()).y || 1;
  const local = new THREE.Vector3(0, minY + at / unit, 0), target = new THREE.Vector3(), dir = new THREE.Vector3();
  let weight = 0;
  return {
    bones: { upper, lower, hand },
    grip,
    /** want: 0..1, how much the off hand should be on the grip now; dt for easing */
    apply(want, dt) {
      weight = THREE.MathUtils.damp(weight, want, grip?.tidy && want ? 90 : 14, dt); // a clip that already holds it: at once
      if (weight < 0.01) return;
      root.updateMatrixWorld(true);
      weapon.updateMatrixWorld(true);
      weapon.localToWorld(target.copy(local));
      // Only take hold where the animated pose brings the grip within the off arm's reach (a one-handed clip
      // that swings the weapon wide is left alone instead of stretching the arm out after it)
      upper.getWorldPosition(_a); lower.getWorldPosition(_b); hand.getWorldPosition(_c);
      const len = _a.distanceTo(_b) + _b.distanceTo(_c);
      const reach = 1 - THREE.MathUtils.smoothstep(_a.distanceTo(target) / len, 1.0, 1.35);
      if (weight * reach < 0.01) return;
      if (grip?.tidy) { // the clip already holds it: only close the last centimetres, keeping its elbow and forearm
        const q = hand.getWorldQuaternion(new THREE.Quaternion()), wrist = grip.centre.clone().multiplyScalar(-hand.getWorldScale(new THREE.Vector3()).x);
        q.premultiply(new THREE.Quaternion().setFromUnitVectors(grip.shaft.clone().applyQuaternion(q).normalize(), dir.set(0, 1, 0).transformDirection(weapon.matrixWorld)));
        const was = hand.getWorldQuaternion(new THREE.Quaternion());
        solveTwoBone(upper, lower, hand, wrist.applyQuaternion(q).add(target), weight * reach);
        hand.quaternion.copy(hand.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(was.slerp(q, weight * reach))).normalize();
        hand.updateMatrixWorld(true);
      } else if (grip) solveGrip(upper, lower, hand, grip, target, dir.set(0, 1, 0).transformDirection(weapon.matrixWorld), weight * reach);
      else solveTwoBone(upper, lower, hand, target, weight * reach);
    },
    get weight() { return weight; },
    /** where on the weapon the off hand closes, in world space */
    target: () => weapon.localToWorld(target.copy(local)),
  };
}
