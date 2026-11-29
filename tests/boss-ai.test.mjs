// Boss attack selection (boss-ai.js) against both real boss tables, replayed with a seeded RNG.
// Optional: node --experimental-vm-modules tests/boss-ai.test.mjs (no packages).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as THREE from '../vendor/three/build/three.module.js';
import { chooseAttack, bandOf } from '../src/boss-ai.js';

// Load boss.js for its WARDEN / WITCH tables (it imports three and the physics helper)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const context = vm.createContext({ console, TextDecoder, TextEncoder, ArrayBuffer, Uint8Array, Uint16Array, Uint32Array,
  Int8Array, Int16Array, Int32Array, Float32Array, Float64Array, DataView, URL, setTimeout, clearTimeout, performance });
const three = new vm.SyntheticModule(Object.keys(THREE), function () {
  for (const key of Object.keys(THREE)) this.setExport(key, THREE[key]);
}, { context });
const rapier = new vm.SyntheticModule(['default'], function () { this.setExport('default', {}); }, { context });
const modules = new Map();
async function link(specifier, parent) {
  if (specifier === 'three') return three;
  if (specifier.startsWith('three/addons/')) specifier = root + '/vendor/three/examples/jsm/' + specifier.slice('three/addons/'.length);
  if (specifier.startsWith('https://esm.sh/@dimforge/')) return rapier;
  const path = resolve(dirname(parent.identifier), specifier);
  if (modules.has(path)) return modules.get(path);
  const module = new vm.SourceTextModule(await readFile(path, 'utf8'), { context, identifier: path });
  modules.set(path, module);
  await module.link(link);
  return module;
}
const bossModule = await link('./src/boss.js', { identifier: root + '/test.js' });
await bossModule.evaluate();
const { WARDEN, WITCH, FROST, DUELIST, SHEPHERD, LAMPLIGHTER, HOURWARDEN, STARLESS } = bossModule.namespace;

