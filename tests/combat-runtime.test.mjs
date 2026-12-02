// Run the production entry-point functions with deterministic clocks and physics/render stubs.
// This checks integration policy, not WebGL rendering or human input latency.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';
import { ActionBuffer, recoveryReady } from '../src/combat-rules.js';
import { StaminaPool, STAMINA, UltimateGauge } from '../src/combat-resources.js';

const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const sourceBoss = await readFile(new URL('../src/boss.js', import.meta.url), 'utf8');
function context(names, globals) {
  // Sound is a side effect these checks ignore
  const ctx = vm.createContext({ THREE, setTimeout: () => 0, titleCard() {}, introT: 0, ABILITIES: [], introCamera() {}, updateAbilityHud() {}, startIntro() {}, deflectT: 0, deflectCd: 0, formK: 0, dodgeStruck: false, gameTime: 0, dodgeLimit: { readyAt: 0, last: -9, chain: 0, air: 0, strikeAt: 0 }, DODGE_FATIGUE: [1, 0.7, 0.45], vfx: { update() {}, attach() {}, detach() {} }, spells: { make: () => new THREE.Group(), release() {}, step() {}, trail: () => null, lookOf: () => 'arcane', hit() {}, update() {}, clear() {} }, sfx() {}, attackSound() {}, KIT: {}, audio: { say() {}, stopAll() {}, play() {}, update() {} }, fight: { t0: 0, hits: 0, hitsP2: 0, flasks: 0, ult: false }, gauntlet: false, gStage: 0, gauntletOrder: [], MUT: new Set(), momentum: 0, trialRun: false, endless: false, boon: () => 0, choosingBoon: false, hitHordeAt: () => null, horde: null, bossAway: false, wavesMode: false, updateLash() {}, updateBackTendrils() {}, empowerT: 0, kitDamageMul: () => 1, kitShield: d => d, resetKit() {}, updateKit() {}, abilityCdC: 0, kitBuff: { t: 0 }, kitParry: { t: 0, ab: null }, lockTarget: () => null, ach: new Proxy({}, { get: () => () => {} }), ...globals });
  for (const name of names) {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, name);
    const end = source.indexOf('\n}', start) + 2;
    vm.runInContext(source.slice(start, end), ctx);
  }
  return ctx;
}
let checks = 0;
function check(name, run) { run(); checks++; console.log(`PASS ${name}`); }

check('entry-point input queues once, expires, and rejects presses during pause', () => {
  const q = new ActionBuffer(); let allowed = false, starts = 0;
  const c = context(['requestAction', 'clearCombatInput'], {
    actionBuffer: q, running: true, ended: false, player: { active: true }, gameTime: 0,
    cls: { dodge: { cost: 18 } }, ATTACKS: { light: { cost: 14 } },
    staminaPool: new StaminaPool(110), actionCost: c => c,
    keys: { Space: true }, startAction: () => { if (!allowed) return false; starts++; return true; },
  });
  c.requestAction('light'); assert.equal(starts, 0);
  c.gameTime = 0.3; allowed = true;
  q.take(c.gameTime, c.startAction); assert.equal(starts, 0);
  c.requestAction('dodge'); assert.equal(starts, 1);
  q.take(c.gameTime, c.startAction); assert.equal(starts, 1);
  c.player.active = false; c.requestAction('heal'); assert.equal(starts, 1);
  c.clearCombatInput(); assert.equal(Object.keys(c.keys).length, 0);
});

check('an empty-bar dodge press is rejected, not queued to fire after regeneration', () => {
  const pool = new StaminaPool(110), q = new ActionBuffer(); let starts = 0;
  pool.value = 0;
  const c = context(['requestAction'], {
    actionBuffer: q, running: true, ended: false, player: { active: true }, gameTime: 0,
    cls: { dodge: { cost: 18 } }, ATTACKS: { light: { cost: 14 } },
    staminaPool: pool, actionCost: n => n, staminaFailT: 0,
    startAction: () => { starts++; return true; },
  });
  q.push('light', 0);
  assert.equal(c.requestAction('dodge'), false);
  assert.equal(pool.value, 0); assert.equal(q.kind, null);
  for (let i = 0; i < 120; i++) {
    pool.update(1 / 60, false); c.gameTime += 1 / 60;
    q.take(c.gameTime, c.startAction);
  }
  assert.equal(starts, 0);
  assert.equal(c.requestAction('dodge'), true); assert.equal(starts, 1);
});

check('live recovery resumes in late swing recovery without a second cooldown', () => {
  const pool = new StaminaPool(110); pool.spend(28);
  const c = context(['updateStamina'], {
    staminaPool: pool, staminaFailT: 0, ended: false, recoveryReady,
    attack: { kind: 'light', t: 0.1, dur: 0.6, hitAt: 0.25 }, dodgeT: 0, ballForm: false,
  });
  for (let i = 0; i < 20; i++) c.updateStamina(1 / 60);
  assert.equal(pool.value, 82); assert.equal(pool.delay, 0);
  c.attack.t = 0.4;
  c.updateStamina(1 / 60);
  assert.ok(Math.abs(pool.value - 83.2) < 1e-7);
});

