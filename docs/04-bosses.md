# Bosses

## What a Dark Rooms boss is

A boss is a puzzle the player solves with their hands. He is big, telegraphs everything, and owns at least one
mechanic no other boss has. He has his own arena, music theme, three voice lines (an intro, a phase-two line and a
death line) and a phase-two shift at 50% health.

## How bosses attack

Every move is defined as data in `src/boss.js`: a clip, a **wind-up** (`wind`), an **active** window (`act`), a
**recovery** (`rec`), damage, poise and type-specific values (radius, count, delay and so on).

- **Telegraph during the wind-up.** Ground decals (arcs, circles, lanes), a glow, a clear body pose or a sound. The
  player must be able to tell what is coming and which way to evade: roll through, jump over, run out, or look away.
- **Hits land on the clip's strike frame.** Strike marks per clip (`STRIKE` in `src/retarget.js`) keep the damage on
  the frame the weapon or fist actually arrives.
- **Recovery is the reward.** Big moves have long recoveries; that is when the player punishes.

### How bosses choose (the AI)

Modelled on FromSoftware-style boss AI (`src/boss-ai.js`, covered by seeded tests):

- Each boss has an `ai` table of weighted **strings** (sequences of moves) per **distance band**: close (under 4.5 m),
  mid, far (over 9 m) and behind.
- **No immediate repeats.** Big moves have **cooldowns**. Strings can randomly extend (`tail`) or branch (`a|b`), so
  patterns are learnable but not robotic.
- Strings can require a fight state (`needs`), for example "the lights are out" or "no hourglass is planted".
- A boss is **likely to punish a flask** drunk nearby.
- **Phase two** raises tempo, shortens rests and upgrades the signature mechanic.

## The eight bosses

| Boss | Arena | Height / HP | Signature (his alone) |
| --- | --- | --- | --- |
| **Morgrath, the Fallen Knight** | The Ashen Throne (a ruined gothic hall at night) | 5.2 m / 1400 | Fire on the ground: burning patches after his slams, a low flame wall to jump, geysers that hunt you |
| **Vesperine, the Hollow Witch** | The Weeping Glade (a forest clearing with a rune circle) | 4.3 m / 1250 | The only beam, homing curses, rune sigils and a repelling nova; she hovers and keeps her distance |
| **Ymir, the Frost Giant** | The Frozen Maw (a frozen lake in a glacier caldera) | 6.4 m / 1600 | Ice spikes in rings, lines and bursts, and Chill: each ice hit slows you until it thaws. Phase two brings a blizzard |
| **Caelum, the Eclipsed Duelist** | The Drowned Cloister (flooded flagstones under an eclipse) | 2.9 m / 1300 | A riposte stance that punishes careless hits, shadowsteps behind you, and in phase two a shadow echo that repeats his strings a beat later |
| **Vorhal, the Bone Shepherd** | The Field of Cairns | 4.2 m / 1350 | Fights through a horde: raises skeletons around you, hooks you in with his crook, rolls bell rings across the field, and eats his flock to heal |
| **Ossian, the Lamplighter** | The Lamplit Square | 3.2 m / 1450 | Snuffs every light (strike a lamp post to relight), flares to blind anyone looking at him, and hangs lanterns that spit fire until broken |
| **Velmoor, Keeper of the Last Hour** | The Stopped Belfry (a clock-face court) | 3.3 m / 1500 | Owns time: an hourglass that rewinds his health unless you shatter it, domes of slowed time, and giant pendulums swinging down lit lanes |
| **Noctael, the Starless** | The Starless Reach (a star-chart disc adrift in the void) | 3.4 m / 1520 | Owns gravity: black holes that pull you in then collapse, spiralling rings of moons, and an Event Horizon inhale you must outrun |

## Design rules for bosses

1. **A unique signature.** At least one engine feature no other boss uses. `tests/boss-ai.test.mjs` checks that
   signatures are not shared.
2. **Every threat has a counter the player can learn:** roll, jump, run, break, relight, look away.
3. **Telegraph first, punish after.** No undodgeable damage. Chip damage never knocks the player down.
4. **Fair camera.** Effects must not fill the screen (black holes spawn beside the player, never on top) and must not
   hide telegraphs.
5. **Same footprint.** The arena is a 30 m walkable circle with cover only at the rim, so the boss is balanced by
   his moves, not the map.
6. **A full identity:** a silhouette readable at low resolution, an arena with its own palette and phase-two change,
   a looping music theme, sound effects and three processed voice lines.
7. **Harder at depth, not different.** Depths scale health, tempo, rest, enrage threshold and damage.

## Adding a boss (checklist)

1. **Concept:** name, title, silhouette, signature mechanic and its counter, arena idea, phase-two upgrade.
2. **Model and clips:** a Meshy model (about 10k triangles) and weapon, with library or text-to-motion clips made on
   its own rig. Add strike marks for its attack clips.
3. **Definition** in `src/boss.js`: moves, `ai` table, health, height, speed, arena key, sounds, voice lines and phase
   text. Add the new mechanic's update and clear functions.
4. **Arena** in `src/arena.js` behind the shared `buildArena` API, keeping the standard footprint.
5. **Loading:** an entry in `FOE_LOADERS` (`src/main.js`), so the boss streams in on demand.
6. **Audio:** a music file at `assets/audio/music/<boss key>.m4a` and his sound effects and voice lines.
7. **Modes:** he joins the Gauntlet, Endless Descent and Daily Trial pools; add a vestment if he gets one.
8. **Tests and playtest** with at least one melee and one ranged fighter, then update this document.
