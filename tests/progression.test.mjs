import assert from 'node:assert/strict';
import * as P from '../progression.js';
import { CLASSES } from '../classes.js';
import { readFileSync } from 'node:fs';
// boss.js imports three.js (resolved by the browser's importmap), so read its boss keys from the source
const BOSS_FILE_KEYS = [...readFileSync(new URL('../boss.js', import.meta.url), 'utf8').matchAll(/^  key: '(\w+)',$/gm)].map(m => m[1]);

let checks = 0;
function check(name, run) { run(); checks++; console.log(`PASS ${name}`); }
const win = (over = {}) => ({ fighter: 'knight', boss: 'warden', depth: 0, won: true, time: 200, dmgFrac: 1, hits: 3, hitsAfterEnrage: 1, flasks: 1, ult: true, ...over });
const loss = (over = {}) => ({ ...win(), won: false, dmgFrac: 0.5, ...over });

check('progression ids match the real fighters and bosses', () => {
  assert.deepEqual([...P.FIGHTERS].sort(), Object.keys(CLASSES).sort());
  assert.deepEqual([...P.BOSS_KEYS].sort(), [...BOSS_FILE_KEYS].sort());
  for (const b of P.BOSS_KEYS) assert.ok(P.PAR[b] > 0 && P.BOSS_SHORT[b]);
});

check('a new profile has every fighter and boss at zero', () => {
  const p = P.newProfile(0);
  for (const f of P.FIGHTERS) assert.deepEqual(p.fighters[f], { xp: 0, wins: 0, losses: 0 });
  for (const b of P.BOSS_KEYS) { assert.equal(p.bosses[b].depth, -1); assert.equal(P.maxDepthFor(p, b), 0); }
  assert.equal(P.equippedVestment(p, 'knight').id, 'default');
});

check('a first victory: XP, first-win bonus, felled vow, boss vestment, depth I unlocked', () => {
  const p = P.newProfile(0);
  const { report } = P.recordFight(p, win());
  assert.equal(report.xp, 100 + 60 + 25); // win + first win with this fighter + the Felled vow
  assert.equal(report.firstWin, true);
  assert.deepEqual(report.newVows.map(v => v.id), ['felled']);
  assert.ok(report.newVestments.some(v => v.id === 'ember'));
  assert.ok(report.newVestments.some(v => v.id === 'midnight')); // 185 XP reaches rank I
  assert.equal(report.newDepth, 1);
  assert.equal(P.maxDepthFor(p, 'warden'), 1);
  assert.equal(report.rankAfter, 1);
});

check('repeating a cleared fight never repeats one-time rewards', () => {
  const p = P.newProfile(0);
  P.recordFight(p, win());
  const { report } = P.recordFight(p, win());
  assert.equal(report.xp, 100);
  assert.equal(report.newVows.length, 0);
  assert.equal(report.newVestments.length, 0);
  assert.equal(report.firstWin, false);
  assert.equal(report.newDepth, null);
});

check('vows: each condition is checked on its own', () => {
  const p = P.newProfile(0);
  const { report } = P.recordFight(p, win({ flasks: 0, ult: false, time: 90, hits: 0, hitsAfterEnrage: 0 }));
  const ids = report.newVows.map(v => v.id).sort();
  assert.deepEqual(ids, ['felled', 'flawless', 'humble', 'steadfast', 'swift', 'unflasked']);
  assert.ok(report.newVestments.some(v => v.id === 'spectral'));
  const q = P.newProfile(0);
  const r2 = P.recordFight(q, win({ time: P.PAR.warden + 1, hits: 2, hitsAfterEnrage: 0 })).report;
  assert.deepEqual(r2.newVows.map(v => v.id).sort(), ['felled', 'steadfast']);
});

check('depths unlock one at a time; deep vows need the depth', () => {
  const p = P.newProfile(0);
  for (let d = 0; d <= P.MAX_DEPTH; d++) {
    assert.equal(P.maxDepthFor(p, 'frost'), d);
    const { report } = P.recordFight(p, win({ boss: 'frost', depth: d }));
    assert.equal(report.newDepth, d < P.MAX_DEPTH ? d + 1 : null);
    assert.equal(report.newVows.some(v => v.id === 'deep3'), d === 3);
    assert.equal(report.newVows.some(v => v.id === 'deep6'), d === 6);
  }
  assert.equal(P.maxDepthFor(p, 'frost'), P.MAX_DEPTH);
  assert.ok(P.vestmentUnlocked(p, 'mage', 'abyssal')); // global: every fighter gets it
});

