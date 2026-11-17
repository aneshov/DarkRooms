// Temporary dev tool: shows an animation-source rig next to the game character that borrows its clips,
// built with the game's own retarget / Boss / grip code, and measures how far the two poses differ.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fitModel } from './rosie/roseblox.js';
import { attachWeapon, sourceWeaponFrame } from './weapon-grip.js';
import { retargetClips as retargetNew } from './retarget.js';
import { retargetClips as retargetOld } from './_baseline_rosebud_original/retarget.js';
import { CLASSES } from './classes.js';
import { Boss, WARDEN, WITCH } from './boss.js';
import { Boss as BossOld, WARDEN as WARDEN_OLD, WITCH as WITCH_OLD } from './_baseline_rosebud_original/boss.js';

const label = document.getElementById('label');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2b2f38);
scene.add(new THREE.HemisphereLight(0xffffff, 0x404654, 2.4));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 8, 6);
scene.add(sun);
const grid = new THREE.GridHelper(40, 40, 0x59607a, 0x3a4050);
scene.add(grid);
const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.05, 200);
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const load = url => loader.loadAsync(url);
const stubWorld = { addBody: () => ({ moveTo() {} }) };
// lab.old = true rebuilds characters with the original Rosebud retargeting, for before/after comparisons
let useOld = false;
const retargetClips = (src, clips, tgt, ref) => useOld ? retargetOld(src, clips, tgt, 30, ref || false) : retargetNew(src, clips, tgt, 30, ref || null);

const key = n => n.replace(/mixamorig:?/i, '').toLowerCase();
function boneMap(root) {
  const m = {};
  root.traverse(o => { if (o.isBone && !m[key(o.name)]) m[key(o.name)] = o; });
  return m;
}
// Segment list: [label, bone, child]. Spine uses hierarchy (first bone child chain), not names.
function segments(root) {
  const b = boneMap(root);
  const segs = [];
  for (const s of ['left', 'right']) {
    segs.push([s + 'UpperArm', b[s + 'arm'], b[s + 'forearm']]);
    segs.push([s + 'ForeArm', b[s + 'forearm'], b[s + 'hand']]);
    segs.push([s + 'Thigh', b[s + 'upleg'], b[s + 'leg']]);
    segs.push([s + 'Shin', b[s + 'leg'], b[s + 'foot']]);
    segs.push([s + 'Clavicle', b[s + 'shoulder'], b[s + 'arm']]);
  }
  const neck = b.neck;
  segs.push(['torso', b.hips, neck]);
  segs.push(['neckHead', neck, b.head]);
  segs.push(['shoulderLine', b.leftarm, b.rightarm]);
  segs.push(['hipLine', b.leftupleg, b.rightupleg]);
  return segs.filter(s => s[1] && s[2]);
}
const wp = o => o.getWorldPosition(new THREE.Vector3());
// Character frame from the rest pose: right = left arm -> right arm, up = world up
function frameOf(root) {
  const b = boneMap(root);
  const right = wp(b.rightarm).sub(wp(b.leftarm)).setY(0).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const fwd = new THREE.Vector3().crossVectors(right, up).normalize();
  return new THREE.Matrix4().makeBasis(right, up, fwd).invert();
}

let cur = null;
let gen = 0;
function clear() {
  if (!cur) return;
  for (const o of cur.objects) scene.remove(o);
  cur = null;
}

function actor(root, mixRoot, clips) {
  const mixer = new THREE.AnimationMixer(mixRoot);
  const byName = {};
  clips.forEach(c => { byName[c.name] = c; });
  return { root, mixRoot, mixer, clips: byName, segs: null, frame: null };
}
function pin(clips) {
  clips.forEach(c => c.tracks.forEach(t => {
    if (/hips\.position$/i.test(t.name)) {
      const v = t.values;
      for (let i = 0; i < v.length; i += 3) { v[i] = v[0]; v[i + 2] = v[2]; }
    }
  }));
  return clips;
}

// Share the game's grip code so inspection matches the actual fight.
function attachPlayerWeapon(cls, visual, weaponGltf, clips) {
  const pivot = new THREE.Group();
  pivot.add(fitModel(weaponGltf.scene, { height: cls.weaponH }));
  attachWeapon(visual, pivot, { grip: cls.grip, clips, aim: cls.gripAim });
  return pivot;
}

