import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createWorld, fitModel } from './rosie/roseblox.js';
import { buildArena } from './arena.js';
import { Boss, WARDEN, WITCH, BOSSES } from './boss.js';
import { attachWeapon } from './weapon-grip.js';
import { retargetClips, STRIKE, strikeClipTime } from './retarget.js';
import { CLASSES } from './classes.js';

const $ = id => document.getElementById(id);

// ---------- Renderer / scene ----------
const container = $('game-container');
const PIXEL = 3; // retro pixelation factor
const renderer = new THREE.WebGLRenderer({ antialias: false });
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
scene.fog = new THREE.FogExp2(0x2a2470, 0.014);
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 500);

window.addEventListener('resize', () => {
  renderer.setSize(Math.ceil(window.innerWidth / PIXEL), Math.ceil(window.innerHeight / PIXEL), false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

new THREE.TextureLoader().loadAsync('assets/starry-night-sky.webp').then(tex => {
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
  scene.environment = tex;
  scene.environmentIntensity = 0.9;
}).catch(() => {
  scene.background = new THREE.Color(0x1a1650);
});

// ---------- Audio ----------
const music = new Audio('assets/audio/boss-theme.mp3');
music.loop = true;
music.volume = 0.45;
const sounds = {
  hit: new Audio('assets/audio/sword-hit.mp3'),
  slam: new Audio('assets/audio/boss-slam.mp3'),
};
sounds.hit.volume = 0.7;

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
      ? event.target.closest('button#sel-prev, button#sel-next, button#sel-go')
      : null;
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return;
    playMenuButtonClick(button.id === 'sel-go');
  }, true);
}

