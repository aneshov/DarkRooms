// node --experimental-vm-modules tests/beast-form.test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';
import { model, context as assetContext } from './glb-fixture.mjs';
const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const retargetSource = await readFile(new URL('../src/retarget.js', import.meta.url), 'utf8');
const [wolf, beast] = await Promise.all([
  model('ps2_werewolf_v2_rigged.glb'),
  model('ps2_blood_moon_werewolf_rigged.glb'),
]);
const source = await model('werewolf-rig.glb');
const three = new vm.SyntheticModule(Object.keys(THREE), function () {
  for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
}, { context: assetContext });
const retarget = new vm.SourceTextModule(retargetSource, { context: assetContext });
await retarget.link(() => three); await retarget.evaluate();
const nativeStance = {};
beast.scene.updateMatrixWorld(true);
for (const name of ['Hips', 'LeftArm', 'RightArm', 'LeftToeBase', 'RightToeBase']) {
  nativeStance[name] = beast.scene.getObjectByName(name).getWorldPosition(new THREE.Vector3());
}
const names = ['Idle', 'Sprint_Loop', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Dash', 'Melee_Hook', 'Idle_Rail_Call', 'Roll', 'Jump_Loop'];
const originalClips = retarget.namespace.retargetClips(source.scene,
  source.animations.filter(c => names.includes(c.name) || c.name === 'Sword_Idle'), wolf.scene, 30); // as main.js: no reference pose
originalClips.splice(originalClips.findIndex(c => c.name === 'Idle'), 1);
originalClips.find(c => c.name === 'Sword_Idle').name = 'Idle';
// The form plays the same source clips retargeted onto its own skeleton (as main.js does), same names
const formClips = retarget.namespace.retargetClips(source.scene,
  source.animations.filter(c => names.includes(c.name) || c.name === 'Sword_Idle'), beast.scene, 30);
formClips.splice(formClips.findIndex(c => c.name === 'Idle'), 1);
formClips.find(c => c.name === 'Sword_Idle').name = 'Idle';
for (const clip of formClips) for (const t of clip.tracks) if (/hips\.position$/i.test(t.name)) {
  const v = t.values; for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
}
const mixer = new THREE.AnimationMixer(wolf.scene);
const drivers = Object.fromEntries(originalClips.map(c => [c.name, mixer.clipAction(c)]));
const sync = retarget.namespace.createAnimationFollower(mixer, originalClips, beast.scene, formClips);
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('PASS ' + name); }
const wp = name => beast.scene.getObjectByName(name).getWorldPosition(new THREE.Vector3());
function pose(name, fraction) {
  mixer.stopAllAction();
  const action = drivers[name]; action.reset().play(); action.paused = true;
  action.time = action.getClip().duration * fraction;
  mixer.update(0); sync(); beast.scene.updateMatrixWorld(true);
}
check('idle stance keeps hip height, unbroken shoulders and feet on the floor', () => {
  const span = nativeStance.LeftArm.distanceTo(nativeStance.RightArm);
  for (const t of [0, .25, .5, .75, .99]) {
    pose('Idle', t);
    const hips = wp('Hips'), left = wp('LeftArm'), right = wp('RightArm');
    assert.ok(hips.y > nativeStance.Hips.y * .8, 'a hunched guard, not a collapse');
    // the werewolf's guard turns the torso; the shoulders may turn but never fold together
    assert.ok(left.distanceTo(right) > span * .8, 'shoulders keep their width');
    for (const side of ['Left', 'Right']) {
      const toe = wp(side + 'ToeBase'), knee = wp(side + 'Leg');
      assert.ok(toe.y > -.12 && toe.y < .3, 'idle toes stay near the authored ground');
      assert.ok(knee.y < hips.y - .35 && knee.y > toe.y + .35, 'knees remain below hips, above feet');
    }
  }
});
check('sprint faces forward through the complete stride without skeleton scale collapse', () => {
  for (let i = 0; i < 20; i++) {
    pose('Sprint_Loop', i / 20);
    const across = wp('LeftUpLeg').sub(wp('RightUpLeg'));
    assert.ok(across.x > .35 && Math.abs(across.z) < .2, 'pelvis must face the movement direction');
    beast.scene.traverse(b => { if (b.isBone) {
      assert.ok(b.scale.x > .9 && b.scale.x < 1.1);
      assert.ok(b.quaternion.toArray().every(Number.isFinite));
    } });
  }
});
check('claws, pounce, howl and evade retain changing native poses', () => {
  for (const name of names.filter(n => !['Idle', 'Sprint_Loop', 'Jump_Loop'].includes(n))) {
    pose(name, 0); const hand = wp('RightHand'), head = wp('Head');
    pose(name, .4);
    assert.ok(hand.distanceTo(wp('RightHand')) + head.distanceTo(wp('Head')) > .04, name + ' must animate');
  }
});
check('locomotion loops without a pose jump and only the hips translate', () => {
  for (const name of ['Idle', 'Sprint_Loop']) {
    const clip = formClips.find(c => c.name === name);
    for (const track of clip.tracks) {
      const width = track.getValueSize(), end = track.values.length - width, v = track.values;
      if (width === 4) { // the same rotation at both ends of the loop (q and -q are the same rotation)
        const dot = Math.abs(v[0] * v[end] + v[1] * v[end + 1] + v[2] * v[end + 2] + v[3] * v[end + 3]);
        const degrees = 2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI;
        assert.ok(degrees < 3, `${name} ${track.name} loops within ${degrees.toFixed(2)} degrees`);
      } else {
        for (let i = 0; i < width; i++) assert.ok(Math.abs(v[i] - v[end + i]) < 0.5, `${name} ${track.name} loops`);
      }
    }
  }
  for (const clip of formClips) {
    assert.equal(clip.duration, originalClips.find(c => c.name === clip.name).duration);
    assert.ok(clip.tracks.every(t => !t.name.endsWith('.scale')));
    assert.ok(clip.tracks.filter(t => t.name.endsWith('.position')).every(t => /Hips\.position$/.test(t.name)));
  }
});
check('fitted pose follows driver time and crossfades deterministically without its own clock', () => {
  pose('Idle', .3); const idle = wp('RightHand');
  pose('Sword_Regular_A', .65); const attack = wp('RightHand');
  drivers.Idle.reset().play().setEffectiveWeight(.5); drivers.Idle.paused = true;
  drivers.Idle.time = drivers.Idle.getClip().duration * .3;
  drivers.Sword_Regular_A.setEffectiveWeight(.5);
  mixer.update(0); sync(); beast.scene.updateMatrixWorld(true);
  const blended = wp('RightHand');
  assert.ok(blended.distanceTo(idle) > .01 && blended.distanceTo(attack) > .01);
  for (let i = 0; i < 120; i++) sync();
  beast.scene.updateMatrixWorld(true);
  assert.ok(blended.distanceTo(wp('RightHand')) < 1e-8, 'pausing may not advance or drift the fitted pose');
});
// The transformation roar is built on the beast's own bind pose (as main.js does before animating it)
const roarContext = vm.createContext({ THREE });
const roarStart = main.indexOf('const ROAR_TIME'), roarEnd = main.indexOf('\n}\n', main.indexOf('function makeBeastRoar(')) + 3;
vm.runInContext(main.slice(roarStart, roarEnd) + ';globalThis.makeBeastRoar = makeBeastRoar;', roarContext);
const roarBeast = await model('ps2_blood_moon_werewolf_rigged.glb');
const roar = roarContext.makeBeastRoar(roarBeast.scene);
check('the transformation roar crouches, then rears up with arms flung wide and claws raised', () => {
  const rp = name => roarBeast.scene.getObjectByName(name).getWorldPosition(new THREE.Vector3());
  roarBeast.scene.updateMatrixWorld(true);
  const restHips = rp('Hips').y, restSpan = rp('LeftHand').distanceTo(rp('RightHand'));
  roar.apply(0.05, 1); roarBeast.scene.updateMatrixWorld(true);
  assert.ok(rp('Hips').y < restHips - .12, 'it bursts out low');
  roar.apply(0.8, 1); roarBeast.scene.updateMatrixWorld(true);
  const shoulders = (rp('LeftArm').y + rp('RightArm').y) / 2;
  assert.ok(rp('LeftHand').y > shoulders && rp('RightHand').y > shoulders, 'claws raised above the shoulders');
  assert.ok(rp('LeftHand').distanceTo(rp('RightHand')) > restSpan, 'arms flung wide, never folded in front');
  assert.ok(rp('LeftHand').z < rp('Head').z + .3 && rp('RightHand').z < rp('Head').z + .3, 'claws are not held in front of the body');
  assert.ok(rp('Hips').y > restHips - .1, 'it stands tall to roar');
  const lx = rp('LeftHand').x, rx = rp('RightHand').x;
  assert.ok(Math.abs(lx + rx) < .15, 'the roar is symmetric');
});
function state() {
  const c = vm.createContext({ THREE, beastForm: { root: new THREE.Group(), syncPose() {}, mats: [new THREE.MeshStandardMaterial()], k: 0, active: false, roarT: -1, roarW: 0,
      roar: { apply(t, w) { c.roarCalls.push([t, w]); } } }, roarCalls: [],
    heroModel: new THREE.Group(), heroBaseScale: new THREE.Vector3(1, 1, 1), buff: { frenzy: 0 },
    player: { position: new THREE.Vector3() }, playClip() {}, dodgeLimit: { readyAt: 0, last: -9, chain: 0, air: 0, strikeAt: 0 }, DODGE_FATIGUE: [1, 0.7, 0.45], resetKit() {}, abilityCdC: 0, ROAR_TIME: 1.7, spawnSparks() {}, groundRing() {}, emitGlitter() {}, BLOOD_MIST: [], shakeAmt: 0, gameTime: 0,
    ultMeter: { reset() {} }, ultLock: 0, bossFreezeT: 0, sleepT: 0, strikes: [], ultFx: [], sleepOrb: null, cls: { dodge: {} }, markT: 0, hideDragon() {} });
  for (const name of ['updateBeastForm', 'updateBeastRoar', 'resetUlt']) {
    const start = main.indexOf(`function ${name}(`), end = main.indexOf('\n}', start) + 2;
    vm.runInContext(main.slice(start, end), c);
  }
  c.beastForm.root.visible = false;
  return c;
}
check('pausing freezes transformation progress and visible model', () => {
  const c = state(); c.buff.frenzy = 6;
  c.updateBeastForm(.03); const k = c.beastForm.k;
  for (let i = 0; i < 60; i++) c.updateBeastForm(0);
  assert.equal(c.beastForm.k, k); assert.equal(c.beastForm.root.visible, false);
});
check('transformation appears, reverts, and restores the original scale exactly', () => {
  const c = state(); c.buff.frenzy = 6;
  for (let i = 0; i < 60; i++) c.updateBeastForm(1 / 60);
  assert.equal(c.beastForm.root.visible, true); assert.equal(c.heroModel.visible, false);
  c.buff.frenzy = 0;
  for (let i = 0; i < 120; i++) c.updateBeastForm(1 / 60);
  assert.equal(c.beastForm.root.visible, false); assert.equal(c.heroModel.visible, true);
  assert.equal(c.beastForm.k, 0); assert.ok(c.heroModel.scale.equals(c.heroBaseScale));
  c.heroModel.scale.set(2, 3, 4); c.updateBeastForm(1 / 60);
  assert.ok(c.heroModel.scale.equals(new THREE.Vector3(2, 3, 4)), 'idle form must leave other animation transforms alone');
});
check('the roar starts at the burst, holds, eases out, and stops when he moves', () => {
  const c = state(); c.buff.frenzy = 6;
  for (let i = 0; i < 200; i++) c.updateBeastForm(1 / 60);
  const ws = c.roarCalls.map(([, w]) => w);
  assert.ok(ws.length > 60 && ws[0] === 1, 'the roar plays from the burst at full weight');
  assert.ok(ws.every((w, i) => i === 0 || w <= ws[i - 1] + 1e-9), 'it only ever eases out');
  assert.equal(c.beastForm.roarT, -1, 'and finishes');
  const d = state(); d.buff.frenzy = 6;
  for (let i = 0; i < 20; i++) d.updateBeastForm(1 / 60);
  d.player.animation = 'Run'; // he starts moving: cut it short
  for (let i = 0; i < 20; i++) d.updateBeastForm(1 / 60);
  assert.equal(d.beastForm.roarT, -1);
});
check('retry clears the transformed model and its buff immediately', () => {
  const c = state(); c.buff.frenzy = 6;
  for (let i = 0; i < 60; i++) c.updateBeastForm(1 / 60);
  c.resetUlt();
  assert.equal(c.buff.frenzy, 0); assert.equal(c.beastForm.active, false); assert.equal(c.beastForm.k, 0);
  assert.equal(c.beastForm.root.visible, false); assert.equal(c.heroModel.visible, true);
  assert.equal(c.beastForm.roarT, -1);
});
console.log(`${checks} Blood Moon transformation checks passed.`);
