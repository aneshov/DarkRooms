# Art direction

## The target

Early-2000s console and MMO nights: a PS2-era Soulslike under a big moon. The reference images in
`assets/references/` define it: starry indigo-violet skies, a large moon, cold moonlit grey-blue flagstones, mossy teal
ground, fog, and the key art `Dark_Rooms_Clash_In_The_Ruined_Arena.jpg`. Match new art and lighting to these.

## Rules of the look

- **Low resolution on purpose.** The scene renders at one third of the screen resolution with no antialiasing
  (`PIXEL = 3` in `src/main.js`). Keep it. Detail that only shows at full resolution is wasted.
- **Palette:** cold blues and violets carry the scene; warm colours (torch orange, ember, gold, blood red) are
  accents only, used to draw the eye to fire, danger and rewards.
- **Lighting:** moonlight plus a few warm practical lights (braziers, lamps, the boss's own glow), with fog for depth.
- **Readable silhouettes:** at one third resolution, a boss and his attack must read from shape and motion alone.
- **Effects** are additive glows, trails, rings and motes in the fighter's or boss's colours. They must never hide
  a telegraph or fill the screen.

## Characters and models

- Generated with **Meshy** (image-to-image and text-to-3D, using the reference images as style references), then
  rigged in Meshy.
- **Budget:** about 10k triangles per model and 1024 px JPEG textures. More is invisible at this resolution and costs
  download time.
- **Original designs.** Inspired by genres (dark fantasy, gothic, folklore, cosmic horror), never a copy of a
  specific existing character.
- **Animation:** clips are borrowed from shared source rigs and retargeted, or made natively on the character's own
  rig (Meshy library and text-to-motion). Every clip is checked by eye from the side, the back and the game camera:
  the fighter faces the target, swings land on the fast frame, feet do not slide, hips do not sink.
- **Weapons** are separate props seated in the hand by a shared grip system, so every clip holds them correctly.

## Arenas

Each boss has his own arena with the same 30 m footprint and its own palette and phase-two change:

| Arena | Boss | Mood |
| --- | --- | --- |
| The Dark Rooms (hub) | Menus | A moonlit ruin, tinted toward the boss being browsed |
| The Ashen Throne | Morgrath | Roofless gothic hall, ember sigil, braziers, his throne |
| The Weeping Glade | Vesperine | Forest clearing, rune circle, great trees, wisps |
| The Frozen Maw | Ymir | Frozen lake, glacier cliffs, ice spires, aurora; a blizzard in phase two |
| The Drowned Cloister | Caelum | Flooded flagstones, arched columns, an eclipse that turns total |
| The Field of Cairns | Vorhal | Graves and cairns, bells, bone |
| The Lamplit Square | Ossian | Half-timbered townhouses with warm windows and lantern strings, six iron lamp posts pooling light on the cobbles, a church spire; darkness when he snuffs them |
| The Stopped Belfry | Velmoor | A clock-face court ringed by a pillared arcade with bells frozen mid-swing and brass gears; the hands run backwards and the bells sway in phase two |
| The Starless Reach | Noctael | A star-chart disc in the void under a black hole that swells |

Arenas are built procedurally in code (`src/arena.js`) with a few textures, which keeps downloads small.

## UI

- **Fonts:** Press Start 2P (the pixel font for menus, HUD and titles), VT323 (descriptions and story text),
  Pirata One and EB Garamond as fallbacks. All are bundled locally.
- **HUD:** thin health (red), stamina (green) and ultimate bars at the top left, the boss bar centred at the bottom,
  ability cooldowns under the bars, control hints at the top right.
- **Big moments** get a Souls-style title card: the boss intro, "phase two", and the victory card.

## Cosmetics (vestments)

- A vestment is an alternate look earned in play: a gradient-map recolour over the model's own shading plus a soft
  coloured rim, optionally a body pattern (golden seams, molten cracks, a starry sky, sweeping bands, a phantom
  flicker) and effects around the body (motes, orbiting wisps, afterimages).
- **Body effects, not hats.** Literal head props (crowns, cogs, lanterns, candles) were removed because they looked
  silly. A few shaped effects remain (horns, a halo, a crescent moon) where they read as part of the silhouette.
- Never a stat change.
