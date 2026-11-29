// Spell projectiles and hit effects.
//
// Projectiles get a look per caster instead of one shared bubble:
//   arcane - Mage bolt: a bright crystal shard pointed along its flight, blue glow, a trail of motes
//   void   - Mage heavy: a dark core in a violet halo, two rune rings spinning around it
//   soul   - Necromancer: a green flame wisp that flickers and sheds rising embers
//   star   - Fairy: a spinning four-point star with a pink glow
//   bloom  - Fairy heavy: a six-petal flower turning in its own light
//   knife  - a thin glowing blade pointed along its flight
//   blood  - the Ghoul: a dark-red bolt of blood energy, droplets spiralling round it
//   shuriken - Shinobi: a flat four-point star spinning along its flight
//   rift   - Riftborn: a violet-crimson crescent wave flying flat toward the foe
// Hit effects tell you what landed: a bright slash and a spray of sparks for blades, three parallel rakes
// for claws, a dust shockwave for fists, and a ring and star-burst in the spell's colour for magic.
// Everything is pooled (built once, parked, reused) so a fight never allocates GPU resources mid-swing.
import * as THREE from 'three';

const TAU = Math.PI * 2;

function glowTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A flat star with `points` tips (inner/outer radius), in the XY plane
function starGeometry(points, outer, inner) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= points * 2; i++) {
    const a = (i / (points * 2)) * TAU + Math.PI / 2;
    const r = i % 2 ? inner : outer;
    i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(shape);
}

