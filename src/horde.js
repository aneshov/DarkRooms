// The Long Night's hordes: risen skeletons that come in waves, with no boss to command them.
// Three kinds: thralls (the rank and file), runners (fast, fragile, from wave 2) and brutes (big, slow,
// a heavy telegraphed slam, from wave 3). Each act tints and toughens them. Pooled: bodies are built once
// and reused. The player's blows reach them through hitArc / hitAt (main.js, beside the boss's minions).
import * as THREE from 'three';
import { fitModel } from '../rosie/roseblox.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export const KINDS = {
  thrall: { height: 1.6, hp: 30, dmg: 10, speed: 2.6, reach: 1.9, windup: 0.45, cool: 0.8 },
  runner: { height: 1.35, hp: 16, dmg: 7, speed: 4.4, reach: 1.7, windup: 0.32, cool: 0.6 },
  brute: { height: 2.5, hp: 130, dmg: 24, speed: 1.9, reach: 2.8, windup: 0.85, cool: 1.4 },
};

/** How many of each kind wave w (1..4 within an act) of act a (0..3) sends, and how hard they hit */
export function waveRoster(act, w) {
  const total = 8 + 4 * w + 3 * act;
  const brutes = w >= 3 ? Math.floor(total / 7) + act : 0;
  const runners = w >= 2 ? Math.round((total - brutes) * 0.3) : 0;
  return {
    counts: { thrall: total - brutes - runners, runner: runners, brute: brutes },
    max: 9 + act * 2,                 // alive at once
    hpMul: 1 + 0.35 * act + 0.08 * (w - 1),
    dmgMul: 1 + 0.2 * act,
  };
}

const _q = new THREE.Vector3();

