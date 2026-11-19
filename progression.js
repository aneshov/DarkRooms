// Progression: what a player keeps between fights.
//
// Skill is the progression in a boss game, so nothing here makes the fighter stronger. Players earn:
// - Mastery ranks per fighter (XP from meaningful attempts, mostly from victories), with titles and vestments.
// - Vows per boss: optional challenges (no flasks, no hits, a par time...) recorded once each.
// - Depths per boss: opt-in harder versions of the fight, unlocked one at a time by clearing the last.
// - Vestments: colour palettes for the fighter, earned from ranks, first victories and the hardest vows.
// Unlocks are derived from the profile (never stored separately), so they can't drift out of sync.
//
// Pure logic: no DOM, no three.js. Storage goes through an adapter so tests can use an in-memory one.

export const PROFILE_VERSION = 1;
export const SAVE_KEY = 'dark-rooms-profile';

export const FIGHTERS = ['knight', 'samurai', 'mage', 'necromancer', 'golem', 'fairy', 'shade', 'riftblade', 'shinobi', 'werewolf'];
export const BOSS_KEYS = ['warden', 'witch', 'frost', 'duelist', 'shepherd', 'lamplighter', 'hourwarden'];
export const BOSS_SHORT = { warden: 'Morgrath', witch: 'Vesperine', frost: 'Ymir', duelist: 'Caelum', shepherd: 'Vorhal', lamplighter: 'Ossian', hourwarden: 'Velmoor' };
// Par time for the Swift vow, seconds (about one twelfth of the boss's health)
export const PAR = { warden: 120, witch: 105, frost: 135, duelist: 110, shepherd: 130, lamplighter: 125, hourwarden: 130 };

