# Vision

## In one sentence

Dark Rooms is a PS2-style Soulslike boss rush that runs in any desktop browser: pick a fighter, pick a boss, learn
his patterns, and beat him by reading, dodging and punishing.

## Mission

Make short, intense boss fights that feel fair and memorable, with the mood of early-2000s console and MMO games,
playable instantly from a link with nothing to install.

## Who it is for

- Players who love learning a boss in Souls-like games and want that loop in short sessions.
- Players who enjoy mastering different characters against the same challenge.
- Anyone with a link: the game runs from GitHub Pages with keyboard and mouse or a gamepad.

## Design pillars

1. **Read, dodge, punish.** Every boss attack has a readable wind-up, an active window and a recovery. Damage the
   player takes should always feel like their mistake, never like randomness or an unreadable hit.
2. **Every fight is its own place.** Each boss owns at least one mechanic no other boss has, plus his own arena,
   music theme and voice. If a new boss could be swapped for an old one without anyone noticing, it is not done.
3. **Every fighter plays differently.** Fighters differ in what they do, not only in numbers: a counter-stance, a
   build-and-burst plague, a summoned dragon, a blood beam. No two fighters share the same core mechanic.
4. **Skill is the progression.** Nothing the player earns makes a fighter stronger. Rewards are cosmetics,
   recognition (mastery, records) and optional challenge (depths, vows).
5. **The PS2 look, on purpose.** Low resolution, no antialiasing, about 10k triangles per model, moonlit blue-violet
   nights with warm accents. The constraint is the style.
6. **Instant and free.** Static files, no build step, no install, no account, no server. It must keep working when
   hosted as plain files.

## Rules that come from playtesting

These came directly from the project owner's feedback. They are binding unless the owner changes them.

- **Abilities are active moves.** An ability is something the player aims, times or positions: a counter stance,
  a thrown shield, a trap, a dash. No timed stat buffs, damage-soaking wards or "takes more damage" hexes; those
  were tried and felt empty.
- **Keep systems simple.** One fixed E and C ability per fighter. A choose-between-two-abilities system was built
  and shelved as too complicated (it lives on the git branch `draft/kit-choices`).
- **Effects on the body, not hats.** Cosmetics are patterns, auras, silhouettes and afterimages. Literal props on the
  head (crowns, cogs, lanterns, candles) looked silly and were removed. Plain colour tints read as boring.
- **Original designs only.** Characters may take inspiration from a genre, but never copy a specific existing
  character's look.
- **Judge animation by eye, in motion.** Animations are judged from the side, the back and the game camera. Several
  replacement runs for the Shinobi and Samurai were rejected because they looked goofy, and the originals were
  restored. A change that measures well but looks wrong is wrong.
- **Fair evasion.** Dodges are strong but not spammable. Evasive fighters pay with recovery between dodges and
  fading invincibility when they chain them.

## Scope and non-goals

- **In scope:** more bosses with distinct mechanics, more fighters with distinct kits, polish of feel and animation,
  modes that remix the bosses (boss rush, endless, waves, daily challenge).
- **Not planned:** a free-to-play shop, loot boxes, battle passes, daily login rewards or a second currency. Stat
  grinding or gear. Mobile and touch controls (the game needs a keyboard and mouse or a gamepad). A backend or
  accounts; saves stay in the browser with export and import.
- **If the game grows** (roughly 8 to 12 bosses with a boss rush, maybe co-op), the considered path is to sell it once
  and keep a free web build as a demo, with cosmetics still earned in play.

## What success looks like

- A new player understands their first boss's tells within a few attempts and wins within a session.
- Players switch fighters because each one changes how a known boss feels.
- Each boss is remembered for one moment: the lights going out, time rewinding, being dragged into a black hole.
