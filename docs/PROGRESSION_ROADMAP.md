# Dark Rooms: progression and release plan

## Decisions

- **Skill is the progression.** Nothing a player earns makes a fighter stronger. Stat growth would undo
  the balance across eight fighters and four bosses and cheapen victories.
- **Rewards are variety, recognition and challenge**: vestments (colour palettes), mastery ranks and
  titles, vows (optional challenges) and depths (opt-in harder fights).
- **Business model:** free now, with every cosmetic earned in play. If the game grows to roughly 8–12
  bosses with a boss rush (and perhaps co-op), sell it once (Steam) and keep the free web build as a demo.
  Cosmetics stay earnable; at most, add an optional supporter pack. No free-to-play shop, loot boxes,
  battle pass, daily rewards or second currency. They need a large live audience, a backend and steady
  new art, and they invite manipulative design.

## Implemented (local, no server)

Code: `progression.js` (pure logic, covered by `tests/progression.test.mjs`); wiring in `main.js`; depth
modifiers in `boss.js` (`setDepth`).

**Profile.** One JSON profile in `localStorage` (`dark-rooms-profile`). Every save first copies the
previous one to `dark-rooms-profile.bak`, and a damaged save falls back to it. Storage errors never stop
play; they show a toast. The profile holds:
- a version, revision and timestamps
- per-fighter XP, wins and losses
- per-boss records: deepest depth cleared, wins, deaths, best time, best damage, vows, and the fighters
  who have won
- equipped vestments, the last depth chosen per boss, and settings

Unlocks are derived from that state, never stored, so they cannot drift out of sync. Settings → Export or
Import moves a save between browsers or ports. Imports are validated, odd values are clamped, and saves
from newer versions are refused.

**Recording.** Every fight that ends (win or death) is recorded exactly once, in `endGame`. Quitting
mid-fight records nothing and rewards nothing.

**Mastery (per fighter).**

| Result | XP |
| --- | --- |
| Win | 100 + 30 × depth |
| First win over a boss with this fighter | +60 |
| Each newly kept vow | +25 |
| Death after dealing 10% or more | 60 × fraction of the boss's health dealt |
| Death after dealing less than 10% | 0 |

| Rank | 0 | I | II | III | IV | V |
| --- | --- | --- | --- | --- | --- | --- |
| XP | 0 | 100 | 300 | 600 | 1000 | 1500 |
| Title | Unproven | Initiate | Sworn | Veteran | Champion | Ascendant |

A first win reaches rank I.

**Vows (nine per boss, 36 in all).** Each pays XP once.

| Vow | Requirement |
| --- | --- |
| Felled | Defeat the boss |
| Unflasked | Win without drinking a flask |
| Humble | Win without using the ultimate |
| Swift | Win under the par time: Morgrath 2:00, Vesperine 1:45, Ymir 2:15, Caelum 1:50 (needs playtesting) |
| Steadfast | Take no hit after the boss enrages |
| Flawless | Win without taking a hit |
| Descended | Win at Depth III or deeper |
| The Dark Room | Win at Depth VI |
| Every Blade | Win with every fighter (saved under the id `seven`, from when there were seven) |

**Depths (per boss, cumulative).** Clearing a depth unlocks the next. Choose one on boss select with ▲/▼,
or press Descend on the victory screen.

| Depth | Name | Adds |
| --- | --- | --- |
| I | Dimmed | +20% boss health |
| II | Hungering | +15% boss damage |
| III | Relentless | Attacks 10% faster, 25% less rest between strings |
| IV | Wrathful | Enrages at 70% health |
| V | Forsaken | One flask fewer |
| VI | The Dark Room | +35% health, +30% damage, 15% faster, 40% less rest, enrages at 85% |

**Vestments (eleven).** Choose one on fighter select with ▲/▼. The palette multiplies the model's own
colours and can add a faint glow.

| Vestment | How to earn it |
| --- | --- |
| Original | Always available |
| Midnight | Mastery rank I with that fighter |
| Bleached Bone | Mastery rank III with that fighter |
| Gilded | Mastery rank V with that fighter |
| Ashen Ember | Defeat Morgrath (unlocks for every fighter) |
| Hollow Void | Defeat Vesperine (unlocks for every fighter) |
| Rime | Defeat Ymir (unlocks for every fighter) |
| Eclipse | Defeat Caelum (unlocks for every fighter) |
| Moonsilver | Conquer the Gauntlet (unlocks for every fighter) |
| Spectral | Any Flawless vow (unlocks for every fighter) |
| Abyssal | Win any Depth VI (unlocks for every fighter) |

**Results card** (victory and death screens):
- the time, or how much of the boss's health you dealt, with the record flagged
- XP gained and the mastery bar filling up
- any rank up, first victory, newly unlocked depth, vows kept and vestments earned
- the boss's vow board
- one concrete next goal

**Settings** (title and pause; also Quit to Title): music volume, effects and voices volume, mouse
sensitivity, invert camera Y, export and import save.

**The Gauntlet** (boss select, after the bosses): Morgrath, Vesperine, Ymir and Caelum back to back at
Depth 0. Between foes the flasks refill and half the health comes back. Records: runs, clears, best time and
the furthest boss reached. XP: 60 per boss felled, plus 200 for a clear and 150 more the first time.

**Daily Trial** (boss select, last entry): one seeded challenge per day (foe, Depth I–III, two mutators), the same for every player; per-day records, a win streak, and XP for the first clear each day (150 plus 25 per streak day, capped at +250).

## Next, in priority order

1. **Playtest and tune.** Check par times against real clears, the XP pace (the first rank is meant to
   land on the first win), and whether Depth VI is beatable by a skilled player with each fighter.
2. **More bosses.** Content is the real limit on replay; progression cannot substitute for it.
4. **More vestments.** Real alternate skins (Meshy) for mastery rank V, if the art budget allows.
5. **Key-rebinding screen.** Expected for a paid PC release. (Controller support is in: `gamepad.js`.)
6. **Desktop/Steam build.** Package the web game, add Steam achievements (mapped 1:1 to vows) and Steam
   Cloud for the profile JSON, then decide the price from the content scope at that point.
7. **Co-op.** Only after the above. It needs one authoritative simulation and separate co-op records.

Local saves are editable by design. Nothing earned locally carries real-world value, so that is fine. If a
paid item or leaderboard ever exists, its ownership must come from a trusted service (Steam inventory or a
backend), never from the local JSON.
