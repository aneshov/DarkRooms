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
const { solveTwoBone, createTwoHandGrip } = mod.namespace;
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
if (failed) process.exit(1);
