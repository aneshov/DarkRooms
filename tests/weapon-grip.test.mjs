// Geometry/animation checks on the real GLBs; textures and GPU rendering are checked in the browser.
// Optional: node --experimental-vm-modules tests/weapon-grip.test.mjs (no packages).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const context = vm.createContext({ console, TextDecoder, TextEncoder, ArrayBuffer,
  Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array,
  Float32Array, Float64Array, DataView, URL, setTimeout, clearTimeout, performance });
const modules = new Map();
const three = new vm.SyntheticModule(Object.keys(THREE), function () {
  for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
}, { context });
// This test never creates a physics world; Boss receives a body stub below.
const rapier = new vm.SyntheticModule(['default'], function () { this.setExport('default', {}); }, { context });
async function link(specifier, parent) {
  if (specifier === 'three') return three;
  if (specifier.startsWith('three/addons/')) specifier = new URL('../vendor/three/examples/jsm/' + specifier.slice('three/addons/'.length), import.meta.url).pathname;
  if (specifier.startsWith('https://esm.sh/@dimforge/')) return rapier;
  const path = resolve(dirname(parent.identifier), specifier);
  if (modules.has(path)) return modules.get(path);
  const module = new vm.SourceTextModule(await readFile(path, 'utf8'), { context, identifier: path });
  modules.set(path, module);
  await module.link(link);
  return module;
}
const loaderModule = await link('./vendor/three/examples/jsm/loaders/GLTFLoader.js', { identifier: root + '/test.js' });
await loaderModule.evaluate();
const bossModule = await link('./src/boss.js', { identifier: root + '/test.js' });
await bossModule.evaluate();
const { Boss, WARDEN, WITCH } = bossModule.namespace;
const retarget = modules.get(root + '/src/retarget.js').namespace.retargetClips;

async function model(file) {
  const bytes = await readFile(resolve(root, 'assets/models', file));
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.subarray(20, 20 + length).toString());
  // Preserve the real mesh, weights, rig and clips; avoid DOM-only image decoding in Node.
  json.materials = (json.materials || []).map(() => ({}));
  delete json.images; delete json.textures; delete json.samplers;
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const chunk = Buffer.from(text), tail = bytes.subarray(20 + length);
  const out = Buffer.alloc(20 + chunk.length + tail.length);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(chunk.length, 12); out.writeUInt32LE(0x4e4f534a, 16);
  chunk.copy(out, 20); tail.copy(out, 20 + chunk.length);
  const array = new ArrayBuffer(out.length); new Uint8Array(array).set(out);
  return new loaderModule.namespace.GLTFLoader().parseAsync(array, '');
}
const [skin, source, sword] = await Promise.all([
  model('ps2_boss_knight_rigged.glb'), model('violet-warden-boss.glb'), model('ps2_boss_greatsword.glb'),
]);
skin.animations = retarget(source.scene, source.animations, skin.scene);
let originalMesh; sword.scene.traverse(o => { if (o.isMesh) originalMesh = o; });
const originalGeometry = originalMesh.geometry;
const originalPositions = originalGeometry.attributes.position.array.slice();
const scene = new THREE.Scene(), world = { addBody: () => ({ moveTo() {} }) };
const boss = new Boss(scene, world, skin, sword, WARDEN);
let checks = 0;
function check(name, test) { test(); checks++; console.log('PASS ' + name); }

check('gauntlet fitting lengthens and thickens only the leather grip, on a copy of the cached sword', () => {
  assert.notEqual(originalMesh.geometry, originalGeometry);
  assert.deepEqual(originalGeometry.attributes.position.array, originalPositions);
  const { leather: [lo, hi], length } = WARDEN.grip.fit;
  const extra = length - (hi - lo);
  const pivot = boss.weaponPivot, weapon = pivot.children[0];
  weapon.updateWorldMatrix(true, true);
  const toWeapon = new THREE.Matrix4().copy(weapon.matrixWorld).invert().multiply(originalMesh.matrixWorld);
  const after = originalMesh.geometry.attributes.position;
  let widened = 0; const section = new THREE.Box3();
  for (let i = 0; i < after.count; i++) {
    const fitted = new THREE.Vector3().fromArray(originalPositions, i * 3).applyMatrix4(toWeapon);
    const point = new THREE.Vector3().fromBufferAttribute(after, i).applyMatrix4(toWeapon);
    if (fitted.y <= lo || fitted.y >= hi) {
      // pommel stays, guard and blade move up by exactly the added grip length, unbent
      const expected = fitted.clone(); if (fitted.y >= hi) expected.y += extra;
      assert.ok(point.distanceTo(expected) < 1e-5, 'pommel, guard and blade keep their shape');
    } else {
      assert.ok(Math.abs(point.y - (lo + (fitted.y - lo) * length / (hi - lo))) < 1e-5, 'the leather is stretched evenly');
      if (Math.hypot(point.x - fitted.x, point.z - fitted.z) > 1e-5) widened++;
    }
    if (Math.abs(point.y - WARDEN.weaponDrop) < 0.01) section.expandByPoint(point);
  }
  assert.ok(widened > 100, 'the grip is thickened for the gauntlet');
  assert.ok(WARDEN.weaponDrop > lo && WARDEN.weaponDrop < lo + length, 'he holds the leather, not the pommel or guard');
  const width = section.getSize(new THREE.Vector3());
  assert.ok(width.x > 0.17 && width.x < 0.21, `a roughly 19cm grip fits the giant fist (${width.x.toFixed(3)})`);
});