// Title-screen music: one shared instance for character + boss select
const titleMusic = new Audio('assets/audio/crown_of_mirth_2026-11-14t154354.mp3');
titleMusic.loop = true;
titleMusic.volume = Math.max(0, Math.min(1, 0.35));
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
function sfx(name) {
  const s = sounds[name];
  if (!s) return;
  s.currentTime = 0;
  s.play().catch(() => {});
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
const loadModel = url => (modelCache[url] ||= loader.loadAsync(url).catch(() => null));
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
const MODEL_CACHE = 'dark-rooms-models-v1';
const cacheOpen = (async () => { try { return await caches.open(MODEL_CACHE); } catch (e) { return null; } })();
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
const arena = buildArena(scene, world, renderer);
const warden = new Boss(scene, world, bossGltf, bossSword, WARDEN);
let witchReady = null;
const getWitch = () => (witchReady ||= loadWitchFiles().then(([g, s]) => {
  const w = new Boss(scene, world, g, s, WITCH);
  w.setActive(false);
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
  const light = new THREE.PointLight(0xff3010, 60, 16, 1.8);
  light.position.y = 2.5;
  const group = new THREE.Group();
  group.add(points, streaks, ring, light);
  group.position.copy(boss.pos);
  scene.add(group);
  const PAL = {
    red: [0xff3a1a, 0xff2a10, 0xff2010, 0xff3010],
    purple: [0xa040ff, 0x9a30ff, 0x8a20ff, 0x9a40ff],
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
      light.intensity = 45 + 40 * pulse + Math.random() * 10;
      mat.size = 0.4 + 0.1 * pulse;
    },
  };
})();
// Menacing stance: sword-ready idle, slight forward hunch, eyes glowing
boss.play(boss.clips.Sword_Idle ? 'Sword_Idle' : 'Idle', { loop: true, fade: 0 });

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

// Idle clip for a fighter's preview: borrowed from its animation rig when it has one,
// otherwise its own idle. Computed once per fighter (download + retarget), then reused.
function prepareIdle(c) {
  const url = c.model;
  if (idleCache[url]) return idleCache[url];
  return (idleCache[url] = (async () => {
    const gltf = await cachedLoad(url);
    if (!gltf) return null;
    if (c.animSource) {
      const src = await cachedLoad(c.animSource);
      const srcIdle = src?.animations.find(a => a.name === 'Idle');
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

let lastSelT = 0;
let bossFocus = false, camZoom = 0;
const camLook = new THREE.Vector3();
renderer.setAnimationLoop(time => {
  if (!selecting) return;
  const dt = Math.min(0.05, (time - lastSelT) / 1000 || 0);
  lastSelT = time;
  // Smoothly push in toward the boss once a fighter has been chosen
  if (bossFocus) camZoom = Math.min(1, camZoom + dt * 0.6);
  const k = camZoom * camZoom * (3 - 2 * camZoom);
  const bp = boss.pos;
  camera.position.set(
    THREE.MathUtils.lerp(0.4, bp.x, k),
    THREE.MathUtils.lerp(1.6, bp.y + 2.4, k),
    THREE.MathUtils.lerp(12.6, bp.z + 7.5, k));
  camLook.set(
    THREE.MathUtils.lerp(0.2, bp.x, k),
    THREE.MathUtils.lerp(1.9, bp.y + 2.2, k),
    THREE.MathUtils.lerp(0, bp.z, k));
  camera.lookAt(camLook);
  aura.group.position.copy(bp);
  aura.setPalette(boss.def.key === 'witch' ? 'purple' : 'red');
  if (preview) {
    preview.obj.rotation.y += dt * 0.5;
    preview.mixer?.update(dt);
  }
  // Warden backdrop
  boss.mixer?.update(dt);
  boss.pose.rotation.x = 0.08 + Math.sin(time / 1000 * 1.3) * 0.02;
  for (const m of boss.mats) {
    m.emissive.setRGB(...boss.def.glow);
    m.emissiveIntensity = 0.25 + 0.15 * Math.sin(time / 1000 * 2.2);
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
    ['Stamina', c.stamina / 125, `${Math.round(c.stamina * 1.25)}`],
    ['Might', (c.light.dmg / c.light.cost) / 2.2, c.heavy.summon ? `${c.light.dmg} · summons` : `${c.light.dmg} / ${c.heavy.dmg}`],
    ['Speed', c.speed / 8.8, `${c.speed} m/s`],
    ['Evasion', c.dodge.iframes / 0.45, `${c.dodge.iframes.toFixed(2)}s i-frames`],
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
  startupLoading = false;
  selUi.forEach(id => $(id).classList.remove('hidden'));
  document.querySelector('.sel-hint').classList.remove('hidden');
}

const cls = await new Promise(resolve => {
  const list = Object.values(CLASSES);
  let idx = 0;
  let done = false;
  const update = () => {
    $('sel-name').textContent = list[idx].name;
    $('sel-count').textContent = `${idx + 1} / ${list.length}`;
    renderStats(list[idx]);
    showPreview(list[idx]);
  };
  const step = d => { if (done) return; idx = (idx + d + list.length) % list.length; update(); };
  const confirm = () => {
    if (done) return;
    done = true;
    ['sel-go', 'sel-prev', 'sel-next', 'sel-count', 'sel-story'].forEach(id => $(id).classList.add('hidden'));
    document.querySelector('.sel-hint').classList.add('hidden');
    preloadStopped = true; // give the chosen fighter all the bandwidth
    getWitch(); // start fetching the second boss while the player browses foes
    window.removeEventListener('keydown', onKey);
    resolve(list[idx]);
  };
  const onKey = e => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') step(-1);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') step(1);
    if (e.code === 'Enter' || e.code === 'Space') confirm();
  };
  $('sel-prev').onclick = () => step(-1);
  $('sel-next').onclick = () => step(1);
  $('sel-go').onclick = confirm;
  window.addEventListener('keydown', onKey);
  $('loading').textContent = '';
  update();
});
// Remove the preview figures before choosing the boss
previewToken++;
preview = null;
for (const p of Object.values(builtPreviews)) {
  p.then(b => { if (b) { scene.remove(b.obj); b.mixer?.stopAllAction(); } });
}

// ---------- Boss select: browse the bosses standing in the arena ----------
const bossObjs = { warden, witch: getWitch() };
bossFocus = true;
await new Promise(resolve => {
  let idx = 0;
  let done = false;
  let bossToken = 0;
  $('sel-panel').classList.add('hidden');
  document.querySelector('.sel-label').textContent = 'Choose Your Foe';
  ['sel-go', 'sel-prev', 'sel-next', 'sel-count', 'sel-story'].forEach(id => $(id).classList.remove('hidden'));
  document.querySelector('.sel-hint').classList.remove('hidden');
  const update = async () => {
    const def = BOSSES[idx];
    const token = ++bossToken;
    $('sel-name').textContent = def.epithet;
    $('sel-count').textContent = `${idx + 1} / ${BOSSES.length}`;
    $('sel-story').textContent = `${def.story} — ${def.style}`;
    $('sel-go').disabled = true;
    const spinner = setTimeout(() => $('sel-loading').classList.remove('hidden'), 120);
    const next = await bossObjs[def.key];
    clearTimeout(spinner);
    if (token !== bossToken) return;
    $('sel-loading').classList.add('hidden');
    $('sel-go').disabled = false;
    if (next !== boss) {
      for (const m of boss.mats) m.emissiveIntensity = 0;
      boss.setActive(false);
      boss = next;
      boss.setActive(true);
      boss.play(boss.def.idleClip && boss.clips[boss.def.idleClip] ? boss.def.idleClip : 'Idle', { loop: true, fade: 0 });
    }
  };
  const step = d => { if (done) return; idx = (idx + d + BOSSES.length) % BOSSES.length; update(); };
  const confirm = () => {
    if (done || $('sel-go').disabled) return;
    done = true;
    ['sel-go', 'sel-prev', 'sel-next', 'sel-count', 'sel-story'].forEach(id => $(id).classList.add('hidden'));
    document.querySelector('.sel-hint').classList.add('hidden');
    $('sel-name').textContent = `${cls.name} vs ${BOSSES[idx].short}`;
    $('loading').textContent = `Summoning the ${cls.name}...`;
    window.removeEventListener('keydown', onKey);
    resolve();
  };
  const onKey = e => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') step(-1);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') step(1);
    if (e.code === 'Enter' || e.code === 'Space') confirm();
  };
  $('sel-prev').onclick = () => step(-1);
  $('sel-next').onclick = () => step(1);
  $('sel-go').onclick = confirm;
  // Defer so the Enter/Space that picked the class doesn't also pick the boss
  setTimeout(() => window.addEventListener('keydown', onKey), 150);
  update();
});
$('boss-name').textContent = boss.def.name;
document.querySelector('#won p').textContent = `${boss.def.name} has fallen.`;

// Remove backdrop effects before the fight
scene.remove(previewLight);
scene.remove(aura.group);
boss.pose.rotation.x = 0;
for (const m of boss.mats) m.emissiveIntensity = 0;

const [heroGltf, swordGltf, ballGltf] = await Promise.all([
  loadModel(cls.model),
  cls.weapon ? loadModel(cls.weapon) : Promise.resolve(null),
  cls.ball ? loadModel(cls.ball) : Promise.resolve(null),
]);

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
      ...(cls.light?.clips || []), ...(cls.heavy?.clips || []), ...(cls.ult?.clip ? [cls.ult.clip] : [])];
    const srcClips = src.animations.filter(c => wanted.includes(c.name));
    const clips = retargetClips(src.scene, srcClips, heroGltf.scene, 30, refPoseFor(cls, src, heroGltf));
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

const SPAWN = [0, 0.2, 14];
const player = await world.addPlayer({
  camera,
  canvas: renderer.domElement,
  model: heroGltf,
  feet: SPAWN,
  height: cls.height,
  view: 'third',
  distance: 5.5 * Math.max(0.8, cls.height / 1.8),
  speed: cls.speed,
  runSpeed: cls.speed,
  jumpSpeed: 6.5,
  onAttack: () => tryAttack('light'),
});
selecting = false;
scene.add(player.root);
player.root.traverse(o => {
  if (o.isMesh) o.castShadow = true;
});
const heroModel = player.visual.children[0] || null;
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
  ? attachWeapon(player.visual, swordPivot, {
    grip: cls.grip, clips: heroGltf?.animations, aim: cls.gripAim,
  }) : null;
const swordInHand = !!weaponBinding;

// Clip durations so attack timing matches the animation
const clipDur = {};
const heroClips = {};
(heroGltf?.animations || []).forEach(c => {
  clipDur[c.name] = c.duration;
  heroClips[c.name] = c;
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

// Sparks
const sparkGeo = new THREE.SphereGeometry(0.06, 4, 3);
const sparkMat = new THREE.MeshBasicMaterial({ color: 0xcfe4ff, blending: THREE.AdditiveBlending, transparent: true });
let sparks = [];
function spawnSparks(at, count) {
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(sparkGeo, sparkMat);
    m.position.copy(at);
    scene.add(m);
    sparks.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 9, Math.random() * 7, (Math.random() - 0.5) * 9), life: 0.5 + Math.random() * 0.3 });
  }
}

// ---------- Game state ----------
const ATTACKS = {
  light: { dur: 0.55, hitAt: 0.22, ...cls.light },
  heavy: { dur: 1.0, hitAt: 0.58, ...cls.heavy },
};
const MAX_HP = cls.hp;
const MAX_ST = Math.round(cls.stamina * 1.25);
const MAX_FLASKS = cls.flasks || 3;
let running = false;
let ended = false;
let hp = MAX_HP;
let stamina = MAX_ST;
let staminaDelay = 0;
// Stamina: actions cost less than before; running dry leaves you exhausted until the bar refills
const ST_COST_MUL = 0.75;
const ST_REGEN = 38;        // per second once you stop acting
const ST_REGEN_DELAY = 0.6; // pause after an action before it refills
const ST_EXHAUST_DELAY = 1.0;
const ST_RECOVER = 0.5;     // exhausted until back to 50%
let exhausted = false;
function spendStamina(n) {
  stamina = Math.max(0, stamina - n);
  staminaDelay = ST_REGEN_DELAY;
  if (stamina <= 0) {
    exhausted = true;
    staminaDelay = ST_EXHAUST_DELAY;
  }
}
let flasks = MAX_FLASKS;
let revived = false;
let projectiles = [];
let attack = null;
let buffered = null;
let lightChain = 0;
let dodgeT = 0;
const DODGE_TIME = cls.dodge.time;
const DODGE_SPEED = cls.dodge.speed;
const SPEED = cls.speed;
const dodgeDir = new THREE.Vector3();
let lockedOn = false;
let lastDodgePress = -1;
let iframes = 0;
let healT = 0;
let healed = false;
let hurtFlash = 0;
let shakeAmt = 0;
let hitstop = 0;
let gameTime = 0;
const keys = {};

function tryAttack(kind) {
  if (!running || ended || !player.active) return;
  if (dodgeT > 0 || healT > 0) return;
  if (attack && attack.t < attack.dur * 0.6) {
    buffered = kind;
    return;
  }
  const cfg = ATTACKS[kind];
  if (exhausted || stamina <= 0) return;
  spendStamina(cfg.cost * ST_COST_MUL);
  lightChain = kind === 'light' ? lightChain + 1 : 0;
  attack = { ...cfg, kind, t: 0, hit: false, side: lightChain % 2 ? 1 : -1 };
  let clip;
  if (kind === 'light') {
    const list = cfg.clips;
    clip = resolveClip(list[(lightChain - 1) % list.length]) || pickClip(list);
  } else {
    clip = pickClip(cfg.clips);
  }
  if (clip && clipDur[clip]) {
    attack.dur = THREE.MathUtils.clamp(clipDur[clip] * 0.85, 0.45, 1.4);
    attack.hitAt = attack.dur * (cfg.projectile ? 0.4 : 0.45);
  }
  // Per-class swing speed: fast fighters recover sooner, heavy hitters commit longer
  const spd = cls.atkSpeed || 1;
  attack.dur /= spd;
  attack.hitAt /= spd;
  player.setMoveSpeed(1.2, 1.2);
  if (cfg.roll) {
    const r = cfg.roll;
    attack.dur = r.tuck + r.time + r.unroll;
    attack.hitAt = Infinity; // damage is dealt on contact while rolling
    attack.spin = 0;
    attack.sparkT = 0;
    const toBoss = new THREE.Vector3(boss.pos.x - player.position.x, 0, boss.pos.z - player.position.z);
    attack.rollDir = boss.alive && toBoss.lengthSq() > 0.01 ? toBoss.normalize() : aimDirection();
    iframes = Math.max(iframes, 0.35);
    if (ballFormK > 0.8) { attack.t = r.tuck; attack.spin = ballSpin; } // already a boulder: launch straight away
    spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), 10);
  }
  if (cfg.lunge) {
    attack.lungeDir = aimDirection();
    attack.lungeTime = cfg.lungeTime || 0.28;
    attack.homing = !!cfg.homing;
    if (cfg.homing && boss.alive) {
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
  if (clip) {
    releaseAttackClip();
    const action = playAction(clip, 1, attack.dur);
    // Retime the swing so the blade connects when the hit registers
    if (action && borrowedClips && STRIKE[clip] && Number.isFinite(attack.hitAt)) {
      action.timeScale = 0;
      attackClip = { action, attack, name: clip };
    }
  }
}

// ---------- Necromancer thralls ----------
let minions = [];
const minionGltf = cls.heavy?.summon ? await loadModel(cls.heavy.summon.model) : null;

function summonMinions(s) {
  // Respect the cap: the oldest thralls crumble to make room
  const alive = minions.filter(m => !m.dying);
  for (let i = 0; i < alive.length + s.count - s.max; i++) killMinion(alive[i]);
  const f = aimDirection();
  const side = new THREE.Vector3(-f.z, 0, f.x);
  for (let i = 0; i < s.count; i++) {
    const off = (i - (s.count - 1) / 2) * 1.8;
    const pos = new THREE.Vector3(player.position.x + f.x * 1.5 + side.x * off, 0, player.position.z + f.z * 1.5 + side.z * off);
    minions.push(makeMinion(s, pos));
    spawnSparks(new THREE.Vector3(pos.x, 0.5, pos.z), 10);
  }
  showBanner('Rise, Thralls');
}

function makeMinion(s, pos) {
  const group = new THREE.Group();
  let mixer = null;
  const clips = {};
  if (minionGltf) {
    const inst = SkeletonUtils.clone(minionGltf.scene);
    group.add(fitModel(inst, { height: s.height }));
    mixer = new THREE.AnimationMixer(inst);
    minionGltf.animations.forEach(c => { clips[c.name] = c; });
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
  group.position.set(pos.x, -1.2, pos.z);
  scene.add(group);
  return { group, mixer, clips, pos, cfg: s, life: s.life, cd: 0.6, t: 0, pending: -1, dying: false, cur: '', curA: null };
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
    if (m.life <= 0 || !boss.alive) { killMinion(m); continue; }
    // Claw up out of the ground
    m.group.position.y = Math.min(0, -1.2 + m.t * 2.4);
    if (m.t < 0.5) continue;
    const dx = boss.pos.x - m.pos.x;
    const dz = boss.pos.z - m.pos.z;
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
      if (m.pending < 0 && dist < 3.2 && boss.alive) {
        boss.takeDamage(m.cfg.dmg, m.cfg.poise);
        addUltCharge(0.5); // thrall blows count as half a hit
        hp = Math.min(MAX_HP, hp + m.cfg.heal);
        spawnSparks(new THREE.Vector3(m.pos.x + dx * 0.4, 1.4, m.pos.z + dz * 0.4), 3);
        if (!boss.alive) endGame(true);
      }
    }
    m.group.position.x = m.pos.x;
    m.group.position.z = m.pos.z;
  }
  minions = minions.filter(m => {
    if (m.dying && m.t > 2) {
      scene.remove(m.group);
      return false;
    }
    return true;
  });
}

