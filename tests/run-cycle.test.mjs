// The motion-captured run on the real rigs: feet planted at the fighter's speed, on the ground, hips up, a clean loop.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';
import { model, context, modules } from './glb-fixture.mjs';
import { fileURLToPath } from 'node:url';
import { CLASSES } from '../classes.js';

const three = new vm.SyntheticModule(Object.keys(THREE), function () {
  for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
}, { context });
const mocap = new vm.SourceTextModule(await readFile(new URL('../run-mocap.js', import.meta.url), 'utf8'), { context, identifier: 'run-mocap.js' });
await mocap.link(() => three);
const mod = new vm.SourceTextModule(await readFile(new URL('../run-cycle.js', import.meta.url), 'utf8'), { context, identifier: 'run-cycle.js' });
await mod.link(spec => spec.includes('run-mocap') ? mocap : three);
await mod.evaluate();
const { buildRunClip, aimWeaponInClip, RUN_STYLES } = mod.namespace;
const projectModule = path => modules.get(fileURLToPath(new URL(path, import.meta.url))).namespace;

let checks = 0;
const check = (name, run) => { run(); checks++; console.log('PASS ' + name); };

for (const [key, file] of [['samurai', 'ps2_ronin_samurai_rigged.glb'], ['shinobi', 'ps2_shinobi_rigged.glb']]) {
  const c = CLASSES[key], g = await model(file);
  const style = RUN_STYLES[c.runCycle];
  const clip = buildRunClip(g.scene, style, c.speed, c.height);
  assert.ok(clip, `${key}: built`);
  let skin; g.scene.traverse(o => { if (!skin && o.isSkinnedMesh) skin = o; });
  skin.geometry.computeBoundingBox();
  const unit = (skin.geometry.boundingBox.max.y - skin.geometry.boundingBox.min.y) / c.height;
  const floor = skin.geometry.boundingBox.min.y;
  const bone = n => g.scene.getObjectByName(n);
  const standingHip = bone('Hips').getWorldPosition(new THREE.Vector3()).y - floor;
  const mixer = new THREE.AnimationMixer(g.scene);
  mixer.clipAction(clip).play();
  const sample = (t, n) => {
    mixer.setTime(t % clip.duration);
    g.scene.updateMatrixWorld(true);
    return bone(n).getWorldPosition(new THREE.Vector3());
  };
  check(`${key}: the planted toes move back at the fighter's speed (no skating)`, () => {
    const dt = clip.duration * 0.02;
    for (const side of ['Left', 'Right']) {
      const n = side + 'ToeBase', [start, duty] = clip.userData.plants[side];
      for (let u = 0.1; u < 0.9; u += 0.2) {
        const t = clip.duration * (((start + duty * u) % 1 + 1) % 1);
        const v = (sample(t, n).z - sample(t + dt, n).z) / dt / unit;
        assert.ok(Math.abs(v - c.speed) < c.speed * 0.12, `${n} at ${u.toFixed(1)}: ${v.toFixed(2)} m/s against ${c.speed}`);
      }
    }
  });
  check(`${key}: the feet stay out of the floor and leave it in the swing`, () => {
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < 40; i++) {
      const y = sample(clip.duration * i / 40, 'LeftFoot').y - floor;
      low = Math.min(low, y); high = Math.max(high, y);
    }
    assert.ok(low > -0.02, `lowest ankle ${low.toFixed(3)}`);
    assert.ok(high > 0.35, `highest ankle ${high.toFixed(3)}`);
  });
  check(`${key}: the head leads and the pelvis stays over the support leg`, () => {
    for (let i = 0; i < 32; i++) {
      const t = clip.duration * i / 32, hips = sample(t, 'Hips');
      // the dash sits the hips at about 83-87% of standing height, the knees taking it; lower than that is a squat
      assert.ok(hips.y - floor > 0.8 * standingHip, `pelvis drops into a squat: ${((hips.y - floor) / standingHip).toFixed(3)}`);
      assert.ok(hips.y - floor < 0.97 * standingHip, 'pelvis rides up on straight legs');
      assert.ok(sample(t, 'Head').z - hips.z > 0.08 * c.height, 'torso loses its forward line');
    }
    for (const side of ['Left', 'Right']) {
      const t = ((clip.userData.plants[side][0] % 1 + 1) % 1) * clip.duration;
      assert.ok(sample(t, side + 'Foot').z - sample(t, side + 'UpLeg').z < 0.23 * c.height * unit,
        'landing foot reaches too far ahead');
    }
  });
  check(`${key}: the back stays straight and the body leans as one line`, () => {
    for (let i = 0; i < 16; i++) {
      mixer.setTime(clip.duration * i / 16); g.scene.updateMatrixWorld(true);
      const at = n => bone(n).getWorldPosition(new THREE.Vector3());
      const lean = (a, b) => { const d = at(b).sub(at(a)); return Math.atan2(d.z, d.y) / THREE.MathUtils.DEG2RAD; };
      const low = lean('Hips', 'Spine01'), high = lean('Spine01', 'neck'), whole = lean('Hips', 'Head');
      assert.ok(whole > 18 && whole < 35, `lean ${whole.toFixed(0)}°`);
      assert.ok(Math.abs(low - high) < 12, `the back folds: lower ${low.toFixed(0)}° against upper ${high.toFixed(0)}°`);
    }
  });
  check(`${key}: the loop closes on itself`, () => {
    for (const t of clip.tracks) {
      const size = t.getValueSize(), n = t.values.length;
      for (let i = 0; i < size; i++) assert.ok(Math.abs(Math.abs(t.values[i]) - Math.abs(t.values[n - size + i])) < 1e-5, t.name);
    }
  });
  mixer.stopAllAction();
  mixer.uncacheRoot(g.scene);
  if (key === 'samurai') {
    const { fitModel } = projectModule('../rosie/roseblox.js');
    const { attachWeapon } = projectModule('../weapon-grip.js');
    const { retargetClips } = projectModule('../retarget.js');
    const source = await model(c.animSource.split('/').pop());
    const idle = retargetClips(source.scene, source.animations.filter(a => a.name === 'Idle'), g.scene)[0];
    const visual = fitModel(g.scene, { height: c.height });
    const pivot = new THREE.Group();
    pivot.add(fitModel((await model(c.weapon.split('/').pop())).scene, { height: c.weaponH }));
    visual.add(pivot);
    const restWrist = bone('RightHand').quaternion.clone();
    const grip = attachWeapon(visual, pivot, { grip: c.grip, clips: [idle] });
    const axis = new THREE.Vector3(0, 1, 0).transformDirection(grip.local);
    check('samurai: the fitted katana trails with a relaxed wrist throughout the run', () => {
      assert.ok(aimWeaponInClip(clip, visual, grip.hand, axis, style.blade));
      mixer.clipAction(clip).play();
      for (let i = 0; i < 60; i++) {
        mixer.setTime(clip.duration * i / 60);
        const direction = axis.clone().applyQuaternion(grip.hand.getWorldQuaternion(new THREE.Quaternion()));
        assert.ok(direction.z < -0.85, 'katana swings across the stride');
        assert.ok(grip.hand.quaternion.angleTo(restWrist) < THREE.MathUtils.degToRad(39), 'wrist folds around the grip');
      }
      mixer.stopAllAction();
    });
  }
}
console.log(`${checks} run cycle checks passed.`);