export function createSpells(scene) {
  const glowTex = glowTexture();
  const add = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const GEO = {
    shard: new THREE.OctahedronGeometry(1, 0).scale(0.35, 0.35, 1.6),
    core: new THREE.IcosahedronGeometry(1, 1),
    rune: new THREE.TorusGeometry(1.6, 0.06, 4, 32),
    star: starGeometry(4, 1.6, 0.45),
    petal: starGeometry(6, 1.7, 0.8),
    blade: new THREE.OctahedronGeometry(1, 0).scale(0.12, 0.12, 1.3),
    slash: (() => { const g = new THREE.RingGeometry(1.4, 1.75, 24, 1, -0.9, 1.8); return g; })(),
    rake: new THREE.PlaneGeometry(2.2, 0.09),
    ring: new THREE.RingGeometry(0.8, 1, 40),
    disc: new THREE.CircleGeometry(1, 24),
  };
  const sprite = (color, s) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.scale.setScalar(s);
    return sp;
  };

  // ---------- Projectiles ----------
  const pools = {};
  function buildProjectile(look) {
    const g = new THREE.Group();
    const parts = {};
    if (look === 'arcane') {
      parts.core = new THREE.Mesh(GEO.shard, add(0xffffff));
      parts.halo = sprite(0xffffff, 4);
      parts.tip = sprite(0xffffff, 1.6);
      parts.tip.position.z = 1.2;
      g.add(parts.halo, parts.core, parts.tip);
    } else if (look === 'void') {
      parts.core = new THREE.Mesh(GEO.core, new THREE.MeshBasicMaterial({ color: 0x0a0414 }));
      parts.core.scale.setScalar(0.7);
      parts.halo = sprite(0xffffff, 3.6);
      parts.r1 = new THREE.Mesh(GEO.rune, add(0xffffff, 0.9));
      parts.r2 = new THREE.Mesh(GEO.rune, add(0xffffff, 0.7));
      parts.r2.scale.setScalar(0.75);
      g.add(parts.halo, parts.core, parts.r1, parts.r2);
    } else if (look === 'soul') {
      parts.halo = sprite(0xffffff, 3);
      parts.flame = sprite(0xffffff, 1.8);
      parts.core = sprite(0xffffff, 0.9);
      g.add(parts.halo, parts.flame, parts.core);
    } else if (look === 'star' || look === 'bloom') {
      parts.halo = sprite(0xffffff, look === 'bloom' ? 4 : 3);
      parts.star = new THREE.Mesh(look === 'bloom' ? GEO.petal : GEO.star, add(0xffffff));
      parts.inner = new THREE.Mesh(look === 'bloom' ? GEO.petal : GEO.star, add(0xffffff));
      parts.inner.scale.setScalar(0.5);
      g.add(parts.halo, parts.star, parts.inner);
    } else if (look === 'shuriken') {
      parts.star = new THREE.Mesh(GEO.star, add(0xffffff));
      parts.star.scale.setScalar(0.7);
      parts.halo = sprite(0xffffff, 1.6);
      g.add(parts.halo, parts.star);
    } else if (look === 'rift') {
      parts.arc = new THREE.Mesh(GEO.slash, add(0xffffff));
      parts.arc.scale.set(1.5, 2.2, 1);
      parts.inner = new THREE.Mesh(GEO.slash, add(0xffffff));
      parts.inner.scale.set(1.3, 1.6, 1);
      parts.halo = sprite(0xffffff, 3.2);
      g.add(parts.halo, parts.arc, parts.inner);
    } else if (look === 'vial') {
      // A little flask of contagion, tumbling: a glowing round belly, a pale neck
      parts.body = new THREE.Mesh(GEO.core, add(0xffffff));
      parts.body.scale.setScalar(0.42);
      parts.neck = new THREE.Mesh(GEO.blade, add(0xffffff));
      parts.neck.scale.set(0.9, 0.9, 0.34);
      parts.neck.position.z = 0.56;
      parts.halo = sprite(0xffffff, 1.9);
      g.add(parts.halo, parts.body, parts.neck);
    } else if (look === 'blood') {
      // A teardrop bolt: a dark crimson body, a white-hot heart, two droplets coiling round it
      parts.body = new THREE.Mesh(GEO.shard, add(0xffffff));
      parts.body.scale.set(0.9, 0.9, 0.75);
      parts.inner = new THREE.Mesh(GEO.shard, add(0xffffff));
      parts.inner.scale.set(0.35, 0.35, 0.5);
      parts.drop1 = new THREE.Mesh(GEO.core, add(0xffffff));
      parts.drop2 = new THREE.Mesh(GEO.core, add(0xffffff));
      parts.drop1.scale.setScalar(0.16);
      parts.drop2.scale.setScalar(0.12);
      parts.halo = sprite(0xffffff, 2.6);
      g.add(parts.halo, parts.body, parts.inner, parts.drop1, parts.drop2);
    } else { // knife
      parts.core = new THREE.Mesh(GEO.blade, add(0xffffff));
      parts.halo = sprite(0xffffff, 1.4);
      g.add(parts.halo, parts.core);
    }
    g.userData.parts = parts;
    g.userData.look = look;
    return g;
  }
  function tint(g, color) {
    const c = new THREE.Color(color);
    const white = new THREE.Color(0xffffff);
    const p = g.userData.parts;
    for (const [k, o] of Object.entries(p)) {
      if (!o.material) continue;
      if (k === 'core' && g.userData.look === 'void') continue; // the dark heart stays dark
      // Inner parts burn whiter than the halo
      o.material.color.copy(c).lerp(white, k === 'tip' || k === 'inner' || (k === 'core' && g.userData.look !== 'soul') ? 0.55 : k === 'core' ? 0.7 : 0);
    }
  }

  // look from the class's projectile config
  function lookOf(p) {
    if (p.knife) return 'knife';
    if (p.look) return p.look;
    if (p.bloom) return 'bloom';
    if (p.dust) return 'star';
    return 'arcane';
  }

  function make(p) {
    const look = lookOf(p);
    const g = (pools[look] ||= []).pop() || buildProjectile(look);
    tint(g, p.color);
    g.scale.setScalar(p.size * (look === 'knife' ? 1.6 : look === 'arcane' ? 0.9 : look === 'rift' ? 1.2 : 1));
    g.userData.t = Math.random() * 10;
    g.rotation.set(0, 0, 0);
    scene.add(g);
    return g;
  }
  function release(g) {
    scene.remove(g);
    (pools[g.userData.look] ||= []).push(g);
  }
  // Per simulation step: orient and animate. vel is the projectile's velocity.
  const _q = new THREE.Vector3();
  function step(g, dt, pos, vel) {
    const p = g.userData.parts;
    const t = (g.userData.t += dt);
    switch (g.userData.look) {
      case 'vial':
        g.rotation.x += dt * 13; g.rotation.y += dt * 5;
        break;
      case 'blood':
        g.lookAt(_q.copy(pos).add(vel));
        p.drop1.position.set(Math.cos(t * 26) * 0.42, Math.sin(t * 26) * 0.42, -0.5);
        p.drop2.position.set(Math.cos(t * 26 + Math.PI) * 0.36, Math.sin(t * 26 + Math.PI) * 0.36, -0.75);
        p.halo.material.opacity = 0.55 + 0.35 * Math.sin(t * 34);
        p.body.scale.set(0.9 + 0.12 * Math.sin(t * 40), 0.9 + 0.12 * Math.sin(t * 40), 0.75);
        break;
      case 'arcane':
      case 'knife':
        g.lookAt(_q.copy(pos).add(vel));
        if (p.core) p.core.rotation.z += dt * 14;
        break;
      case 'shuriken':
        // Lie flat, spin fast
        g.lookAt(_q.copy(pos).add(vel));
        p.star.rotation.set(Math.PI / 2, 0, 0);
        p.star.rotateZ(t * 30);
        break;
      case 'rift':
        // A crescent facing its flight, wobbling a little as it tears through the air
        g.lookAt(_q.copy(pos).add(vel));
        p.arc.rotation.set(0, 0, Math.PI / 2 + Math.sin(t * 18) * 0.05);
        p.inner.rotation.set(0, 0, Math.PI / 2);
        p.halo.material.opacity = 0.6 + 0.3 * Math.sin(t * 25);
        break;
      case 'void':
        p.r1.rotation.set(t * 3.1, t * 1.7, 0);
        p.r2.rotation.set(-t * 2.3, 0, t * 2.9);
        p.halo.material.opacity = 0.8 + 0.2 * Math.sin(t * 20);
        break;
      case 'soul': {
        const f = 1 + 0.25 * Math.sin(t * 31) + 0.15 * Math.sin(t * 17);
        p.flame.scale.set(1.5 * f, 2.2 * f, 1);
        p.flame.position.y = 0.25;
        p.halo.material.opacity = 0.6 + 0.3 * Math.sin(t * 23);
        break;
      }
      case 'star':
      case 'bloom':
        p.star.rotation.z += dt * 9;
        p.inner.rotation.z -= dt * 13;
        break;
    }
  }
  // Trail motes per step: [colors, count] the caller feeds to its particle system
  function trail(look, color) {
    switch (look) {
      case 'arcane': return { colors: [color, 0xffffff], n: 2, spd: 0.5 };
      case 'void': return { colors: [color, 0x2a0a40, 0xd0b0ff], n: 3, spd: 0.9 };
      case 'soul': return { colors: [color, 0xb8ffe8, 0x1a6a4a], n: 2, spd: 0.7, rise: true };
      case 'star': return { colors: [color, 0xffffff, 0xfff3a0], n: 1, spd: 0.6 };
      case 'bloom': return { colors: [color, 0xfff3a0, 0xa8ffe0], n: 3, spd: 0.8 };
      case 'shuriken': return { colors: [color, 0xd0ffe8], n: 1, spd: 0.3 };
      case 'rift': return { colors: [color, 0xffffff, 0x101828], n: 4, spd: 1.2 };
      case 'vial': return { colors: [color, 0x2a8a3a, 0xc8ffb0], n: 2, spd: 0.5 };
      case 'blood': return { colors: [color, 0x3a0008, 0xff5a68], n: 3, spd: 0.7 };
      default: return null;
    }
  }

  // ---------- Hit effects ----------
  const live = [];
  const idle = {};
  function fx(kind, build) {
    const m = (idle[kind] ||= []).pop() || build();
    m.userData.kind = kind;
    scene.add(m);
    return m;
  }
  function done(m) {
    scene.remove(m);
    idle[m.userData.kind].push(m);
  }
  function spawn(m, life, fn) {
    const f = { m, t: 0, life, fn };
    fn(0, f);
    live.push(f);
  }
  const camDir = new THREE.Vector3();

  // style: 'blade' | 'claw' | 'fist' | 'magic'; color for magic; heavy = bigger
  function hit(style, pos, camera, { color = 0xffffff, heavy = false, roll: rollAt } = {}) {
    camera.getWorldDirection(camDir);
    const big = heavy ? 1.5 : 1;
    // A bright flash at the point of contact
    const flash = fx('flash', () => sprite(0xffffff, 1));
    flash.material.color.setHex(style === 'magic' || color !== 0xffffff ? color : style === 'fist' ? 0xffe0b0 : 0xfff4d8);
    flash.position.copy(pos);
    spawn(flash, 0.16, (k, f) => {
      f.m.scale.setScalar((1.2 + k * 2.2) * big);
      f.m.material.opacity = 1 - k;
    });
    if (style === 'blade' || style === 'claw') {
      // The cut itself: a crescent (or three rakes for claws) across the view
      const n = style === 'claw' ? 3 : 1;
      const roll = Number.isFinite(rollAt) ? rollAt + (Math.random() - 0.5) * 0.2 : (Math.random() - 0.5) * 1.6; // the swing's own angle if given
      for (let i = 0; i < n; i++) {
        const m = fx(style, () => new THREE.Mesh(style === 'claw' ? GEO.rake : GEO.slash, add(0xffffff)));
        m.material.color.setHex(color !== 0xffffff ? color : style === 'claw' ? 0xff5a4a : 0xfff0c8);
        m.position.copy(pos).addScaledVector(camDir, -0.6);
        m.lookAt(m.position.clone().sub(camDir));
        m.rotateZ(roll + (style === 'claw' ? 0.25 : 0));
        if (style === 'claw') m.translateY((i - 1) * 0.32);
        spawn(m, style === 'claw' ? 0.22 : 0.18, (k, f) => {
          f.m.scale.set((0.6 + k * 0.7) * big, (1 - k * 0.6) * big, 1);
          f.m.material.opacity = (1 - k) * (1 - k);
        });
      }
    } else if (style === 'fist') {
      // A dust shockwave facing the camera
      const m = fx('ring', () => new THREE.Mesh(GEO.ring, add(0xffffff)));
      m.material.color.setHex(0xd8c8a8);
      m.position.copy(pos).addScaledVector(camDir, -0.5);
      m.lookAt(m.position.clone().sub(camDir));
      spawn(m, 0.3, (k, f) => {
        f.m.scale.setScalar((0.4 + k * 2.4) * big);
        f.m.material.opacity = 0.8 * (1 - k);
      });
    } else {
      // Magic: a ring blooming outward in the spell's colour, and a spinning star
      const ring = fx('ring', () => new THREE.Mesh(GEO.ring, add(0xffffff)));
      ring.material.color.setHex(color);
      ring.position.copy(pos).addScaledVector(camDir, -0.5);
      ring.lookAt(ring.position.clone().sub(camDir));
      spawn(ring, 0.35, (k, f) => {
        f.m.scale.setScalar((0.3 + (1 - (1 - k) * (1 - k)) * 1.9) * big);
        f.m.material.opacity = 0.9 * (1 - k);
      });
      const st = fx('star', () => new THREE.Mesh(GEO.star, add(0xffffff)));
      st.material.color.setHex(color).lerp(new THREE.Color(0xffffff), 0.5);
      st.position.copy(ring.position);
      st.quaternion.copy(ring.quaternion);
      spawn(st, 0.28, (k, f) => {
        f.m.scale.setScalar((0.25 + k * 0.6) * big);
        f.m.rotation.z += 0.25;
        f.m.material.opacity = 1 - k;
      });
    }
  }

  function update(dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const f = live[i];
      f.t += dt;
      const k = Math.min(1, f.t / f.life);
      f.fn(k, f);
      if (k >= 1) { done(f.m); live.splice(i, 1); }
    }
  }
  function clear() {
    for (const f of live) done(f.m);
    live.length = 0;
  }

  return { make, release, step, trail, lookOf, hit, update, clear };
}
