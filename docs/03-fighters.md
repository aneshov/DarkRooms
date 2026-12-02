# Fighters

## Roster

| Fighter | Role | HP / Stamina / Speed | E ability | C ability | Ultimate |
| --- | --- | --- | --- | --- | --- |
| Knight | Melee, balanced | 110 / 110 / 7.5 | Bulwark | Shield Throw | Oath of Judgment |
| Samurai | Melee, fast combos | 100 / 130 / 8.0 | Iai Counter | Crescent Moon | Thousand Petal Cut |
| Mage | Ranged, caster | 95 / 120 / 7.5 | Blink | Gravity Rune | Starfall |
| Necromancer | Ranged, summoner | 115 / 110 / 7.3 | Corpse Burst | Soul Swap | Legion of the Grave |
| Golem | Melee, tank | 120 / 105 / 6.6 | Tremor | Boulder Toss | Earthshatter |
| Fairy | Ranged, support | 82 / 120 / 8.4 | Moonwell | Fae Ring | Faerie Lullaby |
| Ghoul | Melee, assassin | 88 / 125 / 8.6 | Carrion Leap | Blood Pool | Blood Siphon |
| Symbiote | Melee, heavy hitter | 110 / 120 / 7.8 | Tendril | Spike Burst | Unbound |
| Shinobi | Ranged, mobile | 92 / 120 / 8.6 | Deflect | Substitution | Jade Dragon |
| Werewolf | Melee, aggressive | 105 / 120 / 8.2 | Savage Howl | Throat Tear | Blood Moon Frenzy |
| Plague Doctor | Ranged, build and burst | 100 / 120 / 7.7 | Purge | Miasma Flask | Black Death |

Numbers live in `src/classes.js`. Move descriptions and tips shown in the game's Abilities overlay live in
`INSIGHT` at the end of that file.

## What makes each one different

- **Knight:** the counter fighter. A roll that a blow passes through, or a blow blocked by Bulwark (he raises his
  guard), readies an Oathbound Riposte (×1.6). His damage comes from reading the boss. Shield Throw is a full-body
  overhand hurl that hits hard (58, heavy poise) and bursts in light.
- **Werewolf:** no lifesteal in his base form. He heals only as the Blood Moon beast (10% of melee damage) and with
  Throat Tear (a quarter of its damage).
- **Samurai:** Flow. Clean hits stack swing speed (+6% each, up to five); getting hit breaks it. Iai Counter is a
  stance that dashes through and cuts when struck. Double jump.
- **Mage:** every third bolt splits in three. Blink repositions; Gravity Rune is a delayed eruption aimed with the
  camera.
- **Necromancer:** raises thralls that fight for him (up to five, 14 damage each, healing him as they hit);
  Corpse Burst detonates them and Soul Swap trades places with one (both on 5 s cooldowns). His ultimate raises ten
  more that count apart: raising thralls afterwards never crumbles the legion.
- **Golem:** slow and heavy, rolls as a boulder (hold Space). Tremor is a high-poise stomp. The boulder charge (RMB)
  rolls on through blows instead of being knocked out of the ball.
- **Fairy:** floats and keeps drifting while casting in the air. Moonwell is a healing circle, Fae Ring a trap.
- **Ghoul:** a starved undead with claws. Backstabs deal ×1.8, blood bolts mark the foe, and the dodge bursts into
  red mist. Blood Siphon is an aimed life-stealing beam: she gathers it in her cupped hands at her hip, then thrusts
  both palms out and pours it, and she can walk (at 60% speed) while it pours.
- **Symbiote:** a swordswoman half-taken by a black parasite, with a huge ooze greatsword. A four-cut
  greatsword chain thrown with her whole body (down across from the right, down across from the left, a wide low reap, a
  leaping slam that finishes it), the greatsword dragged in both hands behind her, bent under its weight, a soaring leap that lands with the downward cut, and a Tendril
  that reels her to the boss. Unbound turns her into the fully engulfed form, which prowls low and level.
- **Shinobi:** shuriken at range, Swift Strike dashes that nick what they pass (one per jump in the air), Deflect
  returns projectiles. Jade Dragon summons a spirit dragon that dives through the boss.
- **Werewolf:** aggressive claws and a staggering howl; the ultimate transforms him into the Blood Moon beast.
- **Plague Doctor:** builds Blight on the foe with flicked vials and plague breath, then spends it all with Purge.
  Black Death walks a plague cloud with him before everything erupts.

## Design rules for fighters

1. **One core mechanic nobody else has.** Before adding a fighter, name the mechanic and check the roster for
   overlap (two dash-to-enemy moves, for example, is too close).
2. **Abilities are active moves:** aimed, timed or positioned. No stat buffs. Generic ability types already exist
   (nova, volley, dash, zone, parry, rune, trap, swap); reuse one before inventing a new system.
3. **Ranged pays for safety** with lower damage per second. Evasive fighters pay with dodge recovery and fading
   invincibility when chaining dodges.
4. **The ultimate is a moment:** a transformation, a beam, a summoned creature. It should look and sound unlike any
   other fighter's.
5. **Readable in motion:** the fighter faces what they attack, swings land on the frame the blade moves fastest, and
   no animation turns its back on the boss.
6. **Original look:** Meshy-generated, about 10k triangles, matching the art direction. Not a copy of an existing
   character.

## Adding a fighter (checklist)

1. Model and clips: a rigged Meshy model in `assets/models/`, with clips borrowed from an animation source rig or
   made natively on its own rig (see `05-art-direction.md` and the implementation notes).
2. An entry in `CLASSES` (`src/classes.js`): stats, attacks, abilities (`ability`, `abilityC`), ultimate, model and
   weapon paths, and an `INSIGHT` entry for the Abilities overlay.
3. Sounds: a `KIT` entry in `src/main.js` naming its swing, hit and ultimate sounds.
4. Balance: run `node scripts/balance-report.mjs` and compare with the roster.
5. Tests and a browser playtest against at least two bosses, from the side and the game camera.
6. Update this document and the implementation notes.
