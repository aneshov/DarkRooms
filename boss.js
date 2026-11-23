import * as THREE from 'three';
import { fitModel } from './rosie/roseblox.js';
import { attachWeapon, holdWeaponStance } from './weapon-grip.js';
import { STRIKE, strikeClipTime, isGestureClip } from './retarget.js';
import { chooseAttack } from './boss-ai.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const DEG = Math.PI / 180;

// shape: 'arc' (cone/ring), 'line' (rectangle in front), 'circle' (around a point)
const MOVES = {
  slashR: { type: 'swing', clip: 'Sword_Regular_A', dir: 1, wind: 0.6, act: 0.22, rec: 0.35, range: 6, arc: 150 * DEG, dmg: 22, lunge: 8 },
  slashL: { type: 'swing', clip: 'Sword_Regular_B', dir: -1, wind: 0.42, act: 0.22, rec: 0.4, range: 6, arc: 150 * DEG, dmg: 22, lunge: 8 },
  overhead: { type: 'overhead', clip: 'Sword_Attack', shape: 'line', width: 2.6, wind: 0.85, act: 0.2, rec: 0.65, range: 8, dmg: 38, lunge: 6 },
  delayed: { type: 'overhead', clip: 'Sword_Attack', shape: 'line', width: 2.6, wind: 1.6, act: 0.2, rec: 0.8, range: 8, dmg: 42, lunge: 6 },
  spin: { type: 'spin', clip: 'Sword_Regular_C', wind: 0.75, act: 0.55, rec: 0.7, range: 6.5, arc: Math.PI * 2, dmg: 30, lunge: 3 },
  dash: { type: 'dash', clip: 'Sword_Dash', shape: 'line', width: 3, wind: 0.5, act: 0.4, rec: 0.5, range: 10, dmg: 28, lunge: 22 },
  leap: { type: 'leap', clip: 'NinjaJump_Start', wind: 0.55, act: 0.55, rec: 0.7, range: 5.5, dmg: 40 },
  // His own: fire. The greatsword drags a wall of flame along the floor toward you (low: jump it or roll
  // through it), and the eruption chases you with geysers that leave the ground burning.
  flamewave: { type: 'firewave', clip: 'Sword_Attack', shape: 'line', width: 4.2, wind: 0.8, act: 0.2, rec: 0.6, range: 24, dmg: 26, lunge: 2, speed: 15 },
  eruption: { type: 'eruption', clip: 'Sword_Attack', wind: 1.0, act: 0.2, rec: 0.9, dmg: 28, count: 5, every: 0.42, delay: 0.75, radius: 2.1 },
};

// Weighted attack strings (see boss-ai.js). w: weight per band (close < bands.close m, mid, far, and
// behind = close but at his back). tail: optional follow-ups, each rolled in turn; 'a|b' = either move.
// phase: 2 for moves he only learns once enraged (phase-1 strings stay available in phase 2).
// cooldown: seconds before the string is likely again.
const WARDEN_AI = {
  bands: { close: 4.5, far: 9 },
  punish: ['rush', 'pounce'],
  strings: [
    { id: 'twin', moves: ['slashR', 'slashL'], w: { close: 30, mid: 10 }, tail: [['overhead|delayed', 0.45]] },
    { id: 'cleave', moves: ['slashR', 'spin'], w: { close: 16, mid: 4 } },
    { id: 'hammer', moves: ['overhead'], w: { close: 14, mid: 16 }, tail: [['slashL|delayed', 0.5]] },
    { id: 'feint', moves: ['delayed'], w: { close: 10, mid: 12 }, tail: [['slashR', 0.35]] },
    { id: 'whirl', moves: ['spin'], w: { close: 8, behind: 60 } },
    { id: 'turn', moves: ['slashL|slashR'], w: { behind: 40 } },
    { id: 'rush', moves: ['dash'], w: { mid: 22, far: 26 }, tail: [['slashL|slashR', 0.55]] },
    { id: 'pounce', moves: ['leap'], w: { mid: 10, far: 24 }, tail: [['slashR|spin', 0.4]] },
    { id: 'wave', moves: ['flamewave'], w: { mid: 8, far: 22 }, tail: [['dash', 0.35]] },
    { id: 'geysers', moves: ['eruption'], w: { mid: 5, far: 9 }, cooldown: 18 },
    // Enraged
    { id: 'flurry', moves: ['slashR', 'slashL', 'slashR'], w: { close: 24 }, tail: [['spin|overhead', 0.6]], phase: 2 },
    { id: 'inferno', moves: ['leap', 'eruption'], w: { mid: 16, far: 20 }, phase: 2, cooldown: 12 },
    { id: 'wave2', moves: ['flamewave', 'flamewave'], w: { mid: 6, far: 18 }, tail: [['dash|leap', 0.5]], phase: 2 },
    { id: 'mixup', moves: ['delayed', 'slashL', 'overhead'], w: { close: 12, mid: 6 }, phase: 2 },
    { id: 'brand', moves: ['spin', 'flamewave'], w: { close: 6 }, phase: 2, cooldown: 12 },
  ],
};

// ---------- Boss profiles ----------
export const WARDEN = {
  key: 'warden',
  name: 'Morgrath, the Fallen Knight',
  short: 'Morgrath',
  epithet: 'The Fallen Knight',
  story: 'A knight-king who swore to guard the last flame, and devoured it instead. Now he paces his ruined hall in burning armor, cleaving anything that dares approach his throne.',
  style: 'Brutal greatsword combos that set the floor alight: burning ground, a wall of flame to leap, and geysers that hunt you.',
  height: 5.2, hp: 1400,
  arena: 'inferno', phaseText: 'The Fallen Knight is Enraged',
  // Sounds (assets/audio/sfx): start = as a move begins, whoosh = as a blow comes through, impact = when it lands
  sfx: {
    start: { leap: 'mg_leap', eruption: 'mg_charge' },
    whoosh: { swing: 'mg_swing', overhead: 'mg_swing', dash: 'mg_swing', spin: 'mg_spin', firewave: 'mg_swing', eruption: 'mg_swing' },
    impact: { overhead: 'mg_slam', leap: 'mg_slam', firewave: 'mg_ember', eruption: 'mg_slam', geyser: 'mg_nova', burn: 'mg_ember' },
    beam: 'mg_beam', rune: null, stagger: 'mg_stagger', death: 'mg_death', phase: 'mg_phase', room: 0.3,
    voice: { intro: 'vo_mg_intro', phase: 'vo_mg_phase', death: 'vo_mg_death' },
  },
  moves: MOVES, ai: WARDEN_AI,
  // Burning ground: patches left by his overheads, leaps, flame and (enraged) his dash; standing in one burns
  scorch: { dmg: 5, tick: 0.45, life: 6, color: 0xff5a14, core: 0xffc060 },
  glow: [1, 0.12, 0.05], color: 0xff3018, shotColor: 0xff5a18, beamColor: 0xff1a0a, beamCore: 0xffe0d0,
  // The greatsword's leather grip (0.32-0.60 m up the fitted prop) is lengthened to 0.44 m so his fist
  // fits between pommel and guard; weaponDrop is the middle of the lengthened grip.
  weaponH: 2.9, weaponDrop: 0.54, idleClip: 'Idle',
  // Seat the leather in the outer fist. A cuff seat runs the pommel back inside the forearm.
  // fromSource: the blade follows the line the animation rig's own sword was authored along, so every
  // swing, thrust and overhead points where the move goes (see sourceWeaponFrame). `dir` is only the
  // fallback if that measurement is unavailable.
  grip: { clip: 'Idle', dir: [-0.86, -0.48, 0.16], fit: { radius: 0.095, halfLength: 0.22, leather: [0.32, 0.6], length: 0.44 }, fist: true, holdLocomotion: true, fromSource: true },
};