check('a roll cannot refill stamina; hurt/flask recovery can breathe; death freezes the meter', () => {
  const pool = new StaminaPool(110); pool.value = 0;
  const c = context(['updateStamina'], {
    staminaPool: pool, staminaFailT: 0, ended: false, recoveryReady,
    attack: null, dodgeT: 0.4, ballForm: false, hurtT: 0, healT: 0,
  });
  for (let i = 0; i < 30; i++) c.updateStamina(1 / 60);
  assert.equal(pool.value, 0);
  c.dodgeT = 0; c.hurtT = 0.2; c.healT = 1;
  c.updateStamina(1 / 60); assert.ok(Math.abs(pool.value - 1.2) < 1e-7);
  c.ballForm = true; c.updateStamina(1 / 60); assert.ok(Math.abs(pool.value - 1.2) < 1e-7);
  c.ballForm = false; c.ended = true; c.updateStamina(1);
  assert.ok(Math.abs(pool.value - 1.2) < 1e-7);
});

check('entry-point roll cannot cancel contact, and late recovery roll releases the swing', () => {
  let speed, animation, released = 0;
  const pool = new StaminaPool(110);
  const c = context(['actionCost', 'spendStamina', 'tryDodge'], {
    running: true, ended: false, hitstop: 0, hurtT: 0, dodgeT: 0, healT: 0,
    staminaPool: pool, staminaFailT: 0, STAMINA, buff: { frenzy: 0 }, attack: { kind: 'light', t: 0.1, dur: 0.6, hitAt: 0.25 },
    recoveryReady, player: { active: true, grounded: true, velocity: new THREE.Vector3(),
      setMoveSpeed: n => { speed = n; }, setVelocity: () => {} },
    camera: new THREE.PerspectiveCamera(), keys: { KeyD: true }, dodgeDir: new THREE.Vector3(),
    cls: { dodge: { cost: 20, iframes: 0.3 } }, ST_COST_MUL: 0.75,
    releaseAttackClip: () => { released++; }, swordInHand: true,
    DODGE_SPEED: 12, DODGE_TIME: 0.5, iframes: 0, clipDur: {}, resolveClip: () => 'Roll',
    borrowedClips: false, playAction: n => { animation = n; }, ROLL_UP_AT: 0.6, ROLL_GRACE: 0.1,
  });
  assert.equal(c.tryDodge(), false); assert.equal(released, 0);
  c.attack.t = 0.4;
  assert.equal(c.tryDodge(), true); assert.equal(c.attack, null);
  assert.equal(released, 1); assert.equal(speed, 12); assert.equal(animation, 'Roll');
  assert.equal(c.dodgeDir.x, 1); assert.equal(c.iframes, 0.3);
  assert.equal(pool.value, 90);
  c.dodgeT = 0; pool.value = 0;
  assert.equal(c.tryDodge(), false); assert.equal(pool.value, 0);
});

check('entry-point flask cannot be consumed while paused or stunned', () => {
  const c = context(['tryHeal'], { running: true, ended: false, player: { active: false, setMoveSpeed() {} },
    hitstop: 0, hurtT: 0, flasks: 3, healT: 0, dodgeT: 0, attack: null, playAction() {} });
  assert.equal(c.tryHeal(), false); assert.equal(c.flasks, 3);
  c.player.active = true; c.hurtT = 0.1;
  assert.equal(c.tryHeal(), false); assert.equal(c.flasks, 3);
  c.hurtT = 0;
  assert.equal(c.tryHeal(), true); assert.equal(c.flasks, 2); assert.equal(c.healT, 1.1);
});

check('contact stop holds world physics, then resumes without pausing the controller', () => {
  let advanced, beastDt;
  const no = () => {};
  const c = context(['frame'], { preFight: false, dragSparks: () => {}, timer: { update() {}, getDelta: () => 1 / 60 }, pace: v => v,
    player: { active: true }, wasPaused: false, hitstop: 0.033, STEP: 1 / 60,
    advanceOptions: {}, world: { advance: (dt, options) => { advanced = [dt, options.paused]; } },
    simSteps: 0, simLag: 0.01, stepAlpha: 0, ended: false, lockedOn: false,
    updateEffects: no, updateNovas: no, updateQuadruped: no, updateCombatCamera: no, clearCombatInput: no,
    updateLockOn: no, presentProjectiles: no, updateBeastForm: dt => { beastDt = dt; }, updateHud: no, boss: { present() {}, phase: 1 },
    arena: { update() {} }, shakeAmt: 0, shakeOffset: new THREE.Vector3(),
    camera: new THREE.PerspectiveCamera(), scene: {}, renderer: { render() {} }, perfOn: false,
  });
  c.frame(16); assert.deepEqual(advanced, [0, false]); assert.ok(c.hitstop > 0);
  c.frame(32); assert.ok(advanced[0] < 0.001); assert.equal(c.hitstop, 0);
  c.frame(48); assert.equal(advanced[0], 1 / 60);
  c.player.active = false; c.frame(64); assert.equal(beastDt, 0);
});

