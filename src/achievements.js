// Achievements: the list, the counters kept in the profile, and the rules that award them.
// Pure logic (no DOM, no three.js) so tests can drive it; main.js feeds it events and shows the pop-up.
//
// "All four bosses" means the four bosses of one Long Night (its four acts each end in a boss).
// "A run" is a Long Night or a Gauntlet, start to finish.

export const ACHIEVEMENTS = [
  { id: 'untouchable', name: 'Untouchable', desc: 'Complete 5 consecutive waves without taking damage.' },
  { id: 'untouchable2', name: 'Untouchable II', desc: 'Complete 15 consecutive waves without taking damage.' },
  { id: 'untouchable3', name: 'Untouchable III', desc: 'Complete an entire run without taking damage.' },
  { id: 'executioner', name: 'Executioner', desc: 'Kill 100 enemies.', goal: 100, stat: 'kills' },
  { id: 'genocide', name: 'Genocide', desc: 'Kill 1000 enemies.', goal: 1000, stat: 'kills' },
  { id: 'perfect', name: 'Perfect Timing', desc: 'Perform 50 perfect dodges.', goal: 50, stat: 'perfect' },
  { id: 'closecall', name: 'Close Call', desc: 'Survive with less than 5% HP.' },
  { id: 'bossnohit', name: 'Untouchable Boss', desc: 'Defeat a boss without taking damage.' },
  { id: 'flawlessvictory', name: 'Flawless Victory', desc: 'Defeat all four bosses of a Long Night without taking damage from them.' },
  { id: 'laststand', name: 'Last Stand', desc: 'Defeat a boss while below 10% HP.' },
  { id: 'firstblood', name: 'First Blood', desc: 'Defeat your first boss.' },
  { id: 'bossslayer', name: 'Boss Slayer', desc: 'Defeat all four bosses of a Long Night.' },
  { id: 'nomercy', name: 'No Mercy', desc: 'Defeat a boss without using a flask.' },
  { id: 'flawless', name: 'Flawless', desc: 'Defeat all four bosses of a Long Night without using a flask.' },
  { id: 'collector', name: 'Boss Collector', desc: 'Defeat every boss at least 10 times.', goal: 10 },
  // Hidden: shown as ??? until earned
  { id: 'trying', name: 'Are You Even Trying?', desc: 'Die within the first 10 seconds.', hidden: true },
  { id: 'greedy', name: 'Greedy', desc: 'Carry a full amount of healing items and die.', hidden: true },
  { id: 'nottoday', name: 'Not Today', desc: 'Dodge 10 consecutive boss attacks without attacking.', hidden: true },
  { id: 'lava', name: 'The Floor Is Lava', desc: 'Jump 100 times in one run.', hidden: true },
];
export const ACH_BY_ID = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a]));

const int = v => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

// profile.ach = { got: { id: time }, kills, perfect, bossWins: { bossKey: n } }
export function normalizeAch(p, bossKeys) {
  const a = (p.ach = p.ach && typeof p.ach === 'object' ? p.ach : {});
  a.got = a.got && typeof a.got === 'object' ? a.got : {};
  for (const k of Object.keys(a.got)) if (!ACH_BY_ID[k] || !Number.isFinite(a.got[k])) delete a.got[k];
  a.kills = int(a.kills);
  a.perfect = int(a.perfect);
  a.bossWins = a.bossWins && typeof a.bossWins === 'object' ? a.bossWins : {};
  for (const k of Object.keys(a.bossWins)) if (!bossKeys.includes(k)) delete a.bossWins[k];
  for (const k of bossKeys) a.bossWins[k] = int(a.bossWins[k]);
  return a;
}

// How far along a counted achievement is: [have, goal] (null for the others)
export function achProgress(p, id, bossKeys) {
  const def = ACH_BY_ID[id];
  if (!def?.goal) return null;
  if (id === 'collector') return [Math.min(...bossKeys.map(k => Math.min(def.goal, p.ach.bossWins[k] || 0))), def.goal];
  return [Math.min(def.goal, p.ach[def.stat] || 0), def.goal];
}