// Vesperine floats, keeps her distance and drowns the arena in curses
const WITCH_MOVES = {
  orbs: { type: 'projectile', clip: 'Spell_Simple_Shoot', shape: 'line', width: 1.4, wind: 0.55, act: 0.15, rec: 0.45, range: 24, dmg: 20, count: 3, spread: 0.4, speed: 17, homing: 0.9 },
  orbs5: { type: 'projectile', clip: 'Spell_Simple_Shoot', shape: 'line', width: 1.4, wind: 0.7, act: 0.15, rec: 0.5, range: 24, dmg: 18, count: 5, spread: 0.3, speed: 19, homing: 0.6 },
  // Cursed sigils bloom under the player, then erupt into pillars of green fire
  hex: { type: 'runes', clip: 'Spell_Simple_Enter', wind: 0.6, act: 0.2, rec: 0.5, dmg: 30, count: 3, radius: 2.4, spread: 4, delay: 1.0, stagger: 0.25 },
  hexStorm: { type: 'runes', clip: 'Spell_Simple_Enter', wind: 0.9, act: 0.3, rec: 0.8, dmg: 28, count: 8, radius: 2.6, spread: 8, delay: 1.15, stagger: 0.12 },
  // Vanishes in a puff of shadow and reappears far away
  blink: { type: 'blink', clip: 'Spell_Simple_Exit', wind: 0.4, act: 0.15, rec: 0.35, range: 2.5, dmg: 0 },
  // Shockwave of dark magic when you get too close
  repel: { type: 'nova', clip: 'Spell_Simple_Shoot', wind: 0.9, act: 0.2, rec: 0.6, range: 6, dmg: 30 },
  beam: { type: 'beam', clip: 'Spell_Simple_Shoot', shape: 'line', width: 2.2, wind: 1.4, act: 1.4, rec: 0.8, range: 30, dmg: 14, tick: 0.3 },
};
export const WITCH = {
  key: 'witch',
  name: 'Vesperine, the Hollow Witch',
  short: 'Vesperine',
  epithet: 'The Hollow Witch',
  story: 'She traded her heart for the secrets of the void, and the void kept its side of the bargain. Now she drifts above the ruins, weaving curses from stolen starlight.',
  style: 'Floats out of reach: homing curses, erupting sigils, blinks and a void beam.',
  height: 4.3, hp: 1250, kite: true, hover: true,
  arena: 'glade', phaseText: 'The Hollow Witch Unravels',
  sfx: {
    start: { runes: 've_hexcharge', blink: 've_blink', beam: 've_charge' },
    whoosh: {},
    impact: { nova: 've_repel', projectile: 've_orb' },
    beam: 've_beam', rune: 've_hex', stagger: 've_stagger', death: 've_death', phase: 've_phase', room: 0.16,
    voice: { intro: 'vo_ve_intro', phase: 'vo_ve_phase', death: 'vo_ve_death' },
  },
  moves: WITCH_MOVES,
  // She keeps her distance: "close" is anywhere inside 6.5 m, where she repels or blinks away
  ai: {
    bands: { close: 6.5, far: 12 },
    punish: ['curse', 'sigils'],
    strings: [
      { id: 'repel', moves: ['repel', 'blink'], w: { close: 40, behind: 50 } },
      { id: 'escape', moves: ['blink', 'orbs'], w: { close: 22, behind: 30 } },
      { id: 'trap', moves: ['repel', 'hex'], w: { close: 18 } },
      { id: 'curse', moves: ['orbs'], w: { mid: 26, far: 26 }, tail: [['hex', 0.35]] },
      { id: 'sigils', moves: ['hex'], w: { mid: 26, far: 20 }, tail: [['orbs|hex', 0.3]] },
      { id: 'beam', moves: ['beam'], w: { mid: 4, far: 10 }, cooldown: 18 },
      // Unravelled
      { id: 'storm', moves: ['repel', 'blink', 'hexStorm'], w: { close: 26 }, phase: 2, cooldown: 10 },
      { id: 'volley', moves: ['blink', 'orbs5'], w: { close: 16, behind: 20 }, phase: 2 },
      { id: 'repelbeam', moves: ['repel', 'beam'], w: { close: 8 }, phase: 2, cooldown: 20 },
      { id: 'barrage', moves: ['orbs5'], w: { mid: 20, far: 22 }, tail: [['hex', 0.45]], phase: 2 },
      { id: 'hexfield', moves: ['hexStorm'], w: { mid: 14, far: 14 }, tail: [['orbs5', 0.3]], phase: 2, cooldown: 9 },
      { id: 'cascade', moves: ['hex', 'hex', 'orbs5'], w: { mid: 10, far: 6 }, phase: 2 },
      { id: 'blinkbeam', moves: ['blink', 'beam'], w: { far: 6 }, phase: 2, cooldown: 20 },
    ],
  },
  glow: [0.6, 0.2, 1], color: 0xa040ff, shotColor: 0xb860ff, beamColor: 0x9020ff, beamCore: 0xf0e0ff,
  // fitModel puts the staff origin at the butt, so weaponDrop is how high up the shaft she grips.
  // Tip tilts toward the player so casts read as aiming rather than a broom.
  weaponH: 2.85, weaponDrop: 1.25, idleClip: 'Spell_Simple_Idle_Loop',
  grip: { clip: 'Spell_Simple_Idle_Loop', dir: [0.08, 0.92, 0.35] },
};
// ---------- Ymir, the Frost Giant ----------
// Bare-fisted. He punishes up close with hooks and a two-handed smash, and everywhere else with ice: a
// ground slam that ripples rings of spikes outward, ruptures that run along the floor at you, spikes
// that erupt beneath you, a hurled glacier boulder, and a freezing breath.
const FROST_MOVES = {
  hookL: { type: 'swing', clip: 'Frost_SwipeL', dir: -1, wind: 0.55, act: 0.2, rec: 0.45, range: 5.6, arc: 140 * DEG, dmg: 24, lunge: 6 },
  hookR: { type: 'swing', clip: 'Frost_SwipeR', dir: 1, wind: 0.5, act: 0.2, rec: 0.55, range: 5.6, arc: 120 * DEG, dmg: 26, lunge: 7 },
  // Both fists down in front: a crushing line, and a burst of spikes where they land
  smash: { type: 'shatter', clip: 'Frost_Smash', shape: 'line', width: 3.2, wind: 1.0, act: 0.2, rec: 0.8, range: 6.5, dmg: 40, lunge: 4 },
  // Fist into the ground: rings of ice spikes ripple out around him
  slam: { type: 'quake', clip: 'Frost_Slam', wind: 1.25, act: 0.2, rec: 1.0, range: 7.2, dmg: 34, rings: [[2.4, 7], [4.1, 11], [5.8, 15]] },
  // A rupture that tears along the ground toward the player (three of them, fanned, when enraged)
  rupture: { type: 'rupture', clip: 'Frost_Smash', shape: 'line', width: 2, wind: 0.95, act: 0.2, rec: 0.7, range: 22, dmg: 30, fan: [0] },
  rupture3: { type: 'rupture', clip: 'Frost_Smash', shape: 'line', width: 2, wind: 1.05, act: 0.2, rec: 0.8, range: 22, dmg: 28, fan: [-0.38, 0, 0.38] },
  // A roar, then spikes break out beneath and around the player after a frosted warning
  impale: { type: 'impale', clip: 'Frost_Roar', wind: 0.7, act: 0.25, rec: 0.6, dmg: 32, count: 4, spread: 4.5, delay: 0.95, stagger: 0.18, radius: 1.5 },
  // Rips a boulder of ice out of the ground and hurls it; it shatters into three shards
  boulder: { type: 'projectile', clip: 'Frost_Throw', shape: 'line', width: 1.6, wind: 1.55, act: 0.15, rec: 0.55, range: 26, dmg: 30, count: 3, spread: 0.22, speed: 21, homing: 0.25 },
  leap: { type: 'leap', clip: 'Frost_Leap', wind: 0.6, act: 0.6, rec: 0.8, range: 6, dmg: 38 },
  // Freezing breath: a short wide cone of frost that chills (slows) whoever stays in it
  breath: { type: 'breath', clip: 'Frost_Roar', wind: 1.1, act: 1.5, rec: 0.8, range: 12, arc: 80 * DEG, dmg: 7, tick: 0.35 },
};
const FROST_AI = {
  bands: { close: 5, far: 10 },
  punish: ['rupture', 'pounce'],
  strings: [
    { id: 'hooks', moves: ['hookL', 'hookR'], w: { close: 30, mid: 6 }, tail: [['smash|slam', 0.4]] },
    { id: 'crush', moves: ['smash'], w: { close: 16, mid: 12 }, tail: [['hookL', 0.35]] },
    { id: 'quake', moves: ['slam'], w: { close: 16, mid: 6, behind: 50 }, cooldown: 7 },
    { id: 'turn', moves: ['hookL|hookR'], w: { behind: 30 } },
    { id: 'rupture', moves: ['rupture'], w: { mid: 22, far: 22 }, tail: [['impale', 0.3]] },
    { id: 'impale', moves: ['impale'], w: { mid: 14, far: 18 }, cooldown: 8 },
    { id: 'boulder', moves: ['boulder'], w: { mid: 6, far: 20 } },
    { id: 'pounce', moves: ['leap'], w: { mid: 10, far: 22 }, tail: [['hookR|slam', 0.4]] },
    { id: 'breath', moves: ['breath'], w: { mid: 5, far: 8 }, cooldown: 20 },
    // Enraged
    { id: 'glacier', moves: ['rupture3'], w: { mid: 20, far: 22 }, phase: 2, cooldown: 6 },
    { id: 'avalanche', moves: ['leap', 'slam'], w: { mid: 14, far: 16 }, phase: 2, cooldown: 10 },
    { id: 'fury', moves: ['hookL', 'hookR', 'smash'], w: { close: 24 }, phase: 2 },
    { id: 'tomb', moves: ['impale', 'rupture3'], w: { mid: 10, far: 10 }, phase: 2, cooldown: 9 },
  ],
};
export const FROST = {
  key: 'frost',
  name: 'Ymir, the Frost Giant',
  short: 'Ymir',
  epithet: 'The Frost Giant',
  story: 'The last of the old jotnar, he slept a thousand winters beneath the glacier until the world grew cold enough to wake him. He fights with bare fists and the ice itself: the ground splits, and the frozen dead rise as spikes.',
  style: 'Crushing fists and ice that bites: every spike, boulder and breath chills you slower, until you cannot outrun the next.',
  height: 6.4, hp: 1600,
  arena: 'frost', phaseText: 'The Frost Giant Wakes in Fury',
  moves: FROST_MOVES, ai: FROST_AI,
  roarClip: 'Frost_Roar', landClip: null, ice: true, iceShots: true, beamY: 4.6,
  // His own: Chill. Every ice blow (spikes, boulders, breath) adds a stack; each slows you (main.js)
  chill: true,
  glow: [0.25, 0.6, 1], color: 0x6fd8ff, shotColor: 0xbfefff, beamColor: 0x5fc8ff, beamCore: 0xf0fdff,
  idleClip: 'Idle',
  sfx: {
    start: { leap: 'fg_leap', breath: 'fg_breath_charge', impale: 'fg_roar', projectile: 'fg_rip' },
    whoosh: { swing: 'mg_swing', shatter: 'mg_swing', quake: 'mg_swing', rupture: 'mg_swing' },
    impact: { leap: 'fg_slam', quake: 'fg_slam', shatter: 'fg_slam', rupture: 'fg_slam', projectile: 'fg_throw' },
    beam: 'fg_breath', rune: 'fg_spike', stagger: 'fg_stagger', death: 'fg_death', phase: 'fg_phase', room: 0.26,
    voice: { intro: 'vo_fg_intro', phase: 'vo_fg_phase', death: 'vo_fg_death' },
  },
};
// ---------- Caelum, the Eclipsed Duelist ----------
// A swordsman, not a giant: fast cuts, a lunging thrust, a delayed charged slash and moon-glass crescents.
// Two mechanics of his own:
// - Riposte stance (guard): he raises the blade. Strike him in it and he parries (no damage) and counters at
//   once; wait it out and he lunges instead. Ultimates and thralls are not parried.
// - Shadow echo (phase 2): a shade of him replays everything he did a moment ago, from where he did it, with
//   live hits. You fight the present and dodge the past.
const DUELIST_MOVES = {
  cutR: { type: 'swing', clip: 'Duel_SlashR', dir: 1, wind: 0.42, act: 0.18, rec: 0.32, range: 4.8, arc: 150 * DEG, dmg: 20, lunge: 9 },
  cutL: { type: 'swing', clip: 'Duel_SlashL', dir: -1, wind: 0.36, act: 0.18, rec: 0.36, range: 4.8, arc: 150 * DEG, dmg: 20, lunge: 9 },
  // A long lunging thrust: a narrow line, read the step-in
  thrust: { type: 'dash', clip: 'Duel_Thrust', shape: 'line', width: 1.8, wind: 0.6, act: 0.3, rec: 0.5, range: 9, dmg: 28, lunge: 24 },
  judgment: { type: 'overhead', clip: 'Duel_Judgment', shape: 'line', width: 2.2, wind: 0.85, act: 0.2, rec: 0.7, range: 6.5, dmg: 34, lunge: 5 },
  // Moonlit Draw: he stands utterly still, then crosses the whole line in one cut and ends up behind you
  draw: { type: 'dash', clip: 'Duel_SlashR', shape: 'line', width: 1.7, wind: 1.3, act: 0.26, rec: 0.9, range: 13, dmg: 38, lunge: 46, through: true, startSfx: 'du_charge' },
  // The counter after a parry: fast and wide, dodgeable only on reaction
  riposte: { type: 'swing', clip: 'Duel_Upward', dir: 1, wind: 0.2, act: 0.2, rec: 0.65, range: 5.6, arc: 210 * DEG, dmg: 32, lunge: 12 },
  upward: { type: 'swing', clip: 'Duel_Upward', dir: 1, wind: 0.5, act: 0.2, rec: 0.6, range: 5.2, arc: 180 * DEG, dmg: 26, lunge: 8 },
  reap: { type: 'spin', clip: 'Duel_Reap', wind: 0.6, act: 0.45, rec: 0.6, range: 5.4, arc: Math.PI * 2, dmg: 26, lunge: 2 },
  guard: { type: 'guard', clip: 'Duel_Parry', wind: 0.35, act: 1.5, rec: 0.3, counter: 'riposte' },
  // Vanishes and steps out of the dark right behind you
  shadowstep: { type: 'blink', clip: 'Duel_Step', behind: 3.2, wind: 0.45, act: 0.1, rec: 0.15, range: 1.6 },
  crescent: { type: 'projectile', clip: 'Duel_SlashR', shape: 'line', width: 1.4, wind: 0.55, act: 0.15, rec: 0.45, range: 22, dmg: 22, count: 1, homing: 0, speed: 24 },
  crescent3: { type: 'projectile', clip: 'Duel_Judgment', shape: 'line', width: 1.4, wind: 0.75, act: 0.15, rec: 0.55, range: 22, dmg: 22, count: 3, spread: 0.3, homing: 0, speed: 22 },
};
const DUELIST_AI = {
  bands: { close: 4.5, far: 9 },
  punish: ['thrust', 'step'],
  strings: [
    { id: 'cuts', moves: ['cutR', 'cutL'], w: { close: 30, mid: 6 }, tail: [['cutR|thrust', 0.45]] },
    { id: 'judgment', moves: ['judgment'], w: { close: 14, mid: 10 }, tail: [['cutL', 0.3]] },
    { id: 'draw', moves: ['draw'], w: { close: 6, mid: 14, far: 12 }, cooldown: 9 },
    { id: 'guard', moves: ['guard', 'thrust'], w: { close: 14, mid: 10 }, cooldown: 7 },
    { id: 'thrust', moves: ['thrust'], w: { mid: 20, far: 16 }, tail: [['cutR', 0.4]] },
    { id: 'crescent', moves: ['crescent'], w: { mid: 8, far: 20 } },
    { id: 'step', moves: ['shadowstep', 'cutR'], w: { mid: 10, far: 14 }, cooldown: 6 },
    { id: 'reap', moves: ['reap'], w: { close: 10, behind: 50 }, cooldown: 5 },
    { id: 'turn', moves: ['cutL|cutR'], w: { behind: 30 } },
    // The eclipse: his shadow repeats every one of these a moment later
    { id: 'flurry', moves: ['cutR', 'cutL', 'cutR', 'reap'], w: { close: 24 }, phase: 2 },
    { id: 'twodraw', moves: ['draw', 'draw'], w: { mid: 8, far: 10 }, phase: 2, cooldown: 12 },
    { id: 'eclipse', moves: ['crescent3'], w: { mid: 14, far: 20 }, phase: 2, cooldown: 6 },
    { id: 'phantom', moves: ['shadowstep', 'judgment'], w: { mid: 12, far: 14 }, phase: 2, cooldown: 7 },
    { id: 'parry2', moves: ['guard', 'upward', 'thrust'], w: { close: 12, mid: 8 }, phase: 2, cooldown: 8 },
  ],
};
export const DUELIST = {
  key: 'duelist',
  name: 'Caelum, the Eclipsed Duelist',
  short: 'Caelum',
  epithet: 'The Eclipsed Duelist',
  story: 'The moon\'s sworn champion, he crossed blades with the eclipse itself and lost. The darkness kept his skill and grew his sword arm into black moon-glass. He still salutes before he kills.',
  style: 'Quick cuts, a riposte stance that punishes a careless swing, a drawn cut that crosses the arena, and a shadow that repeats his every move.',
  height: 2.9, hp: 1300, speed: 1.45,
  arena: 'cloister', phaseText: 'The Eclipse is Total',
  moves: DUELIST_MOVES, ai: DUELIST_AI,
  roarClip: 'Duel_Eclipse', landClip: null,
  echo: { delay: 1.1, dmgMul: 0.6, color: 0x6a48c8 },
  glow: [0.22, 0.16, 0.5], color: 0xb8b0ff, shotColor: 0xe0dcff, beamColor: 0x8a7aff, beamCore: 0xf4f0ff,
  idleClip: 'Idle',
  sfx: {
    start: { guard: 'du_guard', projectile: 'du_charge', blink: 'du_step' },
    whoosh: { swing: 'du_swing', overhead: 'du_swing', spin: 'du_swing', dash: 'du_thrust' },
    impact: { leap: 'du_impact', overhead: 'du_impact', projectile: 'du_crescent' },
    parry: 'du_parry', echo: 'du_echo',
    stagger: 'du_stagger', death: 'du_death', phase: 'du_phase', room: 0.3,
    voice: { intro: 'vo_du_intro', phase: 'vo_du_phase', death: 'vo_du_death' },
  },
};
// ---------- Vorhal, the Bone Shepherd ----------
// He fights through his flock. He tolls the grave-bell and skeletons claw up out of the ground around you;
// they are fragile but many. His long arms sweep, bone spikes tear up along the ground, and once enraged the
// bell sets every living skeleton alight: each burns a circle of soulfire, then bursts.
const SHEPHERD_MOVES = {
  clawL: { type: 'swing', clip: 'Shep_ClawL', dir: -1, wind: 0.55, act: 0.2, rec: 0.45, range: 5.4, arc: 150 * DEG, dmg: 22, lunge: 6 },
  clawR: { type: 'swing', clip: 'Shep_ClawR', dir: 1, wind: 0.5, act: 0.2, rec: 0.5, range: 5.4, arc: 150 * DEG, dmg: 22, lunge: 6 },
  raise: { type: 'raise', clip: 'Shep_Raise', wind: 1.0, act: 0.2, rec: 0.7, count: 3, extra: 2 },
  // The crook: a long bone hook flung along a line; it drags whoever it catches to his feet
  hook: { type: 'hook', clip: 'Shep_ClawR', shape: 'line', width: 1.8, wind: 0.8, act: 0.3, rec: 0.7, range: 14, dmg: 14 },
  // The grave-bell: rings of sound roll out across the whole field; jump them or roll through
  toll: { type: 'toll', clip: 'Shep_Toll', wind: 0.9, act: 0.2, rec: 0.9, dmg: 22, count: 2, gap: 0.55 },
  // He drinks his flock: every living skeleton falls to soul-ash and heals him. Thin the flock first.
  harvest: { type: 'harvest', clip: 'Shep_Raise', wind: 1.6, act: 0.3, rec: 0.9, heal: 0.025 },
  pyre: { type: 'pyre', clip: 'Shep_Toll', wind: 0.9, act: 0.2, rec: 0.8, dmg: 26, radius: 2.4 },
};
const SHEPHERD_AI = {
  bands: { close: 5, far: 10 },
  punish: ['hook'],
  strings: [
    { id: 'claws', moves: ['clawL', 'clawR'], w: { close: 28, mid: 4 }, tail: [['toll', 0.25]] },
    { id: 'turn', moves: ['clawL|clawR'], w: { behind: 30 } },
    { id: 'toll', moves: ['toll'], w: { close: 14, mid: 8, far: 8, behind: 40 }, cooldown: 7 },
    { id: 'raise', moves: ['raise'], w: { close: 8, mid: 26, far: 30 }, cooldown: 8, needs: 'room' },
    { id: 'hook', moves: ['hook'], w: { mid: 22, far: 18 }, tail: [['clawR', 0.75]] },
    { id: 'harvest', moves: ['harvest'], w: { close: 4, mid: 12, far: 14 }, cooldown: 16, needs: 'flock' },
    // Enraged: the bell burns the flock
    { id: 'pyre', moves: ['pyre'], w: { close: 18, mid: 30, far: 30 }, phase: 2, cooldown: 9, needs: 'flock' },
    { id: 'knell', moves: ['toll', 'hook'], w: { mid: 14, far: 16 }, tail: [['clawL', 0.6]], phase: 2, cooldown: 8 },
    { id: 'reaping', moves: ['hook', 'clawL', 'clawR'], w: { close: 10, mid: 12 }, phase: 2, cooldown: 6 },
    { id: 'muster', moves: ['raise', 'toll'], w: { mid: 14, far: 16 }, phase: 2, cooldown: 10, needs: 'room' },
  ],
};
export const SHEPHERD = {
  key: 'shepherd',
  name: 'Vorhal, the Bone Shepherd',
  short: 'Vorhal',
  epithet: 'The Bone Shepherd',
  story: 'He kept the dead of the valley the way a shepherd keeps sheep, and the dead learned to answer his bell. Now nothing in the Field of Cairns stays buried when he rings it.',
  style: 'Raises a shambling flock out of the graves, hooks you in with his crook, rolls the grave-bell over the field, feeds on his own dead, and when enraged burns the flock as soulfire.',
  height: 4.2, hp: 1350, speed: 0.85,
  arena: 'cairns', phaseText: 'The Bell Tolls for the Flock',
  moves: SHEPHERD_MOVES, ai: SHEPHERD_AI,
  roarClip: 'Shep_Scream', landClip: null,
  horde: { height: 1.6, hp: 34, dmg: 9, speed: 2.4, max: 8, pyreTime: 1.4, pyreColor: 0x7aff5a },
  glow: [0.05, 0.16, 0.04], color: 0x8aff6a, shotColor: 0xb8ff9a, beamColor: 0x6aff4a, beamCore: 0xe8ffe0,
  idleClip: 'Idle',
  sfx: {
    start: { raise: 'sh_toll', pyre: 'sh_toll', toll: 'sh_toll', harvest: 'sh_raise' },
    whoosh: { swing: 'sh_claw', hook: 'sh_claw' },
    impact: { hook: 'sh_bones', harvest: 'sh_burst' },
    raise: 'sh_raise', toll: 'sh_toll', burst: 'sh_burst',
    rune: 'sh_bones', stagger: 'sh_stagger', death: 'sh_death', phase: 'sh_phase', room: 0.3,
    voice: { intro: 'vo_sh_intro', phase: 'vo_sh_phase', death: 'vo_sh_death' },
  },
};
// ---------- Ossian, the Lamplighter ----------
// A gaunt keeper of lamps with a caged candle for a head and a long iron hook-pole. Three things of his own:
// - Snuff: he puts out every light in the square. In the dark his blows show almost no warning; strike one of
//   the lamp posts to light them all again (main.js owns the lights).
// - Flare: his head flares white. Look at him when it does and you are blinded for a moment: turn away.
// - Wick lanterns: he hangs little lanterns in the air that spit pale fire until you break them.
const LAMP_MOVES = {
  sweep: { type: 'swing', clip: 'Lamp_Sweep', dir: 1, wind: 0.65, act: 0.25, rec: 0.55, range: 6.6, arc: 200 * DEG, dmg: 24, lunge: 4 },
  thrust: { type: 'dash', clip: 'Lamp_Thrust', shape: 'line', width: 1.6, wind: 0.6, act: 0.3, rec: 0.6, range: 9.5, dmg: 28, lunge: 16 },
  slam: { type: 'overhead', clip: 'Lamp_Slam', shape: 'line', width: 2.4, wind: 0.95, act: 0.2, rec: 0.8, range: 8, dmg: 36, lunge: 3 },
  // The lantern on his pole flicks pale fire; it follows you a little
  lash: { type: 'projectile', clip: 'Lamp_Sweep', shape: 'line', width: 1.4, wind: 0.6, act: 0.15, rec: 0.5, range: 24, dmg: 20, count: 3, spread: 0.32, speed: 15, homing: 0.6 },
  snuff: { type: 'snuff', clip: 'Lamp_Snuff', wind: 1.4, act: 0.3, rec: 0.7, time: 10 },
  flare: { type: 'flare', clip: 'Lamp_Flare', wind: 1.05, act: 0.25, rec: 0.9, range: 34, blind: 2.4, dmg: 8 },
  wicks: { type: 'wicks', clip: 'Lamp_Wicks', wind: 0.9, act: 0.2, rec: 0.6, count: 3, extra: 1, life: 14, every: 2.2, hp: 24, dmg: 14 },
  nightstep: { type: 'blink', clip: 'Lamp_Snuff', behind: 3.4, wind: 0.5, act: 0.1, rec: 0.2, range: 1.8 },
};
const LAMP_AI = {
  bands: { close: 5, far: 10 },
  punish: ['pierce', 'reap'],
  strings: [
    { id: 'reap', moves: ['sweep'], w: { close: 30, mid: 6 }, tail: [['thrust|slam', 0.4]] },
    { id: 'pierce', moves: ['thrust'], w: { mid: 22, far: 14 }, tail: [['sweep', 0.4]] },
    { id: 'crush', moves: ['slam'], w: { close: 14, mid: 10 }, tail: [['sweep', 0.3]] },
    { id: 'turn', moves: ['sweep'], w: { behind: 40 } },
    { id: 'lash', moves: ['lash'], w: { mid: 10, far: 22 }, tail: [['thrust', 0.3]] },
    { id: 'wicks', moves: ['wicks'], w: { mid: 12, far: 16 }, cooldown: 16, needs: 'nowicks' },
    { id: 'flare', moves: ['flare'], w: { close: 8, mid: 14, far: 10 }, cooldown: 12 },
    { id: 'snuff', moves: ['snuff'], w: { close: 4, mid: 10, far: 14 }, cooldown: 24, needs: 'lit' },
    // The long night: darkness comes sooner and he moves through it
    { id: 'nightfall', moves: ['snuff', 'thrust'], w: { mid: 12, far: 14 }, phase: 2, cooldown: 18, needs: 'lit' },
    { id: 'glare', moves: ['flare', 'sweep'], w: { close: 10, mid: 8 }, phase: 2, cooldown: 10 },
    { id: 'harvest', moves: ['sweep', 'sweep', 'slam'], w: { close: 22 }, phase: 2 },
    { id: 'step', moves: ['nightstep', 'sweep'], w: { mid: 12, far: 12 }, phase: 2, cooldown: 8 },
  ],
};
export const LAMPLIGHTER = {
  key: 'lamplighter',
  name: 'Ossian, the Lamplighter',
  short: 'Ossian',
  epithet: 'The Lamplighter',
  story: 'He lit the lamps of the old town every dusk for three hundred years, until there was no one left to light them for. Now he keeps the square in the dark, and he decides who gets to see.',
  style: 'A long hooked pole, a head that flares to blind whoever looks at it, lanterns that spit fire, and a darkness you can only end by lighting a lamp.',
  height: 3.2, hp: 1450, speed: 1.0,
  arena: 'lamplight', phaseText: 'The Long Night Falls',
  moves: LAMP_MOVES, ai: LAMP_AI,
  roarClip: 'Lamp_Scream', landClip: null,
  headFlame: { color: 0xffd890, light: 0xffc870, y: 0.06 },
  glow: [0.35, 0.28, 0.12], color: 0xffd890, shotColor: 0xffe0a0, beamColor: 0xffd890, beamCore: 0xfff6e0,
  // The pole, grip low on the shaft, the hooked lantern head up and forward
  weaponH: 3.1, weaponDrop: 0.8, idleClip: 'Idle',
  grip: { clip: 'Idle', dir: [0.1, 0.95, 0.3] },
  sfx: {
    start: { wicks: 've_hexcharge', projectile: 've_hexcharge', blink: 'du_step' },
    whoosh: { swing: 'lm_swing', overhead: 'lm_swing', dash: 'lm_swing', projectile: 'lm_swing' },
    impact: { overhead: 'mg_slam', projectile: 've_orb' },
    snuff: 'lm_snuff', flare: 'lm_flare', relight: 'lm_relight',
    stagger: 'sh_stagger', death: 'sh_death', phase: 'sh_phase', room: 0.34,
    voice: { intro: 'vo_lm_intro', phase: 'vo_lm_phase', death: 'vo_lm_death' },
  },
};
// Velmoor, Keeper of the Last Hour: a clockwork reaper with a clock-hand glaive. Time is his:
// - Rewind: he plants an hourglass; unless it is shattered before the sand runs out, he steps back to where he
//   stood and the health he had when he planted it.
// - Stasis: domes of stopped time; inside, you move and swing at half speed. In his second phase each dome
//   strikes the hour as it closes.
// - Pendulum: a great blade swings down a lane across the face. Jump it or roll through it.
const HOUR_MOVES = {
  sweep: { type: 'swing', clip: 'Hour_Sweep', dir: 1, wind: 0.6, act: 0.25, rec: 0.55, range: 6.8, arc: 200 * DEG, dmg: 26, lunge: 4 },
  chop: { type: 'overhead', clip: 'Hour_Slam', shape: 'line', width: 2.4, wind: 0.9, act: 0.2, rec: 0.8, range: 8.2, dmg: 36, lunge: 3 },
  wheel: { type: 'spin', clip: 'Hour_Spin', wind: 0.7, act: 0.5, rec: 0.7, range: 6.2, arc: Math.PI * 2, dmg: 28, lunge: 3 },
  skip: { type: 'blink', clip: 'Hour_Cast', behind: 3.4, wind: 0.4, act: 0.1, rec: 0.15, range: 1.6 },
  rewind: { type: 'rewind', clip: 'Hour_Plant', wind: 0.9, act: 0.2, rec: 0.7, hp: 70, life: 8 },
  stasis: { type: 'stasis', clip: 'Hour_Cast', wind: 0.85, act: 0.2, rec: 0.6, count: 2, extra: 1, radius: 4.2, life: 7, dmg: 16 },
  pendulum: { type: 'pendulum', clip: 'Hour_Pull', wind: 0.8, act: 0.2, rec: 0.6, warn: 1.15, sweep: 0.95, lanes: 1, extra: 1, dmg: 34 },
};
const HOUR_AI = {
  bands: { close: 5, far: 11 },
  punish: ['reap', 'toll'],
  strings: [
    { id: 'reap', moves: ['sweep'], w: { close: 30, mid: 6 }, tail: [['chop|wheel', 0.45]] },
    { id: 'chop', moves: ['chop'], w: { close: 14, mid: 14 }, tail: [['sweep', 0.35]] },
    { id: 'wheel', moves: ['wheel'], w: { close: 16 }, tail: [['sweep', 0.25]] },
    { id: 'turn', moves: ['wheel'], w: { behind: 40 } },
    { id: 'toll', moves: ['pendulum'], w: { mid: 14, far: 22 }, cooldown: 9 },
    { id: 'stop', moves: ['stasis'], w: { close: 6, mid: 14, far: 12 }, cooldown: 13 },
    { id: 'rewind', moves: ['rewind'], w: { close: 8, mid: 16, far: 18 }, cooldown: 20, needs: 'rewind' },
    { id: 'skip', moves: ['skip', 'sweep'], w: { mid: 10, far: 16 }, cooldown: 7 },
    // The last hour: stopped time and the pendulum together, and he steps between the seconds
    { id: 'trap', moves: ['stasis', 'pendulum'], w: { close: 10, mid: 14, far: 10 }, phase: 2, cooldown: 14 },
    { id: 'reprise', moves: ['skip', 'wheel'], w: { mid: 12, far: 10 }, phase: 2, cooldown: 8 },
    { id: 'hours', moves: ['sweep', 'chop', 'wheel'], w: { close: 20 }, phase: 2 },
  ],
};
export const HOURWARDEN = {
  key: 'hourwarden',
  name: 'Velmoor, Keeper of the Last Hour',
  short: 'Velmoor',
  epithet: 'Keeper of the Last Hour',
  story: 'He wound the great clock of the belfry so the town would never run out of time. When the town ran out anyway, he stopped every clock but his own, and now he decides how long anything lasts.',
  style: 'A clock-hand glaive, domes of stopped time, a pendulum that swings across the whole court, and an hourglass that undoes your work unless you break it.',
  height: 3.3, hp: 1500, speed: 1.0,
  arena: 'belfry', phaseText: 'The Last Hour Strikes',
  moves: HOUR_MOVES, ai: HOUR_AI,
  roarClip: 'Hour_Scream', landClip: null,
  glow: [0.12, 0.3, 0.36], color: 0x7ae8ff, shotColor: 0xb0f4ff, beamColor: 0x7ae8ff, beamCore: 0xe8fcff,
  // The glaive, grip low on the staff, the clock-hand blade up
  weaponH: 3.0, weaponDrop: 0.85, idleClip: 'Idle',
  grip: { clip: 'Idle', dir: [0.1, 0.95, 0.3] },
  sfx: {
    start: { stasis: 've_hexcharge', rewind: 've_hexcharge', pendulum: 'du_step', blink: 'du_step' },
    whoosh: { swing: 'lm_swing', overhead: 'lm_swing', spin: 'lm_swing' },
    impact: { overhead: 'mg_slam' },
    time: { plant: 'hw_plant', rewind: 'hw_rewind', shatter: 'hw_shatter', stasis: 'hw_stasis', pendulum: 'hw_pendulum' },
    stagger: 'sh_stagger', death: 'sh_death', phase: 'sh_phase', room: 0.4,
    voice: { intro: 'vo_hw_intro', phase: 'vo_hw_phase', death: 'vo_hw_death' },
  },
};
// Noctael, the Starless: gravity. Black holes that drag you in and collapse, moons that spiral out from him
// (jump or roll through the ring), and the Event Horizon, a long inhale that ends in a blast around him.
const STAR_MOVES = {
  sweep: { type: 'swing', clip: 'Star_Sweep', dir: 1, wind: 0.62, act: 0.25, rec: 0.55, range: 6.8, arc: 200 * DEG, dmg: 26, lunge: 4 },
  chop: { type: 'overhead', clip: 'Star_Slam', shape: 'line', width: 2.4, wind: 0.92, act: 0.2, rec: 0.8, range: 8.2, dmg: 36, lunge: 3 },
  wheel: { type: 'spin', clip: 'Star_Spin', wind: 0.72, act: 0.5, rec: 0.7, range: 6.2, arc: Math.PI * 2, dmg: 28, lunge: 3 },
  fold: { type: 'blink', clip: 'Star_Cast', behind: 3.4, wind: 0.42, act: 0.1, rec: 0.15, range: 1.6 },
  singularity: { type: 'singularity', clip: 'Star_Cast', wind: 0.8, act: 0.2, rec: 0.6, count: 1, extra: 1, life: 4.4, pull: 4.4, reach: 13, blast: 4.6, dmg: 36 },
  orbit: { type: 'orbit', clip: 'Star_Pull', wind: 0.85, act: 0.2, rec: 0.5, moons: 6, speed: 6.4, spin: 0.85, dmg: 26 },
  horizon: { type: 'horizon', clip: 'Star_Plant', wind: 2.4, act: 0.25, rec: 1.15, range: 10.5, pull: 5.4, dmg: 50 },
};
const STAR_AI = {
  bands: { close: 5, far: 11 },
  punish: ['reap', 'fold'],
  strings: [
    { id: 'reap', moves: ['sweep'], w: { close: 30, mid: 6 }, tail: [['chop|wheel', 0.45]] },
    { id: 'chop', moves: ['chop'], w: { close: 14, mid: 14 }, tail: [['sweep', 0.35]] },
    { id: 'wheel', moves: ['wheel'], w: { close: 16 }, tail: [['sweep', 0.25]] },
    { id: 'turn', moves: ['wheel'], w: { behind: 40 } },
    { id: 'well', moves: ['singularity'], w: { close: 6, mid: 18, far: 24 }, cooldown: 11 },
    { id: 'moons', moves: ['orbit'], w: { close: 10, mid: 18, far: 14 }, cooldown: 9 },
    { id: 'fold', moves: ['fold', 'sweep'], w: { mid: 10, far: 16 }, cooldown: 7 },
    { id: 'horizon', moves: ['horizon'], w: { close: 12, mid: 12, far: 6 }, cooldown: 22 },
    // Enraged: the wells and the moons together, and he folds space to stay on you
    { id: 'collapse', moves: ['singularity', 'orbit'], w: { close: 10, mid: 14, far: 12 }, phase: 2, cooldown: 14 },
    { id: 'infall', moves: ['fold', 'horizon'], w: { mid: 8, far: 10 }, phase: 2, cooldown: 24 },
    { id: 'reaping', moves: ['sweep', 'chop', 'wheel'], w: { close: 20 }, phase: 2 },
  ],
};
export const STARLESS = {
  key: 'starless',
  name: 'Noctael, the Starless',
  short: 'Noctael',
  epithet: 'The Starless',
  story: 'It was the last king of a sky that no longer exists. When its stars began to die it opened its own face to swallow them, so none would ever go out alone. It has been hungry ever since.',
  style: 'A crescent glaive, black holes that drag you in, moons spiralling out in rings, and an Event Horizon you must outrun.',
  height: 3.4, hp: 1520, speed: 1.0,
  arena: 'starless', phaseText: 'The Sky Falls In',
  moves: STAR_MOVES, ai: STAR_AI,
  roarClip: 'Star_Scream', landClip: null,
  glow: [0.2, 0.12, 0.42], color: 0xa070ff, shotColor: 0xd0b8ff, beamColor: 0xa070ff, beamCore: 0xf0e8ff,
  weaponH: 3.2, weaponDrop: 0.85, idleClip: 'Idle',
  grip: { clip: 'Idle', dir: [0.1, 0.95, 0.3] },
  sfx: {
    start: { singularity: 've_hexcharge', orbit: 've_hexcharge', horizon: 've_hexcharge', blink: 'du_step' },
    whoosh: { swing: 'lm_swing', overhead: 'lm_swing', spin: 'lm_swing' },
    impact: { overhead: 'mg_slam', horizon: 'mg_slam', singularity: 'mg_slam' },
    stagger: 'sh_stagger', death: 'sh_death', phase: 'sh_phase', room: 0.5,
    voice: { intro: 'vo_st_intro', phase: 'vo_st_phase', death: 'vo_st_death' },
  },
};
export const BOSSES = [WARDEN, WITCH, FROST, DUELIST, SHEPHERD, LAMPLIGHTER, HOURWARDEN, STARLESS];

