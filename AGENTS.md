# AGENTS.md

Instructions for AI coding agents (Codex, Claude Code and others) working on Dark Rooms. `CLAUDE.md` imports this file,
so every agent reads the same rules.

## What this is

Dark Rooms is a PS2-style Soulslike boss rush in the browser: eleven fighters, eight bosses, five ways to play.
Static ES modules and three.js, no build step, no npm. It started at the Munich Game Jam and is played at
https://aneshov.github.io/DarkRooms/.

## Read before changing anything

1. [`docs/01-vision.md`](docs/01-vision.md): the pillars and the owner's binding design rules.
2. The document for the area you are touching: game design, fighters, bosses, art, audio or architecture
   (`docs/02` to `docs/07`; index in [`docs/README.md`](docs/README.md)).
3. [`docs/reference/implementation-notes.md`](docs/reference/implementation-notes.md): search it for the system you
   are changing. It records function names, tuning values and why past fixes were made.

## Run and test

```bash
python3 serve.py                 # http://localhost:8080 (must be served over HTTP)
for t in tests/*.test.mjs; do node --experimental-vm-modules $t; done
python3 skills/darkrooms-playtest/scripts/check_project.py --project .
```

Automated tests do not judge feel. For animation, effects or combat changes, play the change in a browser (add
`?debug` for the `window.__dbg` handle) and look at it from the side, the back and the game camera.

## Hard rules

- `rosie/roseblox.js` stays unchanged, and `_baseline_rosebud_original/` is read-only (the preflight checks both).
- Keep the PS2 render: `PIXEL = 3` (one third resolution, no antialiasing).
- Asset budget: about 10k triangles and 1024 px JPEG textures per model. After replacing a model under the same file
  name, bump `MODEL_CACHE` in `src/main.js`.
- Every arena keeps the standard footprint (30 m walkable radius, boss clamped to 26 m, cover only at 25 m and out).
- No build step, no runtime dependencies from the network. Everything the game loads lives in the repository.
- Attack timing comes from clip length, so changing an animation changes gameplay timing.
- Work on the `expansion` branch (it deploys to GitHub Pages). Do not touch `main` unless asked.

## Design rules from the owner (summary; details in `docs/01-vision.md`)

- Abilities are active moves (aimed, timed, positioned), never stat buffs, wards or hexes.
- One fixed, distinct E and C ability per fighter. No two fighters share a core mechanic.
- Each boss owns a signature mechanic no other boss has, with a learnable counter.
- Cosmetics are effects on the body, not props on the head. Never stat changes.
- Original character designs only.
- Animations are judged by eye; the Shinobi's and Samurai's original runs stay.

## Where things are

`index.html` loads `src/main.js`. Game code is in `src/`, tests in `tests/`, assets in `assets/`, vendored libraries
in `vendor/`, documents in `docs/`. See [`docs/07-architecture.md`](docs/07-architecture.md).

## When you finish a change

- Run the tests and the preflight; playtest anything visual.
- Update the matching document in `docs/` (and the implementation notes for engineering detail) in the same commit.
- Write commit messages that describe the change as a player would notice it.
