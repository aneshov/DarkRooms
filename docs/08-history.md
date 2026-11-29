# History

## Origin: the Munich Game Jam

Dark Rooms began at the **Munich Game Jam**, sponsored by **ElevenLabs**, **Meshy** and **Rosebud.ai**. It was built
on Rosebud's three.js starter kit, with characters from Meshy and sound from ElevenLabs (the earliest assets are dated
14 November 2026). The jam version was a boss fight in a ruined arena: seven fighters with borrowed
animations, Morgrath and Vesperine, a dark-fantasy palette and one shared boss theme. The original jam direction is
kept in `archive/`.

After the jam the game moved from Rosebud into this local project (15 November 2026) and was developed much further
with AI coding agents (Claude Code and Codex), with the project owner setting direction, playtesting every change and
rejecting what did not feel right.

## Timeline

| Date (2026) | Milestone |
| --- | --- |
| 15 Nov | Jam build migrated to a local, dependency-free project with a playtest skill and the Rosebud baseline kept read-only |
| 17 Nov | Progression (mastery, vows, depths, vestments, results card) and settings. New boss Caelum and the Drowned Cloister. The Gauntlet. Spell projectiles and per-weapon hit effects |
| 18 Nov | Main menu, controller support, boss intro cards. New boss Vorhal and his horde. Every boss gets a signature no one else has. Fighters made faster and more fluid (stepping swings, finishers, rolling slashes, sprint), each with a distinct identity and an E ability |
| 19 Nov | The Daily Trial, the Endless Descent and the Long Night. New bosses Ossian and Velmoor. Assets halved (115 to 58 MB). The Symbiote and the Ghoul redesigned with their own animation sets. Two abilities per fighter, all active moves. Vestments reworked into body patterns |
| 23 Nov | New fighter: the Plague Doctor. New boss: Noctael, the Starless. A music theme for every boss. Bosses stream in one at a time. Every mode gets its own select screen. Dodge spam limited |
| 24–25 Nov | Several attempts to replace the Shinobi and Samurai runs (authored IK, motion capture, a ninja-dash restyle); all rejected, originals restored |
| 29 Nov | Published on GitHub Pages. Symbiote leap fix. Code moved into `src/`, docs reorganised, a README with screenshots |

The full record is the git log (`git log --oneline`).

## What the game became

From one fight with a few fighters to: eleven fighters with distinct kits and ultimates, eight bosses each with his
own mechanic, arena, theme and voice, five ways to play, local progression with cosmetics and records, gamepad
support, and a public web build.

## Lessons learned

- **Distinct beats more.** Bosses that shared moves (beams, leaps, recoloured ice) felt interchangeable; giving each
  one a signature made them memorable. The same holds for fighters.
- **Active abilities feel better than buffs.** A first version used stat buffs, wards and hexes. They felt empty and
  were replaced with counters, traps, throws and dashes.
- **Simple beats flexible.** A two-choice ability tree per slot worked but added menus and decisions players did not
  want. It was shelved for one fixed, distinct pair per fighter.
- **Cosmetics belong on the body.** Head props looked silly; recolours, patterns and auras look like real skins.
- **Animation is judged by eye.** A procedural run with perfect foot planting, a motion-captured run and a stylised
  dash all measured well and all looked wrong in play. When the owner says it looks wrong, it is wrong; when nothing
  better is found, keep what worked.
- **Generated assets need a human check.** Meshy and ElevenLabs outputs were regenerated, edited or dropped when they
  missed (an inhale with no inhale, a wing flutter that sounded bad, poses that turned a character's back on the boss).
- **Constraints help.** The PS2 resolution and the 10k-triangle budget kept downloads small and the style coherent.
- **Fair beats hard.** Evasion that could be spammed made fights trivial; recovery and fading invincibility kept
  dodging strong but honest. Chip damage that cannot stun-lock keeps hordes fun.