export class Horde {
  constructor(scene, gltf) {
    this.scene = scene;
    this.gltf = gltf;
    this.list = [];
    this.queue = [];
    this.spawnT = 0;
    this.max = 9;
    this.tint = new THREE.Color(0xffffff);
    this.hpMul = 1;
    this.dmgMul = 1;
    this.clips = Object.fromEntries((gltf?.animations || []).map(c => [c.name, c]));
    const ringGeo = new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2);
    this.slamGeo = ringGeo;
  }
  get alive() { return this.list.filter(m => m.state !== 'dead' && m.state !== 'gone').length; }
  get remaining() { return this.alive + this.queue.length; }

  /** Start a wave: roster from waveRoster, color the act's tint */
  begin(roster, tint) {
    this.queue = [];
    for (const [kind, n] of Object.entries(roster.counts)) for (let i = 0; i < n; i++) this.queue.push(kind);
    // Shuffle so brutes and runners turn up through the wave, not all at the end
    for (let i = this.queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]]; }
    this.max = roster.max;
    this.hpMul = roster.hpMul;
    this.dmgMul = roster.dmgMul;
    this.tint.setHex(tint);
    this.spawnT = 0.6;
    this.total = this.queue.length;
  }
  clear() {
    this.queue = [];
    for (const m of this.list) this.retire(m);
  }

  make(kind) {
    const cfg = KINDS[kind];
    const body = SkeletonUtils.clone(this.gltf.scene);
    const fitted = fitModel(body, { height: cfg.height });
    const mats = [];
    fitted.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.frustumCulled = false;
      o.material = o.material.clone();
      if ('metalness' in o.material) { o.material.metalness = 0.05; o.material.roughness = 0.85; } // bone, not chrome: it mirrored each arena's light
      mats.push(o.material);
    });
    const root = new THREE.Group();
    root.add(fitted);
    const mixer = new THREE.AnimationMixer(body);
    const slam = kind === 'brute' ? new THREE.Mesh(this.slamGeo, new THREE.MeshBasicMaterial({ color: 0xff6040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })) : null;
    if (slam) this.scene.add(slam);
    return { kind, cfg, root, mixer, mats, slam, cur: null, pos: new THREE.Vector3(), yaw: 0, hp: 0, state: 'gone', t: 0, atk: 0, flash: 0 };
  }
  play(m, name, loop, fade = 0.15, rate = 1) {
    const c = this.clips[name];
    if (!c) return;
    const a = m.mixer.clipAction(c);
    if (m.cur === a) return;
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !loop;
    a.timeScale = rate;
    a.fadeIn(fade).play();
    m.cur?.fadeOut(fade);
    m.cur = a;
  }
  spawn(kind, player, ctx) {
    let m = this.list.find(x => x.state === 'gone' && x.kind === kind);
    if (!m) { m = this.make(kind); this.list.push(m); }
    // Out of the ground in a ring around the player, away from them, inside the arena
    const a = Math.random() * Math.PI * 2, d = 9 + Math.random() * 7;
    m.pos.set(player.x + Math.cos(a) * d, 0, player.z + Math.sin(a) * d);
    const r = Math.hypot(m.pos.x, m.pos.z);
    if (r > 25) m.pos.multiplyScalar(25 / r);
    m.yaw = Math.atan2(player.x - m.pos.x, player.z - m.pos.z);
    m.hp = m.maxHp = Math.round(m.cfg.hp * this.hpMul);
    m.state = 'rise';
    m.t = 0;
    m.atk = 0.5 + Math.random() * 0.5;
    for (const mat of m.mats) { mat.emissive?.copy(this.tint); if ('emissiveIntensity' in mat) mat.emissiveIntensity = 0.06; }
    m.root.position.copy(m.pos).setY(-m.cfg.height * 0.9);
    m.root.rotation.y = m.yaw;
    m.root.visible = true;
    this.scene.add(m.root);
    m.cur = null;
    m.mixer.stopAllAction();
    this.play(m, 'LayToIdle', false, 0);
    ctx.dust?.(m.pos);
  }
  retire(m) {
    m.state = 'gone';
    m.root.visible = false;
    if (m.slam) m.slam.material.opacity = 0;
    this.scene.remove(m.root);
  }
  kill(m) {
    if (m.state === 'dead' || m.state === 'gone') return;
    m.state = 'dead';
    m.t = 0;
    if (m.slam) m.slam.material.opacity = 0;
    this.play(m, 'Death01', false, 0.08);
    this.onKill?.(m);
  }
  damage(m, dmg) {
    m.hp -= dmg;
    m.flash = 1;
    if (m.hp <= 0) this.kill(m);
    // A brute shrugs off small blows, but a heavy one staggers it out of its slam
    else if (m.kind !== 'brute' || dmg > 30) { if (m.state === 'attack' && m.kind !== 'brute') { m.state = 'walk'; m.atk = 0.5; } }
  }
  /** The player's melee: everything inside the arc in front. Returns how many were struck. */
  hitArc(px, pz, fx, fz, range, dmg) {
    let n = 0;
    for (const m of this.list) {
      if (m.state === 'dead' || m.state === 'gone' || (m.state === 'rise' && m.t < 0.4)) continue;
      const dx = m.pos.x - px, dz = m.pos.z - pz, d = Math.hypot(dx, dz);
      const reach = range + (m.kind === 'brute' ? 1.1 : 0.6);
      if (d > reach) continue;
      if (d > 0.8 && (dx * fx + dz * fz) / d < 0.2) continue;
      this.damage(m, dmg);
      n++;
    }
    return n;
  }
  /** A point blast (projectiles, abilities, ultimates): the nearest one for radius < 1.5, else all inside */
  hitAt(p, radius, dmg, all = radius >= 1.5) {
    let best = null, bd = Infinity, n = 0;
    for (const m of this.list) {
      if (m.state !== 'walk' && m.state !== 'attack' && m.state !== 'rise') continue;
      const d = Math.hypot(m.pos.x - p.x, m.pos.z - p.z) - (m.kind === 'brute' ? 0.6 : 0);
      if (d > radius || p.y > m.cfg.height + 1) continue;
      if (all) { this.damage(m, dmg); n++; } else if (d < bd) { bd = d; best = m; }
    }
    if (best) { this.damage(best, dmg); return best; }
    return n || null;
  }
  /** The nearest living one to a point, for lock-on */
  nearest(p, max = 30) {
    let best = null, bd = max;
    for (const m of this.list) {
      if (m.state !== 'walk' && m.state !== 'attack') continue;
      const d = Math.hypot(m.pos.x - p.x, m.pos.z - p.z);
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  }
  update(dt, ctx) {
    const p = ctx.player;
    // Feed the wave in, a few at a time
    this.spawnT -= dt;
    if (this.queue.length && this.spawnT <= 0 && this.alive < this.max) {
      this.spawn(this.queue.shift(), p, ctx);
      this.spawnT = this.queue.length > 6 ? 0.45 : 0.8;
    }
    for (const m of this.list) {
      if (m.state === 'gone') continue;
      m.t += dt;
      m.flash = Math.max(0, m.flash - dt * 6);
      for (const mat of m.mats) if ('emissiveIntensity' in mat) mat.emissiveIntensity = 0.06 + m.flash * 0.9;
      const cfg = m.cfg;
      if (m.state === 'rise') {
        m.root.position.y = Math.min(0, -cfg.height * 0.9 + m.t * cfg.height * 1.4);
        if (m.t > 0.9) { m.state = 'walk'; this.play(m, 'Zombie_Walk_Fwd_Loop', true, 0.3, cfg.speed / 2.4); }
      } else if (m.state === 'walk' || m.state === 'attack') {
        const dx = p.x - m.pos.x, dz = p.z - m.pos.z, d = Math.hypot(dx, dz);
        if (m.state === 'walk') {
          m.yaw = Math.atan2(dx, dz);
          if (d > cfg.reach * 0.75) {
            let sx = (dx / d) * cfg.speed, sz = (dz / d) * cfg.speed;
            // Keep a little room from the others
            for (const o of this.list) {
              if (o === m || (o.state !== 'walk' && o.state !== 'attack')) continue;
              const ox = m.pos.x - o.pos.x, oz = m.pos.z - o.pos.z, od = Math.hypot(ox, oz);
              const room = (m.kind === 'brute' || o.kind === 'brute') ? 1.8 : 1.1;
              if (od < room && od > 0.01) { sx += (ox / od) * 1.8; sz += (oz / od) * 1.8; }
            }
            m.pos.x += sx * dt;
            m.pos.z += sz * dt;
          }
          m.atk = Math.max(0, m.atk - dt);
          if (d < cfg.reach && m.atk <= 0) {
            m.state = 'attack';
            m.t = 0;
            m.hit = false;
            this.play(m, 'Zombie_Scratch', false, 0.1, m.kind === 'brute' ? 0.55 : m.kind === 'runner' ? 1.3 : 1);
          }
        } else {
          // A brute's slam shows where it lands while it winds up
          if (m.slam) {
            const k = Math.min(1, m.t / cfg.windup);
            m.slam.position.set(m.pos.x + Math.sin(m.yaw) * 1.4, 0.06, m.pos.z + Math.cos(m.yaw) * 1.4);
            m.slam.scale.setScalar(1.8);
            m.slam.material.opacity = m.hit ? Math.max(0, m.slam.material.opacity - dt * 3) : 0.2 + 0.6 * k;
          }
          if (!m.hit && m.t > cfg.windup) {
            m.hit = true;
            if (m.kind === 'brute') {
              _q.set(m.pos.x + Math.sin(m.yaw) * 1.4, 0, m.pos.z + Math.cos(m.yaw) * 1.4);
              ctx.shake?.(0.35);
              ctx.dust?.(_q);
              if (Math.hypot(p.x - _q.x, p.z - _q.z) < 1.9 && p.y < 1.6) ctx.hurt(cfg.dmg * this.dmgMul, m.pos);
            } else if (d < cfg.reach && p.y < 2) {
              // A scratch stings but does not stagger: a crowd must not be able to hold you down
              (ctx.burn || ctx.hurt)(cfg.dmg * this.dmgMul, m.pos);
            }
          }
          if (m.t > cfg.windup + (m.kind === 'brute' ? 0.9 : 0.45)) { m.state = 'walk'; m.atk = cfg.cool; this.play(m, 'Zombie_Walk_Fwd_Loop', true, 0.2, cfg.speed / 2.4); }
        }
      } else if (m.state === 'dead') {
        m.root.position.y = m.t > 1.1 ? -(m.t - 1.1) * 1.4 : 0;
        if (m.t > 2.3) { this.retire(m); continue; }
      }
      const r = Math.hypot(m.pos.x, m.pos.z);
      if (r > 27) m.pos.multiplyScalar(27 / r);
      m.root.position.x = m.pos.x;
      m.root.position.z = m.pos.z;
      m.root.rotation.y = m.yaw;
      m.mixer.update(dt);
    }
  }
}
