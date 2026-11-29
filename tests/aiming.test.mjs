import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';
import { CLASSES } from '../src/classes.js';
const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
function setup(names, extra = {}) {
  const c = vm.createContext({ THREE, darkT: 0, relightNear: () => false, hitHordeAt: () => null, horde: null, bossAway: false, lockFoe: null, foeLive: () => false, spells: { make: () => new THREE.Group(), release() {}, step() {}, trail: () => null, lookOf: () => 'arcane', hit() {}, update() {}, clear() {} }, lockedOn: false, hs: 1,
    camera: new THREE.PerspectiveCamera(), player: { position: new THREE.Vector3() },
    boss: { alive: true, pos: new THREE.Vector3(3, 0, -12), def: { height: 3 } }, ...extra });
  for (const name of ['lockTarget', ...names]) {
    const start = source.indexOf(`function ${name}(`), end = source.indexOf('\n}', start) + 2;
    assert.ok(start >= 0); vm.runInContext(source.slice(start, end), c);
  }
  return c;
}
const near = (a, b) => assert.ok(a.distanceTo(b) < 1e-7, `${a.toArray()} != ${b.toArray()}`);
let checks = 0;
function check(name, run) { run(); checks++; console.log('PASS ' + name); }
check('unlocked attacks ignore the old melee and magic assist cones', () => {
  const c = setup(['attackDirection', 'aimDirection']);
  for (const angle of [5, 20, 34, 59, 100]) {
    c.boss.pos.set(Math.sin(angle * Math.PI / 180) * 12, 0, -Math.cos(angle * Math.PI / 180) * 12);
    near(c.attackDirection().dir, new THREE.Vector3(0, 0, -1));
    assert.equal(c.attackDirection().onBoss, false);
    near(c.aimDirection(), new THREE.Vector3(0, 0, -1));
  }
});
check('free spells preserve camera pitch; ground attacks preserve camera yaw', () => {
  const c = setup(['attackDirection', 'aimDirection']);
  c.camera.lookAt(4, 7, -10);
  const forward = c.camera.getWorldDirection(new THREE.Vector3());
  near(c.aimDirection(), forward);
  near(c.attackDirection().dir, forward.clone().setY(0).normalize());
});
check('only a live explicitly locked target changes the aim', () => {
  const c = setup(['attackDirection', 'aimDirection']); c.lockedOn = true;
  assert.equal(c.attackDirection().onBoss, true);
  near(c.attackDirection().dir, c.boss.pos.clone().setY(0).normalize());
  near(c.aimDirection(), c.boss.pos.clone().setY(1.3).normalize());
  c.boss.alive = false;
  near(c.aimDirection(), new THREE.Vector3(0, 0, -1));
  assert.equal(c.attackDirection().onBoss, false);
});
check('all caster spells launch along committed free aim without homing or upward bias', () => {
  for (const key of ['mage', 'necromancer', 'fairy']) for (const kind of ['light', 'heavy']) {
    const cfg = CLASSES[key][kind]; if (!cfg.projectile) continue;
    const dir = new THREE.Vector3(0.2, -0.4, -1).normalize();
    const c = setup(['castProjectiles'], { UP: new THREE.Vector3(0, 1, 0), projectiles: [],
      aimDirection: () => { throw Error('must use committed aim'); }, emitGlitter() {},
      projMesh: () => ({ scale: { setScalar() {} }, position: new THREE.Vector3() }) });
    c.castProjectiles({ ...cfg, faceDir: dir, targetLocked: false, kind });
    const centre = c.projectiles[Math.floor(c.projectiles.length / 2)];
    near(centre.vel, dir.clone().multiplyScalar(cfg.projectile.speed));
    assert.ok(c.projectiles.every(p => p.homing === 0));
  }
});
check('unlocking removes in-flight homing; re-locking does not acquire free-fired spells', () => {
  const pr = { pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(0, 0, -20),
    homing: 3, speed: 20, life: 3, delay: 0, mesh: { position: new THREE.Vector3(), rotation: { y: 0 } } };
  const c = setup(['updateProjectiles'], { projectiles: [pr], _projTarget: new THREE.Vector3(), _projWant: new THREE.Vector3(),
    retireProjectile() {}, applyBossDamage() { throw Error('off-axis spell must miss'); } });
  c.boss.pos.set(10, 0, -10);
  c.updateProjectiles(1 / 60); assert.equal(pr.homing, 0);
  near(pr.vel, new THREE.Vector3(0, 0, -20));
  c.lockedOn = true;
  c.updateProjectiles(1 / 60); near(pr.vel, new THREE.Vector3(0, 0, -20));
  pr.homing = 3; c.updateProjectiles(1 / 60); assert.ok(pr.vel.x > 0, 'locked homing still works');
});
console.log(`${checks} free-aim checks passed.`);
