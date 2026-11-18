// Combat policy, independent of rendering and input devices. Times are simulation seconds.
export const INPUT_BUFFER_TIME = 0.22;

// One pending press, replaced by the latest intent. Polling consumes it only when an action starts.
export class ActionBuffer {
  constructor() { this.clear(); }
  clear() { this.kind = null; this.expires = 0; }
  push(kind, now) { this.kind = kind; this.expires = now + INPUT_BUFFER_TIME; }
  take(now, start) {
    if (!this.kind) return false;
    if (now > this.expires) { this.clear(); return false; }
    if (!start(this.kind)) return false;
    this.clear();
    return true;
  }
}

// Keep the wind-up and contact committed; permit deliberate follow-ups during late recovery.
export function recoveryReady(attack, next) {
  if (!attack) return true;
  if (attack.rollDir || (attack.lungeDir && attack.kind === 'heavy')) return attack.t >= attack.dur;
  // Light swings flow: a roll opens a little after contact, the next swing soon after (combos chain)
  const fraction = next === 'dodge' ? (attack.kind === 'heavy' ? 0.74 : 0.55)
    : (attack.kind === 'heavy' ? 0.84 : 0.66);
  return attack.t >= Math.max(attack.hitAt + 0.08, attack.dur * fraction);
}

// The target's capsule adds reach, but never turns a forward swing into a hit behind the player.
export function meleeInArc(dx, dz, dy, facingX, facingZ, range, radius = 1.3) {
  const distance = Math.hypot(dx, dz);
  if (distance > range + radius || Math.abs(dy) > 3) return false;
  if (distance < 0.001) return true;
  const angle = Math.abs(Math.atan2(facingX * dz - facingZ * dx, facingX * dx + facingZ * dz));
  return angle <= 1.25;
}
