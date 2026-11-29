// Optional developer checks: node tests/combat-rules.test.mjs (no packages required).
import assert from 'node:assert/strict';
import { ActionBuffer, recoveryReady, meleeInArc } from '../src/combat-rules.js';

let checks = 0;
function check(name, run) { run(); checks++; console.log(`PASS ${name}`); }
check('blocked press expires instead of attacking much later', () => {
  const q = new ActionBuffer(); q.push('heavy', 10);
  assert.equal(q.take(10.1, () => false), false);
  let starts = 0;
  assert.equal(q.take(10.23, () => { starts++; return true; }), false);
  assert.equal(starts, 0);
});
check('late recovery press starts once, on the first permitted step', () => {
  const q = new ActionBuffer(); q.push('light', 1);
  assert.equal(q.take(1.05, () => false), false);
  assert.equal(q.take(1.1, kind => kind === 'light'), true);
  assert.equal(q.take(1.11, () => { throw Error('press repeated'); }), false);
});
check('latest intent replaces an earlier pending attack', () => {
  const q = new ActionBuffer(); q.push('light', 1); q.push('dodge', 1.05);
  assert.equal(q.take(1.1, kind => kind === 'dodge'), true);
});
check('pause and retry clear a pending press', () => {
  const q = new ActionBuffer(); q.push('heal', 1); q.clear();
  assert.equal(q.take(1.1, () => { throw Error('stale heal'); }), false);
});
const swing = { kind: 'light', t: 0.2, hitAt: 0.25, dur: 0.6 };
check('wind-up cannot be cancelled by dodge or another swing', () => {
  assert.equal(recoveryReady(swing, 'dodge'), false);
  assert.equal(recoveryReady(swing, 'attack'), false);
});
check('dodge opens before a follow-up in light recovery', () => {
  const a = { ...swing, t: 0.36 };
  assert.equal(recoveryReady(a, 'dodge'), true);
  assert.equal(recoveryReady(a, 'attack'), false);
  assert.equal(recoveryReady({ ...a, t: 0.4 }, 'attack'), true);
});
check('heavy recovery and roll charges keep their commitment', () => {
  assert.equal(recoveryReady({ kind: 'heavy', t: 0.65, hitAt: 0.4, dur: 1 }, 'dodge'), false);
  assert.equal(recoveryReady({ ...swing, t: 0.59, rollDir: {}, hitAt: Infinity }, 'dodge'), false);
  assert.equal(recoveryReady({ ...swing, t: 0.6, rollDir: {}, hitAt: Infinity }, 'dodge'), true);
});
check('late contact point stays committed even in a short clip', () => {
  assert.equal(recoveryReady({ ...swing, t: 0.5, hitAt: 0.48 }, 'dodge'), false);
});
check('forward melee includes capsule reach, excludes behind and excessive height', () => {
  assert.equal(meleeInArc(0, -3, 0, 0, -1, 2), true);
  assert.equal(meleeInArc(0, -3.4, 0, 0, -1, 2), false);
  assert.equal(meleeInArc(0, 1, 0, 0, -1, 2), false);
  assert.equal(meleeInArc(0, -1, 3.1, 0, -1, 2), false);
});
check('melee angle handles both sides and zero separation', () => {
  assert.equal(meleeInArc(1, -1, 0, 0, -1, 2), true);
  assert.equal(meleeInArc(-1, -1, 0, 0, -1, 2), true);
  assert.equal(meleeInArc(2, 0, 0, 0, -1, 2), false);
  assert.equal(meleeInArc(0, 0, 0, 0, -1, 2), true);
});
console.log(`${checks} combat rule checks passed.`);