// The live tracker: one per game session. `award(id)` returns true the first time (then the caller saves and
// shows the pop-up through `onEarn`).
export function createTracker(profile, bossKeys, { now = () => Date.now(), onEarn = () => {} } = {}) {
  const a = normalizeAch(profile, bossKeys);
  const run = { hurt: false, flask: false, bossesNoHit: 0, bossesFelled: 0, jumps: 0, waveHurt: false, waveStreak: 0 };
  const fight = { hurt: false, flask: false, t0: 0 };
  let dodgeStreak = 0;
  const t = {
    run, fight,
    has: id => !!a.got[id],
    award(id) {
      if (!ACH_BY_ID[id] || a.got[id]) return false;
      a.got[id] = now();
      onEarn(ACH_BY_ID[id]);
      return true;
    },
    // A new run (or a lone fight, which is a run of one): everything per run starts over
    startRun(time) {
      Object.assign(run, { hurt: false, flask: false, bossesNoHit: 0, bossesFelled: 0, jumps: 0, waveHurt: false, waveStreak: 0 });
      t.startFight(time);
    },
    // A new foe within a run (the next boss of a Gauntlet, the next act of a Long Night)
    startFight(time) {
      Object.assign(fight, { hurt: false, flask: false, t0: time });
      dodgeStreak = 0;
    },
    // Damage actually taken (after dodges and i-frames); hpLeft and maxHp after the blow
    hurt(hpLeft, maxHp, fromBoss = true) {
      run.hurt = fight.hurt = run.waveHurt = true;
      run.waveStreak = 0;
      dodgeStreak = 0;
      if (hpLeft > 0 && hpLeft < maxHp * 0.05) t.award('closecall');
    },
    flask() { run.flask = fight.flask = true; },
    // A blow that a roll passed through. Only the boss's blows count toward Not Today
    evade(timed, fromBoss = true) {
      if (timed) {
        a.perfect++;
        if (a.perfect >= 50) t.award('perfect');
      }
      if (fromBoss && ++dodgeStreak >= 10) t.award('nottoday');
    },
    attacked() { dodgeStreak = 0; },
    jumped() { if (++run.jumps >= 100) t.award('lava'); },
    kill() {
      a.kills++;
      if (a.kills >= 100) t.award('executioner');
      if (a.kills >= 1000) t.award('genocide');
    },
    // A Long Night horde wave cleared (boss waves count too, through bossFelled)
    waveCleared() {
      if (run.waveHurt) run.waveStreak = 0;
      else run.waveStreak++;
      run.waveHurt = false;
      if (run.waveStreak >= 5) t.award('untouchable');
      if (run.waveStreak >= 15) t.award('untouchable2');
    },
    // A boss died. longNight: this boss is one of the Long Night's four
    bossFelled(key, hpLeft, maxHp, { longNight = false } = {}) {
      t.kill();
      a.bossWins[key] = (a.bossWins[key] || 0) + 1;
      t.award('firstblood');
      if (!fight.hurt) t.award('bossnohit');
      if (!fight.flask) t.award('nomercy');
      if (hpLeft > 0 && hpLeft < maxHp * 0.1) t.award('laststand');
      if (bossKeys.every(k => (a.bossWins[k] || 0) >= 10)) t.award('collector');
      if (longNight) {
        run.bossesFelled++;
        if (!fight.hurt) run.bossesNoHit++;
        t.waveCleared();
      }
    },
    // A run ended. kind: 'waves' (the Long Night), 'gauntlet', or anything else (a lone fight)
    runEnded(won, kind) {
      if (!won) return;
      if (kind === 'waves' && run.bossesFelled >= 4) {
        t.award('bossslayer');
        if (run.bossesNoHit >= 4) t.award('flawlessvictory');
        if (!run.flask) t.award('flawless');
      }
      if ((kind === 'waves' || kind === 'gauntlet') && !run.hurt) t.award('untouchable3');
    },
    // The player died. time: seconds into the fight; flasks / maxFlasks: what was left to drink
    died(time, flasks, maxFlasks) {
      if (time - fight.t0 < 10) t.award('trying');
      if (maxFlasks > 0 && flasks >= maxFlasks) t.award('greedy');
    },
  };
  return t;
}
