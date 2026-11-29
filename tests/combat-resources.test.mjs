import assert from 'node:assert/strict';
import { StaminaPool, UltimateGauge, STAMINA } from '../src/combat-resources.js';
import { CLASSES } from '../src/classes.js';

let checks = 0;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
function check(name, run) { run(); checks++; console.log(`PASS ${name}`); }
check('zero and partial stamina cannot pay a full roll cost', () => {
  const s = new StaminaPool(110); s.value = 0;
  assert.equal(s.spend(18), false); assert.equal(s.value, 0);
  s.value = 17.99; assert.equal(s.spend(18), false); assert.equal(s.value, 17.99);
  s.value = 18; assert.equal(s.spend(18), true); assert.equal(s.value, 0);
});
check('spending never restores stamina or grants an exhaustion refill', () => {
  const s = new StaminaPool(110);
  for (let i = 0; i < 6; i++) { const before = s.value; assert.ok(s.spend(18)); assert.equal(s.value, before - 18); }
  assert.equal(s.spend(18), false); assert.equal(s.value, 2);
});
check('failed presses do not postpone recovery', () => {
  const s = new StaminaPool(110); s.spend(110);
  for (let i = 0; i < 120; i++) { s.spend(200); s.update(1 / 60, false); }
  near(s.value, 110);
});
check('exertion consumes the delay without banking regeneration or adding another delay', () => {
  const s = new StaminaPool(110); s.spend(28);
  for (let i = 0; i < 120; i++) s.update(1 / 60, true);
  assert.equal(s.value, 82);
  s.update(1 / 60, false); near(s.value, 83.2);
  assert.equal(s.delay, 0);
});
check('empty recovery is delayed, then permits actions without a half-bar lock', () => {
  const s = new StaminaPool(110); s.spend(110);
  s.update(0.35, false); near(s.value, 0);
  s.update(0.25, false); near(s.value, 18);
  assert.ok(s.spend(18)); near(s.value, 0);
});
check('every class refills an empty bar in at most 2.2 seconds of rest', () => {
  for (const c of Object.values(CLASSES)) {
    const s = new StaminaPool(c.stamina); s.spend(c.stamina);
    for (let i = 0; i < 132; i++) s.update(1 / 60, false);
    near(s.value, c.stamina);
  }
});
check('an empty roll earns no stamina during the roll and another is affordable within 0.35s afterward', () => {
  for (const c of Object.values(CLASSES)) {
    const s = new StaminaPool(c.stamina); s.value = c.dodge.cost;
    assert.ok(s.spend(c.dodge.cost));
    for (let t = 0; t < c.dodge.time; t += 1 / 60) s.update(1 / 60, true);
    near(s.value, 0);
    for (let i = 0; i < 21; i++) s.update(1 / 60, false);
    assert.ok(s.canSpend(c.dodge.cost), c.name);
    const before = s.value;
    assert.ok(s.spend(c.dodge.cost)); near(s.value, before - c.dodge.cost);
  }
});
check('repeated drain and recovery never gives an instantaneous refill', () => {
  const s = new StaminaPool(120);
  for (let i = 0; i < 1200; i++) {
    const before = s.value;
    if (i % 7 === 0) { s.spend(18); assert.ok(s.value <= before); }
    const spent = s.value;
    s.update(1 / 60, i % 40 < 24);
    assert.ok(s.value - spent <= STAMINA.regen / 60 + 1e-7);
    assert.ok(s.value >= 0 && s.value <= 120);
  }
});
check('recovery agrees at 30, 60 and 144 fps', () => {
  const values = [30, 60, 144].map(hz => {
    const s = new StaminaPool(120); s.spend(100);
    for (let i = 0; i < hz * 2; i++) s.update(1 / hz, false);
    return s.value;
  });
  near(values[0], values[1]); near(values[1], values[2]);
});
check('half-cost frenzy pays stamina and does not refill it', () => {
  const s = new StaminaPool(120); s.value = 30;
  assert.ok(s.spend(29 * 0.5)); near(s.value, 15.5);
});
check('45 percent actual boss damage fills the meter for either boss', () => {
  for (const hp of [1250, 1400]) { const u = new UltimateGauge(); u.damage(hp * 0.45, hp); assert.ok(u.ready); }
});
check('one heavy and many small hits with equal total damage earn equal charge', () => {
  const a = new UltimateGauge(), b = new UltimateGauge();
  a.damage(84, 1400); for (let i = 0; i < 12; i++) b.damage(7, 1400);
  near(a.value, b.value);
});
check('taking damage and evades cannot farm an ultimate on their own', () => {
  const u = new UltimateGauge();
  for (let i = 0; i < 100; i++) { u.hurt(100, 100); u.evade(); }
  near(u.value, 30); assert.equal(u.ready, false);
  near(u.hurtBonus, 10); near(u.dodgeBonus, 20);
});
check('damage-taken charge scales with actual health lost, independent of class HP', () => {
  const a = new UltimateGauge(), b = new UltimateGauge();
  a.hurt(20, 100); b.hurt(22, 110); near(a.value, 2); near(a.value, b.value);
});
check('meter clamps, consumes once and clears bonus budgets on retry/use', () => {
  const u = new UltimateGauge(); assert.equal(u.consume(), false);
  u.evade(); u.hurt(10, 100); u.damage(1000, 1250);
  assert.equal(u.value, 100); assert.ok(u.consume()); assert.equal(u.consume(), false);
  assert.equal(u.value, 0); assert.equal(u.dodgeBonus, 0); assert.equal(u.hurtBonus, 0);
});
check('invalid damage and negative spending do not corrupt resources', () => {
  const u = new UltimateGauge(); u.damage(NaN, 100); u.damage(-10, 100); u.damage(10, 0); near(u.value, 0);
  const s = new StaminaPool(100); assert.equal(s.spend(-1), false); assert.equal(s.spend(NaN), false); near(s.value, 100);
});
check('every fighter has affordable actions and a vulnerable roll recovery', () => {
  for (const c of Object.values(CLASSES)) {
    assert.ok(c.dodge.iframes < c.dodge.time, c.name);
    assert.ok(c.dodge.iframes / c.dodge.time <= 0.66, c.name);
    for (const cost of [c.light.cost, c.heavy.cost, c.dodge.cost]) assert.ok(cost > 0 && cost < c.stamina, c.name);
    assert.ok(c.ult.active > 0, c.name);
  }
});
console.log(`${checks} resource and class balance checks passed.`);
