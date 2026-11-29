# Audio direction

## The sound of the game

Dark, heavy and a little lo-fi, like a PS2 game: a dull top end on effects, big reverberant rooms, boss voices that
sound larger than human. Every boss sounds like his place.

## Music

- **Title:** "Crown of Mirth" (`assets/audio/crown_of_mirth_2026-11-14t154354.mp3`).
- **One looping theme per boss** in `assets/audio/music/<boss key>.m4a`, generated with ElevenLabs Music, encoded at
  96 kbps (about 1 MB each), with the end crossfaded into the start so it loops cleanly. The track switches with the
  foe. A new boss needs a theme.
- Music ducks under boss voice lines.

## Sound effects

- About 80 effects and voice lines in `assets/audio/sfx/`, generated with ElevenLabs, then trimmed, levelled and
  encoded offline as mono AAC (22 kHz for effects, the PS2's dull top end; 32 kHz for voices).
- Played through Web Audio (`src/audio.js`) with slight pitch variation, stereo panning from the camera, a shared
  synthetic room reverb per boss arena and bus compression.
- **Per fighter:** a kit of swing or cast, hit and ultimate sounds, timed with the motion (`KIT` in `src/main.js`).
- **Per boss:** move start, whoosh and impact sounds, his signature sounds (snuff and flare, rewind and shatter, black
  hole and inhale) and stagger, phase and death sounds (`sfx` table in each boss definition).
- A fight loads only the shared set, its fighter's kit and its boss's sounds.
- Sound must never break the game: every playback is wrapped so a missing or failed sound is silent, not an error.

## Boss voices

Each boss speaks three lines: an intro, a phase-two line and a death line. Voices come from the ElevenLabs voice
library and are processed offline into stereo, with a treatment that fits the boss:

| Boss | Voice | Treatment |
| --- | --- | --- |
| Morgrath | "Bloodgrin" | Pitched down, a sub-octave demonic layer, saturation, stone-hall reverb |
| Vesperine | "Kayla – Evil Witch" | Ghostly harmonies a fifth above and below, chorus, ping-pong echoes |
| Ymir | "Grav – Deep, Dark & Sinister" | Deeper, a long glacier-hall reverb and a faint crystalline shimmer |
| Caelum | "Blackwood — Posh British Villain" | Cold cloister reverb, a whispered double a fourth below, reversed swells |
| Ossian | "Declan Graves" | An iron-cage resonance and a faint flame hiss in a stone square |
| Velmoor | "Silent Systemus" | A long belfry reverb and ticking half-second echoes |
| Noctael | "Lord Nyx" | Pitched down, a sub-octave shadow, reversed swells and a dark 4 s reverb |

Voices are played nearly dry in the game because the reverb is already baked in.

## Rules

- Generated audio is checked by ear. If a generation misses (the Event Horizon inhale had none), fix it by
  synthesis or editing rather than shipping it as is. Effects that cannot be made to sound right are left out (the
  Fairy's float has no sound).
- Browsers only start audio after the first click or key press. Never rely on sound before that.