// ---------- Depths: cumulative difficulty, unlocked per boss ----------
export const DEPTHS = [
  { n: 0, name: 'The First Dark', desc: 'The fight as it was meant.', hpMul: 1, dmgMul: 1, tempo: 1, rest: 1, phaseAt: 0.5, flasks: 0 },
  { n: 1, name: 'Dimmed', desc: 'The foe has 20% more health.', hpMul: 1.2, dmgMul: 1, tempo: 1, rest: 1, phaseAt: 0.5, flasks: 0 },
  { n: 2, name: 'Hungering', desc: 'His blows deal 15% more damage.', hpMul: 1.2, dmgMul: 1.15, tempo: 1, rest: 1, phaseAt: 0.5, flasks: 0 },
  { n: 3, name: 'Relentless', desc: 'He attacks 10% faster and rests less.', hpMul: 1.2, dmgMul: 1.15, tempo: 1.1, rest: 0.75, phaseAt: 0.5, flasks: 0 },
  { n: 4, name: 'Wrathful', desc: 'He enrages at 70% health.', hpMul: 1.2, dmgMul: 1.15, tempo: 1.1, rest: 0.75, phaseAt: 0.7, flasks: 0 },
  { n: 5, name: 'Forsaken', desc: 'You carry one flask fewer.', hpMul: 1.2, dmgMul: 1.15, tempo: 1.1, rest: 0.75, phaseAt: 0.7, flasks: -1 },
  { n: 6, name: 'The Dark Room', desc: 'All of it, and worse: +35% health, +30% damage, faster, enraged at 85%.', hpMul: 1.35, dmgMul: 1.3, tempo: 1.15, rest: 0.6, phaseAt: 0.85, flasks: -1 },
];
export const MAX_DEPTH = DEPTHS.length - 1;
// Roman numerals for depths, Gauntlet stages and the like (0..30; the seven-foe Gauntlet needs VII)
const toRoman = n => { let out = ''; for (const [v, r] of [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= v) { out += r; n -= v; } return out; };
export const ROMAN = ['0', ...Array.from({ length: 30 }, (_, i) => toRoman(i + 1))];

// ---------- Mastery ----------
export const RANKS = [
  { xp: 0, title: 'Unproven' },
  { xp: 100, title: 'Initiate' },
  { xp: 300, title: 'Sworn' },
  { xp: 600, title: 'Veteran' },
  { xp: 1000, title: 'Champion' },
  { xp: 1500, title: 'Ascendant' },
];
export function rankOf(xp) {
  let r = 0;
  while (r + 1 < RANKS.length && xp >= RANKS[r + 1].xp) r++;
  return r;
}
// Progress toward the next rank, 0..1 (1 at max rank)
export function rankProgress(xp) {
  const r = rankOf(xp);
  if (r >= RANKS.length - 1) return 1;
  return (xp - RANKS[r].xp) / (RANKS[r + 1].xp - RANKS[r].xp);
}

// ---------- Vows (per boss) ----------
export const VOWS = [
  { id: 'felled', name: 'Felled', desc: 'Defeat him.' },
  { id: 'unflasked', name: 'Unflasked', desc: 'Win without drinking a flask.' },
  { id: 'humble', name: 'Humble', desc: 'Win without your ultimate.' },
  { id: 'swift', name: 'Swift', desc: 'Win under the par time.' },
  { id: 'steadfast', name: 'Steadfast', desc: 'Take no hit after he enrages.' },
  { id: 'flawless', name: 'Flawless', desc: 'Win without taking a hit.' },
  { id: 'deep3', name: 'Descended', desc: 'Win at Depth III or deeper.' },
  { id: 'deep6', name: 'The Dark Room', desc: 'Win at Depth VI.' },
  { id: 'seven', name: 'Every Blade', desc: 'Defeat him with every fighter.' }, // id kept from when there were seven
];
const VOW_XP = 25;

// ---------- Vestments (fighter colour palettes) ----------
// mul multiplies the model's own colours; glow adds a faint uniform emissive.
// tone: a gradient map over the fighter's own shading (shadow, middle and highlight colours, sRGB) and how
// strongly it replaces the original (strongly coloured details such as eyes and gems keep theirs); rim: a soft
// edge light in the vestment's colour, its strength, and whether it breathes. See vestment-fx.js.
export const VESTMENTS = [
  { id: 'default', name: 'Original', how: 'Always yours.', mul: [1, 1, 1] },
  { id: 'midnight', name: 'Midnight', how: 'Reach mastery rank I with this fighter.', mul: [0.62, 0.68, 1.05],
    tone: [0x0a0c1e, 0x2e3a78, 0xa8b6f0, 0.72], rim: [0x4a5aff, 0.35] },
  { id: 'bone', name: 'Bleached Bone', how: 'Reach mastery rank III with this fighter.', mul: [1.22, 1.16, 1.02],
    tone: [0x4a4134, 0xa89e86, 0xfaf3e2, 0.82, 0.22], rim: [0xfff2d0, 0.25] },
  { id: 'gilded', name: 'Gilded', how: 'Reach mastery rank V with this fighter.', mul: [1.3, 1.02, 0.5],
    tone: [0x2e1804, 0xa8741a, 0xffe8a8, 0.85, 0.1], rim: [0xffb840, 0.55, 1] },
  { id: 'ember', name: 'Ashen Ember', how: 'Defeat Morgrath with any fighter.', mul: [1.15, 0.72, 0.55],
    tone: [0x160504, 0x6e2a14, 0xffa868, 0.7], rim: [0xff4a14, 0.6, 1] },
  { id: 'void', name: 'Hollow Void', how: 'Defeat Vesperine with any fighter.', mul: [0.82, 0.6, 1.15],
    tone: [0x0c0418, 0x4e2088, 0xdcb0ff, 0.74], rim: [0xa048ff, 0.55] },
  { id: 'rime', name: 'Rime', how: 'Defeat Ymir with any fighter.', mul: [0.75, 0.95, 1.22],
    tone: [0x081826, 0x3f82aa, 0xecfbff, 0.74, 0.1], rim: [0x8adcff, 0.5] },
  { id: 'eclipse', name: 'Eclipse', how: 'Defeat Caelum with any fighter.', mul: [0.5, 0.46, 0.78],
    tone: [0x06050e, 0x2c2656, 0xcac2ff, 0.8], rim: [0x9a8aff, 0.65] },
  { id: 'barrow', name: 'Barrow', how: 'Defeat Vorhal with any fighter.', mul: [0.7, 0.9, 0.62],
    tone: [0x0c1208, 0x4c5c34, 0xd4dcac, 0.72, 0.08], rim: [0x7aff5a, 0.45] },
  { id: 'lantern', name: 'Lanternlight', how: 'Defeat Ossian with any fighter.', mul: [1.1, 0.95, 0.7],
    tone: [0x120c06, 0x5e4420, 0xffe4a8, 0.72, 0.06], rim: [0xffc870, 0.5, 1] },
  { id: 'clockwork', name: 'Clockwork', how: 'Defeat Velmoor with any fighter.', mul: [0.9, 0.95, 1.05],
    tone: [0x0c1218, 0x5a5034, 0xd8f4ff, 0.74, 0.08], rim: [0x7ae8ff, 0.55, 1] },
  { id: 'moonsilver', name: 'Moonsilver', how: 'Conquer the Gauntlet.', mul: [1.08, 1.12, 1.25],
    tone: [0x181c2a, 0x8090ac, 0xf6f9ff, 0.85, 0.16], rim: [0xd0dcff, 0.6, 1] },
  { id: 'starfall', name: 'Starfall', how: 'Reach the eighth round of the Endless Descent.', mul: [0.7, 0.72, 1.1],
    tone: [0x070818, 0x343a7c, 0xfff2c4, 0.8, 0.12], rim: [0xffe08a, 0.6, 1] },
  { id: 'vigil', name: 'Vigil', how: 'Survive all twenty waves of the Long Night.', mul: [1.05, 0.85, 0.85],
    tone: [0x140c16, 0x7a4a5a, 0xffe2c4, 0.78, 0.1], rim: [0xffb890, 0.6, 1] },
  { id: 'spectral', name: 'Spectral', how: 'Complete a Flawless vow.', mul: [0.62, 1.0, 0.98],
    tone: [0x031614, 0x1c8478, 0xd0fff6, 0.8], rim: [0x48ffda, 0.9, 1] },
  { id: 'abyssal', name: 'Abyssal', how: 'Win at Depth VI.', mul: [0.34, 0.3, 0.48],
    tone: [0x030106, 0x200c34, 0x8a56b4, 0.86], rim: [0xc040ff, 0.85, 1] },
];
// How a vestment shows in the wardrobe: its three tones as a CSS gradient (Original: the model's own greys)
const hex = n => '#' + n.toString(16).padStart(6, '0');
export const vestmentSwatch = v => {
  const [d, m, l] = v.tone || [0x2a2a34, 0x7a7a88, 0xd8d8e0];
  return `linear-gradient(135deg, ${hex(l)} 0%, ${hex(m)} 45%, ${hex(d)} 100%)`;
};
export const vestmentRim = v => (v.rim ? hex(v.rim[0]) : null);
const RANK_VESTMENT = { midnight: 1, bone: 3, gilded: 5 };
const BOSS_VESTMENT = { ember: 'warden', void: 'witch', rime: 'frost', eclipse: 'duelist', barrow: 'shepherd', lantern: 'lamplighter', clockwork: 'hourwarden' };

export function vestmentUnlocked(profile, fighter, id) {
  if (id === 'default') return true;
  if (id in RANK_VESTMENT) return rankOf(profile.fighters[fighter]?.xp || 0) >= RANK_VESTMENT[id];
  if (id in BOSS_VESTMENT) return !!profile.bosses[BOSS_VESTMENT[id]]?.vows.felled;
  if (id === 'moonsilver') return (profile.gauntlet?.clears || 0) > 0;
  if (id === 'vigil') return (profile.waves?.clears || 0) > 0;
  if (id === 'starfall') return (profile.endless?.best || 0) >= ENDLESS_STARFALL;
  if (id === 'spectral') return BOSS_KEYS.some(b => profile.bosses[b]?.vows.flawless);
  if (id === 'abyssal') return BOSS_KEYS.some(b => profile.bosses[b]?.vows.deep6);
  return false;
}
export function unlockedVestments(profile, fighter) {
  return VESTMENTS.filter(v => vestmentUnlocked(profile, fighter, v.id));
}
export function equippedVestment(profile, fighter) {
  const id = profile.equipped[fighter];
  return VESTMENTS.find(v => v.id === id && vestmentUnlocked(profile, fighter, id)) || VESTMENTS[0];
}

// ---------- Kits: a small skill tree per fighter ----------
// Two slots, E and C, each with two abilities to choose between; the second of each unlocks with mastery rank.
export const KIT_SLOTS = ['E', 'C'];
export const KIT_UNLOCK = { E: [0, 2], C: [0, 3] }; // the mastery rank each option needs
export function kitUnlocked(profile, fighter, slot, i) {
  return rankOf(profile.fighters[fighter]?.xp || 0) >= (KIT_UNLOCK[slot]?.[i] ?? Infinity);
}
/** The chosen option for a slot (0 or 1), falling back to 0 if the choice is not unlocked (any more) */
export function kitChoice(profile, fighter, slot) {
  const i = profile.kit?.[fighter]?.[slot] ?? 0;
  return kitUnlocked(profile, fighter, slot, i) ? i : 0;
}
export function setKit(profile, fighter, slot, i) {
  if (!KIT_SLOTS.includes(slot) || !kitUnlocked(profile, fighter, slot, i)) return false;
  (profile.kit[fighter] ||= {})[slot] = i;
  return true;
}

// ---------- Profile ----------
export function newProfile(now = Date.now()) {
  const p = {
    v: PROFILE_VERSION,
    id: Math.random().toString(36).slice(2, 10) + now.toString(36),
    created: now,
    updated: now,
    rev: 0,
    fighters: {},
    bosses: {},
    equipped: {},
    settings: { music: 1, sfx: 1, sens: 1, invertY: false },
  };
  return normalize(p);
}

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);