async function show(name, { gap } = {}) {
  const my = ++gen;
  clear();
  label.textContent = 'loading ' + name;
  const objects = [];
  let src, tgt, height, boss = null;
  if (name === 'witch' || name === 'warden') {
    const def = name === 'witch' ? (useOld ? WITCH_OLD : WITCH) : (useOld ? WARDEN_OLD : WARDEN);
    height = def.height;
    let gltf, weapon, animSrc;
    if (name === 'witch') {
      const [a, staff, skin] = await Promise.all([
        load('assets/models/hollow-witch-boss.glb'),
        load('assets/models/Meshy_AI_ps2_hollow_witch_staf_1114151256_texture.glb'),
        load('assets/models/Meshy_AI_ps2_hollow_witch_rigged_20261114_animated_mixamo_All_animation.glb')]);
      animSrc = a; weapon = staff; gltf = skin;
      const clips = retargetClips(animSrc.scene, animSrc.animations, skin.scene);
      skin.animations = clips;
    } else {
      const [skin, a, sword] = await Promise.all([
        load('assets/models/ps2_boss_knight_rigged.glb'),
        load('assets/models/violet-warden-boss.glb'),
        load('assets/models/ps2_boss_greatsword.glb')]);
      animSrc = a; weapon = sword; gltf = skin;
      const wanted = ['Idle', 'Walk', 'Run', 'Sword_Regular_A', 'Sword_Regular_B', 'Sword_Regular_C', 'Sword_Attack', 'Sword_Dash',
        'NinjaJump_Start', 'NinjaJump_Land', 'Sword_Idle', 'Spell_Simple_Shoot', 'Spell_Simple_Enter', 'OverhandThrow', 'Hit_Knockback', 'Death01'];
      skin.animations = retargetClips(animSrc.scene, animSrc.animations.filter(c => wanted.includes(c.name)), skin.scene);
      // Same measurement the game makes (main.js), so the lab shows the in-game grip
      if (!useOld) skin.weaponFrame = sourceWeaponFrame(animSrc.scene, skin.scene,
        animSrc.animations.find(c => c.name === 'Idle'), skin.animations.find(c => c.name === 'Idle'));
    }
    if (my !== gen) return null;
    boss = new (useOld ? BossOld : Boss)(scene, stubWorld, gltf, weapon, def);
    boss.pos.set(gap ?? height * 0.55, 0, 0);
    boss.yaw = 0;
    boss.state = 'dead'; // no hover offset in sync()
    boss.sync();
    boss.root.position.copy(boss.pos);
    objects.push(boss.root, boss.circle);
    tgt = actor(boss.root, boss.mixer.getRoot(), Object.values(boss.clips));
    tgt.mixer = boss.mixer;
    // Same order as the game: idle stance evaluated, then one render so the grip calibrates
    if (useOld) {
      // The original calibrated the warden's sword on the first rendered frame of the fight:
      // 1/60 s into the 0.25 s fade from the rest pose into Idle
      boss.mixer.update(1 / 60);
    } else {
      boss.play(boss.def.idleClip || 'Idle', { loop: true, fade: 0 });
      boss.mixer.update(1 / 60);
    }
    renderer.render(scene, camera);
    const srcRoot = fitModel(animSrc.scene, { height });
    srcRoot.position.set(-(gap ?? height * 0.55), 0, 0);
    scene.add(srcRoot);
    objects.push(srcRoot);
    src = actor(srcRoot, animSrc.scene, pin(animSrc.animations.map(c => c.clone())));
  } else {
    const cls = CLASSES[name];
    if (!cls) throw new Error('unknown ' + name);
    height = cls.height;
    const [skin, a, weapon] = await Promise.all([load(cls.model), load(cls.animSource), cls.weapon ? load(cls.weapon) : null]);
    if (my !== gen) return null;
    const ref = cls.refPose ? { src: a.animations.find(c => c.name === cls.refPose[0]), tgt: skin.animations.find(c => c.name === cls.refPose[1]) } : null;
    const clips = retargetClips(a.scene, a.animations, skin.scene, ref && ref.src && ref.tgt ? ref : null);
    pin(clips);
    const tgtRoot = fitModel(skin.scene, { height });
    tgtRoot.position.set(gap ?? height * 0.6, 0, 0);
    scene.add(tgtRoot);
    objects.push(tgtRoot);
    if (weapon) attachPlayerWeapon(cls, tgtRoot, weapon, clips);
    tgt = actor(tgtRoot, skin.scene, clips);
    const srcRoot = fitModel(a.scene, { height });
    srcRoot.position.set(-(gap ?? height * 0.6), 0, 0);
    scene.add(srcRoot);
    objects.push(srcRoot);
    src = actor(srcRoot, a.scene, pin(a.animations.map(c => c.clone())));
  }
  for (const act of [src, tgt]) {
    act.mixer.stopAllAction();
    act.root.updateMatrixWorld(true);
  }
  // Frames and segments are measured in each rig's untouched rest pose
  restPose(src); restPose(tgt);
  src.frame = frameOf(src.root); tgt.frame = frameOf(tgt.root);
  src.segs = segments(src.root); tgt.segs = segments(tgt.root);
  cur = { name, src, tgt, boss, objects, height, clip: null, t: 0 };
  cam('front');
  pose(boss?.def.idleClip || 'Idle', 0);
  return { name, height, clips: Object.keys(tgt.clips).length };
}