// Direction toward the boss when locked or roughly facing it, else camera forward
function aimDirection() {
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  f.y = 0;
  f.normalize();
  const toBoss = new THREE.Vector3(boss.pos.x - player.position.x, 0, boss.pos.z - player.position.z);
  const d = toBoss.length();
  toBoss.normalize();
  if (lockedOn || (d < 30 && f.dot(toBoss) > 0.5)) return toBoss;
  return f;
}

// ---------- Projectiles (mage / necromancer) ----------
const projGeo = new THREE.SphereGeometry(1, 10, 8);
function castProjectiles(a) {
  const p = a.projectile;
  const base = aimDirection();
  for (let i = 0; i < p.count; i++) {
    const spread = p.count > 1 ? (i - (p.count - 1) / 2) * 0.5 : 0;
    const dir = base.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), spread);
    const mat = new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(projGeo, mat);
    mesh.scale.setScalar(p.size);
    const light = new THREE.PointLight(p.color, 6, 6, 2);
    mesh.add(light);
    mesh.position.set(player.position.x + dir.x * 0.8, player.position.y + 1.3 * hs, player.position.z + dir.z * 0.8);
    scene.add(mesh);
    if (p.dust) mesh.visible = i === 0;
    projectiles.push({ mesh, vel: dir.multiplyScalar(p.speed).setY(p.dust ? 3 : 1.5), speed: p.speed, homing: p.homing, dmg: a.dmg, poise: a.poise, life: 3.5, kind: a.kind, delay: i * 0.08, fx: p });
  }
  if (p.dust) emitGlitter(new THREE.Vector3(player.position.x + base.x, player.position.y + 1.3 * hs, player.position.z + base.z), p.dust, 14, 3);
}

