# Dark Rooms documentation

These documents describe the game as it is now and where it is going. They are written for anyone picking up the
project, human or AI: read them before changing design, art, audio or code.

## Reading order

| File | What it answers |
| --- | --- |
| [01-vision.md](01-vision.md) | What the game is, who it is for, the design pillars and the rules every change must respect |
| [02-game-design.md](02-game-design.md) | The core loop, combat model and numbers, game modes and progression |
| [03-fighters.md](03-fighters.md) | The eleven playable fighters, their kits, and how to design a new one |
| [04-bosses.md](04-bosses.md) | How bosses think and attack, the eight bosses, and how to design a new one |
| [05-art-direction.md](05-art-direction.md) | The PS2 / early-MMO look, palette, models, arenas, effects, UI and cosmetics |
| [06-audio-direction.md](06-audio-direction.md) | Music, sound effects, boss voices and how they are made |
| [07-architecture.md](07-architecture.md) | Code layout, main systems, adding content, testing and deployment |
| [08-history.md](08-history.md) | How the game got here, from the game jam to now, and the lessons learned |

## Other files

- [`reference/implementation-notes.md`](reference/implementation-notes.md): the detailed engineering notebook, with
  function names, tuning values and the reasons behind fixes. Search it before changing a system.
- [`balance-notes.md`](balance-notes.md): a dated log of balance passes and how the balance report works.
- [`media/`](media/): screenshots used by the project README.
- [`archive/`](archive/): superseded documents (the original game-jam art and sound direction, the first
  progression roadmap). Kept for history only. Do not follow them.

## Keeping the docs true

- When a change alters what a document says (a new boss, a new rule, a changed number), update that document in the
  same commit.
- Prefer describing intent and player experience here. Put function names and implementation detail in
  `reference/implementation-notes.md`.
- If a document stops being true and is not worth updating, move it to `archive/` instead of deleting it.