// Fill in anything missing and clamp everything into range (old saves, hand edits, partial imports)
export function normalize(p) {
  p.fighters ||= {};
  p.bosses ||= {};
  p.equipped ||= {};
  p.kit = p.kit && typeof p.kit === 'object' ? p.kit : {};
  for (const [f, k] of Object.entries(p.kit)) {
    if (!k || typeof k !== 'object') { delete p.kit[f]; continue; }
    for (const slot of Object.keys(k)) if (!KIT_SLOTS.includes(slot) || ![0, 1].includes(k[slot])) delete k[slot];
  }
  p.lastDepth = p.lastDepth && typeof p.lastDepth === 'object' ? p.lastDepth : {};
  p.howtoSeen = !!p.howtoSeen;
  const g = (p.gauntlet = p.gauntlet && typeof p.gauntlet === 'object' ? p.gauntlet : {});
  g.clears = Math.max(0, Math.floor(num(g.clears)));
  g.runs = Math.max(0, Math.floor(num(g.runs)));
  g.best = Number.isFinite(g.best) && g.best > 0 ? g.best : null;
  g.reach = Math.min(BOSS_KEYS.length, Math.max(0, Math.floor(num(g.reach))));
  // The Long Night: { runs, best (waves cleared in one run), clears, bestTime, perFighter: { key: best } }
  const w = (p.waves = p.waves && typeof p.waves === 'object' ? p.waves : {});
  w.runs = Math.max(0, Math.floor(num(w.runs)));
  w.best = Math.min(20, Math.max(0, Math.floor(num(w.best))));
  w.clears = Math.max(0, Math.floor(num(w.clears)));
  w.bestTime = Number.isFinite(w.bestTime) && w.bestTime > 0 ? w.bestTime : null;
  w.perFighter = w.perFighter && typeof w.perFighter === 'object' ? w.perFighter : {};
  for (const [k, v] of Object.entries(w.perFighter)) { const n = Math.min(20, Math.max(0, Math.floor(num(v)))); if (n) w.perFighter[k] = n; else delete w.perFighter[k]; }
  // Endless Descent: { runs, best (foes felled in one run), bestFighter, perFighter: { key: best } }
  const e = (p.endless = p.endless && typeof p.endless === 'object' ? p.endless : {});
  e.runs = Math.max(0, Math.floor(num(e.runs)));
  e.best = Math.max(0, Math.floor(num(e.best)));
  e.bestFighter = typeof e.bestFighter === 'string' ? e.bestFighter : null;
  e.perFighter = e.perFighter && typeof e.perFighter === 'object' ? e.perFighter : {};
  for (const [k, v] of Object.entries(e.perFighter)) { const n = Math.max(0, Math.floor(num(v))); if (n) e.perFighter[k] = n; else delete e.perFighter[k]; }
  for (const b of BOSS_KEYS) p.lastDepth[b] = Math.min(MAX_DEPTH, Math.max(0, Math.floor(num(p.lastDepth[b]))));
  // Daily Trials: { days: { 'YYYY-MM-DD': { tries, won, best, fighter } }, streak, bestStreak, lastWon, clears }
  const t = (p.trials = p.trials && typeof p.trials === 'object' ? p.trials : {});
  t.days = t.days && typeof t.days === 'object' ? t.days : {};
  for (const [k, d] of Object.entries(t.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !d || typeof d !== 'object') { delete t.days[k]; continue; }
    d.tries = Math.max(0, Math.floor(num(d.tries)));
    d.won = !!d.won;
    d.best = Number.isFinite(d.best) && d.best > 0 ? d.best : null;
    d.fighter = FIGHTERS.includes(d.fighter) ? d.fighter : null;
  }
  const keys = Object.keys(t.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete t.days[k]; // keep two months
  t.streak = Math.max(0, Math.floor(num(t.streak)));
  t.bestStreak = Math.max(t.streak, Math.floor(num(t.bestStreak)));
  t.clears = Math.max(0, Math.floor(num(t.clears)));
  t.lastWon = typeof t.lastWon === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.lastWon) ? t.lastWon : null;
  p.settings = { music: 1, sfx: 1, sens: 1, invertY: false, ...(p.settings || {}) };
  for (const f of FIGHTERS) {
    const s = (p.fighters[f] ||= {});
    s.xp = Math.max(0, Math.floor(num(s.xp)));
    s.wins = Math.max(0, Math.floor(num(s.wins)));
    s.losses = Math.max(0, Math.floor(num(s.losses)));
  }
  for (const b of BOSS_KEYS) {
    const s = (p.bosses[b] ||= {});
    s.depth = Math.min(MAX_DEPTH, Math.max(-1, Math.floor(num(s.depth, -1)))); // deepest cleared
    s.wins = Math.max(0, Math.floor(num(s.wins)));
    s.deaths = Math.max(0, Math.floor(num(s.deaths)));
    s.bestTime = Number.isFinite(s.bestTime) && s.bestTime > 0 ? s.bestTime : null;
    s.bestDmg = Math.min(1, Math.max(0, num(s.bestDmg)));
    s.vows = s.vows && typeof s.vows === 'object' ? s.vows : {};
    for (const k of Object.keys(s.vows)) if (!VOWS.some(v => v.id === k)) delete s.vows[k];
    s.beatenWith = s.beatenWith && typeof s.beatenWith === 'object' ? s.beatenWith : {};
    for (const k of Object.keys(s.beatenWith)) if (!FIGHTERS.includes(k)) delete s.beatenWith[k];
  }
  const st = p.settings;
  st.music = Math.min(1, Math.max(0, num(st.music, 1)));
  st.sfx = Math.min(1, Math.max(0, num(st.sfx, 1)));
  st.sens = Math.min(3, Math.max(0.25, num(st.sens, 1)));
  st.invertY = !!st.invertY;
  return p;
}