// ---------- Glitter: tiny drifting sparkles (fairy pixie dust) ----------
const glitterGeo = new THREE.OctahedronGeometry(1, 0);
const glitterMats = {};
const glitterMat = c => (glitterMats[c] ||= new THREE.MeshBasicMaterial({ color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
let glitter = [];
function emitGlitter(pos, colors, n, spd = 1.5) {
  for (let i = 0; i < n && glitter.length < 600; i++) {
    const m = new THREE.Mesh(glitterGeo, glitterMat(colors[(Math.random() * colors.length) | 0]));
    m.position.copy(pos);
    const s = 0.04 + Math.random() * 0.07;
    m.scale.setScalar(s);
    scene.add(m);
    glitter.push({ m, s, t: 0, life: 0.5 + Math.random() * 0.7,
      v: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.3) * 2, (Math.random() - 0.5) * 2).multiplyScalar(spd) });
  }
}
function updateGlitter(dt) {
  glitter = glitter.filter(g => {
    g.t += dt;
    if (g.t >= g.life) { scene.remove(g.m); return false; }
    g.v.y -= 1.2 * dt;
    g.v.multiplyScalar(1 - 1.5 * dt);
    g.m.position.addScaledVector(g.v, dt);
    g.m.rotation.y += dt * 9;
    const k = g.t / g.life;
    g.m.scale.setScalar(g.s * (1 - k) * (0.6 + 0.4 * Math.sin(g.t * 30)));
    return true;
  });
}
function bloomBurst(pos, fx) {
  const b = fx.bloom;
  emitGlitter(pos, fx.dust, 60, 6);
  groundRing(new THREE.Vector3(pos.x, 0, pos.z), b.radius, fx.color, 0.6);
  // Blossom petals: a flat flower of light that opens and fades
  for (let i = 0; i < 6; i++) {
    const petal = new THREE.Mesh(new THREE.CircleGeometry(1, 16), glowMat(fx.dust[i % fx.dust.length], 0.8));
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

function updateProjectiles(dt) {
  const target = new THREE.Vector3(boss.pos.x, boss.pos.y + 2.6, boss.pos.z);
  for (const pr of projectiles) {
    pr.life -= dt;
    if (pr.delay > 0) {
      pr.delay -= dt;
      continue;
    }
    pr.mesh.visible = true;
    if (pr.fx?.dust) {
      emitGlitter(pr.mesh.position, pr.fx.dust, pr.fx.bloom ? 3 : 1, 0.6);
      pr.mesh.scale.setScalar(pr.fx.size * (1 + 0.25 * Math.sin(pr.life * 40)));
    }
    if (boss.alive && pr.homing) {
      const want = target.clone().sub(pr.mesh.position).normalize().multiplyScalar(pr.speed);
      pr.vel.lerp(want, Math.min(1, pr.homing * dt));
    }
    pr.mesh.position.addScaledVector(pr.vel, dt);
    pr.mesh.rotation.y += dt * 8;
    if (boss.alive && pr.mesh.position.distanceTo(target) < 2.0) {
      pr.life = 0;
      // Multi-shot volleys (fairy dust) share one hit's worth of ultimate charge
      applyBossDamage(pr.dmg, pr.poise, pr.kind, pr.mesh.position.clone(), false, 1 / (pr.fx?.count || 1));
      if (pr.fx?.bloom) bloomBurst(pr.mesh.position.clone(), pr.fx);
      else if (pr.fx?.dust) emitGlitter(pr.mesh.position, pr.fx.dust, 10, 3);
    }
  }
  projectiles = projectiles.filter(pr => {
    if (pr.life <= 0) {
      scene.remove(pr.mesh);
      pr.mesh.material.dispose();
      return false;
    }
    return true;
  });
}

const hasClips = !!(heroGltf && heroGltf.animations && heroGltf.animations.length);
// The clip behind the current action (attack, roll, flask). Its recovery is often longer than the
// action itself, so once the player has control back and starts moving, blend out of it instead of
// sliding around in a leftover pose. Standing still lets it play out.
let actionAnim = null; // { name, freeAt }
// Attack clip being driven frame by frame (see strikeClipTime); handed back to the mixer afterwards
let attackClip = null; // { action, attack, name }

// Plays a one-shot body clip and returns its mixer action (null when there is nothing to play)
function playClip(name, speed = 1) {
  actionAnim = null;
  if (!hasClips) return null;
  const resolved = resolveClip(name);
  if (!resolved) return null;
  try {
    const restart = player.animation === resolved;
    player.playAnimation(resolved);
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
function playAction(name, speed, freeIn) {
  const action = playClip(name, speed);
  if (action) actionAnim = { name: resolveClip(name), freeAt: gameTime + freeIn };
  return action;
}
function updateActionAnim() {
  if (!actionAnim) return;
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
  if (!running || ended || !player.active || dodgeT > 0 || healT > 0) return false;
  if (exhausted || stamina <= 0 || !player.grounded) return false;
  spendStamina(cls.dodge.cost * 0.6 * ST_COST_MUL);
  attack = null;
  buffered = null;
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
  if (dir.lengthSq() < 0.01) dir.copy(f).negate();
  dir.normalize();
  dodgeDir.copy(dir);
  // Let the roll exceed walking speed so input doesn't eat the impulse
  player.setMoveSpeed(DODGE_SPEED, DODGE_SPEED);
  player.setVelocity([dir.x * DODGE_SPEED, 0.5, dir.z * DODGE_SPEED]);
  dodgeT = DODGE_TIME;
  iframes = cls.dodge.iframes;
  const rollDur = clipDur[resolveClip('Roll')];
  const rollSpeed = borrowedClips && rollDur
    ? THREE.MathUtils.clamp(rollDur * ROLL_UP_AT / (DODGE_TIME + ROLL_GRACE), 1, 2) : 1;
  playAction('Roll', rollSpeed, DODGE_TIME + ROLL_GRACE);
  return true;
}

// ---------- Lock-on ----------
const lockMarker = new THREE.Mesh(
  new THREE.SphereGeometry(0.12, 8, 6),
  new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })
);
lockMarker.renderOrder = 999;
lockMarker.visible = false;
scene.add(lockMarker);

function updateLockOn(dt) {
  if (lockedOn && (!boss.alive || ended || boss.pos.distanceTo(player.position) > 40)) lockedOn = false;
  lockMarker.visible = lockedOn;
  if (!lockedOn) return;
  lockMarker.position.set(boss.pos.x, boss.pos.y + 3.2, boss.pos.z);
  lockMarker.scale.setScalar(1 + Math.sin(gameTime * 6) * 0.15);
  if (!player.active) return;
  // Steer the camera so the boss stays centered
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  const tx = boss.pos.x - camera.position.x;
  const tz = boss.pos.z - camera.position.z;
  const fl = Math.hypot(f.x, f.z) || 1;
  const fx = f.x / fl;
  const fz = f.z / fl;
  const yawErr = Math.atan2(fx * tz - fz * tx, fx * tx + fz * tz);
  const ty = boss.pos.y + 2 - camera.position.y;
  const wantPitch = THREE.MathUtils.clamp(Math.atan2(ty, Math.hypot(tx, tz)) - 0.12, -0.35, 0.15);
  const pitchErr = wantPitch - Math.asin(THREE.MathUtils.clamp(f.y, -1, 1));
  const k = 1 - Math.exp(-10 * dt);
  player.look((yawErr * k) / 0.0025, (-pitchErr * k * 0.5) / 0.0025);
}

function tryHeal() {
  if (!running || ended || flasks <= 0 || healT > 0 || dodgeT > 0 || attack) return;
  flasks--;
  healT = 1.1;
  healed = false;
  player.setMoveSpeed(1.5, 1.5);
  playAction('Consume', 1, 1.1);
}

let lastEvadeFx = -1;
function hurtPlayer(rawDmg, from) {
  if (ended) return;
  if (iframes > 0) {
    // Hit landed inside the roll's i-frames: show a small "evaded" glint so the timing reads clearly
    if (dodgeT > 0 && gameTime - lastEvadeFx > 0.25) {
      lastEvadeFx = gameTime;
      const p = player.position;
      spawnSparks(new THREE.Vector3(p.x, p.y + 1 * hs, p.z), 6);
    }
    return;
  }
  let dmg = rawDmg * (1 - (cls.armor || 0));
  if (buff.aegis > 0) dmg *= 0.5;   // Knight: holy aegis
  if (buff.stone > 0) dmg *= 0.4;   // Golem: rune-hardened skin
  hp = Math.max(0, hp - dmg);
  if (hp <= 0 && cls.revive && !revived) {
    // Revenant: bones reassemble once
    revived = true;
    hp = MAX_HP * 0.4;
    iframes = 2;
    attack = null;
    shakeAmt = Math.max(shakeAmt, 0.8);
    showBanner('Bones Reassemble');
    spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 1, player.position.z), 30);
    return;
  }
  hurtFlash = 1;
  shakeAmt = Math.max(shakeAmt, 0.6);
  sfx('hit');
  const p = player.position;
  const away = new THREE.Vector3(p.x - from.x, 0, p.z - from.z).normalize().multiplyScalar(9);
  player.setVelocity([away.x, 3, away.z]);
  iframes = 0.5;
  attack = null;
  playClip(hp <= 0 ? 'Death01' : 'Hit_Chest'); // hp already has this hit taken off
  healT = 0;
  player.setMoveSpeed(SPEED, SPEED);
  spawnSparks(new THREE.Vector3(p.x, p.y + 1.2, p.z), 10);
  if (hp <= 0) endGame(false);
}

function showBanner(text) {
  const b = $('banner');
  b.textContent = text;
  b.style.opacity = 1;
  setTimeout(() => {
    b.style.opacity = 0;
  }, 2200);
}

function endGame(won) {
  ended = true;
  setTimeout(() => {
    player.pause();
    if (document.pointerLockElement) document.exitPointerLock();
    $(won ? 'won' : 'died').classList.remove('hidden');
  }, won ? 4000 : 1800);
}

function resetGame() {
  hp = MAX_HP;
  stamina = MAX_ST; exhausted = false;
  flasks = MAX_FLASKS;
  revived = false;
  projectiles.forEach(pr => scene.remove(pr.mesh));
  projectiles = [];
  minions.forEach(m => scene.remove(m.group));
  minions = [];
  attack = null;
  buffered = null;
  dodgeT = 0;
  healT = 0;
  iframes = 0;
  ended = false;
  resetUlt();
  boss.reset();
  releaseAttackClip();
  actionAnim = null;
  player.stopAnimation(); // get up off the floor
  player.teleport(SPAWN);
  player.setMoveSpeed(SPEED, SPEED);
}

// ---------- Air abilities (Samurai double jump, Fairy float) ----------
let airJumpUsed = false;
let floatT = 0;
let floatFx = 0;
function updateAirAbilities(dt) {
  if (player.grounded) {
    airJumpUsed = false;
    floatT = 0;
    return;
  }
  // Fairy: holding Space while airborne keeps her drifting gently upward for a short while
  if (cls.float && keys.Space && floatT < cls.float.time && !ended && dodgeT <= 0) {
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
// The ultimate charges by landing hits on the boss (ULT_HITS hits fills it)
const ULT_HITS = 20;
let ultCharge = 0;
let ultLock = 0; // hits from the ultimate itself don't recharge it
let ultFlash = 0;
function addUltCharge(n) {
  if (!ULT || ultLock > 0 || ultCharge >= ULT_HITS) return;
  const was = ultCharge;
  ultCharge = Math.min(ULT_HITS, ultCharge + n);
  if (was < ULT_HITS && ultCharge >= ULT_HITS) {
    ultFlash = 1;
    showBanner('Ultimate Ready · Press F');
  }
}
let bossFreezeT = 0; // boss is frozen in time (Samurai) or asleep (Fairy)
let sleepT = 0;
const buff = { aegis: 0, frenzy: 0, stone: 0 };
const ultFx = [];
const strikes = [];
let auraLight = null;
let sleepOrb = null;

function addFx(mesh, life, fn) {
  scene.add(mesh);
  ultFx.push({ mesh, t: 0, life, fn });
  return mesh;
}
function disposeObj(o) {
  scene.remove(o);
  o.traverse(c => {
    c.geometry?.dispose();
    c.material?.dispose();
  });
}
const glowMat = (color, opacity = 0.9) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

function groundRing(pos, radius, color, life, inner = 0.82) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(inner, 1, 48), glowMat(color));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(pos.x, 0.12, pos.z);
  return addFx(ring, life, (k, f) => {
    f.mesh.scale.setScalar(0.3 + radius * (1 - (1 - k) * (1 - k)));
    f.mesh.material.opacity = 0.9 * (1 - k);
  });
}
function beam(pos, radius, color, life) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.3, 30, 20, 1, true), glowMat(color, 0.85));
  m.position.set(pos.x, 15, pos.z);
  return addFx(m, life, (k, f) => {
    f.mesh.scale.set(1 - k * 0.7, 1, 1 - k * 0.7);
    f.mesh.material.opacity = 0.85 * (1 - k);
  });
}