check('depth modifiers only ever make the fight harder', () => {
  for (let i = 1; i < P.DEPTHS.length; i++) {
    const a = P.DEPTHS[i - 1], b = P.DEPTHS[i];
    assert.ok(b.hpMul >= a.hpMul && b.dmgMul >= a.dmgMul && b.tempo >= a.tempo && b.rest <= a.rest && b.phaseAt >= a.phaseAt && b.flasks <= a.flasks);
    assert.ok(JSON.stringify(a) !== JSON.stringify({ ...b, n: a.n, name: a.name, desc: a.desc }), `depth ${i} changes nothing`);
  }
});

check('losses: nothing for an untouched fight, partial XP for a real attempt, best damage kept', () => {
  const p = P.newProfile(0);
  assert.equal(P.recordFight(p, loss({ dmgFrac: 0.05 })).report.xp, 0);
  const r = P.recordFight(p, loss({ dmgFrac: 0.5 })).report;
  assert.equal(r.xp, 30);
  assert.equal(p.bosses.warden.bestDmg, 0.5);
  P.recordFight(p, loss({ dmgFrac: 0.3 }));
  assert.equal(p.bosses.warden.bestDmg, 0.5);
  assert.equal(p.bosses.warden.deaths, 3);
  assert.match(r.next, /50%/);
});

check('Every Blade needs a win with every fighter', () => {
  const p = P.newProfile(0);
  P.FIGHTERS.forEach((f, i) => {
    const { report } = P.recordFight(p, win({ boss: 'witch', fighter: f }));
    assert.equal(report.newVows.some(v => v.id === 'seven'), i === P.FIGHTERS.length - 1);
  });
});

check('mastery ranks and vestments follow XP', () => {
  assert.equal(P.rankOf(0), 0);
  assert.equal(P.rankOf(99), 0);
  assert.equal(P.rankOf(100), 1);
  assert.equal(P.rankOf(99999), P.RANKS.length - 1);
  assert.equal(P.rankProgress(200), 0.5);
  const p = P.newProfile(0);
  p.fighters.golem.xp = 1500;
  assert.deepEqual(P.unlockedVestments(p, 'golem').map(v => v.id), ['default', 'midnight', 'bone', 'gilded']);
  assert.deepEqual(P.unlockedVestments(p, 'fairy').map(v => v.id), ['default']);
  p.equipped.fairy = 'gilded'; // equipped but not earned (an edited save): falls back
  assert.equal(P.equippedVestment(p, 'fairy').id, 'default');
});

check('save/load round-trips and keeps a backup', () => {
  const st = P.memoryStorage();
  const p = P.newProfile(0);
  P.recordFight(p, win());
  assert.equal(P.saveProfile(st, p), null);
  P.recordFight(p, win());
  P.saveProfile(st, p);
  const back = P.loadProfile(st);
  assert.equal(back.source, 'saved');
  assert.equal(back.profile.fighters.knight.wins, 2);
  // The main save is damaged: the backup (one fight older) is restored
  st.set(P.SAVE_KEY, '{oops');
  const rec = P.loadProfile(st);
  assert.equal(rec.source, 'backup');
  assert.equal(rec.profile.fighters.knight.wins, 1);
  assert.ok(rec.error);
});

check('storage failures never throw', () => {
  const broken = { get() { throw new Error('denied'); }, set() { throw new Error('denied'); } };
  const r = P.loadProfile(broken);
  assert.equal(r.source, 'new');
  assert.ok(r.error);
  assert.ok(P.saveProfile(broken, r.profile));
});

check('import rejects bad and future files and repairs odd values', () => {
  assert.ok(P.importProfile('nope').error);
  assert.ok(P.importProfile('{"game":"other","v":1,"fighters":{},"bosses":{}}').error);
  assert.ok(P.importProfile(JSON.stringify({ v: P.PROFILE_VERSION + 1, fighters: {}, bosses: {} })).error);
  const p = P.newProfile(0);
  P.recordFight(p, win());
  const again = P.importProfile(P.exportProfile(p));
  assert.equal(again.profile.fighters.knight.wins, 1);
  const odd = P.importProfile(JSON.stringify({ v: 1, fighters: { knight: { xp: -50 } }, bosses: { warden: { depth: 99, vows: { bogus: true, felled: true } } }, settings: { sens: 50 } })).profile;
  assert.equal(odd.fighters.knight.xp, 0);
  assert.equal(odd.bosses.warden.depth, P.MAX_DEPTH);
  assert.deepEqual(Object.keys(odd.bosses.warden.vows), ['felled']);
  assert.equal(odd.settings.sens, 3);
  assert.equal(odd.fighters.mage.xp, 0);
});