export function validate(p) {
  if (!p || typeof p !== 'object') return 'not a save file';
  if (!Number.isInteger(p.v)) return 'missing version';
  if (p.v > PROFILE_VERSION) return 'made by a newer version of the game';
  if (typeof p.fighters !== 'object' || typeof p.bosses !== 'object') return 'damaged save data';
  return null;
}

// Older profile versions upgrade here, one step at a time
export function migrate(p) {
  return normalize(p);
}

// ---------- Storage ----------
// adapter: { get(key) -> string|null, set(key, string) } ; both may throw (private mode, quota, blocked)
export function memoryStorage() {
  const m = new Map();
  return { get: k => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, v) };
}
export function browserStorage() {
  return {
    get: k => window.localStorage.getItem(k),
    set: (k, v) => window.localStorage.setItem(k, v),
  };
}

function parse(text) {
  try {
    const p = JSON.parse(text);
    return validate(p) ? null : migrate(p);
  } catch (_) {
    return null;
  }
}

// Returns { profile, source: 'saved' | 'backup' | 'new', error }
export function loadProfile(storage) {
  let main = null, bak = null, error = null;
  try { main = storage.get(SAVE_KEY); bak = storage.get(SAVE_KEY + '.bak'); } catch (e) { error = 'storage unavailable'; }
  const p = main && parse(main);
  if (p) return { profile: p, source: 'saved', error };
  const b = bak && parse(bak);
  if (b) return { profile: b, source: 'backup', error: main ? 'save was damaged; restored the backup' : error };
  return { profile: newProfile(), source: 'new', error: main ? 'save was damaged and has been replaced' : error };
}

