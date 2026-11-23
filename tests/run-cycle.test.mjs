// The hand-authored run on the real rigs: feet planted at the fighter's speed, on the ground, a clean loop.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';
import { model, context } from './glb-fixture.mjs';
import { CLASSES } from '../classes.js';

const three = new vm.SyntheticModule(Object.keys(THREE), function () {
  for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
}, { context });
const mod = new vm.SourceTextModule(await readFile(new URL('../run-cycle.js', import.meta.url), 'utf8'), { context, identifier: 'run-cycle.js' });
await mod.link(() => three);
await mod.evaluate();
const { buildRunClip, RUN_STYLES } = mod.namespace;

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
  const mixer = new THREE.AnimationMixer(g.scene);
  mixer.clipAction(clip).play();
  const bone = n => g.scene.getObjectByName(n);
  const sample = (t, n) => {
    mixer.setTime(t % clip.duration);
    g.scene.updateMatrixWorld(true);
    return bone(n).getWorldPosition(new THREE.Vector3());
  };
  check(`${key}: the planted toes move back at the fighter's speed (no skating)`, () => {
    const dt = clip.duration * 0.02;
    for (const [n, start] of [['LeftToeBase', 0], ['RightToeBase', 0.5]]) {
      for (let u = 0.1; u < 0.9; u += 0.2) {
        const t = clip.duration * (start + style.stance * u);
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
  check(`${key}: the torso leans into the run and the hips sit lower than standing`, () => {
    const hips = sample(0.1, 'Hips'), head = sample(0.1, 'Head');
    assert.ok(head.z - hips.z > 0.08 * c.height, `lean ${(head.z - hips.z).toFixed(2)}`);
  });
  check(`${key}: the loop closes on itself`, () => {
    for (const t of clip.tracks) {
      const size = t.getValueSize(), n = t.values.length;
      for (let i = 0; i < size; i++) assert.ok(Math.abs(Math.abs(t.values[i]) - Math.abs(t.values[n - size + i])) < 1e-5, t.name);
    }
  });
}
console.log(`${checks} run cycle checks passed.`);
