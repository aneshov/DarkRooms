# Game design

## Core loop

1. **Choose** a fighter (eleven) and a foe (eight bosses) or a mode.
2. **Learn** the boss: watch the wind-ups, find which attacks to roll through, jump or outrun.
3. **Punish** the recovery windows while managing stamina, flasks and the ultimate meter.
4. **Survive phase two:** at 50% health every boss turns faster and adds or upgrades his signature.
5. **Win or die, then go again:** the results card offers a retry, the next depth after a win, or a new fighter.

Fights last a few minutes. A loss should teach something specific.

## Combat model

### The player

- **Light and heavy attacks** cost stamina. Melee swings step toward the target, and every third light swing in a
  chain is a finisher (+30% damage, +40% poise). Attacks play 12% faster than their animation clips.
- **Cancel windows:** a light attack can be cancelled into a dodge after 55% of its clip and into the next light
  after 66%, so commitment is real but not sluggish.
- **Dodge roll** with invincibility frames. A melee press late in a roll becomes a rolling slash. Holding the dodge
  key afterwards sprints at 1.32× speed.
- **Stamina** regenerates at 72 per second after a 0.2 s pause, or a 0.35 s pause if it was emptied. Running out
  is the most common way to die.
- **Flasks:** three healing drinks per fight. Drinking roots you briefly, and bosses are more likely to punish a
  nearby drink.
- **Ultimate:** a meter filled mainly by dealing damage (dealing 45% of the boss's health fills it), plus small,
  capped bonuses for timed evades and for taking damage. Each fighter's ultimate is a big, distinct moment.
- **Two abilities** (E and C) per fighter on cooldowns. Always active moves (see `01-vision.md`).
- **Lock-on** (Q) holds the camera on the target (the mouse does not turn it until Q lets go) and aims attacks, homing and steering at the target. Unlocked attacks commit to the camera's
  direction with no aim assist.
- **Poise:** hits build poise damage on the boss. Breaking it staggers him, opening a punish window.

### The boss

- Every attack is a **wind-up, active, recovery** sequence with a visible telegraph on the ground or the body.
- The AI picks weighted **attack strings by distance band** (close under 4.5 m, mid, far over 9 m, and behind),
  never repeats the same string twice in a row, keeps cooldowns on big moves and sometimes extends combos. See
  `04-bosses.md`.
- **Chip damage** (fire patches, frost breath, horde scratches) never knocks the player down, so crowds and hazards
  pressure without stun-locking.
- **Phase two** at 50% health: faster tempo, shorter rests, and an upgraded signature (two black holes instead of
  one, a shadow echo that repeats his strings, a blizzard).

### The arena

Every arena has the same footprint: a walkable circle of 30 m radius, the boss clamped to 26 m, and cover only at
the rim (25 m and out). Balance never depends on the map; arenas change mood, not geometry.

## Balance principles

- **Ranged fighters pay for safety** with lower damage per second than melee fighters.
- **Defensive tools trade for damage:** the Knight's riposte is where his damage comes from, not his base swings.
- **Effective health** (health and armour) and damage are compared across the roster with
  `scripts/balance-report.mjs`. See `balance-notes.md` for past passes.
- Tune with real playtests: the report ignores positioning bonuses such as backstabs.

## Game modes

| Mode | What it is |
| --- | --- |
| **Single fight** | One boss at a chosen depth. The way to learn a boss. |
| **The Gauntlet** | All eight bosses in order. Flasks refill and half your health returns between foes. Own records and a vestment. |
| **The Endless Descent** | Random foes back to back, each round one depth deeper (and tougher past Depth VII). Between rounds, pick one of three boons that last the run. Records the deepest run. |
| **The Long Night** | Twenty waves in four acts, each in a boss's arena: four horde waves (thralls, runners, brutes) then the boss. Three flasks per act, refilled by felling the boss. Lock-on works on horde foes. |
| **The Daily Trial** | The date seeds one foe, a depth and two of eight modifiers (Glass Cannon, Haste, Drought, Storm, Iron Foe, Frail, Bloodthirst, Momentum), the same for everyone that day. Records and a streak. |

Each mode has its own select screen art: a row of doors, a falling well, a dusk-to-dawn sky, a hand of cards.

## Progression

All progress is local (browser storage, with a backup copy and export or import in Settings).

- **Mastery:** experience per fighter from fights won and lost, with ranks and titles.
- **Depths I to VII:** opt-in difficulty per boss, unlocked one at a time. Depths only make the boss harder
  (health, tempo, rest, enrage threshold, damage; the deepest removes a flask, but never in the Endless
  Descent, which goes a depth deeper every round).
- **Vows:** nine optional challenges per boss (for example, win without drinking).
- **Vestments:** earned cosmetic looks (recolours, body patterns, auras). Never stat changes.
- **Records:** best times, deepest runs, Gauntlet and Long Night completions, daily streaks.
- **Achievements:** nineteen, on a page of the title menu (Achievements). Four are hidden (shown as ??? until
  earned). Earning one drops a gold card from the top of the screen with a bell. "All four bosses" means the four
  bosses of one Long Night; "a run" is a Long Night or a Gauntlet. Counters (kills, perfect dodges, wins per boss)
  are kept in the profile and shown on the page.

Nothing in progression changes combat power. Unlocks are derived from records, never stored separately, so they
cannot drift out of sync.

## Controls

Keyboard and mouse: WASD move, mouse look, left and right click for light and heavy, Shift dodge (hold to sprint),
Space jump, E and C abilities, F ultimate, R flask, Q lock-on, Esc pause; J and K are light and heavy for keyboard-only play. Every menu works without the mouse: W / A / S / D move a highlighted cursor (A / D turn sliders), J, K, Enter or Space press it, Esc backs out; on the select screens I, P and O open abilities, progress and settings. A standard gamepad is fully supported,
including menus. On-screen prompts follow the last device used. See the project README for the full table.
