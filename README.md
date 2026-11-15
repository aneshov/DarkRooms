# Dark Rooms

A local, PS2-style browser boss fight built with three.js. All runtime assets and
libraries are included; there is no build step or package installation.

```bash
python3 serve.py
```

Open http://localhost:8080. To use another port, run `python3 serve.py 8081`.
See [AGENTS.md](AGENTS.md) for controls, project structure, and editing constraints.

## Version control

The repository includes the runnable game, assets, vendored libraries, and the
unchanged Rosebud baseline. `_archive/` and local playtest reports are ignored.

Use `git status` and `git diff` to review changes, and `git log --oneline` to see
saved checkpoints. This is a local repository; no remote hosting is configured.

## Playtesting

The reusable skill's source is in [skills/darkrooms-playtest](skills/darkrooms-playtest/SKILL.md).
Invoke it in Codex with `$darkrooms-playtest` and describe what changed.

The file preflight also runs directly, using only Python's standard library:

```bash
python3 skills/darkrooms-playtest/scripts/check_project.py --project .
python3 skills/darkrooms-playtest/scripts/check_project.py --project . --url http://localhost:8080
```

This checks local references, GLB containers, baseline checksums, and optional
HTTP serving. Rendering, controls, sound, and combat need the browser pass in the skill.
