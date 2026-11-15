# AGENTS.md

## Project summary
Dark Rooms is a PS2-style Soulslike boss fight in the browser, migrated from Rosebud to this local folder. It is a static ES-module three.js game with no build step and no Node dependency. Pick one of seven fighters, pick a boss, then read the boss's wind-ups, dodge, and punish the recovery while managing stamina and flasks. At 50% health the boss enters a faster second phase.

## Running it
```bash
python3 serve.py          # http://localhost:8080
python3 serve.py 9000     # another port
```
`serve.py` is a dependency-free static server (no caching, byte-range support). The game must be served over HTTP; opening `index.html` from disk does not work. Everything is local, so it runs without internet.

## Flow and controls
1. Fighter select: Knight, Samurai, Mage, Necromancer, Golem, Fairy, Werewolf.
2. Boss select: Morgrath, the Fallen Knight, or Vesperine, the Hollow Witch.
3. "Enter Arena" starts the fight. Dying or winning offers a retry or "Change Class", which reloads the page.

- Menus: A / D or the arrow keys to browse, Enter or Space to select.
- Fight: WASD move, mouse look, Space jump, Shift dodge-roll (invincibility frames), left click light attack, right click heavy attack, Q lock-on, R flask, F ultimate (charges after 20 hits), Esc pause.
- Class extras: Samurai and Werewolf double-jump, Golem holds Space to roll as a boulder, Fairy floats.

## Important files
- `index.html` — entry point: importmap, DOM and HUD shell, all CSS.
- `main.js` — bootstrap, loading, select screens, player combat, ultimates, HUD, main loop.
- `classes.js` — the seven playable classes: stats, attacks, model, weapon and animation-source paths.
- `boss.js` — both bosses (`WARDEN`, `WITCH`). Not a roseblox NPC: a manual state machine on a kinematic capsule.
- `arena.js` — floor, walls, pillars, torches, embers.
- `retarget.js` — copies animation clips from one rig onto another.
- `weapon-grip.js` — shared player/boss weapon attachment, handle centring, closed finger geometry and wrist alignment.
- `rosie/roseblox.js` — Rosebud's pre-built helper (world, physics, third-person player). Treat as a library; it is unchanged from Rosebud.
- `rosebud/game-defaults.css`, `rosebud/game-defaults.js` — Rosebud page defaults.
- `serve.py` — local dev server.
- `art_direction.md`, `sound_direction.md` — original visual and audio direction.

## Assets
- `assets/teal-stone.webp` (arena floor and walls), `assets/starry-night-sky.webp` (sky).
- `assets/audio/` — `boss-theme.mp3`, `sword-hit.mp3`, `boss-slam.mp3`, and the title music `crown_of_mirth_2026-11-14t154354.mp3`. Browsers start audio only after the first user gesture.
- `assets/models/` — only files the code references (27 GLBs). Every model path is a string literal in `classes.js` or `main.js`; none are built at runtime.
  - Skins: the `Meshy_AI_ps2_*` and `ps2_*_rigged.glb` files are what the player sees.
  - Animation sources: `blue-knight.glb`, `samurai-rig2.glb`, `mage-rig.glb`, `necromancer-rig2.glb`, `golem-rig2.glb`, `fairy-rig.glb`, `werewolf-rig.glb`, `violet-warden-boss.glb`, `hollow-witch-boss.glb`. They are never shown; their clips are retargeted onto the skins. `class-skeleton.glb` is the Necromancer's thrall.
  - Weapons and props load when a fight starts, not on the title screen.

## Other folders
- `vendor/` — local copies of three 0.184.0 (core, GLTFLoader, DRACOLoader, SkeletonUtils, BufferGeometryUtils, meshopt and Draco decoders), `@dimforge/rapier3d-compat` 0.20.0, and the four Google Fonts. The importmap in `index.html` points `three`, `three/addons/` and the esm.sh Rapier URL that `rosie/roseblox.js` imports at these files.
- `_archive/models/` — unused drafts, duplicates, high-poly originals and Meshy zips moved out of `assets/models/`. Nothing loads from here. To use one, move it back and reference it from `classes.js` or `main.js`.
- `_baseline_rosebud_original/` — read-only copy of the 13 source files exactly as they came from Rosebud, with `SHA256SUMS`. Do not edit.

## Notes for future edits
- Scale: 1 unit = 1 m. Arena radius is 30, the player spawns at [0, 0.2, 14], the boss at [0, 0, -10].
- The PS2 look comes from rendering at one third resolution (`PIXEL = 3` in `main.js`) without antialiasing. Keep it.
- Attack duration is derived from the animation clip length, so changing an animation source changes gameplay timing.
- Weapon `grip` / `weaponDrop` is measured from the bottom of the fitted prop. `weapon-grip.js` centres the actual shaft at that height, closes a cloned copy of the weapon hand, and applies a bounded wrist correction to its clips. `gripAim` (fighters) / `grip.dir` (bosses) sets the desired ready-stance direction. Keep the animation lab on this shared helper; do not duplicate attachment code.
- Models are cached in browser Cache Storage under `dark-rooms-models-v1`, keyed by URL. After replacing a model under the same filename, bump that name in `main.js` or clear site data for localhost.
- A missing model or sound does not block loading: `loadModel` resolves to `null` and audio playback errors are swallowed. Check the server log for 404s when something is silently absent.
- Embers are untextured points and render as squares. That is original behavior.
- Git tracks the runnable game, required assets/vendor files and the original baseline. `_archive/` (unused drafts) and `.playtest-artifacts/` are ignored. No remote is configured by default.
- The reusable playtest skill is maintained in `skills/darkrooms-playtest/` and installed in the user's Codex skills folder. Its standard-library preflight checks files, GLB containers, baseline checksums and optional localhost HTTP serving; browser gameplay is a separate check. Invoke it with `$darkrooms-playtest`.

## Validation status
Checked in a browser on the local server: cold load with no failed requests and no console errors, all requests served from localhost, all seven fighters and both bosses render, and combat runs end to end (Knight vs Morgrath, Necromancer vs Vesperine). Not checked by automation: mouse look under pointer lock, audible sound, the ultimates, the win screen.