// A telegraphed hit: marker on the ground, then an impact after `delay` seconds
function spawnStrike(o) {
  const s = { t: 0, track: false, offset: new THREE.Vector3(), poise: 0, ...o };
  s.pos = s.pos ? s.pos.clone() : boss.pos.clone().add(s.offset);
  s.marker = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), glowMat(s.color, 0.6));
  s.marker.rotation.x = -Math.PI / 2;
  s.marker.scale.setScalar(s.radius);
  scene.add(s.marker);
  if (s.kind === 'meteor') {
    s.rock = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), glowMat(s.color, 1));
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
    disposeObj(s.marker);
    if (s.rock) disposeObj(s.rock);
    strikes.splice(i, 1);
    if (s.kind === 'beam') beam(s.pos, s.radius * 0.6, s.color, 0.6);
    groundRing(s.pos, s.radius * 1.3, s.color, 0.5);
    spawnSparks(new THREE.Vector3(s.pos.x, 0.8, s.pos.z), 14);
    shakeAmt = Math.max(shakeAmt, s.shake ?? 0.35);
    if (s.onImpact) s.onImpact(s);
    if (boss.alive && Math.hypot(boss.pos.x - s.pos.x, boss.pos.z - s.pos.z) < s.radius + 1.3 && boss.pos.y < 3) {
      applyBossDamage(s.dmg, s.poise, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 1.5, boss.pos.z), false);
    }
  }
}