check('next goal always names something to do', () => {
  const p = P.newProfile(0);
  assert.match(P.nextGoal(p, 'knight', 'warden', false), /Morgrath/);
  P.recordFight(p, win());
  assert.match(P.nextGoal(p, 'knight', 'warden', true), /Depth I/);
  assert.match(P.nextGoal(p, 'knight', 'warden', false), /never fallen/);
  assert.equal(P.formatTime(83.4), '1:23');
});

check('the Gauntlet records runs, clears, best time and reach, and unlocks Moonsilver', () => {
  const p = P.newProfile(0);
  assert.deepEqual(P.GAUNTLET_ORDER.slice().sort(), P.BOSS_KEYS.slice().sort());
  let r = P.recordGauntlet(p, { fighter: 'shade', won: false, time: 300, felled: 2 }).report;
  assert.equal(r.xp, 120);
  assert.equal(p.gauntlet.reach, 2);
  assert.match(r.next, /Ymir/);
  assert.ok(!P.vestmentUnlocked(p, 'shade', 'moonsilver'));
  r = P.recordGauntlet(p, { fighter: 'shade', won: true, time: 600, felled: 4 }).report;
  assert.equal(r.xp, 240 + 200 + 150);
  assert.ok(r.newVestments.some(v => v.id === 'moonsilver'));
  assert.equal(p.gauntlet.best, 600);
  r = P.recordGauntlet(p, { fighter: 'knight', won: true, time: 500, felled: 4 }).report;
  assert.equal(r.xp, 240 + 200);
  assert.equal(r.bestTime, true);
  assert.equal(p.gauntlet.clears, 2);
  assert.equal(p.gauntlet.runs, 3);
  assert.ok(P.vestmentUnlocked(p, 'mage', 'moonsilver'));
});

console.log(`${checks} progression checks passed`);

