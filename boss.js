import * as THREE from 'three';
import { fitModel } from './rosie/roseblox.js';
import { attachWeapon } from './weapon-grip.js';
import { STRIKE, strikeClipTime, isGestureClip } from './retarget.js';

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
  bolt: { type: 'projectile', clip: 'OverhandThrow', shape: 'line', width: 1.4, wind: 0.6, act: 0.15, rec: 0.5, range: 22, dmg: 24, count: 1 },
  bolt3: { type: 'projectile', clip: 'OverhandThrow', shape: 'line', width: 1.4, wind: 0.7, act: 0.15, rec: 0.55, range: 22, dmg: 24, count: 3 },
  nova: { type: 'nova', clip: 'Spell_Simple_Shoot', windClip: 'Spell_Simple_Enter', wind: 1.3, act: 0.2, rec: 1.0, range: 7, dmg: 45 },
  // Charged red death beam: long glowing charge-up, then a sweeping beam that ticks damage
  beam: { type: 'beam', clip: 'Spell_Simple_Shoot', shape: 'line', width: 2.2, wind: 1.6, act: 1.2, rec: 0.9, range: 30, dmg: 16, tick: 0.3 },
};

const COMBOS_P1 = [
  ['slashR', 'slashL', 'overhead'],
  ['slashR', 'spin'],
  ['overhead', 'delayed'],
  ['slashL', 'slashR'],
  ['spin'],
];
const COMBOS_P2 = [
  ['slashR', 'slashL', 'slashR', 'spin'],
  ['leap', 'nova'],
  ['delayed', 'slashL', 'overhead'],
  ['spin', 'leap'],
  ['slashR', 'slashL', 'delayed'],
  ['spin', 'beam'],
];
// Used when the player keeps their distance (ranged classes face these the most,
// so gap-closers and the beam keep kiting from being a free win)
const RANGED_P1 = [['bolt'], ['dash', 'slashL'], ['leap', 'slashR'], ['bolt', 'dash'], ['beam']];
const RANGED_P2 = [['bolt3', 'leap', 'nova'], ['dash', 'spin'], ['leap', 'nova'], ['bolt3', 'dash', 'slashR'], ['beam', 'leap', 'nova'], ['bolt3', 'beam']];