check('camera ignores the boss while retaining scenery collision', () => {
  const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 3, 6); camera.lookAt(0, 1.44, 0);
  const hero = {}, boss = {}; let wall = false;
  const c = context(['updateCombatCamera'], { running: true, camera, cls: { height: 1.8 },
    player: { root: { position: new THREE.Vector3(0, 0.9, 0) } }, combatCameraDistance: 5.5,
    cameraTarget: new THREE.Vector3(), cameraBack: new THREE.Vector3(), cameraEye: new THREE.Vector3(),
    cameraRay: { exclude: [hero, boss] }, world: { castSegment: (from, to, options) => {
      assert.ok(options.exclude.includes(boss)); return wall ? { distance: 2 } : null;
    } },
  });
  c.updateCombatCamera(); assert.ok(Math.abs(camera.position.distanceTo(c.cameraTarget) - 5.5) < 1e-9);
  wall = true; c.updateCombatCamera();
  assert.ok(Math.abs(camera.position.distanceTo(c.cameraTarget) - 1.75) < 1e-9);
});
check('only an incoming hit evaded during a roll grants its once-per-roll bonus', () => {
  let earned = 0;
  const c = context(['hurtPlayer'], { ended: false, iframes: 0.2, dodgeT: 0.15,
    dodgeRewarded: false, gameTime: 1, lastEvadeFx: -1, hs: 1, cls: {}, counterT: 0, flow: 0, guardT: 0, iaiT: 0, emitGlitter() {},
    player: { position: new THREE.Vector3() }, spawnSparks() {}, earnUltimate: kind => { if (kind === 'evade') earned++; },
  });
  assert.equal(earned, 0);
  c.hurtPlayer(20, new THREE.Vector3()); c.hurtPlayer(20, new THREE.Vector3()); assert.equal(earned, 1);
  c.dodgeT = 0; c.dodgeRewarded = false; c.hurtPlayer(20, new THREE.Vector3()); assert.equal(earned, 1);
});
check('actual damage, not overkill or ultimate damage, feeds the integrated meter', () => {
  const meter = new UltimateGauge();
  const boss = { hp: 10, maxHp: 1400, lastCritical: false, get alive() { return this.hp > 0; },
    takeDamage(n) { const d = Math.min(this.hp, n); this.hp -= d; return d; } };
  const c = context(['earnUltimate', 'applyBossDamage'], { ULT: {}, ultLock: 0, running: true, ended: false,
    ultMeter: meter, MAX_HP: 100, ultFlash: 0, showBanner() {}, boss,
    buff: { frenzy: 0 }, sleepT: 0, cls: {}, sfx() {}, spawnSparks() {}, shakeAmt: 0, hitstop: 0, endGame() {}, bossFelled() {},
  });
  c.applyBossDamage(100, 0, 'light', new THREE.Vector3(), false);
  assert.ok(Math.abs(meter.value - 100 * 10 / 630) < 1e-8);
  boss.hp = 100; meter.reset();
  c.applyBossDamage(40, 0, 'heavy', new THREE.Vector3(), false, 'ultimate'); assert.equal(meter.value, 0);
  c.ultLock = 1; c.applyBossDamage(20, 0, 'light', new THREE.Vector3(), false); assert.equal(meter.value, 0);
});
check('a poise break grants one critical; companions cannot consume it', () => {
  // Execute the production class method without constructing WebGL/physics assets.
  const text = sourceBoss;
  const start = text.indexOf('  takeDamage('), end = text.indexOf('\n  }', start) + 4;
  const method = vm.runInNewContext('(' + text.slice(start, end).trim().replace(/^takeDamage/, 'function') + ')');
  const b = { hp: 200, alive: true, state: 'stagger', criticalReady: true, poise: 0 };
  assert.equal(method.call(b, 20, 0, false), 20); assert.equal(b.criticalReady, true);
  assert.equal(method.call(b, 20, 0), 32); assert.equal(b.lastCritical, true);
  assert.equal(method.call(b, 20, 0), 20); assert.equal(b.lastCritical, false);
  b.hp = 5; b.pos = { y: 1 }; b.pose = { scale: { setScalar() {} } };
  assert.equal(method.call(b, 100, 0), 5); assert.equal(b.hp, 0);
});
check('a capped army reuses death-fade rigs before allocating another skeleton', () => {
  const idle = {}, fading = {}, active = {};
  const c = context(['takeMinionRig'], { minionIdle: [idle],
    minions: [{ dying: false, rig: active }, { dying: true, rig: fading }],
    buildMinionRig() { throw Error('unexpected mid-fight clone'); } });
  assert.equal(c.takeMinionRig({}), idle); assert.equal(c.takeMinionRig({}), fading);
  assert.equal(c.minions.length, 1); assert.equal(c.minions[0].rig, active);
});
console.log(`${checks} entry-point integration checks passed.`);
