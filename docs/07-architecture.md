# Architecture

## Principles

- **Static files, no build step, no npm.** The browser loads ES modules directly through an import map in
  `index.html`. Anything that needs a bundler or a server does not belong in the game.
- **Everything is local.** three.js, Rapier physics and the fonts are vendored in `vendor/`; the game runs offline
  from `python3 serve.py` and online from GitHub Pages.
- **Data-driven content.** Fighters (`src/classes.js`) and bosses (`src/boss.js`) are mostly data: stats, moves,
  timings, sounds. Engine code interprets them.
- **The Rosebud starter is a library.** `rosie/roseblox.js` (world, physics, third-person player) stays unchanged;
  the game works around it (for example, mouse sensitivity is applied by rescaling input before it reaches it).

## Layout

```
index.html          entry page: import map, DOM, HUD and all CSS; loads src/main.js
src/                game code
  main.js           bootstrap, loading, menus and select screens, player combat, ultimates, HUD, main loop
  classes.js        the eleven fighters: stats, attacks, abilities, models, animation sources, Abilities text
  boss.js           the eight bosses: move data, AI tables, signature mechanics, the Boss state machine
  boss-ai.js        attack selection (distance bands, weights, cooldowns, combos)
  arena.js          the nine procedural arenas behind one buildArena() API
  horde.js          the Long Night's wave enemies (pooled clones, spawn queue)
  combat-rules.js   input buffering, recovery and cancel windows, melee arcs
  combat-resources.js  stamina and ultimate meter rules
  progression.js    profile, mastery, vows, depths, vestments, modes' records (pure logic, no DOM)
  retarget.js       copying animation clips between rigs, strike marks, animation followers
  prowl.js          the Unbound form's low, level run, baked from her run at load
  blade-edge.js     turning a two-handed sword in the hands so its edge leads each cut
  weapon-grip.js    seating weapons in hands and correcting wrists across clips
  two-hand.js       off-hand IK for two-handed weapons
  spells.js         projectile looks and pooled hit effects
  vestment-fx.js    cosmetic looks: recolour shader, body patterns, auras, afterimages
  audio.js          Web Audio playback, panning, reverb, ducking
  gamepad.js        controller polling and menu navigation
rosie/, rosebud/    the Rosebud starter kit's helper and page defaults (unchanged)
assets/             models, textures, music, sound effects, reference images
vendor/             three.js 0.184, Rapier 0.20, fonts
tests/              Node tests (no packages)
scripts/            developer tools (balance report)
skills/             the reusable playtest skill and its preflight script
docs/               these documents
_baseline_rosebud_original/  read-only copy of the original Rosebud files with checksums
```

Asset paths in code are relative to the page (`assets/...`, `vendor/...`), so `index.html` must stay at the root.

## How a session runs

1. `index.html` loads `src/main.js`. The main menu shows over the hub arena.
2. Fighter select loads the chosen fighter's model and retargets its animation clips onto it.
3. Boss select streams in only the browsed boss (`FOE_LOADERS`); during a run, the next boss loads in the background
   and finished ones are freed.
4. "Enter Arena" builds the boss's arena, starts his music and the fight loop: input, player state, boss AI and
   moves, hazards, effects, HUD, camera, render at one third resolution.
5. The results card records the fight once in the profile and offers retry, the next depth or a new fighter.

Models are cached in the browser's Cache Storage (`dark-rooms-models-vN` in `src/main.js`). After replacing a model
under the same file name, bump that version.

## Adding content

- **A fighter:** see the checklist in `03-fighters.md`.
- **A boss:** see the checklist in `04-bosses.md`.
- **A cosmetic:** a vestment entry in `src/progression.js` (unlock rule and tone) and, if needed, an effect in
  `src/vestment-fx.js`.
- **A mode:** reuse the run chaining used by the Gauntlet, Endless Descent and Long Night in `src/main.js`, keep its
  record logic in `src/progression.js` with tests, and give it its own select-screen art.

## Testing

```bash
for t in tests/*.test.mjs; do node --experimental-vm-modules $t; done
python3 skills/darkrooms-playtest/scripts/check_project.py --project .
node scripts/balance-report.mjs
```

- Unit tests cover the boss AI (seeded), combat rules and resources, progression, aiming, weapon grips, two-handed
  IK and the Blood Moon form, several on the real model files.
- The preflight checks every referenced file, the model containers and the Rosebud baseline checksums.
- **Automated tests cannot judge feel.** Animation, readability and fun need a browser playtest, and visual changes
  are judged from rendered frames from the side, the back and the game camera.

## Deployment

- The game is hosted on GitHub Pages from the `expansion` branch: https://aneshov.github.io/DarkRooms/
- `.nojekyll` makes Pages serve the files as they are. A push to `expansion` redeploys in a minute or two.
- `main` holds an older snapshot. Work happens on `expansion`.

## Conventions

- Commit messages describe the change as a player would notice it.
- Run the tests before committing. Update the relevant document in `docs/` in the same commit.
- Keep the asset budget (about 10k triangles, 1024 px JPEG textures) and the PS2 render settings.
- Do not edit `_baseline_rosebud_original/` or `rosie/roseblox.js`.