function setAura(color, intensity) {
  if (!auraLight) {
    auraLight = new THREE.PointLight(color, 0, 9, 1.5);
    auraLight.position.y = cls.height * 0.6;
    player.visual.add(auraLight);
  }
  auraLight.color.setHex(color);
  auraLight.userData.base = intensity;
}

function tryUlt() {
  if (!ULT || !running || ended || !player.active || ultCharge < ULT_HITS || dodgeT > 0 || healT > 0) return;
  ultCharge = 0;
  ultLock = 5;
  attack = null;
  buffered = null;
  iframes = Math.max(iframes, 0.8);
  if (ULT.clip) playClip(ULT.clip);
  showBanner(ULT.name);
  sfx('slam');
  const p = player.position;
  const here = new THREE.Vector3(p.x, 0, p.z);
  switch (ULT.type) {
    case 'judgment': { // Knight
      buff.aegis = 6;
      setAura(0xffe6a0, 18);
      beam(here, 0.9, 0xffe6a0, 0.7);
      for (let i = 0; i < 3; i++) spawnStrike({ kind: 'beam', delay: 0.6 + i * 0.45, radius: 2.4, dmg: 35, poise: 25, color: 0xffd98a, track: true, shake: 0.5 });
      break;
    }
    case 'cuts': { // Samurai
      bossFreezeT = 1.6;
      iframes = 2.2;
      groundRing(here, 6, 0xff4060, 0.5);
      for (let i = 0; i < 7; i++) {
        spawnStrike({
          kind: 'slash', delay: 0.25 + i * 0.17, radius: 1.6, dmg: 15, poise: 8, color: 0xff6080, track: true, shake: 0.25,
          onImpact: s => {
            // blink to a new side of the boss and leave a crimson slash streak through him
            const a = Math.random() * Math.PI * 2;
            player.teleport([s.pos.x + Math.cos(a) * 2.4, Math.max(0.2, boss.pos.y + 0.2), s.pos.z + Math.sin(a) * 2.4]);
            const slash = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.18), glowMat(0xff3355, 1));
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
      spawnStrike({ kind: 'slash', delay: 0.25 + 7 * 0.17 + 0.2, radius: 3, dmg: 25, poise: 30, color: 0xffffff, track: true, shake: 0.7,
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
        spawnStrike({ kind: 'meteor', delay: 0.6 + i * 0.25, radius: 2, dmg: 12, poise: 6, color: i % 2 ? 0x9fd0ff : 0xc090ff,
          track: true, offset: new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r), shake: 0.3 });
      }
      break;
    }
    case 'legion': { // Necromancer
      const s = cls.heavy?.summon;
      if (s) summonMinions({ ...s, count: 5, max: 7, life: 18 });
      groundRing(here, 7, 0x5fffd0, 0.8);
      if (boss.alive) {
        // Soul siphon: a ghostly tether drains the boss
        const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
        const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x5fffd0, transparent: true, blending: THREE.AdditiveBlending }));
        addFx(line, 1.4, (k, f) => {
          const pos = f.mesh.geometry.attributes.position;
          pos.setXYZ(0, player.position.x, player.position.y + 1.2, player.position.z);
          pos.setXYZ(1, boss.pos.x, boss.pos.y + 2, boss.pos.z);
          pos.needsUpdate = true;
          f.mesh.material.opacity = 1 - k;
          if (Math.random() < 0.4) spawnSparks(new THREE.Vector3().lerpVectors(player.position, boss.pos, Math.random()).setY(1.5), 1);
        });
        applyBossDamage(40, 20, 'heavy', new THREE.Vector3(boss.pos.x, boss.pos.y + 2, boss.pos.z), false);
        hp = Math.min(MAX_HP, hp + MAX_HP * 0.25);
      }
      setTimeout(() => showBanner('Rise, Legion'), 50);
      break;
    }
    case 'quake': { // Golem
      buff.stone = 6;
      setAura(0xff8a30, 22);
      for (let i = 0; i < 3; i++) {
        spawnStrike({ kind: 'quake', pos: here, delay: 0.3 + i * 0.45, radius: 6 + i * 1.5, dmg: 35, poise: 35, color: 0xff8a30, shake: 0.9,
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
        sleepOrb = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glowMat(0x9fb8ff, 0.25));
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
    case 'frenzy': { // Werewolf
      buff.frenzy = 8;
      setAura(0xff2020, 30);
      stamina = MAX_ST; exhausted = false;
      groundRing(here, 8, 0xff2020, 0.9);
      beam(here, 1.2, 0xff2020, 0.9);
      break;
    }
  }
}

function updateUlt(dt) {
  if (!ULT) return;
  ultLock = Math.max(0, ultLock - dt);
  ultFlash = Math.max(0, ultFlash - dt);
  bossFreezeT = Math.max(0, bossFreezeT - dt);
  sleepT = Math.max(0, sleepT - dt);
  for (const k in buff) buff[k] = Math.max(0, buff[k] - dt);
  if (buff.frenzy > 0) stamina = MAX_ST;
  updateStrikes(dt);
  for (let i = ultFx.length - 1; i >= 0; i--) {
    const f = ultFx[i];
    f.t += dt;
    const k = Math.min(1, f.t / f.life);
    f.fn(k, f);
    if (k >= 1) {
      disposeObj(f.mesh);
      ultFx.splice(i, 1);
    }
  }
  if (sleepOrb) {
    sleepOrb.position.set(boss.pos.x, boss.pos.y + boss.def.height * 0.5, boss.pos.z);
    sleepOrb.scale.setScalar(boss.def.height * 0.6 * (1 + 0.04 * Math.sin(gameTime * 3)));
    if (Math.random() < dt * 6) spawnSparks(new THREE.Vector3(boss.pos.x, boss.pos.y + boss.def.height, boss.pos.z), 1);
    if (sleepT <= 0 || !boss.alive) {
      disposeObj(sleepOrb);
      sleepOrb = null;
    }
  }
  if (auraLight) {
    const on = buff.aegis > 0 || buff.frenzy > 0 || buff.stone > 0;
    const target = on ? auraLight.userData.base * (0.8 + 0.2 * Math.sin(gameTime * 10)) : 0;
    auraLight.intensity += (target - auraLight.intensity) * Math.min(1, dt * 8);
  }
}

function resetUlt() {
  ultCharge = 0;
  ultLock = 0;
  bossFreezeT = sleepT = 0;
  for (const k in buff) buff[k] = 0;
  strikes.forEach(s => { disposeObj(s.marker); if (s.rock) disposeObj(s.rock); });
  strikes.length = 0;
  ultFx.forEach(f => disposeObj(f.mesh));
  ultFx.length = 0;
  if (sleepOrb) { disposeObj(sleepOrb); sleepOrb = null; }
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
  const ready = ultCharge >= ULT_HITS;
  el.classList.toggle('ready', ready);
  el.classList.toggle('flash', ultFlash > 0);
  el.querySelector('.ult-fill').style.width = `${(ultCharge / ULT_HITS) * 100}%`;
  const key = el.querySelector('.ult-key');
  const txt = ready ? 'PRESS F' : `${Math.floor(ultCharge)} / ${ULT_HITS} HITS`;
  if (key.textContent !== txt) key.textContent = txt;
}

// ---------- Input ----------
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'KeyF' && !e.repeat) tryUlt();
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
    if (!tryDodge()) lastDodgePress = gameTime; // buffer it briefly
  }
  if (e.code === 'KeyR') tryHeal();
  // Samurai: second jump in mid-air
  if (e.code === 'Space' && !e.repeat && running && !ended && cls.doubleJump && !player.grounded && !airJumpUsed && dodgeT <= 0) {
    airJumpUsed = true;
    const v = player.velocity;
    player.setVelocity([v.x, 7, v.z]);
    playClip('Jump_Start');
    spawnSparks(new THREE.Vector3(player.position.x, player.position.y + 0.2, player.position.z), 8);
  }
  if (e.code === 'KeyQ' && !e.repeat && running && !ended) {
    lockedOn = !lockedOn && boss.alive;
  }
});
window.addEventListener('keyup', e => {
  keys[e.code] = false;
});
renderer.domElement.addEventListener('mousedown', e => {
  if (e.button === 2) tryAttack('heavy');
});

