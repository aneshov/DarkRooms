# Balance pass — 19 November 2026

`scripts/balance-report.mjs` (ideal light DPS including stamina rest) flagged two outliers after the feel pass
and the new E abilities:

- Shinobi led every fighter at 69.3 DPS while throwing shuriken from range. Ranged fighters should pay for safety
  (Mage 42.9, Fairy 38.5), so his light is now 3 × 7 instead of 3 × 9: 53.9.
- Knight had the best melee DPS (61.9) on top of the second-best effective HP (129) and two defensive tools
  (Bulwark, Oathbound Riposte). Light 35 → 33: 58.4. The riposte (×1.6) is where his damage should come from.

The Ashen Widow reads lowest (35.7) but the report ignores her ×1.8 backstabs and marks; played from behind she
sits around 55. Ossian (1,450 HP, 1.0 speed) and the Symbiont (51.8) need real playtests before tuning.

# Combat balance pass — 16 November 2026

Blood Moon animation replacement: the previous reference-pose retarget still
produced awkward movement, so the form now uses a small custom set in
`blood-moon-animation.js`. Rotations are authored relative to the actual GLTF's
native local transforms, using bounded anatomical motion. It includes breathing
idle, bounding locomotion, alternating claw rakes, pounce, howl, jump hold and a
low evasive bound in place of the human somersault. Damage, stamina, invincibility
and the existing controller's playheads still own combat timing.

Clips are baked once before fitting and warm-up. No asset was regenerated or
increased in size. `createAnimationFollower` preserves action fades and pause.
Eight real-asset/lifecycle checks and twelve combat integration checks pass;
preflight resolves 60 references and 28 models. These checks establish pose and
lifecycle constraints, not subjective animation quality. Cursor's local viewer
was used to inspect the native stance, run and claw motion. A stationary-boss
Werewolf/Morgrath check earned the gauge through normal attacks and inspected
the new howl and evasive bound in the actual arena. Natural reversion and retry
were observed, then the regular game was reloaded.

Free-aim follow-up: unlocked swings, lunges and boulder charges commit to camera
yaw without a target assist cone. Unlocked spells preserve camera yaw and pitch,
with no fixed upward velocity or homing. Only explicitly locked casts may home;
unlocking clears homing, and free-fired shots never acquire a target later.
`node tests/aiming.test.mjs` checks both old assist-cone ranges, camera pitch,
caster launch velocities and lock/unlock behaviour in the production functions.
Validation: five aiming checks and twelve combat integration checks pass, as
does file/HTTP preflight (59 references, 28 GLBs). A debug-assisted Mage versus
Vesperine check in Cursor confirmed an off-axis unlocked spell missed, a locked
spell hit, and a defensive roll worked. The boss was held stationary and player
health protected for that comparison. The normal game was reloaded afterward.

This is a first tuning pass for the current two-boss game. The numbers below are
deliberate Dark Rooms choices, not claims about FromSoftware's exact hidden values.

## Ultimate charge

The old 20-hit rule treated a small mote and a heavy strike equally. It also made
summon hit frequency more important than useful damage. The meter now runs from 0–100%.

For actual boss HP removed `D`, boss maximum HP `B`, actual player HP lost `H`,
and player maximum HP `P`:

```
Damage charge = 100 × D / (0.45 × B)
Hurt bonus    = 10 × H / P              (at most 10 points per meter)
Evade bonus   = 3 per verified roll     (at most 20 points per meter)
```

A verified roll means a boss hit test reached the player during that roll's
invulnerable window. There is one bonus per roll, including against ticking beams.
Pressing dodge in empty space gives nothing. Other invulnerability gives nothing.
Without defensive bonuses, removing 45% of boss health fills the meter. Even with
both defensive budgets exhausted, at least 31.5% of boss health must be removed.
Example: 35 actual damage against Morgrath's 1,400 HP earns 5.56%; 70 earns 11.11%.
Three 7-damage motes earn exactly the same as one 21-damage strike.

Normal thrall damage counts by HP removed. Ultimate strikes and ultimate thralls
do not charge the meter. All earning pauses during the ultimate's active window.
Overkill is clamped to remaining HP before awarding charge or lifesteal. There is
no idle charging, healing charge, overflow bank, or carry-over after retry. The
intent is roughly one or two ultimates in a successful fight, depending on when
they are used and how much damage their effects actually land.

Damage is the main source because this game rewards learning to create openings.
Taking damage is a small comeback aid; repeated healing and taking hits cannot
produce a ready ultimate. Evasion rewards timing without making panic rolls a
resource generator. The caps also keep defensive classes from gaining a large
charging advantage simply because they survive longer.

## Stamina

- Use each fighter's actual listed pool and action costs. Removed the hidden 25%
  pool increase, 25% attack discount, and extra 40% roll discount.
- An action must have its full cost available. A failed press spends nothing and
  never resets the recovery timer. Zero stamina cannot start an attack or roll.