// Poise break: knocked flat, then back on his feet by the end of it
const STAGGER_TIME = 2.6;
const GET_UP_TIME = 1.1;

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function ease(p) {
  return p * p * (3 - 2 * p);
}

// A cluster of jagged ice crystals, base at y = 0, about 2.6 m tall (one geometry, one draw call)
function crystalGeometry() {
  const parts = [[0, 0, 0.5, 2.6, 0, 0], [0.45, 0.1, 0.3, 1.6, 0.35, 0.2], [-0.4, 0.15, 0.32, 1.9, -0.3, -0.25],
    [0.1, -0.45, 0.28, 1.3, -0.15, 0.35], [-0.15, 0.45, 0.25, 1.1, 0.3, -0.3], [0.5, -0.35, 0.2, 0.8, 0.5, 0.4]];
  const pos = [];
  for (const [x, z, r, h, tx, tz] of parts) {
    const g = new THREE.ConeGeometry(r, h, 5).toNonIndexed();
    g.translate(0, h / 2 - 0.05, 0);
    g.rotateX(tz * 0.6);
    g.rotateZ(-tx * 0.6);
    g.translate(x, 0, z);
    pos.push(...g.attributes.position.array);
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

// Scratch vectors for the per-step maths below (never held across calls)
const _fwd = new THREE.Vector3();
const _toP = new THREE.Vector3();
const _side = new THREE.Vector3();
const _want = new THREE.Vector3();

export class Boss {
  constructor(scene, world, gltf, weaponGltf = null, def = WARDEN) {
    this.scene = scene;
    this.def = def;
    this.moves = def.moves;
    this.time = 0;
    this.root = new THREE.Group();
    this.pose = new THREE.Group();
    this.pose.position.y = 2;
    this.root.add(this.pose);
    this.mats = [];
    let model;
    if (gltf) {
      model = fitModel(gltf.scene, { height: def.height });
    } else {
      model = new THREE.Mesh(new THREE.CapsuleGeometry(1.2, 2.6, 6, 12), new THREE.MeshStandardMaterial({ color: 0x302020 }));
      model.position.y = 2.5;
    }
    model.position.y -= 2;
    model.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true;
        o.material = o.material.clone();
        if (o.material.emissive) this.mats.push(o.material);
      }
    });
    this.pose.add(model);
    scene.add(this.root);

    // Weapon in the right hand
    if (weaponGltf) {
      // Holding the arm still is only needed for an aimed grip. A source-matched sword already moves the
      // way the rig was animated carrying it; freezing the arm while the torso twists would swing the
      // blade across his legs when he runs.
      const sourceHeld = def.grip.fromSource && gltf?.weaponFrame;
      if (def.grip.holdLocomotion && !sourceHeld) holdWeaponStance(gltf?.animations || [], def.grip.clip);
      const blade = fitModel(weaponGltf.scene, { height: def.weaponH });
      blade.traverse(o => { if (o.isMesh) o.castShadow = true; });
      const pivot = new THREE.Group();
      pivot.add(blade);
      const binding = attachWeapon(model, pivot, {
        grip: def.weaponDrop, clips: gltf?.animations,
        stance: def.grip.clip, aim: def.grip.dir, gripFit: def.grip.fit, fist: def.grip.fist,
        frame: def.grip.fromSource ? gltf?.weaponFrame : null,
      });
      if (binding) {
        this.weaponPivot = pivot;
        this.weaponGrip = binding;
      } else {
        pivot.position.set(-1.0, 0.3, 0.6);
        pivot.rotation.x = 0.4;
        this.pose.add(pivot);
      }
    }

    // Skeletal animation
    this.clips = {};
    this.mixer = null;
    if (gltf && gltf.animations && gltf.animations.length) {
      this.mixer = new THREE.AnimationMixer(model);
      gltf.animations.forEach(c => {
        // Keep the body over its capsule: no horizontal root drift, and no extra height on jumps
        const jump = /jump/i.test(c.name);
        c.tracks.forEach(t => {
          if (/hips\.position$/i.test(t.name)) {
            const v = t.values;
            for (let i = 0; i < v.length; i += 3) {
              v[i] = v[0];
              v[i + 2] = v[2];
              if (jump) v[i + 1] = v[1];
            }
          }
        });
        this.clips[c.name] = c;
        this.mixer.clipAction(c); // bind now, so the first use of a move doesn't stall on track lookup
      });
    }
    this.currentAction = null;
    this.current = '';
    this.vel = new THREE.Vector3();

    // Shadow echo (phase 2): a dark copy of the body that replays recorded frames after a delay
    if (def.echo && gltf) {
      const shade = SkeletonUtils.clone(model);
      const mat = new THREE.MeshBasicMaterial({ color: def.echo.color ?? 0x6a48c8, transparent: true, opacity: 0, depthWrite: false, fog: false });
      shade.traverse(o => { if (o.isMesh) { o.material = mat; o.castShadow = false; o.frustumCulled = false; } });
      const root = new THREE.Group(), pose = new THREE.Group();
      pose.position.y = 2;
      pose.add(shade);
      root.add(pose);
      const arcMat = new THREE.MeshBasicMaterial({ color: 0x8a6aff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const arc = new THREE.Mesh(new THREE.BufferGeometry(), arcMat);
      arc.position.y = 0.07;
      root.add(arc);
      root.visible = false;
      scene.add(root);
      this.echo = { root, pose, mat, arc, arcMat, mixer: new THREE.AnimationMixer(shade), actions: {}, cur: null, frames: [], hits: [], live: 0, alpha: 0 };
    }

    this.glow = new THREE.PointLight(def.color, 0, 14, 2);
    this.glow.position.set(0, 3, 0.8);
    this.root.add(this.glow);

    this.body = world.addBody({ type: 'kinematic', position: [0, 2.5, -10], shape: { type: 'capsule', radius: 1.3, height: 2.4 } });

    // Telegraphs
    this.arcMat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.arcMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.arcMat);
    this.arcMesh.position.y = 0.06;
    this.root.add(this.arcMesh);
    this.arcCache = {};

    this.circleMat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.circle = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64), this.circleMat);
    this.circle.rotation.x = -Math.PI / 2;
    this.circle.position.y = 0.07;
    scene.add(this.circle);

    // Effect meshes are pooled: built on first use, parked off-scene when idle and reused, so a fight
    // never allocates or disposes GPU resources once it is running (disposal used to drop the shader
    // program and recompile it on the next cast).
    this.waves = [];
    this.wavePool = [];
    this.shotPool = [];
    this.runePool = [];
    this.waveGeo = new THREE.TorusGeometry(1, 0.15, 6, 64);
    // Morgrath's burning ground and flame walls, Vorhal's crook (pooled like the rest)
    this.hazards = [];
    this.hazardPool = [];
    this.flames = [];
    this.flamePool = [];
    this.erupt = null;
    this.hazardGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
    this.flameGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);

    // Ranged crescent slashes
    this.shots = [];
    const sg = new THREE.RingGeometry(0.9, 1.6, 20, 1, Math.PI * 0.1, Math.PI * 0.8);
    this.shotGeo = sg;

    // Witch sigils: ring + disc on the floor, then a pillar of fire
    this.runes = [];
    this.runeRingGeo = new THREE.RingGeometry(0.82, 1, 6, 1);
    this.runeRing2Geo = new THREE.RingGeometry(0.55, 0.62, 40);
    this.runeDiscGeo = new THREE.CircleGeometry(1, 32);
    const pg = new THREE.CylinderGeometry(1, 0.7, 1, 18, 1, true);
    pg.translate(0, 0.5, 0);
    this.pillarGeo = pg;

    // Death beam visuals (charge orb + beam), anchored in front of the chest
    const hs = def.height / 5.2;
    this.beam = new THREE.Group();
    this.beam.position.set(0.2 * hs, def.beamY ?? 2.0 * hs + (def.hover ? 0.4 : 0), (def.beamY ? 1.0 : 1.5) * hs);
    const addMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    const sphere = new THREE.SphereGeometry(1, 20, 14);
    this.beamOrb = new THREE.Mesh(sphere, addMat(def.beamColor, 0.75));
    this.beamOrbCore = new THREE.Mesh(sphere, addMat(def.beamCore, 0.95));
    this.beamOrbCore.scale.setScalar(0.5);
    this.beamOrb.add(this.beamOrbCore);
    this.beamHalo = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.6, 40), addMat(def.color, 0.6));
    this.beamHalo.material.side = THREE.DoubleSide;
    this.beamOrb.add(this.beamHalo);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true);
    cyl.rotateX(Math.PI / 2);
    cyl.translate(0, 0, 0.5);
    this.beamOuter = new THREE.Mesh(cyl, addMat(def.beamColor, 0.7));
    this.beamOuter.material.side = THREE.DoubleSide;
    this.beamCore = new THREE.Mesh(cyl, addMat(def.beamCore, 0.95));
    this.beamLight = new THREE.PointLight(def.color, 0, 25, 1.6);
    this.beam.add(this.beamOrb, this.beamOuter, this.beamCore);
    this.beam.visible = false;
    this.root.add(this.beam);
    // The beam's light sits beside the (usually hidden) beam group rather than inside it: a light under
    // a hidden parent drops out of the renderer's light list, and every change in the number of lights
    // makes three.js recompile all lit shaders. That was a one-second freeze on the first beam.
    this.beamLight.position.copy(this.beam.position);
    this.root.add(this.beamLight);

    // Frost Giant: ice spikes that burst from the ground, and hurled ice boulders
    this.ice = [];
    this.icePool = [];
    if (def.ice) {
      this.iceGeo = crystalGeometry();
      const sp = def.spikes || {}; // Vorhal raises bone instead of ice
      this.iceMat = new THREE.MeshStandardMaterial({ color: sp.color ?? 0xc8f2ff, emissive: sp.glow ?? 0x3aa8ff, emissiveIntensity: sp.glowI ?? 0.55,
        roughness: 0.12, metalness: 0.05, flatShading: true, transparent: true, opacity: 0.9 });
      this.iceRingGeo = new THREE.RingGeometry(0.72, 1, 24);
      this.iceDiscGeo = new THREE.CircleGeometry(1, 24);
      this.boulderGeo = new THREE.IcosahedronGeometry(0.85, 0);
    }

    this.pos = new THREE.Vector3();
    // Where the boss stood at the start of the current fixed step: rendering blends from here to `pos`
    // so he moves smoothly on displays faster than the 60 Hz simulation.
    this.prevPos = new THREE.Vector3();
    this.prevYaw = 0;
    this.reset();
  }

  // Hide/show this boss (the unchosen one is parked out of the arena)
  setActive(on) {
    this.root.visible = on;
    this.circle.visible = on;
    if (this.echo && !on) this.echo.root.visible = false;
    if (this.horde && !on) for (const mm of this.horde.list) this.retireMinion(mm);
    if (this.weaponPivot) this.weaponPivot.visible = on;
    if (on) this.sync();
    else this.body.moveTo([0, -60, 0]);
  }

  // Depth (progression.js): { hpMul, tempo, rest, phaseAt }; damage scaling is applied by the game's hurt()
  setDepth(mods) {
    this.mods = { hpMul: 1, tempo: 1, rest: 1, phaseAt: 0.5, ...(mods || {}) };
  }

  reset() {
    this.mods ||= { hpMul: 1, tempo: 1, rest: 1, phaseAt: 0.5 };
    this.maxHp = Math.round(this.def.hp * this.mods.hpMul);
    for (const r of this.runes || []) this.removeRune(r);
    this.runes = [];
    for (const sp of this.ice || []) this.removeIce(sp);
    this.ice = [];
    this.pose.scale.setScalar(1);
    this.hp = this.maxHp;
    this.pos.set(0, 0, -10);
    this.yaw = 0;
    this.state = 'idle';
    // The first attack comes after a short, varying beat (a fixed 2.2 s made every opening identical)
    this.rng ??= Math.random;
    this.cooldown = 1.4 + this.rng() * 1.2;
    this.aiState = { last: null, used: {} };
    this.healPunished = false;
    this.lastAttack = null;
    this.phase = 1;
    this.poise = 0;
    this.criticalReady = false;
    this.lastCritical = false;
    this.flash = 0;
    this.stateT = 0;
    this.farT = 0;
    this.combo = null;
    this.guarding = false;
    this.parryHit = false;
    if (this.horde) for (const mm of this.horde.list) this.retireMinion(mm);
    if (this.echo) {
      Object.assign(this.echo, { frames: [], hits: [], live: 0, alpha: 0 });
      this.echo.mat.opacity = 0;
      this.echo.arcMat.opacity = 0;
      this.echo.root.visible = false;
    }
    this.glow.intensity = 0;
    this.beam.visible = false;
    this.beamLight.intensity = 0;
    this.beamTick = 0;
    for (const mat of this.mats) mat.emissiveIntensity = 0;
    this.circleMat.opacity = 0;
    this.arcMat.opacity = 0;
    for (const w of this.waves) { this.scene.remove(w.mesh); this.wavePool.push(w.mesh); }
    this.waves = [];
    for (const h of this.hazards || []) { this.scene.remove(h.mesh); this.hazardPool.push(h.mesh); }
    this.hazards = [];
    for (const f of this.flames || []) { this.scene.remove(f.mesh); this.flamePool.push(f.mesh); }
    this.flames = [];
    this.erupt = null;
    if (this.chain) this.chain.visible = false;
    for (const w of this.wicks || []) this.scene.remove(w.g);
    this.wicks = [];
    this.clearTime();
    this.clearVoid();
    this.darkness = 0;
    this.headBoost = 1;
    for (const s of this.shots || []) { this.scene.remove(s.mesh); this.shotPool.push(s.mesh); }
    this.shots = [];
    this.pose.rotation.set(0, 0, 0);
    this.pose.position.set(0, 2, 0);
    this.hoverK = 1; // 1 floating, 0 dropped to the ground (knocked down or dead)
    this.root.visible = true;
    this.pose.visible = true;
    this.prevPos.copy(this.pos);
    this.prevYaw = this.yaw;
    if (this.vel) this.vel.set(0, 0, 0);
    this.animState = 'idle';
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.current = '';
      this.currentAction = null;
      this.play(this.def.hover ? this.hoverClip() : 'Idle', { loop: true });
    }
    this.sync();
  }

  play(name, { loop = false, dur = 0, fade = 0.25, speed = 1 } = {}) {
    if (!this.mixer) return;
    let clip = this.clips[name];
    if (!clip) return;
    if (loop && this.current === name) {
      this.currentAction.timeScale = speed;
      return;
    }
    // Two moves in a row on the same clip: an action cannot fade with itself, so restarting it would
    // either snap the pose back to the first frame or flash the skin's bind pose (arms straight out).
    // Play a second copy of the clip instead and crossfade into that.
    if (this.currentAction && this.currentAction.getClip() === clip) {
      this.clipCopies ??= {};
      clip = this.clipCopies[name] ??= clip.clone();
    }
    const a = this.mixer.clipAction(clip);
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    // Gesture clips (spells, throws) are short poses: keep them near natural speed and freeze on the
    // last frame. Stretching a 0.5s cast across a 3s beam makes the elbow melt into place.
    if (isGestureClip(name) && dur) {
      a.timeScale = THREE.MathUtils.clamp(clip.duration / Math.min(dur, clip.duration * 1.35), 0.85, 1.35);
    } else {
      a.timeScale = dur ? THREE.MathUtils.clamp(clip.duration / dur, 0.5, 2.5) : speed;
    }
    a.enabled = true;
    a.setEffectiveWeight(1);
    a.fadeIn(fade).play();
    if (this.currentAction && this.currentAction !== a) this.currentAction.fadeOut(fade);
    this.currentAction = a;
    this.current = name;
  }

  sync() {
    // Stay inside the arena wall
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 26) { this.pos.x *= 26 / r; this.pos.z *= 26 / r; }
    this.root.position.copy(this.pos);
    if (this.def.hover) this.root.position.y += (0.6 + Math.sin(this.time * 1.7) * 0.25) * this.hoverK;
    this.root.rotation.y = this.yaw;
    this.body.moveTo([this.pos.x, this.pos.y + 2.5, this.pos.z]);
  }

  // Call once per fixed step, before anything moves the boss
  beginStep() {
    this.prevPos.copy(this.pos);
    this.prevYaw = this.yaw;
    for (const s of this.shots) s.prev.copy(s.p);
  }

  // Call once per rendered frame: `alpha` is how far the frame sits between the last two fixed steps
  present(alpha) {
    const r = this.root;
    r.position.lerpVectors(this.prevPos, this.pos, alpha);
    if (this.def.hover) r.position.y += (0.6 + Math.sin(this.time * 1.7) * 0.25) * this.hoverK;
    r.rotation.y = this.prevYaw + wrapAngle(this.yaw - this.prevYaw) * alpha;
    for (const s of this.shots) {
      s.mesh.position.set(s.prev.x + (s.p.x - s.prev.x) * alpha, this.shotY(), s.prev.z + (s.p.z - s.prev.z) * alpha);
    }
  }

  arcGeometry(m) {
    if (m.shape === 'line') {
      const key = 'line:' + m.width + ':' + m.range;
      if (!this.arcCache[key]) {
        const g = new THREE.PlaneGeometry(m.width, m.range);
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0, m.range / 2 + 0.6);
        this.arcCache[key] = g;
      }
      return this.arcCache[key];
    }
    const key = m.range + ':' + m.arc;
    if (!this.arcCache[key]) {
      const full = m.arc >= 6;
      const g = new THREE.RingGeometry(full ? 1.2 : 1.5, m.range, 40, 1, full ? 0 : -Math.PI / 2 - m.arc / 2, full ? Math.PI * 2 : m.arc);
      g.rotateX(-Math.PI / 2);
      this.arcCache[key] = g;
    }
    return this.arcCache[key];
  }

  get alive() {
    return this.hp > 0;
  }

  takeDamage(dmg, poiseDmg, allowCritical = true) {
    if (!this.alive) return 0;
    // Riposte stance: a direct blow is turned aside (ultimates and thralls are not)
    if (this.guarding && allowCritical) {
      this.parryHit = true;
      this.flash = 1;
      return 0;
    }
    const staggered = this.state === 'stagger';
    const crit = staggered && this.criticalReady && allowCritical;
    this.lastCritical = crit;
    if (crit) this.criticalReady = false;
    const amount = Math.min(this.hp, Math.max(0, crit ? dmg * 1.6 : dmg));
    this.hp = Math.max(0, this.hp - amount);
    this.flash = 1;
    if (!staggered) {
      this.poise += poiseDmg;
      const airborne = this.combo && this.moves[this.combo.list[this.combo.index]]?.type === 'leap';
      if (this.poise >= 100 && !airborne) {
        this.poise = 0;
        this.pose.scale.setScalar(1);
        this.state = 'stagger';
        this.criticalReady = true;
        this.stateT = 0;
        this.combo = null;
        this.pos.y = 0;
        this.arcMat.opacity = 0;
        this.circleMat.opacity = 0;
      }
    }
    if (this.hp <= 0) {
      this.state = 'dead';
      this.stateT = 0;
      this.pos.y = 0;
      this.pose.scale.setScalar(1);
    }
    return amount;
  }

  faceToward(target, dt, rate) {
    const want = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
    const diff = wrapAngle(want - this.yaw);
    const step = diff * (1 - Math.exp(-rate * 0.8 * dt));
    const cap = rate * 1.4 * dt;
    this.yaw += THREE.MathUtils.clamp(step, -cap, cap);
  }

  hitTest(p, m) {
    return this.hitTestAt(p, m, this.pos.x, this.pos.z, this.yaw);
  }

  hitTestAt(p, m, x, z, yaw) {
    const dx = p.x - x;
    const dz = p.z - z;
    if (p.y > 2.2) return false;
    if (m.shape === 'line') {
      const s = Math.sin(yaw);
      const c = Math.cos(yaw);
      const fwd = dx * s + dz * c;
      const lat = dx * c - dz * s;
      return fwd > -0.8 && fwd < m.range + 1 && Math.abs(lat) < m.width / 2 + 0.45;
    }
    const d = Math.hypot(dx, dz);
    if (d > m.range + 0.45) return false;
    if (m.arc >= 6 || d < 1.8) return true;
    const a = wrapAngle(Math.atan2(dx, dz) - yaw);
    return Math.abs(a) <= m.arc / 2 + 0.1;
  }

  // Pick the next attack string the way the AI table describes (boss-ai.js). Returns true if one started.
  decide(player, ctx, healing = false) {
    const ai = this.def.ai;
    if (!ai) return false;
    const dx = player.x - this.pos.x, dz = player.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const behind = Math.abs(wrapAngle(Math.atan2(dx, dz) - this.yaw));
    // Strings can need a state of the fight (Vorhal: room for more of the flock, or a flock to burn)
    const usable = ai.strings.some(s => s.needs) ? { ...ai, strings: ai.strings.filter(s => !s.needs || this.meets(s.needs)) } : ai;
    const pick = chooseAttack(usable, { dist, behind, phase: this.phase, now: this.time, healing: healing && !!ctx?.healing, rng: this.rng, state: this.aiState });
    if (!pick) return false;
    this.lastAttack = pick;
    this.startCombo(pick.moves);
    return true;
  }

  meets(need) {
    const alive = this.horde ? this.horde.list.filter(m => m.state !== 'dead' && m.state !== 'gone').length : 0;
    if (need === 'room') return alive < (this.def.horde?.max ?? 0) - 1;
    if (need === 'flock') return alive >= 2;
    if (need === 'lit') return !(this.darkness > 0);
    if (need === 'nowicks') return !(this.wicks?.length);
    if (need === 'rewind') return !this.glass && this.hp < this.maxHp * 0.9;
    return true;
  }

  // A flask drunk within reach is an opening he takes more often than not (once per drink)
  punishHeal(player, ctx) {
    if (!ctx?.healing) { this.healPunished = false; return false; }
    if (this.healPunished) return false;
    this.healPunished = true;
    const dist = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);
    if (dist > 16 || this.rng() > 0.65) return false;
    return this.decide(player, ctx, true);
  }

  startCombo(list) {
    this.combo = { list, index: 0, t: 0, hit: false, leapFrom: null, leapTo: null };
    this.state = 'combo';
    this.farT = 0;
  }

  update(dt, ctx) {
    // A floating boss drops to the ground while knocked down or dead, and lifts off again as she gets up
    const grounded = this.state === 'dead' || (this.state === 'stagger' && this.stateT < STAGGER_TIME - 0.5);
    this.hoverK = THREE.MathUtils.damp(this.hoverK, grounded ? 0 : 1, grounded ? 7 : 3, dt);
    this.updateInner(dt, ctx);
    if (this.echo) this.updateEcho(dt, ctx);
    if (this.horde) this.updateHorde(dt, ctx);
    if (this.mixer) {
      // Compare with the state the animation was last set up for, not the state at the start of this
      // update: stagger and death are set from the player's side (takeDamage), between two updates.
      if (this.state !== this.animState) {
        const prevState = this.animState;
        this.animState = this.state;
        if (this.state === 'stagger') this.play('Hit_Knockback', { dur: 1.2, fade: 0.15 });
        // Killed while flat on the ground: stay down rather than standing up to fall over again
        const a = this.currentAction;
        const down = prevState === 'stagger' && this.current === 'Hit_Knockback' && a && a.time > a.getClip().duration * 0.5;
        if (this.state === 'dead' && !down) this.play('Death01', { fade: 0.2 });
        if (this.state === 'roar') this.play(this.def.roarClip || 'Spell_Simple_Enter', { dur: 2, fade: 0.3 });
        if (this.state === 'idle') this.play(this.def.hover ? this.hoverClip() : 'Idle', { loop: true, fade: 0.3 });
      }
      this.mixer.update(dt);
    }
  }

  // Ease the procedural pose layer back to neutral
  settlePose(dt, rate = 10) {
    this.pose.rotation.x = THREE.MathUtils.damp(this.pose.rotation.x, 0, rate, dt);
    this.pose.rotation.y = THREE.MathUtils.damp(this.pose.rotation.y, 0, rate, dt);
    this.pose.position.y = THREE.MathUtils.damp(this.pose.position.y, 2, rate, dt);
  }

  updateInner(dt, ctx) {
    const player = ctx.player;
    this.stateT += dt;
    this.time += dt;
    this.flash = Math.max(0, this.flash - dt * 5);
    const baseEm = this.phase === 2 ? 0.35 : 0;
    const glow = this.def.glow;
    for (const m of this.mats) {
      m.emissive.setRGB(glow[0], glow[1], glow[2]);
      m.emissiveIntensity = baseEm + this.flash * 1.2;
    }
    this.updateWaves(dt, ctx);
    this.updateShots(dt, ctx);
    this.updateRunes(dt, ctx);
    if (this.ice.length) this.updateIce(dt, ctx);
    if (this.hazards.length || this.flames.length || this.erupt) this.updateHazards(dt, ctx);
    if (this.def.headFlame) this.updateHeadFlame(dt);
    if (this.wicks?.length) this.updateWicks(dt, ctx);
    if (this.glass || this.domes?.length || this.pendulums?.length) this.updateTime(dt, ctx);
    if (this.holes?.length || this.moons?.length) this.updateVoid(dt, ctx);
    if (this.chain && !(this.state === 'combo' && this.moves[this.combo?.list[this.combo.index]]?.type === 'hook')) this.chain.visible = false;
    // Beam is only shown while a beam move is running (interrupts hide it)
    this.beam.visible = false;
    this.beamLight.intensity = 0;

    if (this.state === 'dead') {
      this.glow.intensity = 0;
      this.pos.y = 0;
      if (this.mixer) {
        this.settlePose(dt);
      } else {
        const p = Math.min(1, this.stateT / 2.5);
        this.pose.rotation.x = p * 1.4;
        this.pose.position.y = 2 - p * 1.6;
      }
      this.sync();
      // Flicker the body only: hiding the root would also hide its lights and recompile every shader
      if (this.stateT > 3) this.pose.visible = this.stateT % 0.2 < 0.1 && this.stateT < 4;
      return;
    }

    if (this.phase === 1 && this.hp <= this.maxHp * (this.mods?.phaseAt ?? 0.5) && this.state === 'idle') {
      this.phase = 2;
      this.state = 'roar';
      this.stateT = 0;
      ctx.onPhase();
    }

    if (this.state === 'roar') {
      const p = Math.min(1, this.stateT / 2);
      this.pose.rotation.x = -Math.sin(p * Math.PI) * (this.mixer ? 0.15 : 0.5);
      this.glow.intensity = 40 * p;
      if (this.stateT > 0.6 && this.stateT - dt <= 0.6) {
        ctx.shake(1.2);
        ctx.sound?.(this.def.sfx?.phase, this.pos, { vol: 1, reverb: 0.7 });
        this.spawnWave(0.8);
      }
      if (this.stateT > 2) {
        this.state = 'idle';
        this.cooldown = 0.3;
      }
      this.sync();
      return;
    }

    if (this.state === 'stagger') {
      if (this.mixer) {
        this.settlePose(dt);
      } else {
        const p = Math.min(1, this.stateT / 0.4);
        this.pose.rotation.x = 0.6 * p;
        this.pose.position.y = 2 - 0.8 * p;
      }
      // Climb back up over the last part of the stagger instead of popping from the floor to standing
      if (this.stateT > STAGGER_TIME - GET_UP_TIME && this.current === 'Hit_Knockback') {
        this.play('LayToIdle', { dur: GET_UP_TIME, fade: 0.2 });
      }
      if (this.stateT > STAGGER_TIME) {
        this.state = 'idle';
        this.cooldown = 0.3;
      }
      this.sync();
      return;
    }

    if (this.state === 'idle' && this.def.kite) {
      this.updateKiteIdle(dt, player, ctx);
      this.sync();
      return;
    }

    if (this.state === 'idle') {
      this.settlePose(dt, 8);
      this.pos.y = THREE.MathUtils.damp(this.pos.y, 0, 12, dt);
      this.faceToward(player, dt, 3.5);
      const dx = player.x - this.pos.x;
      const dz = player.z - this.pos.z;
      const dist = Math.hypot(dx, dz);
      // Runs harder the farther away the player is, so kiting doesn't work
      const speed = (this.phase === 2 ? 4.8 : 3.8) * (dist > 10 ? 1.5 : 1) * (this.def.speed || 1);
      const want = _want.set(0, 0, 0);
      if (dist > 4.5) {
        const fwd = _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        const toP = _toP.set(dx / dist, 0, dz / dist);
        want.copy(fwd.lerp(toP, 0.6).normalize()).multiplyScalar(speed * (dist > 8 ? 1 : 0.6));
        if (dist < 10) {
          const side = _side.set(-toP.z, 0, toP.x).multiplyScalar(Math.sin(this.stateT * 0.8) * 1.0);
          want.add(side);
        }
      }
      this.vel.x = THREE.MathUtils.damp(this.vel.x, want.x, 4, dt);
      this.vel.z = THREE.MathUtils.damp(this.vel.z, want.z, 4, dt);
      this.pos.addScaledVector(this.vel, dt);
      const v = Math.hypot(this.vel.x, this.vel.z);
      if (this.mixer) {
        // A floating witch skating through Walk/Run looks broken; keep her hover idle while she drifts
        if (this.def.hover) this.play(this.hoverClip(), { loop: true, fade: 0.35 });
        else if (v > 3.8) this.play('Run', { loop: true, speed: v / 5, fade: 0.3 });
        else if (v > 0.6) this.play('Walk', { loop: true, speed: v / 1.8, fade: 0.3 });
        else this.play(this.def.idleClip || 'Idle', { loop: true, fade: 0.3 });
      } else if (v > 0.6) {
        this.pose.position.y = 2 + Math.abs(Math.sin(this.stateT * 5)) * 0.12;
      }
      if (dist > 9) this.farT += dt;
      else this.farT = 0;
      this.cooldown -= dt * (dist > 9 ? 1.8 : 1);
      if (!this.punishHeal(player, ctx) && (this.cooldown <= 0 || this.farT > 2.5)) this.decide(player, ctx);
      this.sync();
      return;
    }

    if (this.state === 'combo') {
      this.vel.multiplyScalar(Math.exp(-6 * dt));
      this.pos.addScaledVector(this.vel, dt);
      this.updateCombo(dt, ctx);
      if (this.mixer && this.state === 'combo') {
        // clips carry the motion; keep procedural lean subtle
        const spinning = this.moves[this.combo.list[this.combo.index]]?.type === 'spin';
        this.pose.rotation.x *= 0.4;
        if (!spinning) this.pose.rotation.y *= 0.3;
      }
      this.sync();
    }
  }

  updateCombo(dt, ctx) {
    const c = this.combo;
    const m = this.moves[c.list[c.index]];
    const speedMul = (this.phase === 2 ? 1.15 : 1) * (this.mods?.tempo ?? 1);
    const moveDur = (m.wind + m.act + m.rec) / speedMul;
    if (c.t === 0) {
      // Gather with windClip when present; release clip fires near impact (see below)
      const startClip = m.windClip && this.clips[m.windClip] ? m.windClip : m.clip;
      this.play(startClip, { dur: isGestureClip(startClip) ? 0 : moveDur, fade: 0.18 });
      c.castPlayed = !m.windClip;
      const start = m.startSfx || this.def.sfx?.start[m.type];
      if (start) ctx.sound?.(start, this.pos, { maxDur: m.type === 'beam' || m.type === 'nova' ? m.wind / speedMul + 0.3 : moveDur + 0.4 });
    }
    c.t += dt * speedMul;
    const t = c.t;
    // Impact: leap lands exactly at the end of its arc; other moves early in the active window
    const impactAt = m.type === 'leap' || m.through ? m.wind + m.act : m.wind + m.act * 0.35;
    const whoosh = this.def.sfx?.whoosh[m.type];
    if (whoosh && !c.whooshed && t >= impactAt - 0.3) {
      c.whooshed = true;
      ctx.sound?.(whoosh, this.pos, { rate: m.type === 'overhead' ? 0.85 : 1 });
    }
    // Fire the release clip as the wind-up commits, so the gather pose isn't stretched into the strike
    if (m.windClip && !c.castPlayed && t >= m.wind * 0.82) {
      c.castPlayed = true;
      this.play(m.clip, { fade: 0.1 });
    }
    // Drive melee clips so the blade arrives when the damage does. Gesture clips play themselves out
    // and clamp; scrubbing them fights the gather→release choreography above.
    const action = this.currentAction;
    const driveClip = c.castPlayed ? m.clip : (m.windClip || m.clip);
    const mark = !isGestureClip(driveClip) && STRIKE[driveClip];
    if (mark && action && this.current === driveClip) {
      const duration = action.getClip().duration;
      // A giant's swing: a little slower than the clip's own, so it can be read
      const lead = THREE.MathUtils.clamp((mark[1] - mark[0]) * duration * 1.3, 0.1, 0.22);
      action.timeScale = 0;
      action.time = strikeClipTime(driveClip, duration, t,
        m.type === 'dash' || m.type === 'spin' ? m.wind : impactAt, m.wind + m.act + m.rec, { lead });
    }
    const inWind = t < m.wind;
    const inAct = t >= m.wind && t < m.wind + m.act;
    const pw = Math.min(1, t / m.wind);
    const pa = THREE.MathUtils.clamp((t - m.wind) / m.act, 0, 1);
    const pr = THREE.MathUtils.clamp((t - m.wind - m.act) / m.rec, 0, 1);
    const player = ctx.player;
    const dist = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);

    if (inWind && m.type !== 'leap') {
      // Track hard early, commit to the direction near the end of the wind-up
      this.faceToward(player, dt, pw < 0.75 ? 5 : 1.5);
    }

    const forward = _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    if (inAct && !c.dashFrom) c.dashFrom = this.pos.clone();
    if (inAct && m.lunge && (dist > 2.6 || m.through)) {
      const before = this.pos.clone();
      this.pos.addScaledVector(forward, m.lunge * dt);
      // Enraged, Morgrath's charge leaves a trail of burning ground
      if (m.type === 'dash' && this.def.scorch && this.phase === 2) {
        c.trail = (c.trail || 0) + before.distanceTo(this.pos);
        if (c.trail > 2.2) { c.trail = 0; this.scorch(this.pos.x, this.pos.z, 1.3, { life: 4 }); }
      }
    }

    // Telegraph: fades in during the wind-up so the danger zone is visible before the hit
    this.arcMat.opacity = 0;
    if (m.type === 'swing' || m.type === 'overhead' || m.type === 'spin' || m.type === 'dash' || m.type === 'projectile' || m.type === 'beam'
      || m.type === 'shatter' || (m.type === 'rupture' && m.fan.length === 1) || m.type === 'firewave' || m.type === 'hook' || m.type === 'breath') {
      if (inWind && pw > 0.15) this.showArc(m, 0.12 + 0.38 * ease((pw - 0.15) / 0.85));
      else if (inAct) this.showArc(m, 0.85);
      else if (!inWind) this.showArc(m, Math.max(0, 0.5 - pr * 2.5));
    }

    if (m.type === 'swing') {
      const d = m.dir;
      if (inWind) {
        this.pose.rotation.y = d * 1.0 * ease(pw);
        this.pose.rotation.x = -0.15 * pw;
      } else if (inAct) {
        this.pose.rotation.y = d * (1.0 - 2.2 * pa);
        this.pose.rotation.x = 0.2;
      } else {
        this.pose.rotation.y = d * -1.2 * (1 - ease(pr));
        this.pose.rotation.x = 0.2 * (1 - pr);
      }
    } else if (m.type === 'overhead' || m.type === 'dash' || m.type === 'shatter' || m.type === 'rupture' || m.type === 'firewave' || m.type === 'eruption' || m.type === 'hook') {
      this.pose.rotation.y = THREE.MathUtils.damp(this.pose.rotation.y, 0, 10, dt);
      if (inWind) {
        const tremble = m.wind > 1.2 && pw > 0.5 ? Math.sin(t * 40) * 0.02 : 0;
        this.pose.rotation.x = -0.55 * ease(Math.min(1, pw * 1.6)) + tremble;
      } else if (inAct) {
        this.pose.rotation.x = -0.55 + 1.2 * pa;
      } else {
        this.pose.rotation.x = 0.65 * (1 - ease(pr));
      }
    } else if (m.type === 'spin') {
      if (inWind) {
        this.pose.rotation.y = 0.8 * ease(pw);
      } else if (inAct) {
        this.pose.rotation.y = 0.8 - Math.PI * 2 * pa;
      } else {
        this.pose.rotation.y = 0.8 * (1 - ease(pr));
      }
    } else if (m.type === 'projectile') {
      this.pose.rotation.x = inWind ? -0.3 * pw : 0.3 * (1 - pr);
    } else if (m.type === 'leap') {
      if (!c.leapFrom) {
        c.leapFrom = this.pos.clone();
        c.leapTo = new THREE.Vector3();
      }
      if (inWind) {
        this.faceToward(player, dt, 7);
        c.leapTo.set(player.x, 0, player.z);
        this.circle.position.set(c.leapTo.x, 0.07, c.leapTo.z);
        this.circle.scale.setScalar(m.range);
        this.circleMat.opacity = 0.35 + 0.35 * pw;
      } else if (inAct) {
        // Ease in/out so take-off and landing have weight
        const e = ease(pa);
        this.pos.x = THREE.MathUtils.lerp(c.leapFrom.x, c.leapTo.x, e);
        this.pos.z = THREE.MathUtils.lerp(c.leapFrom.z, c.leapTo.z, e);
        this.pos.y = Math.sin(pa * Math.PI) * 6;
        this.pose.rotation.x = -0.3 + 0.6 * pa;
        this.circleMat.opacity = 0.8;
      } else {
        this.pos.y = 0;
        this.circleMat.opacity = Math.max(0, 0.7 - pr * 3);
        this.pose.rotation.x = 0.3 * (1 - pr);
      }
    } else if (m.type === 'beam') {
      this.beam.visible = true;
      // Breathed from high up (the giant): angle down so the blast reaches the ground where the player is
      if (this.def.beamY) this.beam.rotation.x = Math.atan2(this.beam.position.y - 0.9, Math.max(5, dist));
      const jitter = 1 + Math.sin(t * 60) * 0.06 + (Math.random() - 0.5) * 0.08;
      this.beamHalo.rotation.z += dt * 6;
      if (inWind) {
        // Charge-up: orb swells and trembles, red glow builds
        this.pose.rotation.x = -0.35 * ease(pw) + (pw > 0.6 ? Math.sin(t * 45) * 0.02 : 0);
        this.beamOrb.scale.setScalar((0.15 + 0.85 * ease(pw)) * jitter);
        this.beamHalo.scale.setScalar(1.6 - 0.6 * pw);
        this.beamOuter.visible = this.beamCore.visible = false;
        this.beamLight.intensity = 10 + 90 * pw;
        this.glow.intensity = 30 + 80 * pw;
        if (pw > 0.7 && Math.random() < dt * 12) ctx.shake(0.15);
      } else if (inAct) {
        // Fire: full-length beam that slowly sweeps toward the player
        if (pa === 0 || t - dt * speedMul < m.wind) {
          ctx.shake(1.1);
          ctx.sound?.(this.def.sfx?.beam, this.pos, { vol: 1, maxDur: m.act / speedMul + 0.3 });
          this.flash = 0.8;
        }
        this.faceToward(player, dt, 0.9);
        const len = m.range * Math.min(1, pa * 8);
        const r = 0.75 * jitter;
        this.beamOuter.visible = this.beamCore.visible = true;
        this.beamOuter.scale.set(r, r, len);
        this.beamCore.scale.set(r * 0.4, r * 0.4, len);
        this.beamOrb.scale.setScalar(1.15 * jitter);
        this.beamLight.intensity = 160;
        this.glow.intensity = 120;
        this.pose.rotation.x = 0.1;
        c.tickT = (c.tickT || 0) - dt;
        if (c.tickT <= 0 && this.hitTest(player, m)) {
          c.tickT = m.tick;
          ctx.hurt(m.dmg, this.pos);
        }
      } else {
        const f = 1 - ease(pr);
        this.beamOuter.visible = this.beamCore.visible = f > 0.02;
        this.beamOuter.scale.set(0.75 * f, 0.75 * f, m.range);
        this.beamCore.scale.set(0.3 * f, 0.3 * f, m.range);
        this.beamOrb.scale.setScalar(Math.max(0.01, 1.1 * f));
        this.beamLight.intensity = 100 * f;
        this.pose.rotation.x = 0.1 * f;
      }
    } else if (m.type === 'runes') {
      // Arms raised, gathering the curse
      this.pose.rotation.x = inWind ? -0.3 * ease(pw) : -0.3 * (1 - pr);
      this.glow.intensity = inWind ? 20 + 60 * pw : 40 * (1 - pr);
    } else if (m.type === 'blink') {
      if (!c.blinkTo && m.behind) {
        // Shadowstep: out of the dark just behind the player (seen from where he vanished)
        const a = Math.atan2(player.x - this.pos.x, player.z - this.pos.z);
        c.blinkTo = new THREE.Vector3(player.x + Math.sin(a) * m.behind, 0, player.z + Math.cos(a) * m.behind);
        const r = Math.hypot(c.blinkTo.x, c.blinkTo.z);
        if (r > 25) c.blinkTo.set(player.x - Math.sin(a) * m.behind, 0, player.z - Math.cos(a) * m.behind);
      }
      if (!c.blinkTo) {
        // Reappear far from the player, on the opposite side, inside the arena
        const away = Math.atan2(this.pos.x - player.x, this.pos.z - player.z) + (Math.random() - 0.5) * 1.6;
        const d = 12 + Math.random() * 3;
        c.blinkTo = new THREE.Vector3(player.x + Math.sin(away) * d, 0, player.z + Math.cos(away) * d);
        const r = Math.hypot(c.blinkTo.x, c.blinkTo.z);
        if (r > 23) c.blinkTo.multiplyScalar(23 / r);
        if (Math.hypot(c.blinkTo.x - player.x, c.blinkTo.z - player.z) < 8) c.blinkTo.set(-player.x * 0.8, 0, -player.z * 0.8);
      }
      this.circle.position.set(c.blinkTo.x, 0.07, c.blinkTo.z);
      this.circle.scale.setScalar(m.range);
      if (inWind) {
        this.pose.scale.setScalar(Math.max(0.03, 1 - ease(pw)));
        this.pose.rotation.y = pw * 6;
        this.circleMat.opacity = 0.5 * pw;
      } else {
        if (!c.blinked) {
          c.blinked = true;
          this.pos.set(c.blinkTo.x, 0, c.blinkTo.z);
          this.yaw = Math.atan2(player.x - this.pos.x, player.z - this.pos.z);
          this.vel.set(0, 0, 0);
          this.flash = 0.8;
          ctx.shake(0.3);
        }
        const g = ease(Math.min(1, (t - m.wind) / (m.act + m.rec)));
        this.pose.scale.setScalar(Math.max(0.03, g));
        this.pose.rotation.y = (1 - g) * 6;
        this.circleMat.opacity = 0.5 * (1 - g);
      }
    } else if (m.type === 'breath') {
      // Frost breath: a cone, slowly swept toward the player; it chills rather than knocks down
      this.glow.intensity = inWind ? 20 + 60 * pw : inAct ? 70 : 50 * (1 - pr);
      if (inAct) {
        this.faceToward(player, dt, 0.8);
        if (t - dt * speedMul < m.wind) {
          ctx.shake(0.6);
          ctx.sound?.(this.def.sfx?.beam, this.pos, { vol: 1, maxDur: m.act / speedMul + 0.3 });
        }
        this.showArc(m, 0.5 + 0.25 * Math.sin(t * 30));
        ctx.breath?.(this.pos, this.yaw, m.range, m.arc, this.def.beamY || 3, this.def.color);
        c.tickT = (c.tickT || 0) - dt;
        if (c.tickT <= 0 && this.hitTest(player, m)) {
          c.tickT = m.tick;
          ctx.burn?.(m.dmg, this.pos);
          ctx.chill?.(1);
        }
      }
    } else if (m.type === 'snuff' || m.type === 'flare' || m.type === 'wicks') {
      // Ossian's head: it gutters as he snuffs the lights, swells white before a flare
      const k = inWind ? pw : Math.max(0, 1 - pr * 2);
      this.headBoost = m.type === 'flare' ? (inWind ? 1 + 5 * pw * pw : inAct ? 8 : 1 + 2 * (1 - pr)) : m.type === 'snuff' ? 1 - 0.8 * k : 1 + k;
      if (m.type === 'flare' && inWind && pw > 0.55 && Math.random() < dt * 20) ctx.shake(0.08);
    } else if (m.type === 'toll' || m.type === 'harvest') {
      // The bell's ring gathers around him / the flock's souls are called in
      this.glow.intensity = inWind ? 20 + 90 * pw : 50 * (1 - pr);
      this.circle.position.set(this.pos.x, 0.07, this.pos.z);
      if (inWind) {
        this.circle.scale.setScalar(m.type === 'toll' ? 2 + 4 * ease(pw) : 3 + Math.sin(t * 9) * 0.4);
        this.circleMat.opacity = 0.2 + 0.4 * pw;
      } else this.circleMat.opacity = Math.max(0, 0.5 - pr * 3);
      if (m.type === 'harvest' && inWind && this.horde) {
        for (const mm of this.horde.list) if ((mm.state === 'walk' || mm.state === 'attack' || mm.state === 'rise' || mm.state === 'idle') && Math.random() < dt * 6) ctx.soul?.(mm.pos, this.pos, this.def.horde.pyreColor);
      }
    } else if (m.type === 'raise' || m.type === 'pyre') {
      // Tolling the grave-bell: the glow swells through the wind-up
      this.glow.intensity = inWind ? 20 + 70 * pw : 40 * (1 - pr);
    } else if (m.type === 'guard') {
      // Blade raised: a pale shimmer around him while the stance is live
      this.guarding = t >= m.wind * 0.5 && t < m.wind + m.act;
      this.circle.position.set(this.pos.x, 0.07, this.pos.z);
      this.circle.scale.setScalar(1.9);
      this.circleMat.opacity = this.guarding ? 0.32 + 0.18 * Math.sin(t * 16) : 0;
      this.glow.intensity = this.guarding ? 26 + 14 * Math.sin(t * 16) : 0;
      if (this.currentAction && this.current === m.clip) {
        // Hold the ready pose of the parry clip for the whole stance
        this.currentAction.timeScale = 0;
        this.currentAction.time = Math.min(this.currentAction.getClip().duration * 0.35, t * 0.8);
      }
      if (this.parryHit) {
        this.parryHit = false;
        this.guarding = false;
        this.circleMat.opacity = 0;
        ctx.sound?.(this.def.sfx?.parry, this.pos, { vol: 1, reverb: 0.5 });
        ctx.onParry?.(this.pos);
        ctx.shake(0.45);
        // The rest of the string becomes the counter
        c.list = [...c.list.slice(0, c.index + 1), m.counter];
        c.t = m.wind + m.act + m.rec;
      }
    } else if (m.type === 'quake') {
      this.circle.position.set(this.pos.x, 0.07, this.pos.z);
      if (inWind) {
        this.circle.scale.setScalar(m.range * Math.max(0.35, ease(pw)));
        this.circleMat.opacity = 0.25 + 0.4 * pw;
        this.glow.intensity = 20 + 80 * pw;
      } else {
        this.circleMat.opacity = Math.max(0, 0.6 - pr * 3);
        this.glow.intensity = 40 * (1 - pr);
      }
    } else if (m.type === 'impale') {
      this.glow.intensity = inWind ? 20 + 70 * pw : 50 * (1 - pr);
    } else if (m.type === 'singularity' || m.type === 'orbit') {
      this.glow.intensity = inWind ? 20 + 80 * pw : 40 * (1 - pr);
    } else if (m.type === 'horizon') {
      // The long inhale: everything slides toward him while the ring of the blast burns on the floor
      this.circle.position.set(this.pos.x, 0.07, this.pos.z);
      if (inWind) {
        this.glow.intensity = 30 + 170 * pw;
        this.circle.scale.setScalar(m.range);
        this.circleMat.opacity = 0.3 + 0.35 * pw + 0.12 * Math.sin(t * 16);
        const dx = this.pos.x - player.x, dz = this.pos.z - player.z, d = Math.hypot(dx, dz);
        if (d > 1.5) ctx.drift?.((dx / d) * m.pull * Math.min(1, 0.45 + pw), (dz / d) * m.pull * Math.min(1, 0.45 + pw), dt);
        if (pw > 0.75 && Math.random() < dt * 18) ctx.shake(0.1);
      } else { this.glow.intensity = 60 * (1 - pr); this.circleMat.opacity = Math.max(0, 0.6 - pr * 3); }
    } else if (m.type === 'nova') {
      if (inWind) {
        this.pose.rotation.x = -0.4 * pw;
        this.glow.intensity = 40 + 120 * pw;
        this.circle.position.set(this.pos.x, 0.07, this.pos.z);
        this.circle.scale.setScalar(m.range * Math.max(0.3, pw));
        this.circleMat.opacity = 0.6;
      } else {
        this.pose.rotation.x = 0.3 * (1 - pr);
        this.glow.intensity = 40;
        this.circleMat.opacity = Math.max(0, 0.6 - pr * 3);
      }
    }

    if (m.type === 'hook') this.updateChain(m, t, pa, pr, inWind, inAct, c);
    if (m.type !== 'beam' && m.type !== 'blink' && m.type !== 'breath' && t >= impactAt && !c.hit) {
      c.hit = true;
      if (m.type === 'leap') {
        this.pos.set(c.leapTo.x, 0, c.leapTo.z);
        if (this.def.landClip !== null) this.play('NinjaJump_Land', { fade: 0.08, dur: m.rec / speedMul });
      }
      if (m.type === 'leap' || m.type === 'nova') {
        ctx.shake(m.type === 'nova' ? 1.3 : 1);
        ctx.sound?.(this.def.sfx?.impact[m.type], this.pos, { vol: 1 });
        if (m.type === 'leap' && this.def.ice) this.iceRing(3.4, 9, 0.1, m.dmg * 0.6, 1.15);
        if (m.type === 'leap' && this.def.scorch) {
          this.scorch(this.pos.x, this.pos.z, 3.2);
          // Enraged, the landing splashes fire outward: a ring of geysers a beat later
          if (this.phase === 2) for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + this.time;
            this.scorch(this.pos.x + Math.sin(a) * 5.5, this.pos.z + Math.cos(a) * 5.5, 1.8, { delay: 0.55, burst: m.dmg * 0.5 });
          }
        }
        if (Math.hypot(player.x - this.pos.x, player.z - this.pos.z) < m.range + 0.45 && player.y < 2) {
          ctx.hurt(m.dmg, this.pos);
        }
      } else if (m.type === 'projectile') {
        this.fireShots(m, player);
        ctx.sound?.(this.def.sfx?.impact.projectile, this.pos);
      } else if (m.type === 'runes') {
        this.castRunes(m, player);
      } else if (m.type === 'quake' || m.type === 'rupture' || m.type === 'shatter' || m.type === 'impale') {
        this.iceStrike(m, player, ctx);
      } else if (m.type === 'firewave') {
        this.spawnFlame(m);
        ctx.shake(0.6);
        ctx.sound?.(this.def.sfx?.impact.firewave, this.pos, { vol: 1 });
      } else if (m.type === 'eruption') {
        ctx.shake(0.8);
        ctx.sound?.(this.def.sfx?.impact.eruption, this.pos, { vol: 1 });
        this.scorch(this.pos.x + Math.sin(this.yaw) * 2.2, this.pos.z + Math.cos(this.yaw) * 2.2, 2);
        this.erupt = { m, n: m.count + (this.phase === 2 ? 2 : 0), t: 0 };
      } else if (m.type === 'hook') {
        if (this.hitTest(player, m) && ctx.hurt(m.dmg, this.pos)) {
          c.hooked = 2.6; // reeled in with the player on the end
          ctx.pull?.(this.pos.x + Math.sin(this.yaw) * 2.6, this.pos.z + Math.cos(this.yaw) * 2.6);
          ctx.sound?.(this.def.sfx?.impact.hook, player, { vol: 1 });
        }
      } else if (m.type === 'snuff') {
        ctx.snuff?.(m.time * (this.phase === 2 ? 1.2 : 1));
      } else if (m.type === 'flare') {
        ctx.shake(0.6);
        ctx.flare?.(this.headPos(), m);
      } else if (m.type === 'wicks') {
        this.hangWicks(m, player, ctx);
      } else if (m.type === 'singularity') {
        this.castHoles(m, player, ctx);
      } else if (m.type === 'orbit') {
        this.castMoons(m, ctx);
      } else if (m.type === 'horizon') {
        ctx.shake(1.3);
        ctx.sound?.(this.def.sfx?.impact.horizon, this.pos, { vol: 1, rate: 0.7 });
        ctx.burst?.(this.pos.clone().setY(1.6), this.def.color);
        if (Math.hypot(player.x - this.pos.x, player.z - this.pos.z) < m.range + 0.4 && player.y < 3) ctx.hurt(m.dmg, this.pos);
      } else if (m.type === 'rewind') {
        this.plantGlass(m, ctx);
      } else if (m.type === 'stasis') {
        this.castStasis(m, player, ctx);
      } else if (m.type === 'pendulum') {
        this.hangPendulums(m, player, ctx);
      } else if (m.type === 'toll') {
        ctx.shake(0.7);
        const n = m.count + (this.phase === 2 ? 1 : 0);
        for (let i = 0; i < n; i++) this.spawnWave(i * m.gap, m.dmg);
      } else if (m.type === 'harvest') {
        this.harvestFlock(m, ctx);
      } else if (m.type === 'raise') {
        this.raiseHorde(m.count + (this.phase === 2 ? m.extra || 0 : 0), player, ctx);
      } else if (m.type === 'pyre') {
        this.lightPyres(m, ctx);
      } else if (m.through) {
        // The drawn cut: everything along the line he crossed
        if (this.hitTestAt(player, m, c.dashFrom.x, c.dashFrom.z, this.yaw)) ctx.hurt(m.dmg, this.pos);
      } else if (m.type !== 'guard' && this.hitTest(player, m)) {
        ctx.hurt(m.dmg, this.pos);
      }
      if (this.echo && this.phase === 2 && m.type !== 'guard' && m.type !== 'blink') {
        this.echo.hits.push({ t: this.time, m, x: this.pos.x, z: this.pos.z, yaw: this.yaw, at: m.type === 'leap' ? c.leapTo.clone() : null });
      }
      // Attacks also smash any summoned thralls nearby
      if (!['projectile', 'runes', 'impale', 'rupture', 'firewave', 'eruption', 'hook', 'toll', 'harvest', 'raise', 'pyre', 'snuff', 'flare', 'wicks', 'rewind', 'stasis', 'pendulum', 'singularity', 'orbit'].includes(m.type)) {
        const big = m.type === 'leap' || m.type === 'nova' || m.type === 'spin';
        ctx.area?.(this.pos, big ? m.range + 0.5 : 4);
      }
      if (m.type === 'overhead') {
        ctx.shake(0.5);
        ctx.sound?.(this.def.sfx?.impact.overhead, this.pos, { vol: 1 });
        // The greatsword's edge leaves the floor burning where it lands
        if (this.def.scorch) this.scorch(this.pos.x + Math.sin(this.yaw) * m.range * 0.6, this.pos.z + Math.cos(this.yaw) * m.range * 0.6, 2.1);
      }
    }

    if (t >= m.wind + m.act + m.rec) {
      c.index++;
      c.t = 0;
      c.hit = false;
      c.whooshed = false;
      c.tickT = 0;
      c.leapFrom = null;
      c.dashFrom = null;
      c.trail = 0;
      c.hooked = 0;
      c.blinkTo = null;
      c.blinked = false;
      this.guarding = false;
      this.pose.scale.setScalar(1);
      this.pos.y = 0;
      this.circleMat.opacity = 0;
      if (c.index >= c.list.length) {
        this.state = 'idle';
        this.stateT = 0;
        this.combo = null;
        this.arcMat.opacity = 0;
        this.cooldown = (this.phase === 2 ? 0.5 : 0.85) + this.rng() * 0.7 + (this.def.kite ? 0.4 : 0);
        // Now and then he holds back and circles instead of pressing (a longer window to punish)
        if (this.rng() < (this.phase === 2 ? 0.1 : 0.18)) this.cooldown += 1.2;
        this.cooldown *= this.mods?.rest ?? 1;
      }
    }
  }

  // ---------- The horde (Vorhal) ----------
  // Skeletons claw up out of the ground, shamble at the player and scratch. Fragile: the player's blows and
  // projectiles kill them (main.js calls hitMinionsArc / hitMinionAt). Pooled: built once, reused.
  setHordeModel(gltf) {
    if (!gltf || !this.def.horde) return;
    this.horde = { gltf, list: [], pyres: [], pyreGeo: new THREE.RingGeometry(0.85, 1, 40), discGeo: new THREE.CircleGeometry(1, 32) };
  }
  makeMinion() {
    const h = this.horde, cfg = this.def.horde;
    const body = SkeletonUtils.clone(h.gltf.scene);
    const fitted = fitModel(body, { height: cfg.height });
    fitted.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    const root = new THREE.Group();
    root.add(fitted);
    const mixer = new THREE.AnimationMixer(body);
    const clips = Object.fromEntries(h.gltf.animations.map(c => [c.name, c]));
    const act = name => {
      const c = clips[name];
      if (!c) return null;
      const a = mixer.clipAction(c);
      return a;
    };
    return { root, mixer, act, cur: null, pos: new THREE.Vector3(), yaw: 0, hp: 0, state: 'gone', t: 0, atk: 0 };
  }
  playMinion(mm, name, loop, fade = 0.15) {
    const a = mm.act(name);
    if (!a || mm.cur === a) return;
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    a.fadeIn(fade).play();
    mm.cur?.fadeOut(fade);
    mm.cur = a;
  }
  raiseHorde(n, player, ctx) {
    const h = this.horde, cfg = this.def.horde;
    if (!h) return;
    let alive = h.list.filter(mm => mm.state !== 'dead' && mm.state !== 'gone').length;
    for (let i = 0; i < n && alive < cfg.max; i++, alive++) {
      let mm = h.list.find(x => x.state === 'gone');
      if (!mm) { mm = this.makeMinion(); h.list.push(mm); }
      // Out of the ground in a loose ring around the player, never right on top of them
      const a = Math.random() * Math.PI * 2, d = 6 + Math.random() * 6;
      mm.pos.set(player.x + Math.cos(a) * d, 0, player.z + Math.sin(a) * d);
      const r = Math.hypot(mm.pos.x, mm.pos.z);
      if (r > 25) mm.pos.multiplyScalar(25 / r);
      mm.yaw = Math.atan2(player.x - mm.pos.x, player.z - mm.pos.z);
      mm.hp = cfg.hp;
      mm.state = 'rise';
      mm.t = 0;
      mm.atk = 0;
      mm.root.position.copy(mm.pos).setY(-1.4);
      mm.root.rotation.y = mm.yaw;
      mm.root.visible = true;
      this.scene.add(mm.root);
      mm.cur = null;
      mm.mixer.stopAllAction();
      this.playMinion(mm, 'LayToIdle', false, 0);
      ctx.dust?.(mm.pos);
    }
    ctx.sound?.(this.def.sfx?.raise, this.pos, { vol: 1 });
  }
  retireMinion(mm) {
    mm.state = 'gone';
    mm.root.visible = false;
    this.scene.remove(mm.root);
  }
  killMinion(mm) {
    if (mm.state === 'dead' || mm.state === 'gone') return;
    mm.state = 'dead';
    mm.t = 0;
    this.playMinion(mm, 'Death01', false, 0.08);
  }
  // The player's blows: damage minions inside a melee arc / at a point. Returns how many were hit.
  hitMinionsArc(px, pz, fx, fz, range, dmg) {
    const lanterns = this.hitWicks(px, pz, fx, fz, range, dmg);
    if (!this.horde) return lanterns;
    let n = 0;
    for (const mm of this.horde.list) {
      if (mm.state === 'dead' || mm.state === 'gone' || mm.state === 'rise' && mm.t < 0.5) continue;
      const dx = mm.pos.x - px, dz = mm.pos.z - pz, d = Math.hypot(dx, dz);
      if (d > range + 0.6) continue;
      if (d > 0.8 && (dx * fx + dz * fz) / d < 0.2) continue; // in front of the swing
      mm.hp -= dmg;
      mm.flash = 1;
      if (mm.hp <= 0) this.killMinion(mm);
      n++;
    }
    return n;
  }
  hitMinionAt(p, radius, dmg) {
    const g = this.glass;
    if (g && !g.dead && Math.hypot(g.pos.x - p.x, g.pos.z - p.z) < radius + 0.8 && p.y < 3) { this.damageGlass(dmg); return g; }
    if (this.wicks?.length) {
      const w = this.wicks.find(w => !w.dead && Math.hypot(w.pos.x - p.x, w.pos.z - p.z) < radius + 0.6 && Math.abs(w.pos.y - p.y) < 2.2);
      if (w) { this.damageWick(w, dmg); return w; }
    }
    if (!this.horde) return null;
    for (const mm of this.horde.list) {
      if (mm.state !== 'walk' && mm.state !== 'attack' && mm.state !== 'pyre') continue;
      if (Math.hypot(mm.pos.x - p.x, mm.pos.z - p.z) > radius || p.y > 2.6) continue;
      mm.hp -= dmg;
      if (mm.hp <= 0) this.killMinion(mm);
      return mm;
    }
    return null;
  }
  lightPyres(m, ctx) {
    const h = this.horde;
    const lit = h.list.filter(mm => mm.state === 'walk' || mm.state === 'attack');
    for (const mm of lit) { mm.state = 'pyre'; mm.t = 0; mm.pyreDmg = m.dmg; mm.pyreR = m.radius; }
    ctx.sound?.(this.def.sfx?.toll, this.pos, { vol: 1, reverb: 0.7 });
    ctx.shake(0.4);
  }
  pyreMesh(color) {
    const h = this.horde;
    const ring = new THREE.Mesh(h.pyreGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    const disc = new THREE.Mesh(h.discGeo, ring.material.clone());
    disc.rotation.x = -Math.PI / 2;
    const g = new THREE.Group();
    g.add(ring, disc);
    g.userData = { ring, disc };
    return g;
  }
  updateHorde(dt, ctx) {
    const h = this.horde, cfg = this.def.horde, p = ctx.player;
    const dead = !this.alive;
    for (const mm of h.list) {
      if (mm.state === 'gone') continue;
      mm.t += dt;
      if (dead && mm.state !== 'dead') this.killMinion(mm); // the flock falls with its shepherd
      if (mm.state === 'rise') {
        // Clawing up out of the grave
        mm.root.position.y = Math.min(0, -1.4 + mm.t * 2.2);
        if (mm.t > 0.9) { mm.state = 'walk'; this.playMinion(mm, 'Zombie_Walk_Fwd_Loop', true, 0.3); }
      } else if (mm.state === 'walk' || mm.state === 'attack') {
        const dx = p.x - mm.pos.x, dz = p.z - mm.pos.z, d = Math.hypot(dx, dz);
        mm.yaw = Math.atan2(dx, dz);
        if (mm.state === 'walk') {
          if (d > 1.5) {
            // Shamble at the player, and keep a little room from the others
            let sx = (dx / d) * cfg.speed, sz = (dz / d) * cfg.speed;
            for (const o of h.list) {
              if (o === mm || (o.state !== 'walk' && o.state !== 'attack')) continue;
              const ox = mm.pos.x - o.pos.x, oz = mm.pos.z - o.pos.z, od = Math.hypot(ox, oz);
              if (od < 1.1 && od > 0.01) { sx += (ox / od) * 1.6; sz += (oz / od) * 1.6; }
            }
            mm.pos.x += sx * dt;
            mm.pos.z += sz * dt;
          } else if (mm.atk <= 0) {
            mm.state = 'attack';
            mm.t = 0;
            mm.hit = false;
            this.playMinion(mm, 'Zombie_Scratch', false, 0.1);
          }
          mm.atk = Math.max(0, mm.atk - dt);
        } else {
          if (!mm.hit && mm.t > 0.45) {
            mm.hit = true;
            if (d < 1.9 && p.y < 2) ctx.hurt(cfg.dmg, mm.pos);
          }
          if (mm.t > 0.9) { mm.state = 'walk'; mm.atk = 0.8; this.playMinion(mm, 'Zombie_Walk_Fwd_Loop', true, 0.2); }
        }
      } else if (mm.state === 'pyre') {
        // Soulfire: a growing circle under the minion, then it bursts
        if (!mm.pyre) { mm.pyre = this.pyreMesh(cfg.pyreColor); this.scene.add(mm.pyre); }
        const k = Math.min(1, mm.t / cfg.pyreTime);
        mm.pyre.visible = true;
        mm.pyre.position.set(mm.pos.x, 0.08, mm.pos.z);
        mm.pyre.scale.setScalar(mm.pyreR);
        mm.pyre.userData.ring.material.opacity = 0.4 + 0.5 * k;
        mm.pyre.userData.disc.material.opacity = 0.08 + 0.3 * k * k;
        mm.root.position.y = Math.sin(mm.t * 40) * 0.03 * k; // trembling
        if (mm.t >= cfg.pyreTime) {
          if (Math.hypot(p.x - mm.pos.x, p.z - mm.pos.z) < mm.pyreR + 0.3 && p.y < 2.5) ctx.hurt(mm.pyreDmg, mm.pos);
          ctx.burst?.(mm.pos, cfg.pyreColor);
          ctx.shake(0.35);
          ctx.sound?.(this.def.sfx?.burst, mm.pos, { vol: 0.9 });
          mm.pyre.visible = false;
          this.retireMinion(mm);
          continue;
        }
      } else if (mm.state === 'dead') {
        mm.root.position.y = mm.t > 1.2 ? -(mm.t - 1.2) * 1.2 : 0; // fall, then sink into the ground
        if (mm.t > 2.4) { this.retireMinion(mm); continue; }
      }
      if (mm.pyre && mm.state !== 'pyre') mm.pyre.visible = false;
      // Keep inside the arena
      const r = Math.hypot(mm.pos.x, mm.pos.z);
      if (r > 27) mm.pos.multiplyScalar(27 / r);
      mm.root.position.x = mm.pos.x;
      mm.root.position.z = mm.pos.z;
      mm.root.rotation.y = mm.yaw;
      mm.mixer.update(dt);
    }
  }

  // Shadow echo: record what he does in phase 2, replay it `def.echo.delay` seconds later as a shade with
  // its own telegraphs and live (weaker) hits
  updateEcho(dt, ctx) {
    const e = this.echo;
    const cfg = this.def.echo;
    if (this.phase === 2 && this.state === 'combo' && this.alive) {
      e.frames.push({
        t: this.time, x: this.pos.x, y: this.pos.y, z: this.pos.z, yaw: this.yaw,
        rx: this.pose.rotation.x, ry: this.pose.rotation.y, s: this.pose.scale.x,
        clip: this.current, ct: this.currentAction ? this.currentAction.time : 0,
        arc: this.arcMat.opacity > 0.01 ? this.arcMesh.geometry : null, ao: this.arcMat.opacity,
      });
    }
    if (!this.alive) { e.frames.length = 0; e.hits.length = 0; }
    const due = this.time - cfg.delay;
    let f = null;
    while (e.frames.length && e.frames[0].t <= due) f = e.frames.shift();
    if (f) {
      if (e.live <= 0 && e.alpha < 0.05) ctx.sound?.(this.def.sfx?.echo, f, { vol: 0.75 });
      e.live = 0.2;
      e.root.position.set(f.x, f.y, f.z);
      e.root.rotation.y = f.yaw;
      e.pose.rotation.set(f.rx, f.ry, 0);
      e.pose.scale.setScalar(Math.max(0.03, f.s));
      const clip = f.clip && this.clips[f.clip];
      if (clip) {
        const a = (e.actions[f.clip] ||= e.mixer.clipAction(clip));
        if (e.cur !== a) { e.cur?.stop(); a.reset().play(); a.paused = true; e.cur = a; }
        a.time = f.ct;
        e.mixer.update(0);
      }
      e.arc.geometry = f.arc || e.arc.geometry;
      e.arcMat.opacity = f.arc ? f.ao * 0.9 : 0;
    } else {
      e.live -= dt;
      if (e.live <= 0) e.arcMat.opacity = 0;
    }
    while (e.hits.length && e.hits[0].t <= due) {
      const h = e.hits.shift();
      if (!this.alive) continue;
      const p = ctx.player;
      const from = _want.set(h.x, 0, h.z);
      if (h.m.type === 'projectile') {
        // Its crescents fly from where he stood
        const saveP = this.pos.clone(), saveY = this.yaw;
        this.pos.set(h.x, 0, h.z); this.yaw = h.yaw;
        this.fireShots({ ...h.m, dmg: h.m.dmg * cfg.dmgMul }, p);
        this.pos.copy(saveP); this.yaw = saveY;
      } else if (h.m.type === 'leap') {
        if (Math.hypot(p.x - h.at.x, p.z - h.at.z) < h.m.range + 0.45 && p.y < 2) ctx.hurt(h.m.dmg * cfg.dmgMul, h.at);
        ctx.shake(0.4);
      } else if (this.hitTestAt(p, h.m, h.x, h.z, h.yaw)) {
        ctx.hurt(h.m.dmg * cfg.dmgMul, from);
      }
    }
    e.alpha = THREE.MathUtils.damp(e.alpha, e.live > 0 ? 1 : 0, e.live > 0 ? 12 : 5, dt);
    e.mat.opacity = 0.5 * e.alpha * (0.85 + 0.15 * Math.sin(this.time * 9)); // a flickering violet ghost
    e.root.visible = e.alpha > 0.02;
  }

  showArc(m, opacity) {
    this.arcMesh.geometry = this.arcGeometry(m);
    // In Ossian's darkness the warnings all but vanish
    this.arcMat.opacity = opacity * (this.darkness > 0 ? 0.12 : 1);
  }

  fireShots(m, player) {
    const base = Math.atan2(player.x - this.pos.x, player.z - this.pos.z);
    for (let i = 0; i < m.count; i++) {
      const a = base + (m.count > 1 ? (i - (m.count - 1) / 2) * (m.spread || 0.32) : 0);
      const mesh = this.shotPool.pop() || (this.def.iceShots ? new THREE.Mesh(this.boulderGeo, this.iceMat)
        : new THREE.Mesh(this.shotGeo, new THREE.MeshBasicMaterial({ color: this.def.shotColor, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
      const p = new THREE.Vector3(this.pos.x + Math.sin(a) * 1.8, 0, this.pos.z + Math.cos(a) * 1.8);
      mesh.position.set(p.x, this.shotY(), p.z);
      mesh.rotation.set(0, a + Math.PI / 2, 0);
      mesh.scale.setScalar(this.def.iceShots ? (m.count > 1 ? 0.8 : 1.3) : 1.4);
      if (!this.def.iceShots) mesh.material.opacity = 0.95;
      this.scene.add(mesh);
      const speed = m.speed || 22;
      this.shots.push({ mesh, p, prev: p.clone(), dir: a, life: 35 / speed, speed, dmg: m.dmg, hit: false, homing: m.homing ?? (m.count > 1 ? 0.35 : 0.7) });
    }
    this.flash = 0.5;
  }

  updateShots(dt, ctx) {
    const pl = ctx.player;
    for (const s of this.shots) {
      s.life -= dt;
      const want = Math.atan2(pl.x - s.p.x, pl.z - s.p.z);
      s.dir += THREE.MathUtils.clamp(wrapAngle(want - s.dir), -s.homing * dt, s.homing * dt);
      s.p.x += Math.sin(s.dir) * s.speed * dt;
      s.p.z += Math.cos(s.dir) * s.speed * dt;
      s.mesh.position.set(s.p.x, this.shotY(), s.p.z);
      if (this.def.iceShots) s.mesh.rotation.set(s.life * 7, s.dir, s.life * 4); // a tumbling chunk of ice
      else {
        s.mesh.rotation.set(0, s.dir + Math.PI / 2, 0);
        s.mesh.material.opacity = Math.min(0.95, s.life * 2);
      }
      if (!s.hit && Math.hypot(pl.x - s.p.x, pl.z - s.p.z) < 1.3 && pl.y < 2.4) {
        s.hit = true;
        s.life = Math.min(s.life, 0.1);
        if (ctx.hurt(s.dmg, s.p) && this.def.chill) ctx.chill?.(1);
      }
    }
    let keep = 0;
    for (const s of this.shots) {
      if (s.life > 0) { this.shots[keep++] = s; continue; }
      this.scene.remove(s.mesh);
      this.shotPool.push(s.mesh);
    }
    this.shots.length = keep;
  }

  hoverClip() {
    return this.clips[this.def.idleClip] ? this.def.idleClip : 'Idle';
  }

  // Witch idle: glide to keep a comfortable distance, strafing around the player
  updateKiteIdle(dt, player, ctx) {
    this.settlePose(dt, 8);
    this.pos.y = 0;
    this.faceToward(player, dt, 4);
    const dx = player.x - this.pos.x;
    const dz = player.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const toP = _toP.set(dx / dist, 0, dz / dist);
    const side = _side.set(-toP.z, 0, toP.x);
    const speed = this.phase === 2 ? 4.6 : 3.8;
    const want = _want.set(0, 0, 0);
    if (dist < 9) want.addScaledVector(toP, -speed);
    else if (dist > 17) want.addScaledVector(toP, speed * 1.2);
    want.addScaledVector(side, Math.sin(this.stateT * 0.7 + this.time * 0.2) * speed * 0.7);
    // Steer back toward the middle near the wall so she doesn't get cornered
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 20) want.addScaledVector(_fwd.set(-this.pos.x / r, 0, -this.pos.z / r), speed);
    this.vel.x = THREE.MathUtils.damp(this.vel.x, want.x, 3, dt);
    this.vel.z = THREE.MathUtils.damp(this.vel.z, want.z, 3, dt);
    this.pos.addScaledVector(this.vel, dt);
    // Lean into the glide
    this.pose.rotation.x = THREE.MathUtils.damp(this.pose.rotation.x, dist < 9 ? -0.12 : 0.08, 4, dt);
    if (this.mixer) this.play(this.hoverClip(), { loop: true, fade: 0.3 });
    this.cooldown -= dt;
    if (!this.punishHeal(player, ctx) && this.cooldown <= 0) this.decide(player, ctx);
  }

  castRunes(m, player) {
    for (let i = 0; i < m.count; i++) {
      const p = new THREE.Vector3(player.x, 0, player.z);
      if (i > 0) {
        const a = Math.random() * Math.PI * 2;
        const d = m.spread * Math.sqrt(Math.random());
        p.x += Math.sin(a) * d;
        p.z += Math.cos(a) * d;
      }
      const r = Math.hypot(p.x, p.z);
      if (r > 27) p.multiplyScalar(27 / r);
      const rune = this.runePool.pop() || this.makeRune();
      const { g, ring, ring2, disc, pillar } = rune;
      for (const o of [ring, ring2, disc, pillar]) o.material.opacity = 0;
      ring.rotation.z = ring2.rotation.z = 0;
      pillar.visible = false;
      pillar.scale.set(1, 1, 1);
      g.position.set(p.x, 0.08 + i * 0.002, p.z);
      g.scale.set(m.radius, 1, m.radius);
      this.scene.add(g);
      this.runes.push(Object.assign(rune, { p, r: m.radius, dmg: m.dmg, t: 0, delay: m.delay + i * m.stagger, hit: false, loud: i === 0 }));
    }
    this.flash = 0.5;
  }

  makeRune() {
    const mk = geo => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const g = new THREE.Group();
    const ring = mk(this.runeRingGeo);
    const ring2 = mk(this.runeRing2Geo);
    const disc = mk(this.runeDiscGeo);
    for (const o of [ring, ring2, disc]) o.rotation.x = -Math.PI / 2;
    const pillar = mk(this.pillarGeo);
    g.add(disc, ring, ring2, pillar);
    return { g, ring, ring2, disc, pillar };
  }

  removeRune(r) {
    this.scene.remove(r.g);
    this.runePool.push(r);
  }

  updateRunes(dt, ctx) {
    const pl = ctx.player;
    for (const r of this.runes) {
      r.t += dt;
      if (r.t < r.delay) {
        const p = r.t / r.delay;
        r.ring.material.opacity = 0.35 + 0.55 * p;
        r.ring2.material.opacity = 0.3 + 0.5 * p;
        r.disc.material.opacity = 0.08 + 0.22 * p;
        r.ring.rotation.z += dt * (1 + 4 * p);
        r.ring2.rotation.z -= dt * 3;
        continue;
      }
      if (!r.hit) {
        r.hit = true;
        r.pillar.visible = true;
        if (Math.hypot(pl.x - r.p.x, pl.z - r.p.z) < r.r + 0.35 && pl.y < 2.8) ctx.hurt(r.dmg, r.p);
        ctx.area?.(r.p, r.r);
        ctx.sound?.(this.def.sfx?.rune, r.p, { vol: r.loud ? 1 : 0.6, gap: 0.07 });
        if (r.loud) ctx.shake(0.5);
      }
      const e = (r.t - r.delay) / 0.5;
      r.pillar.scale.set(1, 7 * Math.min(1, e * 4), 1);
      r.pillar.material.opacity = Math.max(0, 0.85 * (1 - e));
      r.ring.material.opacity = r.ring2.material.opacity = Math.max(0, 0.9 * (1 - e));
      r.disc.material.opacity = Math.max(0, 0.5 * (1 - e));
    }
    let keep = 0;
    for (const r of this.runes) {
      if (r.t > r.delay + 0.5) this.removeRune(r);
      else this.runes[keep++] = r;
    }
    this.runes.length = keep;
  }

  shotY() {
    return this.def.iceShots ? 1.3 : 0.2;
  }

  // ---------- Ice spikes (Frost Giant) ----------
  // Each spike: a frosted warning circle on the floor for `delay` seconds, then a cluster of crystals
  // bursts up, hurts whoever stands on it, stands a moment and sinks back into the ice.
  castIce(list) {
    for (const o of list) {
      const r = Math.hypot(o.x, o.z);
      if (r > 27.5) { o.x *= 27.5 / r; o.z *= 27.5 / r; }
      const sp = this.icePool.pop() || this.makeIce();
      sp.g.position.set(o.x, 0, o.z);
      sp.crystal.visible = false;
      sp.crystal.rotation.y = Math.random() * Math.PI * 2;
      sp.ring.scale.setScalar(o.r);
      sp.disc.scale.setScalar(o.r);
      sp.ring.material.opacity = sp.disc.material.opacity = 0;
      this.scene.add(sp.g);
      this.ice.push(Object.assign(sp, { p: new THREE.Vector3(o.x, 0, o.z), r: o.r, delay: o.delay, dmg: o.dmg,
        size: o.size || 1, loud: !!o.loud, t: 0, hit: false }));
    }
  }

  makeIce() {
    const g = new THREE.Group();
    const crystal = new THREE.Mesh(this.iceGeo, this.iceMat);
    crystal.castShadow = true;
    const mk = geo => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.08;
      return m;
    };
    const ring = mk(this.iceRingGeo), disc = mk(this.iceDiscGeo);
    disc.position.y = 0.075;
    g.add(disc, ring, crystal);
    return { g, crystal, ring, disc };
  }

  removeIce(sp) {
    this.scene.remove(sp.g);
    this.icePool.push(sp);
  }

  updateIce(dt, ctx) {
    const pl = ctx.player;
    const HOLD = 0.9, SINK = 0.35;
    for (const sp of this.ice) {
      sp.t += dt;
      if (sp.t < sp.delay) {
        const p = sp.t / sp.delay;
        sp.ring.material.opacity = 0.25 + 0.65 * p;
        sp.disc.material.opacity = 0.06 + 0.2 * p;
        continue;
      }
      const e = sp.t - sp.delay;
      if (!sp.hit) {
        sp.hit = true;
        sp.crystal.visible = true;
        if (Math.hypot(pl.x - sp.p.x, pl.z - sp.p.z) < sp.r + 0.4 && pl.y < 3 && ctx.hurt(sp.dmg, sp.p) && this.def.chill) ctx.chill?.(1);
        ctx.area?.(sp.p, sp.r);
        ctx.sound?.(this.def.sfx?.rune, sp.p, { vol: sp.loud ? 1 : 0.55, gap: 0.05 });
        if (sp.loud) ctx.shake(0.35);
      }
      // burst up with a little overshoot, hold, then sink back down
      const up = Math.min(1, e / 0.09);
      const k = e < HOLD ? up * (1 + 0.15 * Math.sin(Math.min(1, e / 0.25) * Math.PI)) : Math.max(0, 1 - (e - HOLD) / SINK);
      sp.crystal.scale.set(sp.size * (0.7 + 0.3 * k), sp.size * Math.max(0.02, k), sp.size * (0.7 + 0.3 * k));
      sp.crystal.position.y = e < HOLD ? 0 : -0.5 * (1 - k) * sp.size;
      sp.ring.material.opacity = Math.max(0, 0.9 * (1 - e / 0.4));
      sp.disc.material.opacity = Math.max(0, 0.3 * (1 - e / 0.6));
    }
    let keep = 0;
    for (const sp of this.ice) {
      if (sp.t > sp.delay + HOLD + SINK) this.removeIce(sp);
      else this.ice[keep++] = sp;
    }
    this.ice.length = keep;
  }

  // A ring of spikes around him
  iceRing(radius, count, delay, dmg, size, loudFirst = true) {
    const list = [];
    const off = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = off + (i / count) * Math.PI * 2;
      list.push({ x: this.pos.x + Math.sin(a) * radius, z: this.pos.z + Math.cos(a) * radius, r: 1.15, delay, dmg, size, loud: loudFirst && i === 0 });
    }
    this.castIce(list);
  }

  // The ice part of the Frost Giant's blows, at the moment his fists land
  iceStrike(m, player, ctx) {
    const fwd = this.yaw;
    if (m.type === 'quake') {
      ctx.shake(1.1);
      // The fist itself, then rings rippling outward
      if (Math.hypot(player.x - this.pos.x, player.z - this.pos.z) < 2.6 && player.y < 2.5) ctx.hurt(m.dmg, this.pos);
      m.rings.forEach(([radius, count], i) => this.iceRing(radius, count, 0.12 + i * 0.17, m.dmg, 1 + i * 0.12));
    } else if (m.type === 'shatter') {
      ctx.shake(0.8);
      if (this.hitTest(player, m)) ctx.hurt(m.dmg, this.pos);
      const list = [];
      for (let i = 0; i < 4; i++) {
        const d = 3 + i * 1.5, lat = (Math.random() - 0.5) * 1.6;
        list.push({ x: this.pos.x + Math.sin(fwd) * d + Math.cos(fwd) * lat, z: this.pos.z + Math.cos(fwd) * d - Math.sin(fwd) * lat,
          r: 1.2, delay: 0.06 + i * 0.05, dmg: m.dmg * 0.7, size: 1.35, loud: i === 0 });
      }
      this.castIce(list);
    } else if (m.type === 'rupture') {
      ctx.shake(0.7);
      // Aim each line at the player (the fan spreads around that line)
      const aim = Math.atan2(player.x - this.pos.x, player.z - this.pos.z);
      const list = [];
      m.fan.forEach((spread, f) => {
        const a = aim + spread;
        for (let d = 2.6, i = 0; d < m.range; d += 1.45, i++) {
          const lat = (i % 2 ? 0.35 : -0.35);
          list.push({ x: this.pos.x + Math.sin(a) * d + Math.cos(a) * lat, z: this.pos.z + Math.cos(a) * d - Math.sin(a) * lat,
            r: 1.05, delay: 0.14 + i * 0.06, dmg: m.dmg, size: 0.85 + Math.min(0.6, i * 0.04), loud: f === 0 && i % 4 === 0 });
        }
      });
      this.castIce(list);
    } else if (m.type === 'impale') {
      // Beneath the player and around them, each with a frosted warning first
      const list = [{ x: player.x, z: player.z, r: m.radius, delay: m.delay, dmg: m.dmg, size: 1.7, loud: true }];
      for (let i = 1; i < m.count + (this.phase === 2 ? 2 : 0); i++) {
        const a = Math.random() * Math.PI * 2, d = 2 + m.spread * Math.sqrt(Math.random());
        list.push({ x: player.x + Math.sin(a) * d, z: player.z + Math.cos(a) * d, r: m.radius, delay: m.delay + i * m.stagger, dmg: m.dmg, size: 1.5 });
      }
      this.castIce(list);
    }
  }

  spawnWave(delay, dmg = 20) {
    const mesh = this.wavePool.pop() || new THREE.Mesh(this.waveGeo,
      new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    mesh.material.opacity = 0.9;
    mesh.scale.set(1, 1, 3);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(this.pos.x, 0.3, this.pos.z);
    mesh.visible = false;
    this.scene.add(mesh);
    this.waves.push({ mesh, r: 1, delay, dmg, center: this.pos.clone(), hit: false });
  }

  updateWaves(dt, ctx) {
    for (const w of this.waves) {
      if (w.delay > 0) {
        w.delay -= dt;
        continue;
      }
      w.mesh.visible = true;
      w.r += dt * 13;
      w.mesh.scale.set(w.r, w.r, 3);
      w.mesh.material.opacity = Math.max(0, 0.9 * (1 - w.r / 32));
      const d = Math.hypot(ctx.player.x - w.center.x, ctx.player.z - w.center.z);
      if (!w.hit && Math.abs(d - w.r) < 0.7 && ctx.player.y < 0.5) {
        w.hit = true;
        ctx.hurt(w.dmg, w.center);
      }
    }
    let keep = 0;
    for (const w of this.waves) {
      if (w.r <= 32) { this.waves[keep++] = w; continue; }
      this.scene.remove(w.mesh);
      this.wavePool.push(w.mesh);
    }
    this.waves.length = keep;
  }

  // ---------- Burning ground (Morgrath) ----------
  // A patch: a warning ring for `delay` seconds (if any), then a burst (`burst`: a full hit) and fire that
  // burns whoever stands in it (small ticks, no knockdown) until it gutters out.
  scorch(x, z, r, { delay = 0, burst = 0, life } = {}) {
    const sc = this.def.scorch;
    if (!sc) return;
    const d = Math.hypot(x, z);
    if (d > 27.5) { x *= 27.5 / d; z *= 27.5 / d; }
    // Never more than 18 at once: the oldest gutters out early
    const lit = this.hazards.filter(h => !h.dying);
    if (lit.length >= 18) lit[0].dying = true;
    let mesh = this.hazardPool.pop();
    if (!mesh) {
      mesh = new THREE.Group();
      const mat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const outer = new THREE.Mesh(this.hazardGeo, mat(sc.color));
      const core = new THREE.Mesh(this.hazardGeo, mat(sc.core));
      core.position.y = 0.01;
      const ring = new THREE.Mesh(this.scorchRingGeo || (this.scorchRingGeo = new THREE.RingGeometry(0.86, 1, 32).rotateX(-Math.PI / 2)), mat(sc.color));
      ring.position.y = 0.02;
      mesh.add(outer, core, ring);
    }
    mesh.position.set(x, 0.09 + Math.random() * 0.02, z);
    mesh.scale.setScalar(r);
    for (const ch of mesh.children) ch.material.opacity = 0;
    this.scene.add(mesh);
    this.hazards.push({ mesh, x, z, r, delay, burst, life: life ?? sc.life, t: 0, tick: 0, lit: false, dying: false, seed: Math.random() * 10 });
  }

  // A low wall of flame dragged along the floor toward the player
  spawnFlame(m) {
    let mesh = this.flamePool.pop();
    if (!mesh) {
      mesh = new THREE.Group();
      const mat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const wall = new THREE.Mesh(this.flameGeo, mat(this.def.scorch.color, 0.75));
      const core = new THREE.Mesh(this.flameGeo, mat(this.def.scorch.core, 0.6));
      core.scale.set(0.9, 0.55, 1);
      core.position.z = 0.05;
      const floor = new THREE.Mesh(this.hazardGeo, mat(this.def.scorch.color, 0.35));
      floor.scale.set(0.5, 1, 0.12);
      mesh.add(wall, core, floor);
    }
    const yaw = this.yaw;
    mesh.rotation.y = yaw;
    mesh.scale.set(m.width, 1.3, 1);
    this.scene.add(mesh);
    this.flames.push({ mesh, x0: this.pos.x + Math.sin(yaw) * 1.6, z0: this.pos.z + Math.cos(yaw) * 1.6, yaw, d: 0, m, hit: false, scorched: 0 });
  }

  updateHazards(dt, ctx) {
    const pl = ctx.player, sc = this.def.scorch;
    // Geysers that hunt the player: each opens under where they stand now, a beat before it bursts
    if (this.erupt) {
      const e = this.erupt;
      e.t -= dt;
      if (e.t <= 0) {
        e.t = e.m.every;
        e.n--;
        this.scorch(pl.x, pl.z, e.m.radius, { delay: e.m.delay, burst: e.m.dmg, life: 4.5 });
        if (e.n <= 0) this.erupt = null;
      }
    }
    for (const h of this.hazards) {
      h.t += dt;
      const [outer, core, ring] = h.mesh.children;
      if (h.t < h.delay) {
        const p = h.t / h.delay;
        ring.material.opacity = 0.35 + 0.6 * p * (0.75 + 0.25 * Math.sin(h.t * 30));
        outer.material.opacity = 0.08 + 0.2 * p;
        core.material.opacity = 0;
        continue;
      }
      const age = h.t - h.delay;
      if (!h.lit) {
        h.lit = true;
        if (h.burst) {
          if (Math.hypot(pl.x - h.x, pl.z - h.z) < h.r + 0.4 && pl.y < 2.5) ctx.hurt(h.burst, h.mesh.position);
          ctx.burst?.(h.mesh.position, sc.color);
          ctx.shake(0.35);
          ctx.sound?.(this.def.sfx?.impact.geyser, h.mesh.position, { vol: 0.8, gap: 0.05 });
        }
      }
      if (h.dying) h.life = Math.min(h.life, age + 0.4);
      const fade = Math.min(1, age / 0.15) * THREE.MathUtils.clamp((h.life - age) / 0.7, 0, 1);
      const fl = 0.8 + 0.2 * Math.sin(h.t * 13 + h.seed) * Math.sin(h.t * 7.3 + h.seed * 2);
      outer.material.opacity = 0.42 * fade * fl;
      core.material.opacity = 0.32 * fade * (1.2 - fl);
      core.scale.setScalar(0.55 + 0.08 * Math.sin(h.t * 5 + h.seed));
      ring.material.opacity = Math.max(0, 0.6 * (1 - age / 0.35)) + 0.2 * fade;
      if (Math.random() < dt * 4 * fade) ctx.embers?.(h.mesh.position, h.r, sc.color);
      h.tick -= dt;
      if (h.tick <= 0 && fade > 0.3 && Math.hypot(pl.x - h.x, pl.z - h.z) < h.r && pl.y < 0.8) {
        h.tick = sc.tick;
        ctx.burn?.(sc.dmg, h.mesh.position);
      }
    }
    let keep = 0;
    for (const h of this.hazards) {
      if (h.t - h.delay > h.life) { this.scene.remove(h.mesh); this.hazardPool.push(h.mesh); }
      else this.hazards[keep++] = h;
    }
    this.hazards.length = keep;
    for (const f of this.flames) {
      const prevD = f.d;
      f.d += f.m.speed * dt;
      const x = f.x0 + Math.sin(f.yaw) * f.d, z = f.z0 + Math.cos(f.yaw) * f.d;
      f.mesh.position.set(x, 0.05, z);
      const end = THREE.MathUtils.clamp((f.m.range - f.d) / 3, 0, 1);
      const fl = 0.85 + 0.15 * Math.sin(f.d * 3.1) * Math.sin(this.time * 23);
      f.mesh.children[0].scale.y = fl;
      f.mesh.children[1].scale.y = 0.55 * (1.4 - fl);
      f.mesh.children[0].material.opacity = 0.75 * end;
      f.mesh.children[1].material.opacity = 0.6 * end;
      if (Math.random() < dt * 30) ctx.embers?.(f.mesh.position, f.m.width / 2, sc.color);
      // Low: only what is standing on the floor is caught; a jump clears it, a roll's i-frames pass it
      const dx = pl.x - x, dz = pl.z - z;
      const along = dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw), lat = dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw);
      if (!f.hit && along > -0.9 - (prevD === 0 ? 1.6 : f.d - prevD) && along < 0.9 && Math.abs(lat) < f.m.width / 2 + 0.3 && pl.y < 0.9) {
        f.hit = true;
        ctx.hurt(f.m.dmg, f.mesh.position);
      }
      // Enraged, the wall leaves a line of embers burning behind it
      if (this.phase === 2 && f.d - f.scorched > 5) { f.scorched = f.d; this.scorch(x, z, 1.4, { life: 3.5 }); }
    }
    keep = 0;
    for (const f of this.flames) {
      if (f.d >= f.m.range) { this.scene.remove(f.mesh); this.flamePool.push(f.mesh); }
      else this.flames[keep++] = f;
    }
    this.flames.length = keep;
  }

  // Vorhal's crook: a bone shaft flung out along the line, then reeled back (with the player if caught)
  updateChain(m, t, pa, pr, inWind, inAct, c) {
    if (!this.chain) {
      const g = new THREE.CylinderGeometry(0.07, 0.11, 1, 5).rotateX(Math.PI / 2).translate(0, 0, 0.5);
      const mat = new THREE.MeshBasicMaterial({ color: 0xd8d0b4 });
      this.chain = new THREE.Mesh(g, mat);
      const head = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.08, 5, 10, Math.PI * 1.2), new THREE.MeshBasicMaterial({ color: this.def.color }));
      head.position.z = 1;
      head.rotation.y = Math.PI / 2;
      head.scale.set(1, 1, 1);
      this.chain.add(head);
      this.chain.userData.head = head;
      this.scene.add(this.chain);
    }
    const reach = inWind ? 0 : inAct ? m.range * ease(pa) : (c.hooked || m.range) * (1 - ease(pr));
    this.chain.visible = reach > 0.2;
    this.chain.position.set(this.pos.x + Math.cos(this.yaw) * 0.6, 2.1, this.pos.z - Math.sin(this.yaw) * 0.6);
    this.chain.rotation.set(0, this.yaw, 0);
    this.chain.scale.set(1, 1, Math.max(0.01, reach));
    this.chain.userData.head.scale.set(1, 1, 1 / Math.max(0.01, reach));
  }

  // Vorhal feeds on his flock: every living skeleton collapses into soul-ash that heals him
  harvestFlock(m, ctx) {
    if (!this.horde) return;
    let n = 0;
    for (const mm of this.horde.list) {
      if (mm.state === 'dead' || mm.state === 'gone' || mm.state === 'pyre') continue;
      n++;
      ctx.burst?.(mm.pos, this.def.horde.pyreColor);
      this.killMinion(mm);
    }
    if (!n) return;
    const heal = Math.round(this.maxHp * m.heal * n);
    this.hp = Math.min(this.maxHp, this.hp + heal);
    this.flash = 1;
    ctx.burst?.(this.pos, this.def.horde.pyreColor);
    ctx.sound?.(this.def.sfx?.impact.harvest, this.pos, { vol: 1 });
    ctx.onHarvest?.(n, heal);
  }

  // ---------- Ossian: the candle in his head, and his wick lanterns ----------
  headPos(out = new THREE.Vector3()) {
    if (!this.headBone) this.root.traverse(o => { if (!this.headBone && o.isBone && /(^|[:_])head$/i.test(o.name)) this.headBone = o; });
    if (this.headBone) { this.headBone.getWorldPosition(out); out.y += this.def.height * (this.def.headFlame?.y ?? 0.05); }
    else out.set(this.pos.x, this.def.height * 0.92, this.pos.z);
    return out;
  }
  updateHeadFlame(dt) {
    if (!this.flameGroup) {
      const f = this.def.headFlame;
      this.flameGroup = new THREE.Group();
      const add = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
      this.flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.24, 6).translate(0, 0.08, 0), add(0xfff4d8, 0.95));
      this.flameHalo = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), add(f.color, 0.28));
      this.flameLight = new THREE.PointLight(f.light, 0, 12, 2);
      this.flameGroup.add(this.flameCore, this.flameHalo, this.flameLight);
      this.scene.add(this.flameGroup);
      this.headBoost = 1;
    }
    this.headPos(this.flameGroup.position);
    const t = this.time, flick = 0.85 + 0.1 * Math.sin(t * 17) + 0.05 * Math.sin(t * 41);
    const boost = this.state === 'dead' ? Math.max(0, 1 - this.stateT) : (this.headBoost ?? 1);
    this.flameCore.scale.setScalar(Math.max(0.05, flick * Math.min(2.5, boost)));
    this.flameHalo.scale.setScalar(Math.max(0.05, flick * (0.8 + 0.4 * boost)));
    this.flameHalo.material.opacity = Math.min(0.9, 0.28 * boost);
    this.flameLight.intensity = 6 * flick * boost * (this.darkness > 0 ? 1.6 : 1);
    this.flameGroup.visible = this.root.visible && this.pose.visible;
    if (this.state !== 'combo') this.headBoost = THREE.MathUtils.damp(this.headBoost ?? 1, 1, 6, dt);
  }
  hangWicks(m, player, ctx) {
    this.wicks ||= [];
    const n = m.count + (this.phase === 2 ? m.extra : 0);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = 7 + Math.random() * 4;
      const pos = new THREE.Vector3(player.x + Math.cos(a) * d, 2.6 + Math.random() * 1.2, player.z + Math.sin(a) * d);
      const r = Math.hypot(pos.x, pos.z);
      if (r > 24) { pos.x *= 24 / r; pos.z *= 24 / r; }
      const g = new THREE.Group();
      const brass = new THREE.MeshStandardMaterial({ color: 0x6a5424, roughness: 0.5, metalness: 0.7 });
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.42, 6, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a2620, wireframe: true }));
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.16, 6), brass);
      cap.position.y = 0.29;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 6), brass);
      base.position.y = -0.22;
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffe6a8 }));
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
      g.add(cage, cap, base, flame, halo);
      g.position.copy(pos).setY(0.5);
      this.scene.add(g);
      ctx.burst?.(pos, this.def.color);
      this.wicks.push({ g, flame, halo, pos, rise: pos.y, hp: m.hp, life: m.life, fire: 1 + i * 0.5, every: m.every, dmg: m.dmg, t: 0, seed: Math.random() * 6 });
    }
  }
  hitWicks(px, pz, fx, fz, range, dmg) {
    let n = 0;
    const g = this.glass;
    if (g && !g.dead) {
      const dx = g.pos.x - px, dz = g.pos.z - pz, d = Math.hypot(dx, dz);
      if (d <= range + 0.9 && (d < 0.9 || (dx * fx + dz * fz) / d > 0.2)) { this.damageGlass(dmg); n++; }
    }
    for (const w of this.wicks || []) {
      if (w.dead) continue;
      const dx = w.pos.x - px, dz = w.pos.z - pz, d = Math.hypot(dx, dz);
      if (d > range + 0.8 || w.pos.y > 4.4) continue;
      if (d > 0.8 && (dx * fx + dz * fz) / d < 0.2) continue;
      this.damageWick(w, dmg);
      n++;
    }
    return n;
  }
  damageWick(w, dmg) {
    w.hp -= dmg;
    w.flash = 1;
    if (w.hp <= 0) w.dead = true;
  }
  updateWicks(dt, ctx) {
    const pl = ctx.player;
    for (const w of this.wicks) {
      w.t += dt;
      w.life -= dt;
      w.flash = Math.max(0, (w.flash || 0) - dt * 4);
      const y = THREE.MathUtils.lerp(0.5, w.rise, Math.min(1, w.t / 0.6)) + Math.sin(this.time * 2 + w.seed) * 0.15;
      w.pos.y = y;
      w.g.position.copy(w.pos);
      w.g.rotation.y += dt * 0.8;
      w.halo.material.opacity = 0.22 + 0.12 * Math.sin(this.time * 9 + w.seed) + w.flash * 0.5;
      if (w.dead || w.life <= 0) continue;
      if ((w.fire -= dt) <= 0) {
        w.fire = w.every * (this.phase === 2 ? 0.75 : 1);
        // A slow mote of pale fire toward where you stand
        const a = Math.atan2(pl.x - w.pos.x, pl.z - w.pos.z);
        const mesh = this.shotPool.pop() || new THREE.Mesh(this.shotGeo, new THREE.MeshBasicMaterial({ color: this.def.shotColor, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        const p = w.pos.clone().setY(0);
        mesh.scale.setScalar(0.8);
        this.scene.add(mesh);
        this.shots.push({ mesh, p, prev: p.clone(), dir: a, life: 2.6, speed: 12, dmg: w.dmg, hit: false, homing: 0.5 });
        w.halo.scale.setScalar(1.6);
        ctx.sound?.(this.def.sfx?.impact.projectile, w.pos, { vol: 0.4, rate: 1.4 });
      }
      w.halo.scale.setScalar(THREE.MathUtils.damp(w.halo.scale.x, 1, 6, dt));
    }
    // Broken or burned out: a puff of embers, then gone
    let keep = 0;
    for (const w of this.wicks) {
      if (w.dead || w.life <= 0) { ctx.burst?.(w.pos, this.def.color); this.scene.remove(w.g); continue; }
      this.wicks[keep++] = w;
    }
    this.wicks.length = keep;
  }

  // ---------- Velmoor's time ----------
  clearTime() {
    if (this.glass) { this.scene.remove(this.glass.g); this.glass = null; }
    for (const d of this.domes || []) this.scene.remove(d.g);
    this.domes = [];
    for (const p of this.pendulums || []) { this.scene.remove(p.g); this.scene.remove(p.lane); }
    this.pendulums = [];
  }
  // ---------- Noctael's gravity ----------
  clearVoid() {
    for (const h of this.holes || []) this.scene.remove(h.g);
    for (const o of this.moons || []) this.scene.remove(o.g);
    this.holes = []; this.moons = [];
  }
  castHoles(m, player, ctx) {
    this.holes ||= [];
    const n = m.count + (this.phase === 2 ? m.extra : 0);
    for (let i = 0; i < n; i++) {
      // Off to one side of the fighter, never on top of them: it must not fill the camera
      const toBoss = Math.atan2(this.pos.z - player.z, this.pos.x - player.x), side = Math.random() < 0.5 ? 1 : -1;
      const a = toBoss + side * (0.7 + Math.random() * 0.7) + i * 2.1, d = 5.5 + Math.random() * 2.5;
      const pos = new THREE.Vector3(player.x + Math.cos(a) * d, 0, player.z + Math.sin(a) * d);
      const r0 = Math.hypot(pos.x, pos.z);
      if (r0 > 25) pos.multiplyScalar(25 / r0);
      const g = new THREE.Group();
      const additive = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 12), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      const photon = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.035, 6, 36), additive(0xf0e8ff, 0.9));
      const disc = new THREE.Mesh(new THREE.RingGeometry(0.72, 1.7, 40), additive(this.def.color, 0.4));
      const outer = new THREE.Mesh(new THREE.RingGeometry(1.7, 2.15, 40), additive(0x4a22b0, 0.2));
      const spin = new THREE.Group(); spin.add(disc, outer); spin.rotation.x = Math.PI / 2 - 0.42;
      const body = new THREE.Group(); body.add(core, photon, spin); body.position.y = 1.5;
      const ringMat = additive(this.def.color, 0);
      const ring = new THREE.Mesh(new THREE.RingGeometry(m.blast - 0.16, m.blast, 56).rotateX(-Math.PI / 2), ringMat);
      ring.position.y = 0.06;
      const fillMat = additive(this.def.color, 0);
      const fill = new THREE.Mesh(new THREE.CircleGeometry(m.blast, 40).rotateX(-Math.PI / 2), fillMat);
      fill.position.y = 0.05;
      const light = new THREE.PointLight(this.def.color, 0, 14, 2); light.position.y = 1.5;
      g.add(body, ring, fill, light);
      g.position.copy(pos);
      this.scene.add(g);
      this.holes.push({ g, pos, body, spin, photon, ringMat, fillMat, light, t: -i * 0.3, life: m.life, pull: m.pull, reach: m.reach, blast: m.blast, dmg: m.dmg, chip: 0 });
    }
    ctx.onVoid?.('hole');
  }
  castMoons(m, ctx) {
    this.moons ||= [];
    const rings = this.phase === 2 ? 2 : 1;
    const geo = new THREE.IcosahedronGeometry(0.6, 1);
    for (let r = 0; r < rings; r++) {
      const hit = { done: false }, dir = r ? -1 : 1, base = Math.random() * Math.PI * 2;
      for (let i = 0; i < m.moons; i++) {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x14101f, roughness: 0.8, emissive: this.def.color, emissiveIntensity: 0.28, flatShading: true })));
        g.add(new THREE.Mesh(new THREE.SphereGeometry(0.74, 10, 8), new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false })));
        this.scene.add(g);
        this.moons.push({ g, cx: this.pos.x, cz: this.pos.z, a: base + (i / m.moons) * Math.PI * 2, r: 1.6, dir, speed: m.speed * (r ? 0.8 : 1), spin: m.spin, delay: r * 0.75, dmg: m.dmg, hit });
      }
    }
    ctx.onVoid?.('moons');
  }
  updateVoid(dt, ctx) {
    const pl = ctx.player;
    if (!this.alive) { this.clearVoid(); return; }
    let keep = 0;
    for (const h of this.holes) {
      h.t += dt;
      if (h.t < 0) { h.g.visible = false; this.holes[keep++] = h; continue; }
      h.g.visible = true;
      const grow = ease(Math.min(1, h.t / 0.55)), left = h.life - h.t, warn = THREE.MathUtils.clamp(1 - left / 1.2, 0, 1);
      h.body.scale.setScalar(Math.max(0.05, grow * (1 + warn * 0.25 + (warn > 0 ? 0.06 * Math.sin(h.t * 34) : 0))));
      h.spin.rotation.z += dt * (2.2 + warn * 7);
      h.ringMat.opacity = 0.25 + warn * 0.65; h.fillMat.opacity = warn * 0.22;
      h.light.intensity = 10 + warn * 50;
      const dx = h.pos.x - pl.x, dz = h.pos.z - pl.z, d = Math.hypot(dx, dz);
      // The pull: gentle at the edge of its reach, hard close in. You can run from it, but not stand still
      if (d > 0.5 && d < h.reach && h.t > 0.25) { const k = h.pull * (1 - d / h.reach) ** 0.7; ctx.drift?.((dx / d) * k, (dz / d) * k, dt); }
      if (d < 1.2 && pl.y < 2.8 && (h.chip -= dt) <= 0) { h.chip = 0.45; ctx.burn?.(5, h.pos); }
      if (left <= 0) {
        ctx.burst?.(h.pos.clone().setY(2), 0xf0e8ff); ctx.burst?.(h.pos.clone().setY(0.6), this.def.color);
        ctx.shake?.(0.6);
        ctx.sound?.(this.def.sfx?.impact.singularity, h.pos, { vol: 0.9, rate: 0.8 });
        if (d < h.blast && pl.y < 3.6) ctx.hurt(h.dmg, h.pos);
        this.scene.remove(h.g);
        continue;
      }
      this.holes[keep++] = h;
    }
    this.holes.length = keep;
    keep = 0;
    for (const o of this.moons) {
      if ((o.delay -= dt) > 0) { o.g.visible = false; this.moons[keep++] = o; continue; }
      o.g.visible = true;
      o.r += o.speed * dt;
      o.a += (o.dir * o.spin * 5.5 / Math.max(3, o.r)) * dt; // swings fast near him, slower far out
      const x = o.cx + Math.cos(o.a) * o.r, z = o.cz + Math.sin(o.a) * o.r;
      o.g.position.set(x, 0.95, z);
      o.g.rotation.y += dt * 2; o.g.rotation.x += dt * 1.3;
      // Low enough to jump; a roll passes through it
      if (!o.hit.done && Math.hypot(pl.x - x, pl.z - z) < 1.05 && pl.y < 1.25 && ctx.hurt(o.dmg, new THREE.Vector3(x, 0, z))) o.hit.done = true;
      if (o.r > 31) { this.scene.remove(o.g); continue; }
      this.moons[keep++] = o;
    }
    this.moons.length = keep;
  }
  /** How much time is stopped where the player stands: 1 free, lower inside a stasis dome */
  timeAt(x, z) {
    for (const d of this.domes || []) if (d.t > 0.25 && Math.hypot(x - d.pos.x, z - d.pos.z) < d.r) return 0.5;
    return 1;
  }
  plantGlass(m, ctx) {
    if (this.glass) this.scene.remove(this.glass.g);
    const g = new THREE.Group();
    const glassMat = new THREE.MeshBasicMaterial({ color: 0xc8f4ff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
    const brass = new THREE.MeshStandardMaterial({ color: 0x7a6230, roughness: 0.45, metalness: 0.75, emissive: 0x000000 });
    const sandMat = new THREE.MeshBasicMaterial({ color: 0x8aeeff });
    const upper = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.8, 10).rotateX(Math.PI).translate(0, 1.3, 0), glassMat);
    const lower = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.8, 10).translate(0, 0.5, 0), glassMat);
    const sandTop = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.6, 10).rotateX(Math.PI).translate(0, -0.3, 0), sandMat);
    sandTop.position.y = 1.6;
    const sandBot = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.6, 10).translate(0, 0.3, 0), sandMat);
    sandBot.position.y = 0.1;
    const capT = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 10), brass); capT.position.y = 1.75;
    const capB = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 10), brass); capB.position.y = 0.06;
    const posts = [0, 1, 2].map(i => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.7, 4), brass); const a = (i / 3) * Math.PI * 2; p.position.set(Math.cos(a) * 0.5, 0.9, Math.sin(a) * 0.5); return p; });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.y = 0.05;
    const light = new THREE.PointLight(this.def.color, 8, 8, 2);
    light.position.y = 1;
    g.add(upper, lower, sandTop, sandBot, capT, capB, ...posts, ring, light);
    const pos = this.pos.clone().setY(0);
    g.position.copy(pos);
    g.scale.setScalar(1.25);
    this.scene.add(g);
    const life = m.life * (this.phase === 2 ? 0.8 : 1);
    this.glass = { g, pos, hp: m.hp, maxHp: m.hp, t: life, life, snapHp: this.hp, snapX: this.pos.x, snapZ: this.pos.z, sandTop, sandBot, ring, brass, light, flash: 0 };
    ctx.burst?.(pos.clone().setY(1), this.def.color);
    ctx.onTime?.('plant');
  }
  damageGlass(dmg) {
    const g = this.glass;
    if (!g || g.dead) return;
    g.hp -= dmg;
    g.flash = 1;
    if (g.hp <= 0) g.dead = true;
  }
  castStasis(m, player, ctx) {
    this.domes ||= [];
    const n = m.count + (this.phase === 2 ? m.extra : 0);
    for (let i = 0; i < n; i++) {
      // The first on the player, the rest around them
      const a = Math.random() * Math.PI * 2, d = i === 0 ? 0 : 5 + Math.random() * 3;
      const pos = new THREE.Vector3(player.x + Math.cos(a) * d, 0, player.z + Math.sin(a) * d);
      const r0 = Math.hypot(pos.x, pos.z);
      if (r0 > 26) pos.multiplyScalar(26 / r0);
      const g = new THREE.Group();
      const domeMat = new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(m.radius, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
      const faceMat = new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const rim = new THREE.Mesh(new THREE.RingGeometry(m.radius - 0.15, m.radius, 48).rotateX(-Math.PI / 2), faceMat);
      rim.position.y = 0.06;
      // Twelve ticks, like a dial, around the rim; one hand that does not move
      const ticks = [];
      for (let k = 0; k < 12; k++) {
        const t = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.5).rotateX(-Math.PI / 2), faceMat);
        const ta = (k / 12) * Math.PI * 2;
        t.position.set(Math.cos(ta) * (m.radius - 0.5), 0.07, Math.sin(ta) * (m.radius - 0.5));
        t.rotation.y = -ta + Math.PI / 2;
        ticks.push(t);
      }
      const hand = new THREE.Mesh(new THREE.PlaneGeometry(0.16, m.radius * 0.75).translate(0, m.radius * 0.37, 0).rotateX(-Math.PI / 2), faceMat);
      hand.position.y = 0.08;
      hand.rotation.y = Math.random() * Math.PI * 2;
      g.add(dome, rim, ...ticks, hand);
      g.position.copy(pos);
      this.scene.add(g);
      this.domes.push({ g, pos, r: m.radius, t: 0, life: m.life, domeMat, faceMat, hand, dmg: m.dmg, strike: this.phase === 2 });
    }
    ctx.onTime?.('stasis');
  }
  hangPendulums(m, player, ctx) {
    this.pendulums ||= [];
    const n = m.lanes + (this.phase === 2 ? m.extra : 0);
    const base = Math.random() * Math.PI;
    for (let i = 0; i < n; i++) {
      const ang = base + i * (Math.PI / 2 + (Math.random() - 0.5) * 0.4); // a second lane crosses the first
      const dir = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
      const mid = new THREE.Vector3(player.x, 0, player.z);
      const L = 26, R = 15.5, H = 16.1;
      const g = new THREE.Group();
      const iron = new THREE.MeshStandardMaterial({ color: 0x24242c, roughness: 0.6, metalness: 0.8 });
      const brass = new THREE.MeshStandardMaterial({ color: 0x8a7038, roughness: 0.4, metalness: 0.8, emissive: this.def.color, emissiveIntensity: 0 });
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, R, 5).translate(0, -R / 2, 0), iron);
      // The blade: a broad crescent at the end of the rod, edge down, swinging along the lane
      const blade = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.22, 4, 18, Math.PI * 0.9).rotateZ(Math.PI * 1.05), brass);
      blade.scale.set(1, 1, 0.35);
      blade.position.y = -R + 1.55;
      const edge = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.07, 3, 18, Math.PI * 0.9).rotateZ(Math.PI * 1.05), new THREE.MeshBasicMaterial({ color: 0xb8f6ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      edge.position.y = -R + 1.4;
      const weight = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), brass);
      weight.position.y = -R + 1.8;
      const arm = new THREE.Group();
      arm.add(rod, blade, edge, weight);
      g.add(arm);
      g.position.set(mid.x, H, mid.z);
      g.rotation.y = ang; // the arm swings in the plane of the lane (local z)
      const laneMat = new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const lane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, L).rotateX(-Math.PI / 2), laneMat);
      lane.position.set(mid.x, 0.09, mid.z);
      lane.rotation.y = ang;
      this.scene.add(g, lane);
      const thMax = Math.asin(Math.min(0.98, (L / 2) / R));
      this.pendulums.push({ g, arm, lane, laneMat, brass, mid, dir, R, H, thMax, t: -i * 0.45, warn: m.warn, sweep: m.sweep, dmg: m.dmg, hit: false, whoosh: false });
    }
    ctx.onTime?.('pendulum');
  }
  updateTime(dt, ctx) {
    const pl = ctx.player;
    // The hourglass: its sand runs down; shattered, it is gone; run out, he steps back in time
    const g = this.glass;
    if (g) {
      g.t -= dt;
      g.flash = Math.max(0, g.flash - dt * 5);
      const k = THREE.MathUtils.clamp(g.t / g.life, 0, 1);
      g.sandTop.scale.setScalar(Math.max(0.05, k));
      g.sandBot.scale.setScalar(Math.max(0.05, 1 - k));
      const beat = 0.5 + 0.5 * Math.sin(this.time * (4 + (1 - k) * 14));
      g.ring.material.opacity = 0.25 + 0.4 * beat;
      g.ring.scale.setScalar(1 + (1 - k) * 0.3 * beat);
      g.light.intensity = 6 + 8 * beat + g.flash * 20;
      g.brass.emissive.setRGB(g.flash, g.flash, g.flash);
      g.g.rotation.y += dt * 0.6;
      if (!this.alive) { this.scene.remove(g.g); this.glass = null; }
      else if (g.dead) {
        ctx.burst?.(g.pos.clone().setY(1.2), 0xe8fcff);
        ctx.burst?.(g.pos.clone().setY(0.6), this.def.color);
        ctx.shake?.(0.35);
        this.scene.remove(g.g);
        this.glass = null;
        ctx.onTime?.('shatter');
      } else if (g.t <= 0) {
        const restored = Math.max(0, g.snapHp - this.hp);
        ctx.burst?.(this.pos.clone().setY(1.6), this.def.color);
        this.hp = Math.min(this.maxHp, Math.max(this.hp, g.snapHp));
        this.pos.x = g.snapX; this.pos.z = g.snapZ;
        ctx.burst?.(this.pos.clone().setY(1.6), 0xe8fcff);
        ctx.shake?.(0.5);
        this.scene.remove(g.g);
        this.glass = null;
        ctx.onTime?.('rewind', restored);
      }
    }
    // Stasis domes: grow in, hold, and (enraged) strike the hour as they close
    let keep = 0;
    for (const d of this.domes || []) {
      d.t += dt;
      const fadeIn = Math.min(1, d.t / 0.35), left = d.life - d.t;
      const closing = left < 1 ? 0.5 + 0.5 * Math.sin(d.t * 30) : 0;
      d.domeMat.opacity = 0.12 * fadeIn * Math.min(1, left * 2) + closing * 0.1;
      d.faceMat.opacity = 0.55 * fadeIn * Math.min(1, left * 2) + closing * 0.3;
      d.g.scale.setScalar(0.3 + 0.7 * ease(fadeIn));
      if (left <= 0) {
        if (d.strike && Math.hypot(pl.x - d.pos.x, pl.z - d.pos.z) < d.r) ctx.burn?.(d.dmg, d.pos);
        if (d.strike) ctx.burst?.(d.pos.clone().setY(0.5), this.def.color);
        this.scene.remove(d.g);
        continue;
      }
      this.domes[keep++] = d;
    }
    if (this.domes) this.domes.length = keep;
    // Pendulums: the lane lights while it is held up, then it swings through
    keep = 0;
    for (const p of this.pendulums || []) {
      p.t += dt;
      if (p.t < 0) { p.g.visible = false; this.pendulums[keep++] = p; continue; }
      p.g.visible = true;
      let th;
      if (p.t < p.warn) {
        th = -p.thMax - 0.1 + 0.1 * ease(p.t / p.warn); // held up at the far end, creaking
        p.laneMat.opacity = 0.1 + 0.3 * ease(p.t / p.warn) + 0.1 * Math.sin(p.t * 26);
        p.brass.emissiveIntensity = 0.4 * (p.t / p.warn);
      } else {
        const s = (p.t - p.warn) / p.sweep;
        th = -p.thMax + 2 * p.thMax * THREE.MathUtils.clamp(0.5 - 0.5 * Math.cos(Math.PI * Math.min(s, 1)), 0, 1);
        if (s > 1) th = p.thMax + (s - 1) * 0.4;
        p.laneMat.opacity = Math.max(0, 0.45 - s * 0.35);
        p.brass.emissiveIntensity = 0.6;
        if (!p.whoosh && s > 0.2) { p.whoosh = true; ctx.sound?.(this.def.sfx?.time?.pendulum || this.def.sfx?.whoosh.swing, p.mid, { vol: 1 }); }
        // The blade's low point, near the ground
        const bx = p.mid.x + p.dir.x * Math.sin(th) * p.R, bz = p.mid.z + p.dir.z * Math.sin(th) * p.R;
        const by = p.H - Math.cos(th) * p.R;
        if (!p.hit && s < 1 && by < 2.4) {
          const ox = pl.x - p.mid.x, oz = pl.z - p.mid.z;
          const lateral = Math.abs(ox * p.dir.z - oz * p.dir.x);
          const along = Math.hypot(pl.x - bx, pl.z - bz);
          // A jump clears it at the bottom of the swing; a roll passes through it (i-frames)
          if (lateral < 1.4 && along < 1.7 && pl.y + 0.9 < by + 1.6 && ctx.hurt(p.dmg, new THREE.Vector3(bx, 0, bz))) p.hit = true;
        }
        if (s > 1.6) { this.scene.remove(p.g); this.scene.remove(p.lane); continue; }
      }
      p.arm.rotation.x = -th; // local -X: the blade travels along +dir as th grows
      this.pendulums[keep++] = p;
    }
    if (this.pendulums) this.pendulums.length = keep;
  }
}
