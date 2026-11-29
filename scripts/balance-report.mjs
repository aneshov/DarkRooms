// Optional development tool: node scripts/balance-report.mjs (standard library only).
// Theoretical comparison, not a claim about real fight duration or win rate.
import { readFile } from 'node:fs/promises';
import { CLASSES } from '../src/classes.js';
import { STAMINA } from '../src/combat-resources.js';

async function durations(file) {
  const bytes = await readFile(new URL('../' + file, import.meta.url));
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  return Object.fromEntries((gltf.animations || []).map(a => [a.name,
    Math.max(...a.samplers.map(s => gltf.accessors[s.input].max?.[0] || 0))]));
}
function time(c, a, clips, name) {
  if (a.roll) return a.roll.tuck + a.roll.time + a.roll.unroll;
  const clip = clips[name] || clips[name + '_L'];
  const dur = Math.max(a.minDuration || 0, Math.max(0.45, Math.min(1.4, (clip || 0.7) * 0.85)) / (c.atkSpeed || 1));
  // Earliest legal follow-up. Heavy lunges commit through landing.
  return a.lunge && a === c.heavy ? dur : Math.max(dur * (a === c.heavy ? 0.88 : 0.78), dur * 0.45 + 0.08);
}
console.log('| Fighter | Effective HP | Stamina | Roll cost / vulnerable time | Light damage / cost | Lights keeping one roll | Ideal light DPS incl. rest |');
console.log('|---|---:|---:|---|---|---:|---:|');
for (const c of Object.values(CLASSES)) {
  const clips = await durations(c.animSource);
  const a = c.light, damage = a.dmg * (a.projectile?.count || 1);
  const seconds = a.clips.reduce((s, name) => s + time(c, a, clips, name), 0) / a.clips.length;
  const dps = damage / (seconds + a.cost / STAMINA.regen);
  console.log(`| ${c.name} | ${(c.hp / (1 - (c.armor || 0))).toFixed(0)} | ${c.stamina} | ${c.dodge.cost} / ${(c.dodge.time - c.dodge.iframes).toFixed(2)}s | ${damage} / ${a.cost} | ${Math.floor((c.stamina - c.dodge.cost) / a.cost)} | ${dps.toFixed(1)} |`);
}
console.log('\nDPS assumes every light attack lands, pays its full stamina cost and replenishes that cost in separate rest. It does not model overlap with late swing recovery. It excludes recovery delay, dodging, boss movement, heavy attacks, criticals, healing, summons and ultimates. These are analytical estimates, not measured combat results.');