check('the hilt follows GPU skinning through idle, walking and sword contact poses', () => {
  let hand, mesh;
  boss.root.traverse(o => {
    if (o.isBone && o.name === 'RightHand') hand = o;
    if (o.isSkinnedMesh) mesh = o;
  });
  const handIndex = mesh.skeleton.bones.indexOf(hand);
  let vertex = -1;
  const attributes = mesh.geometry.attributes;
  for (let i = 0; i < attributes.position.count && vertex < 0; i++) {
    let weight = 0;
    for (let k = 0; k < 4; k++) if (attributes.skinIndex.getComponent(i, k) === handIndex) weight += attributes.skinWeight.getComponent(i, k);
    if (weight > 0.99999) vertex = i;
  }
  assert.ok(vertex >= 0);
  const pivot = boss.weaponPivot;
  boss.root.position.set(3, 0.4, -2); boss.root.rotation.y = 0.7;
  for (const name of ['Sword_Idle', 'Walk', 'Sword_Regular_A', 'Sword_Regular_C', 'Sword_Attack']) {
    for (const fraction of [0.1, 0.54, 0.9]) {
      boss.mixer.stopAllAction();
      const action = boss.mixer.clipAction(boss.clips[name]); action.reset().play();
      boss.mixer.setTime(boss.clips[name].duration * fraction);
      boss.root.updateMatrixWorld(true); mesh.skeleton.update();
      // Map the rigid grip point into bind-space and let Three.js skin it independently.
      const toHand = new THREE.Matrix4().copy(mesh.skeleton.boneInverses[handIndex]).multiply(mesh.bindMatrix);
      const expected = boss.weaponGrip.centre.clone().applyMatrix4(toHand.invert());
      mesh.applyBoneTransform(vertex, expected).applyMatrix4(mesh.matrixWorld);
      assert.ok(expected.distanceTo(pivot.getWorldPosition(new THREE.Vector3())) < 1e-6, name);
    }
  }
});

check('Morgrath fights with fire on the ground (no projectiles) while Vesperine retains homing purple curses', () => {
  assert.ok(!Object.values(WARDEN.moves).some(m => m.type === 'projectile' || m.type === 'beam'));
  assert.ok(WARDEN.scorch && WARDEN.moves.flamewave.type === 'firewave');
  assert.equal(WARDEN.shotColor, 0xff5a18);
  assert.equal(WITCH.shotColor, 0xb860ff);
  assert.equal(WITCH.moves.orbs.homing, 0.9);
  boss.fireShots({ type: 'projectile', count: 3, homing: 0, dmg: 24 }, new THREE.Vector3(0, 0, 20));
  assert.equal(boss.shots.length, 3);
  for (const shot of boss.shots) {
    assert.equal(shot.homing, 0); assert.equal(shot.mesh.material.color.getHex(), WARDEN.shotColor);
  }
});

check('walking and running keep the sword pointed clear of his body', () => {
  boss.root.rotation.y = 0;
  for (const name of [WARDEN.idleClip, 'Walk', 'Run']) {
    for (const fraction of [0.1, 0.5, 0.9]) {
      boss.mixer.stopAllAction();
      boss.mixer.clipAction(boss.clips[name]).reset().play();
      boss.mixer.setTime(boss.clips[name].duration * fraction);
      boss.root.updateMatrixWorld(true);
      const axis = new THREE.Vector3(0, 1, 0).transformDirection(boss.weaponPivot.matrixWorld);
      const hip = boss.root.getObjectByName('Hips').getWorldPosition(new THREE.Vector3());
      const offset = boss.weaponPivot.getWorldPosition(new THREE.Vector3()).sub(hip).setY(0);
      const horizontal = axis.clone().setY(0);
      const closest = THREE.MathUtils.clamp(-offset.dot(horizontal) / horizontal.lengthSq(), 0, WARDEN.weaponH - WARDEN.weaponDrop);
      const clearance = offset.clone().addScaledVector(horizontal, closest).length();
      assert.ok(axis.y < -0.2 && clearance > Math.min(0.65, offset.length() * 0.9), name + ' carries the blade down and clear of the legs');
    }
  }
});

