import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createWorld, fitModel } from '../rosie/roseblox.js';
import { buildArena, ARENA_NAMES } from './arena.js';
import { Horde, waveRoster } from './horde.js';
import { Boss, WARDEN, WITCH, FROST, DUELIST, SHEPHERD, LAMPLIGHTER, HOURWARDEN, STARLESS, BOSSES } from './boss.js';
import { attachWeapon, sourceWeaponFrame, gripHand } from './weapon-grip.js';
import { prowlClip } from './prowl.js';
import { bladeTurn, edgeCurves, edgeNow } from './blade-edge.js';
import { retargetClips, STRIKE, strikeClipTime, createAnimationFollower } from './retarget.js';
import { CLASSES } from './classes.js';
import { ActionBuffer, recoveryReady, meleeInArc } from './combat-rules.js';
import { StaminaPool, UltimateGauge, STAMINA, ULTIMATE } from './combat-resources.js';
import { createAudio } from './audio.js';
import { createSpells } from './spells.js';
import { createVestmentFx, vestmentPerks, applyVestmentLook } from './vestment-fx.js';
import * as Prog from './progression.js';
import { createTracker, ACHIEVEMENTS, achProgress } from './achievements.js';
import { createGamepad, PAD } from './gamepad.js';
import { createTwoHandGrip, solveTwoBone, solveGrip } from './two-hand.js';

const $ = id => document.getElementById(id);

// ---------- Renderer / scene ----------
const container = $('game-container');
const PIXEL = 3; // retro pixelation factor
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(Math.ceil(window.innerWidth / PIXEL), Math.ceil(window.innerHeight / PIXEL), false);
renderer.domElement.style.width = '100%';
renderer.domElement.style.height = '100%';
renderer.domElement.style.imageRendering = 'pixelated';
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const spells = createSpells(scene); // spell projectile looks and hit effects (spells.js)
const vfx = createVestmentFx(scene); // vestment auras and headgear (vestment-fx.js)
scene.fog = new THREE.FogExp2(0x2a2470, 0.014);
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);

window.addEventListener('resize', () => {
  renderer.setSize(Math.ceil(window.innerWidth / PIXEL), Math.ceil(window.innerHeight / PIXEL), false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

// Each arena decides how much of the sky it shows (the inferno only uses it for reflections)
let skyTex = null;
let arena = null; // the hub during menus, then the chosen boss's arena
new THREE.TextureLoader().loadAsync('assets/starry-night-sky.webp').then(tex => {
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  skyTex = tex;
  arena?.setSky(tex);
}).catch(() => {});

// ---------- Audio ----------
// ---------- Profile: progress, unlocks and settings, kept in this browser (progression.js) ----------
const store = Prog.browserStorage();
const loaded = Prog.loadProfile(store);
let profile = loaded.profile;
const settings = profile.settings;
// Achievements (achievements.js): the tracker hears the fight's events; an award saves and drops the pop-up
const ach = createTracker(profile, Prog.BOSS_KEYS, { onEarn: def => { achPopup(def); saveNow(); } });
function saveNow() {
  const err = Prog.saveProfile(store, profile);
  if (err) toast(err);
  return !err;
}
function toast(text, ms = 4200) {
  const t = $('toast');
  if (!t) return;
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}
if (loaded.error) setTimeout(() => toast(loaded.error), 1200);
if (loaded.source === 'new' && !loaded.error) saveNow();
// Another tab saved: take its progress instead of overwriting it later
window.addEventListener('storage', e => {
  if (e.key !== Prog.SAVE_KEY || !e.newValue) return;
  const next = Prog.loadProfile(store);
  if (next.source === 'saved' && next.profile.rev >= profile.rev) { profile = next.profile; Object.assign(settings, profile.settings); profile.settings = settings; }
});

// ---------- Audio ----------
const MUSIC_VOL = 0.45, TITLE_VOL = 0.35;
const music = new Audio();
music.loop = true;
music.volume = MUSIC_VOL * settings.music;
// Effects and boss voices: generated clips in assets/audio/sfx, played through audio.js
const audio = createAudio({ music });
audio.setVolume(settings.sfx);
const SHARED_SFX = ['dodge', 'jump', 'flask', 'hurt', 'die', 'victory', 'ultready', 'crit'];

// Title buttons: a soft, crisp UI tick, synthesized locally (no extra audio asset).
{
  let menuClickContext;
  let menuClickNoise;
  function playMenuButtonClick(confirm) {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      menuClickContext ||= new AudioContextClass();
      const ctx = menuClickContext;
      const play = () => {
        if (ctx.state !== 'running') return;
        const t = ctx.currentTime;
        const tone = ctx.createOscillator();
        const volume = ctx.createGain();
        tone.type = 'triangle';
        tone.frequency.setValueAtTime(confirm ? 1040 : 820, t);
        tone.frequency.exponentialRampToValueAtTime(confirm ? 620 : 460, t + 0.055);
        volume.gain.setValueAtTime(0.0001, t);
        volume.gain.exponentialRampToValueAtTime(0.10, t + 0.002);
        volume.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
        tone.connect(volume).connect(ctx.destination);
        tone.onended = () => { tone.disconnect(); volume.disconnect(); };
        tone.start(t);
        tone.stop(t + 0.08);
        if (!menuClickNoise) {
          menuClickNoise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.018), ctx.sampleRate);
          const samples = menuClickNoise.getChannelData(0);
          for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        }
        const tick = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const tickVolume = ctx.createGain();
        tick.buffer = menuClickNoise;
        filter.type = 'lowpass';
        filter.frequency.value = 3200;
        tickVolume.gain.setValueAtTime(0.045, t);
        tickVolume.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
        tick.connect(filter).connect(tickVolume).connect(ctx.destination);
        tick.onended = () => { tick.disconnect(); filter.disconnect(); tickVolume.disconnect(); };
        tick.start(t);
      };
      if (ctx.state === 'suspended') ctx.resume().then(play).catch(() => {});
      else play();
    } catch (_) { /* Audio support must never block the menu. */ }
  }
  // Capture before SELECT / ENTER ARENA changes or hides the menu.
  document.addEventListener('click', event => {
    const button = event.target instanceof Element
      ? event.target.closest('button#sel-prev, button#sel-next, button#sel-go, .menu-buttons button')
      : null;
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return;
    playMenuButtonClick(button.id === 'sel-go' || button.id === 'm-start');
  }, true);
}

// ---------- Settings overlay (title and pause) ----------
// Mouse look lives in rosie/roseblox.js (kept unchanged), so sensitivity and invert-Y scale the raw mouse
// deltas before it sees them; fractions are carried so slow movements aren't lost to rounding.
// While locked on, the mouse does not turn the view at all: the camera stays on the target (Q lets go).
let lookLocked = false;
{
  let carryX = 0, carryY = 0;
  window.addEventListener('mousemove', e => {
    if (!e.isTrusted || !document.pointerLockElement) return;
    if (lookLocked) { e.stopImmediatePropagation(); return; }
    const k = settings.sens, inv = settings.invertY ? -1 : 1;
    if (k === 1 && inv === 1) return;
    e.stopImmediatePropagation();
    carryX += (e.movementX || 0) * k;
    carryY += (e.movementY || 0) * k * inv;
    const mx = Math.trunc(carryX), my = Math.trunc(carryY);
    carryX -= mx; carryY -= my;
    document.dispatchEvent(new MouseEvent('mousemove', { movementX: mx, movementY: my, clientX: e.clientX, clientY: e.clientY, bubbles: true }));
  }, true);
}
const settingsOpen = () => !$('settings').classList.contains('hidden') || progressOpen() || insightOpen();
// Progress overlay: each select stage supplies a view ({ title, html, bind })

// Keep a swing's twist but make it start and end facing forward (a ramp removes the drift between its first and
// last frame), and keep only `keep` of the twist that is left: a whole-body pivot no longer turns her round
// Hold a clip's hips over its first frame's spot on the ground (the physics body owns where she stands)
function pinHipsXZ(c) {
  for (const t of c.tracks) {
    if (!/hips\.position$/i.test(t.name)) continue;
    for (let k = 0; k < t.values.length; k += 3) { t.values[k] = t.values[0]; t.values[k + 2] = t.values[2]; }
  }
}
function unwindYawClip(c, keep = 1) {
  for (const t of c.tracks) {
    if (!/hips\.quaternion$/i.test(t.name)) continue;
    const v = t.values, n = v.length / 4, q = new THREE.Quaternion(), tw = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    const yaw = [];
    for (let k = 0; k < n; k++) { // the twist about Y per frame, unwrapped
      let a = 2 * Math.atan2(v[k * 4 + 1], v[k * 4 + 3]);
      if (k) while (a - yaw[k - 1] > Math.PI) a -= Math.PI * 2;
      if (k) while (a - yaw[k - 1] < -Math.PI) a += Math.PI * 2;
      yaw.push(a);
    }
    const T0 = t.times[0], T1 = t.times[n - 1] || 1;
    for (let k = 0; k < n; k++) {
      const u = (t.times[k] - T0) / Math.max(1e-6, T1 - T0);
      const drift = yaw[0] + (yaw[n - 1] - yaw[0]) * u;
      const remove = drift + (yaw[k] - drift) * (1 - keep);
      q.set(v[k * 4], v[k * 4 + 1], v[k * 4 + 2], v[k * 4 + 3]);
      q.premultiply(tw.setFromAxisAngle(Y, -remove));
      v[k * 4] = q.x; v[k * 4 + 1] = q.y; v[k * 4 + 2] = q.z; v[k * 4 + 3] = q.w;
    }
  }
}
let progressView = null;
const progressOpen = () => !$('progress').classList.contains('hidden');
// ---------- Fighter guide (the Abilities overlay: select screens and pause) ----------
// What the fighter does: moves, the kit as chosen (with its alternatives), the ultimate, the trait and tips
let insightOf = () => null; // the fighter browsed or chosen
const insightOpen = () => !$('insight').classList.contains('hidden');
function renderInsight() {
  const c = insightOf(); if (!c) return;
  const k = keyOfClass(c), g = c.insight || {};
  const esc = t => String(t ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const key = (kb, gp) => `<span class="kb">${kb}</span><span class="gp">${gp}</span>`;
  const row = (keys, name, desc, extra = '') => `<div class="ins-row"><span class="ins-key">${keys}</span><div><b>${esc(name)}</b><p>${esc(desc)}</p>${extra}</div></div>`;
  const cd = a => a?.cooldown ? ` <span class="ins-cd">· ${a.cooldown}s cooldown</span>` : '';
  const slot = (a, keys) => a ? `<div class="ins-row"><span class="ins-key">${keys}</span><div><b>${esc(a.name)}</b>${cd(a)}<p>${esc(a.desc || '')}</p></div></div>` : '';
  const trait = String(c.trait || '');
  $('ins-title').textContent = c.name;
  $('ins-body').innerHTML = `<div class="ins-role">${esc(g.role || '')}</div><p>${esc(c.desc || '')}</p>`
    + `<div class="ins-head">Moves</div>`
    + row(key('Left click / J', 'RB'), 'Light attack', g.light || '')
    + row(key('Right click / K', 'RT'), 'Heavy attack', g.heavy || '')
    + row(key('Shift', 'B'), 'Dodge', (g.dodge || '') + ' Hold it after a roll to sprint.')
    + `<div class="ins-head">Abilities</div>`
    + slot(c.ownAbility, key('E', 'LB')) + slot(c.abilityC, key('C', 'LT'))
    + (c.ult ? `<div class="ins-row"><span class="ins-key">${key('F', 'Y')}</span><div><b>${esc(c.ult.name)}</b> <span class="ins-cd">· ultimate, when the bar is full</span><p>${esc(c.ult.desc || '')}</p></div></div>` : '')
    + (trait ? `<div class="ins-head">Trait</div><p>${esc(trait)}</p>` : '')
    + (g.tips?.length ? `<div class="ins-head">How to play</div><ul>${g.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '')
    + `<div class="ins-head">Controls</div><ul>`
    + `<li>${key('WASD', 'L-stick')} move · ${key('Mouse', 'R-stick')} look · ${key('Space', 'A')} jump</li>`
    + `<li>${key('Q', 'R3')} lock on · ${key('Mouse wheel', 'R-stick flick')} switch target · ${key('R', 'X')} drink a flask</li>`
    + `<li>Stamina pays for every swing and roll. A melee press late in a roll becomes a rolling slash.</li>`
    + `<li>${key('Esc', 'Start')} pause</li></ul>`;
  $('ins-body').scrollTop = 0;
}
function openInsight() { renderInsight(); $('insight').classList.remove('hidden'); }
$('insight-open').onclick = openInsight;
$('pause-insight').onclick = openInsight;
$('insight-close').onclick = () => $('insight').classList.add('hidden');
function renderProgress() {
  if (!progressView) return;
  const v = progressView();
  $('prog-title').textContent = v.title;
  $('prog-body').innerHTML = v.html;
  v.bind?.($('prog-body'));
}
$('progress-open').onclick = () => { renderProgress(); $('progress').classList.remove('hidden'); };
$('progress-close').onclick = () => { $('progress').classList.add('hidden'); saveNow(); };
function applySettings() {
  music.volume = MUSIC_VOL * settings.music;
  audio.setMusicVolume(MUSIC_VOL * settings.music);
  titleMusic.volume = TITLE_VOL * settings.music; // only ever called from the overlay, after setup
  audio.setVolume(settings.sfx);
}
function openSettings() {
  $('set-music').value = settings.music;
  $('set-sfx').value = settings.sfx;
  $('set-sens').value = settings.sens;
  $('set-invert').checked = settings.invertY;
  $('settings').classList.remove('hidden');
}
function closeSettings() {
  $('settings').classList.add('hidden');
  saveNow();
}
$('settings-open').onclick = openSettings;
$('pause-settings').onclick = openSettings;
$('settings-close').onclick = closeSettings;
for (const [id, key] of [['set-music', 'music'], ['set-sfx', 'sfx'], ['set-sens', 'sens']]) {
  $(id).oninput = () => { settings[key] = +$(id).value; applySettings(); };
}
$('set-sfx').onchange = () => sfx('crit', { vol: 0.7, jitter: 0 }); // a sample at the new level
$('set-invert').onchange = () => { settings.invertY = $('set-invert').checked; };
// Keyboard-only menus (WASD to move, J or K to press): ahead of every other key handler, set up with the gamepad's
let kbUi = null;
window.addEventListener('keydown', e => kbUi?.(e), true);
// While the overlay is open the menus underneath ignore the keyboard; Escape closes it
window.addEventListener('keydown', e => {
  if (!settingsOpen()) return;
  if (e.code === 'Escape') { if (insightOpen()) $('insight-close').click(); else if (progressOpen()) $('progress-close').click(); else closeSettings(); }
  e.stopImmediatePropagation();
}, true);
$('save-export').onclick = () => {
  const url = URL.createObjectURL(new Blob([Prog.exportProfile(profile)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `dark-rooms-save-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Save exported.');
};
$('save-import').onclick = () => $('save-file').click();
$('save-file').onchange = async () => {
  const file = $('save-file').files[0];
  $('save-file').value = '';
  if (!file) return;
  const res = Prog.importProfile(await file.text().catch(() => ''));
  if (res.error) { toast(`Import failed: ${res.error}.`); return; }
  if (!confirm('Replace the progress in this browser with the imported save? The game restarts at the title.')) return;
  profile = res.profile;
  if (saveNow()) location.reload();
};

// ---------- Main menu ----------
// Shown first, over the moonlit hub (the camera slowly circles it). Start eases into fighter select.
const CREDITS = [
  ['Dark Rooms', 'A PS2-era boss rush in the moonlit ruins'],
  ['Engine', 'three.js · Rapier physics · Rosebud starter kit'],
  ['Characters, bosses & textures', 'Generated with Meshy, rigged and animated in Meshy'],
  ['Sound effects & voices', 'Generated with ElevenLabs, processed offline'],
  ['Music', 'Title: Crown of Mirth · Fight: Boss Theme'],
  ['Fonts', 'Press Start 2P · VT323 · Pirata One · EB Garamond'],
  ['Thanks', 'to everyone who walks into the dark rooms'],
];
let menuOpen = true;
let menuIdx = 0;
let menuT = 0; // seconds the menu has been up (the camera's slow circle)
const menuButtons = ['m-start', 'm-options', 'm-ach', 'm-exit']; // (Credits is hidden for now)
function menuFocus(i) {
  menuIdx = (i + menuButtons.length) % menuButtons.length;
  menuButtons.forEach((id, k) => $(id).classList.toggle('on', k === menuIdx));
}
function closeMenu() {
  if (!menuOpen) return;
  menuOpen = false;
  $('menu').classList.add('hidden');
  $('title').classList.remove('hidden');
}
$('m-start').onclick = closeMenu;
// Back to the main menu from fighter select (the select screen keeps its place underneath)
function openMenu() {
  if (menuOpen) return;
  ['progress', 'insight'].forEach(id => $(id).classList.add('hidden'));
  menuOpen = true;
  menuFocus(0);
  $('title').classList.add('hidden');
  $('menu').classList.remove('hidden');
}
// Back from boss select or the arena door to fighter select: the fighter decides what the fight loads, so this
// reloads the page, skipping the menu and landing on the fighter that was chosen
const RESELECT = 'dark-rooms-reselect';
let reselectKey = null;
try { reselectKey = sessionStorage.getItem(RESELECT); sessionStorage.removeItem(RESELECT); } catch (e) { /* private mode */ }
function backToFighters(key) {
  try { sessionStorage.setItem(RESELECT, key || ''); } catch (e) { /* the menu opens instead */ }
  location.reload();
}
// ...or straight on to boss select with that fighter already chosen
const RESELECT_BOSS = 'dark-rooms-reselect-boss';
let reselectBoss = false;
try { reselectBoss = sessionStorage.getItem(RESELECT_BOSS) === '1'; sessionStorage.removeItem(RESELECT_BOSS); } catch (e) { /* private mode */ }
function backToBosses(key) {
  try { sessionStorage.setItem(RESELECT_BOSS, '1'); } catch (e) { /* fighter select opens instead */ }
  backToFighters(key);
}
let selBack = null; // what the Back button does on the current select stage (null once the fight begins)
$('sel-back').onclick = () => selBack?.();
// Esc on a select screen goes back one step, unless an overlay is open (Esc closes that first)
window.addEventListener('keydown', e => {
  if (e.code !== 'Escape' || menuOpen || !selBack || !shown('sel-back')) return;
  if (settingsOpen() || shown('credits') || shown('achievements') || shown('howto') || shown('boons')) return;
  e.preventDefault();
  selBack();
});
if (reselectKey !== null) closeMenu(); // came back from boss select: straight to the fighters
$('m-options').onclick = () => openSettings();
$('m-credits').onclick = () => {
  $('credits-body').innerHTML = CREDITS.map(([h, t]) => `<h3>${h}</h3><div>${t}</div>`).join('');
  $('credits').classList.remove('hidden');
};
$('credits-close').onclick = () => $('credits').classList.add('hidden');
$('m-ach').onclick = () => { renderAchievements(); $('achievements').classList.remove('hidden'); };
$('ach-close').onclick = () => $('achievements').classList.add('hidden');
function renderAchievements() {
  const got = profile.ach.got;
  $('ach-sum').textContent = `${Object.keys(got).length} / ${ACHIEVEMENTS.length} earned`;
  $('ach-body').innerHTML = ACHIEVEMENTS.map(a => {
    const have = !!got[a.id], secret = a.hidden && !have;
    const pr = !have && achProgress(profile, a.id, Prog.BOSS_KEYS);
    return `<div class="ach-row${have ? ' got' : ''}"><div class="ach-ico">${secret ? '?' : '<i></i>'}</div>`
      + `<div class="ach-txt"><div class="ach-n">${secret ? '???' : a.name}</div><div class="ach-d">${secret ? 'A hidden achievement.' : a.desc}</div></div>`
      + (pr ? `<div class="ach-p">${pr[0]} / ${pr[1]}</div>` : '') + `</div>`;
  }).join('');
}
// The pop-up: drops from the top with a ding, one at a time if several land together
const achQueue = [];
let achShowing = false;
let dingCtx = null;
function achDing() {
  try {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    dingCtx ||= new C();
    if (dingCtx.state !== 'running') dingCtx.resume?.();
    const t = dingCtx.currentTime + 0.02, vol = 0.22 * (settings.sfx ?? 1);
    if (vol <= 0) return;
    // A small bell: two bright partials struck together, then a higher one a beat later
    for (const [f, at, g, len] of [[1318.5, 0, 1, 1.4], [2637, 0, 0.35, 0.8], [1975.5, 0.13, 0.8, 1.6], [3951, 0.13, 0.25, 0.7]]) {
      const o = dingCtx.createOscillator(), v = dingCtx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      v.gain.setValueAtTime(0.0001, t + at);
      v.gain.exponentialRampToValueAtTime(vol * g, t + at + 0.006);
      v.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
      o.connect(v).connect(dingCtx.destination);
      o.onended = () => { o.disconnect(); v.disconnect(); };
      o.start(t + at);
      o.stop(t + at + len + 0.05);
    }
  } catch (e) { /* no audio: the pop-up still shows */ }
}
function achPopup(def) {
  achQueue.push(def);
  if (!achShowing) achNext();
}
function achNext() {
  const def = achQueue.shift();
  const pop = $('ach-pop');
  if (!def) { achShowing = false; return; }
  achShowing = true;
  pop.querySelector('.ap-n').textContent = def.name;
  pop.querySelector('.ap-d').textContent = def.desc;
  pop.classList.add('show');
  achDing();
  setTimeout(() => { pop.classList.remove('show'); setTimeout(achNext, 500); }, 3800);
}
$('m-exit').onclick = () => {
  window.close(); // only works for windows a script opened; otherwise say goodbye
  setTimeout(() => $('goodbye').classList.remove('hidden'), 150);
};
$('goodbye-back').onclick = () => $('goodbye').classList.add('hidden');
menuButtons.forEach((id, k) => $(id).addEventListener('pointerenter', () => menuFocus(k)));
// While the menu (or one of its pages) is up, the select screens underneath ignore the keyboard
window.addEventListener('keydown', e => {
  if (!menuOpen || settingsOpen()) return;
  const page = !$('credits').classList.contains('hidden') ? 'credits' : !$('achievements').classList.contains('hidden') ? 'achievements' : !$('goodbye').classList.contains('hidden') ? 'goodbye' : null;
  if (page) {
    if (page === 'achievements' && /^(KeyW|KeyS|ArrowUp|ArrowDown)$/.test(e.code)) $('ach-body').scrollTop += /W|Up/.test(e.code) ? -60 : 60;
    else if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK') $({ credits: 'credits-close', achievements: 'ach-close', goodbye: 'goodbye-back' }[page]).click();
  } else if (e.code === 'ArrowUp' || e.code === 'KeyW') menuFocus(menuIdx - 1);
  else if (e.code === 'ArrowDown' || e.code === 'KeyS') menuFocus(menuIdx + 1);
  else if (e.code === 'Enter' || e.code === 'Space') $(menuButtons[menuIdx]).click();
  e.stopImmediatePropagation();
  e.preventDefault();
}, true);

// ---------- Gamepad ----------
// Polled in its own frame loop so it drives the menus and select screens as well as the fight. Menus get
// the arrow / Enter keys they already understand; overlays of plain buttons get a highlighted cursor;
// the fight hook (padFight, set once the player exists) maps the sticks and buttons onto the same actions.
const pad = createGamepad();
let padFight = null, padFlick = false;
let padLast = 0, padLayer = null, padSel = null;
const shown = id => { const el = $(id); return !!el && !el.classList.contains('hidden'); };
const padKey = code => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
const NAV_KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
// Overlays of buttons, topmost first, with the button that backs out of each
const PAD_LAYERS = [['boons', null], ['insight', 'insight-close'], ['settings', 'settings-close'], ['progress', 'progress-close'], ['credits', 'credits-close'], ['achievements', 'ach-close'],
  ['goodbye', 'goodbye-back'], ['howto', null], ['pause', 'resume-btn'], ['died', null], ['won', null]];
function setPadPrompts(on) {
  if (document.body.classList.contains('pad') !== on) document.body.classList.toggle('pad', on);
}
window.addEventListener('keydown', e => { if (e.isTrusted) setPadPrompts(false); }, true);
window.addEventListener('mousedown', () => { setPadPrompts(false); padSel?.classList.remove('pad-focus'); padSel = null; }, true);
window.addEventListener('gamepadconnected', () => toast('Controller connected', 2400));
function padMark(el) {
  if (padSel === el) return;
  padSel?.classList.remove('pad-focus');
  padSel = el;
  el.classList.add('pad-focus');
  el.scrollIntoView?.({ block: 'nearest' });
}
// The buttons of an overlay, and the one a cursor starts on: its main action (go on, resume, try again)
const layerItems = root => [...root.querySelectorAll('button, input[type=range], input[type=checkbox]')]
  .filter(el => el.offsetParent !== null && !el.disabled && !el.classList.contains('hidden'));
const mainItem = items => items.find(el => /-go$|^resume-btn$|^descend-btn$/.test(el.id) || el.classList.contains('retry')) || items[0];
function padButtons(root, back, dt) {
  const items = layerItems(root);
  const panel = root.querySelector('.panel');
  if (panel && pad.ry) panel.scrollTop += pad.ry * 700 * dt; // long pages (progress) scroll on the right stick
  if (!items.length) return;
  let i = items.indexOf(padSel);
  if (i < 0) padMark(items[i = items.indexOf(mainItem(items))]);
  const el = items[i];
  if (el.type === 'range' && (pad.nav === 'left' || pad.nav === 'right')) {
    const step = +el.step || 0.05, v = +el.value + (pad.nav === 'right' ? step : -step);
    el.value = Math.min(+el.max || 1, Math.max(+el.min || 0, v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (pad.nav) {
    const d = pad.nav === 'up' || pad.nav === 'left' ? -1 : 1;
    padMark(items[(i + d + items.length) % items.length]);
  }
  if (pad.pressed(PAD.A)) padSel?.click();
  else if ((pad.pressed(PAD.B) || pad.pressed(PAD.START)) && back) $(back)?.click();
}
// The keyboard drives the same cursor: W / A up, S / D down (A / D turn a slider), J, K, Enter or Space press it.
// Screens with their own keys (the main menu, the select screens) get J and K as Enter; the fight keeps its keys.
let kbInFight = () => false;
const KB_PREV = { KeyW: 1, ArrowUp: 1, KeyA: 1, ArrowLeft: 1 }, KB_NEXT = { KeyS: 1, ArrowDown: 1, KeyD: 1, ArrowRight: 1 };
const KB_OK = { KeyJ: 1, KeyK: 1, Enter: 1, Space: 1, NumpadEnter: 1 };
kbUi = e => {
  if (!e.isTrusted || e.altKey || e.ctrlKey || e.metaKey) return;
  const layer = PAD_LAYERS.find(([id]) => shown(id));
  const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (layer) {
    if (!KB_PREV[e.code] && !KB_NEXT[e.code] && !KB_OK[e.code]) return; // Esc, digits: the layer's own keys
    eat();
    if (padLayer !== layer[0]) { padSel?.classList.remove('pad-focus'); padSel = null; padLayer = layer[0]; }
    const items = layerItems($(layer[0]));
    if (!items.length) return;
    let i = items.indexOf(padSel);
    if (i < 0) padMark(items[i = items.indexOf(mainItem(items))]);
    const el = items[i];
    if (el.type === 'range' && (e.code === 'KeyA' || e.code === 'KeyD' || e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
      const step = +el.step || 0.05, v = +el.value + (e.code === 'KeyD' || e.code === 'ArrowRight' ? step : -step);
      el.value = Math.min(+el.max || 1, Math.max(+el.min || 0, v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (KB_PREV[e.code]) padMark(items[(i - 1 + items.length) % items.length]);
    else if (KB_NEXT[e.code]) padMark(items[(i + 1) % items.length]);
    else if (!e.repeat) el.click();
    return;
  }
  if (kbInFight()) return;
  if (e.repeat) return;
  if (!menuOpen && shown('play-btn') && KB_OK[e.code]) { eat(); $('play-btn').click(); return; }
  if (e.code === 'KeyJ' || e.code === 'KeyK') { eat(); padKey('Enter'); return; }
  if (menuOpen) return;
  // the select screens' corner buttons
  const hot = { KeyI: 'insight-open', KeyP: 'progress-open', KeyO: 'settings-open' }[e.code];
  if (hot && shown(hot)) { eat(); $(hot).click(); }
};
// When an overlay opens, put the cursor on its main button straight away (W / S then move it from there)
let kbLayer = null;
function kbCursor() {
  const layer = PAD_LAYERS.find(([id]) => shown(id))?.[0] ?? null;
  if (layer === kbLayer) return;
  kbLayer = layer;
  padSel?.classList.remove('pad-focus'); padSel = null; padLayer = layer;
  if (!layer) return;
  const items = layerItems($(layer));
  if (items.length) padMark(mainItem(items));
}
function padUi(dt) {
  const layer = PAD_LAYERS.find(([id]) => shown(id));
  if ((layer?.[0] ?? null) !== padLayer) {
    padLayer = layer?.[0] ?? null;
    padSel?.classList.remove('pad-focus');
    padSel = null;
  }
  if (layer) return padButtons($(layer[0]), layer[1], dt);
  const ok = pad.pressed(PAD.A) || pad.pressed(PAD.START);
  if (menuOpen) {
    if (pad.nav === 'up' || pad.nav === 'down') padKey(NAV_KEYS[pad.nav]);
    if (ok) padKey('Enter');
    return;
  }
  if (pad.pressed(PAD.B) && selBack && shown('sel-back')) { selBack(); return; }
  if (shown('play-btn')) { if (ok) $('play-btn').click(); return; }
  if (pad.nav) padKey(NAV_KEYS[pad.nav]);
  if (ok) padKey('Enter');
  if ((pad.pressed(PAD.X) || pad.pressed(PAD.SELECT)) && shown('progress-open')) $('progress-open').click();
  if (pad.pressed(PAD.Y) && shown('settings-open')) $('settings-open').click();
  if (pad.pressed(PAD.LB) && shown('insight-open')) $('insight-open').click();
}
function padLoop(t) {
  requestAnimationFrame(padLoop);
  const dt = padLast ? Math.min(0.1, (t - padLast) / 1000) : 0;
  padLast = t;
  pad.poll(dt);
  kbCursor();
  if (!pad.connected) return;
  if (pad.touched) setPadPrompts(true);
  if (padFight?.(dt)) return;
  padUi(dt);
}
requestAnimationFrame(padLoop);

// Title-screen music: one shared instance for character + boss select
const titleMusic = new Audio('assets/audio/crown_of_mirth_2026-11-14t154354.mp3');
titleMusic.loop = true;
titleMusic.volume = TITLE_VOL * settings.music;
let titleMusicWanted = true;
function playTitleMusic() {
  titleMusicWanted = true;
  if (!titleMusic.paused) return; // already playing: never restart or layer it
  const p = titleMusic.play();
  if (p && p.catch) p.catch(() => {}); // autoplay blocked: the next gesture retries
}
function stopTitleMusic() {
  titleMusicWanted = false;
  titleMusic.pause();
}
// Retry on the first user gestures in case autoplay was blocked
const unlockTitleMusic = () => {
  if (!titleMusicWanted) return;
  if (titleMusic.paused) playTitleMusic();
  else {
    window.removeEventListener('pointerdown', unlockTitleMusic);
    window.removeEventListener('keydown', unlockTitleMusic);
  }
};
window.addEventListener('pointerdown', unlockTitleMusic);
window.addEventListener('keydown', unlockTitleMusic);
playTitleMusic();
function sfx(name, opts) {
  return name ? audio.play(name, opts) : null;
}

// ---------- Load ----------
const loader = new GLTFLoader();
// Support compressed GLBs (Draco / Meshopt) so optimized re-exports load much faster
const draco = new DRACOLoader();
draco.setDecoderPath('./vendor/three/examples/jsm/libs/draco/gltf/'); // local copy; was the gstatic CDN
loader.setDRACOLoader(draco);
loader.setMeshoptDecoder(MeshoptDecoder);
const modelCache = {};
// Every model is downloaded and parsed once, then shared (preview, fight, retry)
const loadModel = url => (modelCache[url] ||= loader.loadAsync(url).then(shrinkTextures).catch(() => null));
// The Meshy skins ship 2048px textures. The game renders at a third of the screen's resolution, where a
// 1024px map looks identical, so halve them once at load: a quarter of the video memory and upload time.
const MAX_TEXTURE = 1024;
const TEXTURE_SLOTS = ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap'];
async function shrinkTextures(gltf) {
  if (!gltf?.scene || typeof createImageBitmap !== 'function') return gltf;
  const done = new Set();
  const jobs = [];
  gltf.scene.traverse(o => {
    for (const m of [].concat(o.material || [])) {
      for (const slot of TEXTURE_SLOTS) {
        const tex = m[slot];
        const img = tex?.image;
        if (!img || done.has(img)) continue;
        done.add(img);
        const big = Math.max(img.width || 0, img.height || 0);
        if (big <= MAX_TEXTURE) continue;
        const k = MAX_TEXTURE / big;
        jobs.push(createImageBitmap(img, {
          resizeWidth: Math.round(img.width * k), resizeHeight: Math.round(img.height * k), resizeQuality: 'medium',
          premultiplyAlpha: 'none', colorSpaceConversion: 'none',
        }).then(small => {
          tex.image = small; // textures sharing this image share its source, so they all pick it up
          tex.needsUpdate = true;
          img.close?.();
        }).catch(() => { /* keep the original */ }));
      }
    }
  });
  await Promise.all(jobs);
  return gltf;
}
// Show download progress so a slow connection never looks frozen
const loadingStatus = () => {
  let loaded = 0, total = 0;
  for (const p of Object.values(progress)) { loaded += p.loaded; total += p.total; }
  const el = $('loading');
  if (el && startupLoading) el.textContent = total ? `${loadingLabel}... ${Math.min(99, Math.round((loaded / total) * 100))}%` : `${loadingLabel}...`;
};
let loadingLabel = 'Loading';
const progress = {};
let startupLoading = true;
const origLoad = loader.loadAsync.bind(loader);
const onProg = url => e => {
  if (e.lengthComputable) { progress[url] = { loaded: e.loaded, total: e.total }; loadingStatus(); }
};
// Models are kept in the browser's persistent cache, so returning to the menu
// (Change Class) reuses them from disk instead of downloading everything again
const MODEL_CACHE = 'dark-rooms-models-v10';
const cacheOpen = (async () => {
  try {
    // Drop older versions so a replaced model is never served stale
    for (const k of await caches.keys()) if (k.startsWith('dark-rooms-models-') && k !== MODEL_CACHE) await caches.delete(k);
    return await caches.open(MODEL_CACHE);
  } catch (e) { return null; }
})();
async function fetchCached(url) {
  const cache = await cacheOpen;
  if (!cache) return null;
  const abs = new URL(url, location.href).href;
  let res = await cache.match(abs).catch(() => null);
  if (res) return res.arrayBuffer();
  res = await fetch(abs);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const total = +res.headers.get('content-length') || 0;
  const reader = res.body?.getReader();
  let buf;
  if (reader) {
    const chunks = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      if (total) onProg(url)({ lengthComputable: true, loaded, total });
    }
    buf = new Uint8Array(loaded);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    buf = buf.buffer;
  } else {
    buf = await res.arrayBuffer();
  }
  cache.put(abs, new Response(buf.slice(0), { headers: { 'content-type': 'model/gltf-binary' } })).catch(() => {});
  return buf;
}
loader.loadAsync = async url => {
  try {
    const buf = await fetchCached(url);
    if (buf) return await loader.parseAsync(buf, THREE.LoaderUtils.extractUrlBase(url));
  } catch (e) { /* fall back to a normal load */ }
  return origLoad(url, onProg(url));
};
// Start the first fighter only (small head start without starving the boss download)
{
  const first = Object.values(CLASSES)[0];
  loadModel(first.model);
  if (first.animSource) loadModel(first.animSource); // its idle, so the first fighter appears animated
}
// Witch files are fetched once a fighter is chosen, so they don't slow the first screen
let witchFiles = null;
let fightChosen = false; // set once the boss is picked
const loadWitchFiles = () => (witchFiles ||= Promise.all([
  loadModel('assets/models/hollow-witch-boss.glb'),
  loadModel('assets/models/Meshy_AI_ps2_hollow_witch_staf_1114151256_texture.glb'),
  loadModel('assets/models/Meshy_AI_ps2_hollow_witch_rigged_20261114_animated_mixamo_All_animation.glb'),
]).then(([animSrc, staff, skin]) => {
  // New witch skin wearing the original witch's animations (only the clips she plays)
  if (animSrc && skin) {
    try {
      const wanted = [
        'Idle', 'Walk', 'Run', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Enter', 'Spell_Simple_Shoot',
        'Spell_Simple_Exit', 'OverhandThrow', 'Hit_Knockback', 'LayToIdle', 'Death01', 'Idle_Torch_Loop',
      ];
      const src = animSrc.animations.filter(c => wanted.includes(c.name));
      const clips = retargetClips(animSrc.scene, src.length ? src : animSrc.animations, skin.scene);
      if (clips && clips.length) { skin.animations = clips; return [skin, staff]; }
    } catch (e) {
      console.warn('Witch retarget failed, using original witch', e);
    }
  }
  return [animSrc, staff];
}));
// Boss: PS2 knight skin wearing the original warden's animations, plus a greatsword
const [bossSkin, bossAnimSrc, bossSword] = await Promise.all([
  loadModel('assets/models/ps2_boss_knight_rigged.glb'),
  loadModel('assets/models/violet-warden-boss.glb'),
  loadModel('assets/models/ps2_boss_greatsword.glb'),
]);
let bossGltf = bossAnimSrc;
if (bossSkin && bossAnimSrc) {
  try {
    const wanted = ['Idle', 'Walk', 'Run', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C', 'Sword_Attack', 'Sword_Dash',
      'NinjaJump_Start', 'NinjaJump_Land', 'Sword_Idle', 'Spell_Simple_Shoot', 'Spell_Simple_Enter', 'OverhandThrow', 'Hit_Knockback', 'LayToIdle', 'Death01'];
    const clips = retargetClips(bossAnimSrc.scene, bossAnimSrc.animations.filter(c => wanted.includes(c.name)), bossSkin.scene);
    if (clips && clips.length) {
      // Measure how the source rig held its own sword, so the greatsword swings along the same line
      const srcIdle = bossAnimSrc.animations.find(c => c.name === 'Idle');
      const tgtIdle = clips.find(c => c.name === 'Idle');
      try { bossSkin.weaponFrame = sourceWeaponFrame(bossAnimSrc.scene, bossSkin.scene, srcIdle, tgtIdle); } catch (e) { /* aim-based grip instead */ }
      bossSkin.animations = clips;
      bossGltf = bossSkin;
    }
  } catch (e) {
    console.warn('Boss retarget failed, using original boss', e);
  }
} else if (bossSkin) {
  bossGltf = bossSkin;
}

const world = await createWorld();
arena = buildArena(scene, world, renderer, 'hub', skyTex);
const warden = new Boss(scene, world, bossGltf, bossSword, WARDEN);
// Ymir, the Frost Giant: the game-ready model with a Meshy rig and his own Meshy clips (no retarget).
// Clips are renamed to the roles the boss code plays, the long ones trimmed to the part that matters,
// and the hips pinned to the rest stance: several clips step or lean the hips sideways (a metre at giant
// scale), and the jump clip's own rise is dropped because the boss code flies the arc itself.
const FROST_CLIPS = {
  Idle: ['Idle'], Walk: ['Walk'], Run: ['Run'], Hit: ['Hit_Knockback'], Death: ['Death01'],
  SwipeL: ['Frost_SwipeL', 0.2, 2.1], SwipeR: ['Frost_SwipeR'], Slam: ['Frost_Slam'], Smash: ['Frost_Smash'],
  Roar: ['Frost_Roar', 0.7, 4.4], Leap: ['Frost_Leap', 1.3, 3.6], Throw: ['Frost_Throw', 1.7, 4.9],
};
// Caelum: Meshy rig with its own clips, renamed into roles and trimmed of long lead-ins (strike marks in retarget.js)
const DUELIST_CLIPS = {
  Combat_Stance: ['Idle'], Walk_Fight_Forward_inplace: ['Walk'], Lean_Forward_Sprint_inplace: ['Run'],
  Hit_Reaction: ['Hit_Knockback'], Dead: ['Death01'], Stand_Dodge_1: ['Duel_Step'], Charged_Spell_Cast: ['Duel_Eclipse'],
  Right_Hand_Sword_Slash: ['Duel_SlashR'], Left_Slash: ['Duel_SlashL', 0.5, 2.2], Thrust_Slash: ['Duel_Thrust', 0, 1.8],
  Charged_Slash: ['Duel_Charged'], Sword_Judgment: ['Duel_Judgment', 0, 2.2], Sword_Parry: ['Duel_Parry'],
  Charged_Upward_Slash: ['Duel_Upward', 0.2, 2.0], Basic_Jump: ['Duel_Leap', 1.3, 3.6], Reaping_Swing: ['Duel_Reap', 2.6, 5.0],
  Axe_Spin_Attack: ['Duel_Spin'],
};
function bossClips(g, table, hopClip) {
  const restHips = g.scene.getObjectByName('Hips')?.position.clone();
  const clips = [];
  for (const c of g.animations) {
    const role = table[c.name];
    if (!role) continue;
    const [name, from, to] = role;
    const fps = 30;
    const clip = from !== undefined ? THREE.AnimationUtils.subclip(c, name, Math.round(from * fps), Math.round(to * fps), fps) : c;
    clip.name = name;
    for (const t of clip.tracks) {
      if (!restHips || !/Hips\.position$/.test(t.name)) continue;
      const v = t.values;
      for (let i = 0; i < v.length; i += 3) {
        v[i] = restHips.x;
        v[i + 2] = restHips.z;
        if (name === hopClip) v[i + 1] = Math.min(v[i + 1], restHips.y);
      }
    }
    clips.push(clip);
  }
  return clips;
}
// Vorhal: Meshy rig with his own clips; his flock is the Necromancer's skeleton (cloned per minion in boss.js)
const SHEPHERD_CLIPS = {
  Combat_Stance: ['Idle'], Slow_Orc_Walk_inplace: ['Walk'], Standard_Forward_Charge_inplace: ['Run'],
  Hit_Reaction: ['Hit_Knockback'], 'Armature|Dead|baselayer': ['Death01'], Dead: ['Death01'],
  Left_Slash: ['Shep_ClawL', 0.1, 1.6], Right_Hand_Sword_Slash: ['Shep_ClawR'], Charged_Ground_Slam: ['Shep_Slam'],
  Charged_Spell_Cast: ['Shep_Raise'], Chest_Pound_Taunt: ['Shep_Toll', 1.0, 3.2], Zombie_Scream: ['Shep_Scream'],
};
let shepherdReady = null;
const getShepherd = () => (shepherdReady ||= Promise.all([
  loadModel('assets/models/ps2_bone_shepherd_rigged.glb'), loadModel('assets/models/class-skeleton.glb'),
]).then(async ([g, skel]) => {
  if (!g) return null;
  g.animations = bossClips(g, SHEPHERD_CLIPS);
  const b = new Boss(scene, world, g, null, SHEPHERD);
  b.setHordeModel(skel);
  b.setActive(false);
  showcasePose(b);
  await warmBoss(b);
  return b;
}));
// Ossian: Meshy rig with his own clips (library walk/hit/death/scream plus text-to-motion pole moves), and his pole
const LAMP_CLIPS = {
  Lamp_Idle: ['Idle'], Spear_Walk_inplace: ['Walk'], Hit_Reaction: ['Hit_Knockback'], Dead: ['Death01'], Zombie_Scream: ['Lamp_Scream'],
  Lamp_Sweep: ['Lamp_Sweep'], Lamp_Thrust: ['Lamp_Thrust'], Lamp_Slam: ['Lamp_Slam'], Lamp_Flare: ['Lamp_Flare'],
  Lamp_Snuff: ['Lamp_Snuff'], Lamp_Wicks: ['Lamp_Wicks'],
};
let lampReady = null;
const getLamplighter = () => (lampReady ||= Promise.all([
  loadModel('assets/models/ps2_lamplighter_rigged.glb'), loadModel('assets/models/ps2_lamplighter_pole.glb'),
]).then(async ([g, pole]) => {
  if (!g) return null;
  g.animations = bossClips(g, LAMP_CLIPS, 'Lamp_Slam');
  const walk = g.animations.find(c => c.name === 'Walk');
  if (walk) { const run = walk.clone(); run.name = 'Run'; g.animations.push(run); } // a long stride either way
  const b = new Boss(scene, world, g, pole, LAMPLIGHTER);
  b.setActive(false);
  showcasePose(b);
  await warmBoss(b);
  return b;
}));
const HOUR_CLIPS = {
  Hour_Idle: ['Idle'], Spear_Walk_inplace: ['Walk'], Hit_Reaction: ['Hit_Knockback'], Dead: ['Death01'], Zombie_Scream: ['Hour_Scream'],
  Hour_Sweep: ['Hour_Sweep'], Hour_Slam: ['Hour_Slam'], Hour_Spin: ['Hour_Spin'], Hour_Plant: ['Hour_Plant'],
  Hour_Cast: ['Hour_Cast'], Hour_Pull: ['Hour_Pull'],
};
let hourReady = null;
const getHourwarden = () => (hourReady ||= Promise.all([
  loadModel('assets/models/ps2_hourwarden_rigged.glb'), loadModel('assets/models/ps2_hourwarden_glaive.glb'),
]).then(async ([g, glaive]) => {
  if (!g) return null;
  // His swings step the hips forward; the boss moves himself, so pin them over the feet
  const rest = g.scene.getObjectByName('Hips')?.position.clone();
  if (rest) for (const c of g.animations) {
    if (!/^Hour_(Sweep|Slam|Spin|Plant|Cast|Pull)$/.test(c.name)) continue;
    for (const t of c.tracks) {
      if (!/Hips\.position$/.test(t.name)) continue;
      for (let i = 0; i < t.values.length; i += 3) { t.values[i] = rest.x; t.values[i + 2] = rest.z; }
    }
  }
  g.animations = bossClips(g, HOUR_CLIPS, 'Hour_Slam');
  const walk = g.animations.find(c => c.name === 'Walk');
  if (walk) { const run = walk.clone(); run.name = 'Run'; g.animations.push(run); }
  const b = new Boss(scene, world, g, glaive, HOURWARDEN);
  b.setActive(false);
  showcasePose(b);
  await warmBoss(b);
  return b;
}));
// Noctael: his own stance, stride, sweep-and-chop, grasp and great inhale (`ps2_starless_moves.glb`, made on his rig);
// the turning spin, the pull, hit, death and scream are the Keeper's, retargeted (a fresh parse, because
// getHourwarden renames the clips of the shared cached copy)
const STAR_BORROWED = { Hit_Reaction: ['Hit_Knockback'], Zombie_Scream: ['Star_Scream'], Hour_Spin: ['Star_Spin'], Hour_Pull: ['Star_Pull'] };
const STAR_OWN = { Star_Stance: [['Idle']], Star_Stride: [['Walk', 0, 4.5, 1.7]], Star_Combo: [['Star_Sweep', 0.2, 1.6], ['Star_Slam', 2.1, 3.7]], Star_Grasp: [['Star_Cast', 0, 2.4]], Star_Inhale: [['Star_Plant']], Star_Death: [['Death01']] };
let starReady = null;
const getStarless = () => (starReady ||= Promise.all([
  loadModel('assets/models/ps2_starless_rigged.glb'), loadModel('assets/models/ps2_starless_glaive.glb'),
  loadModel('assets/models/ps2_starless_moves.glb'), loader.loadAsync('assets/models/ps2_hourwarden_rigged.glb').catch(() => null),
]).then(async ([g, glaive, moves, src]) => {
  if (!g) return null;
  const borrowed = src ? retargetClips(src.scene, src.animations.filter(c => STAR_BORROWED[c.name]), g.scene, 30) || [] : [];
  g.animations = bossClips({ scene: g.scene, animations: borrowed }, STAR_BORROWED);
  const rest = g.scene.getObjectByName('Hips')?.position;
  for (const c0 of moves?.animations || []) for (const [name, from, to, rate] of STAR_OWN[c0.name] || []) {
    const c = from !== undefined ? THREE.AnimationUtils.subclip(c0, name, Math.round(from * 30), Math.round(to * 30), 30) : c0.clone();
    c.name = name;
    if (rate) { for (const t of c.tracks) t.times = t.times.map(x => x / rate); c.duration /= rate; }
    for (const t of c.tracks) { // he moves himself: hips over the feet, and the inhale's rearing stays on the ground
      if (!rest || !/Hips\.position$/.test(t.name)) continue;
      const v = t.values, y0 = v[1];
      for (let i = 0; i < v.length; i += 3) { v[i] = rest.x; v[i + 2] = rest.z; if (name === 'Star_Plant') v[i + 1] = Math.min(v[i + 1], y0); }
    }
    g.animations.push(c);
  }
  const walk = g.animations.find(c => c.name === 'Walk');
  if (walk) { const run = walk.clone(); run.name = 'Run'; g.animations.push(run); }
  // The glaive is an untextured sculpt: black starmetal with a faint violet heat
  glaive?.scene.traverse(o => { if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ color: 0x17121f, roughness: 0.32, metalness: 0.75, emissive: 0x5a2ad0, emissiveIntensity: 0.32, flatShading: true }); });
  const b = new Boss(scene, world, g, glaive, STARLESS);
  b.setActive(false);
  showcasePose(b);
  await warmBoss(b);
  return b;
}));
let duelistReady = null;
const getDuelist = () => (duelistReady ||= loadModel('assets/models/ps2_eclipsed_duelist_rigged.glb').then(async g => {
  if (!g) return null;
  g.animations = bossClips(g, DUELIST_CLIPS, 'Duel_Leap');
  const d = new Boss(scene, world, g, null, DUELIST);
  d.setActive(false);
  showcasePose(d);
  await warmBoss(d);
  return d;
}));
let frostReady = null;
const getFrost = () => (frostReady ||= loadModel('assets/models/ps2_frost_giant_v2_rigged.glb').then(async g => {
  if (!g) return null;
  const restHips = g.scene.getObjectByName('Hips')?.position.clone();
  const clips = [];
  for (const c of g.animations) {
    const role = FROST_CLIPS[c.name];
    if (!role) continue;
    const [name, from, to] = role;
    const fps = 30;
    const clip = from !== undefined ? THREE.AnimationUtils.subclip(c, name, Math.round(from * fps), Math.round(to * fps), fps) : c;
    clip.name = name;
    for (const t of clip.tracks) {
      if (!restHips || !/Hips\.position$/.test(t.name)) continue;
      const v = t.values;
      for (let i = 0; i < v.length; i += 3) {
        v[i] = restHips.x;
        v[i + 2] = restHips.z;
        if (name === 'Frost_Leap') v[i + 1] = Math.min(v[i + 1], restHips.y);
      }
    }
    clips.push(clip);
  }
  g.animations = clips;
  const f = new Boss(scene, world, g, null, FROST);
  f.setActive(false);
  showcasePose(f);
  await warmBoss(f);
  return f;
}));
let witchReady = null;
const getWitch = () => (witchReady ||= loadWitchFiles().then(async ([g, s]) => {
  const w = new Boss(scene, world, g, s, WITCH);
  w.setActive(false);
  // Ready her exactly as she will be shown, while she is still hidden
  showcasePose(w);
  await warmBoss(w);
  return w;
}));
startupLoading = false;
let boss = warden;

// ---------- Character select: 3D preview on a lit spot in the arena ----------
let selecting = true;
const PREVIEW_POS = new THREE.Vector3(0.3, 0, 8);
const previewLight = new THREE.PointLight(0xcfd8ff, 30, 10, 1.6);
previewLight.position.set(0.5, 3, 10.5);
scene.add(previewLight);
const previewCache = {};
const idleCache = {}; // retargeted preview idles, per class model
let preview = null; // { obj, mixer }
let previewToken = 0;
const cachedLoad = url => (previewCache[url] ||= loadModel(url));
let preloadStopped = false;

// Warm the cache in the background, two files at a time, so browsing is instant.
// Previews only need the body model; weapons/anim sources come after. Stops once a class is picked
// so the chosen fighter's files don't compete for bandwidth.
function preloadClasses(startIdx) {
  const list = Object.values(CLASSES);
  const order = [];
  for (let i = 0; i < list.length; i++) {
    const k = i % 2 ? Math.ceil(i / 2) : -i / 2; // 0, +1, -1, +2, -2 ... neighbours first
    order.push(list[((startIdx + k) % list.length + list.length) % list.length]);
  }
  // Each task readies one fighter completely (body + animation rig + idle), neighbours first
  let next = 0;
  const worker = async () => {
    while (!preloadStopped && next < order.length) await prepareIdle(order[next++]);
  };
  worker();
  worker();
  worker();
}

// ---------- Title backdrop: the Warden looms in a red aura ----------
const aura = (() => {
  const N = 260;
  const pos = new Float32Array(N * 3);
  const seeds = [];
  for (let i = 0; i < N; i++) {
    seeds.push({ a: Math.random() * Math.PI * 2, r: 0.8 + Math.random() * 3.2, y: Math.random() * 8, s: 0.8 + Math.random() * 2.2, w: (Math.random() - 0.5) * 0.8 });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.PointsMaterial({ map: tex, size: 0.45, color: 0xff3a1a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const points = new THREE.Points(geo, mat);
  // Thin rising streaks
  const SN = 40;
  const spos = new Float32Array(SN * 6);
  const sseeds = [];
  for (let i = 0; i < SN; i++) sseeds.push({ a: Math.random() * Math.PI * 2, r: 1 + Math.random() * 2.6, y: Math.random() * 9, s: 3 + Math.random() * 3 });
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', new THREE.BufferAttribute(spos, 3));
  const streaks = new THREE.LineSegments(sgeo, new THREE.LineBasicMaterial({ color: 0xff2a10, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
  // Glowing scorched ring under his feet
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.4, 3.6, 48), new THREE.MeshBasicMaterial({ color: 0xff2010, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  const light = new THREE.PointLight(0xff3010, 30, 16, 1.8);
  light.position.y = 2.5;
  const group = new THREE.Group();
  group.add(points, streaks, ring, light);
  group.position.copy(boss.pos);
  scene.add(group);
  const PAL = {
    red: [0xff3a1a, 0xff2a10, 0xff2010, 0xff3010],
    purple: [0xa040ff, 0x9a30ff, 0x8a20ff, 0x9a40ff],
    ice: [0x7ad8ff, 0x9fe6ff, 0x5ac0ff, 0xc8f2ff],
    eclipse: [0x5a4ac0, 0x3a2a90, 0x7a6ae0, 0x2a1a70],
    grave: [0x6aff4a, 0x3a8a2a, 0xb8ff9a, 0x1a4a12],
    lamp: [0xffc870, 0xffb050, 0xffe0a0, 0xa06a20],
    time: [0x7ae8ff, 0xb0f4ff, 0xc8a860, 0x3a8aa0],
  };
  let palKey = 'red';
  return {
    group,
    setPalette(key) {
      if (key === palKey || !PAL[key]) return;
      palKey = key;
      const p = PAL[key];
      mat.color.setHex(p[0]);
      streaks.material.color.setHex(p[1]);
      ring.material.color.setHex(p[2]);
      light.color.setHex(p[3]);
    },
    update(dt, t) {
      for (let i = 0; i < N; i++) {
        const s = seeds[i];
        s.y += s.s * dt;
        s.a += s.w * dt;
        if (s.y > 8.5) { s.y = 0; s.r = 0.8 + Math.random() * 3.2; }
        const r = s.r * (1 - s.y / 14);
        pos[i * 3] = Math.sin(s.a) * r;
        pos[i * 3 + 1] = s.y;
        pos[i * 3 + 2] = Math.cos(s.a) * r;
      }
      geo.attributes.position.needsUpdate = true;
      for (let i = 0; i < SN; i++) {
        const s = sseeds[i];
        s.y += s.s * dt;
        if (s.y > 10) { s.y = 0; s.a = Math.random() * Math.PI * 2; }
        const x = Math.sin(s.a) * s.r;
        const z = Math.cos(s.a) * s.r;
        spos.set([x, s.y, z, x, s.y + 0.9, z], i * 6);
      }
      sgeo.attributes.position.needsUpdate = true;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      ring.material.opacity = 0.2 + 0.25 * pulse;
      ring.scale.setScalar(1 + pulse * 0.08);
      light.intensity = 22 + 18 * pulse + Math.random() * 5;
      mat.size = 0.4 + 0.1 * pulse;
    },
  };
})();
// Select-screen showcase. Every boss is shown the same way every time it is picked: its showcase clip
// restarted from the first frame and applied before the boss is drawn. Morgrath's guard stance turns his
// torso sideways, so he is angled back toward the camera: square on, the greatsword reads as held out in
// guard; seen straight on, as a thin stick at his hip.
const SHOWCASE = {
  warden: { clip: 'Sword_Idle', yaw: 0.35 },
  witch: { clip: 'Spell_Simple_Idle_Loop', yaw: 0.25 },
  frost: { clip: 'Idle', yaw: 0 },
  // Smaller than the others: a closer camera that frames him above the story text
  shepherd: { clip: 'Idle', yaw: 0.1 },
  duelist: { clip: 'Idle', yaw: 0.2, cam: { y: 1.7, z: 5.6, look: 0.9 } },
};
function showcasePose(b) {
  const look = SHOWCASE[b.def.key] || { clip: 'Idle', yaw: 0 };
  const clip = b.clips[look.clip] ? look.clip : b.clips[b.def.idleClip] ? b.def.idleClip : 'Idle';
  b.yaw = look.yaw;
  b.pose.rotation.set(0.08, 0, 0);
  b.sync();
  if (b.mixer) {
    b.mixer.stopAllAction();
    b.current = '';
    b.currentAction = null;
    b.play(clip, { loop: true, fade: 0 });
    b.mixer.update(0); // the very first drawn frame is already in the stance
  }
  b.root.updateMatrixWorld(true);
}
// Upload a hidden boss's textures and compile its shaders now, so its first appearance doesn't hitch
async function warmBoss(b) {
  const textures = new Set();
  b.root.traverse(o => {
    for (const m of [].concat(o.material || [])) {
      for (const slot of TEXTURE_SLOTS) if (m[slot]?.isTexture && m[slot].image) textures.add(m[slot]);
    }
  });
  for (const tex of textures) { try { renderer.initTexture(tex); } catch (e) { /* uploads on first draw */ } }
  try { await renderer.compileAsync(b.root, camera, scene); } catch (e) { /* compiles on first draw */ }
}
showcasePose(boss);

async function showPreview(c) {
  const token = ++previewToken;
  if (preview) { preview.obj.visible = false; preview = null; }
  // Fighters are built ahead of time; only wait if this one somehow isn't ready yet
  const spinner = setTimeout(() => { if (token === previewToken) $('sel-loading').classList.remove('hidden'); }, 120);
  const built = await buildPreview(c);
  clearTimeout(spinner);
  if (token !== previewToken || !built) return;
  $('sel-loading').classList.add('hidden');
  built.obj.visible = true;
  built.obj.rotation.y = 0;
  preview = built;
}

// Pre-built spinning figures, one per fighter, kept hidden in the scene until shown
const builtPreviews = {};
function buildPreview(c) {
  return (builtPreviews[c.model] ||= (async () => {
    const [gltf, idle] = await Promise.all([cachedLoad(c.model), prepareIdle(c)]);
    if (!gltf) return null;
    const p = makePreviewObject(c, gltf, idle);
    scene.add(p.obj);
    // Upload its meshes/textures to the GPU now so showing it later doesn't hitch
    try { renderer.compile(p.obj, camera, scene); } catch (e) { /* first show compiles instead */ }
    p.obj.visible = false;
    return p;
  })());
}

function makePreviewObject(c, gltf, idle) {
  // Fresh detached copy each time (the cached original may already be in use)
  const inst = SkeletonUtils.clone(gltf.scene);
  inst.position.set(0, 0, 0);
  inst.rotation.set(0, 0, 0);
  inst.scale.set(1, 1, 1);
  if (c.tint) tintModel(inst, c.tint);
  const obj = fitModel(inst, { height: c.height });
  // Safety net: re-measure and correct the scale if the fit came out wrong
  obj.position.set(0, 0, 0);
  obj.rotation.set(0, 0, 0);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj, true);
  const h = box.max.y - box.min.y;
  const want = c.height || 1.8;
  if (isFinite(h) && h > 0 && Math.abs(h / want - 1) > 0.15) {
    obj.scale.multiplyScalar(want / h);
  }
  obj.position.copy(PREVIEW_POS);
  obj.rotation.y = 0;
  let mixer = null;
  if (idle) {
    mixer = new THREE.AnimationMixer(inst);
    mixer.clipAction(idle).play();
    mixer.update(0); // apply the first idle frame before the figure is ever drawn
  }
  return { obj, mixer };
}

// Test hook for the select screens (the main __dbg handle only exists once a fight has loaded)
if (new URLSearchParams(location.search).has('debug')) window.__sel = { THREE, scene, camera, renderer, builtPreviews, CLASSES, cachedLoad, retargetClips, refPoseFor: (...a) => refPoseFor(...a), SkeletonUtils };
// Idle clip for a fighter's preview: borrowed from its animation rig when it has one,
// otherwise its own idle. Computed once per fighter (download + retarget), then reused.
function prepareIdle(c) {
  const url = c.model;
  if (idleCache[url]) return idleCache[url];
  return (idleCache[url] = (async () => {
    const gltf = await cachedLoad(url);
    if (!gltf) return null;
    // previewIdle: another clip from the shared set for the select screen ({ src, clip }), e.g. arms folded
    if (c.previewIdle) {
      try {
        const src = await cachedLoad(c.previewIdle.src);
        const raw = src?.animations.find(a => a.name === c.previewIdle.clip);
        const r = raw && retargetClips(SkeletonUtils.clone(src.scene), [raw], SkeletonUtils.clone(gltf.scene), 30, refPoseFor(c, src, gltf))?.[0];
        if (r) return r;
      } catch (e) { /* fall through to the usual idle */ }
    }
    // A class with its own idle (extraAnims) previews in that stance
    // ...or in a pose of its own for the select screen (`previewPose`: the weapon is not held there)
    const ownIdle = c.previewPose || (c.extraAnims && Object.entries(c.extraAnims.map).find(([, role]) => [].concat(role)[0] === 'Idle')?.[0]);
    if (ownIdle) {
      const ex = await cachedLoad(c.extraAnims.src);
      const clip = ex?.animations.find(a => a.name === ownIdle);
      if (clip) {
        try {
          let r = c.extraAnims.native ? clip.clone() : retargetClips(SkeletonUtils.clone(ex.scene), [clip], SkeletonUtils.clone(gltf.scene), 30)?.[0];
          if (r && c.extraAnims.native) for (const t of r.tracks) { // pinned in place on the plinth
            if (!/hips\.position$/i.test(t.name)) continue;
            for (let i = 0; i < t.values.length; i += 3) { t.values[i] = t.values[0]; t.values[i + 2] = t.values[2]; }
          }
          if (r) return r;
        } catch (e) { /* fall through to the borrowed idle */ }
      }
    }
    if (c.animSource) {
      const src = await cachedLoad(c.animSource);
      const srcIdle = src?.animations.find(a => a.name === (c.clipSwap?.Idle || 'Idle'));
      if (srcIdle) {
        try {
          const clip = retargetClips(SkeletonUtils.clone(src.scene), [srcIdle], SkeletonUtils.clone(gltf.scene), 30, refPoseFor(c, src, gltf))?.[0];
          if (clip) return clip; // bone names match across clones, so one clip serves every preview
        } catch (e) { /* fall back to the model's own idle */ }
      }
    }
    let idle = (gltf.animations || []).find(a => /^idle(_0?\d+)?$/i.test(a.name)) ||
      (gltf.animations || []).find(a => /idle/i.test(a.name)) || null;
    if (!idle) return null;
    // Pin the hips horizontally so the figure doesn't drift or snap
    idle = idle.clone();
    idle.tracks.forEach(t => {
      if (/hips\.position$/i.test(t.name)) {
        const v = t.values;
        for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
      }
    });
    return idle;
  })());
}

// Shared reference pose for rigs whose rest poses differ (e.g. a T-pose skin on an A-pose anim rig)
const refClipMemo = new WeakMap();
function refPoseFor(c, src, tgt) {
  if (!c.refPose || !tgt) return null;
  const s = src?.animations?.find(a => a.name === c.refPose[0]);
  const t = refClipMemo.get(tgt) || tgt.animations?.find(a => a.name === c.refPose[1]);
  if (t) refClipMemo.set(tgt, t); // remember it before the fight replaces the clip list
  return s && t ? { src: s, tgt: t } : null;
}

// Recolor a model: multiplies its textures by a tint (applied once per shared material)
function tintModel(root, hex) {
  root.traverse(o => {
    if (!o.isMesh) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
      if (!m || m.userData.tinted || !m.color) return;
      m.userData.tinted = true;
      m.color.set(hex);
      if (m.emissive) m.emissive.lerp(new THREE.Color(hex), 0.15);
      m.needsUpdate = true;
    });
  });
}

// Vestments (progression.js): recolour a fighter relative to its own colours. Idempotent and reversible, which
// matters because the preview and the fight share materials.
const keyOfClass = c => Object.keys(CLASSES).find(k => CLASSES[k] === c);
function applyVestment(root, vest) {
  applyVestmentLook(root, vest);
}

const FOE_COLORS = { warden: 0xff5a2a, witch: 0x5cff9a, frost: 0x7ad8ff, duelist: 0x9a8aff, shepherd: 0x9aff6a, lamplighter: 0xffc870, hourwarden: 0x7ae8ff, starless: 0xa070ff };
// The select camera eases toward its target from wherever it is, so no switch can make it jump
const camSmooth = { pos: new THREE.Vector3(), look: new THREE.Vector3(), init: false };

let lastSelT = 0;
let modeOnShow = false; // a game mode's own screen is up: no foe stands in the hub
let bossFocus = false, camZoom = 0;
let showcaseFlash = 0; // brief glow on the boss that was just switched to
const camLook = new THREE.Vector3();
renderer.setAnimationLoop(time => {
  if (!selecting) return;
  const dt = Math.min(0.05, (time - lastSelT) / 1000 || 0);
  lastSelT = time;
  // Smoothly push in toward the boss once a fighter has been chosen
  if (bossFocus) camZoom = Math.min(1, camZoom + dt * 0.6);
  const k = camZoom * camZoom * (3 - 2 * camZoom);
  const bp = boss.pos;
  const big = Math.max(0.62, boss.def.height / 5.2); // stand further back from a bigger foe, closer to a smaller one
  const sc = SHOWCASE[boss.def.key]?.cam;
  camera.position.set(
    THREE.MathUtils.lerp(0.4, bp.x, k),
    THREE.MathUtils.lerp(1.6, bp.y + (sc?.y ?? 2.4 * big), k),
    THREE.MathUtils.lerp(12.6, bp.z + (sc?.z ?? 7.5 * big), k));
  if (menuOpen) {
    // Main menu: a slow circle around the moonlit ruins
    menuT += dt;
    const a = 0.5 + menuT * 0.05;
    camera.position.set(Math.sin(a) * 15, 4.2, Math.cos(a) * 15 - 2);
    camLook.set(0, 3.2, -4);
  } else camLook.set(
    THREE.MathUtils.lerp(0.2, bp.x, k),
    THREE.MathUtils.lerp(1.9, bp.y + (sc?.look ?? 2.2 * big), k),
    THREE.MathUtils.lerp(0, bp.z, k));
  aura.group.visible = !menuOpen && !modeOnShow;
  if (!camSmooth.init) { camSmooth.pos.copy(camera.position); camSmooth.look.copy(camLook); camSmooth.init = true; }
  const ease = 1 - Math.exp(-7 * dt);
  camSmooth.pos.lerp(camera.position, ease);
  camSmooth.look.lerp(camLook, ease);
  camera.position.copy(camSmooth.pos);
  camLook.copy(camSmooth.look);
  camera.lookAt(camLook);
  aura.group.position.copy(bp);
  aura.setPalette({ witch: 'purple', frost: 'ice', duelist: 'eclipse', shepherd: 'grave', lamplighter: 'lamp', hourwarden: 'time', starless: 'purple' }[boss.def.key] || 'red');
  vfx.update(dt);
  if (preview) {
    preview.obj.visible = !menuOpen;
    preview.obj.rotation.y += dt * 0.5;
    preview.mixer?.update(dt);
  }
  // Warden backdrop
  boss.mixer?.update(dt);
  boss.pose.rotation.x = 0.08 + Math.sin(time / 1000 * 1.3) * 0.02;
  showcaseFlash = Math.max(0, showcaseFlash - dt * 3);
  const glow = boss.def.glow;
  for (const m of boss.mats) {
    m.emissive.setRGB(glow[0], glow[1], glow[2]);
    m.emissiveIntensity = 0.1 + 0.06 * Math.sin(time / 1000 * 2.2) + showcaseFlash * 0.6;
  }
  aura.update(dt, time / 1000);
  arena.update(1 / 60, time / 1000, false);
  renderer.render(scene, camera);
});

// Character sheet on the title screen
function renderStats(c) {
  const ehp = c.hp / (1 - (c.armor || 0));
  const ranged = !!(c.light.projectile || c.heavy.summon);
  const rows = [
    ['Vitality', ehp / 140, `${c.hp} HP${c.armor ? ` · ${Math.round(c.armor * 100)}% armor` : ''}`],
    ['Stamina', c.stamina / 125, `${c.stamina}`],
    c.heavy.summon ? ['Might', (c.heavy.summon.dmg * c.heavy.summon.max) / 70, `${c.heavy.summon.max} thralls · ${c.heavy.summon.dmg} each`]
      : ['Might', (c.light.dmg / c.light.cost) / 2.2, `${c.light.dmg} / ${c.heavy.dmg}`],
    ['Speed', c.speed / 8.8, `${c.speed} m/s`],
    ['Evasion', c.dodge.iframes / 0.28, `${c.dodge.iframes.toFixed(2)}s i-frames`],
  ];
  $('sel-story').textContent = c.story || c.desc;
  $('sel-desc').textContent = c.desc;
  $('sel-style').textContent = ranged ? 'Ranged' : 'Melee';
  $('sel-trait').textContent = c.trait;
  $('sel-stats').innerHTML = rows.map(([k, v, t]) =>
    `<div class="srow"><span class="sk">${k}</span><div class="sbar"><div style="width:${Math.round(Math.min(1, v) * 100)}%"></div></div><span class="sv">${t}</span></div>`
  ).join('') + `<div class="srow"><span class="sk">Flasks</span><span class="sv flasks">${'⚱'.repeat(c.flasks || 3)}</span></div>`;
}

// Build every fighter's spinning preview before the select screen opens, so browsing is instant
{
  const selUi = ['sel-go', 'sel-prev', 'sel-next', 'sel-count', 'sel-story', 'sel-name'];
  selUi.forEach(id => $(id).classList.add('hidden'));
  document.querySelector('.sel-hint').classList.add('hidden');
  startupLoading = true;
  loadingLabel = 'Summoning fighters';
  loadingStatus();
  const all = Object.values(CLASSES);
  let i = 0;
  // A few at a time keeps the connection busy without stalling any single fighter
  const worker = async () => { while (i < all.length) await buildPreview(all[i++]); };
  await Promise.all([worker(), worker(), worker()]);
  getWitch(); // download, retarget and warm the other bosses while the player browses fighters
  getFrost();
  getDuelist();
  getShepherd();
  getLamplighter();
  getHourwarden();
  startupLoading = false;
  selUi.forEach(id => $(id).classList.remove('hidden'));
  document.querySelector('.sel-hint').classList.remove('hidden');
}

const cls = await new Promise(resolve => {
  const list = Object.values(CLASSES);
  let idx = Math.max(0, list.findIndex(c => keyOfClass(c) === reselectKey));
  let done = false;
  selBack = openMenu;
  $('sel-back').classList.remove('hidden');
  // Mastery and vestments for the browsed fighter: a small button on screen, details in the Progress overlay
  insightOf = () => list[idx];
  const fighterMeta = () => {
    const c = list[idx], k = keyOfClass(c);
    const r = Prog.rankOf(profile.fighters[k]?.xp || 0);
    $('progress-open').textContent = r ? `Progress · Rank ${Prog.ROMAN[r]}` : 'Progress';
    buildPreview(c).then(p => {
      if (!p) return;
      const v = Prog.equippedVestment(profile, k);
      applyVestment(p.obj, v);
      vfx.attach(p.obj, v.id, c.height || 1.8);
    });
    if (progressOpen()) renderProgress();
  };
  const equip = id => {
    const k = keyOfClass(list[idx]);
    if (!Prog.vestmentUnlocked(profile, k, id)) return;
    profile.equipped[k] = id;
    saveNow();
    fighterMeta();
  };
  const cycleVestment = d => {
    if (done) return;
    const k = keyOfClass(list[idx]);
    const owned = Prog.unlockedVestments(profile, k);
    if (owned.length < 2) { toast(`Win fights to earn vestments. Next: ${Prog.VESTMENTS[1].how}`); return; }
    const cur = owned.findIndex(v => v.id === Prog.equippedVestment(profile, k).id);
    const next = owned[(cur + d + owned.length) % owned.length];
    equip(next.id);
    toast(`Vestment: ${next.name}`, 1400);
  };
  progressView = () => {
    const c = list[idx], k = keyOfClass(c), f = profile.fighters[k];
    const r = Prog.rankOf(f.xp), nextRank = Prog.RANKS[r + 1];
    const cur = Prog.equippedVestment(profile, k).id;
    const wins = Prog.BOSS_KEYS.filter(b => profile.bosses[b].beatenWith[k]).map(b => Prog.BOSS_SHORT[b]);
    return {
      title: c.name,
      html: `<div class="pv-line">Rank ${Prog.ROMAN[r]} · ${Prog.RANKS[r].title}<span class="pv-dim">${nextRank ? `${nextRank.xp - f.xp} XP to ${nextRank.title}` : 'Max rank'}</span></div>`
        + `<div class="pv-bar"><i style="width:${Math.round(Prog.rankProgress(f.xp) * 100)}%"></i></div>`
        + `<div class="pv-line pv-dim">${f.wins} wins · ${f.losses} deaths · ${wins.length ? `felled ${wins.join(', ')}` : 'no foe felled yet'}</div>`
        + `<div class="pv-head">Vestments</div><div class="pv-grid">`
        + Prog.VESTMENTS.map(v => {
          const own = Prog.vestmentUnlocked(profile, k, v.id);
          const sw = Prog.vestmentSwatch(v) + (Prog.vestmentRim(v) ? `;box-shadow:0 0 0 2px #0a0a24,0 0 8px ${Prog.vestmentRim(v)}` : '');
          const perks = vestmentPerks(v.id);
          return `<button class="pv-item${own ? '' : ' locked'}${v.id === cur ? ' on' : ''}" data-vest="${v.id}" title="${v.how}"><i style="background:${sw}"></i>${v.name}<small>${own ? (v.id === cur ? 'Worn' : 'Wear') : v.how}${perks ? `<br><span class="perk">+ ${perks}</span>` : ''}</small></button>`;
        }).join('') + '</div><div class="pv-hint">Shortcut: ▲ ▼ or W / S on this screen</div>',
      bind: body => {
        body.querySelectorAll('[data-vest]').forEach(b => { b.onclick = () => equip(b.dataset.vest); });
      },
    };
  };
  const update = () => {
    $('sel-name').textContent = list[idx].name;
    $('sel-count').textContent = `${idx + 1} / ${list.length}`;
    renderStats(list[idx]);
    showPreview(list[idx]);
    fighterMeta();
  };
  const step = d => { if (done) return; idx = (idx + d + list.length) % list.length; update(); };
  const confirm = () => {
    if (done) return;
    done = true;
    ['sel-go', 'sel-prev', 'sel-next', 'sel-count', 'sel-story'].forEach(id => $(id).classList.add('hidden'));
    document.querySelector('.sel-hint').classList.add('hidden');
    preloadStopped = true; // give the chosen fighter all the bandwidth
    getWitch(); // start fetching the other bosses while the player browses foes
    getFrost();
  getDuelist();
  getShepherd();
  getLamplighter();
  getHourwarden();
    window.removeEventListener('keydown', onKey);
    resolve(list[idx]);
  };
  const onKey = e => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') step(-1);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') step(1);
    if (e.code === 'ArrowUp' || e.code === 'KeyW') cycleVestment(-1);
    if (e.code === 'ArrowDown' || e.code === 'KeyS') cycleVestment(1);
    if (e.code === 'Enter' || e.code === 'Space') confirm();
  };
  $('sel-prev').onclick = () => step(-1);
  $('sel-next').onclick = () => step(1);
  $('sel-go').onclick = confirm;
  $('progress-open').classList.remove('hidden');
  $('insight-open').classList.remove('hidden');
  window.addEventListener('keydown', onKey);
  $('loading').textContent = '';
  update();
  if (reselectBoss && reselectKey) confirm(); // Change Boss: this fighter again, straight to the foes
});
// Remove the preview figures before choosing the boss
previewToken++;
insightOf = () => cls; // from here on the guide shows the chosen fighter (boss select, pause)
preview = null;
for (const p of Object.values(builtPreviews)) {
  p.then(b => { if (b) { vfx.detach(b.obj); scene.remove(b.obj); b.mixer?.stopAllAction(); } });
}

// ---------- Boss select: browse the bosses standing in the arena ----------
// Foes load one at a time, only when asked for: the one you browse to, or the next one of a run. Adding bosses
// therefore costs nothing up front, however long the roster gets.
const FOE_LOADERS = { warden: async () => warden, witch: getWitch, frost: getFrost, duelist: getDuelist, shepherd: getShepherd, lamplighter: getLamplighter, hourwarden: getHourwarden, starless: getStarless };
const liveFoes = { warden };
const foe = key => FOE_LOADERS[key]().then(b => { if (b) liveFoes[key] = b; return b; });
bossFocus = true;
let depth = 0; // chosen difficulty (progression.js DEPTHS), may deepen after a victory
// The Gauntlet: a fifth entry after the bosses, every foe back to back
const GAUNTLET = {
  key: 'gauntlet', epithet: 'The Gauntlet', short: 'The Gauntlet', arena: 'inferno',
  story: 'Morgrath, Vesperine, Ymir, Vorhal, Ossian, Velmoor, Caelum, then Noctael: one after another, no rest between. Your flasks refill between foes; your wounds only half close.',
  style: 'Eight arenas, one life.',
};
let gauntlet = false;
// The Daily Trial: today's seeded foe, depth and two mutators (progression.js), the same for everyone today
const todayTrial = Prog.dailyTrial();
const trialBoss = BOSSES.find(b => b.key === todayTrial.boss);
const TRIAL = {
  key: 'trial', epithet: 'Daily Trial', short: `Today's Trial`, arena: trialBoss.arena,
  story: `Today: ${trialBoss.short} at Depth ${Prog.ROMAN[todayTrial.depth]}. ${todayTrial.mutators.map(m => `${m.name}: ${m.desc}`).join(' ')}`,
  style: 'A new trial every day, the same for everyone. Win it on consecutive days to build a streak.',
};
let trialRun = false;
// Endless Descent: random foes, each round one depth deeper, a boon between rounds, until you fall
const ENDLESS = {
  key: 'endless', epithet: 'Endless Descent', short: 'the Endless Descent', arena: 'inferno',
  story: 'Foe after foe, chosen at random, each one a depth deeper than the last. Between rounds your flasks refill, half your wounds close, and you choose a boon that lasts the run.',
  style: 'How deep can you go?',
};
let endless = false;
// The Long Night: twenty waves in four acts. Waves 1-4 of an act are hordes, wave 5 its boss, all in his arena;
// three flasks an act, refilled only by felling the boss
const WAVES = {
  key: 'waves', epithet: 'The Long Night', short: 'the Long Night', arena: 'inferno',
  story: 'Twenty waves until dawn. Four hordes of the risen, then Morgrath on his throne; four more, then Vesperine in her glade; four more, then Ymir on the ice; four more, then Caelum in the drowned cloister. Three flasks for every five waves, and only a felled boss refills them.',
  style: 'Survive until dawn.',
};
const WAVE_BOSSES = ['warden', 'witch', 'frost', 'duelist'];
let wavesMode = false;
let endlessFirst = Prog.endlessNext(null);
const ENTRIES = [...BOSSES, GAUNTLET, ENDLESS, WAVES, TRIAL];
// ---------- Each game mode has its own screen ----------
const hexCss = n => '#' + n.toString(16).padStart(6, '0');
function hideModeStage() { const el = $('mode-stage'); el.className = 'hidden'; el.innerHTML = ''; document.body.classList.remove('mode-up'); }
function showModeStage(def) {
  const el = $('mode-stage');
  document.body.classList.add('mode-up');
  if (def === GAUNTLET) {
    const g = profile.gauntlet;
    el.className = 'ms-gauntlet';
    el.innerHTML = `<div class="ms-arches">${Prog.GAUNTLET_ORDER.map((k, i) => `<div class="ms-arch${i < g.reach ? ' won' : ''}" style="--c:${hexCss(FOE_COLORS[k])};--i:${i}"><b>${Prog.ROMAN[i + 1]}</b><i></i><span>${Prog.BOSS_SHORT[k]}</span></div>`).join('')}</div>
      <div class="ms-copy">Eight doors. One life. Flasks refill between foes; wounds only half close.</div>
      <div class="ms-stat">${g.clears ? `Conquered ${g.clears}× · best ${Prog.formatTime(g.best)}` : g.reach ? `Furthest: door ${Prog.ROMAN[g.reach]}` : 'No door has been opened'}</div>`;
  } else if (def === ENDLESS) {
    const e = profile.endless;
    el.className = 'ms-endless';
    el.innerHTML = `<div class="ms-well">${Array.from({ length: 9 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
      <div class="ms-depth"><small>Deepest descent</small><b>${e.best || 0}</b><small>${e.best === 1 ? 'foe' : 'foes'} felled</small></div>
      <div class="ms-copy">Random foes, each a depth deeper. Choose a boon between rounds. It only ends when you do.</div>`;
  } else if (def === WAVES) {
    const w = profile.waves;
    const acts = WAVE_BOSSES.map((k, a) => `<div class="ms-act"><div class="ms-pips">${Array.from({ length: 5 }, (_, i) => { const n = a * 5 + i + 1; return `<i class="${i === 4 ? 'boss ' : ''}${n <= w.best ? 'done' : ''}"></i>`; }).join('')}</div><span>${Prog.BOSS_SHORT[k]}</span></div>`).join('');
    el.className = 'ms-night';
    el.innerHTML = `<div class="ms-moon"></div><div class="ms-sun"></div><div class="ms-acts">${acts}</div>
      <div class="ms-copy">Twenty waves until dawn. Four hordes, then a boss, four times over. Three flasks an act.</div>
      <div class="ms-stat">${w.clears ? `Dawn reached ${w.clears}×` : w.best ? `Furthest: wave ${w.best} of 20` : 'The sun has not risen yet'}</div>`;
  } else {
    const t = profile.trials, day = t.days[todayTrial.key];
    el.className = 'ms-trial';
    el.innerHTML = `<div class="ms-cards"><div class="ms-card side" style="--r:-9deg"><small>Mutator</small><b>${todayTrial.mutators[0].name}</b><p>${todayTrial.mutators[0].desc}</p></div>
      <div class="ms-card main" style="--c:${hexCss(FOE_COLORS[todayTrial.boss])}"><small>${todayTrial.key}</small><b>${trialBoss.short}</b><p>Depth ${Prog.ROMAN[todayTrial.depth]}</p><em>${day?.won ? 'Cleared today' : day ? `${day.tries} ${day.tries === 1 ? 'attempt' : 'attempts'}` : 'Untried'}</em></div>
      <div class="ms-card side" style="--r:9deg"><small>Mutator</small><b>${todayTrial.mutators[1].name}</b><p>${todayTrial.mutators[1].desc}</p></div></div>
      <div class="ms-copy">One foe, the same for everyone today. Win on consecutive days to build a streak.</div>
      <div class="ms-stat">Streak ${t.streak} · best ${t.bestStreak}</div>`;
  }
}
await new Promise(resolve => {
  let idx = 0;
  let done = false;
  let bossToken = 0;
  const bossMeta = () => {
    if (ENTRIES[idx] === TRIAL) {
      depth = todayTrial.depth;
      const t = profile.trials, day = t.days[todayTrial.key];
      $('progress-open').textContent = day?.won ? 'Progress · Cleared today' : t.streak ? `Progress · Streak ${t.streak}` : 'Progress';
      if (progressOpen()) renderProgress();
      return;
    }
    if (ENTRIES[idx] === WAVES) {
      depth = 0;
      $('progress-open').textContent = profile.waves.clears ? `Progress · Dawn reached ${profile.waves.clears}×` : profile.waves.best ? `Progress · Wave ${profile.waves.best}` : 'Progress';
      if (progressOpen()) renderProgress();
      return;
    }
    if (ENTRIES[idx] === ENDLESS) {
      depth = 0;
      $('progress-open').textContent = profile.endless.best ? `Progress · Deepest ${profile.endless.best}` : 'Progress';
      if (progressOpen()) renderProgress();
      return;
    }
    if (ENTRIES[idx] === GAUNTLET) {
      depth = 0;
      $('progress-open').textContent = profile.gauntlet.clears ? `Progress · ${profile.gauntlet.clears} cleared` : 'Progress';
      if (progressOpen()) renderProgress();
      return;
    }
    const key = BOSSES[idx].key;
    depth = Math.min(profile.lastDepth[key] || 0, Prog.maxDepthFor(profile, key));
    $('progress-open').textContent = depth ? `Progress · Depth ${Prog.ROMAN[depth]}` : 'Progress';
    if (progressOpen()) renderProgress();
  };
  const pickDepth = d => {
    const key = BOSSES[idx].key;
    if (d > Prog.maxDepthFor(profile, key)) return;
    profile.lastDepth[key] = d;
    bossMeta();
  };
  progressView = () => {
    if (ENTRIES[idx] === TRIAL) {
      const t = profile.trials, day = t.days[todayTrial.key];
      const recent = Object.keys(t.days).sort().slice(-7);
      return {
        title: 'Daily Trial',
        html: `<div class="pv-line">${trialBoss.short} · Depth ${Prog.ROMAN[todayTrial.depth]}<span class="pv-dim">${todayTrial.key}</span></div>`
          + `<div class="pv-head">Mutators</div><div class="pv-vows">${todayTrial.mutators.map(m => `<div class="done">✦ ${m.name}<small>${m.desc}</small></div>`).join('')}</div>`
          + `<div class="pv-head">Today</div><div class="pv-line pv-dim">${day ? `${day.tries} ${day.tries === 1 ? 'attempt' : 'attempts'}${day.won ? ` · cleared · best ${Prog.formatTime(day.best)}` : ' · not cleared yet'}` : 'Not attempted yet'}</div>`
          + `<div class="pv-head">Streak</div><div class="pv-line pv-dim">${t.streak} ${t.streak === 1 ? 'day' : 'days'} · best ${t.bestStreak} · ${t.clears} trials cleared</div>`
          + (recent.length ? `<div class="pv-vows">${recent.map(k => `<div class="${t.days[k].won ? 'done' : ''}">${t.days[k].won ? '✦' : '✧'} ${k}</div>`).join('')}</div>` : '')
          + `<div class="pv-head">Reward</div><div class="pv-line pv-dim">150 mastery XP for the first clear each day, +25 for every day of your streak (up to +250).</div>`,
      };
    }
    if (ENTRIES[idx] === WAVES) {
      const w = profile.waves, mine = w.perFighter[CLASS_KEY] || 0;
      return {
        title: 'The Long Night',
        html: `<div class="pv-line">${w.clears ? `Dawn reached ${w.clears} ${w.clears === 1 ? 'time' : 'times'}${w.bestTime ? ` · best ${Prog.formatTime(w.bestTime)}` : ''}` : w.best ? `Furthest: wave ${w.best} of 20` : 'Never attempted'}<span class="pv-dim">${w.runs} ${w.runs === 1 ? 'run' : 'runs'}</span></div>`
          + `<div class="pv-line pv-dim">${cls.name}: ${mine ? `wave ${mine}` : 'no run yet'}</div>`
          + `<div class="pv-head">Acts</div><div class="pv-vows">${WAVE_BOSSES.map((k, i) => `<div class="${w.best >= (i + 1) * 5 ? 'done' : ''}">${w.best >= (i + 1) * 5 ? '✦' : '✧'} Waves ${i * 5 + 1}–${i * 5 + 5} · ${Prog.BOSS_SHORT[k]}</div>`).join('')}</div>`
          + `<div class="pv-head">Rules</div><div class="pv-line pv-dim">Three flasks for each act of five waves; felling the act's boss refills them and closes half your wounds. Thralls, quick runners from wave 2, brutes with a ground slam from wave 3, tougher every act.</div>`
          + `<div class="pv-head">Reward</div><div class="pv-line pv-dim">Mastery XP for every wave, more for each boss. Vigil vestment for every fighter at dawn.</div>`,
      };
    }
    if (ENTRIES[idx] === ENDLESS) {
      const e = profile.endless;
      const mine = e.perFighter[CLASS_KEY] || 0;
      return {
        title: 'Endless Descent',
        html: `<div class="pv-line">${e.best ? `Deepest descent: ${e.best} ${e.best === 1 ? 'foe' : 'foes'}${e.bestFighter ? ` (${CLASSES[e.bestFighter]?.name || e.bestFighter})` : ''}` : 'Never attempted'}<span class="pv-dim">${e.runs} ${e.runs === 1 ? 'run' : 'runs'}</span></div>`
          + `<div class="pv-line pv-dim">${cls.name}: ${mine ? `${mine} ${mine === 1 ? 'foe' : 'foes'}` : 'no descent yet'}</div>`
          + `<div class="pv-head">Boons</div><div class="pv-vows">${Prog.BOONS.map(b => `<div class="done">✦ ${b.name}<small>${b.desc}${b.max > 1 ? ` Up to ${b.max}×.` : ''}</small></div>`).join('')}</div>`
          + `<div class="pv-head">Reward</div><div class="pv-line pv-dim">Mastery XP for every foe felled, more the deeper you go. Starfall vestment for every fighter at ${Prog.ENDLESS_STARFALL} foes in one descent.</div>`,
      };
    }
    if (ENTRIES[idx] === GAUNTLET) {
      const g = profile.gauntlet;
      return {
        title: 'The Gauntlet',
        html: `<div class="pv-line">${g.clears ? `Conquered ${g.clears} ${g.clears === 1 ? 'time' : 'times'} · best ${Prog.formatTime(g.best)}` : 'Never conquered'}<span class="pv-dim">${g.runs} ${g.runs === 1 ? 'run' : 'runs'}</span></div>`
          + `<div class="pv-head">Furthest</div><div class="pv-vows">`
          + Prog.GAUNTLET_ORDER.map((k, i) => `<div class="${i < g.reach ? 'done' : ''}">${i < g.reach ? '✦' : '✧'} ${Prog.ROMAN[i + 1]} · ${Prog.BOSS_SHORT[k]}</div>`).join('')
          + `</div><div class="pv-head">Reward</div><div class="pv-line pv-dim">Moonsilver vestment for every fighter, and 350 mastery XP the first time.</div>`,
      };
    }
    const def = BOSSES[idx], key = def.key, b = profile.bosses[key], max = Prog.maxDepthFor(profile, key);
    const rec = b.vows.felled
      ? `Best ${Prog.formatTime(b.bestTime)} · ${b.wins} ${b.wins === 1 ? 'win' : 'wins'} · ${b.deaths} ${b.deaths === 1 ? 'death' : 'deaths'}`
      : b.deaths ? `Never felled · ${b.deaths} deaths · best ${Math.round(b.bestDmg * 100)}% of his health` : 'Never faced';
    return {
      title: def.short,
      html: `<div class="pv-line pv-dim">${rec}</div><div class="pv-head">Depth</div><div class="pv-list">`
        + Prog.DEPTHS.map(d => `<button class="pv-row${d.n > max ? ' locked' : ''}${d.n === depth ? ' on' : ''}" data-depth="${d.n}"><b>${Prog.ROMAN[d.n]}</b> ${d.name}<small>${d.n > max ? (d.n === 1 ? `Defeat ${def.short} to unlock` : `Clear Depth ${Prog.ROMAN[d.n - 1]} to unlock`) : d.desc}</small></button>`).join('')
        + `</div><div class="pv-head">Vows ${Prog.vowCount(profile, key)}/${Prog.VOWS.length}</div><div class="pv-vows">`
        + Prog.VOWS.map(v => `<div class="${b.vows[v.id] ? 'done' : ''}">${b.vows[v.id] ? '✦' : '✧'} ${v.name}<small>${v.desc}${v.id === 'swift' ? ` (${Prog.formatTime(Prog.PAR[key])})` : ''}</small></div>`).join('')
        + '</div><div class="pv-hint">Shortcut: ▲ ▼ or W / S picks the depth on this screen</div>',
      bind: body => body.querySelectorAll('[data-depth]').forEach(el => { el.onclick = () => pickDepth(+el.dataset.depth); }),
    };
  };
  const cycleDepth = dlt => {
    if (done) return;
    if (ENTRIES[idx] === GAUNTLET) { toast('The Gauntlet has no depths: it is deep enough.'); return; }
    if (ENTRIES[idx] === ENDLESS) { toast('The Descent chooses its own depth: one deeper every round.'); return; }
    if (ENTRIES[idx] === WAVES) { toast('The night has no depths: it only grows longer.'); return; }
    if (ENTRIES[idx] === TRIAL) { toast(`Today's trial is fixed at Depth ${Prog.ROMAN[todayTrial.depth]}.`); return; }
    const key = BOSSES[idx].key, max = Prog.maxDepthFor(profile, key);
    if (max === 0) { toast(`Defeat ${BOSSES[idx].short} to unlock Depth I.`); return; }
    pickDepth(((profile.lastDepth[key] || 0) + dlt + max + 1) % (max + 1));
    toast(`Depth ${Prog.ROMAN[depth]} · ${Prog.DEPTHS[depth].name}`, 1400);
  };
  $('sel-panel').classList.add('hidden');
  selBack = () => backToFighters(keyOfClass(cls));
  document.querySelector('.sel-label').textContent = 'Choose Your Foe';
  ['sel-go', 'sel-prev', 'sel-next', 'sel-count', 'sel-story'].forEach(id => $(id).classList.remove('hidden'));
  document.querySelector('.sel-hint').classList.remove('hidden');
  const update = async () => {
    const def = ENTRIES[idx];
    const g = def === GAUNTLET || def === ENDLESS || def === WAVES;
    const tr = def === TRIAL;
    const token = ++bossToken;
    $('sel-name').textContent = def.epithet;
    $('sel-count').textContent = `${idx + 1} / ${ENTRIES.length}`;
    $('sel-story').textContent = g || tr ? '' : `${def.story} — ${def.style} Arena: ${ARENA_NAMES[def.arena] || ARENA_NAMES.hub}.`;
    bossMeta();
    arena.setMood(g ? 'gauntlet' : tr ? todayTrial.boss : def.key); // the hub leans toward this foe's arena
    $('sel-go').disabled = true;
    const spinner = setTimeout(() => $('sel-loading').classList.remove('hidden'), 120);
    // A game mode has its own screen and needs no foe yet; a single boss loads now, and only him
    if (g || tr) {
      clearTimeout(spinner);
      $('sel-loading').classList.add('hidden');
      boss.setActive(false);
      for (const m of boss.mats) m.emissiveIntensity = 0;
      modeOnShow = true;
      showModeStage(def);
      $('sel-go').disabled = false;
      return;
    }
    hideModeStage();
    modeOnShow = false;
    // Flicking through the list loads nothing: only the foe you stop on
    if (!liveFoes[def.key]) { await new Promise(r => setTimeout(r, 220)); if (token !== bossToken) { clearTimeout(spinner); return; } }
    const next = await foe(def.key);
    clearTimeout(spinner);
    if (token !== bossToken) return;
    $('sel-loading').classList.add('hidden');
    $('sel-go').disabled = false;
    if (next && next !== boss) {
      for (const m of boss.mats) m.emissiveIntensity = 0;
      boss.setActive(false);
      boss = next;
      showcasePose(boss);
      showcaseFlash = 1;
    }
    boss.setActive(true);
  };
  const step = d => { if (done) return; idx = (idx + d + ENTRIES.length) % ENTRIES.length; update(); };
  const confirm = () => {
    if (done || $('sel-go').disabled) return;
    done = true;
    ['sel-go', 'sel-prev', 'sel-next', 'sel-count', 'sel-story'].forEach(id => $(id).classList.add('hidden'));
    document.querySelector('.sel-hint').classList.add('hidden');
    endless = ENTRIES[idx] === ENDLESS;
    wavesMode = ENTRIES[idx] === WAVES;
    gauntlet = ENTRIES[idx] === GAUNTLET || endless || wavesMode;
    trialRun = ENTRIES[idx] === TRIAL;
    if (trialRun) depth = todayTrial.depth;
    hideModeStage();
    $('sel-name').textContent = `${cls.name} vs ${ENTRIES[idx].short}`;
    document.querySelector('.sel-label').textContent = 'The Arena Awaits';
    $('loading').textContent = `Summoning the ${cls.name}...`;
    $('progress-open').classList.add('hidden');
    $('progress').classList.add('hidden');
    $('insight-open').classList.add('hidden');
    $('insight').classList.add('hidden');
    saveNow(); // remembers the depth chosen
    window.removeEventListener('keydown', onKey);
    resolve();
  };
  const onKey = e => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') step(-1);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') step(1);
    if (e.code === 'ArrowUp' || e.code === 'KeyW') cycleDepth(1);
    if (e.code === 'ArrowDown' || e.code === 'KeyS') cycleDepth(-1);
    if (e.code === 'Enter' || e.code === 'Space') confirm();
  };
  $('sel-prev').onclick = () => step(-1);
  $('sel-next').onclick = () => step(1);
  $('sel-go').onclick = confirm;
  // Defer so the Enter/Space that picked the class doesn't also pick the boss
  setTimeout(() => window.addEventListener('keydown', onKey), 150);
  update();
});
// The boss that was not picked is never drawn again: keep it out of the pre-fight texture upload
fightChosen = true;
// A run opens on its first foe: only now is he loaded
if (gauntlet || trialRun) {
  $('loading').textContent = 'The dark gathers...';
  const first = await foe(endless ? endlessFirst : wavesMode ? WAVE_BOSSES[0] : gauntlet ? Prog.GAUNTLET_ORDER[0] : todayTrial.boss) || boss;
  if (first !== boss) { boss.setActive(false); boss = first; showcasePose(boss); }
  boss.setActive(true);
}
const depthMods = () => Prog.DEPTHS[depth];
// Daily Trial mutators in force this fight (empty outside a trial)
const MUT = new Set(trialRun ? todayTrial.mutators.map(m => m.id) : []);
let gStage = 0;      // the Gauntlet's / Endless Descent's current foe (0-based)
let gauntletT0 = 0;
// Endless Descent boons taken this run (progression.js BOONS): { id: count }
const BOON = {};
const boon = id => BOON[id] || 0;
let wave = 1;          // The Long Night: the current wave (1..20)
let bossAway = false;  // a horde wave: the act's boss is out of the arena
let horde = null, waveClearT = 0;
let gauntletOrder = null; // the foes in running order (the Descent appends one per round)
function stageTag() {
  if (endless) return `Round ${gStage + 1} · `;
  if (wavesMode) return `Wave ${wave} / 20 · `;
  return gauntlet && gauntletOrder ? `${Prog.ROMAN[gStage + 1]} / ${Prog.ROMAN[gauntletOrder.length]} · ` : '';
}
let momentum = 0; // Momentum mutator: consecutive hits landed
let stormT = 4;   // Storm mutator: seconds to the next strike
function applyDepth() {
  boss.setDepth(MUT.has('haste') ? { ...depthMods(), tempo: (depthMods().tempo || 1) * 1.2 } : depthMods());
  boss.maxHp = Math.round(boss.def.hp * depthMods().hpMul * (MUT.has('iron') ? 1.3 : 1) * (endless ? Prog.endlessHpMul(gStage + 1) : 1));
  boss.hp = boss.maxHp;
  const tag = (trialRun ? ' · Daily Trial' : '') + (depth ? ` · Depth ${Prog.ROMAN[depth]}` : '');
  $('boss-name').textContent = (gauntlet ? stageTag() : '') + boss.def.name + tag;
}
applyDepth();
if (boss !== warden) warden.root.userData.inactiveBoss = true;
// The Gauntlet's running order and progress
gauntletOrder = wavesMode ? [...WAVE_BOSSES] : endless ? [boss.def.key] : gauntlet ? [...Prog.GAUNTLET_ORDER] : null; // keys: each foe loads when his turn nears
queueNextFoe();
if (wavesMode) {
  horde = new Horde(scene, await loadModel('assets/models/class-skeleton.glb'));
  horde.onKill = m => { fight.hits++; ach.kill(); earnUltimate('damage', m.maxHp * 1.5); };
}
$('boss-name').textContent = stageTag() + boss.def.name + (trialRun ? ' · Daily Trial' : '') + (depth ? ` · Depth ${Prog.ROMAN[depth]}` : '');
document.querySelector('#won p').textContent = gauntlet ? `The Gauntlet is conquered. ${['Four', 'Five', 'Six', 'Seven', 'Eight'][Prog.GAUNTLET_ORDER.length - 4] || Prog.GAUNTLET_ORDER.length} names, taken.` : `${boss.def.name} has fallen.`;

// Remove backdrop effects before the fight, and swap the hub for this boss's own arena
arena.dispose();
arena = buildArena(scene, world, renderer, boss.def.arena, skyTex);
scene.remove(previewLight);
scene.remove(aura.group);
boss.pose.rotation.x = 0;
for (const m of boss.mats) m.emissiveIntensity = 0;
boss.yaw = boss.prevYaw = 0;
boss.sync();
boss.play(boss.def.hover ? boss.hoverClip() : boss.def.idleClip && boss.clips[boss.def.idleClip] ? boss.def.idleClip : 'Idle', { loop: true, fade: 0.4 });

const [heroGltf, swordGltfRaw, ballGltf] = await Promise.all([
  loadModel(cls.model),
  cls.weapon ? loadModel(cls.weapon) : Promise.resolve(null),
  cls.ball ? loadModel(cls.ball) : Promise.resolve(null),
]);
// A weapon model can already be in use (the Riftblade borrows Morgrath's greatsword): the fighter then gets its own
// copy, materials included, so neither the fit nor the tint touches the boss's sword
const swordGltf = swordGltfRaw?.scene.parent ? (() => {
  const scene = swordGltfRaw.scene.clone(true);
  scene.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone(); });
  return { ...swordGltfRaw, scene };
})() : swordGltfRaw;

// Map Meshy/Mixamo clip names onto the names the game uses
const CLIP_ALIASES = {
  Running: 'Run', Walking: 'Walk', Idle_02: 'Idle', Basic_Jump: 'Jump_Loop',
  Roll_Dodge_1: 'Roll', Right_Hand_Sword_Slash: 'Sword_Regular_A', Left_Slash: 'Sword_Regular_B',
  Charged_Slash: 'Sword_Attack', Stand_and_Drink: 'Consume', Hit_Reaction: 'Hit_Chest', Dead: 'Death01',
};
// Optionally borrow another rig's animations (retargeted onto this skin)
let borrowedClips = false; // true when the hero runs on the shared animation set, whose timings are known
if (cls.animSource && heroGltf) {
  try {
    const src = await loadModel(cls.animSource);
    const wanted = ['Idle', 'Run', 'Sprint_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Roll',
      'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Attack', 'Consume', 'Hit_Chest', 'Death01',
      ...(cls.light?.clips || []), ...(cls.heavy?.clips || []), ...(cls.ult?.clip ? [cls.ult.clip] : []),
      ...Object.values(cls.clipSwap || {}), ...(cls.extraClips || [])];
    const srcClips = src.animations.filter(c => wanted.includes(c.name));
    const clips = retargetClips(src.scene, srcClips, heroGltf.scene, 30, refPoseFor(cls, src, heroGltf));
    // clipSwap: play another borrowed clip in a role (e.g. the werewolf's hunched idle as his Idle)
    for (const [role, from] of Object.entries(cls.clipSwap || {})) {
      const clip = clips?.find(c => c.name === from);
      if (!clip) continue;
      const replaced = clips.findIndex(c => c.name === role);
      if (replaced >= 0) clips.splice(replaced, 1);
      clip.name = role;
    }
    // clipCuts: one borrowed clip (a whole combo) cut into several roles. Its hips are pinned once, before the cut,
    // so each swing starts where the last one left her, and the cuts are unwound like her own swings
    for (const [name, cuts] of Object.entries(cls.clipCuts || {})) {
      const whole = clips?.find(c => c.name === name);
      if (!whole) continue;
      if (cls.extraAnims?.pinHips === true) pinHipsXZ(whole);
      for (const [role, from, to] of cuts) {
        const c = THREE.AnimationUtils.subclip(whole, role, Math.round(from * 30), Math.round(to * 30), 30);
        if (cls.extraAnims?.unwindYaw?.includes(role)) unwindYawClip(c, cls.extraAnims.yawKeep ?? 1);
        clips.push(c);
      }
    }
    // extraAnims: a class's own clips (made on its own rig), renamed into roles, alongside the borrowed set
    if (clips && cls.extraAnims) {
      try {
        // One clip file, or several (`also`: more files, each with its own map and native flag)
        for (const src of [cls.extraAnims, ...(cls.extraAnims.also || [])]) {
        const ex = await loadModel(src.src);
        if (!ex) continue;
        const map = src.map;
        // map: source clip -> role name, or [role, fromSeconds, toSeconds] to trim it
        // native: the clips were animated on this exact rig, so they play as authored (retargeting between two
        // copies of one skeleton still bends the arms a little, which pulls a two-handed grip apart)
        const own = src.native
          ? ex.animations.filter(c => map[c.name]).map(c => c.clone())
          : retargetClips(ex.scene, ex.animations.filter(c => map[c.name]), heroGltf.scene, 30) || [];
        // A map entry can also be a list of trims: one long clip (a whole combo) cut into several roles
        const jobs = [];
        for (const src0 of own) {
          const v = map[src0.name];
          // A combo cut into several roles: pin its hips once, before it is cut, so every cut stands where the
          // last one left her (pinning each cut to its own first frame would jump her a stride at every link)
          const pin0 = cls.extraAnims.pinHips;
          if (Array.isArray(v) && Array.isArray(v[0]) && (pin0 === true || pin0?.includes?.(src0.name))) pinHipsXZ(src0);
          for (const sp of (Array.isArray(v) && Array.isArray(v[0]) ? v : [v])) jobs.push([src0, sp]);
        }
        for (const [src0, sp] of jobs) {
          const spec = [].concat(sp);
          let c = jobs.length > own.length ? src0.clone() : src0;
          if (spec.length === 3) c = THREE.AnimationUtils.subclip(src0, spec[0], Math.round(spec[1] * 30), Math.round(spec[2] * 30), 30);
          c.name = spec[0];
          // clipRate: play a clip faster for good (a walk cycle quickened into a run)
          const rate = cls.extraAnims.clipRate?.[c.name];
          if (rate) { for (const t of c.tracks) t.times = t.times.map(x => x / rate); c.duration /= rate; }
          // flatHips: drop the clip's own rise (the game moves the body, e.g. the Rift Leap's arc)
          if (cls.extraAnims.flatHips?.includes(c.name)) for (const t of c.tracks) {
            if (!/hips\.position$/i.test(t.name)) continue;
            for (let k = 0; k < t.values.length; k += 3) t.values[k + 1] = t.values[1];
          }
          // capHips: the clip may crouch but never rise above where it starts (a jumping smash stays on the ground)
          if (cls.extraAnims.capHips?.includes(c.name)) for (const t of c.tracks) {
            if (!/hips\.position$/i.test(t.name)) continue;
            for (let k = 0; k < t.values.length; k += 3) t.values[k + 1] = Math.min(t.values[k + 1], t.values[1]);
          }
          // flatYaw: clips that turn the whole body (the Ghoul's throw spins her right round) keep facing forward;
          // the hips' twist about the vertical is removed, so the swing of the body and the arms stay as authored
          if (cls.extraAnims.flatYaw?.includes(c.name)) for (const t of c.tracks) {
            if (!/hips\.quaternion$/i.test(t.name)) continue;
            const v = t.values, q = new THREE.Quaternion(), tw = new THREE.Quaternion();
            for (let k = 0; k < v.length; k += 4) {
              q.set(v[k], v[k + 1], v[k + 2], v[k + 3]);
              tw.set(0, q.y, 0, q.w).normalize(); // the twist about Y
              q.multiply(tw.invert());            // what is left: the swing
              v[k] = q.x; v[k + 1] = q.y; v[k + 2] = q.z; v[k + 3] = q.w;
            }
          }
          // unwindYaw: swings that pivot the whole body keep their twist mid-swing but start and end facing forward
          // (a linear ramp removes the drift between first and last frame), so the next move does not snap round
          if (cls.extraAnims.unwindYaw?.includes(c.name)) unwindYawClip(c, cls.extraAnims.yawKeep ?? 1);
          // pinHips: clips that step far forward keep the hips over the feet (the physics body moves her)
          const pin = cls.extraAnims.pinHips;
          if (pin === true || pin?.includes?.(c.name)) for (const t of c.tracks) {
            if (!/hips\.position$/i.test(t.name)) continue;
            for (let k = 0; k < t.values.length; k += 3) { t.values[k] = t.values[0]; t.values[k + 2] = t.values[2]; }
          }
          const old = clips.findIndex(k => k.name === c.name);
          if (old >= 0) clips.splice(old, 1);
          clips.push(c);
        }
        }
      } catch (e) { console.warn('extra animations failed', e); }
    }
    if (clips && clips.length) {
      heroGltf.animations = clips;
      borrowedClips = true;
    }
  } catch (e) {
    console.warn('Animation retarget failed, using model clips', e);
  }
}
(heroGltf?.animations || []).forEach(clip => {
  const alias = CLIP_ALIASES[clip.name];
  if (alias && !heroGltf.animations.some(c => c.name === alias)) clip.name = alias;
  // Strip horizontal root motion so the physics controller owns movement
  clip.tracks.forEach(t => {
    if (/hips\.position$/i.test(t.name)) {
      const v = t.values;
      for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
    }
  });
});
if (cls.tint && heroGltf) tintModel(heroGltf.scene, cls.tint);
if (cls.weaponTint && swordGltf) tintModel(swordGltf.scene, cls.weaponTint);
// No slow walking: drop walk clips so the locomotion always uses the run cycle
if (heroGltf?.animations) heroGltf.animations = heroGltf.animations.filter(c => !/walk/i.test(c.name));

// The borrowed run is an unarmed sprint: the arms flail and any weapon glued to the hand flails with them.
// Pull shoulders, arms and hands toward the cycle's average so the legs still run and the arms stay quieter.
function dampArmSwing(clip, keep) {
  const q = new THREE.Quaternion();
  const mean = new THREE.Quaternion();
  for (const track of clip.tracks) {
    if (!track.name.endsWith('.quaternion')) continue;
    const bone = track.name.slice(0, -'.quaternion'.length);
    if (/finger|thumb|index|middle|ring|pinky|toe/i.test(bone)) continue;
    const part = /shoulder|clavicle/i.test(bone) ? 'shoulder'
      : /forearm|lowerarm/i.test(bone) ? 'forearm'
      : /hand|wrist/i.test(bone) ? 'hand'
      : /arm/i.test(bone) ? 'arm' : null;
    if (!part || keep[part] == null) continue;
    const v = track.values;
    const n = (v.length / 4) | 0;
    if (n < 2) continue;
    mean.set(0, 0, 0, 0);
    const ref = new THREE.Quaternion().fromArray(v, 0);
    for (let i = 0; i < n; i++) {
      q.fromArray(v, i * 4);
      if (q.dot(ref) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      mean.x += q.x; mean.y += q.y; mean.z += q.z; mean.w += q.w;
    }
    mean.normalize();
    const blend = 1 - keep[part];
    for (let i = 0; i < n; i++) {
      q.fromArray(v, i * 4);
      if (q.dot(mean) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      q.slerp(mean, blend);
      q.toArray(v, i * 4);
    }
  }
}
const RUN_ARM = { shoulder: 0.6, arm: 0.45, forearm: 0.4, hand: 0.4 };
for (const clip of heroGltf?.animations || []) {
  if (/^(Run|Sprint_Loop)$/.test(clip.name)) dampArmSwing(clip, RUN_ARM);
}
// holdPose: the arms held still in one frame of another clip across some clips, while the legs and body keep
// their own motion (the Symbiote stands and runs with both hands on the grip, her greatsword dragging behind)
// The shoulders are counter-rotated against the clip's own spine every frame, so the grip stays where it was
// relative to her hips' frame of reference however much the run twists her chest (`follow` keeps a little sway).
if (cls.holdPose && heroGltf) {
  const { from, at, clips: names, follow = 0.25, spine: spineMix = 0, arms = ['Left', 'Right'] } = cls.holdPose;
  const src = heroGltf.animations.find(c => c.name === from);
  const ARM = new RegExp(`(${arms.join('|')})(Shoulder|Arm|ForeArm|Hand)$`); // `arms`: which arms are held
  const bones = {};
  heroGltf.scene.traverse(o => { if (o.isBone) bones[o.name] = o; });
  // The chain from the hips (exclusive) up to a shoulder's parent, e.g. Spine02, Spine01, Spine
  const chainOf = name => { const out = []; let b = bones[name]?.parent; while (b?.isBone && !/hips$/i.test(b.name)) { out.unshift(b.name); b = b.parent; } return out; };
  const sampler = clip => { const m = {}; for (const t of clip.tracks) m[t.name] = t.createInterpolant(); return (bone, time) => {
    const it = m[bone + '.quaternion'];
    return it ? new THREE.Quaternion().fromArray(it.evaluate(time)) : bones[bone].quaternion.clone();
  }; };
  const chainQ = (get, chain, time) => chain.reduce((q, n) => q.multiply(get(n, time)), new THREE.Quaternion());
  if (src) {
    const atSrc = sampler(src);
    // `bow` / `turn` (degrees): a posture over the held clips, the torso bent forward and turned (negative turns
    // to her right), spread over the spine; `lift` raises the head back so she still looks ahead
    const { bow = 0, turn = 0, lift = 0, steady = 0 } = cls.holdPose;
    // `steady`: the clip's own torso motion is damped toward its average (a heavy carry barely swings the shoulders)
    if (steady) for (const clip of heroGltf.animations) {
      if (!names.includes(clip.name)) continue;
      for (const t of clip.tracks) {
        if (!t.name.endsWith('.quaternion') || !chainOf('LeftShoulder').includes(t.name.slice(0, -11))) continue;
        const v = t.values, mean = new THREE.Quaternion(0, 0, 0, 0), q = new THREE.Quaternion(), ref = new THREE.Quaternion().fromArray(v, 0);
        for (let k = 0; k < v.length; k += 4) { q.fromArray(v, k); if (q.dot(ref) < 0) q.set(-q.x, -q.y, -q.z, -q.w); mean.x += q.x; mean.y += q.y; mean.z += q.z; mean.w += q.w; }
        mean.normalize();
        for (let k = 0; k < v.length; k += 4) q.fromArray(v, k).slerp(mean, steady).normalize().toArray(v, k);
      }
    }
    if (bow || turn || lift) {
      heroGltf.scene.updateMatrixWorld(true);
      const rootQ = heroGltf.scene.getWorldQuaternion(new THREE.Quaternion()).invert();
      const spineBones = chainOf('LeftShoulder');
      const neck = bones.LeftShoulder?.parent?.children.find(b => b.isBone && /neck/i.test(b.name));
      const plan = [...spineBones.map(n => [n, bow / spineBones.length, turn / spineBones.length]), ...(neck ? [[neck.name, -lift, 0]] : [])];
      for (const clip of heroGltf.animations) {
        if (!names.includes(clip.name)) continue;
        for (const [name, pitch, yaw] of plan) {
          const t = clip.tracks.find(x => x.name === `${name}.quaternion`);
          if (!t) continue;
          // a turn in her own space (+X her left, +Y up), brought into the bone's parent frame at rest
          const P = bones[name].parent.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQ);
          const R = new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(pitch), THREE.MathUtils.degToRad(yaw), 0, 'YXZ'));
          const D = P.clone().invert().multiply(R).multiply(P), q = new THREE.Quaternion();
          for (let k = 0; k < t.values.length; k += 4) q.fromArray(t.values, k).premultiply(D).normalize().toArray(t.values, k);
        }
      }
    }
    // `spine`: the torso turns toward the held weapon as it did in that frame (which also brings the off hand
    // within reach of a two-handed grip), blended over the clip's own spine so it still breathes and strides
    const torso = chainOf('LeftShoulder');
    for (const clip of heroGltf.animations) {
      if (!names.includes(clip.name) || !spineMix) continue;
      for (const t of clip.tracks) {
        const bone = t.name.slice(0, -11);
        if (!t.name.endsWith('.quaternion') || !torso.includes(bone)) continue;
        const target = atSrc(bone, at), q = new THREE.Quaternion();
        for (let k = 0; k < t.values.length; k += 4) q.fromArray(t.values, k).slerp(target, spineMix).normalize().toArray(t.values, k);
      }
    }
    for (const clip of heroGltf.animations) {
      if (!names.includes(clip.name)) continue;
      const atRun = sampler(clip);
      for (const t of clip.tracks) {
        const bone = t.name.slice(0, -11);
        if (!t.name.endsWith('.quaternion') || !ARM.test(bone)) continue;
        const held = atSrc(bone, at);
        if (!/Shoulder$/.test(bone)) { for (let k = 0; k < t.values.length; k += 4) held.toArray(t.values, k); continue; }
        const chain = chainOf(bone), still = chainQ(atSrc, chain, at).multiply(held), q = new THREE.Quaternion(), loose = new THREE.Quaternion();
        for (let k = 0, i = 0; k < t.values.length; k += 4, i++) {
          const spine = chainQ(atRun, chain, t.times[i]);
          q.copy(spine).invert().multiply(still);      // undoes the spine's motion: the grip stays still
          loose.copy(held);                            // rides with the spine: the grip sways with her
          q.slerp(loose, follow).normalize().toArray(t.values, k);
        }
      }
    }
  }
}

const SPAWN = [0, 0.2, 14];
let combatCameraDistance = 5.5 * Math.max(0.8, cls.height / 1.8);
const player = await world.addPlayer({
  camera,
  canvas: renderer.domElement,
  model: heroGltf,
  feet: SPAWN,
  height: cls.height,
  view: 'third',
  controlMode: 'pointer',
  sensitivity: 0.0025,
  distance: combatCameraDistance,
  speed: cls.speed,
  runSpeed: cls.speed,
  jumpSpeed: 6.5,
  onAttack: () => requestAction('light'),
});
selecting = false;
scene.add(player.root);
player.root.traverse(o => {
  if (o.isMesh) o.castShadow = true;
});
// The equipped vestment (before the weapon is attached, so only the body is recoloured)
if (cls.weaponInUlt) queueMicrotask(() => { swordPivot.visible = false; });
{
  // A fighter dressed mostly in black can carry a faint rim light in its own look, so it reads in the dark arenas
  const v = Prog.equippedVestment(profile, keyOfClass(cls));
  applyVestment(player.visual, v.id === 'default' && cls.baseRim ? { ...v, rim: cls.baseRim } : v);
}
const heroModel = player.visual.children[0] || null;
// A texture's glowing accents recoloured to match the fighter's effects (the Ghoul's green eyes burn red):
// strongly green, bright pixels are rotated to the given colour, keeping their brightness
if (heroModel && cls.glowRecolor) heroModel.traverse(o => {
  if (!o.isMesh) return;
  for (const m of [].concat(o.material)) {
    const img = m.map?.image;
    if (!img || m.userData.recoloured) continue;
    const cv = document.createElement('canvas');
    cv.width = img.width; cv.height = img.height;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, cv.width, cv.height), d = px.data;
    const [tr, tg, tb] = cls.glowRecolor;
    let changed = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2];
      const k = gg > 150 ? Math.min(1, Math.max(0, (gg - Math.max(r, b) - 10) / 20)) : 0; // bright and green-tinted: the glow (her eyes are a pale green)
      if (k <= 0) continue;
      changed++;
      const lum = Math.min(1, gg / 220);
      d[i] = r + (tr * lum - r) * k; d[i + 1] = gg + (tg * lum - gg) * k; d[i + 2] = b + (tb * lum - b) * k;
    }
    g.putImageData(px, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = m.map.colorSpace; tex.flipY = m.map.flipY; tex.wrapS = m.map.wrapS; tex.wrapT = m.map.wrapT;
    m.map = tex;
    m.userData.recoloured = changed; // how many texels took the new colour
    m.needsUpdate = true;
  }
});
if (heroModel) vfx.attach(heroModel, Prog.equippedVestment(profile, keyOfClass(cls)).id, cls.height, player.visual);
const heroBasePos = heroModel ? heroModel.position.clone() : new THREE.Vector3();
const heroBaseScale = heroModel ? heroModel.scale.clone() : new THREE.Vector3(1, 1, 1);

// Weapon
const hs = cls.height / 1.8;
const swordPivot = new THREE.Group();
swordPivot.position.set(-0.32 * hs, 0.95 * hs, 0.22 * hs);
player.visual.add(swordPivot);
let sword;
if (swordGltf) {
  sword = fitModel(swordGltf.scene, { height: cls.weaponH });
} else {
  sword = new THREE.Group(); // fists (golem)
}
sword.traverse(o => {
  if (o.isMesh) o.castShadow = true;
});
swordPivot.add(sword);
const REST_X = 0.5;
swordPivot.rotation.x = REST_X;

// Seat the handle in the visible palm and keep it rigidly attached through every clip.
const weaponBinding = swordGltf
  ? attachWeapon(player.visual, swordPivot, { grip: cls.grip, clips: heroGltf?.animations, aim: cls.gripAim, snug: cls.twoHanded?.mainRadius ?? cls.twoHanded?.radius, asIs: cls.bakedGrip })
  : null;
const swordInHand = !!weaponBinding;
// holdPose.blade: in the held clips the wrist turns the blade to point this way in the fighter's own space
// (+Z forward, +X her left), e.g. the Symbiote's greatsword trailing down behind her right side
if (cls.holdPose?.blade && weaponBinding) {
  const axis = new THREE.Vector3(0, 1, 0).transformDirection(weaponBinding.local), hand = weaponBinding.hand, model = player.visual;
  const target = new THREE.Vector3(...cls.holdPose.blade).normalize();
  for (const clip of heroGltf.animations) {
    if (!cls.holdPose.clips.includes(clip.name)) continue;
    const track = clip.tracks.find(t => t.name === `${hand.name}.quaternion`);
    if (!track) continue;
    const mixer = new THREE.AnimationMixer(model), action = mixer.clipAction(clip);
    action.play();
    const modelQ = new THREE.Quaternion(), fore = new THREE.Quaternion(), l = new THREE.Quaternion(), w = new THREE.Quaternion(), turn = new THREE.Quaternion(), cur = new THREE.Vector3();
    const baked = new Float32Array(track.values);
    for (let i = 0; i < track.times.length; i++) {
      mixer.setTime(i === track.times.length - 1 ? 0 : track.times[i]);
      model.updateMatrixWorld(true);
      model.getWorldQuaternion(modelQ);
      hand.parent.getWorldQuaternion(fore).premultiply(modelQ.clone().invert());
      l.fromArray(track.values, i * 4);
      w.copy(fore).multiply(l);
      cur.copy(axis).applyQuaternion(w).normalize();
      w.premultiply(turn.setFromUnitVectors(cur, target));
      l.copy(fore).invert().multiply(w).normalize();
      if (i && l.x * baked[i * 4 - 4] + l.y * baked[i * 4 - 3] + l.z * baked[i * 4 - 2] + l.w * baked[i * 4 - 1] < 0) l.set(-l.x, -l.y, -l.z, -l.w);
      l.toArray(baked, i * 4);
    }
    track.values.set(baked);
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
  }
  model.updateMatrixWorld(true);
}
// A two-handed weapon: the off hand reaches onto the grip after every animated pose (two-hand.js)
const twoHand = cls.twoHanded && swordInHand ? createTwoHandGrip(player.visual, sword, { at: cls.twoHanded.at, grip: offHandGrip(player.visual, cls.twoHanded.radius) }) : null;
// Held poses (holdPose) bake the off hand onto the grip into the clip itself, every frame, so both hands stay on
// the weapon however the legs and body move (the live grip only takes hold where the grip is within easy reach)
// holdPose.carry: both hands on the weapon in every frame of the held clips: the sword hand placed relative to
// the hips (`hand`, metres in her own space: +X her left, +Y up, +Z forward), the blade turned to trail along
// `blade` with its pitch solved every frame so the tip stays pressed into the floor (`sink` metres) however the
// body bobs, then the off hand closed on the grip. Solved and baked once at load, for her and for her Unbound form.
// The off hand closed into a fist round a handle of that radius (metres), with where its palm holds it
function offHandGrip(model, radius) {
  let hand = null; model.traverse(o => { if (!hand && o.isBone && /LeftHand$/.test(o.name)) hand = o; });
  return radius && hand ? gripHand(model, hand, radius) : null;
}
function bakeCarry(model, clips, binding, grip, weapon, C) {
  const rH = binding.hand, rL = rH.parent, rU = rL.parent, { upper: lU, lower: lL, hand: lH } = grip.bones;
  let hips = null; model.traverse(o => { if (!hips && o.isBone && /hips$/i.test(o.name)) hips = o; });
  let mesh = null; weapon.traverse(o => { if (!mesh && o.isMesh) mesh = o; });
  if (!hips || !mesh) return;
  const main = gripHand(model, rH, 0, binding), bones = [rU, rL, rH, lU, lL, lH];
  const heading = new THREE.Vector3(C.blade[0], 0, C.blade[2]).normalize(), sink = C.sink ?? 0.03;
  const modelQ = new THREE.Quaternion(), tgt = new THREE.Vector3(), tip = new THREE.Vector3(), dir = new THREE.Vector3(), up = new THREE.Vector3();
  // the tip: the far end of the blade's bounds
  model.updateMatrixWorld(true);
  mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox, hand = rH.getWorldPosition(new THREE.Vector3()); let tipLocal = null, best = -1;
  for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
    const c = new THREE.Vector3(x, y, z), d = c.clone().applyMatrix4(mesh.matrixWorld).distanceTo(hand);
    if (d > best) { best = d; tipLocal = c; }
  }
  for (const clip of clips) {
    if (!cls.holdPose.clips.includes(clip.name)) continue;
    const tracks = bones.map(b => clip.tracks.find(t => t.name === `${b.name}.quaternion`));
    if (tracks.some(t => !t) || tracks.some(t => t.times.length !== tracks[0].times.length)) { console.warn('carry: skipped', clip.name, tracks.map(t => t?.times.length)); continue; }
    const baked = tracks.map(t => new Float32Array(t.values));
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(clip).play();
    const n = tracks[0].times.length;
    for (let i = 0; i < n; i++) {
      mixer.setTime(i === n - 1 ? 0 : tracks[0].times[i]);
      // a mixer skips writing a value that has not changed, so put the arms back before solving them again
      bones.forEach((b, k) => b.quaternion.fromArray(tracks[k].values, (i === n - 1 ? 0 : i) * 4));
      model.updateMatrixWorld(true);
      model.getWorldQuaternion(modelQ);
      // elbows out, down and a little back
      const poleR = new THREE.Vector3(-0.6, -0.6, -0.5).normalize().applyQuaternion(modelQ), poleL = new THREE.Vector3(0.7, -0.65, 0.3).normalize().applyQuaternion(modelQ);
      const floor = model.localToWorld(up.set(0, 0, 0)).y - sink;
      hips.getWorldPosition(tgt).add(up.set(...C.hand).applyQuaternion(modelQ));
      // the sword hand closed on the handle at `hand`, the blade pitched until its tip meets the floor
      let dy = C.blade[1];
      for (let pass = 0; pass < 4; pass++) {
        dy = THREE.MathUtils.clamp(dy, -0.97, -0.05);
        dir.copy(heading).multiplyScalar(Math.sqrt(1 - dy * dy)).setY(dy).applyQuaternion(modelQ);
        solveGrip(rU, rL, rH, main, tgt, dir, 1, poleR);
        model.updateMatrixWorld(true);
        tip.copy(tipLocal).applyMatrix4(mesh.matrixWorld);
        dy -= (tip.y - floor) / Math.max(0.3, tgt.distanceTo(tip));
      }
      solveGrip(lU, lL, lH, grip.grip, grip.target(), dir.set(0, 1, 0).transformDirection(weapon.matrixWorld), 1, poleL);
      bones.forEach((b, k) => {
        const q = b.quaternion, v = baked[k], j = i * 4;
        if (i && q.x * v[j - 4] + q.y * v[j - 3] + q.z * v[j - 2] + q.w * v[j - 1] < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        q.toArray(v, j);
      });
    }
    tracks.forEach((t, k) => t.values.set(baked[k]));
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
  }
  model.updateMatrixWorld(true);
}
if (twoHand && cls.holdPose?.carry && weaponBinding) bakeCarry(player.visual, heroGltf.animations, weaponBinding, twoHand, sword, cls.holdPose.carry);
// twoHanded.butt: the handle below the off hand drawn in to this share of its length (a long butt would come out
// through her back when both arms bring the blade straight ahead). Nothing above it moves, so every grip holds
// (done last: the grip points are measured from the handle's end).
function trimButt(sword, at, height, share) {
  sword.updateWorldMatrix(true, true);
  const inv = sword.matrixWorld.clone().invert(), parts = [];
  let lo = Infinity, hi = -Infinity;
  sword.traverse(o => {
    if (!o.isMesh) return;
    const m = inv.clone().multiply(o.matrixWorld), v = new THREE.Vector3(), p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = v.fromBufferAttribute(p, i).applyMatrix4(m).y; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    parts.push([o, m]);
  });
  const below = lo + (hi - lo) * (at - 0.06) / height;
  for (const [o, m] of parts) {
    const back = m.clone().invert(), v = new THREE.Vector3(), p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      if (v.y >= below) continue;
      v.y = below + (v.y - below) * share;
      v.applyMatrix4(back); p.setXYZ(i, v.x, v.y, v.z);
    }
    p.needsUpdate = true;
    o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
  }
}
if (swordInHand && cls.twoHanded?.butt) trimButt(sword, cls.twoHanded.at, cls.weaponH, cls.twoHanded.butt);
// twoHanded.edge: the sword turns in her hands so that it is the edge that leads each cut (blade-edge.js)
function edgeLeads(model, pivot, weapon, clips) {
  const L = cls.light, chain = L.clips.map(n => ({ clip: clips.find(c => c.name === n), span: L.span?.[n], cut: (L.span?.[n] || 0) * 0.66 }));
  if (chain.some(c => !c.clip || !c.span)) return null;
  const curves = edgeCurves(model, pivot, weapon, chain), turn = bladeTurn(pivot, weapon);
  return () => { turn.rotation.y = edgeNow(curves, player.mixer, heroClips); };
}
if (twoHand && cls.holdPose?.twoHand) {
  const { upper, lower, hand } = twoHand.bones, model = player.visual;
  for (const clip of heroGltf.animations) {
    if (!cls.holdPose.clips.includes(clip.name)) continue;
    const tu = clip.tracks.find(t => t.name === `${upper.name}.quaternion`), tl = clip.tracks.find(t => t.name === `${lower.name}.quaternion`);
    if (!tu || !tl || tu.times.length !== tl.times.length) continue;
    const mixer = new THREE.AnimationMixer(model), action = mixer.clipAction(clip);
    action.play();
    const bu = new Float32Array(tu.values), bl = new Float32Array(tl.values);
    for (let i = 0; i < tu.times.length; i++) {
      mixer.setTime(i === tu.times.length - 1 ? 0 : tu.times[i]);
      model.updateMatrixWorld(true);
      solveTwoBone(upper, lower, hand, twoHand.target(), 1);
      upper.quaternion.toArray(bu, i * 4);
      lower.quaternion.toArray(bl, i * 4);
    }
    tu.values.set(bu); tl.values.set(bl);
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
  }
  model.updateMatrixWorld(true);
}
let twoHandLast = 0;

// Clip durations so attack timing matches the animation
const clipDur = {};
const heroClips = {};
(heroGltf?.animations || []).forEach(c => {
  clipDur[c.name] = c.duration;
  heroClips[c.name] = c;
  // Bind the clip to the skeleton now: the first clipAction() for a clip resolves every bone track,
  // which otherwise lands on the frame of the first roll, swing or flask
  try { player.mixer?.clipAction(c); } catch (e) { /* bound on first use instead */ }
});
// Resolve a clip name, accepting left-handed "_L" variants some rigs ship with
function resolveClip(name) {
  if (clipDur[name] !== undefined) return name;
  if (clipDur[name + '_L'] !== undefined) return name + '_L';
  return null;
}
function pickClip(list) {
  for (const n of list) {
    const r = resolveClip(n);
    if (r) return r;
  }
  return null;
}

// Player slash trail
const trailMat = new THREE.MeshBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const trailGeo = new THREE.RingGeometry(0.9, 2.4, 24, 1, Math.PI * 0.15, Math.PI * 0.7);
const trail = new THREE.Mesh(trailGeo, trailMat);
trail.position.set(0, 1.1, 0.3);
trail.rotation.y = Math.PI / 2;
player.visual.add(trail);

// Sparks: every spark on screen is one instance of a single mesh (one draw call, nothing allocated per
// spark). They used to be a mesh each, added to and removed from the scene on every hit.
const SPARK_MAX = 384;
const sparkMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 4, 3),
  new THREE.MeshBasicMaterial({ color: 0xcfe4ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), SPARK_MAX);
sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
sparkMesh.frustumCulled = false;
sparkMesh.count = 0;
scene.add(sparkMesh);
const sparkPos = new Float32Array(SPARK_MAX * 3);
const sparkVel = new Float32Array(SPARK_MAX * 3);
const sparkLife = new Float32Array(SPARK_MAX);
let sparkN = 0;
function spawnSparks(at, count) {
  for (let i = 0; i < count && sparkN < SPARK_MAX; i++) {
    const k = sparkN * 3;
    sparkPos[k] = at.x; sparkPos[k + 1] = at.y; sparkPos[k + 2] = at.z;
    sparkVel[k] = (Math.random() - 0.5) * 9; sparkVel[k + 1] = Math.random() * 7; sparkVel[k + 2] = (Math.random() - 0.5) * 9;
    sparkLife[sparkN++] = 0.5 + Math.random() * 0.3;
  }
}

// ---------- Game state ----------
const ATTACKS = {
  light: { dur: 0.55, hitAt: 0.22, ...cls.light },
  heavy: { dur: 1.0, hitAt: 0.58, ...cls.heavy },
};
const MAX_HP = cls.hp;
const MAX_ST = cls.stamina;
const MAX_FLASKS = cls.flasks || 3;
// (the Endless Descent goes deeper every round, but never takes a flask away for it)
const maxFlasks = () => wavesMode ? 3 : (MUT.has('drought') ? 0 : Math.max(1, MAX_FLASKS + (endless ? 0 : Prog.DEPTHS[depth].flasks)) + boon('flask'));
let running = false;
kbInFight = () => { try { return running && !ended && player.active; } catch (e) { return false; } };
let preFight = false; // at the arena door: the fighter is in the arena but the fight has not begun
let ended = false;
let hp = MAX_HP;
const staminaPool = new StaminaPool(MAX_ST);
if (MUT.has('frail')) staminaPool.regenMul = 0.65; // Frail mutator
let staminaFailT = 0;
function actionCost(cost) { return cost * (buff.frenzy > 0 ? STAMINA.frenzyCost : 1); }
function spendStamina(cost) {
  const paid = staminaPool.spend(actionCost(cost));
  if (!paid) staminaFailT = 0.25;
  return paid;
}
let flasks = maxFlasks();
// What this attempt did, for vows and the results card
const fight = { t0: 0, hits: 0, hitsP2: 0, flasks: 0, ult: false };
let revived = false;
let projectiles = [];
let attack = null;
const actionBuffer = new ActionBuffer();
let lightChain = 0;
let dodgeT = 0;
let dodgeRewarded = false;
const DODGE_TIME = cls.dodge.time;
const DODGE_SPEED = cls.dodge.speed;
const BASE_SPEED = cls.speed;
let SPEED = BASE_SPEED; // lowered by Ymir's Chill
const SPRINT = 1.32; // holding the dodge key (or B) after a roll runs this much faster
let RUN = SPEED * SPRINT;
// Feel: every player attack runs a little quicker than its clip, swings step in, chains flow
const PLAYER_TEMPO = 1.12;
// The fighter's effect colours where a kit has its own (the Anchorite's drowned aqua and brass)
const FXC = [...(cls.fxColors || [0xa040ff, 0xff3060, 0xe0c8ff, 0x200830])]; // a copy: a form can swap it (cls.fxForm)
let counterT = 0;   // Knight: a perfect dodge readies an Oathbound counter for this long
let flow = 0, flowT = 0; // Samurai: clean hits build Flow (faster swings); a hit taken breaks it
let castCount = 0;  // Mage: every third bolt splits
const dodgeDir = new THREE.Vector3();
let lockedOn = false;
// Lock-on can hold a horde foe instead of the boss (the Long Night's horde waves): `lockFoe` is that foe
let lockFoe = null;
const LOCK_RANGE = 26, RETARGET_RANGE = 12; // lock onto foes this near; after a kill, retarget only this near
const foeLive = m => m && (m.state === 'walk' || m.state === 'attack' || m.state === 'rise');
/** What lock-on is holding: { pos, h (its height), foe } or null */
function lockTarget() {
  if (!lockedOn) return null;
  if (lockFoe) return foeLive(lockFoe) ? { pos: lockFoe.pos, h: lockFoe.cfg.height, foe: lockFoe } : null;
  return boss.alive && !bossAway ? { pos: boss.pos, h: boss.def.height, foe: null } : null;
}
/** The horde foe nearest the middle of the view (and near enough), for locking on */
function pickFoe(max = LOCK_RANGE) {
  if (!horde || !bossAway) return null;
  const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; f.normalize();
  let best = null, bs = Infinity;
  for (const m of horde.list) {
    if (!foeLive(m)) continue;
    const dx = m.pos.x - player.position.x, dz = m.pos.z - player.position.z, d = Math.hypot(dx, dz);
    if (d > max) continue;
    const ang = Math.acos(THREE.MathUtils.clamp((dx * f.x + dz * f.z) / Math.max(d, 1e-3), -1, 1));
    const score = ang * 6 + d * 0.15; // in front of the camera first, then near
    if (score < bs) { bs = score; best = m; }
  }
  return best;
}
/** Switch to the next foe to the right (dir 1) or left (-1) of the current one, around the player */
function cycleFoe(dir) {
  if (!lockFoe || !horde) return;
  const p = player.position, cur = Math.atan2(lockFoe.pos.x - p.x, lockFoe.pos.z - p.z);
  let best = null, bd = Infinity;
  for (const m of horde.list) {
    if (!foeLive(m) || m === lockFoe || Math.hypot(m.pos.x - p.x, m.pos.z - p.z) > LOCK_RANGE) continue;
    let a = Math.atan2(m.pos.x - p.x, m.pos.z - p.z) - cur;
    a = ((a * -dir) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2); // how far round in the chosen direction
    if (a < bd) { bd = a; best = m; }
  }
  if (best) { lockFoe = best; sfx('dodge', { vol: 0.25, rate: 1.8 }); }
}
let hurtT = 0;
let iframes = 0;
let healT = 0;
let healed = false;
let hurtFlash = 0;
let shakeAmt = 0;
let hitstop = 0;
let gameTime = 0;
const keys = {};
const padMove = new THREE.Vector2(); // left stick (x right, y back), for the dodge direction

function tryAttack(kind) {
  if (!running || ended || !player.active || hitstop > 0 || hurtT > 0 || buff.siphon > 0) return false;
  // The tail of a roll flows straight into a rolling slash (melee) instead of waiting for the roll to end
  const fromRoll = dodgeT > 0 && dodgeT < DODGE_TIME * 0.45 && !ATTACKS[kind]?.projectile && !ATTACKS[kind]?.summon && !ATTACKS[kind]?.roll && !cls.dodge.strike;
  if ((dodgeT > 0 && !fromRoll) || healT > 0 || !recoveryReady(attack, 'attack')) return false;
  // A transforming ultimate (Riftborn, Spirit Blade) swaps in its own light / heavy while it lasts
  const formAtk = buff.form > 0 && ULT?.attacks?.[kind];
  const cfg = formAtk ? { ...ATTACKS[kind], ...formAtk } : ATTACKS[kind];
  if (!cfg) return false;
  if (cfg.roll && gameTime < rollReadyAt) return false; // the boulder charge is on cooldown
  if (!spendStamina(cfg.cost)) return false;
  if (fromRoll) { dodgeT = 0; iframes = Math.min(iframes, 0.06); }
  const aim = attackDirection();
  // Rift Step: tear through the dark and come out behind him, already swinging
  if (cfg.blinkBehind && boss.alive) {
    const from = player.position.clone();
    const bx = -Math.sin(boss.yaw), bz = -Math.cos(boss.yaw);
    player.teleport([boss.pos.x + bx * 2.6, Math.max(0.2, boss.pos.y + 0.2), boss.pos.z + bz * 2.6]);
    aim.dir.set(-bx, 0, -bz);
    emitGlitter(new THREE.Vector3(from.x, from.y + 1, from.z), [FXC[0], FXC[1], FXC[3]], 24, 2.4);
    emitGlitter(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), [FXC[0], FXC[1]], 24, 2.4);
    sfx(KIT.step || 'du_step', { vol: 0.9 });
  }
  lightChain = kind === 'light' ? lightChain + 1 : 0;
  attack = { ...cfg, kind, t: 0, hit: false, side: lightChain % 2 ? 1 : -1, targetLocked: !!lockTarget() };
  ach.attacked();
  const melee = !cfg.projectile && !cfg.summon && !cfg.roll && !cfg.nova;
  // The Symbiote: the swing after a Tendril pull lands harder
  if (melee && empowerT > 0) { attack.dmg *= cls.ability?.empower || 1.5; attack.poise *= 1.3; attack.empowered = true; empowerT = 0; }
  // Every third light swing of a chain (or `light.chain`) is a finisher: harder, more poise, a heavier contact
  if (melee && kind === 'light' && cls.light.clips.length > 1 && lightChain % (cls.light.chain || 3) === 0) {
    attack.finisher = true;
    attack.dmg *= 1.3;
    attack.poise *= 1.4;
  }
  if (fromRoll) { attack.rolling = true; attack.dmg *= 1.1; }
  // Mage: Arcane Echo, every third bolt splits into three
  if (cls.echoEvery && kind === 'light' && cfg.projectile && ++castCount % cls.echoEvery === 0) {
    attack.projectile = { ...cfg.projectile, count: 3, spread: 0.16, size: cfg.projectile.size * 1.25 };
    attack.echo = true;
  }
  attack.swung = !!(cfg.lunge || cfg.roll || cfg.summon); // these sound from the first frame
  let clip;
  if (kind === 'light') {
    const list = cfg.clips;
    clip = resolveClip(list[(lightChain - 1) % list.length]) || pickClip(list);
  } else {
    clip = pickClip(cfg.clips);
  }
  if (clip && clipDur[clip]) {
    attack.dur = THREE.MathUtils.clamp((cfg.span?.[clip] ?? clipDur[clip]) * 0.85, 0.45, 1.4);
    attack.hitAt = attack.dur * (cfg.hitFracs?.[clip] ?? (cfg.projectile ? 0.4 : 0.45));
  }
  // Per-class swing speed: fast fighters recover sooner, heavy hitters commit longer
  const spd = (cls.atkSpeed || 1) * (cfg.clipSpeed?.[clip] || 1) * PLAYER_TEMPO * (MUT.has('haste') ? 1.15 : 1) * (cls.flow ? 1 + cls.flow.per * flow : 1) * (howlT > 0 ? 1.25 : 1) * (boss.timeAt?.(player.position.x, player.position.z) < 1 ? 0.7 : 1);
  attack.dur /= spd;
  attack.hitAt /= spd;
  if (cfg.minDuration && attack.dur < cfg.minDuration) {
    attack.hitAt *= cfg.minDuration / attack.dur;
    attack.dur = cfg.minDuration;
  }
  // Airborne casts (the Fairy's float) keep some of her drift instead of stopping dead in mid-air;
  // on the ground every attack plants the feet
  const glide = cls.float && !player.grounded ? SPEED * 0.55 : 1.2;
  player.setMoveSpeed(glide, glide);
  if (cfg.roll) {
    const r = cfg.roll;
    attack.dur = r.tuck + r.time + r.unroll;
    attack.hitAt = Infinity; // damage is dealt on contact while rolling
    attack.spin = 0;
    attack.sparkT = 0;
    attack.rollDir = aim.dir.clone();
    attack.rollSteer = aim.onBoss; // only curves toward him if launched at him
    rollReadyAt = gameTime + (r.cooldown || 0);
    iframes = Math.max(iframes, 0.25);
    if (ballFormK > 0.8) { attack.t = r.tuck; attack.spin = ballSpin; } // already a boulder: launch straight away
    spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), 10);
  }
  // Plain melee steps into the swing (a rolling slash dashes), closing on him if locked on and near
  if (melee && !cfg.lunge && !cfg.leap && !cfg.blinkBehind) {
    attack.stepDir = aim.dir.clone();
    attack.stepSpeed = attack.rolling ? 10 : kind === 'heavy' ? 6.5 : 5;
    attack.stepTime = attack.rolling ? 0.2 : 0.13;
    const lt = lockTarget();
    if (lt) {
      const d = Math.hypot(lt.pos.x - player.position.x, lt.pos.z - player.position.z);
      attack.stepLeft = Math.max(0, d - (lt.foe ? 1.3 : 1.9));
    }
  }
  // Rift Leap (Riftblade heavy): a high arcing jump that crashes down in an overhead slam
  if (cfg.leap) {
    const L = cfg.leap, from = player.position.clone();
    let dist = L.dist;
    const lf = lockTarget()?.foe;
    if (aim.onBoss && boss.alive) dist = THREE.MathUtils.clamp(Math.hypot(boss.pos.x - from.x, boss.pos.z - from.z) - LEAP_CLEAR, 2, L.maxDist);
    else if (lf) dist = THREE.MathUtils.clamp(Math.hypot(lf.pos.x - from.x, lf.pos.z - from.z) - 1.2, 2, L.maxDist); // onto the locked foe
    const to = from.clone().addScaledVector(aim.dir, dist);
    const r = Math.hypot(to.x, to.z);
    if (r > 29) to.multiplyScalar(29 / r);
    attack.leapFrom = from;
    attack.leapTo = to.setY(from.y);
    attack.leapT = L.time;
    attack.hitAt = L.time;
    attack.dur = L.time + L.recover;
    iframes = Math.max(iframes, L.time * 0.7); // up and over whatever he swings
    emitGlitter(new THREE.Vector3(from.x, from.y + 0.3, from.z), [FXC[0], FXC[1], FXC[2]], 16, 2.6);
    sfx('jump', { vol: 0.7, rate: 0.8 });
  }
  if (cfg.lunge) {
    attack.lungeDir = aim.dir.clone();
    attack.lungeTime = cfg.lungeTime || 0.28;
    attack.homing = !!cfg.homing && aim.onBoss; // the pounce homes only when launched at him
    if (attack.homing && boss.alive) {
      const tb = new THREE.Vector3(boss.pos.x - player.position.x, 0, boss.pos.z - player.position.z);
      const d = tb.length();
      if (d > 0.1 && d < 14) {
        attack.lungeDir = tb.normalize();
        attack.lungeDist = Math.max(0, d - 1.6); // stop just in front of him
      }
    }
    if (cfg.hop && player.grounded) player.setVelocity([player.velocity.x, cfg.hop, player.velocity.z]);
    player.setMoveSpeed(cfg.lunge, cfg.lunge);
    if (kind === 'heavy') iframes = Math.max(iframes, 0.25); // quick light darts (Fairy) aren't invincible
  }
  // Commit the body to the attack: casts face their aim, lunges their (possibly homing) line, swings the aim
  if (!attack.rollDir) {
    attack.faceDir = attack.lungeDir || (cfg.projectile || cfg.summon ? aimDirection() : aim.dir.clone());
    faceAttack(attack.faceDir);
  }
  if (attack.swung) attackSound(attack);
  if (clip) {
    releaseAttackClip();
    // From a stance or a stride the first swing is a long way off: blend into it a little longer than a chained swing
    const fromRest = /^(idle|walk|run|Idle|Run|Walk)$/.test(player.animation || '');
    attack.clipName = clip;
    const action = playAction(clip, 1, attack.dur, fromRest ? 0.13 : 0.08);
    // A leap's downward cut lands with her: time the clip so its strike falls just before touchdown
    if (action && cfg.leap?.strikeFrac && attack.leapT) action.timeScale = (cfg.leap.strikeFrac * clipDur[clip]) / (attack.leapT * 0.92);
    // Native clips with no strike table: play them at the swing's tempo, so the blade passes when the hit lands
    // (the hit is timed on the shortened, sped-up swing; at speed 1 the cut would trail it by a third)
    else if (action && cls.extraAnims?.native && !STRIKE[clip] && cfg.hitFracs?.[clip] && attack.hitAt > 0) action.timeScale = (cfg.hitFracs[clip] * (cfg.span?.[clip] ?? clipDur[clip])) / attack.hitAt;
    // Retime the swing so the blade connects when the hit registers
    if (action && borrowedClips && STRIKE[clip] && Number.isFinite(attack.hitAt)) {
      action.timeScale = 0;
      attackClip = { action, attack, name: clip };
    }
  }
  return true;
}

let rollReadyAt = 0; // Golem: game time when the boulder charge is ready again

// ---------- Necromancer thralls ----------
let minions = [];
const minionGltf = cls.heavy?.summon ? await loadModel(cls.heavy.summon.model) : null;

function summonMinions(s) {
  // Respect the cap: the oldest thralls crumble to make room
  // (the ultimate's legion is counted apart: raising more never crumbles it, and it never crumbles these)
  const alive = minions.filter(m => !m.dying && !!m.cfg.ultimate === !!s.ultimate);
  for (let i = 0; i < alive.length + s.count - s.max; i++) killMinion(alive[i]);
  const f = aimDirection();
  const side = new THREE.Vector3(-f.z, 0, f.x);
  for (let i = 0; i < s.count; i++) {
    const row = Math.floor(i / 5), inRow = Math.min(5, s.count - row * 5), off = (i % 5 - (inRow - 1) / 2) * 1.8;
    const pos = new THREE.Vector3(player.position.x + f.x * (1.5 + row * 1.6) + side.x * off, 0, player.position.z + f.z * (1.5 + row * 1.6) + side.z * off);
    minions.push(makeMinion(s, pos));
    spawnSparks(new THREE.Vector3(pos.x, 0.5, pos.z), 10);
  }
  showBanner('Rise, Thralls');
}

// Thrall bodies are built once, before the fight, and reused: cloning a skinned model and compiling its
// shader at the moment of a summon was a visible hitch (five at once for the ultimate).
const minionIdle = [];
function buildMinionRig(s) {
  const group = new THREE.Group();
  let mixer = null;
  const clips = {};
  if (minionGltf) {
    const inst = SkeletonUtils.clone(minionGltf.scene);
    group.add(fitModel(inst, { height: s.height }));
    mixer = new THREE.AnimationMixer(inst);
    minionGltf.animations.forEach(c => { clips[c.name] = c; });
    // Bind the clips a thrall plays now: the first clipAction() for a clip resolves every bone track
    for (const name of ['Run', 'Idle', 'Sword_Regular_A', 'Sword_Regular_B', 'Death01']) if (clips[name]) mixer.clipAction(clips[name]);
  } else {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.6, 4, 8), new THREE.MeshStandardMaterial({ color: 0xcfd8c0 }));
    body.position.y = 0.6;
    group.add(body);
  }
  // Spectral green tint
  group.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true;
      o.material = o.material.clone();
      if (o.material.emissive) { o.material.emissive.setHex(0x30ffb0); o.material.emissiveIntensity = 0.35; }
    }
  });
  group.visible = false;
  scene.add(group);
  return { group, mixer, clips };
}
if (cls.heavy?.summon) {
  const most = (cls.heavy.summon.max || 0) + (cls.ult?.type === 'legion' ? 10 : 0) + 1;
  for (let i = 0; i < most; i++) minionIdle.push(buildMinionRig(cls.heavy.summon));
}
function takeMinionRig(s) {
  if (minionIdle.length) return minionIdle.pop();
  // Replacing a capped army can overlap with its death fades. Reuse a fading body rather than
  // cloning and binding another skeleton in the middle of an ultimate.
  const fading = minions.findIndex(m => m.dying);
  if (fading >= 0) return minions.splice(fading, 1)[0].rig;
  return buildMinionRig(s);
}
function makeMinion(s, pos) {
  const rig = takeMinionRig(s);
  rig.mixer?.stopAllAction(); // back to the bind pose, like a fresh copy
  rig.group.position.set(pos.x, -1.2, pos.z);
  rig.group.rotation.set(0, 0, 0);
  rig.group.visible = true;
  return { rig, group: rig.group, mixer: rig.mixer, clips: rig.clips, pos, cfg: s, life: s.life, cd: 0.6, t: 0, pending: -1, dying: false, cur: '', curA: null };
}
function retireMinion(m) {
  m.group.visible = false;
  minionIdle.push(m.rig);
}

function playMinion(m, name, loop) {
  if (!m.mixer || !m.clips[name] || (loop && m.cur === name)) return;
  const a = m.mixer.clipAction(m.clips[name]);
  a.reset();
  a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  a.clampWhenFinished = !loop;
  a.fadeIn(0.15).play();
  if (m.curA && m.curA !== a) m.curA.fadeOut(0.15);
  m.curA = a;
  m.cur = name;
}

function killMinion(m) {
  if (!m || m.dying) return;
  m.dying = true;
  m.t = 0;
  playMinion(m, 'Death01', false);
  spawnSparks(new THREE.Vector3(m.pos.x, 0.8, m.pos.z), 6);
}

function updateMinions(dt) {
  for (const m of minions) {
    m.t += dt;
    m.mixer?.update(dt);
    if (m.dying) {
      if (m.t > 0.9) m.group.position.y -= dt * 1.5; // sink into the ground
      continue;
    }
    m.life -= dt;
    if (m.hurtCd > 0) m.hurtCd -= dt;
    if (m.life <= 0 || (!boss.alive && !bossAway)) { killMinion(m); continue; }
    // Claw up out of the ground
    m.group.position.y = Math.min(0, -1.2 + m.t * 2.4);
    if (m.t < 0.5) continue;
    // A horde wave: go for the nearest of the risen instead of the absent boss
    const foe = bossAway ? horde.nearest(m.pos) : null;
    if (bossAway && !foe) { if (m.pending < 0) playMinion(m, 'Idle', true); continue; }
    const tx = foe ? foe.pos : boss.pos;
    const dx = tx.x - m.pos.x;
    const dz = tx.z - m.pos.z;
    const dist = Math.hypot(dx, dz);
    m.group.rotation.y = Math.atan2(dx, dz);
    if (dist > 2.6) {
      const step = Math.min(dist - 2.6, m.cfg.speed * dt);
      m.pos.x += (dx / dist) * step;
      m.pos.z += (dz / dist) * step;
      if (m.pending < 0) playMinion(m, 'Run', true);
    } else {
      m.cd -= dt;
      if (m.cd <= 0) {
        m.cd = m.cfg.rate;
        m.pending = 0.3;
        m.cur = '';
        playMinion(m, Math.random() < 0.5 ? 'Sword_Regular_A' : 'Sword_Regular_B', false);
      } else if (m.pending < 0 && m.cd < m.cfg.rate - 0.7) {
        playMinion(m, 'Idle', true);
      }
    }
    if (m.pending >= 0) {
      m.pending -= dt;
      if (m.pending < 0 && dist < 3.2 && foe) {
        horde.damage(foe, m.cfg.dmg);
        spawnSparks(new THREE.Vector3(m.pos.x + dx * 0.4, 1.4, m.pos.z + dz * 0.4), 3);
      } else if (m.pending < 0 && dist < 3.2 && boss.alive) {
        const dealt = boss.takeDamage(m.cfg.dmg, m.cfg.poise, false);
        if (!m.cfg.ultimate) earnUltimate('damage', dealt);
        hp = Math.min(MAX_HP, hp + m.cfg.heal);
        spawnSparks(new THREE.Vector3(m.pos.x + dx * 0.4, 1.4, m.pos.z + dz * 0.4), 3);
        if (!boss.alive) bossFelled();
      }
    }
    m.group.position.x = m.pos.x;
    m.group.position.z = m.pos.z;
  }
  let keep = 0;
  for (const m of minions) {
    if (m.dying && m.t > 2) retireMinion(m);
    else minions[keep++] = m;
  }
  minions.length = keep;
}

// Ground attacks commit to camera yaw. Only explicit lock-on selects the boss.
function attackDirection() {
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  f.y = 0;
  f.normalize();
  const lt = lockTarget();
  if (lt) {
    const toBoss = new THREE.Vector3(lt.pos.x - player.position.x, 0, lt.pos.z - player.position.z);
    const d = toBoss.length();
    if (d > 0.01) {
      toBoss.multiplyScalar(1 / d);
      return { dir: toBoss, onBoss: !lt.foe };
    }
  }
  return { dir: f, onBoss: false };
}
// Turn the fighter to face an attack's direction (held for the whole attack; see updatePlayer)
function faceAttack(dir) {
  if (dir && dir.lengthSq() > 1e-6) player.body.faceDirection([dir.x, 0, dir.z]);
}

// Free casts follow camera yaw and pitch; locked casts aim at the boss's torso.
function aimDirection() {
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  const lt = lockTarget();
  if (lt) {
    const ty = lt.foe ? lt.pos.y + lt.h * 0.6 : boss.pos.y + 2.6;
    const toBoss = new THREE.Vector3(lt.pos.x - player.position.x, ty - (player.position.y + 1.3 * hs), lt.pos.z - player.position.z);
    if (toBoss.lengthSq() > 1e-6) return toBoss.normalize();
  }
  return f;
}

// ---------- Projectiles (mage / necromancer) ----------
// Idle pooled effect meshes wait under this hidden group, so the warm-up before a fight compiles their shaders
const fxPark = new THREE.Group();
fxPark.visible = false;
scene.add(fxPark);
// Projectile glow. Each projectile used to carry its own light, but every change in the number of lights
// makes three.js recompile all lit shaders (a visible freeze on each cast). Two lights that always exist
// follow the newest projectiles instead, and sit at zero intensity when there are none.
const castLights = [];
if (cls.light?.projectile || cls.heavy?.projectile) {
  for (let i = 0; i < 2; i++) {
    const light = new THREE.PointLight(0xffffff, 0, 6, 2);
    scene.add(light);
    castLights.push(light);
  }
}
const UP = new THREE.Vector3(0, 1, 0);
function castProjectiles(a) {
  const p = a.projectile;
  const base = a.faceDir || aimDirection();
  for (let i = 0; i < p.count; i++) {
    const spread = p.count > 1 ? (i - (p.count - 1) / 2) * (p.spread ?? 0.5) : 0;
    const dir = base.clone().applyAxisAngle(UP, spread);
    const mesh = spells.make(p); // a look per caster (spells.js)
    const pos = new THREE.Vector3(player.position.x + dir.x * 0.8, player.position.y + 1.3 * hs, player.position.z + dir.z * 0.8);
    mesh.position.copy(pos);
    mesh.visible = p.dust ? i === 0 : true;
    projectiles.push({ mesh, pos, prev: pos.clone(), vel: dir.multiplyScalar(p.speed), speed: p.speed, homing: a.targetLocked && lockedOn ? p.homing : 0, dmg: a.dmg, poise: a.poise, life: 3.5, kind: a.kind, delay: i * 0.08, fx: p });
  }
  if (p.dust) emitGlitter(new THREE.Vector3(player.position.x + base.x, player.position.y + 1.3 * hs, player.position.z + base.z), p.dust, 14, 3);
}

// ---------- Glitter: tiny drifting sparkles (fairy pixie dust) ----------
// Like the sparks, all glitter is one instanced mesh (it used to be up to 600 separate meshes and draw calls)
const GLITTER_MAX = 600;
const glitterMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), GLITTER_MAX);
glitterMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
glitterMesh.setColorAt(0, new THREE.Color(0xffffff)); // creates the per-instance colour buffer
glitterMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
glitterMesh.frustumCulled = false;
glitterMesh.count = 0;
scene.add(glitterMesh);
const glitPos = new Float32Array(GLITTER_MAX * 3);
const glitVel = new Float32Array(GLITTER_MAX * 3);
const glitCol = new Float32Array(GLITTER_MAX * 3);
const glitT = new Float32Array(GLITTER_MAX);
const glitLife = new Float32Array(GLITTER_MAX);
const glitSize = new Float32Array(GLITTER_MAX);
let glitterN = 0;
const glitterColors = {};
// A dragged blade (holdPose.drag) throws a few sparks where its tip scrapes the ground while she moves
let dragTip = null;
function dragSparks(dt) {
  if (!cls.holdPose?.drag || !swordInHand || attack || dodgeT > 0 || !/^(walk|run)$/.test(player.animation || '')) return;
  if (!dragTip) {
    let mesh = null; sword.traverse(o => { if (!mesh && o.isMesh) mesh = o; });
    if (!mesh) return;
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox, hand = weaponBinding.hand, h = hand.getWorldPosition(new THREE.Vector3());
    let best = -1, far = null; // the bounding-box corner farthest from the hand is the tip end
    for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
      const c = new THREE.Vector3(x, y, z), d = c.clone().applyMatrix4(mesh.matrixWorld).distanceTo(h);
      if (d > best) { best = d; far = c; }
    }
    dragTip = { mesh, local: far, world: new THREE.Vector3() };
  }
  const tip = dragTip.world.copy(dragTip.local).applyMatrix4(dragTip.mesh.matrixWorld);
  if (tip.y - (player.position.y - 0.2) > 0.22 || Math.random() > dt * 22) return;
  tip.y = Math.max(tip.y, player.position.y - 0.15);
  emitGlitter(tip, [0xfff1c8, FXC[1], 0xffb060], 2, 1.6);
}
function emitGlitter(pos, colors, n, spd = 1.5) {
  for (let i = 0; i < n && glitterN < GLITTER_MAX; i++) {
    const hex = colors[(Math.random() * colors.length) | 0];
    const c = (glitterColors[hex] ||= new THREE.Color(hex));
    const k = glitterN * 3;
    glitPos[k] = pos.x; glitPos[k + 1] = pos.y; glitPos[k + 2] = pos.z;
    glitVel[k] = (Math.random() - 0.5) * 2 * spd; glitVel[k + 1] = (Math.random() - 0.3) * 2 * spd; glitVel[k + 2] = (Math.random() - 0.5) * 2 * spd;
    glitCol[k] = c.r; glitCol[k + 1] = c.g; glitCol[k + 2] = c.b;
    glitT[glitterN] = 0;
    glitLife[glitterN] = 0.5 + Math.random() * 0.7;
    glitSize[glitterN++] = 0.04 + Math.random() * 0.07;
  }
}
function updateGlitter(dt) {
  if (!glitterN) { glitterMesh.count = 0; return; }
  const m = glitterMesh.instanceMatrix.array;
  const col = glitterMesh.instanceColor.array;
  const drag = 1 - 1.5 * dt;
  let n = 0;
  for (let i = 0; i < glitterN; i++) {
    const t = glitT[i] + dt;
    if (t >= glitLife[i]) continue;
    const a = i * 3, b = n * 3, o = n * 16;
    const vx = glitVel[a] * drag, vy = (glitVel[a + 1] - 1.2 * dt) * drag, vz = glitVel[a + 2] * drag;
    const x = glitPos[a] + vx * dt, y = glitPos[a + 1] + vy * dt, z = glitPos[a + 2] + vz * dt;
    glitVel[b] = vx; glitVel[b + 1] = vy; glitVel[b + 2] = vz;
    glitPos[b] = x; glitPos[b + 1] = y; glitPos[b + 2] = z;
    col[b] = glitCol[b] = glitCol[a]; col[b + 1] = glitCol[b + 1] = glitCol[a + 1]; col[b + 2] = glitCol[b + 2] = glitCol[a + 2];
    glitT[n] = t; glitLife[n] = glitLife[i]; glitSize[n] = glitSize[i];
    // spin about the vertical axis, twinkle, and shrink over its life
    const size = glitSize[n] * (1 - t / glitLife[n]) * (0.6 + 0.4 * Math.sin(t * 30));
    const cs = Math.cos(t * 9) * size, sn = Math.sin(t * 9) * size;
    m[o] = cs; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = size; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = sn; m[o + 9] = 0; m[o + 10] = cs; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    n++;
  }
  glitterN = n;
  glitterMesh.count = n;
  glitterMesh.instanceMatrix.needsUpdate = true;
  glitterMesh.instanceColor.needsUpdate = true;
}
function bloomBurst(pos, fx) {
  const b = fx.bloom;
  emitGlitter(pos, fx.dust, 60, 6);
  groundRing(new THREE.Vector3(pos.x, 0, pos.z), b.radius, fx.color, 0.6);
  // Blossom petals: a flat flower of light that opens and fades
  for (let i = 0; i < 6; i++) {
    const petal = fxMesh('petal', fx.dust[i % fx.dust.length], 0.8);
    petal.position.copy(pos);
    const ang = (i / 6) * Math.PI * 2;
    petal.rotation.set(-Math.PI / 2 + 0.5 * Math.cos(ang), 0, ang);
    addFx(petal, 0.6, (k, f) => {
      f.mesh.scale.set(0.4 + b.radius * 0.45 * k, 0.15 + 0.5 * k, 1);
      f.mesh.position.set(pos.x + Math.cos(ang) * b.radius * 0.4 * k, pos.y, pos.z + Math.sin(ang) * b.radius * 0.4 * k);
      f.mesh.material.opacity = 0.8 * (1 - k);
    });
  }
  hp = Math.min(MAX_HP, hp + MAX_HP * b.heal);
  emitGlitter(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), fx.dust, 16, 2);
  shakeAmt = Math.max(shakeAmt, 0.3);
}

const _projTarget = new THREE.Vector3();
const _projWant = new THREE.Vector3();
function updateProjectiles(dt) {
  const lt = lockTarget();
  const target = lt?.foe ? _projTarget.set(lt.pos.x, lt.pos.y + lt.h * 0.6, lt.pos.z) : _projTarget.set(boss.pos.x, boss.pos.y + 2.6, boss.pos.z);
  for (const pr of projectiles) {
    pr.prev.copy(pr.pos);
    pr.life -= dt;
    if (!lockedOn) pr.homing = 0;
    if (pr.delay > 0) {
      pr.delay -= dt;
      continue;
    }
    pr.mesh.visible = true;
    if (pr.fx?.dust) emitGlitter(pr.pos, pr.fx.dust, pr.fx.bloom ? 3 : 1, 0.6);
    else if (pr.fx) {
      pr.trail ||= spells.trail(spells.lookOf(pr.fx), pr.fx.color) || { n: 0 };
      if (pr.trail.n) emitGlitter(pr.pos, pr.trail.colors, pr.trail.n, pr.trail.spd);
    }
    if (lt && pr.homing) {
      const want = _projWant.copy(target).sub(pr.pos).normalize().multiplyScalar(pr.speed);
      pr.vel.lerp(want, Math.min(1, pr.homing * dt));
    }
    pr.pos.addScaledVector(pr.vel, dt);
    spells.step(pr.mesh, dt, pr.pos, pr.vel);
    // In Ossian's dark, a spell that reaches a lamp post lights the square again
    if (darkT > 0 && relightNear(pr.pos, 1.1)) { pr.life = 0; continue; }
    // A projectile stops in the first skeleton of Vorhal's flock (or Ossian's wick lantern) it meets
    if (((boss.horde || boss.wicks?.length || boss.glass) && boss.hitMinionAt(pr.pos, 0.7, pr.dmg)) || hitHordeAt(pr.pos, 0.8, pr.dmg)) {
      pr.life = 0;
      if (pr.fx?.blight) addBlight(pr.fx.blight);
      spells.hit(pr.fx?.knife ? 'blade' : 'magic', pr.pos, camera, { color: pr.fx?.color ?? 0xffffff });
      continue;
    }
    if (boss.alive && pr.pos.distanceTo(target) < 2.0) {
      pr.life = 0;
      // Charge comes from actual damage, so splitting a spell into motes grants no extra charge
      applyBossDamage(pr.dmg, pr.poise, pr.kind, pr.pos.clone(), false);
      spells.hit(pr.fx?.knife ? 'blade' : 'magic', pr.pos, camera, { color: pr.fx?.color ?? 0xffffff, heavy: pr.kind === 'heavy' });
      if (pr.fx?.mark && boss.alive) markBoss(pr.fx.mark);
      if (pr.fx?.blight && boss.alive) addBlight(pr.fx.blight);
      if (pr.fx?.bloom) bloomBurst(pr.pos.clone(), pr.fx);
      else if (pr.fx?.dust) emitGlitter(pr.pos, pr.fx.dust, 10, 3);
      if (pr.fx?.flare) { emitGlitter(pr.pos, pr.fx.flare, 40, 5); spells.hit('blade', pr.pos, camera, { color: pr.fx.color, heavy: true }); }
    }
  }
  let keep = 0;
  for (const pr of projectiles) {
    if (pr.life > 0) { projectiles[keep++] = pr; continue; }
    retireProjectile(pr);
  }
  projectiles.length = keep;
}
function retireProjectile(pr) {
  spells.release(pr.mesh); // leaves the scene, kept for the next cast
}
// Per rendered frame: place projectiles between their last two simulation steps, and park the two
// projectile lights on the newest ones
function presentProjectiles(alpha) {
  let lit = 0;
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const pr = projectiles[i];
    pr.mesh.position.lerpVectors(pr.prev, pr.pos, alpha);
    if (lit < castLights.length && pr.mesh.visible) {
      const light = castLights[lit++];
      light.position.copy(pr.mesh.position);
      light.color.setHex(pr.fx?.color ?? 0xffffff);
      light.intensity = 6;
    }
  }
  for (; lit < castLights.length; lit++) castLights[lit].intensity = 0;
}

const hasClips = !!(heroGltf && heroGltf.animations && heroGltf.animations.length);
// The clip behind the current action (attack, roll, flask). Its recovery is often longer than the
// action itself, so once the player has control back and starts moving, blend out of it instead of
// sliding around in a leftover pose. Standing still lets it play out.
let actionAnim = null; // { name, freeAt }
// Attack clip being driven frame by frame (see strikeClipTime); handed back to the mixer afterwards
let attackClip = null; // { action, attack, name }

// Plays a one-shot body clip and returns its mixer action (null when there is nothing to play)
function playClip(name, speed = 1, fade = 0.07) {
  actionAnim = null;
  if (!hasClips) return null;
  const resolved = resolveClip(name);
  if (!resolved) return null;
  try {
    const restart = player.animation === resolved;
    player.playAnimation(resolved, { fade });
    const action = player.mixer.clipAction(heroClips[resolved]);
    action.timeScale = speed;
    // Restarting the clip that is already playing fades it in from nothing, which flashes the
    // skin's bind pose (arms straight out) on every chained cast or swing. Keep it at full weight.
    if (restart) action.stopFading();
    return action;
  } catch (e) {
    // clip missing; procedural motion still runs
    return null;
  }
}

// Plays the clip for an action that hands control back after `freeIn` seconds
function playAction(name, speed, freeIn, fade) {
  const action = playClip(name, speed, fade);
  if (action) actionAnim = { name: resolveClip(name), freeAt: gameTime + freeIn };
  return action;
}
function updateActionAnim() {
  if (!actionAnim || buff.siphon > 0) return; // the siphon holds its own pose (updateSiphon)
  if (player.animation !== actionAnim.name) {
    actionAnim = null; // finished on its own
  } else if (gameTime >= actionAnim.freeAt && !attack && dodgeT <= 0 && healT <= 0 && !ended) {
    const v = player.velocity;
    if (Math.hypot(v.x, v.z) > 2) {
      player.stopAnimation();
      actionAnim = null;
    }
  }
}

function releaseAttackClip() {
  if (!attackClip) return;
  attackClip.action.timeScale = 1;
  attackClip = null;
}
function updateAttackClip() {
  if (!attackClip) return;
  const a = attackClip.attack;
  if (a !== attack || player.animation !== attackClip.name) return releaseAttackClip(); // over or interrupted
  attackClip.action.time = strikeClipTime(attackClip.name, clipDur[attackClip.name], a.t, a.hitAt, a.dur, { maxStretch: 2 });
}

// The roll clip dives, tumbles and is back on its feet 60% of the way through, then settles for the
// rest. Speed it up so the tumble fits inside the dodge instead of finishing after it.
const ROLL_UP_AT = 0.6;
const ROLL_GRACE = 0.1;

function tryDodge() {
  if (buff.siphon > 0 && gameTime - siphonStart < 0.4) return false; // a held or buffered press does not cancel the cast
  // Jade Dragon form: Swift Strike chains, a fresh dash from halfway through the last one
  const chain = buff.form > 0 && cls.dodge.freeInForm && dodgeT > 0 && dodgeT < DODGE_TIME * 0.55;
  if (!running || ended || !player.active || hitstop > 0 || hurtT > 0 || (dodgeT > 0 && !chain) || healT > 0 || !recoveryReady(attack, 'dodge')) return false;
  // Evasive fighters pay for it: a beat of recovery between dodges and only so many in the air
  const d = cls.dodge, inForm = buff.form > 0 && d.freeInForm;
  if (d.recover && !inForm && gameTime < dodgeLimit.readyAt) return false;
  if (d.airCharges && !inForm && !player.grounded && dodgeLimit.air >= d.airCharges) return false;
  if (!(player.grounded || d.air) || !spendStamina(inForm ? 0 : d.cost)) return false;
  if (!player.grounded) dodgeLimit.air++;
  // Dodging again straight away protects less and less: spamming it is how you get caught
  dodgeLimit.chain = gameTime - dodgeLimit.last < 1.1 ? dodgeLimit.chain + 1 : 0;
  dodgeLimit.last = gameTime;
  dodgeLimit.readyAt = gameTime + d.time + (d.recover || 0);
  dodgeStruck = false;
  attack = null;
  releaseAttackClip();
  if (!swordInHand) swordPivot.rotation.set(REST_X, 0, 0);
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  f.y = 0;
  f.normalize();
  const r = new THREE.Vector3(-f.z, 0, f.x);
  const dir = new THREE.Vector3();
  if (keys.KeyW || keys.ArrowUp) dir.add(f);
  if (keys.KeyS || keys.ArrowDown) dir.sub(f);
  if (keys.KeyD || keys.ArrowRight) dir.add(r);
  if (keys.KeyA || keys.ArrowLeft) dir.sub(r);
  if (dir.lengthSq() < 0.01) dir.addScaledVector(f, -padMove.y).addScaledVector(r, padMove.x); // left stick
  if (dir.lengthSq() < 0.01) dir.copy(f).negate();
  dir.normalize();
  dodgeDir.copy(dir);
  sfx('dodge', { vol: 0.7, reverb: 0.2 });
  // Let the roll exceed walking speed so input doesn't eat the impulse
  player.setMoveSpeed(DODGE_SPEED, DODGE_SPEED);
  player.setVelocity([dir.x * DODGE_SPEED, 0.5, dir.z * DODGE_SPEED]);
  dodgeT = DODGE_TIME;
  buff.siphon = 0; // a dodge cuts the Ghoul's siphon short
  dodgeRewarded = false;
  iframes = d.iframes * (d.recover && !inForm ? DODGE_FATIGUE[Math.min(dodgeLimit.chain, DODGE_FATIGUE.length - 1)] : 1);
  const rollDur = clipDur[resolveClip('Roll')];
  const rollSpeed = borrowedClips && rollDur
    ? THREE.MathUtils.clamp(rollDur * ROLL_UP_AT / (DODGE_TIME + ROLL_GRACE), 1, 2) : 1;
  playAction(cls.dodge.clip || 'Roll', cls.dodge.clip ? 1.4 : rollSpeed, DODGE_TIME + ROLL_GRACE);
  if (cls.dodge.strike) sfx(KIT.dash || 'dodge', { vol: 0.8 });
  return true;
}
let dodgeStruck = false;
const DODGE_FATIGUE = [1, 0.7, 0.45];
const dodgeLimit = { readyAt: 0, last: -9, chain: 0, air: 0, strikeAt: 0 };

// ---------- Lock-on ----------
const lockMarker = new THREE.Mesh(
  new THREE.SphereGeometry(0.12, 8, 6),
  new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })
);
lockMarker.renderOrder = 999;
lockMarker.visible = false;
scene.add(lockMarker);

function updateLockOn(dt) {
  // A locked foe of the horde fell: retarget the nearest one close by, or let go
  if (lockedOn && lockFoe && !foeLive(lockFoe)) {
    const p = player.position;
    let next = null, nd = RETARGET_RANGE;
    for (const m of horde?.list || []) {
      if (!foeLive(m)) continue;
      const d = Math.hypot(m.pos.x - p.x, m.pos.z - p.z);
      if (d < nd) { nd = d; next = m; }
    }
    lockFoe = next;
    if (!next) lockedOn = false;
  }
  if (lockedOn && !lockFoe && (!boss.alive || bossAway || ended || boss.pos.distanceTo(player.position) > 40)) lockedOn = false;
  if (lockedOn && lockFoe && (ended || !bossAway || lockFoe.pos.distanceTo(player.position) > LOCK_RANGE + 8)) { lockedOn = false; lockFoe = null; }
  if (!lockedOn) lockFoe = null;
  lockMarker.visible = lockedOn;
  lookLocked = lockedOn && running && !ended;
  if (!lockedOn) return;
  const lt = lockTarget();
  if (!lt) return;
  lockMarker.position.set(lt.pos.x, lt.pos.y + (lt.foe ? lt.h + 0.5 : 3.2), lt.pos.z);
  lockMarker.scale.setScalar((lt.foe ? 0.8 : 1) * (1 + Math.sin(gameTime * 6) * 0.15));
  if (!player.active) return;
  // Steer the camera so the target stays centered
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  const tx = lt.pos.x - camera.position.x;
  const tz = lt.pos.z - camera.position.z;
  const fl = Math.hypot(f.x, f.z) || 1;
  const fx = f.x / fl;
  const fz = f.z / fl;
  const yawErr = Math.atan2(fx * tz - fz * tx, fx * tx + fz * tz);
  const ty = (lt.foe ? lt.pos.y + lt.h * 0.5 : boss.pos.y + 2) - camera.position.y;
  const wantPitch = THREE.MathUtils.clamp(Math.atan2(ty, Math.hypot(tx, tz)) - 0.12, -0.35, 0.15);
  const pitchErr = wantPitch - Math.asin(THREE.MathUtils.clamp(f.y, -1, 1));
  const k = 1 - Math.exp(-10 * dt);
  player.look((yawErr * k) / 0.0025, (-pitchErr * k * 0.5) / 0.0025);
}

// The library camera collides with every body, including the boss. Recast against scenery only so
// a boss passing behind the player cannot push the camera inside their head. Keep the library's
// mouse pitch/yaw and wheel zoom; its source stays unchanged.
const cameraTarget = new THREE.Vector3();
const cameraBack = new THREE.Vector3();
const cameraEye = new THREE.Vector3();
const cameraRay = { exclude: [player.body, warden.body, boss.body] };
let wheelCycleAt = 0;
renderer.domElement.addEventListener('wheel', e => {
  if (!player.active) return;
  if (lockedOn && lockFoe) { // locked onto the horde: the wheel switches targets instead of zooming
    if (performance.now() - wheelCycleAt > 140 && Math.abs(e.deltaY) > 1) { wheelCycleAt = performance.now(); cycleFoe(e.deltaY > 0 ? 1 : -1); }
    return;
  }
  const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? renderer.domElement.clientHeight || 720 : 1);
  combatCameraDistance = THREE.MathUtils.clamp(combatCameraDistance * Math.exp(THREE.MathUtils.clamp(pixels * 0.001, -1, 1)), 2, 14);
}, { passive: true });
function updateCombatCamera() {
  if (!running) return;
  cameraTarget.copy(player.root.position);
  cameraTarget.y += cls.height * 0.3;
  camera.getWorldDirection(cameraBack).negate();
  cameraEye.copy(cameraTarget).addScaledVector(cameraBack, combatCameraDistance);
  const hit = world.castSegment(cameraTarget, cameraEye, cameraRay);
  if (hit) cameraEye.copy(cameraTarget).addScaledVector(cameraBack, Math.max(0.3, hit.distance - 0.25));
  camera.position.copy(cameraEye);
  camera.lookAt(cameraTarget);
  camera.updateMatrixWorld();
}

function tryHeal() {
  if (!running || ended || !player.active || hitstop > 0 || hurtT > 0 || flasks <= 0 || healT > 0 || dodgeT > 0 || attack) return false;
  flasks--;
  fight.flasks++;
  ach.flask();
  healT = 1.1;
  healed = false;
  player.setMoveSpeed(1.5, 1.5);
  playAction('Consume', 1, 1.1);
  sfx('flask', { vol: 0.8, jitter: 0.02, reverb: 0.2 });
  return true;
}

let lastEvadeFx = -1;
function hurtPlayer(rawDmg, from) {
  if (ended) return;
  // Knight's Bulwark: the guard takes the blow, and the block readies his riposte
  if (guardT > 0) {
    const pp = player.position;
    spawnSparks(new THREE.Vector3(pp.x, pp.y + 1.2, pp.z), 16);
    spells.hit('blade', new THREE.Vector3(pp.x, pp.y + 1.2, pp.z), camera, { color: 0xd8e4ff });
    sfx(KIT.hit, { vol: 0.9, rate: 0.7 });
    staminaPool.spend?.(Math.min(staminaPool.value, 10));
    if (cls.counter) counterT = cls.counter.window;
    showBanner('Blocked');
    hitstop = Math.max(hitstop, 0.05);
    return false;
  }
  // Samurai's Iai Counter: struck in the stance, he turns the blow aside and cuts back at once
  if (iaiT > 0) { iaiCounter(); return false; }
  if (kitParry.t > 0 && kitParry.ab) { kitRiposte(); return false; } // a kit's counter stance (Stone Guard, Substitution...)
  if (deflectT > 0) {
    // Deflected: a blow from afar (a projectile, a wave) flies back into him; up close it is turned aside
    const far = Math.hypot(from.x - boss.pos.x, from.z - boss.pos.z) > 3;
    if (far && boss.alive) applyBossDamage(rawDmg * 1.2, 8, 'light', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.6, boss.pos.z), false);
    const pp = player.position;
    spawnSparks(new THREE.Vector3(pp.x, pp.y + 1.2, pp.z), 14);
    spells.hit('blade', new THREE.Vector3(pp.x, pp.y + 1.2, pp.z), camera);
    sfx(KIT.deflect, { vol: 0.9 });
    showBanner(far ? 'Deflected' : 'Turned Aside');
    return false;
  }
  if (iframes > 0) {
    if (dodgeT > 0 && !dodgeRewarded) {
      dodgeRewarded = true;
      ach.evade(true, !bossAway);
      if (cls.counter) {
        counterT = cls.counter.window;
        const pp = player.position;
        emitGlitter(new THREE.Vector3(pp.x, pp.y + 1.2, pp.z), [0xd8e4ff, 0xffffff, 0x8ab0ff], 14, 2);
      }
      earnUltimate('evade');
    }
    // Hit landed inside the roll's i-frames: show a small "evaded" glint so the timing reads clearly
    if (dodgeT > 0 && gameTime - lastEvadeFx > 0.25) {
      lastEvadeFx = gameTime;
      const p = player.position;
      spawnSparks(new THREE.Vector3(p.x, p.y + 1 * hs, p.z), 6);
    }
    return false;
  }
  if (flow > 0) flow = 0; // Samurai: a hit taken breaks Flow
  let dmg = rawDmg * (1 - (cls.armor || 0));
  if (buff.aegis > 0) dmg *= 0.5;   // Knight: holy aegis
  if (buff.stone > 0) dmg *= 0.4;   // Golem: rune-hardened skin
  if (buff.form > 0 && ULT?.dr) dmg *= 1 - ULT.dr; // Riftborn shrugs off a share of every blow
  dmg = kitShield(dmg);
  const lost = Math.min(hp, dmg);
  hp = Math.max(0, hp - dmg);
  if (lost > 0) ach.hurt(hp, MAX_HP);
  fight.hits++;
  if (boss.phase === 2) fight.hitsP2++;
  earnUltimate('hurt', lost);
  if (hp <= 0 && cls.revive && !revived) {
    // Revenant: bones reassemble once
    revived = true;
    hp = MAX_HP * 0.4;
    iframes = 2;
    attack = null;
    releaseAttackClip();
    actionBuffer.clear();
    hurtT = healT = dodgeT = hitstop = 0;
    player.setMoveSpeed(SPEED, RUN);
    shakeAmt = Math.max(shakeAmt, 0.8);
    showBanner('Bones Reassemble');
    sfx('necro_heavy', { vol: 1, rate: 0.85 });
    spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), 30);
    return true;
  }
  hurtFlash = 1;
  shakeAmt = Math.max(shakeAmt, 0.6);
  sfx(hp <= 0 ? 'die' : 'hurt', { vol: hp <= 0 ? 1 : 0.85, reverb: hp <= 0 ? 0.6 : 0.25 });
  // Channelling the Ghoul's siphon: blows hurt but cannot stagger her out of it
  if (buff.siphon > 0 && hp > 0) { iframes = 0.35; return true; }
  // The Golem's boulder charge rolls on through a blow (it used to be knocked out of the ball half-formed)
  if (attack?.rollDir && !attack.rollDone && hp > 0) { iframes = 0.35; return true; }
  const p = player.position;
  const away = new THREE.Vector3(p.x - from.x, 0, p.z - from.z).normalize().multiplyScalar(9);
  player.setVelocity([away.x, 3, away.z]);
  iframes = 0.5;
  attack = null;
  releaseAttackClip();
  actionBuffer.clear();
  hurtT = hp > 0 ? 0.28 : 0;
  if (hp <= 0) playClip('Death01');
  else playAction('Hit_Chest', 1, hurtT);
  healT = 0;
  player.setMoveSpeed(0, 0);
  spawnSparks(new THREE.Vector3(p.x, p.y + 1.2, p.z), 10);
  if (hp <= 0) { ach.died(gameTime, flasks, maxFlasks()); endGame(false); }
  return true;
}
// Chip damage with no knockdown (Morgrath's burning ground, Ymir's breath). A roll's i-frames pass it.
function chipPlayer(rawDmg) {
  if (ended || iframes > 0 || deflectT > 0 || hp <= 0) return false;
  let dmg = rawDmg * (1 - (cls.armor || 0));
  if (buff.aegis > 0) dmg *= 0.5;
  if (buff.stone > 0) dmg *= 0.4;
  if (buff.form > 0 && ULT?.dr) dmg *= 1 - ULT.dr;
  dmg = kitShield(dmg);
  if (dmg >= hp) return hurtPlayer(rawDmg, player.position); // the killing tick is a real blow
  hp -= dmg;
  if (dmg > 0) ach.hurt(hp, MAX_HP);
  hurtFlash = Math.max(hurtFlash, 0.35);
  return true;
}
// Ymir's Chill: stacks from his ice, each slowing the fighter; they thaw one at a time
const CHILL_MAX = 3, CHILL_SLOW = 0.14, CHILL_THAW = 2.6;
let chill = 0, chillT = 0;
function addChill(n) {
  if (ended) return;
  const before = chill;
  chill = Math.min(CHILL_MAX, chill + n);
  chillT = CHILL_THAW;
  if (chill > before) {
    const p = player.position;
    emitGlitter(new THREE.Vector3(p.x, p.y + 1, p.z), [0xbfefff, 0x6fd8ff, 0xffffff], 10, 1.4);
    if (chill === CHILL_MAX && before < CHILL_MAX) showBanner('Frozen to the Bone');
  }
}
// Vorhal's crook drags the fighter to his feet over a quarter second
let pullT = 0;
const gravDrift = { x: 0, z: 0 };
const pullFrom = new THREE.Vector3(), pullTo = new THREE.Vector3();
// Ossian's darkness (seconds left; a struck lamp ends it) and his flare's blindness (seconds left)
let darkT = 0, blindT = 0;
function relightNear(p, reach) {
  if (!(darkT > 0) || !arena.lamps) return false;
  const lamp = arena.lamps.find(l => Math.hypot(l.x - p.x, l.z - p.z) < reach);
  if (!lamp) return false;
  darkT = 0;
  arena.setDarkness?.(0);
  groundRing(new THREE.Vector3(lamp.x, 0, lamp.z), 3, 0xffc870, 0.6);
  emitGlitter(lamp.head.clone(), [0xffe0a0, 0xffc870, 0xffffff], 30, 2.5);
  showBanner('The Lamps Burn Again');
  sfx(boss.def.sfx?.relight || 'crit', { at: lamp.head, vol: 0.9 });
  return true;
}

let bannerTimer;
function showBanner(text) {
  const b = $('banner');
  b.textContent = text;
  b.style.opacity = 1;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => {
    b.style.opacity = 0;
  }, 2200);
}

let endTimer;
function endGame(won) {
  if (ended) return;
  ended = true;
  actionBuffer.clear();
  hitstop = 0;
  clearTimeout(endTimer);
  if (won) setTimeout(() => sfx('victory', { vol: 0.9, jitter: 0, reverb: 0.6 }), 2600);
  ach.runEnded(won, wavesMode ? 'waves' : gauntlet && !endless ? 'gauntlet' : 'fight');
  // Record the attempt once, save, and fill in the results card while the death/victory beat plays
  let report = null;
  try {
    if (wavesMode) {
      report = Prog.recordWaves(profile, { fighter: CLASS_KEY, won, time: gameTime - gauntletT0, cleared: won ? 20 : wave - 1 }).report;
      saveNow();
      renderResults(report);
      throw null;
    }
    if (endless) {
      report = Prog.recordEndless(profile, { fighter: CLASS_KEY, felled: gStage, time: gameTime - gauntletT0 }).report;
      if (report) report.boons = Prog.BOONS.filter(b => boon(b.id)).map(b => ({ ...b, n: boon(b.id) }));
      saveNow();
      renderResults(report);
      throw null;
    }
    if (gauntlet) {
      report = Prog.recordGauntlet(profile, { fighter: CLASS_KEY, won, time: gameTime - gauntletT0, felled: gStage + (won ? 1 : 0) }).report;
      saveNow();
      renderResults(report);
      throw null; // recorded: skip the single-fight path below
    }
    if (trialRun) {
      report = Prog.recordTrial(profile, todayTrial, { fighter: CLASS_KEY, won, time: gameTime - fight.t0, dealt: 1 - boss.hp / boss.maxHp }).report;
      saveNow();
      renderResults(report);
      throw null;
    }
    report = Prog.recordFight(profile, {
      fighter: CLASS_KEY, boss: boss.def.key, depth, won,
      time: gameTime - fight.t0, dmgFrac: 1 - boss.hp / boss.maxHp,
      hits: fight.hits, hitsAfterEnrage: fight.hitsP2, flasks: fight.flasks, ult: fight.ult,
    }).report;
    saveNow();
    renderResults(report);
  } catch (e) { if (e) console.warn('progress not recorded', e); }
  endTimer = setTimeout(() => {
    player.pause();
    if (document.pointerLockElement) document.exitPointerLock();
    $(won ? 'won' : 'died').classList.remove('hidden');
    // The mastery bar fills once the card is on screen
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = document.querySelector(`#${won ? 'won' : 'died'} .r-bar > i`);
      if (bar) bar.style.width = bar.dataset.to + '%';
    }));
  }, won ? 4000 : 1800);
}

// The results card: time or damage, mastery gained, what unlocked, the vow board and one next goal
function renderResults(r) {
  const box = document.querySelector(`#${r.won ? 'won' : 'died'} .result`);
  if (!box) return;
  const b = r.gauntlet || r.trial || r.endless || r.waves ? null : profile.bosses[r.boss];
  const esc = t => String(t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const dlabel = r.depth ? `Depth ${Prog.ROMAN[r.depth]} · ${Prog.DEPTHS[r.depth].name}` : '';
  const head = r.waves
    ? `<div class="r-head"><span>${r.won ? `Dawn · ${Prog.formatTime(r.time)}${r.bestTime ? ' <b class="r-new">New best</b>' : ''}` : `Fell on wave ${r.cleared + 1} of 20${r.bestReach ? ' <b class="r-new">Furthest yet</b>' : ''}`}</span><span>The Long Night</span></div>`
    : r.endless
    ? `<div class="r-head"><span>Felled ${r.felled} ${r.felled === 1 ? 'foe' : 'foes'}${r.bestReach ? ' <b class="r-new">Deepest yet</b>' : r.bestFighterReach ? ` <b class="r-new">Deepest for the ${esc(cls.name)}</b>` : ''}</span><span>Endless Descent · ${Prog.formatTime(r.time)}</span></div>`
    : r.trial
    ? `<div class="r-head"><span>${r.won ? `Time ${Prog.formatTime(r.time)}${r.bestTime ? ' <b class="r-new">New best</b>' : ''}` : `Dealt ${Math.round((r.dealt || 0) * 100)}% of his health`}</span><span>Daily Trial · ${todayTrial.mutators.map(m => m.name).join(' + ')}</span></div>`
    : r.gauntlet
    ? `<div class="r-head"><span>${r.won ? `Time ${Prog.formatTime(r.time)}${r.bestTime ? ' <b class="r-new">New best</b>' : ''}` : `Felled ${r.felled} of ${Prog.GAUNTLET_ORDER.length}${r.bestReach ? ' <b class="r-new">Furthest yet</b>' : ''}`}</span><span>The Gauntlet</span></div>`
    : r.won
    ? `<div class="r-head"><span>Time ${Prog.formatTime(r.time)}${r.bestTime ? ' <b class="r-new">New best</b>' : ''}</span><span>${dlabel}</span></div>`
    : `<div class="r-head"><span>Dealt ${Math.round(r.dmgFrac * 100)}% of his health${r.bestDmg ? ' <b class="r-new">Closest yet</b>' : ''}</span><span>${dlabel}</span></div>`;
  const up = r.rankAfter > r.rankBefore;
  const from = up ? 0 : Prog.rankProgress(r.xpBefore) * 100;
  const to = Prog.rankProgress(r.xpAfter) * 100;
  const mastery = `<div class="r-mastery">${esc(cls.name)} · Rank ${Prog.ROMAN[r.rankAfter]} ${Prog.RANKS[r.rankAfter].title}`
    + `${r.xp ? ` <b class="r-new">+${r.xp} XP</b>` : ` <span style="color:#6a76b8">${r.trial ? (r.won ? '(XP is for the first clear of the day)' : '(clear the trial to earn XP)') : r.endless ? '(fell a foe to earn XP)' : r.waves ? '(clear a wave to earn XP)' : '(no XP: deal 10% to earn some)'}</span>`}`
    + `<div class="r-bar"><i style="width:${from.toFixed(1)}%" data-to="${to.toFixed(1)}"></i></div>`
    + `${up ? `<div class="r-up">Rank up: ${Prog.RANKS[r.rankAfter].title}</div>` : ''}</div>`;
  const gains = [];
  if (r.firstWin) gains.push(`First victory over ${Prog.BOSS_SHORT[r.boss]} with the ${esc(cls.name)}`);
  if (r.newDepth) gains.push(`Depth ${Prog.ROMAN[r.newDepth]} unlocked: ${Prog.DEPTHS[r.newDepth].name}`);
  for (const v of r.newVows) gains.push(`Vow kept: ${v.name}`);
  const vestBadges = r.newVestments.map(v => {
    const perks = vestmentPerks(v.id);
    const sw = Prog.vestmentSwatch(v) + (Prog.vestmentRim(v) ? `;box-shadow:0 0 0 2px #0a0a24,0 0 8px ${Prog.vestmentRim(v)}` : '');
    return `<div class="r-vest"><i style="background:${sw}"></i><b>${esc(v.name)}</b> vestment earned${perks ? `<small>with ${esc(perks)}</small>` : ''}</div>`;
  }).join('');
  const fresh = new Set(r.newVows.map(v => v.id));
  const vows = r.waves
    ? WAVE_BOSSES.map((k, i) => `<span class="${r.cleared >= (i + 1) * 5 ? 'done' : ''}">${r.cleared >= (i + 1) * 5 ? '✦' : '✧'} ${i * 5 + 1}–${i * 5 + 5} · ${Prog.BOSS_SHORT[k]}</span>`).join('')
    : r.endless
    ? (r.boons.length ? r.boons.map(x => `<span class="done" title="${esc(x.desc)}">✦ ${x.name}${x.n > 1 ? ` ×${x.n}` : ''}</span>`).join('') : '<span>No boons taken</span>')
    : r.trial
    ? todayTrial.mutators.map(m => `<span class="done" title="${esc(m.desc)}">✦ ${m.name}</span>`).join('') + `<span class="${r.streak ? 'fresh' : ''}">Streak ${r.streak}</span>`
    : r.gauntlet ? Prog.GAUNTLET_ORDER.map((k, i) => `<span class="${i < r.felled ? 'done' : ''}">${i < r.felled ? '✦' : '✧'} ${Prog.BOSS_SHORT[k]}</span>`).join('') : Prog.VOWS.map(v => `<span class="${fresh.has(v.id) ? 'fresh' : b.vows[v.id] ? 'done' : ''}" title="${esc(v.desc)}">${b.vows[v.id] ? '✦' : '✧'} ${v.name}</span>`).join('');
  box.innerHTML = head + mastery
    + (gains.length ? `<div class="r-gain">${gains.map(g => `<div>${esc(g)}</div>`).join('')}</div>` : '')
    + vestBadges
    + `<div class="r-vows">${vows}</div>`
    + `<div class="r-next">Next: ${esc(r.next)}</div>`;
  const descend = $('descend-btn');
  const canDescend = !r.gauntlet && !r.trial && !r.endless && !r.waves && r.won && depth < Prog.MAX_DEPTH && depth + 1 <= Prog.maxDepthFor(profile, r.boss);
  descend.classList.toggle('hidden', !canDescend);
  if (canDescend) descend.textContent = `Descend · Depth ${Prog.ROMAN[depth + 1]}`;
}

function resetGame() {
  clearTimeout(endTimer);
  spells.clear();
  if (endless) {
    // A new descent: a fresh random first foe, no boons, back to the surface
    for (const k in BOON) delete BOON[k];
    applyBoons();
    // (a foe that is already loaded, so the retry is instant)
    const ready = Object.keys(liveFoes).filter(k => k !== boss.def.key);
    gauntletOrder.length = 0;
    gauntletOrder.push(ready.length ? ready[Math.floor(Math.random() * ready.length)] : boss.def.key);
    gStage = -1;
    depth = 0;
  }
  if (gauntlet) {
    clearTimeout(gauntletTimer);
    $('fade').classList.remove('on');
    gauntletSwap(0);
    gauntletT0 = gameTime;
  }
  audio.stopAll();
  rollReadyAt = 0;
  momentum = 0; stormT = 4;
  chill = 0;
  pullT = 0;
  darkT = 0; blindT = 0;
  arena.setDarkness?.(0);
  SPEED = BASE_SPEED;
  RUN = SPEED * SPRINT;
  counterT = 0; flow = 0; flowT = 0; castCount = 0;
  hp = MAX_HP;
  staminaPool.reset();
  flasks = maxFlasks();
  Object.assign(fight, { t0: gameTime, hits: 0, hitsP2: 0, flasks: 0, ult: false });
  ach.startRun(gameTime);
  revived = false;
  projectiles.forEach(retireProjectile);
  projectiles.length = 0;
  minions.forEach(retireMinion);
  minions = [];
  sparkN = glitterN = 0;
  attack = null;
  actionBuffer.clear();
  hurtT = hitstop = hurtFlash = shakeAmt = staminaFailT = 0;
  dodgeT = 0;
  healT = 0;
  iframes = 0;
  airJumpUsed = false;
  floatT = floatFx = spaceHeldT = ballHitCd = ballFormK = ballSpin = 0;
  ballForm = false;
  ballExhausted = false;
  dodgeRewarded = false;
  lockedOn = false;
  lightChain = 0;
  for (const n of novas) fxDone(n.ring);
  novas.length = 0;
  for (const k in keys) delete keys[k];
  ended = false;
  resetUlt();
  boss.reset();
  if (endless) applyDepth();
  if (wavesMode) { wave = 1; startWave(); }
  releaseAttackClip();
  actionAnim = null;
  player.stopAnimation(); // get up off the floor
  player.teleport(SPAWN);
  player.setMoveSpeed(SPEED, RUN);
}

// ---------- The Gauntlet: carry on to the next foe ----------
// Put boss `i` of the running order in the arena (its own arena, sounds and name), at full health
function gauntletSwap(i) {
  const next = liveFoes[gauntletOrder[i]] || boss;
  if (gStage === i && boss === next) return;
  gStage = i;
  const old = boss;
  boss.reset(); // clears its lingering runes, ice and shots
  boss.setActive(false);
  boss = next;
  if (old !== boss) parkFoe(old);
  boss.root.userData.inactiveBoss = false;
  boss.setDepth(Prog.DEPTHS[0]);
  boss.setActive(true);
  boss.reset();
  setBossMusic();
  queueNextFoe();
  boss.pose.rotation.x = 0;
  for (const m of boss.mats) m.emissiveIntensity = 0;
  arena.dispose();
  arena = buildArena(scene, world, renderer, boss.def.arena, skyTex);
  audio.load(bossSfx(boss.def));
  audio.setRoom(boss.def?.sfx?.room ?? 0.22);
  $('boss-name').textContent = stageTag() + boss.def.name;
}
// A foe whose turn is over gives back his graphics memory (three.js uploads it again if he ever returns)
function parkFoe(b) {
  b.root.userData.inactiveBoss = true;
  const seen = new Set();
  b.root.traverse(o => {
    if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
    for (const m of [].concat(o.material || [])) for (const slot of TEXTURE_SLOTS) if (m[slot] && !seen.has(m[slot])) { seen.add(m[slot]); m[slot].dispose(); }
  });
}
// The next foe of a run loads quietly while this one is fought, so the change of foe has nothing left to wait for
// Every foe has his own theme (assets/audio/music/<key>.m4a, looped); a run changes track with the foe
let musicKey = null;
function setBossMusic() {
  const k = boss.def.key;
  if (k === musicKey) return;
  const playing = musicKey !== null && !music.paused;
  musicKey = k;
  music.src = `assets/audio/music/${k}.m4a`;
  music.load();
  if (playing) music.play().catch(() => {});
}
function queueNextFoe() {
  if (!gauntletOrder) return;
  if (endless && gauntletOrder.length <= gStage + 1) gauntletOrder.push(Prog.endlessNext(gauntletOrder[gStage] ?? boss.def.key));
  const k = gauntletOrder[gStage + 1];
  if (k) setTimeout(() => foe(k), 1800);
}
let gauntletTimer = 0;
function gauntletNext() {
  clearTimeout(gauntletTimer);
  // Let the death land, then fade to black and bring on the next foe
  gauntletTimer = setTimeout(() => {
    if (ended) return;
    $('fade').classList.add('on');
    gauntletTimer = setTimeout(() => {
      if (ended) return;
      if (endless) chooseBoon(nextFoe);
      else nextFoe();
    }, 750);
  }, 3600);
}
async function nextFoe() {
  if (ended) return;
  await foe(gauntletOrder[gStage + 1]); // normally already here (queueNextFoe)
  if (ended) return;
  gauntletSwap(gStage + 1);
  if (endless) { depth = Prog.endlessDepth(gStage + 1); applyDepth(); }
  if (wavesMode) { wave = gStage * 5 + 1; startWave(); }
  ach.startFight(gameTime);
  hp = boon('mend') ? MAX_HP : Math.min(MAX_HP, hp + MAX_HP * 0.5); // wounds only half close
  flasks = maxFlasks();
  revived = false;
  projectiles.forEach(retireProjectile);
  projectiles.length = 0;
  attack = null;
  releaseAttackClip();
  actionBuffer.clear();
  player.teleport(SPAWN);
  lockedOn = false;
  $('fade').classList.remove('on');
  startIntro();
  setTimeout(() => { if (running && !ended && !bossAway) audio.say(boss.def?.sfx?.voice.intro); }, 1100);
}

// ---------- The Long Night: waves ----------
// Wave 5 of each act is the boss; the others are hordes while he waits out of the arena
function startWave() {
  const inAct = (wave - 1) % 5 + 1;
  waveClearT = 0;
  if (inAct === 5) {
    bossAway = false;
    horde.clear();
    boss.reset();
    boss.setActive(true);
    boss.root.userData.inactiveBoss = false;
    $('boss-name').textContent = stageTag() + boss.def.name;
    setTimeout(() => { if (running && !ended && !bossAway) audio.say(boss.def?.sfx?.voice.intro); }, 1100);
    return;
  }
  bossAway = true;
  boss.setActive(false);
  boss.pos.set(0, 0, -400); // out of reach: blows and spells find only the horde
  lockedOn = false;
  horde.begin(waveRoster(gStage, inAct), boss.def.color);
  $('boss-name').textContent = `Wave ${wave} / 20 · The Risen`;
}
function updateWaves(dt) {
  if (!bossAway || ended) return;
  horde.update(dt, bossCtx);
  if (horde.remaining > 0) return;
  if (!waveClearT) {
    waveClearT = 3.2;
    ach.waveCleared();
    showBanner((wave % 5) === 4 ? `Wave ${wave} Cleared · ${boss.def.short} Comes` : `Wave ${wave} Cleared`);
    sfx('ultready', { vol: 0.5, jitter: 0, reverb: 0.5 });
    return;
  }
  waveClearT -= dt;
  if (waveClearT <= 0) {
    wave++;
    startWave();
    startIntro();
  }
}
function hitHordeAt(p, r, dmg) { return horde && bossAway ? horde.hitAt(p, r, dmg) : null; }

// ---------- Endless Descent: a boon between rounds ----------
let choosingBoon = false;
function applyBoons() {
  staminaPool.regenMul = (MUT.has('frail') ? 0.65 : 1) * (1 + 0.25 * boon('wind'));
}
function chooseBoon(done) {
  const picks = Prog.rollBoons(BOON);
  if (!picks.length) { done(); return; }
  choosingBoon = true;
  clearCombatInput();
  player.pause();
  if (document.pointerLockElement) document.exitPointerLock();
  const nextDepth = Prog.endlessDepth(gStage + 2);
  $('boons-sub').textContent = `Round ${gStage + 1} survived · next: ${Prog.BOSS_SHORT[gauntletOrder[gStage + 1]]}${nextDepth ? `, Depth ${Prog.ROMAN[nextDepth]}` : ''}`;
  const list = $('boon-list');
  list.innerHTML = '';
  picks.forEach((b, i) => {
    const el = document.createElement('button');
    el.innerHTML = `<b>${b.name}</b><small>${b.desc}</small><i>${boon(b.id) ? `taken ${boon(b.id)} of ${b.max}` : b.max > 1 ? `up to ${b.max}×` : 'once'} · ${i + 1}</i>`;
    el.onclick = () => pick(b);
    list.appendChild(el);
  });
  const onKey = e => {
    const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
    if (n !== undefined && picks[n]) { e.preventDefault(); e.stopImmediatePropagation(); pick(picks[n]); }
  };
  window.addEventListener('keydown', onKey, true);
  $('boons').classList.remove('hidden');
  function pick(b) {
    if (!choosingBoon) return;
    choosingBoon = false;
    window.removeEventListener('keydown', onKey, true);
    BOON[b.id] = boon(b.id) + 1;
    applyBoons();
    $('boons').classList.add('hidden');
    sfx('ultready', { vol: 0.5, jitter: 0, reverb: 0.5 });
    toast(`${b.name} · ${b.desc}`, 2200);
    done();
    player.start();
  }
}

// ---------- Air abilities (Samurai double jump, Fairy float) ----------
let airJumpUsed = false;
let floatT = 0;
let floatFx = 0;
let wasGrounded = true;
function updateAirAbilities(dt) {
  if (wasGrounded && !player.grounded && player.velocity.y > 1 && running && !ended) ach.jumped();
  wasGrounded = player.grounded;
  if (player.grounded) {
    airJumpUsed = false;
    floatT = 0;
    return;
  }
  // Fairy: holding Space while airborne keeps her drifting gently upward for a short while
  if (cls.float && keys.Space && floatT < cls.float.time && !ended && dodgeT <= 0 && spendStamina(8 * dt)) {
    floatT += dt;
    const v = player.velocity;
    if (v.y < cls.float.lift) player.setVelocity([v.x, cls.float.lift, v.z]);
    floatFx -= dt;
    if (floatFx <= 0) {
      floatFx = 0.08;
      spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 0.9 * hs, player.position.z), 2);
    }
  }
}

// ---------- Ultimates (F) ----------
const ULT = cls.ult || null;

// ---------- Class sounds ----------
// light / heavy: the swing or cast; hit: what landing a blow on the boss sounds like; ult: the ultimate
const CLASS_KEY = Object.keys(CLASSES).find(k => CLASSES[k] === cls);
const KIT = {
  knight: { light: 'knight_light', heavy: 'knight_heavy', hit: 'knight_hit', ult: 'knight_ult', strike: 'knight_pillar' },
  samurai: { light: 'sam_light', heavy: 'sam_heavy', hit: 'sam_hit', ult: 'sam_ult', strike: 'sam_cut' },
  mage: { light: 'mage_light', heavy: 'mage_heavy', hit: 'mage_impact', ult: 'mage_ult', strike: 'meteor' },
  necromancer: { light: 'necro_light', heavy: 'necro_heavy', hit: 'necro_impact', ult: 'necro_ult', strike: 'necro_impact' },
  golem: { light: 'golem_light', heavy: 'golem_roll', hit: 'golem_hit', ult: 'golem_ult', strike: 'golem_ult' },
  fairy: { light: 'fairy_light', heavy: 'fairy_heavy', hit: 'fairy_impact', ult: 'fairy_ult', strike: 'fairy_impact' },
  shade: { light: 'ghoul_light', heavy: 'shade_heavy', hit: 'ghoul_hit', ult: 'ghoul_ult', strike: 'ghoul_hit' }, // the Ghoul
  riftblade: { light: 'rift_swing', heavy: 'rift_lunge', hit: 'rift_hit', ult: 'rift_ult', strike: 'rift_hit', wave: 'rift_wave', step: 'rift_step' },
  shinobi: { light: 'shin_throw', heavy: 'shin_fan', hit: 'shin_hit', ult: 'shin_ult', strike: 'shin_dash', deflect: 'shin_deflect', dash: 'shin_dash' },
  werewolf: { light: 'wolf_light', heavy: 'wolf_heavy', hit: 'wolf_hit', ult: 'wolf_howl', transform: 'wolf_transform' },
  plague: { light: 'pl_swing', heavy: 'pl_swing', hit: 'pl_hit', ult: 'pl_purge', strike: 'pl_purge' },
}[CLASS_KEY] || {};
const bossSfx = def => def.sfx ? [...Object.values(def.sfx.start), ...Object.values(def.sfx.whoosh || {}), ...Object.values(def.sfx.impact),
  ...Object.values(def.sfx.voice), ...Object.values(def.sfx.time || {}), def.sfx.beam, def.sfx.rune, def.sfx.stagger, def.sfx.death, def.sfx.phase, def.sfx.parry, def.sfx.echo, def.sfx.raise, def.sfx.toll, def.sfx.burst, def.sfx.snuff, def.sfx.flare, def.sfx.relight].filter(Boolean) : [];
audio.load([...SHARED_SFX, ...Object.values(KIT), ...bossSfx(boss.def)]);
audio.setRoom(boss.def?.sfx?.room ?? 0.22);
// The swing or cast of an attack, timed with the motion (see updatePlayer)
function attackSound(a) {
  const heavy = a.kind === 'heavy';
  sfx(KIT[a.kind], { vol: heavy ? 0.9 : 0.6, rate: heavy ? 0.95 : 1, reverb: 0.3,
    maxDur: a.roll ? a.dur : a.summon ? 1.4 : heavy ? 1.6 : 0.9 });
}

const bladeEdge = swordInHand && cls.twoHanded?.edge ? edgeLeads(player.visual, swordPivot, sword, Object.values(heroClips)) : null;

// ---------- Werewolf: the Blood Moon form ----------
// The beast plays the werewolf's own animation set: the same source clips, retargeted onto its skeleton the
// same way (hunched idle, sprint, claw rakes, pounce, howl), under the same names. A follower then keeps
// its playheads and blend weights on the werewolf's, so hitstop, attack retiming and crossfades match.
const beastForm = await (async () => {
  const form = ULT?.form;
  if (!form || !heroGltf || !heroModel) return null;
  const gltf = await loadModel(form.model);
  if (!gltf) return null;
  const body = gltf.scene;
  const roar = form.own ? null : makeBeastRoar(body); // from its clean bind pose, before anything animates it
  let clips = [];
  try {
    if (form.own && form.clips) {
      // The form's own clips, made on its rig: played as authored (no retarget), under the hero's role names
      const src = await loadModel(form.clips.src);
      const map = form.clips.map;
      const jobs = [];
      for (const c0 of src?.animations || []) {
        const v = map[c0.name]; if (!v) continue;
        if (Array.isArray(v) && Array.isArray(v[0])) pinHipsXZ(c0); // a combo: pinned whole, before it is cut (as hers)
        for (const sp of (Array.isArray(v) && Array.isArray(v[0]) ? v : [v])) jobs.push([c0, sp]);
      }
      for (const [c0, spec] of jobs) {
        const [name, from, to] = [].concat(spec);
        const c = from !== undefined ? THREE.AnimationUtils.subclip(c0, name, Math.round(from * 30), Math.round(to * 30), 30) : c0.clone();
        c.name = name;
        if (cls.extraAnims?.unwindYaw?.includes(name)) unwindYawClip(c, cls.extraAnims.yawKeep ?? 1); // the same tidy-up as hers
        for (const t of c.tracks) { // the physics body owns where she stands; the leap's height comes from its arc
          if (!/hips\.position$/i.test(t.name)) continue;
          const v = t.values;
          for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; if (form.clips.flatHips?.includes(name)) v[i + 1] = v[1]; }
        }
        clips.push(c);
      }
      // Anything she has that the form was not given (jumps, hits, death) is retargeted from her as before
      const have = new Set(clips.map(c => c.name));
      const rest = Object.values(heroClips).filter(c => !have.has(c.name));
      if (rest.length) {
        const srcH = SkeletonUtils.clone(heroGltf.scene);
        srcH.traverse(o => { if (o.isSkinnedMesh) o.skeleton.pose(); });
        const extra = retargetClips(srcH, rest, body, 30) || [];
        const sh = (() => { let h = null; srcH.traverse(o => { if (!h && o.isBone && /hips$/i.test(o.name)) h = o; }); return h; })();
        const fh = (() => { let h = null; body.traverse(o => { if (!h && o.isBone && /hips$/i.test(o.name)) h = o; }); return h; })();
        const rawIdle = (heroClips.Idle || Object.values(heroClips)[0])?.tracks.find(t => /hips\.position$/i.test(t.name))?.values[1];
        const fix = sh && rawIdle ? sh.position.y / rawIdle : 1;
        for (const c of extra) for (const t of c.tracks) {
          if (!/hips\.position$/i.test(t.name)) continue;
          const v = t.values, wrong = fh && Math.abs(v[1] - fh.position.y) > Math.abs(fh.position.y) * 0.5;
          for (let i = 0; i < v.length; i += 3) { v[i] = fh ? fh.position.x : v[0]; v[i + 2] = fh ? fh.position.z : v[2]; if (wrong) v[i + 1] *= fix; }
        }
        clips.push(...extra);
      }
      throw 'own';
    }
    if (form.own) {
      // A form of the hero's own (the Symbiote's Unbound): her clips, native and borrowed, carried over from
      // her rig in its bind pose onto the form's
      const src = SkeletonUtils.clone(heroGltf.scene);
      src.traverse(o => { if (o.isSkinnedMesh) o.skeleton.pose(); });
      clips = retargetClips(src, Object.values(heroClips), body, 30) || [];
      // Hip height: the retarget scales it by the form's bind height over hers, but her posed clone reports
      // its bind in metres while her clip values are centimetres. Undo that mismatch against her idle's start.
      const hipOf = r => { let h = null; r.traverse(o => { if (!h && o.isBone && /hips$/i.test(o.name)) h = o; }); return h; };
      const sh = hipOf(src), fh = hipOf(body);
      const rawIdle = (heroClips.Idle || Object.values(heroClips)[0])?.tracks.find(t => /hips\.position$/i.test(t.name))?.values[1];
      const fix = sh && rawIdle ? sh.position.y / rawIdle : 1;
      for (const clip of clips) for (const t of clip.tracks) {
        if (!/hips\.position$/i.test(t.name)) continue;
        const v = t.values;
        const wrong = fh && Math.abs(v[1] - fh.position.y) > Math.abs(fh.position.y) * 0.5;
        for (let i = 0; i < v.length; i += 3) { v[i] = fh ? fh.position.x : v[0]; v[i + 2] = fh ? fh.position.z : v[2]; if (wrong) v[i + 1] *= fix; }
      }
      throw 'own';
    }
    const src = await loadModel(cls.animSource);
    const swap = cls.clipSwap || {};
    const role = Object.fromEntries(Object.entries(swap).map(([r, from]) => [from, r]));
    const wanted = Object.keys(heroClips).map(n => swap[n] || n);
    clips = retargetClips(src.scene, src.animations.filter(c => wanted.includes(c.name)), body, 30) || [];
    for (const clip of clips) if (role[clip.name]) clip.name = role[clip.name];
    clips = clips.filter(c => heroClips[c.name]);
    for (const clip of clips) {
      for (const t of clip.tracks) { // the physics controller owns horizontal movement
        if (!/hips\.position$/i.test(t.name)) continue;
        const v = t.values;
        for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
      }
      if (clip.name === 'Run') dampArmSwing(clip, RUN_ARM);
    }
  } catch (e) {
    if (e !== 'own') { console.warn('Blood Moon form: retarget failed', e); return null; }
  }
  const syncPose = createAnimationFollower(player.mixer, Object.values(heroClips), body, clips, form.prowl?.pace && Object.fromEntries((form.prowl.clips || []).map(n => [n, form.prowl.pace])));
  if (!syncPose) return null;
  const root = fitModel(body, { height: form.height });
  root.name = 'BloodMoonForm';
  // the form's own gait: her run, turned into a low, level prowl (before the blade's drag is solved on top)
  if (form.prowl) for (const c of clips) if (form.prowl.clips.includes(c.name) && !prowlClip(root, c, form.prowl)) console.warn('prowl: skipped', c.name);
  // A form of her own keeps her weapon, transformed: its own (bigger, overgrown) blade in the form's hand
  let formTwoHand = null, formEdge = null;
  if (form.own && form.weapon) {
    const wg = await loadModel(form.weapon);
    if (wg) {
      const blade = fitModel(wg.scene, { height: form.weaponH });
      blade.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
      const pv = new THREE.Group();
      pv.add(blade);
      root.position.copy(heroBasePos);
      const fb = attachWeapon(root, pv, { grip: form.grip, clips, aim: cls.gripAim, snug: form.gripRadius, asIs: cls.bakedGrip });
      if (fb) {
        if (cls.twoHanded) formTwoHand = createTwoHandGrip(root, blade, { at: form.offHand ?? cls.twoHanded.at, grip: offHandGrip(root, form.gripRadius) });
        // the form drags its own, longer blade the same way, solved for its own body
        const fc = form.carry || cls.holdPose?.carry;
        if (formTwoHand && fc) bakeCarry(root, clips, fb, formTwoHand, blade, fc);
        if (cls.twoHanded?.butt) trimButt(blade, form.offHand ?? cls.twoHanded.at, form.weaponH, cls.twoHanded.butt);
        if (cls.twoHanded?.edge) formEdge = edgeLeads(root, pv, blade, clips);
      } else root.remove(pv);
    }
  }
  queueMicrotask(() => vfx.attach(root, Prog.equippedVestment(profile, keyOfClass(cls)).id, form.height, player.visual));
  root.position.copy(heroBasePos);
  root.visible = false;
  player.visual.add(root);
  const mats = [];
  body.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false; // skinned: its bind-pose bounds don't follow the animation
    for (const m of [].concat(o.material)) {
      mats.push(m);
      const img = m.map?.image;
      if (!img || !m.emissive) continue;
      // The red cracks and eyes glow: an emissive mask from the texture's strongly red pixels
      const cv = document.createElement('canvas');
      cv.width = img.width; cv.height = img.height;
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, cv.width, cv.height), d = px.data;
      for (let i = 0; i < d.length; i += 4) {
        // only the bright cracks and eyes, not the dark red fur
        const k = Math.min(1, Math.max(0, (d[i] - Math.max(d[i + 1], d[i + 2]) * 1.8 - 70) / 70));
        d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
      }
      g.putImageData(px, 0, 0);
      const glow = new THREE.CanvasTexture(cv);
      glow.colorSpace = THREE.SRGBColorSpace;
      glow.flipY = m.map.flipY;
      m.emissiveMap = glow;
      m.emissive.setRGB(1, 0.35, 0.25);
      m.emissiveIntensity = 1.2;
      m.needsUpdate = true;
    }
  });
  return { root, syncPose, roar, mats, own: !!form.own, twoHand: formTwoHand, edge: formEdge, k: 0, active: false, roarT: -1, roarW: 0, howlClip: resolveClip(ULT.clip) };
})();

// The transformation roar, authored on the beast's own skeleton (the werewolf's howl clip is made for a
// slim body and folds the beast's arms in front of it). Key poses are built from the bind pose with
// rotations in the model's frame (+Y up, +Z forward, +X the beast's left), so they don't depend on
// each bone's local axes: it bursts out low in a crouch with claws spread, rears up into a roar (chest
// out, head thrown back, arms flung wide, claws up) and holds it trembling, then eases into the
// werewolf's own clips. `apply(t, w)` blends it over whatever the follower has just posed.
const ROAR_TIME = 1.7;
function makeBeastRoar(body) {
  const D = THREE.MathUtils.degToRad;
  const bones = [];
  body.traverse(o => { if (o.isBone) bones.push(o); }); // parents come before children
  const byName = Object.fromEntries(bones.map(b => [b.name, b]));
  const hips = byName.Hips;
  if (!hips || !byName.LeftArm || !byName.RightArm || !byName.Head) return null;
  const rest = bones.map(b => b.quaternion.clone());
  const restHips = hips.position.clone();
  const legLength = byName.LeftUpLeg && byName.LeftFoot
    ? byName.LeftUpLeg.getWorldPosition(new THREE.Vector3()).distanceTo(byName.LeftFoot.getWorldPosition(new THREE.Vector3())) : 1;
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qp = new THREE.Quaternion(), qr = new THREE.Quaternion();
  const bodyQ = body.getWorldQuaternion(new THREE.Quaternion()).invert();
  // A pose: per bone [pitch (+ leans forward), yaw (+ swings toward its left), roll (+ lifts toward its left)]
  // in degrees, mirrored for the right side, plus a hip drop as a share of leg length.
  function build(spec, drop = 0) {
    bones.forEach((b, i) => b.quaternion.copy(rest[i]));
    hips.position.copy(restHips);
    body.updateMatrixWorld(true);
    for (const b of bones) {
      const s = spec[b.name] || spec[b.name.replace(/^Right/, 'Left')] && (([p, y, r]) => [p, -y, -r])(spec[b.name.replace(/^Right/, 'Left')]);
      if (!s) continue;
      const [p, y, r] = s;
      qr.setFromAxisAngle(Z, D(r)).multiply(qa.setFromAxisAngle(Y, D(y))).multiply(qb.setFromAxisAngle(X, D(p)));
      // rotate the bone about its own pivot by qr in the model frame: L' = P⁻¹ · R · P · L
      b.parent.getWorldQuaternion(qp).premultiply(bodyQ);
      b.quaternion.premultiply(qp).premultiply(qr).premultiply(qp.invert());
      b.updateMatrixWorld(true);
    }
    const pose = { q: bones.map(b => b.quaternion.clone()), hips: hips.position.clone() };
    // drop in the model frame, converted into the hips' parent space
    const down = new THREE.Vector3(0, -drop * legLength, 0).applyQuaternion(hips.parent.getWorldQuaternion(qp).premultiply(bodyQ).invert());
    pose.hips.add(down.divide(hips.parent.getWorldScale(new THREE.Vector3())));
    return pose;
  }
  // Crouched burst: knees bent, chest low and forward, head up at the foe, arms low and wide, claws forward
  const crouch = build({
    LeftUpLeg: [-38, 0, 10], LeftLeg: [62, 0, 0], LeftFoot: [-24, 0, 0],
    Spine02: [18, 0, 0], Spine01: [12, 0, 0], Spine: [8, 0, 0], neck: [-14, 0, 0], Head: [-18, 0, 0],
    LeftShoulder: [0, 0, -6], LeftArm: [-20, 8, 22], LeftForeArm: [-50, 0, 0],
  }, 0.17);
  // The roar: tall, chest thrown open, head back to the moon, arms flung wide and up, claws raised
  const howl = build({
    LeftUpLeg: [-10, 0, 9], LeftLeg: [16, 0, 0], LeftFoot: [-6, 0, 0],
    Spine02: [-4, 0, 0], Spine01: [-8, 0, 0], Spine: [-10, 0, 0], neck: [-12, 0, 0], Head: [-24, 0, 0],
    LeftShoulder: [0, 0, 10], LeftArm: [-6, 30, 46], LeftForeArm: [-38, 0, 40],
  }, 0.03);
  bones.forEach((b, i) => b.quaternion.copy(rest[i]));
  hips.position.copy(restHips);
  const ease = x => x * x * (3 - 2 * x);
  const shake = new THREE.Quaternion(), hipsAt = new THREE.Vector3();
  return {
    // t: seconds since the burst; w: how much of the roar shows over the follower's pose
    apply(t, w) {
      if (!(w > 0)) return;
      // crouch → (0.18 s hold) → explode up into the roar by 0.42 s → hold, trembling, to the end
      const u = ease(THREE.MathUtils.clamp((t - 0.16) / 0.26, 0, 1));
      const tremble = u * (1 - THREE.MathUtils.clamp((t - 1.2) / 0.3, 0, 1));
      bones.forEach((b, i) => {
        qa.copy(crouch.q[i]).slerp(howl.q[i], u);
        if (tremble > 0 && /Spine|neck|Head|Arm/.test(b.name)) {
          const a = D(1.6) * tremble * Math.sin(t * 61 + i * 1.7);
          qa.multiply(shake.setFromAxisAngle(X, a));
        }
        b.quaternion.slerp(qa, w);
      });
      hips.position.lerp(hipsAt.lerpVectors(crouch.hips, howl.hips, u), w);
    },
  };
}

// The change: the werewolf swells in a gathering blood mist (half a second), then bursts into the beast,
// which grows in with a little overshoot while its cracks flare and settle. Reverting is a quicker puff.
const BLOOD_MIST = [0xff2020, 0xc01010, 0xff5030, 0x901018]; // glitter is additive: bright reds
const SYMBIOTE_MIST = [0xff2a44, 0x8a0a20, 0xffc0c8, 0x3a0612]; // the Symbiote's parasite: crimson through black
function updateBeastForm(dt) {
  if (!beastForm || !(dt > 0)) return;
  const want = beastForm.own ? buff.form > 0 : buff.frenzy > 0;
  const MIST = beastForm.own ? SYMBIOTE_MIST : BLOOD_MIST;
  if (!want && !beastForm.active && beastForm.k === 0) return;
  const p = player.position;
  const at = (y) => new THREE.Vector3(p.x, p.y + y, p.z);
  if (want !== beastForm.active) beastForm.active = want;
  const before = beastForm.k;
  beastForm.k = want ? Math.min(1, before + dt / 0.5) : Math.max(0, before - dt / 0.35);
  const k = beastForm.k;
  if (want && k < 0.5) { // gathering
    beastForm.mist = (beastForm.mist || 0) - dt;
    if (beastForm.mist <= 0) {
      beastForm.mist = 0.03;
      emitGlitter(at(0.6 + Math.random() * 1.6), MIST, 6, 2.5);
    }
  }
  if (before < 0.5 && k >= 0.5) { // the burst into the beast
    spawnSparks(at(1.4), 46);
    emitGlitter(at(1.2), MIST, 110, 6);
    groundRing(at(0), 6, beastForm.own ? 0xff2a44 : 0xff2020, 0.7);
    groundRing(at(0), 3, 0xff6040, 0.4);
    shakeAmt = Math.max(shakeAmt, 0.7);
    if (typeof sfx === 'function') sfx(KIT.transform || KIT.ult, { vol: 1, jitter: 0, reverb: 0.5 });
    beastForm.flare = 1;
    beastForm.roarT = beastForm.own ? -1 : 0;
    beastForm.roarW = 1;
  }
  if (before >= 0.5 && k < 0.5) { // back to the werewolf
    emitGlitter(at(1.2), MIST, 60, 4);
    spawnSparks(at(1.2), 16);
    groundRing(at(0), 3, 0xff2020, 0.45);
  }
  const showBeast = k >= 0.5;
  beastForm.root.visible = showBeast;
  heroModel.visible = !showBeast;
  // The Symbiote's Unbound dodge: she slips into a slick of ooze and reforms at the end, blade and all
  if (beastForm.own && showBeast) {
    const slip = dodgeT > 0.05 && !ended;
    const pp = player.position;
    if (slip !== !!beastForm.slipping) {
      beastForm.slipping = slip;
      emitGlitter(new THREE.Vector3(pp.x, pp.y + 1.1, pp.z), [0x8a0a20, 0x3a0612, 0x60606c], slip ? 34 : 26, 2.4);
      if (!slip) groundRing(new THREE.Vector3(pp.x, 0, pp.z), 1.6, 0x8a0a20, 0.35);
    }
    if (slip) {
      beastForm.root.visible = false;
      if (Math.random() < dt * 60) emitGlitter(new THREE.Vector3(pp.x + (Math.random() - 0.5) * 0.6, 0.15 + Math.random() * 0.5, pp.z + (Math.random() - 0.5) * 0.6), [0x8a0a20, 0x3a0612, 0x50505c], 2, 0.5);
    }
  }
  if (beastForm.own) swordPivot.visible = !showBeast; // the form carries its own, overgrown blade
  if (showBeast) {
    const g = (k - 0.5) * 2; // 0 at the burst, 1 when settled
    const e = 1 - (1 - g) * (1 - g);
    beastForm.root.scale.setScalar(want ? 0.82 + 0.18 * e + Math.sin(g * Math.PI) * 0.07 : 0.85 + 0.15 * g);
    beastForm.syncPose();
    if (beastForm.roarT >= 0) updateBeastRoar(dt, want);
    beastForm.flare = Math.max(0, (beastForm.flare || 0) - dt * 1.6);
    const glow = 0.85 + 0.25 * Math.sin(gameTime * 4) + beastForm.flare * 2.5;
    for (const m of beastForm.mats) m.emissiveIntensity = glow;
    heroModel.scale.copy(heroBaseScale);
  } else {
    heroModel.scale.copy(heroBaseScale).multiplyScalar(1 + k * 0.4); // swells before he turns
  }
}
// The roar plays over the howl right after the burst. Moving, attacking or dodging cuts it short; near
// its end the howl clip hands over to the idle so the beast eases into its stance, not the howl's pose.
function updateBeastRoar(dt, want) {
  const f = beastForm, t = f.roarT;
  const howling = want && player.animation === f.howlClip;
  if (!howling) f.roarW = Math.max(0, f.roarW - dt / 0.18);
  else f.roarW = t < 1.25 ? 1 : Math.max(0, 1 - (t - 1.25) / (ROAR_TIME - 1.25));
  f.roar?.apply(t, f.roarW);
  const next = t + dt;
  const at = (y) => new THREE.Vector3(player.position.x, player.position.y + y, player.position.z);
  if (t < 0.38 && next >= 0.38 && howling) { // the roar itself: a shockwave off the risen beast
    groundRing(at(0), 9, 0xff2020, 0.8);
    emitGlitter(at(2.2), BLOOD_MIST, 70, 7);
    spawnSparks(at(2.4), 24);
    shakeAmt = Math.max(shakeAmt, 0.55);
    f.flare = Math.max(f.flare || 0, 0.8);
  }
  if (t < 1.2 && next >= 1.2 && howling && f.howlClip) playClip('Idle', 1, 0.45);
  f.roarT = next >= ROAR_TIME || f.roarW <= 0 ? -1 : next;
}
// Damage is normalized to boss health so equal progress earns equal charge across all classes.
const ultMeter = new UltimateGauge();
let ultLock = 0;
let ultFlash = 0;
function earnUltimate(kind, amount = 0) {
  if (!ULT || ultLock > 0 || !running || ended) return;
  const ready = ultMeter.ready;
  if (kind === 'damage') ultMeter.damage(amount, boss.maxHp);
  if (kind === 'hurt') ultMeter.hurt(amount, MAX_HP);
  if (kind === 'evade') ultMeter.evade();
  if (!ready && ultMeter.ready) {
    ultFlash = 1;
    sfx('ultready', { vol: 0.7, jitter: 0, reverb: 0.5 });
    showBanner('Ultimate Ready · Press F');
  }
}
let bossFreezeT = 0; // boss is frozen in time (Samurai) or asleep (Fairy)
let sleepT = 0;
const buff = { aegis: 0, frenzy: 0, stone: 0, veil: 0, form: 0, siphon: 0, plague: 0 }; // form: a transforming ultimate is active (ULT.attacks override)
// Shade's veil: where the foe last saw you (he keeps attacking it)
const veilAnchor = new THREE.Vector3();
let veilK = 1; // 1 fully visible .. 0.18 veiled
const ultFx = [];
const strikes = [];
let auraLight = null;
let sleepOrb = null;

function addFx(mesh, life, fn) {
  scene.add(mesh);
  const f = { mesh, t: 0, life, fn };
  fn(0, f); // start in its first pose rather than at full size for a frame
  ultFx.push(f);
  return mesh;
}
const glowMat = (color, opacity = 0.9) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

// One-shot effect meshes (rings, beams, markers, petals) come from a pool: shared geometry, one material
// per mesh, never disposed. Building a fresh geometry and material for every effect and disposing them
// afterwards made the GPU re-create buffers and shader programs in the middle of a fight.
const FX_GEO = {
  nova: new THREE.RingGeometry(0.7, 1, 48),
  ring: new THREE.RingGeometry(0.82, 1, 48),
  marker: new THREE.RingGeometry(0.85, 1, 40),
  beam: new THREE.CylinderGeometry(1, 1.3, 30, 20, 1, true),
  petal: new THREE.CircleGeometry(1, 16),
  slash: new THREE.PlaneGeometry(6, 0.18),
  rock: new THREE.SphereGeometry(0.55, 10, 8),
  orb: new THREE.SphereGeometry(1, 24, 16),
};
const fxIdle = {};
function makeFx(kind, color, opacity) {
  if (kind !== 'tether') return new THREE.Mesh(FX_GEO[kind], glowMat(color, opacity));
  // Necromancer's soul tether: a two-point line whose ends are moved every frame
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending }));
  line.frustumCulled = false;
  return line;
}
function fxMesh(kind, color, opacity = 0.9) {
  const m = (fxIdle[kind] ||= []).pop() || makeFx(kind, color, opacity);
  m.userData.fxKind = kind;
  if (m.material.color) m.material.color.setHex(color);
  m.material.opacity = opacity;
  m.position.set(0, 0, 0);
  m.rotation.set(0, 0, 0);
  m.scale.set(1, 1, 1);
  return m;
}
function fxDone(m) {
  fxPark.add(m); // out of the scene, GPU resources kept
  (fxIdle[m.userData.fxKind] ||= []).push(m);
}

function groundRing(pos, radius, color, life) {
  const ring = fxMesh('ring', color);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pos.x, 0.12, pos.z);
  return addFx(ring, life, (k, f) => {
    f.mesh.scale.setScalar(0.3 + radius * (1 - (1 - k) * (1 - k)));
    f.mesh.material.opacity = 0.9 * (1 - k);
  });
}
function beam(pos, radius, color, life) {
  const m = fxMesh('beam', color, 0.85);
  m.position.set(pos.x, 15, pos.z);
  return addFx(m, life, (k, f) => {
    const w = radius * (1 - k * 0.7);
    f.mesh.scale.set(w, 1, w);
    f.mesh.material.opacity = 0.85 * (1 - k);
  });
}

// A telegraphed hit: marker on the ground, then an impact after `delay` seconds
function spawnStrike(o) {
  const s = { t: 0, track: false, offset: new THREE.Vector3(), poise: 0, ...o };
  s.pos = s.pos ? s.pos.clone() : boss.pos.clone().add(s.offset);
  s.marker = fxMesh('marker', s.color, 0.6);
  s.marker.rotation.x = -Math.PI / 2;
  s.marker.scale.setScalar(s.radius);
  s.marker.position.set(s.pos.x, 0.1, s.pos.z);
  scene.add(s.marker);
  if (s.kind === 'meteor') {
    s.rock = fxMesh('rock', s.color, 1);
    s.rock.position.set(s.pos.x + 8, 28.5, s.pos.z - 4);
    scene.add(s.rock);
  }
  strikes.push(s);
}
function updateStrikes(dt) {
  for (let i = strikes.length - 1; i >= 0; i--) {
    const s = strikes[i];
    s.t += dt;
    if (s.track && boss.alive) s.pos.set(boss.pos.x + s.offset.x, 0, boss.pos.z + s.offset.z);
    s.marker.position.set(s.pos.x, 0.1, s.pos.z);
    s.marker.material.opacity = 0.35 + 0.35 * Math.sin(s.t * 25);
    const k = Math.min(1, s.t / s.delay);
    if (s.rock) s.rock.position.set(s.pos.x + (1 - k) * 8, 0.5 + (1 - k) * 28, s.pos.z - (1 - k) * 4);
    if (s.t < s.delay) continue;
    // Impact
    fxDone(s.marker);
    if (s.rock) fxDone(s.rock);
    strikes.splice(i, 1);
    if (s.kind === 'beam') beam(s.pos, s.radius * 0.6, s.color, 0.6);
    groundRing(s.pos, s.radius * 1.3, s.color, 0.5);
    spawnSparks(new THREE.Vector3(s.pos.x, 0.8, s.pos.z), 14);
    shakeAmt = Math.max(shakeAmt, s.shake ?? 0.35);
    sfx(KIT.strike, { at: s.pos, vol: 0.85, gap: 0.06 });
    if (s.onImpact) s.onImpact(s);
    if (boss.alive && Math.hypot(boss.pos.x - s.pos.x, boss.pos.z - s.pos.z) < s.radius + 1.3 && boss.pos.y < 3) {
      applyBossDamage(s.dmg, s.poise, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.5, boss.pos.z), false, 'ultimate');
    }
  }
}

// The aura light is created before the fight (dark) for the classes whose ultimate uses one, so that
// switching it on mid-fight does not change the number of lights and recompile every shader.
if (ULT && ['judgment', 'quake', 'frenzy'].includes(ULT.type)) {
  auraLight = new THREE.PointLight(0xffffff, 0, 9, 1.5);
  auraLight.position.y = cls.height * 0.6;
  auraLight.userData.base = 0;
  player.visual.add(auraLight);
}
function setAura(color, intensity) {
  if (!auraLight) return;
  auraLight.color.setHex(color);
  auraLight.userData.base = intensity;
}

function tryUlt() {
  if (!ULT || !running || ended || !player.active || hitstop > 0 || hurtT > 0 || !recoveryReady(attack, 'attack') || !ultMeter.ready || dodgeT > 0 || healT > 0) return false;
  ultMeter.reset();
  fight.ult = true;
  ultLock = ULT.active;
  attack = null;
  releaseAttackClip();
  iframes = Math.max(iframes, 0.8);
  if (ULT.clip) playClip(ULT.clip);
  showBanner(ULT.name);
  sfx(KIT.ult, { vol: 1, jitter: 0, reverb: 0.6, maxDur: ULT.type === 'starfall' ? 4.5 : ULT.type === 'legion' ? 5 : undefined });
  if (ULT.type === 'legion') sfx('necro_heavy', { vol: 0.9 });
  const p = player.position;
  // A horde wave has no boss to aim at: the ultimate's release tears through the risen around you
  if (bossAway && horde) {
    horde.hitAt(p, 9, 160, true);
    bossCtx.burst?.(new THREE.Vector3(p.x, 1, p.z), cls.color || 0xffffff);
    shakeAmt = Math.max(shakeAmt, 0.6);
  }
  const here = new THREE.Vector3(p.x, 0, p.z);
  switch (ULT.type) {
    case 'judgment': { // Knight
      buff.aegis = 6;
      setAura(0xffe6a0, 18);
      beam(here, 0.9, 0xffe6a0, 0.7);
      for (let i = 0; i < 3; i++) spawnStrike({ kind: 'beam', delay: 0.6 + i * 0.45, radius: 2.4, dmg: 45, poise: 25, color: 0xffd98a, track: true, shake: 0.5 });
      break;
    }
    case 'cuts': { // Samurai
      bossFreezeT = 1.6;
      iframes = 2.2;
      groundRing(here, 6, 0xff4060, 0.5);
      for (let i = 0; i < 7; i++) {
        spawnStrike({
          kind: 'slash', delay: 0.25 + i * 0.17, radius: 1.6, dmg: 18, poise: 8, color: 0xff6080, track: true, shake: 0.25,
          onImpact: s => {
            // blink to a new side of the boss and leave a crimson slash streak through him
            const a = Math.random() * Math.PI * 2;
            player.teleport([s.pos.x + Math.cos(a) * 2.4, Math.max(0.2, boss.pos.y + 0.2), s.pos.z + Math.sin(a) * 2.4]);
            const slash = fxMesh('slash', 0xff3355, 1);
            slash.position.set(s.pos.x, 1.4 + Math.random(), s.pos.z);
            slash.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
            addFx(slash, 0.35, (k, f) => {
              f.mesh.scale.set(1 + k, 1 - k, 1);
              f.mesh.material.opacity = 1 - k;
            });
          },
        });
      }
      // Reappear behind the boss with the sheathe
      spawnStrike({ kind: 'slash', delay: 0.25 + 7 * 0.17 + 0.2, radius: 3, dmg: 30, poise: 30, color: 0xffffff, track: true, shake: 0.7,
        onImpact: s => {
          const bx = -Math.sin(boss.yaw), bz = -Math.cos(boss.yaw);
          player.teleport([s.pos.x + bx * 2.6, Math.max(0.2, boss.pos.y + 0.2), s.pos.z + bz * 2.6]);
          playClip('Sword_Attack');
        } });
      break;
    }
    case 'starfall': { // Mage
      iframes = 1.2;
      beam(here, 0.7, 0xa070ff, 0.8);
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * 3.2;
        spawnStrike({ kind: 'meteor', delay: 0.6 + i * 0.25, radius: 2, dmg: 18, poise: 6, color: i % 2 ? 0x9fd0ff : 0xc090ff,
          track: true, offset: new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r), shake: 0.3 });
      }
      break;
    }
    case 'legion': { // Necromancer
      const s = cls.heavy?.summon;
      if (s) summonMinions({ ...s, count: 10, max: 10, life: 8, dmg: 8, rate: 1.3, heal: 0, ultimate: true });
      groundRing(here, 7, 0x5fffd0, 0.8);
      if (boss.alive) {
        // Soul siphon: a ghostly tether drains the boss
        const line = fxMesh('tether', 0x5fffd0, 1);
        addFx(line, 1.4, (k, f) => {
          const pos = f.mesh.geometry.attributes.position;
          pos.setXYZ(0, player.position.x, player.position.y + 1.2, player.position.z);
          pos.setXYZ(1, boss.pos.x, boss.pos.y + 2, boss.pos.z);
          pos.needsUpdate = true;
          f.mesh.material.opacity = 1 - k;
          if (Math.random() < 0.4) spawnSparks(new THREE.Vector3().lerpVectors(player.position, boss.pos, Math.random()).setY(1.5), 1);
        });
        applyBossDamage(40, 20, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 2, boss.pos.z), false, 'ultimate');
        hp = Math.min(MAX_HP, hp + MAX_HP * 0.25);
      }
      setTimeout(() => showBanner('Rise, Legion'), 50);
      break;
    }
    case 'quake': { // Golem
      buff.stone = 6;
      setAura(0xff8a30, 22);
      for (let i = 0; i < 3; i++) {
        spawnStrike({ kind: 'quake', pos: here, delay: 0.3 + i * 0.45, radius: 6 + i * 1.5, dmg: 45, poise: 35, color: 0xff8a30, shake: 0.9,
          onImpact: () => { playClip(i % 2 ? 'Punch_Jab' : 'Punch_Cross'); spawnSparks(new THREE.Vector3(player.position.x, 0.3, player.position.z), 20); } });
      }
      break;
    }
    case 'lullaby': { // Fairy
      hp = Math.min(MAX_HP, hp + MAX_HP * 0.3);
      iframes = 1.2;
      bossFreezeT = sleepT = 4;
      groundRing(here, 5, 0xffa8f0, 0.8);
      if (boss.alive) {
        sleepOrb = fxMesh('orb', 0x9fb8ff, 0.25);
        scene.add(sleepOrb);
        groundRing(boss.pos, 4, 0x9fb8ff, 1.2);
        // A rain of fairy-stars pelts the sleeping foe
        const starCols = [0xffb8f4, 0xfff3a0, 0xbfe8ff];
        for (let i = 0; i < 9; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.random() * 2.5;
          const c = starCols[i % 3];
          spawnStrike({ kind: 'meteor', delay: 0.5 + i * 0.35, radius: 1.6, dmg: 8, poise: 4, color: c, track: true, shake: 0.15,
            offset: new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r),
            onImpact: s => emitGlitter(new THREE.Vector3(s.pos.x, 0.6, s.pos.z), starCols, 30, 5) });
        }
        setTimeout(() => showBanner('The Foe Slumbers'), 50);
      }
      break;
    }
    case 'pestilence': { // the Plague Doctor
      buff.plague = ULT.active;
      setAura(0x7aff5a, 16);
      groundRing(here, 7, 0x7aff5a, 0.8); groundRing(here, 4, 0xd8ffc8, 0.5);
      emitGlitter(new THREE.Vector3(here.x, 1, here.z), [0x7aff5a, 0xd8ffc8, 0x0a1408], 60, 5);
      shakeAmt = Math.max(shakeAmt, 0.6);
      break;
    }
    case 'riftborn': { // the Symbiote
      buff.form = ULT.active;
      setAura(FXC[0], ULT.form ? 4 : 34); // a form model has its own glowing veins; a strong light floods it flat
      groundRing(here, 7, FXC[0], 0.7);
      groundRing(here, 4.5, FXC[1], 0.5);
      beam(here, 1.4, FXC[0], 0.8);
      shakeAmt = Math.max(shakeAmt, 0.9);
      // The rift tearing open hurts anything close
      if (boss.alive && Math.hypot(boss.pos.x - here.x, boss.pos.z - here.z) < 7) {
        applyBossDamage(45, 30, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.5, boss.pos.z), false, 'ultimate');
      }
      break;
    }
    case 'spiritblade': { // Shinobi
      buff.form = ULT.active;
      summonDragon();
      setAura(0x3affa0, 26);
      groundRing(here, 4, 0x3affa0, 0.6);
      emitGlitter(new THREE.Vector3(here.x, 1.2, here.z), [0x3affa0, 0xd0ffe8, 0x0a3a24], 40, 3);
      break;
    }
    case 'siphon': { // the Ghoul: a beam of blood that drinks from whatever it touches
      buff.siphon = ULT.active + (ULT.push?.charge || 0); // (gathering it first does not shorten the pour)
      siphonTick = 0;
      siphonStart = gameTime;
      actionBuffer.clear(); // a dodge pressed just before the cast must not cut it short
      groundRing(here, 3.5, FXC[0], 0.7);
      emitGlitter(new THREE.Vector3(p.x, p.y + 1.2, p.z), [FXC[0], FXC[2], FXC[1]], 40, 3);
      shakeAmt = Math.max(shakeAmt, 0.5);
      break;
    }
    case 'veil': { // Shade
      buff.veil = ULT.active;
      veilAnchor.set(p.x, p.y, p.z);
      groundRing(here, 4, FXC[0], 0.7);
      emitGlitter(new THREE.Vector3(p.x, p.y + 1, p.z), [FXC[3], FXC[1], FXC[0], FXC[2]], 40, 2.5);
      break;
    }
    case 'frenzy': { // Werewolf
      buff.frenzy = 6;
      setAura(0xff2020, 30);
      groundRing(here, 8, 0xff2020, 0.9);
      if (!beastForm) beam(here, 1.2, 0xff2020, 0.9); // the transformation is the effect when the form loaded
      break;
    }
  }
  return true;
}

// ---------- Jade Dragon (Shinobi ultimate): a spirit dragon coils around him and dives through the foe ----------
const dragon = { on: false, segs: [], hist: [], head: new THREE.Vector3(), vel: new THREE.Vector3(), t: 0, hitCd: 0, fade: 0 };
function buildDragon() {
  const body = new THREE.SphereGeometry(1, 8, 6);
  const mat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const jade = mat(0x3affa0), pale = mat(0xd0ffe8), deep = mat(0x0f8a5a);
  for (let i = 0; i < 34; i++) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(body, jade);
    const glow = new THREE.Mesh(body, pale); // a brighter heart inside each scale of the body
    glow.scale.setScalar(0.55);
    g.add(core, glow);
    // fins along the back, every few segments
    if (i > 2 && i % 3 === 0) {
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.2, 4), deep);
      fin.position.y = 0.9;
      g.add(fin);
    }
    g.visible = false;
    scene.add(g);
    dragon.segs.push(g);
  }
  // the head: a long snout, two swept horns and glowing eyes
  const head = dragon.segs[0];
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.2, 6), jade);
  snout.rotation.x = Math.PI / 2;
  snout.position.z = 1.3;
  head.add(snout);
  for (const sx of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.6, 4), pale);
    horn.position.set(sx * 0.5, 0.8, -0.5);
    horn.rotation.set(-1.1, 0, sx * 0.3);
    head.add(horn);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), mat(0xffffff));
    eye.position.set(sx * 0.45, 0.35, 0.7);
    head.add(eye);
  }
}
function summonDragon() {
  if (!dragon.segs.length) buildDragon();
  const p = player.position;
  dragon.on = true;
  dragon.t = 0;
  dragon.fade = 0;
  dragon.hitCd = 0.6;
  dragon.head.set(p.x, p.y + 0.5, p.z);
  dragon.vel.set(0, 18, 0);
  dragon.hist = Array.from({ length: 120 }, () => dragon.head.clone());
  for (const s of dragon.segs) s.visible = true;
  sfx(KIT.ult, { vol: 0.8, rate: 0.8 });
}
function hideDragon() {
  dragon.on = false;
  for (const s of dragon.segs) s.visible = false;
}
const _dg = new THREE.Vector3(), _dd = new THREE.Vector3();
function updateDragon(dt) {
  if (!dragon.on) return;
  dragon.t += dt;
  const live = buff.form > 0;
  dragon.fade = THREE.MathUtils.clamp(dragon.fade + (live ? dt * 3 : -dt * 2), 0, 1);
  if (!live && dragon.fade <= 0) { hideDragon(); return; }
  const p = player.position, cfg = ULT.dragon || {};
  // Coil around him, rising; then dive through the foe and out the far side; repeat
  const cyc = dragon.t % 2.3;
  if (cyc < 1.1 || !boss.alive) {
    const a = dragon.t * 4.2;
    _dg.set(p.x + Math.cos(a) * 3.4, p.y + 2.6 + Math.sin(dragon.t * 2) * 1.2, p.z + Math.sin(a) * 3.4);
  } else {
    _dd.set(boss.pos.x - p.x, 0, boss.pos.z - p.z).normalize();
    _dg.set(boss.pos.x + _dd.x * 6, boss.pos.y + 1.6, boss.pos.z + _dd.z * 6);
  }
  _dd.subVectors(_dg, dragon.head);
  const steer = cyc < 1.1 ? 40 : 70;
  dragon.vel.addScaledVector(_dd.normalize(), steer * dt);
  const maxV = cyc < 1.1 ? 16 : 30;
  if (dragon.vel.length() > maxV) dragon.vel.setLength(maxV);
  dragon.head.addScaledVector(dragon.vel, dt);
  if (dragon.head.y < 0.6) { dragon.head.y = 0.6; dragon.vel.y = Math.abs(dragon.vel.y); }
  dragon.hist.unshift(dragon.head.clone());
  dragon.hist.length = 120;
  const n = dragon.segs.length;
  for (let i = 0; i < n; i++) {
    const s = dragon.segs[i], at = dragon.hist[Math.min(119, i * 2)];
    s.position.copy(at);
    s.position.y += Math.sin(dragon.t * 9 - i * 0.5) * 0.15;
    if (i === 0) s.lookAt(_dg.copy(at).add(dragon.vel));
    else s.lookAt(dragon.hist[Math.max(0, i * 2 - 1)]);
    // Long overlapping scales taper to a whip of a tail: one continuous serpent, not a string of beads
    const k = (i === 0 ? 1.0 : (1 - i / n) * 0.7 + 0.12) * dragon.fade * (cfg.size || 1);
    if (i === 0) s.scale.setScalar(k);
    else s.scale.set(k, k * 0.8, k * 2.4);
    s.children[0].material.opacity = 0.75 * dragon.fade;
  }
  if (Math.random() < dt * 30) emitGlitter(dragon.hist[Math.floor(Math.random() * 80)], [0x3affa0, 0xd0ffe8, 0xffffff], 1, 0.6);
  // The head tears through whatever it passes
  dragon.hitCd -= dt;
  if (live && dragon.hitCd <= 0) {
    boss.hitMinionAt?.(dragon.head, 2.4, cfg.dmg || 30); hitHordeAt(dragon.head, 2.4, cfg.dmg || 30);
    if (boss.alive && Math.hypot(dragon.head.x - boss.pos.x, dragon.head.z - boss.pos.z) < 2.8 && Math.abs(dragon.head.y - (boss.pos.y + 1.6)) < 3) {
      dragon.hitCd = 0.9;
      applyBossDamage(cfg.dmg || 30, cfg.poise || 14, 'heavy', dragon.head.clone(), false, 'ultimate');
      spells.hit('blade', dragon.head.clone(), camera, { color: 0x3affa0, heavy: true });
      shakeAmt = Math.max(shakeAmt, 0.5);
      sfx(KIT.strike, { vol: 0.9, rate: 0.8 });
    }
  }
}
// ---------- Blood Siphon (the Ghoul's ultimate) ----------
// A beam from her hands along the aim (camera yaw and pitch, or his torso when locked on). Every tick it hurts
// what it touches and she drinks a share of it. She crawls while it pours; a dodge cuts it short.
let siphonTick = 0, siphonSnd = 0, siphonBeam = null, siphonStart = 0, siphonPose = null;
const siphonDir = new THREE.Vector3(0, 0, 1);
const siphonHands = { ok: false, mid: new THREE.Vector3() };
const _up = new THREE.Vector3(0, 1, 0);
const _so = new THREE.Vector3(), _sd = new THREE.Vector3(), _se = new THREE.Vector3(), _sp = new THREE.Vector3(), _sq = new THREE.Quaternion();
function buildSiphonBeam() {
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0),
    new THREE.MeshBasicMaterial({ color: FXC[0], transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0),
    new THREE.MeshBasicMaterial({ color: 0xffb0b8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8),
    new THREE.MeshBasicMaterial({ color: FXC[0], transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
  const N = 48, pos = new Float32Array(N * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const motes = new THREE.Points(geo, new THREE.PointsMaterial({ color: FXC[2], size: 0.22, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  for (const o of [outer, inner, glow, motes]) { o.frustumCulled = false; o.visible = false; scene.add(o); }
  return { outer, inner, glow, motes, pos, N, seeds: Array.from({ length: N }, () => Math.random()) };
}
function updateSiphon(dt) {
  const B = siphonBeam;
  const on = buff.siphon > 0 && running && !ended && hp > 0;
  if (B) for (const o of [B.outer, B.inner, B.glow, B.motes]) o.visible = on;
  if (!on) {
    if (siphonPose) { siphonPose.paused = false; siphonPose = null; player.stopAnimation(); }
    return;
  }
  // The channel: her own channelling clip played once across the whole siphon (she braces, strains and shudders),
  // kept against the run and idle states; with `holdAt` a single frame of the clip is held instead
  const clip = resolveClip(ULT.channel || ULT.clip);
  if (clip && player.animation !== clip) siphonPose = null;
  if (clip && !siphonPose) {
    const dur = heroClips[clip].duration, held = ULT.holdAt !== undefined && !ULT.channel;
    const rate = held ? 0 : dur / ULT.active;
    siphonPose = playClip(clip, rate, 0.18);
    if (siphonPose) {
      siphonPose.setLoop(THREE.LoopOnce, 1);
      siphonPose.clampWhenFinished = true;
      siphonPose.time = held ? dur * ULT.holdAt : Math.min(dur - 0.01, (gameTime - siphonStart) * rate);
      siphonPose.userData = { held };
    }
  }
  if (siphonPose?.userData?.held) { siphonPose.paused = true; siphonPose.time = heroClips[clip].duration * ULT.holdAt; }
  siphonBeam ||= buildSiphonBeam();
  const Bm = siphonBeam;
  for (const o of [Bm.outer, Bm.inner, Bm.glow, Bm.motes]) o.visible = true;
  // From her hands to what the camera is pointed at: the third-person camera looks down on her, so its own
  // direction would drive the beam into the ground. Locked on, it holds on his torso.
  _so.set(player.position.x, player.position.y + 1.25 * hs, player.position.z);
  const slt = lockTarget();
  if (slt) {
    _sp.set(slt.pos.x, slt.pos.y + slt.h * 0.55, slt.pos.z);
  } else {
    const cd = new THREE.Vector3(); camera.getWorldDirection(cd);
    let tHit = 30;
    if (boss.alive && !bossAway) { // the camera ray crosses him: aim at that point of his body
      const h = boss.def.height, girth = Math.max(1, h * 0.3);
      for (let k = 0; k <= 4; k++) {
        _sp.set(boss.pos.x, boss.pos.y + h * (0.3 + 0.15 * k), boss.pos.z);
        const t = _se.subVectors(_sp, camera.position).dot(cd);
        if (t > 0 && _se.copy(camera.position).addScaledVector(cd, t).distanceTo(_sp) < girth) { tHit = Math.min(tHit, t); }
      }
    }
    _sp.copy(camera.position).addScaledVector(cd, tHit);
    if (_sp.y < 0.6) _sp.y = 0.6; // aimed low: skim the ground rather than bury the beam in it
  }
  _sd.subVectors(_sp, _so).normalize();
  _so.addScaledVector(_sd, 0.5);
  faceAttack(new THREE.Vector3(_sd.x, 0, _sd.z));
  siphonDir.copy(_sd);
  // Pushed from her palms: the beam leaves the point between her hands (posed last frame by siphonPush)
  const charging = ULT.push && gameTime - siphonStart < ULT.push.charge;
  if (ULT.push && siphonHands.ok) {
    _so.copy(siphonHands.mid);
    if (!charging) { _sd.subVectors(_sp.set(0, 0, 0).add(_so).addScaledVector(siphonDir, 10), _so).normalize(); _so.addScaledVector(_sd, 0.12); }
  }
  if (charging) { // gathering it: a growing ball of blood between her cupped hands, no beam yet
    const k = (gameTime - siphonStart) / ULT.push.charge;
    for (const o of [Bm.outer, Bm.inner, Bm.motes]) o.visible = false;
    Bm.glow.position.copy(_so);
    Bm.glow.scale.setScalar((0.08 + 0.22 * k) * (1 + 0.15 * Math.sin(gameTime * 40)));
    Bm.glow.material.opacity = 0.75;
    if (Math.random() < dt * 30) emitGlitter(_so, [FXC[0], FXC[2]], 1, 0.4);
    return;
  }
  let len = ULT.range, onBoss = false;
  // Where it meets him: the nearest point of his body axis to the beam, if within his girth
  if (boss.alive && !bossAway) {
    const h = boss.def.height, girth = Math.max(1, h * 0.3) + ULT.radius * 0.5;
    for (let k = 0; k <= 4; k++) {
      _sp.set(boss.pos.x, boss.pos.y + h * (0.3 + 0.15 * k), boss.pos.z);
      const t = _se.subVectors(_sp, _so).dot(_sd);
      if (t < 0 || t > len) continue;
      if (_se.copy(_so).addScaledVector(_sd, t).distanceTo(_sp) < girth) { len = t; onBoss = true; break; }
    }
  }
  if (len === ULT.range) { // or the ground it strikes first
    if (_sd.y < -0.02) len = Math.min(len, (_so.y - 0.05) / -_sd.y);
  }
  _se.copy(_so).addScaledVector(_sd, len);
  // Beam meshes
  const t = gameTime, pulse = 1 + 0.18 * Math.sin(t * 38) + 0.1 * Math.sin(t * 17);
  _sq.setFromUnitVectors(_up, _sd);
  for (const [m, r] of [[Bm.outer, 0.32 * pulse], [Bm.inner, 0.11 * pulse]]) {
    m.position.copy(_so);
    m.quaternion.copy(_sq);
    m.scale.set(r, len, r);
  }
  Bm.outer.material.opacity = 0.35 + 0.15 * Math.sin(t * 29);
  Bm.glow.position.copy(_se);
  // The bite: small, and fading when he is right on top of her so it never swallows her
  Bm.glow.scale.setScalar((onBoss ? 0.42 : 0.3) * pulse);
  Bm.glow.material.opacity = 0.5 * THREE.MathUtils.smoothstep(len, 1.2, 3);
  // Motes drawn back up the beam into her: the feeding
  for (let i = 0; i < Bm.N; i++) {
    const u = 1 - ((t * 0.9 + Bm.seeds[i]) % 1); // 1 at the far end -> 0 at her hands
    const a = t * 9 + Bm.seeds[i] * 40, r = 0.45 * u + 0.08;
    _sp.copy(_so).addScaledVector(_sd, len * u);
    const side = new THREE.Vector3(-_sd.z, 0, _sd.x).normalize();
    const up = new THREE.Vector3().crossVectors(side, _sd);
    _sp.addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
    Bm.pos[i * 3] = _sp.x; Bm.pos[i * 3 + 1] = _sp.y; Bm.pos[i * 3 + 2] = _sp.z;
  }
  Bm.motes.geometry.attributes.position.needsUpdate = true;
  // Ticks: hurt what it touches and drink from it
  siphonTick -= dt;
  if (siphonTick > 0) return;
  siphonTick = 0.12;
  const dmg = ULT.dps * 0.12;
  let drunk = 0;
  if (onBoss) {
    const before = boss.hp, flashBefore = boss.flash || 0, shakeBefore = shakeAmt;
    applyBossDamage(dmg, ULT.poise, 'light', _se.clone(), false, 'ultimate');
    shakeAmt = Math.max(shakeBefore, 0.05); // a steady hum, not a jolt every tick
    boss.flash = Math.max(flashBefore, Math.min(boss.flash || 0, 0.3)); // a flicker, not a white-out every tick
    drunk += Math.max(0, before - boss.hp);
    if (Math.random() < 0.2) spells.hit('magic', _se.clone(), camera, { color: FXC[0] });
  }
  boss.hitMinionAt?.(_se, 1.2, dmg); // Ossian's wicks, Velmoor's hourglass, Vorhal's flock
  if (horde && bossAway) for (let d = 1.5; d < len; d += 1.5) {
    _sp.copy(_so).addScaledVector(_sd, d);
    if (horde.hitAt(_sp, 1.0, dmg)) drunk += dmg;
  }
  if (drunk > 0 && hp > 0) {
    hp = Math.min(MAX_HP, hp + drunk * ULT.heal);
    emitGlitter(new THREE.Vector3(player.position.x, player.position.y + 1.2, player.position.z), [FXC[0], FXC[2]], 2, 0.6);
  }
  if ((siphonSnd -= 0.12) <= 0) { siphonSnd = 0.36; sfx(KIT.hit, { at: _se, vol: 0.35, rate: 0.75 + Math.random() * 0.2 }); }
}
function updateUlt(dt) {
  if (!ULT) return;
  if (cls.fxForm) { // her effects take the form's palette while it lasts (the Symbiote: black, then crimson)
    const want = buff.form > 0 ? cls.fxForm : cls.fxColors;
    if (FXC[0] !== want[0]) for (let i = 0; i < 4; i++) FXC[i] = want[i];
  }
  updateDragon(dt);
  updateSiphon(dt);
  ultLock = Math.max(0, ultLock - dt);
  ultFlash = Math.max(0, ultFlash - dt);
  bossFreezeT = Math.max(0, bossFreezeT - dt);
  sleepT = Math.max(0, sleepT - dt);
  for (const k in buff) buff[k] = Math.max(0, buff[k] - dt);
  updateStrikes(dt);
  for (let i = ultFx.length - 1; i >= 0; i--) {
    const f = ultFx[i];
    f.t += dt;
    const k = Math.min(1, f.t / f.life);
    f.fn(k, f);
    if (k >= 1) {
      fxDone(f.mesh);
      ultFx.splice(i, 1);
    }
  }
  if (sleepOrb) {
    sleepOrb.position.set(boss.pos.x, boss.pos.y + boss.def.height * 0.5, boss.pos.z);
    sleepOrb.scale.setScalar(boss.def.height * 0.6 * (1 + 0.04 * Math.sin(gameTime * 3)));
    if (Math.random() < dt * 6) spawnSparks(new THREE.Vector3(boss.pos.x, boss.pos.y + boss.def.height, boss.pos.z), 1);
    if (sleepT <= 0 || !boss.alive) {
      fxDone(sleepOrb);
      sleepOrb = null;
    }
  }
  // Transformations: the Riftblade's greatsword grows and burns; the Shinobi's katana only exists in the ult
  if (ULT?.attacks) {
    const k = buff.form > 0 ? 1 : 0;
    formK = THREE.MathUtils.damp(formK, k, 6, dt);
    if (ULT.type === 'riftborn') {
      swordPivot.scale.setScalar(1 + 0.55 * formK);
      if (formK > 0.05 && Math.random() < dt * 30) {
        const tip = new THREE.Vector3(0, cls.weaponH * 0.8, 0);
        swordPivot.localToWorld(tip);
        emitGlitter(tip, [FXC[0], FXC[1], FXC[2]], 1, 0.8);
      }
    }
    if (cls.weaponInUlt) swordPivot.visible = formK > 0.5 && !(cls.dodge.shadow && dodgeT > 0);
    setWeaponGlow(ULT.glow || 0xffffff, formK);
  }
  // E abilities: the active window and the cooldown
  abilityCd = Math.max(0, abilityCd - dt);
  abilityCdC = Math.max(0, abilityCdC - dt);
  updateKit(dt);
  guardT = Math.max(0, guardT - dt);
  iaiT = Math.max(0, iaiT - dt);
  howlT = Math.max(0, howlT - dt);
  if ((guardT > 0 || iaiT > 0) && Math.random() < dt * 30) {
    const pp = player.position, a = Math.random() * Math.PI * 2;
    emitGlitter(new THREE.Vector3(pp.x + Math.cos(a) * 0.8, pp.y + 0.5 + Math.random() * 1.2, pp.z + Math.sin(a) * 0.8), guardT > 0 ? [0xd8e4ff, 0x8ab0ff] : [0xff6a6a, 0xffd0d0], 1, 0.4);
  }
  if (howlT > 0 && Math.random() < dt * 18) {
    const pp = player.position;
    emitGlitter(new THREE.Vector3(pp.x, pp.y + 1 + Math.random(), pp.z), [0xff3030, 0xffb070], 1, 0.6);
  }
  for (const w of wells) {
    w.t += dt;
    const inside = Math.hypot(player.position.x - w.x, player.position.z - w.z) < w.r;
    if (inside && hp > 0 && !ended) hp = Math.min(MAX_HP, hp + MAX_HP * w.rate * dt);
    if ((w.pulse -= dt) <= 0) { w.pulse = 0.45; groundRing(new THREE.Vector3(w.x, 0, w.z), w.r, 0xffb8f4, 0.5); emitGlitter(new THREE.Vector3(w.x, 0.3, w.z), [0xffb8f4, 0xfff3a0, 0xa8ffe0], 6, 1.2); }
  }
  wells = wells.filter(w => w.t < w.life);
  // Shinobi deflect: a jade ward for a moment, then a cooldown
  if (cls.deflect) {
    deflectT = Math.max(0, deflectT - dt);
    deflectCd = Math.max(0, deflectCd - dt);
    if (deflectT > 0 && Math.random() < dt * 40) {
      const pp = player.position, a = Math.random() * Math.PI * 2;
      emitGlitter(new THREE.Vector3(pp.x + Math.cos(a) * 0.9, pp.y + 0.6 + Math.random() * 1.2, pp.z + Math.sin(a) * 0.9), [0x3affa0, 0xd0ffe8], 1, 0.4);
    }
  }
  // Mark: teal motes over the marked foe until it is spent or fades
  if (markT > 0) {
    markT = Math.max(0, markT - dt);
    if (Math.random() < dt * 20) emitGlitter(new THREE.Vector3(boss.pos.x, boss.pos.y + boss.def.height * 0.85, boss.pos.z), [FXC[0], FXC[2]], 1, 0.8);
  }
  // Shadowstep: the Shade's dodge is a step through the dark; the body is gone while it lasts
  if (cls.dodge.shadow && heroModel) {
    const hide = dodgeT > 0.05 && iframes > 0 && !ended; // visible again the moment she can be hit
    if (hide !== !heroModel.visible) {
      heroModel.visible = !hide;
      swordPivot.visible = !hide;
      const pp = player.position;
      emitGlitter(new THREE.Vector3(pp.x, pp.y + 0.9, pp.z), [FXC[3], FXC[1], FXC[0]], hide ? 26 : 18, 2.2);
    }
  }
  // Veil: the Shade fades to a wisp and trails dark smoke
  if (cls.backstab) {
    const want = buff.veil > 0 ? 0.18 : 1;
    const k = THREE.MathUtils.damp(veilK, want, 8, dt);
    if (Math.abs(k - veilK) > 0.002 || (k !== want && Math.abs(k - want) < 0.002)) {
      veilK = Math.abs(k - want) < 0.002 ? want : k;
      player.visual.traverse(o => {
        if (!o.isMesh) return;
        for (const m of [].concat(o.material)) {
          m.userData.veilBase ??= { transparent: m.transparent, opacity: m.opacity };
          m.transparent = veilK < 1 || m.userData.veilBase.transparent;
          m.opacity = m.userData.veilBase.opacity * veilK;
          m.depthWrite = veilK >= 1;
        }
      });
    }
    if (buff.veil > 0 && Math.random() < dt * 14) {
      const pp = player.position;
      emitGlitter(new THREE.Vector3(pp.x, pp.y + 0.8, pp.z), [FXC[3], FXC[0], FXC[1]], 2, 0.6);
    }
  }
  if (auraLight) {
    const on = buff.aegis > 0 || buff.frenzy > 0 || buff.stone > 0 || buff.form > 0;
    const target = on ? auraLight.userData.base * (0.8 + 0.2 * Math.sin(gameTime * 10)) : 0;
    auraLight.intensity += (target - auraLight.intensity) * Math.min(1, dt * 8);
  }
}

function resetUlt() {
  if (beastForm) {
    beastForm.active = false;
    beastForm.k = 0;
    beastForm.roarT = -1;
    beastForm.root.visible = false;
    heroModel.visible = true;
    heroModel.scale.copy(heroBaseScale);
  }
  ultMeter.reset();
  ultLock = 0;
  bossFreezeT = sleepT = 0;
  for (const k in buff) buff[k] = 0;
  hideDragon();
  markT = 0;
  deflectT = deflectCd = 0;
  Object.assign(dodgeLimit, { readyAt: 0, last: -9, chain: 0, air: 0, strikeAt: 0 });
  abilityCd = guardT = iaiT = howlT = 0;
  abilityCdC = 0; resetKit();
  wells = [];
  if (typeof formK !== 'undefined') formK = 0;
  if (cls.dodge?.shadow && heroModel) { heroModel.visible = true; swordPivot.visible = true; } // undo a cut-short shadowstep
  strikes.forEach(s => { fxDone(s.marker); if (s.rock) fxDone(s.rock); });
  strikes.length = 0;
  ultFx.forEach(f => fxDone(f.mesh));
  ultFx.length = 0;
  if (sleepOrb) { fxDone(sleepOrb); sleepOrb = null; }
}

// Abilities with cooldowns (Deflect, the boulder charge): a small bar each under the ultimate
const ABILITIES = [
  cls.deflect && { key: 'E', padKey: 'LB', name: 'Deflect', left: () => deflectCd, max: cls.deflect.cooldown, live: () => deflectT > 0 },
  cls.ability && { key: 'E', padKey: 'LB', name: cls.ability.name, left: () => abilityCd, max: cls.ability.cooldown, live: () => guardT > 0 || iaiT > 0 || howlT > 0 || kitLive('E') },
  cls.abilityC && { key: 'C', padKey: 'LT', name: cls.abilityC.name, left: () => abilityCdC, max: cls.abilityC.cooldown, live: () => kitLive('C') },
  cls.blight && { key: '', padKey: '', name: 'Blight', left: () => cls.blight.max - blight.n, max: cls.blight.max, live: () => blight.n >= cls.blight.max },
  cls.flow && { key: '', padKey: '', name: 'Flow', left: () => cls.flow.max - flow, max: cls.flow.max, live: () => flow >= cls.flow.max },
  cls.counter && { key: '', padKey: '', name: 'Riposte', left: () => counterT > 0 ? 0 : 1, max: 1, live: () => counterT > 0 },
  cls.heavy?.roll?.cooldown && { key: 'RMB', padKey: 'RT', name: 'Boulder', left: () => Math.max(0, rollReadyAt - gameTime), max: cls.heavy.roll.cooldown },
].filter(Boolean);
let abilityEls = null;
function updateAbilityHud() {
  if (!ABILITIES.length) return;
  if (!abilityEls) {
    const box = $('abilities');
    box.innerHTML = ABILITIES.map(a => `<div class="ab"><span class="ab-key"><span class="kb">${a.key}</span><span class="gp">${a.padKey}</span></span><span class="ab-name">${a.name}</span><div class="ab-bar"><i></i></div></div>`).join('');
    abilityEls = [...box.querySelectorAll('.ab')];
  }
  ABILITIES.forEach((a, i) => {
    const left = a.left(), ready = left <= 0;
    const el = abilityEls[i];
    el.classList.toggle('ready', ready);
    el.classList.toggle('live', !!a.live?.());
    el.querySelector('i').style.width = `${Math.round((1 - left / a.max) * 100)}%`;
  });
}
function updateUltHud() {
  const el = $('ult');
  if (!el || !ULT) return;
  if (!el.dataset.built) {
    el.dataset.built = '1';
    el.innerHTML = `<div class="ult-head"><span class="ult-gem">✦</span><span class="ult-label">ULTIMATE</span><span class="ult-name"></span></div>
      <div class="ult-bar"><div class="ult-fill"></div><div class="ult-ticks"></div><div class="ult-shine"></div></div>
      <div class="ult-key"></div>`;
    el.querySelector('.ult-name').textContent = ULT.name;
  }
  const ready = ultMeter.ready;
  const flash = ultFlash > 0;
  const charge = Math.floor(ultMeter.value);
  if (hudLast.ultReady === ready && hudLast.ultFlash === flash && hudLast.ultCharge === charge) return;
  hudLast.ultReady = ready;
  hudLast.ultFlash = flash;
  hudLast.ultCharge = charge;
  el.classList.toggle('ready', ready);
  el.classList.toggle('flash', flash);
  el.querySelector('.ult-fill').style.width = `${(ultMeter.value / ULTIMATE.max) * 100}%`;
  el.querySelector('.ult-key').textContent = ready ? (document.body.classList.contains('pad') ? 'PRESS Y' : 'PRESS F') : `${Math.floor(ultMeter.value)}% · DAMAGE & TIMED EVADES`;
}

// ---------- Input ----------
function startAction(kind) {
  if (kind === 'dodge') return tryDodge();
  if (kind === 'heal') return tryHeal();
  if (kind === 'ultimate') return tryUlt();
  return tryAttack(kind);
}
function requestAction(kind) {
  if (!running || ended || !player.active) return false;
  // Only buffer an action whose full stamina cost is available at the press.
  // Empty-bar input must not launch later as soon as a few points regenerate.
  const cost = kind === 'dodge' ? cls.dodge.cost : ATTACKS[kind]?.cost;
  if (cost !== undefined && !staminaPool.canSpend(actionCost(cost))) {
    staminaFailT = 0.25;
    actionBuffer.clear();
    return false;
  }
  actionBuffer.push(kind, gameTime);
  return actionBuffer.take(gameTime, startAction);
}
function clearCombatInput() {
  actionBuffer.clear();
  for (const k in keys) delete keys[k];
}
window.addEventListener('blur', clearCombatInput);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearCombatInput(); });
window.addEventListener('keydown', e => {
  if (e.code === 'Escape') { clearCombatInput(); return; }
  if (!running || ended || !player.active) return;
  keys[e.code] = true;
  fightPress(e.code, e.repeat);
});
// One fight key press, from the keyboard or the gamepad
function fightPress(code, repeat = false) {
  const e = { code, repeat };
  if (e.code === 'KeyF' && !e.repeat) requestAction('ultimate');
  // J and K: light and heavy for players on the keyboard alone
  if (e.code === 'KeyJ' && !e.repeat) requestAction('light');
  if (e.code === 'KeyK' && !e.repeat) requestAction('heavy');
  if (e.code === 'Space' && !e.repeat && running && !ended && player.active && player.grounded && dodgeT <= 0) sfx('jump', { vol: 0.45 });
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
    requestAction('dodge');
  }
  if (e.code === 'KeyR' && !e.repeat) requestAction('heal');
  // Samurai: second jump in mid-air
  if (e.code === 'Space' && !e.repeat && running && !ended && cls.doubleJump && !player.grounded && !airJumpUsed && dodgeT <= 0) {
    airJumpUsed = true;
    const v = player.velocity;
    player.setVelocity([v.x, 7, v.z]);
    playClip('Jump_Start');
    sfx('jump', { vol: 0.6, rate: 1.15 });
    spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 0.2, player.position.z), 8);
  }
  if (introT > 0.8 && !e.repeat && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight'].includes(e.code)) introT = 0.8; // skip the intro
  if (e.code === 'KeyE' && !e.repeat) tryAbility();
  if (e.code === 'KeyC' && !e.repeat) tryAbilityC();
  if (e.code === 'KeyQ' && !e.repeat && running && !ended) {
    if (lockedOn) { lockedOn = false; lockFoe = null; }
    else if (bossAway) { lockFoe = pickFoe(); lockedOn = !!lockFoe; }
    else lockedOn = boss.alive;
  }
}
window.addEventListener('keyup', e => {
  keys[e.code] = false;
});
// Gamepad in the fight: left stick moves, right stick looks, Souls-style shoulders attack
const PAD_LOOK = 1300; // right stick at full tilt, in mouse pixels per second (about 3.2 rad/s)
let padHolding = false;
padFight = dt => {
  if (!(running && !ended && player.active)) {
    if (padHolding) {
      padHolding = false;
      padMove.set(0, 0);
      player.setAxis(0, 0);
      player.setAction('jump', false);
      player.setAction('run', false);
      keys.Space = false;
    }
    return false;
  }
  padHolding = true;
  padMove.set(pad.lx, pad.ly);
  player.setAxis(pad.lx, pad.ly);
  if (introT > 0.8 && (Math.hypot(pad.lx, pad.ly) > 0.5 || pad.pressed(PAD.A) || pad.pressed(PAD.B))) introT = 0.8;
  if (lockedOn && lockFoe) { // locked onto the horde: flick the right stick to switch targets
    if (Math.abs(pad.rx) > 0.75 && !padFlick) { padFlick = true; cycleFoe(pad.rx > 0 ? 1 : -1); }
    if (Math.abs(pad.rx) < 0.3) padFlick = false;
  }
  if (!lockedOn && (pad.rx || pad.ry)) {
    // Squared response: fine aim near the centre, a fast turn at full tilt
    const k = settings.sens * PAD_LOOK * dt, inv = settings.invertY ? -1 : 1;
    player.look(Math.sign(pad.rx) * pad.rx * pad.rx * k, Math.sign(pad.ry) * pad.ry * pad.ry * k * 0.7 * inv);
  }
  const P = i => pad.pressed(i);
  if (P(PAD.A)) { keys.Space = true; player.setAction('jump', true); fightPress('Space'); }
  if (pad.released(PAD.A)) { keys.Space = false; player.setAction('jump', false); }
  if (P(PAD.B)) fightPress('ShiftLeft');
  player.setAction('run', pad.held(PAD.B) || pad.held(PAD.L3));
  if (P(PAD.RB)) requestAction('light');
  if (P(PAD.RT)) requestAction('heavy');
  if (P(PAD.X)) fightPress('KeyR');
  if (P(PAD.Y)) fightPress('KeyF');
  if (P(PAD.LT)) fightPress('KeyC');
  if (P(PAD.LB)) fightPress('KeyE');
  if (P(PAD.R3)) fightPress('KeyQ');
  if (P(PAD.START) || P(PAD.SELECT)) { clearCombatInput(); player.pause(); }
  return true;
};
renderer.domElement.addEventListener('mousedown', e => {
  if (e.button === 2) requestAction('heavy');
});

$('loading').textContent = 'Preparing the arena...';
// Change Boss: back to boss select with the same fighter (the page reloads, the fighter is picked for you)
document.querySelectorAll('.change-boss').forEach(btn => {
  btn.onclick = () => { music.pause(); backToBosses(keyOfClass(cls)); };
});
document.querySelectorAll('.change-class').forEach(btn => {
  btn.onclick = () => {
    music.pause(); // back to the title: it restarts with the title music
    location.reload();
  };
});
// The first fight ever opens with a short how-to card
$('play-btn').onclick = () => {
  if (!profile.howtoSeen) {
    $('title').classList.add('hidden');
    const kp = (kb, gp) => `<i class="kb">${kb}</i><i class="gp">${gp}</i>`;
    $('howto-extra').innerHTML = [cls.doubleJump && `${kp('Space', 'A')} in the air: double jump`, cls.float && `Hold ${kp('Space', 'A')}: float`,
      cls.ballForm && `Hold ${kp('Space', 'A')}: boulder form`, cls.deflect && `${kp('E', 'LB')}: deflect, sending projectiles back`, cls.ability && `${kp('E', 'LB')}: ${cls.ability.name}`, cls.abilityC && `${kp('C', 'LT')}: ${cls.abilityC.name}`,
      cls.dodge.strike && `${kp('Shift', 'B')}: swift strike, a dash that cuts through him`, ULT && `${kp('F', 'Y')} when charged: ${ULT.name}`]
      .filter(Boolean).map(t => `<div>${t}</div>`).join('');
    $('howto').classList.remove('hidden');
    return;
  }
  beginFight();
};
$('howto-go').onclick = () => {
  profile.howtoSeen = true;
  saveNow();
  $('howto').classList.add('hidden');
  beginFight();
};
// The fight opens on the boss: the camera sweeps around him under his title card, then hands over
const INTRO_TIME = 3.4;
let introT = 0;
function titleCard(main, sub, cls = '') {
  const el = $('intro-card');
  el.className = cls;
  el.querySelector('.ic-main').textContent = main;
  el.querySelector('.ic-sub').textContent = sub;
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(titleCard.t);
  titleCard.t = setTimeout(() => el.classList.remove('show'), cls === 'felled' ? 3200 : 2600);
}
function startIntro() {
  if (wavesMode && bossAway) {
    const act = ['The Ashen Throne', 'The Weeping Glade', 'The Frozen Maw', 'The Drowned Cloister'][gStage] || '';
    titleCard(`Wave ${wave}`, `${act} · ${horde.total} risen${(wave - 1) % 5 === 3 ? ' · the last before the boss' : ''}`);
    return;
  }
  introT = INTRO_TIME;
  const [name, ...rest] = boss.def.name.split(', ');
  titleCard(name, (rest.join(', ') || boss.def.epithet) + (depth ? ` · Depth ${Prog.ROMAN[depth]}` : ''));
}
const introCam = new THREE.Vector3(), introLook = new THREE.Vector3();
function introCamera(dt) {
  if (introT > 0) introT = Math.max(0, introT - dt);
}
// Blood Siphon's push (ULT.push): drawn over whatever her legs are doing, after the animation has posed her.
// Gather: the torso coils toward her right and both hands cup together at her right hip. Push: she unwinds, leans in
// and drives both palms out along the beam, arms nearly straight, fingers up, braced against a pulsing recoil.
// Her upper body faces the beam even while she walks another way.
const siphonRig = (() => {
  if (!ULT?.push || !heroModel) return null;
  const B = {};
  heroModel.traverse(o => { if (o.isBone && !B[o.name]) B[o.name] = o; });
  const need = ['Hips', 'Spine', 'Spine01', 'Spine02', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];
  if (!need.every(n => B[n])) return null;
  const bones = need.map(n => B[n]);
  return { B, bones, saved: bones.map(() => new THREE.Quaternion()), last: new THREE.Quaternion(), w: 0, reach: 0 };
})();
const _pF = new THREE.Vector3(), _pR = new THREE.Vector3(), _pU = new THREE.Vector3(0, 1, 0), _pC = new THREE.Vector3(), _pH = new THREE.Vector3();
const _pL = new THREE.Vector3(), _pRt = new THREE.Vector3(), _pq = new THREE.Quaternion(), _pd = new THREE.Vector3(), _pd2 = new THREE.Vector3();
function poseTurn(bone, axis, angle) { // turn a bone about a world axis, in place
  bone.parent.getWorldQuaternion(_pq);
  const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
  const pw = _pq.clone();
  bone.quaternion.premultiply(pw).premultiply(q).premultiply(pw.invert());
  bone.updateMatrixWorld(true);
}
function aimHand(hand, want) { // turn the hand so its length (fingers) points along `want`
  _pd.set(0, 1, 0).applyQuaternion(hand.getWorldQuaternion(_pq)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(_pd, _pd2.copy(want).normalize());
  hand.parent.getWorldQuaternion(_pq);
  const hw = hand.getWorldQuaternion(new THREE.Quaternion());
  hand.quaternion.copy(_pq.invert().multiply(q.multiply(hw)));
  hand.updateMatrixWorld(true);
}
function siphonPush(dt) {
  const R = siphonRig;
  if (!R) return;
  const on = buff.siphon > 0 && running && !ended && hp > 0 && heroModel.visible;
  R.w = THREE.MathUtils.damp(R.w, on ? 1 : 0, on ? 14 : 10, dt);
  if (!on) siphonHands.ok = false;
  if (R.w < 0.01) { if (heroModel.rotation.y) heroModel.rotation.y = 0; return; }
  if (R.B.Spine.quaternion.equals(R.last)) return; // the animation has not posed her again since our last pass
  const t = gameTime - siphonStart, C = ULT.push.charge;
  // Thrust: from 80% of the gathering to just after it; then the hold, its recoil and tremble
  const k = THREE.MathUtils.smoothstep(t, C * 0.8, C + 0.08);
  R.bones.forEach((b, i) => R.saved[i].copy(b.quaternion));
  // The upper body faces the beam, whatever way the legs are going
  _pF.set(siphonDir.x, 0, siphonDir.z);
  if (_pF.lengthSq() < 1e-6) _pF.set(0, 0, 1);
  _pF.normalize();
  const vq = player.visual.getWorldQuaternion(_pq);
  _pd.set(0, 0, 1).applyQuaternion(vq);
  let yaw = Math.atan2(_pF.x, _pF.z) - Math.atan2(_pd.x, _pd.z);
  yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  heroModel.rotation.y = yaw * R.w;
  heroModel.updateMatrixWorld(true);
  _pR.crossVectors(_pF, _pU).normalize(); // her right
  const shake = k * (0.5 + 0.5 * Math.sin(t * 7.3)); // the recoil, pulsing
  // Torso: coiled right and leaning back to gather, then unwound and leaning into the push
  const twist = THREE.MathUtils.lerp(-0.75, 0.04 * Math.sin(t * 31), k);
  const lean = THREE.MathUtils.lerp(0.12, -0.2 - 0.06 * shake, k);
  for (const b of [R.B.Spine, R.B.Spine01]) { poseTurn(b, _pU, twist * 0.5); poseTurn(b, _pR, lean * 0.5); }
  // Hands
  R.B.Spine02.getWorldPosition(_pC);
  R.B.Hips.getWorldPosition(_pH);
  if (!R.reach) {
    const a = R.B.RightArm.getWorldPosition(new THREE.Vector3()), b = R.B.RightForeArm.getWorldPosition(new THREE.Vector3()), c = R.B.RightHand.getWorldPosition(new THREE.Vector3());
    R.reach = a.distanceTo(b) + b.distanceTo(c);
  }
  const reach = R.reach;
  // gather: cupped at her right hip, the left hand over the right
  const g = _pd.copy(_pH).addScaledVector(_pR, reach * 0.45).addScaledVector(_pU, reach * 0.12).addScaledVector(_pF, reach * 0.05);
  const gL = g.clone().addScaledVector(_pU, reach * 0.09).addScaledVector(_pF, reach * 0.04);
  const gR = g.clone().addScaledVector(_pU, -reach * 0.06);
  // push: out along the beam at shoulder height, palms side by side, pulled back a little by the recoil
  const push = _pC.clone().addScaledVector(_pU, reach * 0.12).addScaledVector(siphonDir, reach * (0.92 - 0.1 * shake));
  const jit = 0.012 * k;
  push.x += (Math.random() - 0.5) * jit; push.y += (Math.random() - 0.5) * jit; push.z += (Math.random() - 0.5) * jit;
  const pL = push.clone().addScaledVector(_pR, -reach * 0.1), pR = push.clone().addScaledVector(_pR, reach * 0.1);
  _pL.copy(gL).lerp(pL, k); _pRt.copy(gR).lerp(pR, k);
  solveTwoBone(R.B.LeftArm, R.B.LeftForeArm, R.B.LeftHand, _pL, 1);
  solveTwoBone(R.B.RightArm, R.B.RightForeArm, R.B.RightHand, _pRt, 1);
  // Fingers: forward and toward each other while gathering, straight up (palms out) in the push
  const fg = (side) => _pd.copy(_pF).multiplyScalar(0.7).addScaledVector(_pR, -side * 0.6).addScaledVector(_pU, 0.2);
  const fp = (side) => _pd.copy(_pU).multiplyScalar(0.9).addScaledVector(siphonDir, -0.15).addScaledVector(_pR, side * 0.25);
  for (const [hand, side] of [[R.B.LeftHand, -1], [R.B.RightHand, 1]]) aimHand(hand, fg(side).clone().lerp(fp(side), k));
  // Blend with the animation's own pose as it comes and goes
  if (R.w < 0.999) R.bones.forEach((b, i) => b.quaternion.slerpQuaternions(R.saved[i], b.quaternion.clone(), R.w));
  heroModel.updateMatrixWorld(true);
  R.B.LeftHand.getWorldPosition(_pL); R.B.RightHand.getWorldPosition(_pRt);
  siphonHands.mid.addVectors(_pL, _pRt).multiplyScalar(0.5).addScaledVector(siphonDir, 0.08);
  siphonHands.ok = on;
  R.last.copy(R.B.Spine.quaternion);
}
let siphonPushLast = 0;
// posture (class field): lift bones about the body's right axis while one of the named states plays, blended in and
// out. The Plague Doctor's own stance hangs his head almost straight down (neck 60 degrees forward), which read as
// crippled; his idle is lifted to stand up straight with the beak a little down.
const postureRig = (() => {
  if (!cls.posture || !heroModel) return null;
  const bones = [];
  heroModel.traverse(o => { if (o.isBone && cls.posture.turn[o.name] !== undefined && !bones.some(b => b.bone.name === o.name)) bones.push({ bone: o, angle: cls.posture.turn[o.name] }); });
  return bones.length ? { bones, w: 0, last: new THREE.Quaternion(), t: 0 } : null;
})();
const _poR = new THREE.Vector3();
function postureFix() {
  const P = postureRig;
  if (!P) return;
  const now = performance.now(), dt = P.t ? Math.min(0.1, (now - P.t) / 1000) : 0;
  P.t = now;
  const want = !attack && healT <= 0 && hurtT <= 0 && cls.posture.states.includes(player.animation || 'idle') ? 1 : 0;
  P.w = THREE.MathUtils.damp(P.w, want, want ? 6 : 30, dt); // (gone at once when a hit or a swing takes over)
  if (P.w < 0.01) return;
  const first = P.bones[0].bone;
  if (first.quaternion.equals(P.last)) return; // not posed again by the animation since the last lift
  player.visual.updateMatrixWorld(true);
  _poR.set(-1, 0, 0).applyQuaternion(player.visual.getWorldQuaternion(_pq)).normalize(); // her right (the body faces +Z)
  for (const { bone, angle } of P.bones) poseTurn(bone, _poR, angle * P.w);
  P.last.copy(first.quaternion);
}
// squareUp: a borrowed animation set can leave a fighter's torso turned on its new rig (the Golem's chest sat
// some 30 degrees to his right, so a strafe read as running the other way and his jabs went off to the side).
// Turn the named bones about the body's up axis after the animation has posed them, once per animated pose.
const squareBones = (() => {
  if (!cls.squareUp || !heroModel) return null;
  const out = [];
  for (const [name, angle] of Object.entries(cls.squareUp)) {
    let bone = null;
    heroModel.traverse(o => { if (!bone && o.isBone && o.name.replace(/^mixamorig\d*:?/i, '') === name) bone = o; });
    if (bone) out.push({ bone, angle, last: new THREE.Quaternion() });
  }
  return out.length ? out : null;
})();
const _sqUp = new THREE.Vector3(), _sqR = new THREE.Quaternion(), _sqP = new THREE.Quaternion();
function squareUp() {
  if (!squareBones || !heroModel.visible) return;
  player.visual.updateMatrixWorld(true);
  _sqUp.set(0, 1, 0).applyQuaternion(player.visual.getWorldQuaternion(_sqP)).normalize();
  for (const s of squareBones) {
    if (s.bone.quaternion.equals(s.last)) continue; // the animation has not posed it again since the last turn
    s.bone.parent.getWorldQuaternion(_sqP);
    _sqR.setFromAxisAngle(_sqUp, s.angle);
    // local' = parent^-1 * R * parent * local
    s.bone.quaternion.premultiply(_sqP).premultiply(_sqR).premultiply(_sqP.invert());
    s.last.copy(s.bone.quaternion);
    s.bone.updateMatrixWorld(true);
  }
}
// Applied right before the frame is drawn: the third-person controller places the camera during its own
// update, after the game's, so an earlier override would be overwritten
{
  const draw = renderer.render.bind(renderer);
  renderer.render = (s, cam) => {
    if (introT > 0 && cam === camera) applyIntroCamera();
    squareUp();
    postureFix();
    if (siphonRig && performance.now() - siphonPushLast > 1) { const now = performance.now(); siphonPush(siphonPushLast ? Math.min(0.1, (now - siphonPushLast) / 1000) : 0); siphonPushLast = now; }
    if (twoHand && performance.now() - twoHandLast > 1) { // once per drawn frame, whichever camera draws it
      const now = performance.now(), dt = twoHandLast ? Math.min(0.1, (now - twoHandLast) / 1000) : 0;
      twoHandLast = now;
      // Let go for rolls, a flask, a blow taken, death and the take-off of a leap
      const free = dodgeT > 0 || healT > 0 || hurtT > 0 || hp <= 0 || (attack?.leapFrom && attack.t < attack.leapT * 0.35);
      // the held stances have the off hand baked in: the live grip is for the swings
      const still = !attack && !!cls.holdPose?.carry && /^(idle|walk|run)$/.test(player.animation || 'idle');
      bladeEdge?.();
      if (beastForm?.root.visible) beastForm.edge?.();
      if (twoHand.grip) twoHand.grip.tidy = !!cls.bakedGrip?.includes(attack?.clipName || player.animation);
      if (beastForm?.twoHand?.grip) beastForm.twoHand.grip.tidy = twoHand.grip?.tidy;
      twoHand.apply(free || still ? 0 : 1, dt); // through the swings it only tidies what falls between two keys
      if (beastForm?.twoHand && beastForm.root.visible) beastForm.twoHand.apply(free || (still && player.animation !== 'idle') ? 0 : 1, dt);
    }
    draw(s, cam);
  };
}
function applyIntroCamera() {
  const k = 1 - introT / INTRO_TIME;
  const h = boss.def.height;
  const a = boss.yaw + 0.9 - k * 1.5; // sweep across his front
  const d = h * 0.95 + 2.6;
  // A low angle looking up at him, rising a little as it sweeps
  introCam.set(boss.pos.x + Math.sin(a) * d, h * (0.22 + 0.18 * k) + 0.4, boss.pos.z + Math.cos(a) * d);
  introLook.set(boss.pos.x, h * 0.62, boss.pos.z);
  // Ease back into the fight camera over the last 0.8 s
  const w = Math.min(1, introT / 0.8);
  const e = w * w * (3 - 2 * w);
  camera.position.lerp(introCam, e);
  camera.updateMatrixWorld();
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  const normalLook = camera.position.clone().add(fwd.multiplyScalar(10));
  camera.lookAt(normalLook.lerp(introLook, e));
}
function beginFight() {
  preFight = false;
  selBack = null;
  $('sel-back').classList.add('hidden');
  $('title').classList.add('hidden');
  $('hp-bar').style.width = Math.min(100, 55 + (MAX_HP / 170) * 45) + '%';
  ['hud-top', 'boss-hud', 'controls'].forEach(id => $(id).classList.remove('hidden'));
  if (!$('controls').dataset.extra) {
    const kp = (kb, gp) => `<span class="kb">${kb}</span><span class="gp">${gp}</span>`;
    $('controls').innerHTML += [cls.doubleJump && `${kp('Space', 'A')} in air: double jump`, cls.float && `Hold ${kp('Space', 'A')}: float`,
      cls.ballForm && `Hold ${kp('Space', 'A')}: boulder form (faster, rams the boss)<br>${kp('RMB', 'RT')}: boulder charge (4 s cooldown)`,
      cls.deflect && `${kp('E', 'LB')}: deflect (projectiles fly back)`, cls.ability && `${kp('E', 'LB')}: ${cls.ability.name}`, cls.abilityC && `${kp('C', 'LT')}: ${cls.abilityC.name}`, cls.dodge.strike && `${kp('Shift', 'B')}: swift strike (cuts through)`,
      ULT && `${kp('F', 'Y')}: ultimate (${ULT.name})`].filter(Boolean).map(t => '<br>' + t).join('');
  }
  $('controls').dataset.extra = '1';
  running = true;
  fight.t0 = gameTime;
  gauntletT0 = gameTime;
  ach.startRun(gameTime);
  stopTitleMusic(); // hand over to the boss theme
  setBossMusic();
  music.play().catch(() => {});
  player.start();
  if (wavesMode) startWave();
  startIntro();
  setTimeout(() => { if (running && !ended && !bossAway) audio.say(boss.def?.sfx?.voice.intro); }, 900);
}
$('resume-btn').onclick = () => player.start();
$('descend-btn').onclick = () => {
  if (depth >= Prog.MAX_DEPTH) return;
  depth++;
  profile.lastDepth[boss.def.key] = depth;
  saveNow();
  applyDepth();
  $('won').classList.add('hidden');
  resetGame();
  player.start();
  startIntro();
};
document.querySelectorAll('.retry').forEach(btn => {
  btn.onclick = () => {
    $('died').classList.add('hidden');
    $('won').classList.add('hidden');
    resetGame();
    player.start();
    startIntro();
  };
});

// ---------- Update ----------
function updateStamina(dt) {
  if (ended) return;
  staminaFailT = Math.max(0, staminaFailT - dt);
  // Wind-ups/contact and rolls exert stamina; late swing recovery is a chance
  // to catch a breath. Flask use and taking a hit don't spend stamina.
  staminaPool.update(dt, (!!attack && !recoveryReady(attack, 'dodge')) || dodgeT > 0 || ballForm);
}

// Storm mutator: a strike telegraphed under the fighter every few seconds; keep moving
const storms = [];
function updateStorm(dt) {
  if (!MUT.has('storm') || ended || !boss.alive) return;
  if ((stormT -= dt) <= 0) {
    stormT = 3.6 + Math.random() * 1.6;
    const p = player.position;
    storms.push({ x: p.x, z: p.z, t: 1.1 });
    groundRing(new THREE.Vector3(p.x, 0, p.z), 2.2, 0xbfd8ff, 1.1);
  }
  for (const s of storms) {
    s.t -= dt;
    if (s.t <= 0 && !s.done) {
      s.done = true;
      const at = new THREE.Vector3(s.x, 0, s.z);
      beam(at, 0.5, 0xd8e8ff, 0.35);
      spells.hit('magic', new THREE.Vector3(s.x, 1, s.z), camera, { color: 0xbfd8ff, heavy: true });
      shakeAmt = Math.max(shakeAmt, 0.5);
      sfx('crit', { at, vol: 0.8, rate: 0.6 });
      if (Math.hypot(player.position.x - s.x, player.position.z - s.z) < 2.2 && player.position.y < 1.5) bossCtx.hurt(22, at);
    }
  }
  for (let i = storms.length - 1; i >= 0; i--) if (storms[i].done) storms.splice(i, 1);
}
function updatePlayer(dt) {
  iframes = Math.max(0, iframes - dt);
  if (darkT > 0 && (darkT -= dt) <= 0) { darkT = 0; arena.setDarkness?.(0); }
  boss.darkness = darkT;
  if (blindT > 0) blindT = Math.max(0, blindT - dt);
  const bl = $('blind');
  if (bl) { const o = blindT > 0 ? Math.min(1, blindT / 0.8) : 0; if (bl.style.opacity !== String(o)) bl.style.opacity = o; }
  updateStorm(dt);
  counterT = Math.max(0, counterT - dt);
  if (flow > 0 && (flowT -= dt) <= 0) { flow--; flowT = 0.8; }
  if (counterT > 0 && Math.random() < dt * 14) {
    const pp = player.position;
    emitGlitter(new THREE.Vector3(pp.x + (Math.random() - 0.5) * 0.6, pp.y + 0.6 + Math.random() * 1.2, pp.z + (Math.random() - 0.5) * 0.6), [0xd8e4ff, 0x8ab0ff], 1, 0.4);
  }
  if (chill > 0 && (chillT -= dt) <= 0) { chill--; chillT = CHILL_THAW; }
  const stopped = boss.timeAt?.(player.position.x, player.position.z) ?? 1; // Velmoor's stasis domes
  const chilled = BASE_SPEED * (1 - CHILL_SLOW * chill) * (howlT > 0 ? 1.25 : 1) * (1 + 0.08 * boon('stride')) * stopped * (buff.siphon > 0 ? ULT.slow : 1) * (kitBuff.t > 0 ? kitBuff.speedMul || 1 : 1);
  if (chilled !== SPEED) {
    SPEED = chilled;
    RUN = SPEED * SPRINT;
    if (hurtT <= 0 && dodgeT <= 0 && !attack && healT <= 0 && !ballForm) player.setMoveSpeed(SPEED, RUN);
  }
  if (chill > 0 && Math.random() < dt * 3 * chill) {
    const p = player.position;
    emitGlitter(new THREE.Vector3(p.x, p.y + 0.4 + Math.random() * 1.2, p.z), [0xbfefff, 0xffffff], 1, 0.5);
  }
  if (pullT > 0) {
    pullT = Math.max(0, pullT - dt);
    const k = 1 - pullT / (pullDur || 0.25);
    player.teleport([THREE.MathUtils.lerp(pullFrom.x, pullTo.x, k), Math.max(0.2, player.position.y), THREE.MathUtils.lerp(pullFrom.z, pullTo.z, k)]);
    if (pullT === 0) player.setVelocity([0, Math.min(0, player.velocity.y), 0]); // arrive and stop: no sliding on into him
  }
  // Gravity: a push on top of the fighter's own stride, so they keep their footing and can run against it.
  // The controller's boost decays by exp(-c dt) each step (c 10 grounded, 1.5 airborne), so adding p(1 - decay)
  // per frame settles at exactly p. A roll cuts through it; it never pushes anyone over the edge.
  if (gravDrift.x || gravDrift.z) {
    if (pullT <= 0 && !ended && dt > 0) {
      const p = player.position, add = (dodgeT > 0 ? 0.3 : 1) * (1 - Math.exp(-(player.grounded ? 10 : 1.5) * dt)) / dt;
      if (!(Math.hypot(p.x, p.z) > 28.5 && p.x * gravDrift.x + p.z * gravDrift.z > 0)) {
        const v = player.velocity;
        player.setVelocity([v.x + gravDrift.x * add, v.y, v.z + gravDrift.z * add]);
      }
    }
    gravDrift.x = gravDrift.z = 0;
  }
  hurtFlash = Math.max(0, hurtFlash - dt * 2);
  if (hurtT > 0) {
    hurtT = Math.max(0, hurtT - dt);
    if (hurtT === 0 && !ended) player.setMoveSpeed(SPEED, RUN);
  }
  updateStamina(dt);
  updateProjectiles(dt);
  updateGlitter(dt);
  updateMinions(dt);

  if (player.grounded) dodgeLimit.air = 0;
  // Dodge roll: sustain the burst, then ease out
  if (dodgeT > 0) {
    dodgeT -= dt;
    const elapsed = DODGE_TIME - dodgeT;
    if (elapsed < 0.3) {
      const s = DODGE_SPEED * (1 - elapsed * 1.2);
      player.setVelocity([dodgeDir.x * s, player.velocity.y, dodgeDir.z * s]);
    }
    if (dodgeT <= 0 && !attack && healT <= 0) player.setMoveSpeed(SPEED, RUN);
    // Swift Strike: the dash cuts whatever it passes through, once
    const st = cls.dodge.strike;
    if (st && !dodgeStruck && boss.alive && (buff.form > 0 || gameTime >= dodgeLimit.strikeAt) && Math.hypot(player.position.x - boss.pos.x, player.position.z - boss.pos.z) < 2.8) {
      dodgeStruck = true;
      dodgeLimit.strikeAt = gameTime + (st.every || 0); // a light nick on a cooldown, so dashing back and forth is not a damage rotation
      const mul = buff.form > 0 ? 2.4 : 1;
      applyBossDamage(st.dmg * mul, st.poise, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.4, boss.pos.z), true);
      sfx(KIT.strike, { vol: 0.9 });
    }
    const p = 1 - Math.max(0, dodgeT) / DODGE_TIME;
    const th = Math.min(1, p * 1.3) * Math.PI * 2;
    if (heroModel && !hasClips) {
      heroModel.rotation.x = th;
      heroModel.position.set(heroBasePos.x, heroBasePos.y + 0.9 - 0.9 * Math.cos(th), heroBasePos.z - 0.9 * Math.sin(th));
    }
    if (dodgeT <= 0 && heroModel) {
      heroModel.rotation.x = 0;
      heroModel.position.copy(heroBasePos);
    }
  }

  // Heal
  if (healT > 0) {
    healT -= dt;
    if (!healed && healT < 0.5) {
      healed = true;
      hp = Math.min(MAX_HP, hp + MAX_HP * 0.45);
      spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), 6);
    }
    if (healT <= 0) player.setMoveSpeed(SPEED, RUN);
  }

  // Attacks
  trailMat.opacity = Math.max(0, trailMat.opacity - dt * 6);
  if (attack) {
    attack.t += dt;
    const a = attack;
    if (a.faceDir) faceAttack(a.faceDir);
    const wind = a.hitAt * 0.7;
    if (a.rollDir) updateRollCharge(a, dt);
    if (a.stepDir && a.t < a.stepTime) {
      let v = a.stepSpeed * (1 - a.t / a.stepTime * 0.6);
      if (a.stepLeft !== undefined) { v = Math.min(v, a.stepLeft / dt); a.stepLeft = Math.max(0, a.stepLeft - v * dt); }
      player.setVelocity([a.stepDir.x * v, player.velocity.y, a.stepDir.z * v]);
    }
    if (a.leapFrom) {
      const p = Math.min(1, a.t / a.leapT);
      let e, h;
      if (a.leap.crouch !== undefined) {
        // A crouch on the ground, a fast rise to an early apex, a float, then the dive: matched to her clip
        const c0 = a.leap.crouch, ap = a.leap.apex ?? 0.45;
        const q = Math.max(0, (p - c0) / (1 - c0));
        h = q < ap ? a.leap.height * (1 - (1 - q / ap) ** 2) : a.leap.height * (1 - ((q - ap) / (1 - ap)) ** 2.2);
        e = q * q * (3 - 2 * q) * 0.55 + q * 0.45; // smooth across the ground, no jerk at either end
        if (q > ap && Math.random() < dt * 60) { // the blade coming down from the air leaves a crimson trail
          const f = player.forward;
          emitGlitter(new THREE.Vector3(player.position.x + f.x * 1.2, player.position.y + 1.6 + Math.random(), player.position.z + f.z * 1.2), [FXC[0], FXC[2], 0x200810], 2, 0.5);
        }
      } else {
        e = p < 1 ? p * (2 - p) * 0.35 + p * 0.65 : 1; // eases a touch at take-off, hammers down at the end
        h = a.leap.height * 4 * p * (1 - p);
      }
      if (!a.landed) {
        // Never through him: the arc is held outside his body, so she can't come down inside his capsule
        const [x, z] = clearOfBoss(THREE.MathUtils.lerp(a.leapFrom.x, a.leapTo.x, e), THREE.MathUtils.lerp(a.leapFrom.z, a.leapTo.z, e), a.leapFrom, a.leapFrom.y + h);
        player.teleport([x, a.leapFrom.y + h, z]);
      }
      if (p > 0.3 && p < 1 && Math.random() < dt * 40) emitGlitter(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), [FXC[0], FXC[2]], 1, 0.4);
    }
    if (a.lungeDir) {
      const LT = a.lungeTime || 0.28;
      if (a.t < LT) {
        if (lockedOn && a.homing && boss.alive) { // lock-on permits steering during the pounce
          const tx = boss.pos.x - player.position.x, tz = boss.pos.z - player.position.z;
          const tl = Math.hypot(tx, tz);
          if (tl > 1.7) {
            a.lungeDir.x += (tx / tl - a.lungeDir.x) * Math.min(1, dt * 8);
            a.lungeDir.z += (tz / tl - a.lungeDir.z) * Math.min(1, dt * 8);
            a.lungeDir.normalize();
          } else a.lungeDist = 0;
        }
        // smooth ease-out: burst forward, then glide to a stop
        const p = a.t / LT;
        let s = a.lunge * (1 - p * p * p) + 1.2 * p;
        if (a.lungeDist !== undefined && a.lungeDist <= 0) s = Math.min(s, 1.2);
        if (a.lungeDist !== undefined) a.lungeDist -= s * dt;
        player.setVelocity([a.lungeDir.x * s, player.velocity.y, a.lungeDir.z * s]);
      } else if (!a.lungeDone) {
        a.lungeDone = true;
        player.setMoveSpeed(1.2, 1.2);
      }
    }
    if (swordInHand) {
      if (a.t > wind && a.t < a.hitAt + 0.1) {
        trailMat.opacity = 0.35;
        trail.rotation.z = cls.slashRoll?.[a.clipName] ?? (a.kind === 'light' ? a.side * 0.6 : 0);
      }
    } else if (a.t < wind) {
      const p = a.t / wind;
      swordPivot.rotation.x = THREE.MathUtils.lerp(REST_X, a.kind === 'heavy' ? -2.2 : -1.1, p);
      swordPivot.rotation.z = a.kind === 'light' ? a.side * 0.7 * p : 0;
    } else if (a.t < a.hitAt + 0.1) {
      const p = (a.t - wind) / (a.hitAt + 0.1 - wind);
      swordPivot.rotation.x = THREE.MathUtils.lerp(a.kind === 'heavy' ? -2.2 : -1.1, 2.0, p);
      swordPivot.rotation.z = a.kind === 'light' ? a.side * 0.7 * (1 - 2 * p) : 0;
      trailMat.opacity = 0.5;
      trail.rotation.z = cls.slashRoll?.[a.clipName] ?? (a.kind === 'light' ? a.side * 0.6 : 0);
    } else {
      const p = Math.min(1, (a.t - a.hitAt - 0.1) / (a.dur - a.hitAt - 0.1));
      swordPivot.rotation.x = THREE.MathUtils.lerp(2.0, REST_X, p);
      swordPivot.rotation.z = THREE.MathUtils.lerp(swordPivot.rotation.z, 0, p);
    }
    // A swing whooshes as the blade comes through; a spell sounds as it leaves the hand
    if (!a.swung && a.t >= (a.projectile || a.nova ? a.hitAt : a.hitAt * 0.6)) {
      a.swung = true;
      attackSound(a);
    }
    // Riftborn swings also release a flying rift wave
    if (a.wave && !a.waved && a.t >= a.hitAt) {
      a.waved = true;
      castProjectiles({ ...a, projectile: a.wave, dmg: a.wave.dmg, poise: a.wave.poise ?? 4, kind: 'light' });
      sfx(KIT.wave || KIT.light, { vol: 0.7 });
    }
    if (!a.hit && a.t >= a.hitAt) {
      if (a.summon) { a.hit = true; summonMinions(a.summon); }
      else if (a.breath) { a.hit = true; startBreath(a); }
      else if (a.projectile) { a.hit = true; castProjectiles(a); }
      else if (a.nova) { a.hit = true; castNova(a); }
      else if (a.leapFrom) { a.hit = true; a.landed = true; riftLand(a); }
      else {
        if (a.impact?.[a.clipName] && !a.struckFloor) { // the blade bites into the floor in front of her
          a.struckFloor = true;
          const f = player.forward, at = new THREE.Vector3(player.position.x + f.x * 1.9, player.position.y - 0.15, player.position.z + f.z * 1.9);
          groundRing(new THREE.Vector3(at.x, 0, at.z), a.impact[a.clipName], FXC[0], 0.35);
          emitGlitter(at, [0xfff1c8, FXC[1], 0xffb060], 14, 3.2);
          shakeAmt = Math.max(shakeAmt, 0.45);
        }
        if (a.t <= a.hitAt + 0.12) a.hit = checkPlayerHit(a);
      }
    }
    if (a.t >= a.dur) {
      attack = null;
      releaseAttackClip();
      if (!swordInHand) swordPivot.rotation.set(REST_X, 0, 0);
      player.setMoveSpeed(SPEED, RUN);
      if (!actionBuffer.kind) lightChain = 0;
    }
  }

  if (heroModel && attack?.rollDir) animateRollBall(attack, dt);
  else if (heroModel && ballPivot && ballFormK > 0.001) animateBallForm();
  else {
    if (heroModel && rollVisual) {
      heroModel.scale.copy(heroBaseScale);
      heroModel.visible = true;
      heroModel.rotation.set(0, 0, 0);
      heroModel.position.copy(heroBasePos);
      if (ballPivot) ballPivot.visible = false;
      rollVisual = false;
    }
    if (!hasClips && heroModel && dodgeT <= 0) animateProcedural(dt);
  }
  updateAttackClip();
  updateActionAnim();
}

// ---------- Golem: tuck into a boulder and roll into the boss ----------
let rollVisual = false;
// Boulder form: the ball model rides on the player, spinning around its own centre
let ballPivot = null;
let ballRadius = cls.height * 0.32;
if (ballGltf) {
  const ball = fitModel(ballGltf.scene, { height: ballRadius * 2 });
  ball.traverse(o => { if (o.isMesh) o.castShadow = true; });
  ball.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(ball);
  const c = box.getCenter(new THREE.Vector3());
  ball.position.sub(c); // centre the boulder on the pivot
  ballPivot = new THREE.Group();
  ballPivot.add(ball);
  ballPivot.visible = false;
  player.visual.add(ballPivot);
}
// ---------- Fairy: Moonburst, a healing ring of moonlight ----------
const novas = [];
function castNova(a) {
  const n = a.nova;
  const p = player.position;
  iframes = Math.max(iframes, n.iframes);
  hp = Math.min(MAX_HP, hp + MAX_HP * n.heal);
  const ring = fxMesh('nova', n.color);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(p.x, p.y + 0.15, p.z);
  scene.add(ring);
  novas.push({ ring, t: 0, radius: n.radius });
  spawnSparks(new THREE.Vector3(p.x, p.y + 0.8, p.z), 20);
  shakeAmt = Math.max(shakeAmt, 0.2);
  if (!boss.alive) return;
  const dx = boss.pos.x - p.x, dz = boss.pos.z - p.z;
  if (Math.hypot(dx, dz) - 1.3 <= n.radius && Math.abs(boss.pos.y - p.y) < 3.5) {
    applyBossDamage(a.dmg, a.poise, 'heavy', new THREE.Vector3(p.x + dx * 0.6, p.y + 1.3, p.z + dz * 0.6), true);
  }
}
function updateNovas(dt) {
  for (let i = novas.length - 1; i >= 0; i--) {
    const n = novas[i];
    n.t += dt;
    const k = Math.min(1, n.t / 0.45);
    n.ring.scale.setScalar(0.3 + n.radius * (1 - (1 - k) * (1 - k)));
    n.ring.material.opacity = 0.9 * (1 - k);
    if (k >= 1) {
      fxDone(n.ring);
      novas.splice(i, 1);
    }
  }
}

// ---------- Golem: hold Space to curl into a boulder and roll around ----------
let ballForm = false;
let ballFormK = 0;
let ballSpin = 0;
let spaceHeldT = 0;
let ballExhausted = false;
let ballHitCd = 0;
function updateBallForm(dt) {
  const bf = cls.ballForm;
  if (!bf || !ballPivot) return;
  spaceHeldT = keys.Space ? spaceHeldT + dt : 0;
  if (!keys.Space) ballExhausted = false;
  ballHitCd = Math.max(0, ballHitCd - dt);
  let want = running && !ended && hp > 0 && hurtT <= 0 && player.active && !ballExhausted && spaceHeldT > bf.holdTime && !attack && dodgeT <= 0 && healT <= 0;
  if (want && !spendStamina(ballForm ? 12 * dt : 8)) { want = false; ballExhausted = true; }
  if (want !== ballForm) {
    ballForm = want;
    spawnSparks(new THREE.Vector3(player.position.x, player.position.y + ballRadius, player.position.z), want ? 12 : 8);
    if (!want && !attack && dodgeT <= 0 && healT <= 0) player.setMoveSpeed(SPEED, RUN);
  }
  ballFormK = THREE.MathUtils.damp(ballFormK, ballForm ? 1 : 0, 12, dt);
  if (!ballForm) return;
  player.setMoveSpeed(SPEED * bf.speedMul, SPEED * bf.speedMul);
  const v = player.velocity;
  const spd = Math.hypot(v.x, v.z);
  ballSpin += (spd * dt) / ballRadius;
  // Grinding into the boss chips away at it
  if (ballFormK > 0.8 && ballHitCd <= 0 && boss.alive && spd > 1.5) {
    const dx = boss.pos.x - player.position.x, dz = boss.pos.z - player.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.3 + ballRadius + 0.4 && Math.abs(boss.pos.y - player.position.y) < 3) {
      ballHitCd = bf.cooldown;
      applyBossDamage(bf.dmg, bf.poise, 'light', new THREE.Vector3(player.position.x + dx * 0.5, player.position.y + ballRadius, player.position.z + dz * 0.5), true);
      // Knock the boulder back off the boss
      const safeD = Math.max(0.001, d);
      player.setVelocity([-dx / safeD * 6, 3, -dz / safeD * 6]);
    }
  }
}
function animateBallForm() {
  const e = ballFormK * ballFormK * (3 - 2 * ballFormK);
  rollVisual = true;
  const bodyK = Math.max(0, 1 - e * 1.4);
  heroModel.visible = bodyK > 0.02;
  heroModel.scale.set(heroBaseScale.x * (0.6 + 0.4 * bodyK), heroBaseScale.y * bodyK, heroBaseScale.z * (0.6 + 0.4 * bodyK));
  heroModel.rotation.set(0, 0, 0);
  heroModel.position.copy(heroBasePos);
  const ballK = Math.min(1, Math.max(0, (e - 0.25) / 0.75));
  ballPivot.visible = ballK > 0.01;
  ballPivot.scale.setScalar(Math.max(0.001, ballK));
  ballPivot.position.y = ballRadius * ballK;
  ballPivot.rotation.x = ballSpin;
}

function updateRollCharge(a, dt) {
  const r = a.roll;
  const chargeEnd = r.tuck + r.time;
  if (a.t < r.tuck) {
    // Curl up in place
    player.setVelocity([0, player.velocity.y, 0]);
  } else if (a.t < chargeEnd && !a.bounced) {
    // Curve gently toward the boss while barreling forward, only if launched at him
    if (lockedOn && boss.alive && a.rollSteer) {
      const want = new THREE.Vector3(boss.pos.x - player.position.x, 0, boss.pos.z - player.position.z);
      if (want.lengthSq() > 0.01) a.rollDir.lerp(want.normalize(), Math.min(1, dt * (r.steer ?? 3))).normalize();
    }
    player.setVelocity([a.rollDir.x * r.speed, player.velocity.y, a.rollDir.z * r.speed]);
    player.visual.rotation.y = Math.atan2(a.rollDir.x, a.rollDir.z);
    a.spin += dt * r.speed / (cls.height * 0.35);
    a.sparkT -= dt;
    if (a.sparkT <= 0) {
      a.sparkT = 0.07;
      spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 0.2, player.position.z), 3);
    }
    const dx = boss.pos.x - player.position.x, dz = boss.pos.z - player.position.z;
    if (boss.alive && Math.hypot(dx, dz) < 1.3 + cls.height * 0.45 && Math.abs(boss.pos.y - player.position.y) < 3) {
      a.hit = true;
      a.bounced = true;
      applyBossDamage(a.dmg, a.poise, 'heavy', new THREE.Vector3(player.position.x + dx * 0.5, player.position.y + 1.2, player.position.z + dz * 0.5), true);
      shakeAmt = Math.max(shakeAmt, 0.7);
      sfx('golem_ult', { vol: 0.8, rate: 1.1 });
      // Bounce off and start unrolling straight away
      player.setVelocity([-a.rollDir.x * 7, 4, -a.rollDir.z * 7]);
      a.t = Math.max(a.t, chargeEnd);
    }
  } else if (!a.rollDone) {
    a.rollDone = true;
    if (!a.bounced) player.setVelocity([a.rollDir.x * 3, player.velocity.y, a.rollDir.z * 3]);
    player.setMoveSpeed(1.2, 1.2);
  }
}

function animateRollBall(a, dt) {
  const r = a.roll;
  const chargeEnd = r.tuck + r.time;
  let tuck;
  if (a.t < r.tuck) tuck = a.t / r.tuck;
  else if (a.t < chargeEnd) tuck = 1;
  else {
    tuck = 1 - Math.min(1, (a.t - chargeEnd) / r.unroll);
    // Finish the current turn so he lands upright
    const target = Math.ceil(a.spin / (Math.PI * 2)) * Math.PI * 2;
    a.spin += (target - a.spin) * Math.min(1, dt * 12);
  }
  const e = tuck * tuck * (3 - 2 * tuck);
  rollVisual = true;
  if (ballPivot) {
    // Body crumples down and the boulder swells up in its place
    const bodyK = Math.max(0, 1 - e * 1.4);
    heroModel.visible = bodyK > 0.02;
    heroModel.scale.set(heroBaseScale.x * (0.6 + 0.4 * bodyK), heroBaseScale.y * bodyK, heroBaseScale.z * (0.6 + 0.4 * bodyK));
    heroModel.rotation.set(0, 0, 0);
    heroModel.position.copy(heroBasePos);
    const ballK = Math.min(1, Math.max(0, (e - 0.25) / 0.75));
    const pop = ballK < 1 ? 1 + Math.sin(ballK * Math.PI) * 0.15 : 1; // slight overshoot as it forms
    ballPivot.visible = ballK > 0.01;
    ballPivot.scale.setScalar(Math.max(0.001, ballK * pop));
    ballPivot.position.y = ballRadius * ballK;
    ballPivot.rotation.x = a.spin;
    if (!a.formed && ballK >= 1) {
      a.formed = true;
      spawnSparks(new THREE.Vector3(player.position.x, player.position.y + ballRadius, player.position.z), 14);
      shakeAmt = Math.max(shakeAmt, 0.25);
    }
    if (a.formed && ballK < 1 && !a.unformed) {
      a.unformed = true;
      spawnSparks(new THREE.Vector3(player.position.x, player.position.y + ballRadius, player.position.z), 10);
    }
    return;
  }
  // No ball model: squash the body into a round boulder
  const sq = 1;
  heroModel.scale.set(heroBaseScale.x * (1 - 0.15 * e * sq), heroBaseScale.y * (1 - 0.5 * e * sq), heroBaseScale.z * (1 + 0.35 * e * sq));
  // Crouch-lean during the tuck, then spin around the ball's centre
  const lean = a.t < r.tuck ? 0.6 * e : 0;
  const th = a.spin + lean;
  const h = cls.height * 0.5 * (1 - 0.5 * e);
  heroModel.rotation.set(th, 0, 0);
  heroModel.position.set(heroBasePos.x, heroBasePos.y + h - h * Math.cos(th), heroBasePos.z - h * Math.sin(th));
}

// ---------- Werewolf: procedural all-fours gallop layered over the run clip ----------
const quad = (() => {
  if (!cls.quadruped || !heroModel) return null;
  const bones = {};
  heroModel.traverse(o => {
    if (!o.isBone) return;
    const n = o.name.toLowerCase().replace(/mixamorig\d*:?|[_.\s:-]/g, '');
    if (!bones[n]) bones[n] = o;
  });
  const pick = (...names) => { for (const n of names) if (bones[n]) return bones[n]; return null; };
  const side = (s, S) => ({
    arm: pick(`${s}arm`, `${s}upperarm`, `upperarm${S}`, `arm${S}`),
    fore: pick(`${s}forearm`, `${s}lowerarm`, `lowerarm${S}`, `forearm${S}`),
    hand: pick(`${s}hand`, `hand${S}`),
    thigh: pick(`${s}upleg`, `${s}thigh`, `${s}upperleg`, `thigh${S}`, `upperleg${S}`),
    shin: pick(`${s}leg`, `${s}calf`, `${s}lowerleg`, `calf${S}`, `lowerleg${S}`, `shin${S}`),
    foot: pick(`${s}foot`, `foot${S}`),
  });
  const L = side('left', 'l'), R = side('right', 'r');
  const hips = pick('hips', 'pelvis', 'root');
  const head = pick('head');
  if (!L.arm || !R.arm || !L.fore || !R.fore) return null;
  return { L, R, hips, head, w: 0, phase: 0 };
})();
const _qa = new THREE.Vector3(), _qb = new THREE.Vector3(), _qd = new THREE.Vector3();
const _qq = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qw = new THREE.Quaternion();
const _fwd = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0), _right = new THREE.Vector3();
function aimBone(bone, child, dir, w) {
  if (!bone || !child) return;
  bone.updateMatrixWorld(true);
  bone.getWorldPosition(_qa);
  child.getWorldPosition(_qb);
  _qd.subVectors(_qb, _qa);
  if (_qd.lengthSq() < 1e-8) return;
  _qd.normalize();
  _qq.setFromUnitVectors(_qd, dir);
  _qq.slerpQuaternions(_qw.identity(), _qq, w);
  bone.getWorldQuaternion(_qw);
  _qq.multiply(_qw); // desired world rotation
  bone.parent.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(_qq));
  bone.updateMatrixWorld(true);
}
function limbDir(swing, out) {
  return out.copy(_down).multiplyScalar(Math.cos(swing)).addScaledVector(_fwd, Math.sin(swing)).normalize();
}
const _ld = new THREE.Vector3();
function updateQuadruped(dt) {
  if (!quad) return;
  const v = player.velocity;
  const spd = Math.hypot(v.x, v.z);
  const on = player.grounded && spd > 1.5 && !attack && dodgeT <= 0 && healT <= 0 && !ended;
  quad.w += ((on ? 1 : 0) - quad.w) * Math.min(1, dt * 8);
  const w = quad.w;
  if (w < 0.01) {
    heroModel.rotation.x = 0;
    if (dodgeT <= 0) heroModel.position.copy(heroBasePos);
    return;
  }
  quad.phase += dt * (4 + spd * 0.9);
  const ph = quad.phase;
  // Pitch the body forward around the hips
  const hipH = cls.height * 0.5;
  const pitch = 1.15 * w;
  heroModel.rotation.x = pitch;
  heroModel.position.set(heroBasePos.x, heroBasePos.y + hipH * (1 - Math.cos(pitch)), heroBasePos.z - hipH * Math.sin(pitch));
  heroModel.updateMatrixWorld(true);
  player.visual.getWorldDirection(_fwd);
  _fwd.y = 0;
  _fwd.normalize();
  _right.crossVectors(_down, _fwd);
  // Gallop: front pair and rear pair alternate, slightly offset left/right
  const amp = 0.55;
  const legs = [
    [quad.L.arm, quad.L.fore, quad.L.hand, Math.sin(ph) * amp + 0.15],
    [quad.R.arm, quad.R.fore, quad.R.hand, Math.sin(ph + 0.5) * amp + 0.15],
    [quad.L.thigh, quad.L.shin, quad.L.foot, Math.sin(ph + Math.PI) * amp - 0.1],
    [quad.R.thigh, quad.R.shin, quad.R.foot, Math.sin(ph + Math.PI + 0.5) * amp - 0.1],
  ];
  for (const [upper, lower, end, swing] of legs) {
    aimBone(upper, lower, limbDir(swing, _ld), w);
    aimBone(lower, end, limbDir(swing * 0.6 - 0.15, _ld), w);
  }
  // Lift the head to look ahead
  if (quad.head) {
    _qq.setFromAxisAngle(_right, pitch * 0.75);
    quad.head.getWorldQuaternion(_qw);
    _qq.multiply(_qw);
    quad.head.parent.getWorldQuaternion(_qp).invert();
    quad.head.quaternion.copy(_qp.multiply(_qq));
  }
  // Drop or raise the body so the lowest paw touches the ground
  heroModel.updateMatrixWorld(true);
  let minY = Infinity;
  for (const [, , end] of legs) if (end) { end.getWorldPosition(_qa); minY = Math.min(minY, _qa.y); }
  if (Number.isFinite(minY)) {
    heroModel.position.y -= (minY - player.position.y - 0.06) * w; // player.position is at the feet
  }
  // Bound
  heroModel.position.y += Math.abs(Math.sin(ph)) * 0.08 * w;
}

// Procedural body motion for models that ship without animation clips
let gaitPhase = 0;
let gaitAmt = 0;
function animateProcedural(dt) {
  const v = player.velocity;
  const spd = Math.hypot(v.x, v.z);
  const grounded = player.grounded;
  gaitAmt = THREE.MathUtils.damp(gaitAmt, grounded ? Math.min(1, spd / SPEED) : 0, 10, dt);
  gaitPhase += dt * (4 + spd * 1.1);
  const s = Math.sin(gaitPhase);
  const t = gameTime;
  const hsc = cls.height / 1.8;

  let posY = Math.abs(s) * 0.09 * gaitAmt * hsc + Math.sin(t * 2) * 0.012 * (1 - gaitAmt);
  let posZ = 0;
  let rotX = 0.12 * gaitAmt;               // lean into the run
  let rotY = s * 0.1 * gaitAmt;            // hip twist
  let rotZ = s * 0.07 * gaitAmt;           // side-to-side sway

  if (!grounded) rotX = v.y > 0 ? -0.1 : 0.15;

  const a = attack;
  // Clips authored for this very rig carry their own twist and lunge: layering the generic lean on top fights them
  if (a && !a.projectile && !cls.extraAnims?.native) {
    const wind = a.hitAt * 0.7;
    const heavy = a.kind === 'heavy';
    const side = a.kind === 'light' ? a.side : 1;
    let k;
    if (a.t < wind) {
      k = a.t / wind;                       // wind up: twist back, rear up
      rotY += side * 0.5 * k;
      rotX += (heavy ? -0.25 : -0.1) * k;
    } else if (a.t < a.hitAt + 0.1) {
      k = (a.t - wind) / (a.hitAt + 0.1 - wind);   // strike: whip through, lunge forward
      rotY += side * THREE.MathUtils.lerp(0.5, -0.6, k);
      rotX += THREE.MathUtils.lerp(heavy ? -0.25 : -0.1, heavy ? 0.4 : 0.25, k);
      posZ += 0.25 * k * hsc;
      posY -= (heavy ? 0.12 : 0.05) * k * hsc;
    } else {
      k = 1 - Math.min(1, (a.t - a.hitAt - 0.1) / Math.max(0.01, a.dur - a.hitAt - 0.1));
      rotY += side * -0.6 * k;
      rotX += (heavy ? 0.4 : 0.25) * k;
      posZ += 0.25 * k * hsc;
      posY -= (heavy ? 0.12 : 0.05) * k * hsc;
    }
  } else if (a) {
    rotX -= 0.15;                           // casting pose
  }
  if (healT > 0) rotX -= 0.2;               // tilt back to drink
  if (iframes > 0 && hurtFlash > 0.5) rotX -= 0.3; // stagger on hit
  if (hp <= 0) rotX = -1.4;                  // collapse backwards

  const k = 1 - Math.exp(-18 * dt);
  heroModel.position.x = heroBasePos.x;
  heroModel.position.y += (heroBasePos.y + posY - heroModel.position.y) * k;
  heroModel.position.z += (heroBasePos.z + posZ - heroModel.position.z) * k;
  heroModel.rotation.x += (rotX - heroModel.rotation.x) * k;
  heroModel.rotation.y += (rotY - heroModel.rotation.y) * k;
  heroModel.rotation.z += (rotZ - heroModel.rotation.z) * k;

  // Sword bobs with the stride when not swinging
  if (!attack && !swordInHand) {
    swordPivot.rotation.x = REST_X + s * 0.25 * gaitAmt;
    swordPivot.rotation.z = Math.cos(gaitPhase) * 0.08 * gaitAmt;
  }
}

// Transform visuals and the Shinobi's deflect
let formK = 0;
let deflectT = 0, deflectCd = 0;
let weaponMats = null;
function setWeaponGlow(color, k) {
  weaponMats ||= (() => { const l = []; swordPivot.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.emissive) l.push([m, m.emissive.clone(), m.emissiveIntensity]); }); return l; })();
  for (const [m, base, bi] of weaponMats) {
    m.emissive.copy(base).lerp(new THREE.Color(color), k);
    m.emissiveIntensity = bi + k * 1.6;
  }
}
// ---------- E abilities: one per fighter (cls.ability), on a cooldown ----------
let abilityCd = 0, guardT = 0, iaiT = 0, howlT = 0, wells = [];
// The kit's second slot (C) and the state its generic abilities leave behind
let abilityCdC = 0, kitBuff = { t: 0 }, kitWard = { hp: 0, t: 0 }, kitHex = { t: 0, mul: 1 }, kitZones = [];
// Active kit pieces: a counter stance (parry), delayed eruptions (runes), traps that spring on the foe, props (a log)
let kitParry = { t: 0, ab: null }, kitRunes = [], kitTraps = [], kitProps = [];
function kitLive(slot) {
  const ab = slot === 'C' ? cls.abilityC : cls.ability;
  if (!ab) return false;
  return (ab.type === 'surge' && kitBuff.t > 0) || (ab.type === 'ward' && kitWard.t > 0) || (ab.type === 'hex' && kitHex.t > 0) || (ab.type === 'zone' && kitZones.length > 0)
    || (ab.type === 'parry' && kitParry.t > 0 && kitParry.ab === ab) || (ab.type === 'trap' && kitTraps.length > 0) || (ab.type === 'rune' && kitRunes.length > 0);
}
/** C: the same ability code as E, on its own cooldown (and never Deflect) */
function tryAbilityC() {
  if (!cls.abilityC) return false;
  const keep = [cls.ability, abilityCd, cls.deflect];
  cls.ability = cls.abilityC; abilityCd = abilityCdC; cls.deflect = null;
  let ok = false;
  try { ok = tryAbility(); } finally { abilityCdC = abilityCd; [cls.ability, abilityCd, cls.deflect] = keep; }
  return ok;
}
function kitDamageMul() {
  return (kitBuff.t > 0 ? kitBuff.dmgMul || 1 : 1) * (kitHex.t > 0 ? kitHex.mul : 1);
}
/** Incoming damage through a surge's reduction and a ward's soak */
function kitShield(dmg) {
  if (kitBuff.t > 0 && kitBuff.dr) dmg *= 1 - kitBuff.dr;
  if (kitWard.t > 0 && kitWard.hp > 0) {
    const soak = Math.min(kitWard.hp, dmg);
    kitWard.hp -= soak; dmg -= soak;
    const pp = player.position;
    emitGlitter(new THREE.Vector3(pp.x, pp.y + 1.1, pp.z), [kitWard.color, 0xffffff], 10, 1.2);
    if (kitWard.hp <= 0) { kitWard.t = 0; showBanner('Ward Broken'); }
  }
  return dmg;
}
function resetKit() {
  kitBuff = { t: 0 }; kitWard = { hp: 0, t: 0 }; kitHex = { t: 0, mul: 1 }; kitZones = [];
  kitParry = { t: 0, ab: null }; kitRunes = []; kitTraps = [];
  Object.assign(blight, { n: 0, t: 0, tick: 0, was: 0 });
  breath = null;
  for (const p of kitProps) { scene.remove(p.mesh); p.mesh.geometry.dispose(); }
  kitProps = [];
}
// Where an aimed ground ability lands: on the lock target, else where the camera's crosshair meets the ground
// (no aim assist), at most `range` from the fighter
function kitAimPoint(range) {
  const lt = lockTarget(), pp = player.position;
  if (lt && Math.hypot(lt.pos.x - pp.x, lt.pos.z - pp.z) < range) return new THREE.Vector3(lt.pos.x, 0, lt.pos.z);
  const o = camera.getWorldPosition(new THREE.Vector3()), d = camera.getWorldDirection(new THREE.Vector3());
  const flat = new THREE.Vector3(d.x, 0, d.z).normalize();
  let to = d.y < -0.02 ? o.clone().addScaledVector(d, -o.y / d.y).setY(0) : pp.clone().addScaledVector(flat, range).setY(0);
  // never behind her, never beyond reach
  const off = new THREE.Vector3(to.x - pp.x, 0, to.z - pp.z), along = off.dot(flat);
  if (along < 2) to = pp.clone().addScaledVector(flat, 2).setY(0);
  else if (off.length() > range) to = pp.clone().add(off.setLength(range)).setY(0);
  const r = Math.hypot(to.x, to.z);
  if (r > 28) to.multiplyScalar(28 / r);
  return to;
}
// A ground blast from a rune or a trap: the boss, thralls of his, horde foes, plus the ability's extra (mark, sleep, root)
function kitBlast(ab, at) {
  const c = ab.color;
  groundRing(new THREE.Vector3(at.x, 0, at.z), ab.radius, c, 0.6);
  groundRing(new THREE.Vector3(at.x, 0, at.z), ab.radius * 0.5, 0xffffff, 0.35);
  for (let k = 0; k < 3; k++) emitGlitter(new THREE.Vector3(at.x, 0.4 + k * 0.9, at.z), [c, 0xffffff, c], 16, ab.radius * 0.5);
  spells.hit('magic', new THREE.Vector3(at.x, 0.8, at.z), camera, { color: c, heavy: true });
  shakeAmt = Math.max(shakeAmt, 0.55);
  sfx(KIT.heavy || KIT.hit, { at, vol: 0.9, rate: 0.75 });
  boss.hitMinionAt?.(at, ab.radius, ab.dmg); hitHordeAt(new THREE.Vector3(at.x, 0.5, at.z), ab.radius, ab.dmg);
  if (!boss.alive || bossAway || Math.hypot(boss.pos.x - at.x, boss.pos.z - at.z) > ab.radius + 1.2) return false;
  if (ab.dmg) applyBossDamage(ab.dmg, ab.poise || 0, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.2, boss.pos.z), false);
  if (ab.mark) markBoss(ab.mark);
  if (ab.root) { bossFreezeT = Math.max(bossFreezeT, ab.root); showBanner('Held'); }
  if (ab.sleep) {
    bossFreezeT = Math.max(bossFreezeT, ab.sleep); sleepT = Math.max(sleepT, ab.sleep);
    if (!sleepOrb) { sleepOrb = fxMesh('orb', 0x9fb8ff, 0.25); scene.add(sleepOrb); }
    showBanner('Asleep');
  }
  return true;
}
// A counter stance answered: the blow is turned aside, then the ability's riposte
function kitRiposte() {
  const ab = kitParry.ab, pp = player.position;
  kitParry = { t: 0, ab: null };
  iframes = Math.max(iframes, 0.5);
  hitstop = Math.max(hitstop, 0.1);
  sfx('crit', { vol: 1 });
  showBanner(ab.name);
  // A counter that lands comes back sooner
  if (ab === cls.abilityC) abilityCdC = Math.min(abilityCdC, ab.cooldown * 0.5); else abilityCd = Math.min(abilityCd, ab.cooldown * 0.5);
  const here = new THREE.Vector3(pp.x, pp.y + 1, pp.z);
  if (ab.riposte === 'behind') {
    emitGlitter(here, [ab.color, 0xffffff, FXC[3] ?? ab.color], 30, 1.8);
    if (ab.log) { // Substitution: a log takes the blow where he stood
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 1.4, 7), new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.9 }));
      mesh.position.set(pp.x, pp.y + 0.7, pp.z); mesh.rotation.z = 0.3;
      scene.add(mesh); kitProps.push({ mesh, t: 0, life: 1.4 });
    }
    if (!boss.alive || bossAway || Math.hypot(boss.pos.x - pp.x, boss.pos.z - pp.z) > ab.reach) return;
    const bx = -Math.sin(boss.yaw), bz = -Math.cos(boss.yaw);
    player.teleport([boss.pos.x + bx * 2.2, Math.max(0.2, boss.pos.y + 0.2), boss.pos.z + bz * 2.2]);
    faceAttack(new THREE.Vector3(-bx, 0, -bz));
    if (resolveClip(cls.light.clips[0])) playAction(cls.light.clips[0], 1.2, 0.4);
    const at = new THREE.Vector3(boss.pos.x, boss.pos.y + 1.3, boss.pos.z);
    emitGlitter(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), [ab.color, 0xffffff], 24, 1.6);
    spells.hit(cls.hitStyle || (cls.weapon ? 'blade' : 'fist'), at, camera, { color: ab.color, heavy: true });
    applyBossDamage(ab.dmg, ab.poise, 'heavy', at, true);
    if (ab.mark) markBoss(ab.mark);
  } else { // a shockwave
    kitBlast({ ...ab, radius: ab.radius }, new THREE.Vector3(pp.x, 0, pp.z));
    shakeAmt = Math.max(shakeAmt, 0.9);
    if (resolveClip('Punch_Cross')) playAction('Punch_Cross', 1, 0.5);
  }
}
function updateKit(dt) {
  const pp = player.position;
  updateBlight(dt);
  if (kitBuff.t > 0) {
    kitBuff.t -= dt;
    if (Math.random() < dt * 14) emitGlitter(new THREE.Vector3(pp.x + (Math.random() - 0.5) * 0.8, pp.y + 0.4 + Math.random() * 1.4, pp.z + (Math.random() - 0.5) * 0.8), [kitBuff.color, 0xffffff], 1, 0.4);
  }
  if (kitWard.t > 0) {
    kitWard.t -= dt;
    if (Math.random() < dt * 18) { const a = Math.random() * Math.PI * 2; emitGlitter(new THREE.Vector3(pp.x + Math.cos(a) * 0.8, pp.y + 0.3 + Math.random() * 1.6, pp.z + Math.sin(a) * 0.8), [kitWard.color, 0xffffff], 1, 0.2); }
  }
  if (kitHex.t > 0) {
    kitHex.t -= dt;
    if (boss.alive && Math.random() < dt * 10) emitGlitter(new THREE.Vector3(boss.pos.x, boss.pos.y + boss.def.height * (0.3 + Math.random() * 0.6), boss.pos.z), [kitHex.color], 1, 0.6);
  }
  for (const z of kitZones) {
    z.t += dt;
    if ((z.pulse -= dt) <= 0) { z.pulse = 0.4; groundRing(new THREE.Vector3(z.x, 0, z.z), z.r, z.color, 0.45); emitGlitter(new THREE.Vector3(z.x, 0.3, z.z), [z.color, 0xffffff], 6, z.r * 0.6); }
    if ((z.tick -= dt) > 0) continue;
    z.tick = 0.25;
    const dmg = z.dps * 0.25, at = new THREE.Vector3(z.x, 0.5, z.z);
    if (boss.alive && !bossAway && Math.hypot(boss.pos.x - z.x, boss.pos.z - z.z) < z.r + 1) {
      const before = boss.hp, flash = boss.flash || 0;
      applyBossDamage(dmg, 1, 'light', new THREE.Vector3(boss.pos.x, boss.pos.y + 1, boss.pos.z), false, 'zone');
      boss.flash = Math.max(flash, Math.min(boss.flash || 0, 0.3));
      if (z.drain) hp = Math.min(MAX_HP, hp + (before - boss.hp) * z.drain);
      if (z.blightEvery && (z.blightT += 0.25) >= z.blightEvery) { z.blightT = 0; addBlight(1); }
    }
    if (hitHordeAt(at, z.r, dmg) && z.drain) hp = Math.min(MAX_HP, hp + dmg * z.drain);
  }
  kitZones = kitZones.filter(z => z.t < z.life);
  // The counter stance: a ring of light while it is up
  if (kitParry.t > 0) {
    kitParry.t -= dt;
    if (Math.random() < dt * 30) { const a = Math.random() * Math.PI * 2; emitGlitter(new THREE.Vector3(pp.x + Math.cos(a) * 0.9, pp.y + 0.2 + Math.random() * 1.6, pp.z + Math.sin(a) * 0.9), [kitParry.ab.color, 0xffffff], 1, 0.15); }
    if (kitParry.t <= 0) kitParry.ab = null;
  }
  // Runes: a pulsing warning, then the eruption
  for (const r of kitRunes) {
    r.t += dt;
    if ((r.pulse -= dt) <= 0) { r.pulse = 0.18; groundRing(new THREE.Vector3(r.x, 0, r.z), r.ab.radius * (0.4 + 0.6 * r.t / r.ab.delay), r.ab.color, 0.25); }
    if (r.t >= r.ab.delay) { kitBlast(r.ab, new THREE.Vector3(r.x, 0, r.z)); r.done = true; }
  }
  kitRunes = kitRunes.filter(r => !r.done);
  // Traps: arm, wait for the foe to step in, spring
  for (const tr of kitTraps) {
    tr.t += dt;
    if ((tr.pulse -= dt) <= 0) { tr.pulse = tr.t < tr.ab.arm ? 0.15 : 0.6; groundRing(new THREE.Vector3(tr.x, 0, tr.z), tr.ab.radius, tr.ab.color, tr.t < tr.ab.arm ? 0.2 : 0.5); emitGlitter(new THREE.Vector3(tr.x, 0.2, tr.z), [tr.ab.color, 0xffffff], 3, tr.ab.radius * 0.7); }
    if (tr.t < tr.ab.arm) continue;
    const bossIn = boss.alive && !bossAway && Math.hypot(boss.pos.x - tr.x, boss.pos.z - tr.z) < tr.ab.radius + 0.8;
    const hordeIn = bossAway && horde?.list.some(m => (m.state === 'walk' || m.state === 'attack') && Math.hypot(m.pos.x - tr.x, m.pos.z - tr.z) < tr.ab.radius);
    if (bossIn || hordeIn) { kitBlast(tr.ab, new THREE.Vector3(tr.x, 0, tr.z)); tr.done = true; }
  }
  kitTraps = kitTraps.filter(tr => !tr.done && tr.t < tr.ab.life);
  for (const p of kitProps) {
    p.t += dt;
    p.mesh.rotation.z = 0.3 + p.t * 1.2;
    p.mesh.position.y = Math.max(0.25, p.mesh.position.y - dt * 0.8);
    if (p.t > p.life) { scene.remove(p.mesh); p.mesh.geometry.dispose(); }
  }
  kitProps = kitProps.filter(p => p.t <= p.life);
}
// ---------- The Plague Doctor's Blight: stacks on the foe, spent all at once by Purge ----------
const blight = { n: 0, t: 0, tick: 0, was: 0 };
function addBlight(n) {
  if (!cls.blight) return;
  blight.n = Math.min(cls.blight.max, blight.n + n);
  blight.t = cls.blight.hold;
}
function purgeBlight(mul, radius) {
  const ab = cls.ownAbility, n = blight.n, pp = player.position;
  if (!n) return;
  blight.n = 0;
  const here = boss.alive && !bossAway ? boss.pos : pp, R = radius + n * 0.15;
  const at = new THREE.Vector3(here.x, 0, here.z), dmg = n * ab.perStack * mul;
  groundRing(at, R, ab.color, 0.7); groundRing(at, R * 0.55, 0xffffff, 0.4);
  for (let k = 0; k < 4; k++) emitGlitter(new THREE.Vector3(at.x, 0.5 + k * 0.8, at.z), [ab.color, 0xd8ffc8, 0x2a8a3a], 12 + n * 3, R * 0.55);
  shakeAmt = Math.max(shakeAmt, 0.35 + n * 0.08);
  hitstop = Math.max(hitstop, n >= cls.blight.max ? 0.09 : 0.04);
  sfx(KIT.strike, { at, vol: 1, rate: n >= cls.blight.max ? 0.82 : 1 });
  showBanner(n >= cls.blight.max ? 'Full Purge' : 'Purge');
  hp = Math.min(MAX_HP, hp + MAX_HP * ab.heal * n);
  boss.hitMinionAt?.(at, R, dmg); hitHordeAt(new THREE.Vector3(pp.x, 0.5, pp.z), R, dmg);
  if (boss.alive && !bossAway && Math.hypot(boss.pos.x - pp.x, boss.pos.z - pp.z) < Math.max(ab.reach || 0, R + 2.4)) applyBossDamage(dmg, n * ab.poisePerStack * mul, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.4, boss.pos.z), false, mul > 1 ? 'ultimate' : 'ability');
}
// Plague Breath: a rolling cone of gas from the beak, a few ticks of damage, each pair adding Blight
let breath = null;
function startBreath(a) {
  const dir = (a.faceDir || attackDirection().dir).clone().setY(0).normalize();
  breath = { dir, cfg: a.breath, n: 0, t: 0, kind: a.kind };
  sfx(KIT.strike, { vol: 0.7, rate: 1.25 });
}
function updateBreath(dt) {
  if (!breath) return;
  if (hurtT > 0 || ended) { breath = null; return; } // a blow chokes it off
  const b = breath, c = b.cfg, pp = player.position;
  // The gas: motes thrown along the cone, wider the further they get
  for (let k = 0; k < 4; k++) {
    const d = 0.8 + Math.random() * c.range, sw = (Math.random() - 0.5) * c.arc * 2 * d, side = new THREE.Vector3(-b.dir.z, 0, b.dir.x);
    emitGlitter(new THREE.Vector3(pp.x + b.dir.x * d + side.x * sw, pp.y + 1.45 - d * 0.1 + (Math.random() - 0.5) * d * 0.25, pp.z + b.dir.z * d + side.z * sw), [0x7aff5a, 0x2a8a3a, 0xc8ffb0], 1, 0.7);
  }
  if ((b.t -= dt) > 0) return;
  b.t = c.every;
  if (++b.n > c.ticks) { breath = null; return; }
  for (let d = 2; d <= c.range; d += 2) hitHordeAt(new THREE.Vector3(pp.x + b.dir.x * d, 0.5, pp.z + b.dir.z * d), 0.9 + d * c.arc * 0.5, c.dmg);
  if (!boss.alive || bossAway) { if (bossAway && b.n % 2 === 0) addBlight(1); return; }
  const dx = boss.pos.x - pp.x, dz = boss.pos.z - pp.z, dist = Math.hypot(dx, dz);
  const facing = dist > 0.01 ? (dx * b.dir.x + dz * b.dir.z) / dist : 1;
  if (dist < c.range + 1.4 && facing > Math.cos(c.arc + 1.1 / Math.max(1.5, dist))) {
    const flash = boss.flash || 0;
    applyBossDamage(c.dmg, c.poise, 'light', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.4, boss.pos.z), false, 'ability');
    boss.flash = Math.max(flash, Math.min(boss.flash || 0, 0.3));
    if (b.n % 2 === 0) addBlight(1);
  }
}
function updateBlight(dt) {
  if (!cls.blight) return;
  updateBreath(dt);
  if (blight.n > 0 && (blight.t -= dt) <= 0) { blight.n--; blight.t = 0.7; } // stop hitting and it drains away
  if (blight.n > 0 && boss.alive && !bossAway && Math.random() < dt * (4 + blight.n * 3)) {
    const a = Math.random() * Math.PI * 2, r = 0.5 + Math.random() * 0.6;
    emitGlitter(new THREE.Vector3(boss.pos.x + Math.cos(a) * r, boss.pos.y + boss.def.height * Math.random(), boss.pos.z + Math.sin(a) * r), [0x7aff5a, 0x2a8a3a], 1, 0.5);
  }
  // Black Death: the cloud walks with him, then everything it fed bursts for double
  if (buff.plague > 0) {
    const pp = player.position;
    if ((blight.tick -= dt) <= 0) {
      blight.tick = 0.5;
      groundRing(new THREE.Vector3(pp.x, 0, pp.z), 7, 0x7aff5a, 0.4);
      emitGlitter(new THREE.Vector3(pp.x, 0.6, pp.z), [0x7aff5a, 0x2a8a3a, 0x0a1408], 26, 4.5);
      hitHordeAt(new THREE.Vector3(pp.x, 0.5, pp.z), 7, 12); boss.hitMinionAt?.(pp, 7, 12);
      if (boss.alive && !bossAway && Math.hypot(boss.pos.x - pp.x, boss.pos.z - pp.z) < 8.2) { applyBossDamage(12, 3, 'light', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.2, boss.pos.z), false, 'ultimate'); addBlight(1); }
      else if (bossAway) addBlight(1);
    }
    blight.was = 1;
  } else if (blight.was) { blight.was = 0; purgeBlight(1.5, 8); }
}
function moveInputDir() {
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  f.y = 0; f.normalize();
  const r = new THREE.Vector3(-f.z, 0, f.x), dir = new THREE.Vector3();
  if (keys.KeyW || keys.ArrowUp) dir.add(f);
  if (keys.KeyS || keys.ArrowDown) dir.sub(f);
  if (keys.KeyD || keys.ArrowRight) dir.add(r);
  if (keys.KeyA || keys.ArrowLeft) dir.sub(r);
  if (dir.lengthSq() < 0.01) dir.addScaledVector(f, -padMove.y).addScaledVector(r, padMove.x);
  return dir.lengthSq() < 0.01 ? f : dir.normalize();
}
function tryAbility() {
  if (cls.deflect) return tryDeflect();
  const ab = cls.ability;
  if (!ab || !running || ended || !player.active || hurtT > 0 || abilityCd > 0 || dodgeT > 0 || healT > 0 || attack) return false;
  if (introT > 0.8) introT = 0.8;
  const pp = player.position.clone();
  const bossD = boss.alive ? Math.hypot(boss.pos.x - pp.x, boss.pos.z - pp.z) : Infinity;
  const at = (x, y, z) => new THREE.Vector3(x, y, z);
  if (ab.type === 'bulwark') {
    guardT = ab.time;
    playAction(resolveClip('Sword_Block') ? 'Sword_Block' : 'Idle', 1, ab.time);
    sfx('dodge', { vol: 0.5, rate: 0.8 });
  } else if (ab.type === 'iai') {
    iaiT = ab.time;
    playAction(resolveClip('Sword_Block') ? 'Sword_Block' : 'Idle', 1, ab.time);
    sfx('dodge', { vol: 0.5, rate: 1.3 });
  } else if (ab.type === 'blink') {
    const dir = moveInputDir(), to = pp.clone().addScaledVector(dir, ab.dist);
    const r = Math.hypot(to.x, to.z);
    if (r > 28.5) to.multiplyScalar(28.5 / r);
    emitGlitter(at(pp.x, pp.y + 1, pp.z), [0x7fb8ff, 0xa070ff, 0xffffff], 22, 2.4);
    player.teleport([to.x, Math.max(0.2, pp.y), to.z]);
    iframes = Math.max(iframes, 0.25);
    emitGlitter(at(to.x, to.y + 1, to.z), [0x7fb8ff, 0xa070ff, 0xffffff], 22, 2.4);
    groundRing(at(to.x, 0, to.z), 1.6, 0x7fb8ff, 0.35);
    sfx(KIT.light, { vol: 0.6, rate: 1.4 });
  } else if (ab.type === 'burst') {
    const live = minions.filter(m => !m.dying);
    if (!live.length) { showBanner('No Thralls to Burst'); return false; }
    for (const m of live) {
      groundRing(at(m.pos.x, 0, m.pos.z), ab.radius, 0x5fffd0, 0.45);
      spells.hit('magic', at(m.pos.x, 0.8, m.pos.z), camera, { color: 0x5fffd0, heavy: true });
      boss.hitMinionAt?.(m.pos, ab.radius, ab.dmg); hitHordeAt(m.pos, ab.radius, ab.dmg);
      if (boss.alive && Math.hypot(boss.pos.x - m.pos.x, boss.pos.z - m.pos.z) < ab.radius + 1.2) applyBossDamage(ab.dmg, ab.poise, 'heavy', at(boss.pos.x, boss.pos.y + 1.2, boss.pos.z), false);
      hp = Math.min(MAX_HP, hp + MAX_HP * ab.heal);
      killMinion(m);
    }
    shakeAmt = Math.max(shakeAmt, 0.6);
    sfx('necro_heavy', { vol: 1, rate: 1.2 });
    showBanner('Corpse Burst');
  } else if (ab.type === 'tremor') {
    playAction('Punch_Cross', 1, 0.6);
    groundRing(at(pp.x, 0, pp.z), ab.radius, 0xd8b070, 0.5);
    groundRing(at(pp.x, 0, pp.z), ab.radius * 0.6, 0xffffff, 0.3);
    spells.hit('fist', at(pp.x, 0.4, pp.z), camera, { heavy: true });
    shakeAmt = Math.max(shakeAmt, 0.9);
    hitstop = Math.max(hitstop, 0.06);
    boss.hitMinionAt?.(pp, ab.radius, ab.dmg); hitHordeAt(pp, ab.radius, ab.dmg);
    if (bossD < ab.radius + 1.2) applyBossDamage(ab.dmg, ab.poise, 'heavy', at(boss.pos.x, boss.pos.y + 1, boss.pos.z), false);
    sfx(KIT.hit, { vol: 1, rate: 0.6 });
  } else if (ab.type === 'well') {
    wells.push({ x: pp.x, z: pp.z, r: ab.radius, rate: ab.rate, life: ab.time, t: 0, pulse: 0 });
    sfx(KIT.light, { vol: 0.6, rate: 0.8 });
    showBanner('Moonwell');
  } else if (ab.type === 'strings') {
    if (!boss.alive || bossD > ab.range) { showBanner('Too Far'); return false; }
    const bx = -Math.sin(boss.yaw), bz = -Math.cos(boss.yaw);
    emitGlitter(at(pp.x, pp.y + 1.2, pp.z), [FXC[3], FXC[1], FXC[0]], 24, 2);
    for (let k = 0; k < 10; k++) emitGlitter(at(THREE.MathUtils.lerp(pp.x, boss.pos.x, k / 10), 2.5 + Math.sin(k / 10 * Math.PI), THREE.MathUtils.lerp(pp.z, boss.pos.z, k / 10)), [FXC[0], FXC[1]], 1, 0.2);
    player.teleport([boss.pos.x + bx * 2.4, Math.max(0.2, boss.pos.y + 0.2), boss.pos.z + bz * 2.4]);
    faceAttack(new THREE.Vector3(-bx, 0, -bz));
    iframes = Math.max(iframes, 0.3);
    markBoss(ab.mark);
    emitGlitter(at(player.position.x, player.position.y + 1.2, player.position.z), [FXC[3], FXC[1], FXC[0]], 24, 2);
    sfx('dodge', { vol: 0.8, rate: 1.5 });
  } else if (ab.type === 'undertow') {
    const dir = attackDirection().dir;
    const to = boss.alive ? new THREE.Vector3(boss.pos.x - pp.x, 0, boss.pos.z - pp.z) : null;
    const hit = to && bossD < ab.range && (lockedOn || to.clone().normalize().dot(dir) > 0.93);
    const end = hit ? at(boss.pos.x, 1.2, boss.pos.z) : pp.clone().addScaledVector(dir, ab.range).setY(1.2);
    for (let k = 1; k <= 16; k++) emitGlitter(at(THREE.MathUtils.lerp(pp.x, end.x, k / 16), 1.2, THREE.MathUtils.lerp(pp.z, end.z, k / 16)), [0x40e0d0, 0xc8a060, 0xffffff], 1, 0.3);
    sfx(KIT.light, { vol: 0.8, rate: 0.7 });
    if (!hit) { abilityCd = 2; return true; } // a miss: the chain comes back quickly
    to.normalize();
    pullFrom.copy(player.position);
    pullTo.set(boss.pos.x - to.x * 2.2, 0, boss.pos.z - to.z * 2.2);
    pullDur = pullT = 0.25;
    iframes = Math.max(iframes, 0.3);
    faceAttack(to);
    applyBossDamage(ab.dmg, ab.poise, 'heavy', end, false);
    spells.hit('magic', end, camera, { color: 0x40e0d0, heavy: true });
  } else if (ab.type === 'severance') {
    // The blade driven down: a crimson shockwave tears along the ground the way she faces
    const dir = attackDirection().dir;
    faceAttack(dir);
    if (resolveClip(ab.clip)) playAction(ab.clip, 1, 0.7);
    castProjectiles({ kind: 'heavy', dmg: ab.dmg, poise: ab.poise, targetLocked: lockedOn && boss.alive, faceDir: dir,
      projectile: { speed: 30, size: 1.6, color: FXC[0], homing: 0.25, count: 1, look: 'rift' } });
    groundRing(at(pp.x, 0, pp.z), 2.2, FXC[0], 0.4);
    shakeAmt = Math.max(shakeAmt, 0.5);
    sfx(KIT.wave || KIT.heavy, { vol: 0.9, rate: 0.8 });
  } else if (ab.type === 'tendril') {
    // A living lash: onto the boss (reels her in), onto the nearest small foe (drags it to her), or out and back
    const dir = attackDirection().dir;
    faceAttack(dir);
    if (resolveClip(ab.clip)) playAction(ab.clip, 1, 0.55);
    sfx('dodge', { vol: 0.9, rate: 0.6 });
    const locked = lockTarget()?.foe;
    const foe = locked && Math.hypot(locked.pos.x - pp.x, locked.pos.z - pp.z) < ab.range ? locked : bossAway && horde ? horde.list.filter(m => (m.state === 'walk' || m.state === 'attack')
      && Math.hypot(m.pos.x - pp.x, m.pos.z - pp.z) < ab.range
      && ((m.pos.x - pp.x) * dir.x + (m.pos.z - pp.z) * dir.z) / Math.max(0.01, Math.hypot(m.pos.x - pp.x, m.pos.z - pp.z)) > 0.82)
      .sort((a, b) => Math.hypot(a.pos.x - pp.x, a.pos.z - pp.z) - Math.hypot(b.pos.x - pp.x, b.pos.z - pp.z))[0] : null;
    const to = boss.alive && !bossAway ? new THREE.Vector3(boss.pos.x - pp.x, 0, boss.pos.z - pp.z) : null;
    const onBoss = to && bossD < ab.range && (lockedOn || to.clone().normalize().dot(dir) > 0.9);
    if (foe) {
      castLash(foe.pos, 0.12, () => {
        horde.damage(foe, ab.dmg);
        if (foe.state !== 'dead') { foe.pos.set(pp.x + dir.x * 1.6, 0, pp.z + dir.z * 1.6); foe.state = 'walk'; foe.atk = 1.2; }
        empowerT = 2;
        spells.hit('magic', foe.pos.clone().setY(1), camera, { color: FXC[0] });
      });
    } else if (onBoss) {
      to.normalize();
      const end = new THREE.Vector3(boss.pos.x, boss.pos.y + 1.6, boss.pos.z);
      castLash(end, 0.12, () => {
        applyBossDamage(ab.dmg, ab.poise, 'heavy', end, false);
        spells.hit('magic', end, camera, { color: FXC[0], heavy: true });
        pullFrom.copy(player.position);
        pullTo.set(boss.pos.x - to.x * 2.6, 0, boss.pos.z - to.z * 2.6);
        pullDur = pullT = 0.32;
        iframes = Math.max(iframes, 0.45);
        empowerT = 2;
        showBanner('Bound');
      }, () => boss.alive ? end.set(boss.pos.x, boss.pos.y + 1.6, boss.pos.z) : end);
    } else {
      castLash(pp.clone().addScaledVector(dir, ab.range * 0.8).setY(1.3), 0.14, null);
      abilityCd = 2; // a miss: the tendril comes back quickly
      return true;
    }
  } else if (ab.type === 'nova') {
    // A burst around her
    if (resolveClip(cls.light.clips[0])) playAction(cls.light.clips[0], 1.1, 0.45);
    if (ab.iframes) iframes = Math.max(iframes, ab.iframes);
    groundRing(at(pp.x, 0, pp.z), ab.radius, ab.color, 0.7);
    groundRing(at(pp.x, 0, pp.z), ab.radius * 0.55, 0xffffff, 0.35);
    emitGlitter(at(pp.x, pp.y + 1, pp.z), [ab.color, 0xffffff, ab.color], 46, ab.radius * 0.9);
    shakeAmt = Math.max(shakeAmt, 0.45);
    if (boss.alive && !bossAway && bossD < ab.radius + 1.2) applyBossDamage(ab.dmg, ab.poise, 'heavy', at(boss.pos.x, boss.pos.y + 1.5, boss.pos.z), false);
    boss.hitMinionAt?.(pp, ab.radius, ab.dmg); hitHordeAt(pp, ab.radius, ab.dmg);
    sfx(KIT.heavy || KIT.hit, { vol: 0.85, rate: 0.85 });
  } else if (ab.type === 'volley') {
    // Projectiles along the aim, homing when locked on
    const dir = attackDirection().dir;
    faceAttack(dir);
    const clip = ab.clip && resolveClip(ab.clip) ? ab.clip : cls.heavy.projectile ? cls.heavy.clips[0] : cls.light.clips[0];
    if (resolveClip(clip)) playAction(clip, 1.15, ab.clip ? 0.6 : 0.45);
    castProjectiles({ kind: 'heavy', dmg: ab.dmg, poise: ab.poise, targetLocked: !!lockTarget(), faceDir: dir, projectile: ab.projectile });
    sfx(KIT.heavy || KIT.light, { vol: 0.85 });
  } else if (ab.type === 'dash') {
    // A damaging dash along the aim (onto the locked target if there is one), untouchable on the way
    const dir = attackDirection().dir;
    faceAttack(dir);
    const lt = lockTarget();
    let dist = ab.dist;
    if (lt) dist = THREE.MathUtils.clamp(Math.hypot(lt.pos.x - pp.x, lt.pos.z - pp.z) - 1.6, 2, ab.dist);
    const to = pp.clone().addScaledVector(dir, dist).setY(0);
    const r = Math.hypot(to.x, to.z);
    if (r > 28) to.multiplyScalar(28 / r);
    pullFrom.copy(pp); pullTo.copy(to);
    pullDur = pullT = 0.22;
    iframes = Math.max(iframes, 0.38);
    if (resolveClip(cls.light.clips[0])) playAction(cls.light.clips[0], 1.2, 0.4);
    for (let k = 0; k <= 12; k++) emitGlitter(at(THREE.MathUtils.lerp(pp.x, to.x, k / 12), 1, THREE.MathUtils.lerp(pp.z, to.z, k / 12)), [ab.color, 0xffffff], 2, 0.5);
    // Whatever lies along the line
    if (boss.alive && !bossAway) {
      const seg = to.clone().sub(pp).setY(0), L = seg.length() || 1, u = THREE.MathUtils.clamp(((boss.pos.x - pp.x) * seg.x + (boss.pos.z - pp.z) * seg.z) / (L * L), 0, 1);
      if (Math.hypot(pp.x + seg.x * u - boss.pos.x, pp.z + seg.z * u - boss.pos.z) < 2.4) {
        const before = boss.hp;
        applyBossDamage(ab.dmg, ab.poise, 'heavy', at(boss.pos.x, boss.pos.y + 1.5, boss.pos.z), true);
        if (ab.drain && before > boss.hp) { // Throat Tear: drink what the bite took
          hp = Math.min(MAX_HP, hp + (before - boss.hp) * ab.drain);
          emitGlitter(at(pp.x, pp.y + 1.2, pp.z), [0xff3030, 0xffffff], 14, 1.2);
        }
      }
    }
    for (let k = 1; k <= 4; k++) hitHordeAt(at(THREE.MathUtils.lerp(pp.x, to.x, k / 4), 0.5, THREE.MathUtils.lerp(pp.z, to.z, k / 4)), 1.6, ab.dmg);
    sfx('dodge', { vol: 0.9, rate: 1.1 });
  } else if (ab.type === 'surge') {
    kitBuff = { t: ab.time, max: ab.time, dmgMul: ab.dmgMul || 1, speedMul: ab.speedMul || 1, dr: ab.dr || 0, lifesteal: ab.lifesteal || 0, color: ab.color };
    groundRing(at(pp.x, 0, pp.z), 3, ab.color, 0.6);
    emitGlitter(at(pp.x, pp.y + 1.1, pp.z), [ab.color, 0xffffff], 30, 2.4);
    sfx(KIT.ult || 'ultready', { vol: 0.5, rate: 1.3 });
    showBanner(ab.name);
  } else if (ab.type === 'ward') {
    kitWard = { hp: ab.amount, t: ab.time, color: ab.color };
    groundRing(at(pp.x, 0, pp.z), 2.4, ab.color, 0.6);
    emitGlitter(at(pp.x, pp.y + 1.1, pp.z), [ab.color, 0xffffff], 34, 1.6);
    sfx('dodge', { vol: 0.6, rate: 0.7 });
    showBanner(ab.name);
  } else if (ab.type === 'hex') {
    if (!boss.alive || bossAway || bossD > ab.range) { showBanner('Too Far'); return false; }
    kitHex = { t: ab.time, mul: ab.mul, color: ab.color };
    groundRing(at(boss.pos.x, 0, boss.pos.z), 3.2, ab.color, 0.7);
    emitGlitter(at(boss.pos.x, boss.pos.y + boss.def.height * 0.6, boss.pos.z), [ab.color, 0xffffff], 40, 2.5);
    for (let k = 0; k < 10; k++) emitGlitter(at(THREE.MathUtils.lerp(pp.x, boss.pos.x, k / 10), 1.6, THREE.MathUtils.lerp(pp.z, boss.pos.z, k / 10)), [ab.color], 1, 0.2);
    sfx(KIT.hit || 'hit', { vol: 0.7, rate: 0.7 });
    showBanner(ab.name);
  } else if (ab.type === 'zone') {
    const zp = ab.aim ? kitAimPoint(ab.range) : pp; // an aimed zone is lobbed to the crosshair
    if (ab.aim) {
      faceAttack(new THREE.Vector3(zp.x - pp.x, 0, zp.z - pp.z).normalize());
      if (resolveClip(cls.light.clips[0])) playAction(cls.light.clips[0], 1.2, 0.4);
      for (let k = 1; k <= 10; k++) { const u = k / 10; emitGlitter(at(THREE.MathUtils.lerp(pp.x, zp.x, u), 1.2 + Math.sin(u * Math.PI) * 2, THREE.MathUtils.lerp(pp.z, zp.z, u)), [ab.color], 1, 0.2); }
    }
    kitZones.push({ x: zp.x, z: zp.z, r: ab.radius, t: 0, life: ab.time, dps: ab.dps, drain: ab.drain || 0, color: ab.color, tick: 0, pulse: 0, blightEvery: ab.blightEvery || 0, blightT: 0 });
    groundRing(at(zp.x, 0, zp.z), ab.radius, ab.color, 0.8);
    sfx(KIT.heavy || KIT.hit, { vol: 0.7, rate: 0.75 });
    showBanner(ab.name);
  } else if (ab.type === 'mend') {
    hp = Math.min(MAX_HP, hp + MAX_HP * ab.heal);
    emitGlitter(at(pp.x, pp.y + 1, pp.z), [ab.color, 0xffffff], 30, 1.6);
    sfx('heal', { vol: 0.7 });
  } else if (ab.type === 'summon') {
    if (!cls.heavy.summon) return false;
    summonMinions({ ...cls.heavy.summon, count: ab.count });
    sfx(KIT.heavy, { vol: 0.8 });
    showBanner(ab.name);
  } else if (ab.type === 'howl') {
    // A staggering roar: a shockwave of sound that knocks the poise out of everything close
    playAction(resolveClip('Idle_Rail_Call') ? 'Idle_Rail_Call' : 'Idle', 1, 0.6);
    for (const [k, c] of [[1, 0xff3030], [0.66, 0xffffff], [0.33, 0xff3030]]) groundRing(at(pp.x, 0, pp.z), ab.radius * k, c, 0.5 + k * 0.3);
    emitGlitter(at(pp.x, pp.y + 1.5, pp.z), [0xff3030, 0xffffff], 30, ab.radius * 0.6);
    shakeAmt = Math.max(shakeAmt, 0.8);
    if (boss.alive && !bossAway && bossD < ab.radius + 1.2) applyBossDamage(ab.dmg, ab.poise, 'heavy', at(boss.pos.x, boss.pos.y + 1.5, boss.pos.z), false);
    boss.hitMinionAt?.(pp, ab.radius, ab.dmg); hitHordeAt(pp, ab.radius, ab.dmg);
    if (horde) for (const m of horde.list) { // small foes are thrown back
      const dx = m.pos.x - pp.x, dz = m.pos.z - pp.z, d = Math.hypot(dx, dz);
      if (d < ab.radius && d > 0.01 && m.state !== 'dead') { m.pos.x += dx / d * 3; m.pos.z += dz / d * 3; }
    }
    sfx(KIT.ult || 'hurt', { vol: 0.8, rate: 1.1 });
    showBanner('Savage Howl');
  } else if (ab.type === 'purge') {
    if (blight.n <= 0) { showBanner('No Blight'); return false; }
    if (resolveClip(cls.light.clips[0])) playAction(cls.light.clips[0], 1.2, 0.45);
    purgeBlight(1, ab.radius);
  } else if (ab.type === 'parry') {
    // A counter stance: a blow that lands in it is turned aside and answered (kitRiposte, from hurtPlayer)
    kitParry = { t: ab.time, ab };
    playAction(resolveClip('Sword_Block') ? 'Sword_Block' : 'Idle', 1, ab.time);
    groundRing(at(pp.x, 0, pp.z), 1.4, ab.color, 0.4);
    sfx('dodge', { vol: 0.5, rate: 1.2 });
  } else if (ab.type === 'rune') {
    // A delayed eruption where you aim: read where he will be
    const to = kitAimPoint(ab.range);
    faceAttack(new THREE.Vector3(to.x - pp.x, 0, to.z - pp.z).normalize());
    const clip = cls.heavy.projectile ? cls.heavy.clips[0] : cls.light.clips[0];
    if (resolveClip(clip)) playAction(clip, 1.2, 0.4);
    kitRunes.push({ x: to.x, z: to.z, t: 0, pulse: 0, ab });
    for (let k = 1; k <= 8; k++) emitGlitter(at(THREE.MathUtils.lerp(pp.x, to.x, k / 8), 1.2, THREE.MathUtils.lerp(pp.z, to.z, k / 8)), [ab.color], 1, 0.2);
    sfx(KIT.light || 'dodge', { vol: 0.7, rate: 0.8 });
  } else if (ab.type === 'trap') {
    // Set at your feet; springs when the foe steps in (two at most)
    kitTraps.push({ x: pp.x, z: pp.z, t: 0, pulse: 0, ab });
    if (kitTraps.length > 2) kitTraps.shift();
    groundRing(at(pp.x, 0, pp.z), ab.radius, ab.color, 0.6);
    emitGlitter(at(pp.x, 0.3, pp.z), [ab.color, 0xffffff], 20, ab.radius * 0.6);
    sfx('dodge', { vol: 0.6, rate: 0.7 });
    showBanner(ab.name);
  } else if (ab.type === 'swap') {
    // Trade places with the thrall nearest the foe; grave-fire bursts where you arrive
    const live = minions.filter(m => !m.dying);
    if (!live.length) { showBanner('No Thralls to Swap'); return false; }
    const ref = boss.alive && !bossAway ? boss.pos : pp;
    const m = live.sort((a, b) => Math.hypot(a.pos.x - ref.x, a.pos.z - ref.z) - Math.hypot(b.pos.x - ref.x, b.pos.z - ref.z))[0];
    const to = m.pos.clone(), from = pp.clone();
    emitGlitter(at(from.x, from.y + 1, from.z), [ab.color, 0xffffff], 24, 1.6);
    player.teleport([to.x, Math.max(0.2, to.y + 0.2), to.z]);
    m.pos.set(from.x, 0, from.z);
    iframes = Math.max(iframes, 0.4);
    kitBlast(ab, at(to.x, 0, to.z));
  } else return false;
  abilityCd = ab.cooldown * (buff.form > 0 && ab.type === 'tendril' ? 0.5 : 1); // Unbound: the parasite lashes twice as often
  return true;
}

// ---------- The Symbiote's parasite: the lash for Tendril ----------
let empowerT = 0, pullDur = 0.25, lash = null;
const lashMat = new THREE.MeshStandardMaterial({ color: 0x07060a, roughness: 0.22, metalness: 0.35, emissive: 0x9a0c26, emissiveIntensity: 0.15 });
function boneOf(root, re) { let b = null; root?.traverse(o => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; }
const lashHandBone = () => {
  const formOn = beastForm?.root.visible;
  const root = formOn ? beastForm.root : heroModel;
  return root && (root.userData.lHand ||= boneOf(root, /(^|[:_|])LeftHand$/i));
};
/** A tendril from her off hand to `target` (a Vector3, or `follow()` keeps it on a moving foe), reaching it in `reach` s */
function castLash(target, reach, onHit, follow = null) {
  if (lash) { scene.remove(lash.mesh); lash.mesh.geometry.dispose(); }
  lash = { target: target.clone(), follow, reach, onHit, t: 0, hold: onHit ? 0.32 : 0.05, back: 0.16, hit: false,
    mesh: new THREE.Mesh(new THREE.BufferGeometry(), lashMat), seed: Math.random() * 6 };
  lash.mesh.frustumCulled = false;
  scene.add(lash.mesh);
}
const _ls = new THREE.Vector3(), _lm = new THREE.Vector3(), _lt = new THREE.Vector3();
function updateLash(dt) {
  if (!lash) return;
  lash.t += dt;
  if (lash.follow) lash.target.copy(lash.follow());
  const { reach, hold, back } = lash;
  const ext = lash.t < reach ? 1 - (1 - lash.t / reach) ** 2 : lash.t < reach + hold ? 1 : 1 - (lash.t - reach - hold) / back;
  if (!lash.hit && lash.t >= reach) { lash.hit = true; lash.onHit?.(); }
  if (ext <= 0) { scene.remove(lash.mesh); lash.mesh.geometry.dispose(); lash = null; return; }
  const hand = lashHandBone();
  if (hand) hand.getWorldPosition(_ls); else _ls.set(player.position.x, player.position.y + 1.3, player.position.z);
  _lt.lerpVectors(_ls, lash.target, ext);
  // A whip's curve: up and to the side while it flies, straightening as it bites
  _lm.lerpVectors(_ls, _lt, 0.5);
  _lm.y += (1 - ext * 0.7) * 1.3 + Math.sin(lash.t * 30 + lash.seed) * 0.15;
  const curve = new THREE.QuadraticBezierCurve3(_ls.clone(), _lm.clone(), _lt.clone());
  const geo = new THREE.TubeGeometry(curve, 28, 0.08, 8, false);
  // Taper toward the tip
  const pos = geo.attributes.position, ring = 9;
  for (let i = 0; i <= 28; i++) {
    const c = curve.getPoint(i / 28), k = 1 - 0.8 * (i / 28);
    for (let j = 0; j < ring; j++) {
      const v = i * ring + j;
      if (v >= pos.count) break;
      pos.setXYZ(v, c.x + (pos.getX(v) - c.x) * k, c.y + (pos.getY(v) - c.y) * k, c.z + (pos.getZ(v) - c.z) * k);
    }
  }
  lash.mesh.geometry.dispose();
  lash.mesh.geometry = geo;
  // Black ooze; it only burns crimson while she is Unbound
  if (buff.form > 0) { lashMat.emissive.setHex(0x9a0c26); lashMat.emissiveIntensity = 0.12 + 0.3 * Math.sin(lash.t * 20) ** 2; }
  else { lashMat.emissive.setHex(0x000000); lashMat.emissiveIntensity = 0; }
}

// Iai Counter: the stance answers a blow with a cut (dashing in if he is near)
function iaiCounter() {
  const ab = cls.ability;
  iaiT = 0;
  abilityCd = Math.min(abilityCd, ab.cooldown * 0.5); // a counter that lands comes back sooner, like every other counter
  iframes = Math.max(iframes, 0.45);
  hitstop = Math.max(hitstop, 0.1);
  showBanner('Iai Counter');
  sfx('crit', { vol: 1 });
  if (!boss.alive) return;
  const pp = player.position, d = Math.hypot(boss.pos.x - pp.x, boss.pos.z - pp.z);
  if (d > ab.reach) return;
  const to = new THREE.Vector3(boss.pos.x - pp.x, 0, boss.pos.z - pp.z).normalize();
  emitGlitter(new THREE.Vector3(pp.x, pp.y + 1, pp.z), [0xff6a6a, 0xffffff], 18, 2.4);
  player.teleport([boss.pos.x - to.x * 1.9, Math.max(0.2, pp.y), boss.pos.z - to.z * 1.9]);
  faceAttack(to);
  playAction('Sword_Dash', 1, 0.5);
  spells.hit('blade', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.3, boss.pos.z), camera, { color: 0xff6a6a, heavy: true });
  applyBossDamage(ab.dmg, ab.poise, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.3, boss.pos.z), true);
}
function tryDeflect() {
  if (!cls.deflect || !running || ended || !player.active || hurtT > 0 || deflectCd > 0 || dodgeT > 0 || healT > 0 || attack) return false;
  deflectT = cls.deflect.time;
  deflectCd = cls.deflect.cooldown;
  playAction('Sword_Block', 1, cls.deflect.time);
  sfx('dodge', { vol: 0.6, rate: 1.4 });
  return true;
}
// Shade: a thrown knife marks the foe; the next melee blow on a marked foe is a backstab from any side
let markT = 0;
function markBoss(t) {
  if (markT <= 0) {
    groundRing(new THREE.Vector3(boss.pos.x, 0, boss.pos.z), 2.2, FXC[2], 0.5);
    sfx('crit', { at: boss.pos, vol: 0.4, rate: 1.4 });
  }
  markT = t;
}
// Keep a leaping fighter out of the boss's body (his capsule is 1.3 m, hers about 0.5): a point inside is pushed
// out to his edge, on the side she came from. Above his head (y over 5.5) she may pass over him.
const LEAP_CLEAR = 2.1;
function clearOfBoss(x, z, from, y = 0) {
  if (!boss.alive || bossAway || y - boss.pos.y > 5.5) return [x, z];
  let dx = x - boss.pos.x, dz = z - boss.pos.z;
  const d = Math.hypot(dx, dz);
  if (d >= LEAP_CLEAR) return [x, z];
  if (d < 1e-3) { dx = from.x - boss.pos.x; dz = from.z - boss.pos.z; }
  const l = Math.hypot(dx, dz) || 1;
  let nx = boss.pos.x + dx / l * LEAP_CLEAR, nz = boss.pos.z + dz / l * LEAP_CLEAR;
  const r = Math.hypot(nx, nz);
  if (r > 29) { nx *= 29 / r; nz *= 29 / r; }
  return [nx, nz];
}
// The Rift Leap comes down: a ring of damage around the landing (any facing), a fissure and a shockwave
function riftLand(a) {
  const p = player.position, R = a.leap.radius;
  const [lx, lz] = clearOfBoss(a.leapTo.x, a.leapTo.z, a.leapFrom);
  a.leapTo.set(lx, a.leapTo.y, lz);
  player.teleport([lx, a.leapFrom.y, lz]);
  shakeAmt = Math.max(shakeAmt, 0.9);
  hitstop = Math.max(hitstop, 0.07);
  groundRing(new THREE.Vector3(p.x, 0, p.z), R, FXC[0], 0.5);
  groundRing(new THREE.Vector3(p.x, 0, p.z), R * 0.55, 0xffffff, 0.3);
  spells.hit('magic', new THREE.Vector3(p.x, 0.6, p.z), camera, { color: FXC[0], heavy: true });
  emitGlitter(new THREE.Vector3(p.x, 0.3, p.z), [FXC[0], FXC[1], FXC[2], FXC[3]], 40, 4.5);
  sfx(KIT.hit, { vol: 1, rate: 0.7, reverb: 0.4 });
  boss.hitMinionAt?.(p, R, a.dmg); hitHordeAt(p, R, a.dmg);
  if (!boss.alive) return;
  const dx = boss.pos.x - p.x, dz = boss.pos.z - p.z;
  if (Math.hypot(dx, dz) < R + 1.2 && Math.abs(boss.pos.y - p.y) < 3) {
    applyBossDamage(a.dmg, a.poise, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.2, boss.pos.z), true);
  }
}
function checkPlayerHit(a) {
  const p = player.position;
  const f = player.forward;
  relightNear(new THREE.Vector3(p.x + f.x * 1.2, 0, p.z + f.z * 1.2), a.range + 0.6); // strike a lamp post in the dark
  // Vorhal's flock: a swing cuts through every skeleton in front of it
  const minions = (boss.hitMinionsArc?.(p.x, p.z, f.x, f.z, a.range, a.dmg) || 0)
    + (horde && bossAway ? horde.hitArc(p.x, p.z, f.x, f.z, a.range, a.dmg * (1 + 0.12 * boon('edge'))) : 0);
  if (minions) {
    if (cls.blight) addBlight(a.blight ?? 1); // small foes feed the Plague Doctor's Blight too
    spells.hit(cls.hitStyle || (cls.weapon ? 'blade' : 'fist'), new THREE.Vector3(p.x + f.x * 1.4, p.y + 1.1, p.z + f.z * 1.4), camera, { color: cls.hitColor });
    sfx(KIT.hit, { vol: 0.6, gap: 0.05 });
  }
  if (!boss.alive) return minions > 0;
  const dx = boss.pos.x - p.x;
  const dz = boss.pos.z - p.z;
  if (!meleeInArc(dx, dz, boss.pos.y - p.y, f.x, f.z, a.range)) return minions > 0;
  let dmg = a.dmg;
  if (cls.backstab) {
    // behind = player sits outside the boss's front 120° cone; from the veil, every blow counts
    const bf = new THREE.Vector3(Math.sin(boss.yaw), 0, Math.cos(boss.yaw));
    const toP = new THREE.Vector3(-dx, 0, -dz).normalize();
    const behind = bf.dot(toP) < -0.3;
    if (behind || buff.veil > 0 || markT > 0) {
      if (!behind && buff.veil <= 0) markT = 0; // the mark is spent
      dmg *= cls.backstab;
      showBanner('Backstab');
      sfx('crit', { vol: 0.9 });
    }
  }
  if (counterT > 0 && cls.counter) {
    // Oathbound: the blow after a perfect dodge
    counterT = 0;
    dmg *= cls.counter.mul;
    showBanner('Oathbound Riposte');
    sfx('crit', { vol: 1 });
    hitstop = Math.max(hitstop, 0.08);
  }
  if (a.finisher) { hitstop = Math.max(hitstop, 0.065); shakeAmt = Math.max(shakeAmt, 0.4); }
  if (a.fx === 'jade') spells.hit('blade', new THREE.Vector3(p.x + dx * 0.6, p.y + 1.3, p.z + dz * 0.6), camera, { color: 0x5affb0, heavy: true });
  applyBossDamage(dmg, a.poise, a.finisher ? 'heavy' : a.kind, new THREE.Vector3(p.x + dx * 0.6, p.y + 1.3, p.z + dz * 0.6), true);
  if (cls.flow && boss.alive) {
    const before = flow;
    flow = Math.min(cls.flow.max, flow + 1);
    flowT = cls.flow.hold;
    if (flow === cls.flow.max && before < flow) showBanner('Flow State');
  }
  return true;
}

function applyBossDamage(dmg, poise, kind, at, melee, source = 'direct') {
  if (!boss.alive) return;
  if (buff.frenzy > 0) dmg *= 1.3;
  if (MUT.has('glass')) dmg *= 1.5;
  if (boon('edge')) dmg *= 1 + 0.12 * boon('edge');
  dmg *= kitDamageMul();
  if (MUT.has('iron')) poise *= 0.7;
  if (MUT.has('momentum') && source === 'direct') { dmg *= 1 + Math.min(0.6, 0.06 * momentum); momentum++; }
  if (sleepT > 0) dmg *= 1.25;
  const wasStaggered = boss.state === 'stagger';
  const dealt = boss.takeDamage(dmg, poise, source === 'direct');
  if (cls.blight && melee && source === 'direct' && dealt > 0) addBlight(attack?.blight ?? 1);
  if (source !== 'ultimate') earnUltimate('damage', dealt * (1 + 0.3 * boon('spark')));
  if (boon('leech') && source !== 'ultimate') hp = Math.min(MAX_HP, hp + dealt * 0.04 * boon('leech'));
  if (kitBuff.t > 0 && kitBuff.lifesteal && source !== 'ultimate') hp = Math.min(MAX_HP, hp + dealt * kitBuff.lifesteal);
  if (melee && cls.lifesteal) hp = Math.min(MAX_HP, hp + dealt * cls.lifesteal);
  if (melee && buff.form > 0 && ULT?.lifesteal) hp = Math.min(MAX_HP, hp + dealt * ULT.lifesteal); // Unbound feeds
  if (melee && buff.veil > 0 && ULT?.lifesteal) hp = Math.min(MAX_HP, hp + dealt * ULT.lifesteal); // the Ghoul feeds from the mist
  if (MUT.has('drought') && source !== 'ultimate') hp = Math.min(MAX_HP, hp + dealt * 0.06); // Drought: blows heal a little
  if (melee && buff.frenzy > 0) hp = Math.min(MAX_HP, hp + dealt * 0.1);
  sfx(KIT.hit, { at, vol: source === 'ultimate' ? 0.45 : kind === 'heavy' ? 1 : 0.75, rate: kind === 'heavy' ? 0.9 : 1, gap: 0.05, reverb: 0.3 });
  if (boss.lastCritical) sfx('crit', { at, vol: 1 });
  if (boss.alive && !wasStaggered && boss.state === 'stagger') sfx(boss.def?.sfx?.stagger, { at: boss.pos, vol: 1 });
  // A short contact pause for both fighters. Ranged volleys and thralls must not repeatedly stop time.
  if (melee && source === 'direct') hitstop = Math.max(hitstop, kind === 'heavy' ? 0.05 : 0.033);
  // What landed: a slash and sparks for blades, rakes for claws, a dust shockwave for fists (spells.js)
  if (melee) spells.hit(cls.hitStyle || (cls.weapon ? 'blade' : 'fist'), at, camera, { heavy: kind === 'heavy', color: cls.hitColor, roll: cls.slashRoll?.[attack?.clipName] });
  shakeAmt = Math.max(shakeAmt, kind === 'heavy' ? 0.45 : 0.2);
  spawnSparks(at, kind === 'heavy' ? 18 : 9);
  if (boss.lastCritical) showBanner('Critical Hit');
  if (!boss.alive) bossFelled();
}
// Every way a boss can die (a blow, a spell, a thrall) ends here: the next foe in a run, or victory
function bossFelled() {
  if (bossFelled.last === boss && bossFelled.at === gameTime) return;
  bossFelled.last = boss; bossFelled.at = gameTime;
  ach.bossFelled(boss.def.key, hp, MAX_HP, { longNight: wavesMode });
  showBanner('');
  sfx(boss.def?.sfx?.death, { at: boss.pos, vol: 1, reverb: 0.7 });
  audio.say(boss.def?.sfx?.voice.death);
  const more = gauntlet && (endless || gStage < gauntletOrder.length - 1);
  setTimeout(() => titleCard(more ? 'Foe Felled' : 'Great Foe Vanquished', boss.def.name, 'felled'), 900);
  if (more) gauntletNext();
  else endGame(true);
}

const bossCtx = {
  player: new THREE.Vector3(),
  // The boss sees a flask being drunk and may punish it (boss-ai.js)
  get healing() { return healT > 0 && !ended; },
  hurt: (dmg, from) => {
    // Veiled: his blows land where he last saw you; only standing there gets you hit
    if (buff.veil > 0 && Math.hypot(player.position.x - veilAnchor.x, player.position.z - veilAnchor.z) > 1.6) return false;
    const landed = hurtPlayer(dmg * depthMods().dmgMul * (MUT.has('glass') ? 1.5 : 1) * (1 - 0.12 * boon('ward')), from);
    if (landed) {
      momentum = 0;
      if (MUT.has('vampire') && boss.alive) boss.hp = Math.min(boss.maxHp, boss.hp + dmg * depthMods().dmgMul * 0.5);
    }
    return landed;
  },
  // Chip damage (burning ground, frost breath): no knockdown
  burn: dmg => {
    if (buff.veil > 0) return false;
    const hit = chipPlayer(dmg * depthMods().dmgMul * (MUT.has('glass') ? 1.5 : 1) * (1 - 0.12 * boon('ward')));
    if (hit && gameTime - (bossCtx.burnSfxT || 0) > 0.4) { bossCtx.burnSfxT = gameTime; sfx(boss.def.sfx?.impact.burn || 'hurt', { vol: 0.45, rate: 1.2 }); }
    return hit;
  },
  chill: n => addChill(n),
  pull: (x, z) => {
    pullFrom.copy(player.position);
    pullTo.set(x, 0, z);
    pullDur = pullT = 0.25;
  },
  breath: (pos, yaw, range, arc, y, color) => {
    for (let i = 0; i < 5; i++) {
      const a = yaw + (Math.random() - 0.5) * arc, d = 1.5 + Math.random() * range;
      const h = y * (1 - d / (range + 2)) + 0.3;
      emitGlitter(new THREE.Vector3(pos.x + Math.sin(a) * d, h, pos.z + Math.cos(a) * d), [color, 0xffffff, 0xbfefff], 1, 0.9);
    }
  },
  embers: (pos, r, color) => {
    const a = Math.random() * Math.PI * 2, d = Math.random() * r;
    emitGlitter(new THREE.Vector3(pos.x + Math.sin(a) * d, 0.2, pos.z + Math.cos(a) * d), [color, 0xffc060, 0xff2a08], 1, 0.7);
  },
  soul: (from, to, color) => {
    const k = Math.random();
    emitGlitter(new THREE.Vector3(THREE.MathUtils.lerp(from.x, to.x, k), 1 + Math.sin(k * Math.PI) * 2, THREE.MathUtils.lerp(from.z, to.z, k)), [color, 0xd8ffc8], 2, 0.6);
  },
  // Ossian: every light in the square goes out until a lamp is struck
  snuff: t => {
    darkT = t;
    arena.setDarkness?.(1);
    showBanner('The Lights Go Out');
    sfx(boss.def.sfx?.snuff, { vol: 1, reverb: 0.5 });
    shakeAmt = Math.max(shakeAmt, 0.4);
  },
  // Ossian's flare: blinding to whoever is looking at his head when it goes off
  flare: (head, m) => {
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    const to = head.clone().sub(camera.position);
    const d = to.length();
    const looking = d < m.range && camDir.dot(to.normalize()) > Math.cos(40 * Math.PI / 180);
    groundRing(new THREE.Vector3(head.x, 0, head.z), 6, 0xfff0c8, 0.5);
    sfx(boss.def.sfx?.flare, { at: head, vol: 1, reverb: 0.4 });
    if (looking && !ended) {
      blindT = m.blind;
      bossCtx.burn(m.dmg);
      showBanner('Blinded');
    } else showBanner('You Looked Away');
  },
  // Velmoor's time: the hourglass planted, shattered, or run out (he steps back to that moment)
  onTime: (kind, n = 0) => {
    const t = boss.def?.sfx?.time;
    if (t?.[kind]) sfx(t[kind], { at: kind === 'shatter' || kind === 'plant' ? boss.glass?.pos || boss.pos : boss.pos, vol: 1, reverb: 0.5, maxDur: 2.2 });
    if (kind === 'plant') { showBanner('Velmoor Turns the Hourglass'); toast('Shatter the hourglass before the sand runs out', 2600); }
    if (kind === 'shatter') showBanner('The Hourglass Shatters');
    if (kind === 'rewind') showBanner(n > 1 ? `Time Rewinds · ${Math.round(n)} Undone` : 'Time Rewinds');
  },
  // Noctael's gravity: a slow slide toward a black hole, added up each frame and applied once
  drift: (vx, vz, dt) => { gravDrift.x += vx * dt; gravDrift.z += vz * dt; },
  onVoid: kind => { if (kind === 'hole') showBanner('A Star Collapses'); if (kind === 'moons') toast('Jump or roll through the ring of moons', 1800); },
  onHarvest: n => showBanner(n > 1 ? `Vorhal Devours ${n} of His Flock` : 'Vorhal Devours His Flock'),
  shake: a => {
    shakeAmt = Math.max(shakeAmt, a);
  },
  sfx,
  // Boss sounds come from where he stands
  sound: (name, pos, opts) => sfx(name, { at: pos || boss.pos, vol: 0.95, reverb: 0.45, ...opts }),
  // Vorhal's flock: earth thrown up as one claws out of the ground, and a soulfire burst
  dust: pos => emitGlitter(new THREE.Vector3(pos.x, 0.3, pos.z), [0x4a3a2a, 0x6a5a40, 0x7aff5a], 18, 2),
  burst: (pos, color) => {
    groundRing(new THREE.Vector3(pos.x, 0, pos.z), 3, color, 0.5);
    spells.hit('magic', new THREE.Vector3(pos.x, 1, pos.z), camera, { color, heavy: true });
    emitGlitter(new THREE.Vector3(pos.x, 0.8, pos.z), [color, 0xd8ffc8, 0x1a3a12], 30, 3.5);
  },
  // Caelum turned a blow aside: make it read (his counter follows at once)
  onParry: pos => {
    showBanner('Parried');
    spawnSparks(new THREE.Vector3(pos.x, 1.6, pos.z), 18);
    hitstop = Math.max(hitstop, 0.08);
  },
  onPhase: () => {
    showBanner(boss.def.phaseText || `${boss.def.short} is Enraged`);
    audio.say(boss.def?.sfx?.voice.phase);
  },
  // Boss attacks shatter thralls caught in them
  area: (center, radius) => {
    for (const m of minions) {
      if (m.dying || m.hurtCd > 0 || Math.hypot(m.pos.x - center.x, m.pos.z - center.z) >= radius) continue;
      // Thralls survive a few blows before they shatter
      m.hits = (m.hits || 0) + 1;
      m.hurtCd = 0.6;
      spawnSparks(new THREE.Vector3(m.pos.x, 0.8, m.pos.z), 4);
      if (m.hits >= (m.cfg.toughness || 3)) killMinion(m);
    }
  },
};

function updateGame(dt) {
  simSteps++;
  boss.beginStep();
  if (!running) return;
  gameTime += dt;
  updatePlayer(dt);
  updateUlt(dt);
  updateAirAbilities(dt);
  updateBallForm(dt);
  // Keep player inside arena
  const p = player.position;
  if (buff.veil > 0) bossCtx.player.copy(veilAnchor);
  else bossCtx.player.set(p.x, p.y, p.z);
  if (bossAway) {
    updateWaves(dt);
  } else if (bossFreezeT > 0 && boss.alive) {
    // frozen in time / asleep
  } else if (introT > 0.8) {
    boss.mixer?.update(dt); // he waits, breathing, under his title
  } else if (!ended || !boss.alive) {
    boss.update(dt, bossCtx);
  }
  if (p.y < -10) player.teleport(SPAWN);
}

function updateEffects(dt) {
  if (!sparkN) { sparkMesh.count = 0; return; }
  const m = sparkMesh.instanceMatrix.array;
  let n = 0;
  for (let i = 0; i < sparkN; i++) {
    const life = sparkLife[i] - dt;
    if (life <= 0) continue;
    const a = i * 3, b = n * 3, o = n * 16;
    const vy = sparkVel[a + 1] - 18 * dt;
    const x = sparkPos[a] + sparkVel[a] * dt, y = sparkPos[a + 1] + vy * dt, z = sparkPos[a + 2] + sparkVel[a + 2] * dt;
    // live sparks are packed toward the front of the arrays as dead ones drop out
    sparkVel[b] = sparkVel[a]; sparkVel[b + 1] = vy; sparkVel[b + 2] = sparkVel[a + 2];
    sparkPos[b] = x; sparkPos[b + 1] = y; sparkPos[b + 2] = z;
    sparkLife[n] = life;
    const size = Math.min(1, life * 5); // shrink away over the last fifth of a second
    m[o] = size; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = size; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = size; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    n++;
  }
  sparkN = n;
  sparkMesh.count = n;
  sparkMesh.instanceMatrix.needsUpdate = true;
}

// The HUD is written to the page only when a value changes. Setting styles every frame (even to the same
// value) made the browser redo layout and repaint the full-screen red vignette 60 times a second.
const hudLast = {};
const hudEl = {
  hp: $('hp-fill'), st: $('st-fill'), flasks: $('flask-n'), boss: $('boss-fill'), poise: $('poise-fill'),
  vignette: $('vignette'), pause: $('pause'),
};
function hudSet(key, value, apply) {
  if (hudLast[key] === value) return;
  hudLast[key] = value;
  apply(value);
}
const pct = v => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 10; // tenths of a percent
function updateHud() {
  hudSet('hp', pct(hp / MAX_HP), v => { hudEl.hp.style.width = v + '%'; });
  hudSet('st', pct(staminaPool.value / MAX_ST), v => {
    hudEl.st.style.width = v + '%';
    hudEl.st.setAttribute('aria-valuenow', v);
  });
  hudSet('exhausted', staminaFailT > 0 || staminaPool.value < actionCost(cls.dodge.cost), v => hudEl.st.classList.toggle('exhausted', v));
  hudSet('flasks', flasks, v => { hudEl.flasks.textContent = v; });
  hudSet('boss', pct(bossAway ? horde.remaining / Math.max(1, horde.total) : boss.hp / boss.maxHp), v => { hudEl.boss.style.width = v + '%'; });
  hudSet('poise', pct(boss.poise / 100), v => { hudEl.poise.style.width = v + '%'; });
  updateUltHud();
  hudSet('hurt', Math.round(hurtFlash * 20) / 20, v => { hudEl.vignette.style.opacity = v; });
  hudSet('paused', running && !ended && !player.active && !choosingBoon, v => hudEl.pause.classList.toggle('hidden', !v));
}

// ---------- Loop ----------
const STEP = 1 / 60; // the simulation's fixed step (roseblox default)
let simSteps = 0;

// Frame pacing. A display refreshes at a fixed rate, but the frame times the browser reports jitter by a
// fraction of a millisecond. Fed straight into a fixed-step simulation, that jitter makes it run no step on
// some frames and two on others, which shows as judder on anything the simulation moves. So each frame's
// time is snapped to a whole number of display refreshes once the refresh rate is known.
const REFRESH_RATES = [30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];
const paceSamples = new Float32Array(30);
let paceCount = 0;
let refreshInterval = 0;
function pace(dt) {
  if (dt <= 0) return 0;
  paceSamples[paceCount++ % paceSamples.length] = dt;
  if (paceCount % paceSamples.length === 0) {
    const sorted = Array.from(paceSamples).sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    refreshInterval = 0;
    for (const hz of REFRESH_RATES) if (Math.abs(median * hz - 1) < 0.02) refreshInterval = 1 / hz;
  }
  if (!refreshInterval) return dt;
  const frames = Math.round(dt / refreshInterval);
  return frames >= 1 && Math.abs(dt - frames * refreshInterval) < refreshInterval * 0.25 ? frames * refreshInterval : dt;
}

// Performance overlay (F3 or `): frame rate, worst frame of the last half second, and scene cost
const perfEl = document.createElement('div');
perfEl.id = 'perf';
perfEl.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:50;font:11px/1.5 monospace;color:#9fffb0;background:rgba(0,0,0,.6);padding:4px 8px;white-space:pre;pointer-events:none;display:none';
document.body.appendChild(perfEl);
let perfOn = false, perfFrames = 0, perfWorst = 0, perfSince = 0;
window.addEventListener('keydown', e => {
  if (e.code !== 'F3' && e.code !== 'Backquote') return;
  e.preventDefault();
  perfOn = !perfOn;
  perfFrames = 0;
  perfWorst = 0;
  perfSince = performance.now();
  perfEl.style.display = perfOn ? 'block' : 'none';
});
function updatePerf(now, rawDt) {
  perfFrames++;
  perfWorst = Math.max(perfWorst, rawDt);
  if (now - perfSince < 500) return;
  const r = renderer.info.render;
  perfEl.textContent = `${Math.round(perfFrames * 1000 / (now - perfSince))} fps   worst ${(perfWorst * 1000).toFixed(1)} ms   display ${refreshInterval ? Math.round(1 / refreshInterval) + ' Hz' : '?'}\n`
    + `${r.calls} draws   ${Math.round(r.triangles / 1000)}k tris   ${renderer.info.programs.length} shaders`;
  perfFrames = 0;
  perfWorst = 0;
  perfSince = now;
}

const timer = new THREE.Timer();
const shakeOffset = new THREE.Vector3();
// One options object for every frame (a fresh object and closure per frame is avoidable garbage)
const advanceOptions = {
  paused: true,
  beforeStep: () => actionBuffer.take(gameTime, startAction),
  afterStep: () => updateGame(STEP),
};
let simLag = 0;       // simulated time not yet turned into a step (mirrors roseblox's accumulator)
let stepAlpha = 1;    // how far this frame sits between the last two steps
let wasPaused = true;
function frame(time) {
  timer.update(time);
  const rawDt = Math.max(0, timer.getDelta());
  const frameDt = Math.min(0.05, rawDt);
  // Waiting at the arena door the controller is not running yet: breathe in the idle rather than stand in the bind pose
  if (preFight && player.mixer) {
    const idle = heroClips.Idle || heroClips.idle;
    if (idle) { const a = player.mixer.clipAction(idle); if (!a.isRunning()) a.reset().play(); }
    player.mixer.update(frameDt);
  }
  let dt = pace(frameDt);
  const paused = !player.active;
  if (paused !== wasPaused) {
    wasPaused = paused;
    clearCombatInput();
    simLag = 0;
    // roseblox empties its accumulator whenever play resumes. Refill it to just under one step: with the
    // frame time snapped to the display, the drawn frame then always shows the step that just ran rather
    // than the one before it, which takes a 60th of a second off what you see after an input.
    if (!paused) dt += STEP * 0.9;
  }
  if (!paused && hitstop > 0) {
    const hold = Math.min(hitstop, frameDt);
    hitstop = Math.max(0, hitstop - hold);
    dt = Math.max(0, dt - hold);
  }
  advanceOptions.paused = paused;
  const before = simSteps;
  world.advance(dt, advanceOptions);
  if (paused) {
    stepAlpha = 1;
  } else {
    simLag = Math.max(0, simLag + dt - (simSteps - before) * STEP);
    if (simLag + 1e-10 >= STEP) simLag -= Math.floor((simLag + 1e-10) / STEP) * STEP;
    stepAlpha = Math.min(1, simLag / STEP);
  }
  if (player.active && !ended) dragSparks(frameDt);
  if (player.active || ended) {
    updateEffects(frameDt);
    spells.update(frameDt);
    vfx.update(frameDt);
    updateNovas(frameDt);
    updateQuadruped(dt);
  }
  updateCombatCamera();
  updateLockOn(frameDt);
  if (lockedOn) updateCombatCamera();
  introCamera(frameDt);
  updateAbilityHud();
  boss.present(stepAlpha);
  presentProjectiles(stepAlpha);
  { const e = camera.matrixWorld.elements; audio.update(camera.position.x, camera.position.z, e[0], e[2]); }
  updateBeastForm(paused ? 0 : dt);
  if (!paused) { updateLash(dt); empowerT = Math.max(0, empowerT - dt); }
  arena.update(frameDt, time / 1000, boss.phase === 2);
  updateHud();

  shakeAmt = Math.max(0, shakeAmt - frameDt * 2.5);
  shakeOffset.set((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(shakeAmt * 0.4);
  camera.position.add(shakeOffset);
  renderer.render(scene, camera);
  camera.position.sub(shakeOffset);
  if (perfOn) updatePerf(time, rawDt);
}

// Warm-up: compile every shader and upload every texture the fight can use while the loading text is
// still up. Anything left for later compiles in the middle of the fight, and on a cold start that is a
// freeze of up to a second (first beam, first spell, first hit spark).
async function warmUp() {
  // One of each pooled effect, parked in the scene so its shader is part of the compile
  for (const kind of Object.keys(FX_GEO)) fxDone(fxMesh(kind, 0xffffff));
  if (ULT?.type === 'legion') fxDone(fxMesh('tether', 0x5fffd0, 1));
  // This class's spell projectiles, and every hit effect, built once and parked (shaders compile with the rest)
  for (const p of [cls.light?.projectile, cls.heavy?.projectile].filter(Boolean)) {
    const g = spells.make(p);
    fxPark.add(g);
    spells.release(g);
  }
  const far = new THREE.Vector3(0, -200, 0);
  for (const style of ['blade', 'claw', 'fist', 'magic']) spells.hit(style, far, camera);
  const uploaded = new Set();
  const visit = o => {
    if (o.userData.inactiveBoss) return; // the boss that was not picked is never drawn
    for (const m of [].concat(o.material || [])) {
      for (const slot of TEXTURE_SLOTS) {
        const tex = m[slot];
        if (!tex?.isTexture || !tex.image || uploaded.has(tex)) continue;
        uploaded.add(tex);
        try { renderer.initTexture(tex); } catch (e) { /* uploads on first draw instead */ }
      }
    }
    for (const child of o.children) visit(child);
  };
  visit(scene);
  let compileTimeout;
  try {
    const compiling = renderer.compileAsync(scene, camera);
    renderer.getContext().flush();
    // Some embedded browsers never report parallel compilation complete until a draw submits it.
    // Finish that draw behind the loading screen instead of waiting forever for the ready button.
    await Promise.race([compiling, new Promise(resolve => { compileTimeout = setTimeout(resolve, 3000); })]);
  } catch (e) {
    try { renderer.compile(scene, camera); } catch (e2) { /* compiles on first draw instead */ }
  } finally {
    clearTimeout(compileTimeout);
  }
  // Draw two frames behind the loading screen so anything the compile pass missed is paid for now. Pooled
  // thralls stand under the floor for these frames: the shadow pass only compiles its shader for a caster
  // it has actually drawn.
  for (const rig of minionIdle) {
    rig.group.position.set(0, -4, 0);
    rig.group.visible = true;
  }
  if (beastForm) { beastForm.syncPose(); beastForm.root.visible = true; } // compile its shadow shader too
  for (let i = 0; i < 2; i++) {
    boss.present(1);
    renderer.render(scene, camera);
    await new Promise(resolve => {
      const fallback = setTimeout(() => { cancelAnimationFrame(paint); resolve(); }, 100);
      const paint = requestAnimationFrame(() => { clearTimeout(fallback); resolve(); });
    });
  }
  for (const rig of minionIdle) rig.group.visible = false;
  if (beastForm) beastForm.root.visible = false;
}
await warmUp();
preFight = true;
$('loading').textContent = `${cls.name} is ready.`;
$('play-btn').classList.remove('hidden');
renderer.setAnimationLoop(frame);

// Test hook for automated playtests: only present when the page is opened with ?debug
if (new URLSearchParams(location.search).has('debug')) window.__dbg = {
  audio,
  THREE, renderer, scene, camera, player, get boss() { return boss; }, cls, tryAttack, tryDodge, tryHeal, tryUlt, hurtPlayer, applyBossDamage, heroClips, clipDur, keys,
  requestAction, resetGame, get profile() { return profile; }, fight, get depth() { return depth; }, get introT() { return introT; },
  get musicSrc() { return music.src.split('/').pop(); }, get musicPlaying() { return !music.paused; },
  get liveFoes() { return Object.keys(liveFoes); }, get gauntletOrder() { return gauntletOrder; },
  get attack() { return attack; }, get attackClip() { return attackClip; }, get actionAnim() { return actionAnim; },
  get s() { return { hp, stamina: staminaPool.value, ultimate: ultMeter.value, dodgeT, healT, gameTime, running, ended, flasks, hurtT, hitstop, buffered: actionBuffer.kind }; },
  MUT, get momentum() { return momentum; },
  get beastForm() { return beastForm; },
  get horde() { return horde; }, tryAbilityC, get abilityCdC() { return abilityCdC; }, get kitBuff() { return kitBuff; }, get kitWard() { return kitWard; }, get kitHex() { return kitHex; }, get kitZones() { return kitZones; }, get lockFoe() { return lockFoe; }, get lockedOn() { return lockedOn; }, get lookLocked() { return lookLocked; }, get minions() { return minions; }, ach, siphonDir, cycleFoe, get wave() { return wave; }, get bossAway() { return bossAway; }, setFlasks(n) { flasks = n; },
  get sword() { return swordPivot; },
  playing() { return (player.mixer?._actions || []).filter(a => a.isRunning() && a.getEffectiveWeight() > 0.01).map(a => a.getClip().name + ':' + a.getEffectiveWeight().toFixed(2)).join(' '); },
  handBones() { const out = []; player.visual.traverse(o => { if (o.isBone && /Hand$/.test(o.name)) { let c = 0, p = o; while (p && p !== player.visual) { c++; p = p.parent; } out.push(o.name + '@' + c + ':' + o.uuid.slice(0, 4) + ':' + o.getWorldPosition(new THREE.Vector3()).toArray().map(v => v.toFixed(2)).join(',')); } }); return out.join(' | '); },
  handGap() { let r, l; player.visual.traverse(o => { if (o.isBone && o.name === 'RightHand') r = o; if (o.isBone && o.name === 'LeftHand') l = o; }); return r && l ? r.getWorldPosition(new THREE.Vector3()).distanceTo(l.getWorldPosition(new THREE.Vector3())) : -1; }, get twoHand() { return twoHand; }, get bladeEdge() { return bladeEdge; }, get weaponGrip() { return weaponBinding && gripHand(player.visual, weaponBinding.hand, 0, weaponBinding); }, get swordObj() { return sword; }, tryAbility, get abilityCd() { return abilityCd; },
  vest(id) { const v = Prog.VESTMENTS.find(x => x.id === id); applyVestment(player.visual, v); if (heroModel) vfx.attach(heroModel, id, cls.height, player.visual); },
  setStamina(v) { staminaPool.value = THREE.MathUtils.clamp(v, 0, MAX_ST); }, setHp(v) { hp = v; }, setUlt(v) { ultMeter.value = v; }, buff,
};