// Keeps the previous save as a backup. Returns null on success, or an error message.
export function saveProfile(storage, profile, now = Date.now()) {
  profile.updated = now;
  profile.rev = (profile.rev || 0) + 1;
  try {
    const prev = storage.get(SAVE_KEY);
    if (prev) storage.set(SAVE_KEY + '.bak', prev);
    storage.set(SAVE_KEY, JSON.stringify(profile));
    return null;
  } catch (e) {
    return 'progress could not be saved (storage is full or blocked)';
  }
}

export function exportProfile(profile) {
  return JSON.stringify({ game: 'dark-rooms', ...profile }, null, 1);
}
// Returns { profile } or { error }
export function importProfile(text) {
  let p;
  try { p = JSON.parse(text); } catch (_) { return { error: 'not a save file' }; }
  if (p && p.game && p.game !== 'dark-rooms') return { error: 'a save from another game' };
  const err = validate(p);
  if (err) return { error: err };
  delete p.game;
  return { profile: migrate(p) };
}

// ---------- Recording a fight ----------
// result: { fighter, boss, depth, won, time (s), dmgFrac (0..1 of the boss's health dealt),
//           hits, hitsAfterEnrage, flasks (drunk), ult (bool: used) }
// Returns a report for the results card. Mutates and returns the profile.
export function recordFight(profile, r) {
  const f = profile.fighters[r.fighter];
  const b = profile.bosses[r.boss];
  if (!f || !b) return { profile, report: null };
  const depth = Math.min(MAX_DEPTH, Math.max(0, r.depth | 0));
  const xpBefore = f.xp;
  const unlockedBefore = new Set(FIGHTERS.flatMap(fk => unlockedVestments(profile, fk).map(v => fk + ':' + v.id)));
  const report = {
    won: !!r.won, fighter: r.fighter, boss: r.boss, depth, time: r.time, dmgFrac: r.dmgFrac,
    xp: 0, xpBefore, xpAfter: xpBefore, rankBefore: rankOf(xpBefore), rankAfter: rankOf(xpBefore),
    newVows: [], newVestments: [], newDepth: null, bestTime: false, bestDmg: false, firstWin: false,
  };
  let xp = 0;
  if (r.won) {
    xp += 100 + 30 * depth;
    f.wins++;
    b.wins++;
    if (!b.beatenWith[r.fighter]) { b.beatenWith[r.fighter] = true; report.firstWin = true; xp += 60; }
    if (b.bestTime === null || r.time < b.bestTime) { report.bestTime = b.bestTime !== null; b.bestTime = r.time; }
    if (depth > b.depth) {
      b.depth = depth;
      if (depth < MAX_DEPTH) report.newDepth = depth + 1;
    }
    const earned = {
      felled: true,
      unflasked: r.flasks === 0,
      humble: !r.ult,
      swift: r.time <= PAR[r.boss],
      steadfast: r.hitsAfterEnrage === 0,
      flawless: r.hits === 0,
      deep3: depth >= 3,
      deep6: depth >= 6,
      seven: FIGHTERS.every(k => b.beatenWith[k]),
    };
    for (const v of VOWS) {
      if (earned[v.id] && !b.vows[v.id]) {
        b.vows[v.id] = true;
        report.newVows.push(v);
        xp += VOW_XP;
      }
    }
    b.bestDmg = 1;
  } else {
    f.losses++;
    b.deaths++;
    // A real attempt earns a little: nothing for walking in and dying, up to 60 for nearly winning
    const frac = Math.min(1, Math.max(0, r.dmgFrac || 0));
    if (frac >= 0.1) xp += Math.round(60 * frac);
    if (frac > b.bestDmg) { report.bestDmg = b.bestDmg > 0; b.bestDmg = frac; }
  }
  f.xp += xp;
  report.xp = xp;
  report.xpAfter = f.xp;
  report.rankAfter = rankOf(f.xp);
  for (const fk of FIGHTERS) {
    for (const v of unlockedVestments(profile, fk)) {
      if (unlockedBefore.has(fk + ':' + v.id)) continue;
      // A global vestment unlocks for every fighter at once: report it once
      if (!report.newVestments.some(x => x.id === v.id)) report.newVestments.push(v);
    }
  }
  report.next = nextGoal(profile, r.fighter, r.boss, r.won, depth);
  return { profile, report };
}

