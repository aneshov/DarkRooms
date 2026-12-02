<div align="center">

# Dark Rooms

**A PS2-style Soulslike boss rush that runs in your browser.**

Read the wind-up, dodge through it, punish the opening.

[![Play in browser](https://img.shields.io/badge/▶_Play_in_browser-aneshov.github.io%2FDarkRooms-7b5cff?style=for-the-badge)](https://aneshov.github.io/DarkRooms/)

![three.js](https://img.shields.io/badge/three.js-0.184-black?logo=three.js)
![JavaScript](https://img.shields.io/badge/JavaScript-ES_modules-f7df1e?logo=javascript&logoColor=black)
![Rapier](https://img.shields.io/badge/physics-Rapier-3b82f6)
![No build step](https://img.shields.io/badge/build_step-none-22c55e)

![Dark Rooms title screen](docs/media/title.jpg)

</div>

## About

Dark Rooms started as an entry to the **Munich Game Jam**, sponsored by **ElevenLabs**, **Meshy** and **Rosebud.ai**, and was developed much further afterwards with AI coding agents (Claude Code and Codex).

Pick a fighter, pick a boss, and learn him. Every boss has his own moveset, arena, music and voice, and turns faster and meaner at half health.

- **11 fighters**, each with a light and heavy attack, two active abilities and an ultimate: Knight, Samurai, Mage, Necromancer, Golem, Fairy, Ghoul, Symbiote, Shinobi, Werewolf and Plague Doctor.
- **8 bosses**, each with a mechanic no other boss has: fire on the ground, homing curses, freezing ice spikes, a parrying duelist with a shadow clone, a skeleton horde, lights that go out, rewinding time, and black holes that pull you in.
- **Game modes:** single fights, the Gauntlet (all eight in a row), the Endless Descent (random foes with run-long boons), the Long Night (twenty waves of hordes and bosses) and a Daily Trial with modifiers seeded by the date.
- **Progression:** mastery per fighter, unlockable difficulty depths, vows and cosmetic vestments, saved in the browser.
- **Keyboard and mouse or a gamepad.**

<table>
  <tr>
    <td><img src="docs/media/ymir.jpg" alt="Samurai fighting Ymir, the Frost Giant"></td>
    <td><img src="docs/media/ymir-spikes.jpg" alt="Ymir's ice spikes erupting in the Frozen Maw"></td>
  </tr>
  <tr>
    <td><img src="docs/media/fighter-select.jpg" alt="Fighter select"></td>
    <td><img src="docs/media/noctael.jpg" alt="The Symbiote facing Noctael, the Starless"></td>
  </tr>
</table>

## Controls

| Action | Keyboard and mouse | Gamepad |
| --- | --- | --- |
| Move / look | WASD / mouse | Left stick / right stick |
| Light / heavy attack | Left click / right click (or J / K) | RB / RT |
| Dodge (hold to sprint) | Shift | B |
| Jump | Space | A |
| Abilities | E and C | LB and LT |
| Ultimate | F | Y |
| Drink a flask | R | X |
| Lock on (holds the camera on the target) | Q (in horde waves the mouse wheel switches target) | R3 |
| Pause | Esc | Start |
| Menus | W / A / S / D to move, J or K to press, Esc back | D-pad, A, B |

## How it's built

- **Plain ES modules and three.js, no build step.** `index.html` loads `src/main.js` and everything is served as static files, so the game is hosted for free on GitHub Pages.
- **Boss AI** (`src/boss-ai.js`): weighted attack strings per distance band, cooldowns on big moves, no immediate repeats and randomised combo extensions, covered by seeded, deterministic tests.
- **Animation:** clips are retargeted from source rigs onto each character at load (`src/retarget.js`), with weapon grip correction and two-handed IK for the off hand.
- **Streaming:** bosses load one at a time, and the next one in a run loads in the background during the current fight.
- **The PS2 look:** the scene renders at a third of the screen resolution without antialiasing, and every model keeps to about 10k triangles and 1024 px textures.
- **Assets:** characters, bosses and textures were generated and rigged with Meshy. Sound effects, boss voices and the boss themes were generated with ElevenLabs, then processed offline.

```
index.html      entry page (HUD and all CSS)
src/            game code: main loop, bosses, arenas, classes, combat rules, audio, effects
tests/          Node tests (boss AI, combat rules, progression, rigs and weapon grips)
assets/         models, textures, music and sound effects
vendor/         local copies of three.js, Rapier and the fonts
rosie/          the Rosebud starter kit's world and player helper (unchanged)
docs/           vision, game design, fighters, bosses, art, audio, architecture, history
```

## Documentation

The design and technical documents are in [`docs/`](docs/README.md): the vision and design rules, the fighters and
bosses, art and audio direction, the architecture and the project's history.

## Run it locally

The game must be served over HTTP; opening `index.html` from disk does not work. Python 3 is enough:

```bash
python3 serve.py          # then open http://localhost:8080
```

Run the tests with Node:

```bash
for t in tests/*.test.mjs; do node --experimental-vm-modules $t; done
```

## Credits

- Started at the **Munich Game Jam**, sponsored by ElevenLabs, Meshy and Rosebud.ai.
- Starter kit: [Rosebud.ai](https://rosebud.ai). Engine: [three.js](https://threejs.org) and [Rapier](https://rapier.rs).
- 3D models and textures: [Meshy](https://www.meshy.ai). Sound, voices and music: [ElevenLabs](https://elevenlabs.io).
- Fonts: Press Start 2P, VT323, Pirata One and EB Garamond (Google Fonts).
- Developed with AI coding agents: Claude Code and Codex.

## License

Copyright (c) 2026 Aleksandar Neshov. **All rights reserved.** You are welcome to play the game and read the code,
but you may not copy, reupload or reuse any part of it without written permission. See [LICENSE](LICENSE) for the
full terms and the third-party components that keep their own licenses.