check('the corrected wrist closes the gauntlet on the palm side of the handle', () => {
  boss.mixer.stopAllAction();
  boss.mixer.clipAction(boss.clips.Idle).reset().play();
  boss.mixer.setTime(boss.clips.Idle.duration * 0.1);
  boss.root.updateMatrixWorld(true);
  const palmNormal = new THREE.Vector3(0, 0, 1).transformDirection(boss.weaponPivot.matrixWorld);
  assert.ok(palmNormal.x > 0, 'the final wrist must not reverse the finger curl');
});

check('retry reuses the ember projectile pool without returning purple effects', () => {
  const meshes = new Set(boss.shots.map(s => s.mesh));
  boss.reset();
  boss.fireShots({ type: 'projectile', count: 1, homing: 0, dmg: 24 }, new THREE.Vector3(0, 0, 20));
  assert.ok(meshes.has(boss.shots[0].mesh));
  assert.equal(boss.shots[0].mesh.material.color.getHex(), WARDEN.shotColor);
});
// The game measures how the animation rig held its own sword (main.js) and seats the greatsword the
// same way. That boss is built from fresh copies, so the checks above keep testing the aim fallback.
// Reference: the animation rig's own sword, skinned exactly as the GPU would draw it.
const { sourceWeaponFrame } = modules.get(root + '/src/weapon-grip.js').namespace;
const [skin2, source2, sword2, reference] = await Promise.all([
  model('ps2_boss_knight_rigged.glb'), model('violet-warden-boss.glb'), model('ps2_boss_greatsword.glb'), model('violet-warden-boss.glb'),
]);
const swordClips = ['Idle', 'Walk', 'Run', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C', 'Sword_Attack', 'Sword_Dash', 'NinjaJump_Start', 'Hit_Knockback'];
const sourceClips = source2.animations.filter(c => swordClips.includes(c.name));
skin2.animations = retarget(source2.scene, sourceClips, skin2.scene);
skin2.weaponFrame = sourceWeaponFrame(source2.scene, skin2.scene,
  sourceClips.find(c => c.name === 'Idle'), skin2.animations.find(c => c.name === 'Idle'));
const boss2 = new Boss(new THREE.Scene(), world, skin2, sword2, WARDEN);

// The reference rig's sword: vertices bound to its right hand, skinned per pose
let refMesh;
reference.scene.traverse(o => { if (o.isSkinnedMesh) refMesh = o; });
const refHand = refMesh.skeleton.bones.findIndex(b => /RightHand$/.test(b.name));
const refVerts = [];
{
  const a = refMesh.geometry.attributes;
  for (let i = 0; i < a.position.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (a.skinIndex.getComponent(i, k) === refHand) w += a.skinWeight.getComponent(i, k);
    if (w > 0.5) refVerts.push(i);
  }
}
const refMixer = new THREE.AnimationMixer(reference.scene);
function referenceSword(clipName, time) {
  const clip = reference.animations.find(c => c.name === clipName);
  refMixer.stopAllAction();
  refMixer.clipAction(clip).reset().play();
  refMixer.setTime(time);
  reference.scene.updateMatrixWorld(true);
  refMesh.skeleton.update();
  const pts = refVerts.map(i => refMesh.applyBoneTransform(i, new THREE.Vector3().fromBufferAttribute(refMesh.geometry.attributes.position, i)));
  const c = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
  // Principal axis by power iteration on the covariance
  const e = new THREE.Matrix3().elements.fill(0);
  for (const p of pts) {
    const x = p.x - c.x, y = p.y - c.y, z = p.z - c.z;
    e[0] += x * x; e[1] += x * y; e[2] += x * z; e[4] += y * y; e[5] += y * z; e[8] += z * z;
  }
  e[3] = e[1]; e[6] = e[2]; e[7] = e[5];
  const m = new THREE.Matrix3().fromArray(e);
  const axis = new THREE.Vector3(1, 0.37, 0.21);
  for (let n = 0; n < 64; n++) axis.applyMatrix3(m).normalize();
  // Point it at the tip: the end farther from the wrist
  const wrist = new THREE.Vector3().setFromMatrixPosition(refMesh.skeleton.bones[refHand].matrixWorld);
  const ends = pts.map(p => p.clone().sub(c).dot(axis));
  const tip = c.clone().addScaledVector(axis, Math.max(...ends)), butt = c.clone().addScaledVector(axis, Math.min(...ends));
  if (tip.distanceTo(wrist) < butt.distanceTo(wrist)) axis.negate();
  return axis;
}

check('the greatsword swings along the animation rig\'s own sword in every clip', () => {
  let worst = 0, where = '';
  for (const name of swordClips) {
    for (const fraction of [0.15, 0.5, 0.85]) {
      const want = referenceSword(name, boss2.clips[name].duration * fraction);
      boss2.mixer.stopAllAction();
      boss2.mixer.clipAction(boss2.clips[name]).reset().play();
      boss2.mixer.setTime(boss2.clips[name].duration * fraction);
      boss2.root.rotation.y = 0;
      boss2.root.updateMatrixWorld(true);
      const blade = new THREE.Vector3(0, 1, 0).transformDirection(boss2.weaponPivot.matrixWorld);
      const err = THREE.MathUtils.radToDeg(blade.angleTo(want));
      if (err > worst) { worst = err; where = `${name} ${fraction}`; }
    }
  }
  assert.ok(worst < 4, `blade within 4 deg of the rig's sword (worst ${worst.toFixed(2)} at ${where})`);
});

check('carried the way the rig was animated, the blade stays clear of his legs', () => {
  for (const name of ['Idle', 'Walk', 'Run']) {
    for (const fraction of [0.1, 0.5, 0.9]) {
      boss2.mixer.stopAllAction();
      boss2.mixer.clipAction(boss2.clips[name]).reset().play();
      boss2.mixer.setTime(boss2.clips[name].duration * fraction);
      boss2.root.updateMatrixWorld(true);
      const axis = new THREE.Vector3(0, 1, 0).transformDirection(boss2.weaponPivot.matrixWorld);
      const grip = boss2.weaponPivot.getWorldPosition(new THREE.Vector3());
      const hips = boss2.root.getObjectByName('Hips').getWorldPosition(new THREE.Vector3());
      let nearest = Infinity;
      for (let k = 0; k <= 20; k++) {
        const p = grip.clone().addScaledVector(axis, (WARDEN.weaponH - WARDEN.weaponDrop) * k / 20);
        if (p.y < hips.y) nearest = Math.min(nearest, Math.hypot(p.x - hips.x, p.z - hips.z));
      }
      assert.ok(nearest > 0.6, `${name} keeps the blade clear of the legs`);
    }
  }
});
check('his hand really holds the grip: palm and curled fingers on the leather, fist between pommel and guard', () => {
  const g = boss2.weaponGrip;
  const scale = new THREE.Vector3(); g.local.decompose(new THREE.Vector3(), new THREE.Quaternion(), scale);
  const units = scale.x; // hand units per metre
  const radius = WARDEN.grip.fit.radius;
  const rows = g.vertices.map(v => {
    const p = new THREE.Vector3().fromBufferAttribute(v.mesh.geometry.attributes.position, v.index).applyMatrix4(v.toHand).sub(g.centre);
    const t = p.dot(g.shaft); p.addScaledVector(g.shaft, -t);
    return { t: t / units, r: p.length() / units, finger: v.point.dot(g.fingers) > g.curl.knuckles };
  });
  const nearest = list => list.map(r => r.r).sort((a, b) => a - b)[Math.floor(list.length * 0.05)];
  const around = rows.filter(r => Math.abs(r.t) < 0.2);
  const fingers = nearest(around.filter(r => r.finger)), palm = nearest(around.filter(r => !r.finger));
  assert.ok(fingers > radius * 0.6 && fingers < radius * 1.3, `curled fingers meet the grip (${fingers.toFixed(3)} m from its axis)`);
  assert.ok(palm > radius * 0.8 && palm < radius * 1.6, `the palm meets the grip (${palm.toFixed(3)} m from its axis)`);
  // The part of the hand that closes on the grip stays on the leather
  const { leather: [lo], length } = WARDEN.grip.fit;
  const wrap = rows.filter(r => r.r < radius * 1.7).map(r => r.t).sort((a, b) => a - b);
  const from = WARDEN.weaponDrop + wrap[Math.floor(wrap.length * 0.05)], to = WARDEN.weaponDrop + wrap[Math.floor(wrap.length * 0.95)];
  // the fist's edges may rest against the pommel and guard, but not swallow them
  assert.ok(from > lo - 0.04 && to < lo + length + 0.04, `fist from ${from.toFixed(2)} to ${to.toFixed(2)} m on a ${lo}-${(lo + length).toFixed(2)} m grip`);
});
console.log(`${checks} real-asset grip and boss identity checks passed.`);