$('loading').textContent = `${cls.name} is ready.`;
$('play-btn').classList.remove('hidden');
document.querySelectorAll('.change-class').forEach(btn => {
  btn.onclick = () => {
    music.pause(); // back to the title: it restarts with the title music
    location.reload();
  };
});
$('play-btn').onclick = () => {
  $('title').classList.add('hidden');
  $('hp-bar').style.width = Math.min(100, 55 + (MAX_HP / 170) * 45) + '%';
  ['hud-top', 'boss-hud', 'controls'].forEach(id => $(id).classList.remove('hidden'));
  if (cls.doubleJump && !$('controls').dataset.extra) $('controls').innerHTML += '<br>Space in air: double jump';
  if (cls.float && !$('controls').dataset.extra) $('controls').innerHTML += '<br>Hold Space: float';
  if (cls.ballForm && !$('controls').dataset.extra) $('controls').innerHTML += '<br>Hold Space: boulder form (faster, rams the boss)<br>RMB: boulder charge';
  if (ULT && !$('controls').dataset.extra) $('controls').innerHTML += `<br>F: ultimate (${ULT.name})`;
  $('controls').dataset.extra = '1';
  running = true;
  stopTitleMusic(); // hand over to the boss theme
  music.play().catch(() => {});
  player.start();
  showBanner(boss.def.name);
};
$('resume-btn').onclick = () => player.start();
document.querySelectorAll('.retry').forEach(btn => {
  btn.onclick = () => {
    $('died').classList.add('hidden');
    $('won').classList.add('hidden');
    resetGame();
    player.start();
  };
});