// ---------- The Gauntlet: every boss back to back ----------
export const GAUNTLET_ORDER = ['warden', 'witch', 'frost', 'shepherd', 'lamplighter', 'hourwarden', 'duelist'];
// result: { fighter, won, time (s, whole run), felled (bosses beaten this run) }
export function recordGauntlet(profile, r) {
  const f = profile.fighters[r.fighter];
  const g = profile.gauntlet;
  if (!f) return { profile, report: null };
  const xpBefore = f.xp;
  const unlockedBefore = new Set(unlockedVestments(profile, r.fighter).map(v => v.id));
  const felled = Math.min(GAUNTLET_ORDER.length, Math.max(0, r.felled | 0));
  const report = { gauntlet: true, won: !!r.won, fighter: r.fighter, time: r.time, felled,
    xpBefore, rankBefore: rankOf(xpBefore), bestTime: false, bestReach: false, newVestments: [], newVows: [], firstWin: false, newDepth: null };
  g.runs++;
  let xp = 60 * felled;
  if (r.won) {
    xp += 200 + (g.clears ? 0 : 150);
    g.clears++;
    f.wins++;
    if (g.best === null || r.time < g.best) { report.bestTime = g.best !== null; g.best = r.time; }
  } else {
    f.losses++;
  }
  if (felled > g.reach) { report.bestReach = g.reach > 0; g.reach = felled; }
  f.xp += xp;
  Object.assign(report, { xp, xpAfter: f.xp, rankAfter: rankOf(f.xp) });
  for (const v of unlockedVestments(profile, r.fighter)) if (!unlockedBefore.has(v.id)) report.newVestments.push(v);
  report.next = r.won
    ? (g.clears === 1 ? 'The Gauntlet is yours. Now do it faster.' : `Beat your best time: ${formatTime(g.best)}.`)
    : `Reach ${BOSS_SHORT[GAUNTLET_ORDER[Math.min(felled + 1, GAUNTLET_ORDER.length - 1)]]}: you fell to ${BOSS_SHORT[GAUNTLET_ORDER[felled]]}.`;
  return { profile, report };
}