check('the Daily Trial is the same for everyone on a day, different across days, and valid', () => {
  const a = P.dailyTrial('2026-11-19'), b = P.dailyTrial('2026-11-19');
  assert.deepEqual(a, b);
  const seen = new Set();
  for (let d = 1; d <= 28; d++) {
    const t = P.dailyTrial(`2026-12-${String(d).padStart(2, '0')}`);
    assert.ok(P.BOSS_KEYS.includes(t.boss));
    assert.ok(t.depth >= 1 && t.depth <= 3);
    assert.equal(t.mutators.length, 2);
    assert.notEqual(t.mutators[0].id, t.mutators[1].id);
    seen.add(t.boss + t.mutators.map(m => m.id).join());
  }
  assert.ok(seen.size > 15, 'trials vary from day to day');
});
check('trial records: tries, first clear XP once, best time, and a streak over consecutive days', () => {
  const p = P.newProfile(0);
  const t1 = P.dailyTrial('2026-11-18'), t2 = P.dailyTrial('2026-11-19'), t4 = P.dailyTrial('2026-11-21');
  let r = P.recordTrial(p, t1, { fighter: 'knight', won: false, time: 50, dealt: 0.4 }).report;
  assert.equal(r.xp, 0); assert.equal(p.trials.days['2026-11-18'].tries, 1);
  r = P.recordTrial(p, t1, { fighter: 'knight', won: true, time: 120 }).report;
  assert.ok(r.firstClear); assert.equal(r.xp, 150); assert.equal(p.trials.streak, 1);
  r = P.recordTrial(p, t1, { fighter: 'mage', won: true, time: 100 }).report;
  assert.equal(r.xp, 0); assert.ok(r.bestTime); assert.equal(p.trials.days['2026-11-18'].best, 100);
  assert.equal(p.trials.days['2026-11-18'].fighter, 'knight');
  r = P.recordTrial(p, t2, { fighter: 'knight', won: true, time: 90 }).report;
  assert.equal(p.trials.streak, 2); assert.equal(r.xp, 175);
  P.recordTrial(p, t4, { fighter: 'knight', won: true, time: 90 });
  assert.equal(p.trials.streak, 1, 'a missed day breaks the streak'); assert.equal(p.trials.bestStreak, 2);
  assert.equal(p.trials.clears, 3);
  const back = P.normalize(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(back.trials, p.trials);
});
check('endless descent: depth per round, never the same foe twice, boons respect their caps', () => {
  assert.equal(P.endlessDepth(1), 0); assert.equal(P.endlessDepth(3), 2); assert.equal(P.endlessDepth(40), P.MAX_DEPTH);
  assert.equal(P.endlessHpMul(P.MAX_DEPTH + 1), 1); assert.ok(P.endlessHpMul(P.MAX_DEPTH + 3) > 1.2);
  let prev = null, rng = 0.37;
  const r = () => (rng = (rng * 9301 + 49297) % 233280 / 233280);
  for (let i = 0; i < 200; i++) { const k = P.endlessNext(prev, r); assert.ok(P.BOSS_KEYS.includes(k)); assert.notEqual(k, prev); prev = k; }
  const roll = P.rollBoons({}, r);
  assert.equal(roll.length, 3); assert.equal(new Set(roll.map(b => b.id)).size, 3);
  const maxed = Object.fromEntries(P.BOONS.map(b => [b.id, b.max]));
  assert.equal(P.rollBoons(maxed, r).length, 0);
  delete maxed.edge; maxed.edge = 2;
  assert.deepEqual(P.rollBoons(maxed, r).map(b => b.id), ['edge']);
});
check('endless records: XP grows with depth, best per fighter, Starfall at seven foes', () => {
  const p = P.newProfile(0);
  let r = P.recordEndless(p, { fighter: 'knight', felled: 3, time: 400 }).report;
  assert.equal(r.xp, 50 + 65 + 80); assert.equal(p.endless.best, 3); assert.equal(p.endless.perFighter.knight, 3);
  assert.ok(!P.vestmentUnlocked(p, 'knight', 'starfall'));
  r = P.recordEndless(p, { fighter: 'mage', felled: 2, time: 200 }).report;
  assert.equal(p.endless.best, 3); assert.equal(p.endless.perFighter.mage, 2); assert.ok(!r.bestReach);
  r = P.recordEndless(p, { fighter: 'mage', felled: P.ENDLESS_STARFALL, time: 900 }).report;
  assert.ok(r.bestReach); assert.equal(p.endless.bestFighter, 'mage');
  assert.ok(r.newVestments.some(v => v.id === 'starfall'));
  assert.ok(P.vestmentUnlocked(p, 'knight', 'starfall'), 'Starfall is for every fighter');
  assert.equal(p.endless.runs, 3);
  const back = P.normalize(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(back.endless, p.endless);
  assert.deepEqual(P.normalize({}).endless, { runs: 0, best: 0, bestFighter: null, perFighter: {} });
});
check('long night records: XP per wave and boss, best per fighter, Vigil at dawn', () => {
  const p = P.newProfile(0);
  let r = P.recordWaves(p, { fighter: 'knight', won: false, time: 300, cleared: 7 }).report;
  assert.equal(r.xp, 20 * 6 + 90); assert.equal(p.waves.best, 7); assert.equal(p.waves.perFighter.knight, 7);
  assert.ok(!P.vestmentUnlocked(p, 'mage', 'vigil'));
  r = P.recordWaves(p, { fighter: 'mage', won: true, time: 1500, cleared: 20 }).report;
  assert.equal(r.xp, 16 * 20 + 4 * 90 + 400); assert.equal(p.waves.clears, 1); assert.equal(p.waves.bestTime, 1500);
  assert.ok(r.newVestments.some(v => v.id === 'vigil')); assert.ok(P.vestmentUnlocked(p, 'knight', 'vigil'));
  const back = P.normalize(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(back.waves, p.waves);
});
check('kits: two options per slot, the second unlocked by rank, choices validated and saved', () => {
  const p = P.newProfile(0);
  assert.equal(P.kitChoice(p, 'knight', 'E'), 0);
  assert.equal(P.setKit(p, 'knight', 'E', 1), false, 'rank II needed');
  assert.ok(P.setKit(p, 'knight', 'C', 0));
  p.fighters.knight.xp = P.RANKS[2].xp;
  assert.ok(P.setKit(p, 'knight', 'E', 1)); assert.equal(P.kitChoice(p, 'knight', 'E'), 1);
  assert.equal(P.setKit(p, 'knight', 'C', 1), false, 'rank III needed');
  p.fighters.knight.xp = 0; // a reset profile falls back to the first option
  assert.equal(P.kitChoice(p, 'knight', 'E'), 0);
  p.fighters.knight.xp = P.RANKS[3].xp;
  assert.ok(P.setKit(p, 'knight', 'C', 1));
  const back = P.normalize(JSON.parse(JSON.stringify({ ...p, kit: { ...p.kit, mage: { E: 7, X: 1, C: 1 } } })));
  assert.deepEqual(back.kit.knight, { E: 1, C: 1 }); assert.deepEqual(back.kit.mage, { C: 1 });
});
