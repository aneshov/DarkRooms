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

/**
 * root: the fighter's model; weapon: the fitted weapon object (its local +Y runs pommel to tip);
 * at: where on the weapon (metres from the pommel) the off hand closes.
 */
export function createTwoHandGrip(root, weapon, { at = 0.2, side = 'Left' } = {}) {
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
  const local = new THREE.Vector3(0, minY + at / unit, 0), target = new THREE.Vector3();
  let weight = 0;
  return {
    bones: { upper, lower, hand },
    /** want: 0..1, how much the off hand should be on the grip now; dt for easing */
    apply(want, dt) {
      weight = THREE.MathUtils.damp(weight, want, 14, dt);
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
      solveTwoBone(upper, lower, hand, target, weight * reach);
    },
    get weight() { return weight; },
    /** where on the weapon the off hand closes, in world space */
    target: () => weapon.localToWorld(target.copy(local)),
  };
}
