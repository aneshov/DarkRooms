# AGENTS.md

## Project summary and core loop
Read the boss's wind-up, then dodge, jump or back away. Punish the recovery with light or heavy attacks while watching your stamina, and drink a flask when you need to. At 50% health he becomes enraged, attacks faster and adds a leap-and-nova combo with shockwaves you can jump over.

## How to play / controls
You start in the ruined arena facing Morgrath, the Ashen Warden. Watch his wind-ups, then dodge through his attacks or jump over them and hit back in the openings. Heavy hits wear down his poise; when it breaks he staggers and takes extra damage. Bring his health to zero to win.
Controls: WASD to move, mouse to look, Shift to run, Space to jump, Q or C to dodge-roll (with invincibility frames), left click for a light attack, right click for a heavy attack, R to drink a healing flask, Esc to pause.

## Important files
- `/index.html` — entry point: importmap, canvas/DOM shell, script bootstrap
- `/rosebud/game-defaults.css` — project file
- `/rosebud/game-defaults.js` — game module
- `/rosie/README.md` — Rosie pre-built helper module
- `/rosie/roseblox.js` — Rosie pre-built helper module
- `/art_direction.md` — visual direction used for generated art
- `/sound_direction.md` — audio direction used for generated sound
- `/arena.js` — game module
- `/boss.js` — game module
- `/main.js` — game bootstrap and main loop

## Assets and audio
Images: `assets/arena-stone.webp`, `assets/ashen-sky.webp`
Models: `assets/models/ashen-warden-boss.glb`, `assets/models/knight-longsword.glb`, `assets/models/tarnished-knight.glb`
Audio: `assets/audio/boss-slam.mp3`, `assets/audio/boss-theme.mp3`, `assets/audio/sword-hit.mp3`
Sound direction: - Music: epic dark choir + low strings boss theme, tense, loopable. - SFX: sword slash impact on armor; heavy boss ground slam.
Playback note: reference media as `assets/...`; browsers start audio only after the first user gesture.

## Notes for future edits
Scale: 1 unit = 1 m, the arena radius is 30, the player spawns at [0,0.2,14] and the boss at [0,0,-10]. The player uses roseblox in third person. The sword is a procedural pivot on player.visual, and body animation comes from the hero's clips through playClip(). The boss (boss.js) is not a roseblox NPC: it is a manual state machine on a kinematic capsule. MOVES and COMBOS_P1/P2 define the attacks, and pose-group rotations animate them. arena.js builds the floor, walls, pillars, torches and embers.

## Final validation status
Static: 0 blocking, 28 advisory; overall clean. Runtime behavior was not checked during generation.
Finished via the `finish` tool.
