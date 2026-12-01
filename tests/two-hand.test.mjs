// The two-handed grip's arm IK: node --experimental-vm-modules tests/two-hand.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const context = vm.createContext({ console });
const three = new vm.SyntheticModule(Object.keys(THREE), function () {
  for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
}, { context });
const mod = new vm.SourceTextModule(await readFile(root + '/src/two-hand.js', 'utf8'), { context, identifier: root + '/src/two-hand.js' });
await mod.link(async s => { if (s === 'three') return three; throw Error(s); });
await mod.evaluate();
const { solveTwoBone, solveGrip, createTwoHandGrip } = mod.namespace;
let failed = 0;
const check = (name, fn) => { try { fn(); console.log('PASS', name); } catch (e) { failed++; console.log('FAIL', name, e.message); } };

// A little arm: shoulder at the origin, 0.3 m upper arm and 0.3 m forearm hanging down
function arm(rootRot = 0) {
  const top = new THREE.Bone(); top.name = 'Spine'; top.rotation.y = rootRot;
  const upper = new THREE.Bone(); upper.name = 'LeftArm';
  const lower = new THREE.Bone(); lower.name = 'LeftForeArm'; lower.position.y = -0.3;
  const hand = new THREE.Bone(); hand.name = 'LeftHand'; hand.position.y = -0.3;
  top.add(upper); upper.add(lower); lower.add(hand);
  const scene = new THREE.Group(); scene.add(top); scene.updateMatrixWorld(true);
  return { scene, upper, lower, hand };
}
const wp = o => o.getWorldPosition(new THREE.Vector3());

check('the wrist reaches a target in reach, bones keep their lengths', () => {
  for (const [rot, target] of [[0, [0.25, -0.2, 0.3]], [1.2, [-0.1, 0.1, 0.4]], [-0.7, [0.3, -0.35, -0.1]]]) {
    const a = arm(rot), t = new THREE.Vector3(...target);
    solveTwoBone(a.upper, a.lower, a.hand, t, 1);
    assert.ok(wp(a.hand).distanceTo(t) < 1e-3, `wrist ${wp(a.hand).toArray()} vs ${target}`);
    assert.ok(Math.abs(wp(a.lower).distanceTo(wp(a.upper)) - 0.3) < 1e-6);
  }
});
check('a target out of reach straightens the arm toward it', () => {
  const a = arm(), t = new THREE.Vector3(1, 0, 0);
  solveTwoBone(a.upper, a.lower, a.hand, t, 1);
  const h = wp(a.hand);
  assert.ok(h.x > 0.59 && Math.abs(h.y) < 0.01);
});
check('weight 0 leaves the animated pose alone', () => {
  const a = arm(), before = wp(a.hand);
  solveTwoBone(a.upper, a.lower, a.hand, new THREE.Vector3(0.3, 0, 0.2), 0);
  assert.ok(wp(a.hand).distanceTo(before) < 1e-9);
});
check('the grip finds the off arm by name and reaches a point on the weapon', () => {
  const a = arm(), weapon = new THREE.Group(); weapon.position.set(0.2, -0.3, 0.25); a.scene.add(weapon);
  const g = createTwoHandGrip(a.scene, weapon, { at: 0.1 });
  assert.ok(g);
  for (let i = 0; i < 60; i++) g.apply(1, 1 / 60);
  assert.ok(wp(a.hand).distanceTo(weapon.localToWorld(new THREE.Vector3(0, 0.1, 0))) < 0.01);
});
// A hand whose palm is 8 cm past the wrist and 2 cm to its side, gripping along its own Z
const palm = () => ({ centre: new THREE.Vector3(0, -0.08, 0.02), shaft: new THREE.Vector3(0, 0, 1), rest: new THREE.Quaternion() });
const held = (a, g) => g.centre.clone().applyQuaternion(a.hand.getWorldQuaternion(new THREE.Quaternion())).add(wp(a.hand));
check('a grip puts the palm, not the wrist, on the handle and lines the hand up with it', () => {
  for (const rot of [0, 0.9, -1.3]) for (const d of [[0, 0, 1], [0.4, -0.3, 0.8], [-0.7, -0.2, 0.5]]) {
    const a = arm(rot), g = palm(), dir = new THREE.Vector3(...d).normalize(), point = new THREE.Vector3(0.15, -0.35, 0.2);
    const r = solveGrip(a.upper, a.lower, a.hand, g, point, dir, 1, new THREE.Vector3(0.6, -0.6, -0.5).normalize());
    assert.ok(held(a, g).distanceTo(point) < 0.005, `palm ${(held(a, g).distanceTo(point) * 100).toFixed(1)} cm off`);
    assert.ok(g.shaft.clone().applyQuaternion(a.hand.getWorldQuaternion(new THREE.Quaternion())).dot(dir) > 0.999, 'handle not along the hand');
    assert.ok(r.miss < 0.005);
  }
});
check('with a pole the elbow folds on its own hinge and is not hoisted over the shoulder', () => {
  for (const point of [[0.15, -0.3, 0.25], [-0.1, -0.35, 0.2], [0.25, -0.15, 0.3]]) {
    const a = arm(), g = { ...palm(), hinge: { upper: new THREE.Vector3(-1, 0, 0), lower: new THREE.Vector3(-1, 0, 0) }, supine: 1 };
    solveGrip(a.upper, a.lower, a.hand, g, new THREE.Vector3(...point), new THREE.Vector3(-0.2, 0.1, 0.95).normalize(), 1, new THREE.Vector3(0.6, -0.6, -0.5).normalize());
    const S = wp(a.upper), E = wp(a.lower), W = wp(a.hand), real = E.clone().sub(S).cross(W.clone().sub(E)).normalize();
    const hinge = g.hinge.upper.clone().applyQuaternion(a.upper.getWorldQuaternion(new THREE.Quaternion()));
    assert.ok(hinge.angleTo(real) < 0.02, `elbow ${(hinge.angleTo(real) * 57.3).toFixed(0)} degrees off its hinge`);
    assert.ok(E.y < S.y + 0.02, 'elbow hoisted over the shoulder');
  }
});
check('a grip at weight 0 leaves the animated pose alone', () => {
  const a = arm(), before = wp(a.hand), q = a.hand.getWorldQuaternion(new THREE.Quaternion());
  solveGrip(a.upper, a.lower, a.hand, palm(), new THREE.Vector3(0.2, -0.2, 0.2), new THREE.Vector3(1, 0, 0), 0);
  assert.ok(wp(a.hand).distanceTo(before) < 1e-9 && a.hand.getWorldQuaternion(new THREE.Quaternion()).angleTo(q) < 1e-6);
});
if (failed) process.exit(1);