- Regenerate 72 points/second after a 0.20-second delay from the last spend.
  Completely emptying the pool gives a 0.35-second delay. The delay counts down
  during animations instead of restarting every frame and running again afterward.
- No regeneration during attack wind-up/contact, an active dodge, or boulder
  form. Late swing recovery, ordinary movement, flask use and hit recovery permit
  regeneration once the spend delay has expired. No recovery time is banked while
  it is blocked: the next step restores only that step's allowance.
- An empty bar naturally refills in roughly 1.8–2.2 seconds across the seven
  fighters. After a roll spends the last point, another roll becomes affordable
  within 0.35 seconds after its animation ends. The roll itself never restores stamina.
- Removed accelerated exhausted recovery and the hidden requirement to recover
  half the bar before acting. Once the full next action cost is available, act.
- Boulder form costs 8 to enter and 12/second to sustain. Exhaustion requires
  releasing Space before entering it again. Fairy float costs 8/second.
- Blood Moon Frenzy halves action costs for six seconds. It never refills the bar.
- An unaffordable press is rejected immediately and clears the pending action;
  it is not queued to fire later when enough stamina returns. The HUD displays
  the actual amount without stepped catch-up or an opacity pulse. Stamina freezes
  when the fight ends and refills on retry.

These recovery rules use simulation time and stop during pause. The recovery
calculation accounts for partial frames when the delay expires.

## Class and encounter adjustments

Every roll now has a vulnerable recovery window. Fairy previously had 0.46 seconds
of invulnerability in a 0.40-second roll, allowing overlapping invulnerability.
The new windows are 0.20–0.26 seconds, with 0.40–0.48-second roll durations.

Mage bolts are 24 damage and the heavy orb is 70 for 36 stamina. Necromancer's
shard is 20; regular thralls last 12 seconds, hit for 8 every 1.3 seconds, and heal
0.6 per connection. Fairy dust totals 21 per volley; Bloom is 58 for 38 stamina.
Golem's light is 48 for 18. Werewolf's light is 28 for 12 with faster claw animation.
Melee keeps better damage efficiency in exchange for fighting inside boss range.

The actual GLB animation lengths revealed timing outliers too. Samurai no longer
inserts a two-second sweep into an otherwise fast light chain. Caster heavy shots
use the throw consistently instead of randomly choosing a much faster light-cast
animation. Werewolf's heavy pounce has a 0.95-second minimum commitment, with its
contact frame retimed proportionally. Light lunges can chain in recovery.

A poise break offers one 1.6× critical, rather than multiplying every hit by 2.2
throughout the knockdown. Thralls and ultimate effects cannot consume the player's
critical opening or build another poise break during it.

Knight's ultimate lands up to 135 direct damage plus its aegis; Samurai up to 156
plus its time stop; Mage up to 180; Golem up to 135 plus its defensive buff. Legion
uses five weaker, eight-second spectral thralls plus the soul siphon. Fairy keeps
sleep/healing, with the sleep damage bonus reduced to 25%. Werewolf gets 30%
bonus damage, 25% total lifesteal and half stamina costs for six seconds.
Boss HP, attack damage, ranges and wind-ups are preserved in this pass.

## Analytical comparison

Generated with `node scripts/balance-report.mjs` using the real animation clips.
Effective HP ignores healing. The DPS column assumes every light lands and pays
its stamina cost; it treats regeneration of that cost as separate rest, without
modelling overlap with late swing recovery. It excludes the recovery delay, boss
movement, defensive actions, heavies, criticals, summons and ultimates.
It is an idealized comparison, not a measured fight time or a win-rate prediction.

| Fighter | Effective HP | Stamina | Roll cost / vulnerable time | Light damage / cost | Lights keeping one roll | Ideal light DPS with regeneration |
|---|---:|---:|---|---|---:|---:|
| Knight | 129 | 110 | 18 / 0.22s | 35 / 14 | 6 | 61.9 |
| Samurai | 105 | 130 | 15 / 0.17s | 23 / 10 | 11 | 57.5 |
| Mage | 95 | 120 | 20 / 0.22s | 24 / 15 | 6 | 42.9 |
| Necromancer | 100 | 110 | 20 / 0.22s | 20 / 14 | 6 | 36.7 |
| Golem | 147 | 105 | 24 / 0.28s | 48 / 18 | 4 | 49.1 |
| Fairy | 82 | 120 | 13 / 0.14s | 21 / 14 | 7 | 38.5 |
| Werewolf | 117 | 120 | 17 / 0.19s | 28 / 12 | 8 | 47.2 |

## References and verification

