// Boss attack selection, modelled on how FromSoftware bosses choose (as reverse-engineered from Elden
// Ring's AI scripts): neither a fixed script nor a uniform dice roll.
//
// - Each attack string has a weight per distance band (close / mid / far, plus "behind" when the player
//   is at the boss's back). A string is drawn by weighted random from the band the player is in, so the
//   same situation usually gets a fitting answer, but never a predictable one.
// - Repetition is suppressed: the string just used gets no weight, and a string used within its cooldown
//   is heavily discounted. Long or devastating moves (the beam) carry longer cooldowns.
// - Strings branch: a "tail" may or may not follow, and "a|b" picks one of two moves, so the player reads
//   each hit instead of counting a memorised rhythm.
// - Reactions: drinking a flask within reach invites a punish (a gap closer), as Souls bosses punish
//   item use.
// Pure data in, move list out: `rng` is injectable so tests can replay a fight exactly.

export const DEFAULT_BANDS = { close: 4.5, far: 9 };

// Which band the player is in. `behind` is the angle (radians) between the boss's facing and the player.
export function bandOf(dist, behind, bands = DEFAULT_BANDS) {
  if (dist < bands.close && behind > 1.9) return 'behind';
  if (dist < bands.close) return 'close';
  if (dist < bands.far) return 'mid';
  return 'far';
}

export function weightOf(str, band, { phase, now, last, used }) {
  const phases = str.phase ? [].concat(str.phase) : [1, 2];
  if (!phases.includes(phase)) return 0;
  let w = str.w?.[band] || 0;
  // A boss at its back with no turn attack falls back on its close strings
  if (band === 'behind' && !w) w = (str.w?.close || 0) * 0.25;
  if (!w) return 0;
  if (str.id === last) return 0; // never the same string twice in a row
  const since = used[str.id] === undefined ? Infinity : now - used[str.id];
  const cooldown = str.cooldown ?? 6;
  if (since < cooldown) w *= 0.15 + 0.85 * (since / cooldown) ** 2; // recently used: rarely again
  return w;
}

// Weighted pick of a string id, or null if nothing fits this band
export function pickString(strings, band, state, rng) {
  let total = 0;
  const weights = strings.map(s => {
    const w = weightOf(s, band, state);
    total += w;
    return w;
  });
  if (total <= 0) return null;
  let roll = rng() * total;
  for (let i = 0; i < strings.length; i++) {
    roll -= weights[i];
    if (roll < 0 && weights[i] > 0) return strings[i];
  }
  return strings.findLast((s, i) => weights[i] > 0) || null;
}

// The moves a string performs this time: alternatives resolved, optional tails rolled
export function resolveMoves(str, rng) {
  const pick = token => {
    const options = token.split('|');
    return options[Math.min(options.length - 1, Math.floor(rng() * options.length))];
  };
  const moves = str.moves.map(pick);
  for (const [token, chance] of str.tail || []) {
    if (rng() < chance) moves.push(pick(token));
    else break; // a tail that does not come ends the string
  }
  return moves;
}

// One decision: which string, and its concrete moves. Updates `state.used` / `state.last`.
export function chooseAttack(ai, { dist, behind, phase, now, healing = false, rng = Math.random, state }) {
  let band = bandOf(dist, behind, ai.bands);
  let pool = ai.strings;
  // Punish a flask: only the strings marked as punishes. Up close they use their close weights; from
  // further out they are gap closers, so weigh them as if the player were far.
  if (healing && ai.punish?.length) {
    pool = ai.strings.filter(s => ai.punish.includes(s.id));
    if (!pool.some(s => s.w?.[band])) band = 'far';
  }
  const str = pickString(pool, band, { phase, now, last: state.last, used: state.used }, rng);
  if (!str) return null;
  state.last = str.id;
  state.used[str.id] = now;
  return { id: str.id, band, moves: resolveMoves(str, rng) };
}
