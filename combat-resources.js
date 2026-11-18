// Dark Rooms tuning, not an exact copy of another game's hidden values.
export const STAMINA = Object.freeze({ regen: 72, delay: 0.2, emptyDelay: 0.35, frenzyCost: 0.5 });
export const ULTIMATE = Object.freeze({ max: 100, bossFraction: 0.45, dodge: 3, dodgeCap: 20, hurtCap: 10 });

export class StaminaPool {
  constructor(max) { this.max = max; this.regenMul = 1; this.reset(); }
  reset() { this.value = this.max; this.delay = 0; }
  canSpend(cost) { return Number.isFinite(cost) && cost >= 0 && this.value + 1e-8 >= cost; }
  spend(cost) {
    if (!this.canSpend(cost)) return false;
    this.value = Math.max(0, this.value - cost);
    this.delay = this.value <= 1e-8 ? STAMINA.emptyDelay : STAMINA.delay;
    return true;
  }
  update(dt, busy) {
    if (!(dt > 0)) return;
    // Count the cooldown from the spend, including time spent in the animation.
    // Blocking recovery must never restart it or bank a lump of regeneration.
    const recovering = Math.max(0, dt - this.delay);
    this.delay = Math.max(0, this.delay - dt);
    if (!busy) this.value = Math.min(this.max, this.value + recovering * STAMINA.regen * (this.regenMul ?? 1));
  }
}

export class UltimateGauge {
  constructor() { this.reset(); }
  reset() { this.value = this.hurtBonus = this.dodgeBonus = 0; }
  get ready() { return this.value >= ULTIMATE.max; }
  add(points) {
    if (!Number.isFinite(points) || points <= 0) return;
    this.value = Math.min(ULTIMATE.max, this.value + points);
    if (this.value >= ULTIMATE.max - 1e-8) this.value = ULTIMATE.max;
  }
  damage(actualDamage, bossMaxHp) {
    if (!(actualDamage > 0 && bossMaxHp > 0)) return;
    this.add(100 * actualDamage / (ULTIMATE.bossFraction * bossMaxHp));
  }
  hurt(actualHpLost, maxHp) {
    if (!(actualHpLost > 0 && maxHp > 0)) return;
    const gain = Math.min(ULTIMATE.hurtCap - this.hurtBonus, 10 * actualHpLost / maxHp);
    this.hurtBonus += gain; this.add(gain);
  }
  evade() {
    const gain = Math.min(ULTIMATE.dodge, ULTIMATE.dodgeCap - this.dodgeBonus);
    this.dodgeBonus += gain; this.add(gain);
  }
  consume() {
    if (!this.ready) return false;
    this.reset(); return true;
  }
}