// ---------- Boss profiles ----------
export const WARDEN = {
  key: 'warden',
  name: 'Morgrath, the Fallen Knight',
  short: 'Morgrath',
  epithet: 'The Fallen Knight',
  story: 'A knight-king who swore to guard the last flame, and devoured it instead. Now he paces his ruined hall in burning armor, cleaving anything that dares approach his throne.',
  style: 'Brutal greatsword combos, leaps and a sweeping death beam.',
  height: 5.2, hp: 1400,
  moves: MOVES, close: [COMBOS_P1, COMBOS_P2], far: [RANGED_P1, RANGED_P2],
  glow: [1, 0.12, 0.05], color: 0xff3018, shotColor: 0xc070ff, beamColor: 0xff1a0a, beamCore: 0xffe0d0,
  weaponH: 2.9, weaponDrop: 0.35, idleClip: 'Sword_Idle',
  // Greatsword hangs point-down at his side in the sword-ready stance
  grip: { clip: 'Sword_Idle', dir: [-0.3, -1, 0.2] },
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
  moves: WITCH_MOVES,
  close: [
    [['repel', 'blink'], ['blink', 'orbs'], ['repel', 'hex']],
    [['repel', 'blink', 'hexStorm'], ['blink', 'orbs5'], ['repel', 'beam'], ['repel', 'blink', 'orbs5']],
  ],
  far: [
    [['orbs'], ['hex'], ['orbs', 'hex'], ['beam'], ['hex', 'orbs']],
    [['orbs5', 'hex'], ['hexStorm'], ['beam', 'hex'], ['hex', 'hex', 'orbs5'], ['hexStorm', 'orbs5'], ['blink', 'beam']],
  ],
  glow: [0.6, 0.2, 1], color: 0xa040ff, shotColor: 0xb860ff, beamColor: 0x9020ff, beamCore: 0xf0e0ff,
  // fitModel puts the staff origin at the butt, so weaponDrop is how high up the shaft she grips.
  // Tip tilts toward the player so casts read as aiming rather than a broom.
  weaponH: 2.85, weaponDrop: 1.25, idleClip: 'Spell_Simple_Idle_Loop',
  grip: { clip: 'Spell_Simple_Idle_Loop', dir: [0.08, 0.92, 0.35] },
};
export const BOSSES = [WARDEN, WITCH];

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
      const blade = fitModel(weaponGltf.scene, { height: def.weaponH });
      blade.traverse(o => { if (o.isMesh) o.castShadow = true; });
      const pivot = new THREE.Group();
      pivot.add(blade);
      const binding = attachWeapon(model, pivot, {
        grip: def.weaponDrop, clips: gltf?.animations,
        stance: def.grip.clip, aim: def.grip.dir,
      });
      if (binding) {
        this.weaponPivot = pivot;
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
      });
    }
    this.currentAction = null;
    this.current = '';
    this.vel = new THREE.Vector3();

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

    this.waves = [];
    this.waveGeo = new THREE.TorusGeometry(1, 0.15, 6, 64);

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
    this.beam.position.set(0.2 * hs, 2.0 * hs + (def.hover ? 0.4 : 0), 1.5 * hs);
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
    this.beam.add(this.beamOrb, this.beamOuter, this.beamCore, this.beamLight);
    this.beam.visible = false;
    this.root.add(this.beam);

    this.pos = new THREE.Vector3();
    this.reset();
  }

  // Hide/show this boss (the unchosen one is parked out of the arena)
  setActive(on) {
    this.root.visible = on;
    this.circle.visible = on;
    if (this.weaponPivot) this.weaponPivot.visible = on;
    if (on) this.sync();
    else this.body.moveTo([0, -60, 0]);
  }

  reset() {
    this.maxHp = this.def.hp;
    for (const r of this.runes || []) this.removeRune(r);
    this.runes = [];
    this.pose.scale.setScalar(1);
    this.hp = this.maxHp;
    this.pos.set(0, 0, -10);
    this.yaw = 0;
    this.state = 'idle';
    this.cooldown = 2.2;
    this.phase = 1;
    this.poise = 0;
    this.flash = 0;
    this.stateT = 0;
    this.farT = 0;
    this.combo = null;
    this.glow.intensity = 0;
    this.circleMat.opacity = 0;
    this.arcMat.opacity = 0;
    for (const w of this.waves) this.scene.remove(w.mesh);
    this.waves = [];
    for (const s of this.shots || []) { this.scene.remove(s.mesh); s.mesh.material.dispose(); }
    this.shots = [];
    this.pose.rotation.set(0, 0, 0);
    this.pose.position.set(0, 2, 0);
    this.hoverK = 1; // 1 floating, 0 dropped to the ground (knocked down or dead)
    this.root.visible = true;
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

  takeDamage(dmg, poiseDmg) {
    if (!this.alive) return 0;
    const crit = this.state === 'stagger';
    const amount = crit ? dmg * 2.2 : dmg;
    this.hp = Math.max(0, this.hp - amount);
    this.flash = 1;
    if (!crit) {
      this.poise += poiseDmg;
      const airborne = this.combo && this.moves[this.combo.list[this.combo.index]]?.type === 'leap';
      if (this.poise >= 100 && !airborne) {
        this.poise = 0;
        this.pose.scale.setScalar(1);
        this.state = 'stagger';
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
    const dx = p.x - this.pos.x;
    const dz = p.z - this.pos.z;
    if (p.y > 2.2) return false;
    if (m.shape === 'line') {
      const s = Math.sin(this.yaw);
      const c = Math.cos(this.yaw);
      const fwd = dx * s + dz * c;
      const lat = dx * c - dz * s;
      return fwd > -0.8 && fwd < m.range + 1 && Math.abs(lat) < m.width / 2 + 0.45;
    }
    const d = Math.hypot(dx, dz);
    if (d > m.range + 0.45) return false;
    if (m.arc >= 6 || d < 1.8) return true;
    const a = wrapAngle(Math.atan2(dx, dz) - this.yaw);
    return Math.abs(a) <= m.arc / 2 + 0.1;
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
        if (this.state === 'roar') this.play('Spell_Simple_Enter', { dur: 2, fade: 0.3 });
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
    for (const m of this.mats) {
      m.emissive.setRGB(...this.def.glow);
      m.emissiveIntensity = baseEm + this.flash * 1.2;
    }
    this.updateWaves(dt, ctx);
    this.updateShots(dt, ctx);
    this.updateRunes(dt, ctx);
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
      if (this.stateT > 3) this.root.visible = this.stateT % 0.2 < 0.1 && this.stateT < 4;
      return;
    }

    if (this.phase === 1 && this.hp <= this.maxHp * 0.5 && this.state === 'idle') {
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
        ctx.sfx('slam');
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
      this.updateKiteIdle(dt, player);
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
      const speed = (this.phase === 2 ? 4.8 : 3.8) * (dist > 10 ? 1.5 : 1);
      const want = new THREE.Vector3();
      if (dist > 4.5) {
        const fwd = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
        const toP = new THREE.Vector3(dx / dist, 0, dz / dist);
        want.copy(fwd.lerp(toP, 0.6).normalize()).multiplyScalar(speed * (dist > 8 ? 1 : 0.6));
        if (dist < 10) {
          const side = new THREE.Vector3(-toP.z, 0, toP.x).multiplyScalar(Math.sin(this.stateT * 0.8) * 1.0);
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
        else this.play('Idle', { loop: true, fade: 0.3 });
      } else if (v > 0.6) {
        this.pose.position.y = 2 + Math.abs(Math.sin(this.stateT * 5)) * 0.12;
      }
      if (dist > 9) this.farT += dt;
      else this.farT = 0;
      this.cooldown -= dt * (dist > 9 ? 1.8 : 1);
      if (this.cooldown <= 0 || this.farT > 2.5) {
        if (dist > 9) {
          const pool = this.def.far[this.phase - 1];
          this.startCombo(pool[Math.floor(Math.random() * pool.length)]);
        } else if (dist < 8) {
          const pool = this.def.close[this.phase - 1];
          this.startCombo(pool[Math.floor(Math.random() * pool.length)]);
        }
      }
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
    const speedMul = this.phase === 2 ? 1.15 : 1;
    const moveDur = (m.wind + m.act + m.rec) / speedMul;
    if (c.t === 0) {
      // Gather with windClip when present; release clip fires near impact (see below)
      const startClip = m.windClip && this.clips[m.windClip] ? m.windClip : m.clip;
      this.play(startClip, { dur: isGestureClip(startClip) ? 0 : moveDur, fade: 0.18 });
      c.castPlayed = !m.windClip;
    }
    c.t += dt * speedMul;
    const t = c.t;
    // Impact: leap lands exactly at the end of its arc; other moves early in the active window
    const impactAt = m.type === 'leap' ? m.wind + m.act : m.wind + m.act * 0.35;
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

    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    if (inAct && m.lunge && dist > 2.6) {
      this.pos.addScaledVector(forward, m.lunge * dt);
    }

    // Telegraph: fades in during the wind-up so the danger zone is visible before the hit
    this.arcMat.opacity = 0;
    if (m.type === 'swing' || m.type === 'overhead' || m.type === 'spin' || m.type === 'dash' || m.type === 'projectile' || m.type === 'beam') {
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
    } else if (m.type === 'overhead' || m.type === 'dash') {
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
        if (pa === 0 || t - dt * speedMul < m.wind) { ctx.shake(1.1); ctx.sfx('slam'); this.flash = 0.8; }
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
      if (!c.blinkTo) {
        // Reappear far from the player, on the opposite side, inside the arena
        const away = Math.atan2(this.pos.x - player.x, this.pos.z - player.z) + (Math.random() - 0.5) * 1.6;
        const d = 12 + Math.random() * 3;
        c.blinkTo = new THREE.Vector3(player.x + Math.sin(away) * d, 0, player.z + Math.cos(away) * d);
        const r = Math.hypot(c.blinkTo.x, c.blinkTo.z);
        if (r > 23) c.blinkTo.multiplyScalar(23 / r);
        if (c.blinkTo.distanceTo(new THREE.Vector3(player.x, 0, player.z)) < 8) c.blinkTo.set(-player.x * 0.8, 0, -player.z * 0.8);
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

    if (m.type !== 'beam' && m.type !== 'blink' && t >= impactAt && !c.hit) {
      c.hit = true;
      if (m.type === 'leap') {
        this.pos.set(c.leapTo.x, 0, c.leapTo.z);
        this.play('NinjaJump_Land', { fade: 0.08, dur: m.rec / speedMul });
      }
      if (m.type === 'leap' || m.type === 'nova') {
        ctx.shake(m.type === 'nova' ? 1.3 : 1);
        ctx.sfx('slam');
        if (this.phase === 2) this.spawnWave(0);
        if (Math.hypot(player.x - this.pos.x, player.z - this.pos.z) < m.range + 0.45 && player.y < 2) {
          ctx.hurt(m.dmg, this.pos);
        }
      } else if (m.type === 'projectile') {
        this.fireShots(m, player);
      } else if (m.type === 'runes') {
        this.castRunes(m, player);
      } else if (this.hitTest(player, m)) {
        ctx.hurt(m.dmg, this.pos);
      }
      // Attacks also smash any summoned thralls nearby
      if (m.type !== 'projectile' && m.type !== 'runes') {
        const big = m.type === 'leap' || m.type === 'nova' || m.type === 'spin';
        ctx.area?.(this.pos, big ? m.range + 0.5 : 4);
      }
      if (m.type === 'overhead') {
        ctx.shake(0.5);
        ctx.sfx('slam');
      }
    }

    if (t >= m.wind + m.act + m.rec) {
      c.index++;
      c.t = 0;
      c.hit = false;
      c.tickT = 0;
      c.leapFrom = null;
      c.blinkTo = null;
      c.blinked = false;
      this.pose.scale.setScalar(1);
      this.pos.y = 0;
      this.circleMat.opacity = 0;
      if (c.index >= c.list.length) {
        this.state = 'idle';
        this.stateT = 0;
        this.combo = null;
        this.arcMat.opacity = 0;
        this.cooldown = (this.phase === 2 ? 0.5 : 0.85) + Math.random() * 0.7 + (this.def.kite ? 0.4 : 0);
      }
    }
  }

  showArc(m, opacity) {
    this.arcMesh.geometry = this.arcGeometry(m);
    this.arcMat.opacity = opacity;
  }

  fireShots(m, player) {
    const base = Math.atan2(player.x - this.pos.x, player.z - this.pos.z);
    for (let i = 0; i < m.count; i++) {
      const a = base + (m.count > 1 ? (i - (m.count - 1) / 2) * (m.spread || 0.32) : 0);
      const mat = new THREE.MeshBasicMaterial({ color: this.def.shotColor, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(this.shotGeo, mat);
      const p = new THREE.Vector3(this.pos.x + Math.sin(a) * 1.8, 0, this.pos.z + Math.cos(a) * 1.8);
      mesh.position.set(p.x, 0.2, p.z);
      mesh.scale.setScalar(1.4);
      this.scene.add(mesh);
      const speed = m.speed || 22;
      this.shots.push({ mesh, p, dir: a, life: 35 / speed, speed, dmg: m.dmg, hit: false, homing: m.homing ?? (m.count > 1 ? 0.35 : 0.7) });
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
      s.mesh.position.set(s.p.x, 0.2, s.p.z);
      s.mesh.rotation.set(0, s.dir + Math.PI / 2, 0);
      s.mesh.material.opacity = Math.min(0.95, s.life * 2);
      if (!s.hit && Math.hypot(pl.x - s.p.x, pl.z - s.p.z) < 1.3 && pl.y < 2.4) {
        s.hit = true;
        s.life = Math.min(s.life, 0.1);
        ctx.hurt(s.dmg, s.p);
      }
    }
    this.shots = this.shots.filter(s => {
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        s.mesh.material.dispose();
        return false;
      }
      return true;
    });
  }

  hoverClip() {
    return this.clips[this.def.idleClip] ? this.def.idleClip : 'Idle';
  }

  // Witch idle: glide to keep a comfortable distance, strafing around the player
  updateKiteIdle(dt, player) {
    this.settlePose(dt, 8);
    this.pos.y = 0;
    this.faceToward(player, dt, 4);
    const dx = player.x - this.pos.x;
    const dz = player.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const toP = new THREE.Vector3(dx / dist, 0, dz / dist);
    const side = new THREE.Vector3(-toP.z, 0, toP.x);
    const speed = this.phase === 2 ? 4.6 : 3.8;
    const want = new THREE.Vector3();
    if (dist < 9) want.addScaledVector(toP, -speed);
    else if (dist > 17) want.addScaledVector(toP, speed * 1.2);
    want.addScaledVector(side, Math.sin(this.stateT * 0.7 + this.time * 0.2) * speed * 0.7);
    // Steer back toward the middle near the wall so she doesn't get cornered
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > 20) want.addScaledVector(new THREE.Vector3(-this.pos.x / r, 0, -this.pos.z / r), speed);
    this.vel.x = THREE.MathUtils.damp(this.vel.x, want.x, 3, dt);
    this.vel.z = THREE.MathUtils.damp(this.vel.z, want.z, 3, dt);
    this.pos.addScaledVector(this.vel, dt);
    // Lean into the glide
    this.pose.rotation.x = THREE.MathUtils.damp(this.pose.rotation.x, dist < 9 ? -0.12 : 0.08, 4, dt);
    if (this.mixer) this.play(this.hoverClip(), { loop: true, fade: 0.3 });
    this.cooldown -= dt;
    if (this.cooldown <= 0) {
      const pool = (dist < 6.5 ? this.def.close : this.def.far)[this.phase - 1];
      this.startCombo(pool[Math.floor(Math.random() * pool.length)]);
    }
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
      const mk = (geo, op) => {
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        return mesh;
      };
      const g = new THREE.Group();
      const ring = mk(this.runeRingGeo, 0);
      const ring2 = mk(this.runeRing2Geo, 0);
      const disc = mk(this.runeDiscGeo, 0);
      for (const o of [ring, ring2, disc]) o.rotation.x = -Math.PI / 2;
      const pillar = mk(this.pillarGeo, 0);
      pillar.visible = false;
      g.add(disc, ring, ring2, pillar);
      g.position.set(p.x, 0.08 + i * 0.002, p.z);
      g.scale.set(m.radius, 1, m.radius);
      this.scene.add(g);
      this.runes.push({ g, ring, ring2, disc, pillar, p, r: m.radius, dmg: m.dmg, t: 0, delay: m.delay + i * m.stagger, hit: false, loud: i === 0 });
    }
    this.flash = 0.5;
  }

  removeRune(r) {
    this.scene.remove(r.g);
    for (const o of [r.ring, r.ring2, r.disc, r.pillar]) o.material.dispose();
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
        if (r.loud) { ctx.shake(0.5); ctx.sfx('slam'); }
      }
      const e = (r.t - r.delay) / 0.5;
      r.pillar.scale.set(1, 7 * Math.min(1, e * 4), 1);
      r.pillar.material.opacity = Math.max(0, 0.85 * (1 - e));
      r.ring.material.opacity = r.ring2.material.opacity = Math.max(0, 0.9 * (1 - e));
      r.disc.material.opacity = Math.max(0, 0.5 * (1 - e));
    }
    this.runes = this.runes.filter(r => {
      if (r.t > r.delay + 0.5) { this.removeRune(r); return false; }
      return true;
    });
  }

  spawnWave(delay) {
    const mat = new THREE.MeshBasicMaterial({ color: this.def.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(this.waveGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(this.pos.x, 0.3, this.pos.z);
    mesh.visible = false;
    this.scene.add(mesh);
    this.waves.push({ mesh, r: 1, delay, center: this.pos.clone(), hit: false });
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
        ctx.hurt(20, w.center);
      }
    }
    this.waves = this.waves.filter(w => {
      if (w.r > 32) {
        this.scene.remove(w.mesh);
        w.mesh.material.dispose();
        return false;
      }
      return true;
    });
  }
}