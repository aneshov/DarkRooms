import assert from 'node:assert/strict';
import * as P from '../src/progression.js';
import { ACHIEVEMENTS, createTracker, achProgress, normalizeAch } from '../src/achievements.js';

let checks = 0;
function check(name, run) { run(); checks++; console.log(`PASS ${name}`); }
const fresh = () => {
  const profile = P.newProfile(0), earned = [];
  const t = createTracker(profile, P.BOSS_KEYS, { now: () => 1, onEarn: d => earned.push(d.id) });
  return { profile, earned, t };
};

check('the list: unique ids, four hidden, every one named and described', () => {
  assert.equal(new Set(ACHIEVEMENTS.map(a => a.id)).size, ACHIEVEMENTS.length);
  assert.equal(ACHIEVEMENTS.filter(a => a.hidden).length, 4);
  for (const a of ACHIEVEMENTS) assert.ok(a.name && a.desc, a.id);
});

check('an achievement is awarded once and kept through a save', () => {
  const { profile, earned, t } = fresh();
  t.startRun(0);
  t.bossFelled('warden', 50, 100);
  t.bossFelled('warden', 50, 100);
  assert.equal(earned.filter(id => id === 'firstblood').length, 1);
  const back = P.importProfile(P.exportProfile(profile));
  normalizeAch(back.profile || back, P.BOSS_KEYS);
  assert.ok((back.profile || back).ach.got.firstblood);
});

check('a clean boss fight: Untouchable Boss and No Mercy; a hit or a flask spoils them', () => {
  let { earned, t } = fresh();
  t.startRun(0); t.hurt(80, 100); t.flask(); t.bossFelled('witch', 80, 100);
  assert.ok(!earned.includes('bossnohit') && !earned.includes('nomercy'));
  t.startFight(10); t.bossFelled('frost', 80, 100);
  assert.ok(earned.includes('bossnohit') && earned.includes('nomercy'));
});

check('Close Call under 5% and alive; Last Stand under 10% at the kill', () => {
  const { earned, t } = fresh();
  t.startRun(0); t.hurt(6, 100); assert.ok(!earned.includes('closecall'));
  t.hurt(4, 100); assert.ok(earned.includes('closecall'));
  t.bossFelled('warden', 9, 100); assert.ok(earned.includes('laststand'));
});

check('kills and perfect dodges count up to their goals', () => {
  const { profile, earned, t } = fresh();
  for (let i = 0; i < 99; i++) t.kill();
  assert.ok(!earned.includes('executioner'));
  assert.deepEqual(achProgress(profile, 'executioner', P.BOSS_KEYS), [99, 100]);
  t.kill(); assert.ok(earned.includes('executioner'));
  for (let i = 0; i < 50; i++) t.evade(true, false);
  assert.ok(earned.includes('perfect') && !earned.includes('nottoday')); // horde blows do not count toward Not Today
});

check('Not Today: ten boss blows dodged in a row; an attack resets the count', () => {
  const { earned, t } = fresh();
  t.startRun(0);
  for (let i = 0; i < 9; i++) t.evade(true);
  t.attacked();
  for (let i = 0; i < 9; i++) t.evade(true);
  assert.ok(!earned.includes('nottoday'));
  t.evade(true); assert.ok(earned.includes('nottoday'));
});

check('wave streaks: five and fifteen clean waves in a row', () => {
  const { earned, t } = fresh();
  t.startRun(0);
  for (let i = 0; i < 4; i++) t.waveCleared();
  t.hurt(90, 100); t.waveCleared(); // a hurt wave breaks the streak
  for (let i = 0; i < 4; i++) t.waveCleared();
  assert.ok(!earned.includes('untouchable'));
  t.waveCleared(); assert.ok(earned.includes('untouchable'));
  for (let i = 0; i < 10; i++) t.waveCleared();
  assert.ok(earned.includes('untouchable2'));
});

check('a Long Night: Boss Slayer, Flawless Victory, Flawless and Untouchable III', () => {
  const { earned, t } = fresh();
  t.startRun(0);
  for (const k of ['warden', 'witch', 'frost', 'duelist']) { t.startFight(0); t.bossFelled(k, 100, 100, { longNight: true }); }
  t.runEnded(true, 'waves');
  for (const id of ['bossslayer', 'flawlessvictory', 'flawless', 'untouchable3']) assert.ok(earned.includes(id), id);
  const b = fresh();
  b.t.startRun(0); b.t.flask(); b.t.hurt(50, 100);
  for (const k of ['warden', 'witch', 'frost', 'duelist']) { b.t.startFight(0); b.t.bossFelled(k, 50, 100, { longNight: true }); }
  b.t.runEnded(true, 'waves');
  assert.ok(b.earned.includes('bossslayer') && b.earned.includes('flawlessvictory'));
  assert.ok(!b.earned.includes('flawless') && !b.earned.includes('untouchable3'));
});

check('Boss Collector: every boss ten times', () => {
  const { earned, t } = fresh();
  for (const k of P.BOSS_KEYS) for (let i = 0; i < 10; i++) { t.startFight(0); t.bossFelled(k, 50, 100); }
  assert.ok(earned.includes('collector'));
});

check('hidden ones: a quick death, a death with full flasks, a hundred jumps', () => {
  const { earned, t } = fresh();
  t.startRun(100); t.died(112, 0, 3);
  assert.ok(!earned.includes('trying') && !earned.includes('greedy'));
  t.startRun(200); t.died(205, 3, 3);
  assert.ok(earned.includes('trying') && earned.includes('greedy'));
  t.startRun(0); for (let i = 0; i < 99; i++) t.jumped();
  t.startRun(0); for (let i = 0; i < 99; i++) t.jumped();
  assert.ok(!earned.includes('lava')); // per run
  t.jumped(); assert.ok(earned.includes('lava'));
});

console.log(`${checks} achievement checks passed`);