function seeded(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
let checks = 0;
function check(name, test) { test(); checks++; console.log('PASS ' + name); }
const BOSSES = [WARDEN, WITCH, FROST, DUELIST, SHEPHERD, LAMPLIGHTER, HOURWARDEN, STARLESS];
const fresh = () => ({ last: null, used: {} });

check('every move each string can produce exists in that boss\'s move table', () => {
  for (const def of BOSSES) {
    for (const s of def.ai.strings) {
      const tokens = [...s.moves, ...(s.tail || []).map(t => t[0])];
      for (const token of tokens) for (const name of token.split('|')) assert.ok(def.moves[name], `${def.short} ${s.id}: ${name}`);
    }
  }
});

check('there is always an answer: every band in both phases has a string', () => {
  for (const def of BOSSES) {
    const { close, far } = def.ai.bands;
    const spots = [[close * 0.5, 0], [close * 0.5, 3], [(close + far) / 2, 0], [far * 2, 0]];
    for (const phase of [1, 2]) {
      for (const [dist, behind] of spots) {
        const pick = chooseAttack(def.ai, { dist, behind, phase, now: 0, rng: seeded(1), state: fresh() });
        assert.ok(pick && pick.moves.length, `${def.short} phase ${phase} at ${dist} m (${bandOf(dist, behind, def.ai.bands)})`);
      }
    }
  }
});

check('the same string never comes twice in a row', () => {
  for (const def of BOSSES) {
    const rng = seeded(7), state = fresh();
    let last = null;
    for (let i = 0; i < 3000; i++) {
      const pick = chooseAttack(def.ai, { dist: rng() * 20, behind: rng() * 3.1, phase: i < 1500 ? 1 : 2, now: i * 3, rng, state });
      if (!pick) continue;
      assert.notEqual(pick.id, last, `${def.short} repeated ${pick.id}`);
      last = pick.id;
    }
  }
});

check('the opening attack varies from fight to fight, and fits the distance', () => {
  for (const def of BOSSES) {
    const counts = {};
    for (let seed = 1; seed <= 2000; seed++) {
      // Fight start: the player spawns about 24 m away
      const pick = chooseAttack(def.ai, { dist: 24, behind: 0, phase: 1, now: 2, rng: seeded(seed), state: fresh() });
      counts[pick.id] = (counts[pick.id] || 0) + 1;
      const str = def.ai.strings.find(s => s.id === pick.id);
      assert.ok(str.w.far > 0, `${def.short} opened with ${pick.id}, which has no far weight`);
    }
    const shares = Object.values(counts).map(n => n / 2000);
    assert.ok(Object.keys(counts).length >= 3, `${def.short} has at least three openers: ${JSON.stringify(counts)}`);
    assert.ok(Math.max(...shares) < 0.5, `${def.short} no single opener dominates: ${JSON.stringify(counts)}`);
  }
});

check('standing at his back draws a turning attack', () => {
  const rng = seeded(3);
  let turning = 0;
  for (let i = 0; i < 1000; i++) {
    const pick = chooseAttack(WARDEN.ai, { dist: 2.5, behind: 2.8, phase: 1, now: i * 10, rng, state: fresh() });
    if (['whirl', 'turn'].includes(pick.id)) turning++;
  }
  assert.ok(turning > 850, `turning attacks ${turning}/1000`);
});

check('a flask in reach is answered with a punish string', () => {
  for (const def of BOSSES) {
    for (const dist of [3, 8, 14]) {
      const pick = chooseAttack(def.ai, { dist, behind: 0, phase: 1, now: 5, healing: true, rng: seeded(dist), state: fresh() });
      assert.ok(def.ai.punish.includes(pick.id), `${def.short} at ${dist} m punished with ${pick.id}`);
    }
  }
});

check('combos branch: the same string plays out at different lengths and with different hits', () => {
  const rng = seeded(11);
  const shapes = new Set();
  for (let i = 0; i < 400; i++) {
    const pick = chooseAttack(WARDEN.ai, { dist: 2, behind: 0, phase: 1, now: i * 30, rng, state: fresh() });
    if (pick.id === 'twin') shapes.add(pick.moves.join(','));
  }
  assert.ok(shapes.size >= 3, `twin strings seen: ${[...shapes].join(' / ')}`);
});

check('the geyser eruption keeps its long cooldown', () => {
  const rng = seeded(5), state = fresh();
  let soon = 0, beams = 0, lastBeam = -Infinity;
  for (let t = 0; t < 4000; t += 2.5) {
    const pick = chooseAttack(WARDEN.ai, { dist: 20, behind: 0, phase: 1, now: t, rng, state });
    if (pick?.id !== 'geysers') continue;
    beams++;
    if (t - lastBeam < 10) soon++;
    lastBeam = t;
  }
  assert.ok(beams > 10 && soon / beams < 0.1, `eruptions ${beams}, within 10 s of the last: ${soon}`);
});

check('Caelum: every guard has a counter move, and the riposte is a real move', () => {
  for (const [id, m] of Object.entries(DUELIST.moves)) {
    if (m.type !== 'guard') continue;
    assert.ok(DUELIST.moves[m.counter], `${id} counters with ${m.counter}`);
  }
  assert.ok(DUELIST.echo && DUELIST.echo.delay > 0.5 && DUELIST.echo.dmgMul < 1, 'the echo trails him and hits softer');
  assert.ok(DUELIST.ai.strings.some(s => s.moves.includes('guard')), 'he uses the guard');
});
console.log(`${checks} boss attack-selection checks passed.`);

check('every boss has a signature no other boss shares', () => {
  const types = b => new Set(Object.values(b.moves).map(m => m.type));
  const own = { warden: ['firewave', 'eruption'], witch: ['beam', 'runes', 'nova'], frost: ['breath', 'quake', 'rupture', 'impale', 'shatter'],
    duelist: ['guard'], shepherd: ['raise', 'pyre', 'hook', 'toll', 'harvest'], lamplighter: ['snuff', 'flare', 'wicks'], hourwarden: ['rewind', 'stasis', 'pendulum'], starless: ['singularity', 'orbit', 'horizon'] };
  for (const b of BOSSES) for (const t of own[b.key]) {
    assert.ok(types(b).has(t), `${b.key} has ${t}`);
    for (const o of BOSSES) if (o !== b) assert.ok(!types(o).has(t), `${t} is ${b.key}'s alone, not ${o.key}'s`);
  }
  for (const b of BOSSES) for (const st of b.ai.strings) for (const mv of st.moves.concat((st.tail || []).map(x => x[0])))
    for (const id of mv.split('|')) assert.ok(b.moves[id], `${b.key}/${st.id} uses a real move (${id})`);
});