FromSoftware's [Elden Ring manual](https://www.fromsoftware.jp/manual/eldenring/win/screen.html)
describes stamina spending, inability to perform spending actions at zero, and
automatic recovery. [PlayStation's official beginner guide](https://www.playstation.com/en-hk/games/elden-ring/how-to-survive-your-first-few-hours-in-elden-ring/)
emphasizes committing to attacks and choosing recovery opportunities.
Blizzard's [hero balance developer blog](https://overwatch.blizzard.com/en-gb/news/23824005/overwatch-2-developer-blog-tuning-hero-balance-for-launch/)
discusses rewarding significant damage with ultimate charge, and its
[official patch notes](https://overwatch.blizzard.com/en-us/news/patch-notes/live/2024/2/)
show ultimate costs as a separately tunable balance control. These motivate the
design; the coefficients, caps and absence of passive charge above are our choices.

Developer checks, with no package dependencies:

```
node tests/combat-rules.test.mjs
node tests/combat-resources.test.mjs
node tests/combat-runtime.test.mjs
node --experimental-vm-modules tests/weapon-grip.test.mjs
python3 skills/darkrooms-playtest/scripts/check_project.py --project . --url http://localhost:8080
```

The JavaScript checks exercise input expiry, committed attacks, full-cost rolls,
recovery rates across frame rates, verified evades, overkill, ultimate self-charging
exclusion, critical consumption, and scenery-only camera collision. They do not
prove rendering quality or long-term class balance. Browser observations and any
remaining coverage limits are reported separately with the handoff.

First-pass verification on 16 November: all 33 JavaScript checks passed, all five edited
combat modules parsed, and the file/HTTP preflight passed for 58 local asset
references and 27 GLBs. The original 13 baseline files and Roseblox library match
their originals. The updated game loaded to fighter selection inside Cursor;
Knight's arena warm-up also reached ready after the bounded compilation change.
The longer debug-assisted combat run was inconclusive because the embedded view
was throttling simulation while in the background. Ultimates earned through a
full fight, all seven class matchups, phase two, victory, pointer-lock mouse look
and audible sound still need a focused live playtest of these new values.

Stamina follow-up: 39 JavaScript checks pass, including live entry-point recovery
policy and rejection of unaffordable buffered inputs. The file/HTTP preflight also
passes. Recovery is tested at 30, 60 and 144 fps, with repeated depletion checks
and full-bar/next-roll timing budgets for every class. These checks verify the
resource rules; player feedback remains the test of whether the pacing feels right.

Live follow-up in Cursor: Fairy versus Vesperine and Knight versus Morgrath passed
the focused stamina sequence. Each rejected 12 immediate zero-stamina dodge
presses without storing an action, then completed three rolls with exact cost
subtraction, no regeneration during the active roll, and natural recovery without
a full-bar jump. An actual light attack connected in each matchup (one 7-damage
Fairy mote and a 35-damage Knight hit); each fight was paused afterward. These
were debug-assisted checks with protected player health and explicit zero/exact
roll-cost starting stamina. Stamina then recovered through the real game loop.
The reported dodge-triggered full refill was not reproduced in these checks.
The regular game was reloaded to fighter selection in Cursor after testing.

## Morgrath's grip and ranged identity

His sword now seats at 0.48m along the fitted prop's hilt, with the grip section
thickened to a 0.12m radius to fit his giant gauntlet. Only cloned hilt geometry
changes; the guard, blade, pommel and cached asset stay intact. The right arm holds
its neutral carrying pose while walking/running, and the blade points down and
outside the legs. The animation lab reads the same boss stance and attachment.
Palm-side selection now uses the final corrected wrist orientation, preventing
the finger curl from reversing away from the handle after wrist alignment.

The purple disc was his own ranged move using the same crescent renderer as the
witch. It now releases ember-orange sword cuts using sword animations. These fly
straight, while Vesperine retains her homing purple curses. Count, damage, wind-up,
active time and recovery are preserved; the removal of tracking gives Morgrath's
shots a distinct dodge response.

Six real-asset checks verify the cloned hilt fit, attachment against Three.js
skinning across 15 animation samples, carrying clearance, projectile profiles and
pool reuse after retry, and the corrected finger-curl side. Rendering and live
combat checks are separate.

## Attack commitment, Golem charge, Werewolf clips (2026-11-16)

Every attack now commits the fighter to one direction when it starts, as in Souls games: the camera's
forward direction, snapping to the boss only when locked on or when he is within 35° of that view (and
under 18 m). The body holds that facing for the whole attack, so strafing while circling no longer turns
the swing away from him; turning away from him and still auto-hitting is no longer possible either.
The Werewolf pounce homes only when launched at him.

Golem's boulder charge was the strongest move in the game: 95 damage and 55 poise for 32 stamina, always
homing, with fast stamina regeneration making it repeatable (two charges broke poise for a free critical).
It is now 62 damage, 30 poise, 42 stamina, with a 4-second cooldown, a 0.55-second unroll to punish, and it
only curves toward the boss when launched at him. Boulder-form grinding is 8 damage every 0.9 seconds.

Werewolf uses the borrowed sword-ready idle and sprint (hunched, forward-leaning) and unarmed one-handed
slashes as claw rakes instead of boxing jabs. A 0.54-second minimum keeps the old light timing.