function restPose(act) {
  if (!act.rest) {
    act.rest = [];
    act.mixRoot.traverse(o => { if (o.isBone) act.rest.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
  }
  act.mixer.stopAllAction();
  for (const [o, p, q, s] of act.rest) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  act.root.updateMatrixWorld(true);
}

function setPose(act, clipName, t) {
  restPose(act);
  if (!clipName) return 0;
  const clip = act.clips[clipName] || act.clips[clipName + '_L'];
  if (!clip) return -1;
  const a = act.mixer.clipAction(clip);
  a.reset();
  a.setLoop(THREE.LoopOnce, 1);
  a.clampWhenFinished = true;
  a.setEffectiveWeight(1);
  a.play();
  a.time = Math.min(clip.duration - 1e-4, Math.max(0, t));
  act.mixer.update(0);
  act.root.updateMatrixWorld(true);
  return clip.duration;
}

// t is a fraction 0..1 of the clip when frac is true
function pose(clipName, t = 0, frac = false) {
  if (!cur) return null;
  const ds = [cur.src, cur.tgt].map(act => {
    const clip = clipName && (act.clips[clipName] || act.clips[clipName + '_L']);
    return setPose(act, clipName, frac && clip ? t * clip.duration : t);
  });
  cur.clip = clipName; cur.t = t;
  label.textContent = `${cur.name}   left: animation source   right: in-game character\n${clipName || 'REST'}  t=${frac ? (t * 100).toFixed(0) + '%' : t.toFixed(2) + 's'}  dur=${ds[0].toFixed ? ds[0].toFixed(2) : ds[0]}`;
  draw();
  return ds;
}

function dirs(act) {
  const out = {};
  for (const [name, a, b] of act.segs) out[name] = wp(b).sub(wp(a)).normalize().transformDirection(act.frame);
  return out;
}
const deg = (a, b) => THREE.MathUtils.radToDeg(a.angleTo(b));

// Angular difference per limb segment between the source pose and the retargeted pose
function metrics(clipNames, samples = 12) {
  if (!cur) return null;
  const names = clipNames || [null];
  const res = {};
  for (const n of names) {
    const row = {};
    const count = n ? samples : 1;
    for (let i = 0; i < count; i++) {
      const f = count > 1 ? i / (count - 1) : 0;
      const d = pose(n, f, true);
      if (n && d.some(x => x < 0)) { row.missing = true; break; }
      const a = dirs(cur.src), b = dirs(cur.tgt);
      for (const k of Object.keys(a)) {
        if (!b[k]) continue;
        const e = deg(a[k], b[k]);
        row[k] = Math.max(row[k] || 0, e);
      }
    }
    for (const k of Object.keys(row)) if (typeof row[k] === 'number') row[k] = Math.round(row[k]);
    res[n || 'REST'] = row;
  }
  return res;
}

function cam(view = 'front', { focus = 'both', dist, yOff = 0 } = {}) {
  if (!cur) return;
  const h = cur.height;
  const cx = focus === 'tgt' ? cur.tgt.root.position.x : focus === 'src' ? cur.src.root.position.x : 0;
  const target = new THREE.Vector3(cx, h * 0.52 + yOff, 0);
  const d = dist ?? (focus === 'both' ? h * 3.6 : h * 2.4);
  const yaw = { front: 0, back: Math.PI, left: -Math.PI / 2, right: Math.PI / 2, fl: -Math.PI / 4, fr: Math.PI / 4, bl: -Math.PI * 0.75, br: Math.PI * 0.75 }[view] ?? 0;
  if (view === 'top') camera.position.set(cx, h * 0.5 + d, 0.01);
  else camera.position.set(cx + Math.sin(yaw) * d, h * 0.62 + yOff, Math.cos(yaw) * d);
  camera.lookAt(target);
  draw();
}
function draw() { renderer.render(scene, camera); }

// World-space info about the weapon and hand of the in-game character (for grip checks)
function gripInfo() {
  if (!cur) return null;
  const b = boneMap(cur.tgt.root);
  const hand = b.righthand, fore = b.rightforearm;
  const out = { hand: wp(hand).toArray().map(v => +v.toFixed(2)), forearmDir: wp(hand).sub(wp(fore)).normalize().toArray().map(v => +v.toFixed(2)) };
  const pivot = cur.tgt.root.getObjectByName('WeaponGrip') || cur.boss?.weaponPivot;
  if (pivot) {
    pivot.updateMatrixWorld(true);
    const y = new THREE.Vector3(0, 1, 0).transformDirection(pivot.matrixWorld);
    out.weaponAxis = y.toArray().map(v => +v.toFixed(2));
    out.weaponAt = new THREE.Vector3().setFromMatrixPosition(pivot.matrixWorld).toArray().map(v => +v.toFixed(2));
  }
  return out;
}

// Contact sheet: several poses (and views) of the current character in one image.
// tiles: [[clip, fraction, view?], ...]
const sheetCanvas = document.createElement('canvas');
sheetCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:none;background:#2b2f38';
document.body.appendChild(sheetCanvas);
function sheet(tiles, { cols = 4, focus = 'both', view = 'front', dist, yOff } = {}) {
  if (!tiles) { sheetCanvas.style.display = 'none'; return; }
  const W = window.innerWidth, H = window.innerHeight;
  const rows = Math.ceil(tiles.length / cols);
  const tw = Math.floor(W / cols), th = Math.floor(H / rows);
  sheetCanvas.width = W; sheetCanvas.height = H;
  const ctx = sheetCanvas.getContext('2d');
  ctx.fillStyle = '#2b2f38'; ctx.fillRect(0, 0, W, H);
  renderer.setSize(tw, th, false);
  camera.aspect = tw / th; camera.updateProjectionMatrix();
  tiles.forEach(([clip, f, v], i) => {
    pose(clip, f ?? 0, true);
    cam(v || view, { focus, dist, yOff });
    const x = (i % cols) * tw, y = Math.floor(i / cols) * th;
    ctx.drawImage(renderer.domElement, 0, 0, tw, th, x, y, tw, th);
    ctx.strokeStyle = '#000'; ctx.strokeRect(x + 0.5, y + 0.5, tw - 1, th - 1);
    ctx.fillStyle = '#fff'; ctx.font = '12px monospace';
    ctx.fillText(`${clip || 'REST'} ${Math.round((f ?? 0) * 100)}% ${v || view}`, x + 6, y + 14);
  });
  renderer.setSize(W, H);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  sheetCanvas.style.display = 'block';
  label.textContent = `${cur.name} (${focus === 'both' ? 'left: source, right: in-game' : focus === 'tgt' ? 'in-game character' : 'animation source'})`;
}

// A single prop on its own, as fitModel leaves it (height along +Y), seen from the front and the side
async function showProp(url, height = 3) {
  ++gen;
  clear();
  const g = await load(url);
  const obj = fitModel(g.scene, { height });
  const axes = new THREE.AxesHelper(height * 0.4);
  scene.add(obj, axes);
  cur = { name: url.split('/').pop(), objects: [obj, axes], height, src: { root: obj }, tgt: { root: obj } };
  const box = new THREE.Box3().setFromObject(obj);
  camera.position.set(height * 1.6, height * 0.6, height * 2.6);
  camera.lookAt(0, height * 0.5, 0);
  draw();
  return { min: box.min.toArray().map(v => +v.toFixed(2)), max: box.max.toArray().map(v => +v.toFixed(2)) };
}

window.lab = { show, pose, metrics, cam, draw, gripInfo, sheet, showProp, set old(v) { useOld = !!v; }, get old() { return useOld; }, THREE, scene, camera, get cur() { return cur; }, CLASSES, boneMap };
label.textContent = 'ready';
