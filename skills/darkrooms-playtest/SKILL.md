---
name: darkrooms-playtest
description: Playtest the local Dark Rooms three.js boss-fight project after changes to combat, fighters, bosses, animation, weapons, assets, menus, or loading. Combine file and HTTP checks with observed browser gameplay and report exactly what was exercised.
---

# Dark Rooms Playtest

Work in the user's Dark Rooms checkout. Read its `AGENTS.md` and `docs/` (especially `docs/reference/implementation-notes.md`) for current controls,
asset conventions, and protected files; do not assume a fixed absolute project path.
Locate it from the current workspace, or use the path the user supplies.

## Choose the pass

Scale the pass to the request and changed behavior. A focused fix normally needs
the affected fighters/bosses and one representative fight; do not repeat all
matchups for a menu-only change. For a broad regression pass, cover all seven
fighter previews, both boss previews, the affected class extras, and melee and
ranged combat. State which fighter/boss combinations were actually played.

Useful representatives are Knight versus Morgrath for melee and Mage versus
Vesperine for ranged combat. Include Necromancer summons, Golem boulder form,
Fairy float, and Samurai/Werewolf double-jumps when those systems change.

## File and server preflight

Run the bundled standard-library checker, substituting the checkout path:

```bash
python3 <skill-dir>/scripts/check_project.py --project <project-dir>
```

It checks literal runtime asset/module references, import-map destinations, GLB
container integrity, the original baseline checksums, and the unchanged Roseblox
library. It does not run JavaScript or prove a model renders correctly.

Reuse a confirmed server for this checkout or start `python3 serve.py PORT` from
the project. Inspect occupied ports rather than terminating someone else's server.
Use the server's actual URL; localhost:8081 has been used when 8080 was occupied.
With the server available, repeat the checker with `--url http://localhost:PORT`.
This adds HEAD/MIME checks and an audio byte-range check; it only contacts loopback.

Use `--json` for a machine-readable report. If saving reports, put them in the
project's ignored `.playtest-artifacts/` directory. Do not add Node or browser
packages to the game just to run this workflow.

## Observe the game

Use the available browser/computer tools and their documented input methods.
If tab automation is unavailable, native browser controls may still work.
The game requires HTTP, WebGL, focus, and a user gesture for audio/pointer lock.

- Observe loading and the chosen fighter/boss previews; inspect console/server
  failures because missing models can silently fall back instead of stopping startup.
- Enter an actual fight. Exercise the changed action, confirm its visible result,
  and inspect the relevant health/stamina/flask/ultimate feedback. For combat work,
  include an attack that lands and a defensive action rather than only opening the arena.
- For grip/animation work, inspect idle, locomotion, and attack contact from useful
  angles. `_animlab.html` is a developer viewer; its player and boss grips share
  `weapon-grip.js`. It has a `window.lab` API but no ordinary UI controls, so use
  documented browser execution tools if available or a temporary local inspection
  page. Clean up only inspection files created for the current test.
- For deeper combat changes, observe the boss's second phase and exercise death/
  retry or victory as relevant. Test ultimates by earning charge normally unless
  the user requested an instrumented test. Label any debug-assisted checks.
- Pause between observations when tool latency would leave the character exposed.
  Leave the game paused or on a completed menu when finished.

Keep the PS2 rendering configuration and gameplay balance intact during tests.
The imported skins have no finger joints; grips shape cloned hand geometry at
runtime. Changing that helper must not mutate the cached/shared skin geometry.
Replacing a GLB under the same name needs the cache handling described in `docs/reference/implementation-notes.md`;
a runtime-only grip-code change does not require replacing cached assets.

## Report evidence

Separate file/HTTP results from observed gameplay. Name the matchups and actions
checked, then list reproducible failures and anything not exercised. A preview of
seven fighters is not evidence that all fourteen matchups work. Only claim sound,
pointer-lock mouse look, ultimates, phase two, death/retry, or victory when actually
observed; mark unavailable checks as not run. Do not invent results when browser
access is blocked—finish the independent preflight and explain the specific limit.