// ---------- Update ----------
function updatePlayer(dt) {
  iframes = Math.max(0, iframes - dt);
  hurtFlash = Math.max(0, hurtFlash - dt * 2);
  staminaDelay -= dt;
  if (staminaDelay <= 0 && !attack && dodgeT <= 0) {
    stamina = Math.min(MAX_ST, stamina + ST_REGEN * (exhausted ? 1.3 : 1) * dt);
    if (exhausted && stamina >= MAX_ST * ST_RECOVER) exhausted = false;
  }
  $('st-fill').classList.toggle('exhausted', exhausted);
  updateProjectiles(dt);
  updateGlitter(dt);
  updateMinions(dt);

  // Buffered dodge input
  if (lastDodgePress >= 0 && gameTime - lastDodgePress < 0.25 && dodgeT <= 0.08) {
    if (dodgeT > 0) dodgeT = 0;
    if (tryDodge()) lastDodgePress = -1;
  }

  // Dodge roll: sustain the burst, then ease out
  if (dodgeT > 0) {
    dodgeT -= dt;
    const elapsed = DODGE_TIME - dodgeT;
    if (elapsed < 0.3) {
      const s = DODGE_SPEED * (1 - elapsed * 1.2);
      player.setVelocity([dodgeDir.x * s, player.velocity.y, dodgeDir.z * s]);
    }
    if (dodgeT <= 0 && !attack && healT <= 0) player.setMoveSpeed(SPEED, SPEED);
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
    if (healT <= 0) player.setMoveSpeed(SPEED, SPEED);
  }

  // Attacks
  trailMat.opacity = Math.max(0, trailMat.opacity - dt * 6);
  if (attack) {
    attack.t += dt;
    const a = attack;
    const wind = a.hitAt * 0.7;
    if (a.rollDir) updateRollCharge(a, dt);
    if (a.lungeDir) {
      const LT = a.lungeTime || 0.28;
      if (a.t < LT) {
        if (a.homing && boss.alive) { // keep curving toward the boss during the pounce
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
        trail.rotation.z = a.kind === 'light' ? a.side * 0.6 : 0;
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
      trail.rotation.z = a.kind === 'light' ? a.side * 0.6 : 0;
    } else {
      const p = Math.min(1, (a.t - a.hitAt - 0.1) / (a.dur - a.hitAt - 0.1));
      swordPivot.rotation.x = THREE.MathUtils.lerp(2.0, REST_X, p);
      swordPivot.rotation.z = THREE.MathUtils.lerp(swordPivot.rotation.z, 0, p);
    }
    if (!a.hit && a.t >= a.hitAt) {
      a.hit = true;
      if (a.summon) summonMinions(a.summon);
      else if (a.projectile) castProjectiles(a);
      else if (a.nova) castNova(a);
      else checkPlayerHit(a);
    }
    if (a.t >= a.dur) {
      attack = null;
      if (!swordInHand) swordPivot.rotation.set(REST_X, 0, 0);
      player.setMoveSpeed(SPEED, SPEED);
      if (buffered) {
        const k = buffered;
        buffered = null;
        tryAttack(k);
      } else {
        lightChain = 0;
      }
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
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.7, 1, 48),
    new THREE.MeshBasicMaterial({ color: n.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  );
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
      scene.remove(n.ring);
      n.ring.geometry.dispose();
      n.ring.material.dispose();
      novas.splice(i, 1);
    }
  }
}

// ---------- Golem: hold Space to curl into a boulder and roll around ----------
let ballForm = false;
let ballFormK = 0;
let ballSpin = 0;
let spaceHeldT = 0;
let ballHitCd = 0;
function updateBallForm(dt) {
  const bf = cls.ballForm;
  if (!bf || !ballPivot) return;
  spaceHeldT = keys.Space ? spaceHeldT + dt : 0;
  ballHitCd = Math.max(0, ballHitCd - dt);
  const want = running && !ended && hp > 0 && player.active && spaceHeldT > bf.holdTime && !attack && dodgeT <= 0 && healT <= 0;
  if (want !== ballForm) {
    ballForm = want;
    spawnSparks(new THREE.Vector3(player.position.x, player.position.y + ballRadius, player.position.z), want ? 12 : 8);
    if (!want && !attack && dodgeT <= 0 && healT <= 0) player.setMoveSpeed(SPEED, SPEED);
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
      player.setVelocity([-dx / d * 6, 3, -dz / d * 6]);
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
    // Home gently toward the boss while barreling forward
    if (boss.alive) {
      const want = new THREE.Vector3(boss.pos.x - player.position.x, 0, boss.pos.z - player.position.z);
      if (want.lengthSq() > 0.01) a.rollDir.lerp(want.normalize(), Math.min(1, dt * 3)).normalize();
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
      sfx('slam');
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
  if (a && !a.projectile) {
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

function checkPlayerHit(a) {
  if (!boss.alive) return;
  const p = player.position;
  const dx = boss.pos.x - p.x;
  const dz = boss.pos.z - p.z;
  const dist = Math.hypot(dx, dz);
  if (dist - 1.5 > a.range) return;
  if (Math.abs(boss.pos.y - p.y) > 3) return;
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  const ang = Math.abs(Math.atan2(f.x * dz - f.z * dx, f.x * dx + f.z * dz));
  if (ang > 1.4 && dist > 2.2) return;
  let dmg = a.dmg;
  if (cls.backstab) {
    // behind = player sits outside the boss's front 120° cone
    const bf = new THREE.Vector3(Math.sin(boss.yaw), 0, Math.cos(boss.yaw));
    const toP = new THREE.Vector3(-dx, 0, -dz).normalize();
    if (bf.dot(toP) < -0.3) {
      dmg *= cls.backstab;
      showBanner('Backstab');
    }
  }
  applyBossDamage(dmg, a.poise, a.kind, new THREE.Vector3(p.x + dx * 0.6, p.y + 1.3, p.z + dz * 0.6), true);
}

function applyBossDamage(dmg, poise, kind, at, melee, charge = 1) {
  if (!boss.alive) return;
  addUltCharge(charge);
  const wasStagger = boss.state === 'stagger';
  if (buff.frenzy > 0) dmg *= 1.5;
  if (sleepT > 0) dmg *= 1.5;
  const dealt = boss.takeDamage(dmg, poise);
  if (melee && cls.lifesteal) hp = Math.min(MAX_HP, hp + dealt * cls.lifesteal);
  if (melee && buff.frenzy > 0) hp = Math.min(MAX_HP, hp + dealt * 0.35);
  sfx('hit');
  hitstop = kind === 'heavy' ? 0.12 : 0.06;
  shakeAmt = Math.max(shakeAmt, kind === 'heavy' ? 0.45 : 0.2);
  spawnSparks(at, kind === 'heavy' ? 18 : 9);
  if (wasStagger) showBanner('Critical Hit');
  if (!boss.alive) {
    showBanner('');
    endGame(true);
  }
}

const bossCtx = {
  player: new THREE.Vector3(),
  hurt: hurtPlayer,
  shake: a => {
    shakeAmt = Math.max(shakeAmt, a);
  },
  sfx,
  onPhase: () => showBanner('The Warden is Enraged'),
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
  if (!running) return;
  gameTime += dt;
  updatePlayer(dt);
  updateUlt(dt);
  // Keep player inside arena
  const p = player.position;
  bossCtx.player.set(p.x, p.y, p.z);
  if (hitstop > 0) {
    hitstop -= dt;
  } else if (bossFreezeT > 0 && boss.alive) {
    // frozen in time / asleep
  } else if (!ended || !boss.alive) {
    boss.update(dt, bossCtx);
  }
  if (p.y < -10) player.teleport(SPAWN);
}

function updateEffects(dt) {
  for (const s of sparks) {
    s.life -= dt;
    s.v.y -= 18 * dt;
    s.m.position.addScaledVector(s.v, dt);
  }
  sparks = sparks.filter(s => {
    if (s.life <= 0) {
      scene.remove(s.m);
      return false;
    }
    return true;
  });
}

function updateHud() {
  $('hp-fill').style.width = (hp / MAX_HP) * 100 + '%';
  $('st-fill').style.width = (Math.max(0, stamina) / MAX_ST) * 100 + '%';
  $('flask-n').textContent = flasks;
  $('boss-fill').style.width = (boss.hp / boss.maxHp) * 100 + '%';
  $('poise-fill').style.width = boss.poise + '%';
  updateUltHud();
  $('vignette').style.boxShadow = `inset 0 0 220px rgba(160,0,0,${hurtFlash * 0.8})`;
  const paused = running && !ended && !player.active;
  $('pause').classList.toggle('hidden', !paused);
}

// ---------- Loop ----------
const timer = new THREE.Timer();
const shakeOffset = new THREE.Vector3();
renderer.setAnimationLoop(time => {
  timer.update(time);
  const dt = Math.min(0.05, Math.max(0, timer.getDelta()));
  world.advance(dt, {
    paused: !player.active,
    afterStep: step => updateGame(typeof step === 'number' ? step : (step && step.dt) || 1 / 60),
  });
  if (player.active || ended) {
    updateEffects(dt);
  }
  updateLockOn(dt);
  updateAirAbilities(dt);
  updateBallForm(dt);
  updateNovas(dt);
  updateQuadruped(dt);
  arena.update(dt, time / 1000, boss.phase === 2);
  updateHud();

  shakeAmt = Math.max(0, shakeAmt - dt * 2.5);
  shakeOffset.set((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(shakeAmt * 0.4);
  camera.position.add(shakeOffset);
  renderer.render(scene, camera);
  camera.position.sub(shakeOffset);
});
// __TEMP_DEBUG_HOOK__ (removed before hand-off)
window.__dbg = {
  THREE, renderer, scene, camera, player, boss, cls, tryAttack, tryDodge, tryHeal, tryUlt, hurtPlayer, applyBossDamage, heroClips, clipDur, keys,
  get attack() { return attack; }, get attackClip() { return attackClip; }, get actionAnim() { return actionAnim; },
  get s() { return { hp, stamina, dodgeT, healT, gameTime, running, ended, flasks }; },
  setStamina(v) { stamina = v; exhausted = false; }, setHp(v) { hp = v; },
};