// ---------- Endless Descent: random foes, each round a depth deeper, a boon between rounds ----------
export const ENDLESS_STARFALL = 7; // foes felled in one run that unlock the Starfall vestment
/** The depth a round is fought at (round 1 = Depth 0), and the extra health past the deepest depth */
export const endlessDepth = round => Math.min(MAX_DEPTH, Math.max(0, round - 1));
export const endlessHpMul = round => 1 + 0.12 * Math.max(0, round - 1 - MAX_DEPTH);
/** The next foe: any boss but the one just fought (rng: () => [0, 1)) */
export function endlessNext(prev, rng = Math.random) {
  const pool = BOSS_KEYS.filter(k => k !== prev);
  return pool[Math.floor(rng() * pool.length) % pool.length];
}
// Boons last one run. max: how many times each can be taken
export const BOONS = [
  { id: 'edge', name: 'Whetted Edge', desc: '+12% damage.', max: 3 },
  { id: 'ward', name: 'Ironhide', desc: 'Take 12% less damage.', max: 3 },
  { id: 'flask', name: 'Deep Flask', desc: '+1 flask each round.', max: 2 },
  { id: 'leech', name: 'Bloodletting', desc: 'Blows heal 4% of the damage they deal.', max: 2 },
  { id: 'wind', name: 'Second Wind', desc: 'Stamina returns 25% faster.', max: 2 },
  { id: 'spark', name: 'Kindling', desc: 'The ultimate charges 30% faster.', max: 2 },
  { id: 'stride', name: 'Quickstep', desc: 'Move 8% faster.', max: 2 },
  { id: 'mend', name: 'Mending', desc: 'Close every wound now, and heal fully between rounds.', max: 1 },
];
/** Three different boons the run can still take (have: { id: count }) */
export function rollBoons(have = {}, rng = Math.random, n = 3) {
  const pool = BOONS.filter(b => (have[b.id] || 0) < b.max);
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(rng() * pool.length) % pool.length, 1)[0]);
  return out;
}
// result: { fighter, felled (foes beaten this run), time (s) }
export function recordEndless(profile, r) {
  const f = profile.fighters[r.fighter];
  const e = profile.endless;
  if (!f) return { profile, report: null };
  const xpBefore = f.xp;
  const unlockedBefore = new Set(unlockedVestments(profile, r.fighter).map(v => v.id));
  const felled = Math.max(0, r.felled | 0);
  const report = { endless: true, won: false, fighter: r.fighter, time: r.time, felled,
    xpBefore, rankBefore: rankOf(xpBefore), bestReach: false, bestFighterReach: false, newVestments: [], newVows: [], firstWin: false, newDepth: null };
  e.runs++;
  // Deeper foes pay more: 50 for the first, +15 for each round after
  let xp = 0;
  for (let i = 0; i < felled; i++) xp += 50 + 15 * i;
  if (felled > e.best) { report.bestReach = e.best > 0; e.best = felled; e.bestFighter = r.fighter; }
  if (felled > (e.perFighter[r.fighter] || 0)) { report.bestFighterReach = !!e.perFighter[r.fighter]; e.perFighter[r.fighter] = felled; }
  if (felled) f.wins++; else f.losses++;
  f.xp += xp;
  Object.assign(report, { xp, xpAfter: f.xp, rankAfter: rankOf(f.xp), best: e.best });
  for (const v of unlockedVestments(profile, r.fighter)) if (!unlockedBefore.has(v.id)) report.newVestments.push(v);
  report.next = e.best < ENDLESS_STARFALL
    ? `Fell ${ENDLESS_STARFALL} foes in one descent to earn Starfall (best: ${e.best}).`
    : `Beat your deepest descent: ${e.best} foes.`;
  return { profile, report };
}

// ---------- The Long Night: twenty waves, a boss every fifth ----------
// result: { fighter, won, time (s), cleared (waves beaten, 0..20) }
export function recordWaves(profile, r) {
  const f = profile.fighters[r.fighter];
  const w = profile.waves;
  if (!f) return { profile, report: null };
  const xpBefore = f.xp;
  const unlockedBefore = new Set(unlockedVestments(profile, r.fighter).map(v => v.id));
  const cleared = Math.min(20, Math.max(0, r.cleared | 0));
  const report = { waves: true, won: !!r.won, fighter: r.fighter, time: r.time, cleared,
    xpBefore, rankBefore: rankOf(xpBefore), bestTime: false, bestReach: false, newVestments: [], newVows: [], firstWin: false, newDepth: null };
  w.runs++;
  // 20 XP a horde wave, 90 a boss wave, and the first dawn is worth more
  let xp = 0;
  for (let i = 1; i <= cleared; i++) xp += i % 5 === 0 ? 90 : 20;
  if (r.won) {
    xp += w.clears ? 150 : 400;
    w.clears++;
    f.wins++;
    if (w.bestTime === null || r.time < w.bestTime) { report.bestTime = w.bestTime !== null; w.bestTime = r.time; }
  } else f.losses++;
  if (cleared > w.best) { report.bestReach = w.best > 0; w.best = cleared; }
  if (cleared > (w.perFighter[r.fighter] || 0)) w.perFighter[r.fighter] = cleared;
  f.xp += xp;
  Object.assign(report, { xp, xpAfter: f.xp, rankAfter: rankOf(f.xp) });
  for (const v of unlockedVestments(profile, r.fighter)) if (!unlockedBefore.has(v.id)) report.newVestments.push(v);
  const nextBoss = ['Morgrath', 'Vesperine', 'Ymir', 'Caelum'][Math.min(3, Math.floor(cleared / 5))];
  report.next = r.won
    ? (w.clears === 1 ? 'Dawn came. Now reach it faster.' : `Beat your best time to dawn: ${formatTime(w.bestTime)}.`)
    : cleared % 5 === 4 ? `Fell ${nextBoss} on wave ${cleared + 1}.` : `Reach wave ${Math.min(20, (Math.floor(cleared / 5) + 1) * 5)} and face ${nextBoss}.`;
  return { profile, report };
}

// One concrete thing to aim for next
export function nextGoal(profile, fighter, boss, won, depth = 0) {
  const b = profile.bosses[boss];
  const name = BOSS_SHORT[boss];
  if (!b.vows.felled) {
    return b.bestDmg > 0 ? `Break ${name}: your best is ${Math.round(b.bestDmg * 100)}% of his health.` : `Defeat ${name}.`;
  }
  if (!won && depth > b.depth) return `Clear Depth ${ROMAN[depth]} against ${name}. Watch the wind-ups; roll through, not away.`;
  if (won && b.depth < MAX_DEPTH) return `Descend: Depth ${ROMAN[b.depth + 1]} awaits against ${name}.`;
  const unbeaten = BOSS_KEYS.find(k => !profile.bosses[k].vows.felled);
  if (unbeaten) return `${BOSS_SHORT[unbeaten]} has never fallen.`;
  const order = ['unflasked', 'humble', 'swift', 'deep3', 'steadfast', 'seven', 'flawless', 'deep6'];
  const vow = order.map(id => VOWS.find(v => v.id === id)).find(v => !b.vows[v.id]);
  if (vow) return `Vow: ${vow.name} against ${name} — ${vow.desc}`;
  const f = profile.fighters[fighter];
  const r = rankOf(f.xp);
  if (r < RANKS.length - 1) return `Reach ${RANKS[r + 1].title} (${RANKS[r + 1].xp - f.xp} XP to go).`;
  return 'Every vow kept. Try another fighter.';
}

// Deepest depth the player may choose against a boss (one past the deepest cleared)
export function maxDepthFor(profile, boss) {
  return Math.min(MAX_DEPTH, profile.bosses[boss].depth + 1);
}

export function vowCount(profile, boss) {
  return VOWS.filter(v => profile.bosses[boss].vows[v.id]).length;
}

export function formatTime(s) {
  if (!Number.isFinite(s)) return '--:--';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}


// ---------- Daily Trial ----------
// One seeded challenge per calendar day, the same for every player: a foe, a depth and two mutators that bend
// the rules. Pure: main.js applies the mutators. Records: tries, best time, the fighter who won, a win streak.
export const MUTATORS = [
  { id: 'glass', name: 'Glass Cannon', desc: 'You deal 50% more damage and take 50% more.' },
  { id: 'haste', name: 'Haste', desc: 'The foe fights 20% faster; so do you.' },
  { id: 'drought', name: 'Drought', desc: 'No flasks. Every blow you land heals a little.' },
  { id: 'storm', name: 'Storm', desc: 'Lightning strikes where you stand every few seconds. Keep moving.' },
  { id: 'iron', name: 'Iron Foe', desc: 'The foe has 30% more health and is harder to stagger.' },
  { id: 'frail', name: 'Frail', desc: 'Your stamina recovers 35% slower.' },
  { id: 'vampire', name: 'Bloodthirst', desc: 'The foe heals for half of the damage he deals.' },
  { id: 'momentum', name: 'Momentum', desc: 'Each hit you land in a row adds 6% damage, up to 60%. Taking a hit resets it.' },
];
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function seeded(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
export function dailyTrial(key = dateKey()) {
  const rng = seeded('dark-rooms-trial:' + key);
  const boss = BOSS_KEYS[Math.floor(rng() * BOSS_KEYS.length)];
  const depth = 1 + Math.floor(rng() * 3); // Depth I to III
  const pool = MUTATORS.slice();
  const mutators = [];
  while (mutators.length < 2) mutators.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return { key, boss, depth, mutators };
}
const dayBefore = key => { const d = new Date(key + 'T12:00:00'); d.setDate(d.getDate() - 1); return dateKey(d); };
// result: { fighter, won, time, dealt (0..1 of his health) } for today's trial
export function recordTrial(profile, trial, r) {
  const t = profile.trials, f = profile.fighters[r.fighter];
  const day = (t.days[trial.key] ||= { tries: 0, won: false, best: null, fighter: null });
  const report = { trial: true, won: !!r.won, fighter: r.fighter, time: r.time, dealt: r.dealt, firstClear: false, bestTime: false,
    xpBefore: f?.xp || 0, rankBefore: rankOf(f?.xp || 0), newVestments: [], newVows: [], firstWin: false, newDepth: null, streak: t.streak };
  day.tries++;
  let xp = 0;
  if (r.won) {
    if (!day.won) {
      report.firstClear = true;
      day.won = true;
      day.fighter = r.fighter;
      t.clears++;
      t.streak = t.lastWon === dayBefore(trial.key) ? t.streak + 1 : 1;
      t.lastWon = trial.key;
      t.bestStreak = Math.max(t.bestStreak, t.streak);
      xp = 150 + 25 * Math.min(10, t.streak - 1); // a streak pays more, up to +250
    }
    if (day.best === null || r.time < day.best) { report.bestTime = day.best !== null; day.best = r.time; }
    if (f) f.wins++;
  } else if (f) f.losses++;
  if (f) f.xp += xp;
  Object.assign(report, { xp, xpAfter: f?.xp || 0, rankAfter: rankOf(f?.xp || 0), streak: t.streak });
  report.next = r.won
    ? (report.firstClear ? `Trial cleared. Streak: ${t.streak} ${t.streak === 1 ? 'day' : 'days'}. A new trial opens tomorrow.` : `Beat your best time today: ${formatTime(day.best)}.`)
    : `You dealt ${Math.round((r.dealt || 0) * 100)}% of his health. The trial is open all day.`;
  return { profile, report };
}
