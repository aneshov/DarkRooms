// Vestment effects: what makes an unlocked vestment feel like a reward, not just a recolour.
// Each vestment can add a particle aura (motes rising, falling or drifting around the fighter) and a prop worn
// at the head (crowns, horns, halos, a crescent moon). Props follow the head bone's position and the body's
// facing (not the head's own axes, which differ from rig to rig), so they sit right on every fighter.
// Used on the select-screen preview and in the fight. Everything is procedural and cheap.
import * as THREE from 'three';

const TAU = Math.PI * 2;

// motes: colors, rate (per second), rise (m/s, negative falls), spread (radius), size, life
// prop: the headgear's kind; light: a faint coloured light that travels with the fighter
export const VESTMENT_FX = {
  midnight: { motes: { colors: [0x3a4ab0, 0x7a88ff], rate: 9, rise: 0.35, spread: 0.55, size: 0.045, life: 1.6 } },
  bone: { prop: 'antlers', motes: { colors: [0xe8e0c8, 0xb8b0a0], rate: 7, rise: 0.15, spread: 0.6, size: 0.04, life: 2 } },
  gilded: { prop: 'crown', motes: { colors: [0xffd060, 0xfff0b0, 0xffb020], rate: 16, rise: 0.5, spread: 0.55, size: 0.05, life: 1.2 }, light: 0xffc050 },
  ember: { prop: 'circlet', motes: { colors: [0xff6a1a, 0xffb040, 0xff3010], rate: 26, rise: 1.5, spread: 0.45, size: 0.055, life: 1.1 }, light: 0xff5a20 },
  void: { prop: 'voidHorns', motes: { colors: [0x8a3aff, 0x4a10a0, 0xc890ff], rate: 18, rise: 0.6, spread: 0.6, size: 0.06, life: 1.5 } },
  rime: { prop: 'iceCrown', motes: { colors: [0xeaf8ff, 0x9fdcff], rate: 18, rise: -0.7, spread: 0.75, size: 0.045, life: 1.6, from: 'top' }, light: 0x8ad8ff },
  eclipse: { prop: 'eclipseHalo', motes: { colors: [0x9a8aff, 0x5a3ad0, 0xe0dcff], rate: 16, rise: 0.4, spread: 0.6, size: 0.05, life: 1.6 } },
  moonsilver: { prop: 'crescent', motes: { colors: [0xffffff, 0xd8e4ff, 0xb8c8ff], rate: 18, rise: 0.45, spread: 0.6, size: 0.045, life: 1.5 }, light: 0xd8e4ff },
  barrow: { prop: 'candles', motes: { colors: [0x7aff5a, 0xd8ffc8, 0x2a6a1a], rate: 18, rise: 0.7, spread: 0.6, size: 0.05, life: 1.4 }, light: 0x6aff4a },
  spectral: { prop: 'halo', motes: { colors: [0x6affe0, 0xd0fff4, 0x2ab8a0], rate: 22, rise: 0.3, spread: 0.55, size: 0.05, life: 1.4 }, light: 0x5affd8 },
  abyssal: { prop: 'horns', motes: { colors: [0x6a1aa0, 0x2a0a40, 0xb040ff], rate: 30, rise: 1.2, spread: 0.45, size: 0.065, life: 1.0 }, light: 0x8a2aff },
};

const add = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const solid = (color, emissive = 0x000000, ei = 0) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, roughness: 0.45, metalness: 0.6, flatShading: true });

// Props are built about 1 m wide for a 1.8 m fighter and scaled per fighter. Origin: the top of the head.
function buildProp(kind) {
  const g = new THREE.Group();
  if (kind === 'crown') {
    const gold = solid(0xd8a830, 0x5a3a00, 0.6);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.07, 10, 1, true), gold);
    g.add(band);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.11, 4), gold);
      spike.position.set(Math.cos(a) * 0.135, 0.085, Math.sin(a) * 0.135);
      g.add(spike);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.018), solid(0xff3050, 0xff2040, 1.2));
      gem.position.set(Math.cos(a) * 0.142, 0.005, Math.sin(a) * 0.142);
      if (i % 2 === 0) g.add(gem);
    }
    g.position.y = -0.03;
  } else if (kind === 'circlet') {
    // A ring of embers floating over the head, slowly turning
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 4, 24), add(0xff7a2a, 0.9));
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.09, 5), add(0xffb040, 0.95));
      f.position.set(Math.cos(a) * 0.17, 0.04, Math.sin(a) * 0.17);
      g.add(f);
    }
    g.position.y = 0.1;
    g.userData.spin = 1.2;
  } else if (kind === 'halo' || kind === 'eclipseHalo') {
    const eclipse = kind === 'eclipseHalo';
    if (eclipse) {
      // A black sun behind the head with a burning rim
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32), new THREE.MeshBasicMaterial({ color: 0x050308 }));
      const rim = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.235, 40), add(0xe0dcff, 0.95));
      const corona = new THREE.Mesh(new THREE.RingGeometry(0.235, 0.36, 40), add(0x8a7aff, 0.35));
      const back = new THREE.Group();
      back.add(corona, disc, rim);
      back.position.set(0, -0.05, -0.12);
      g.add(back);
    } else {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.014, 6, 36), add(0xbafff0, 1));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.12;
      const glow = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 36), add(0x5affd8, 0.3));
      glow.rotation.x = Math.PI / 2;
      glow.position.y = 0.12;
      g.add(ring, glow);
      g.userData.bob = true;
    }
  } else if (kind === 'crescent') {
    // A crescent moon floating above and behind the head
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 0.14, Math.PI * 0.2, Math.PI * 1.8, false);
    shape.absarc(0.06, 0, 0.11, Math.PI * 1.75, Math.PI * 0.25, true);
    const moon = new THREE.Mesh(new THREE.ShapeGeometry(shape, 20), add(0xf4f8ff, 1));
    moon.position.set(0, 0.2, -0.06);
    moon.rotation.z = Math.PI / 2;
    const halo = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), add(0xb8c8ff, 0.18));
    halo.position.set(0, 0.2, -0.07);
    g.add(halo, moon);
    g.userData.bob = true;
  } else if (kind === 'horns' || kind === 'voidHorns') {
    const voidH = kind === 'voidHorns';
    const mat = voidH ? solid(0x2a0a50, 0x8a3aff, 0.8) : solid(0x1a0a20, 0x6a1aa0, 0.5);
    for (const side of [-1, 1]) {
      // A curved horn from three tapering segments
      let x = side * 0.09, y = 0, r = 0.035, ang = side * 0.5;
      for (let k = 0; k < 3; k++) {
        const len = 0.1 - k * 0.012;
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r, len, 6), mat);
        seg.position.set(x + Math.sin(-ang) * -len * 0.5, y + len * 0.5, -0.02 - k * 0.02);
        seg.rotation.z = -ang;
        g.add(seg);
        x += Math.sin(ang) * len; y += Math.cos(ang) * len; r *= 0.7; ang += side * (voidH ? -0.55 : 0.45);
      }
    }
    g.position.y = -0.04;
  } else if (kind === 'antlers') {
    const bone = solid(0xe8e0c8, 0x403828, 0.2);
    for (const side of [-1, 1]) {
      const main = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.24, 5), bone);
      main.position.set(side * 0.1, 0.1, -0.02);
      main.rotation.z = -side * 0.55;
      g.add(main);
      for (let t = 0; t < 2; t++) {
        const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.012, 0.09, 4), bone);
        tine.position.set(side * (0.13 + t * 0.04), 0.13 + t * 0.06, -0.02);
        tine.rotation.z = side * 0.4;
        g.add(tine);
      }
    }
    g.position.y = -0.04;
  } else if (kind === 'candles') {
    // Three soul-candles circling the head, each with a green flame
    const wax = solid(0xe8e0c8, 0x202010, 0.2);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      const c = new THREE.Group();
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.07, 6), wax);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 6), add(0x8aff6a, 1));
      flame.position.y = 0.06;
      const glow = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), add(0x5aff3a, 0.35));
      glow.position.y = 0.06;
      c.add(stick, flame, glow);
      c.position.set(Math.cos(a) * 0.22, 0.12, Math.sin(a) * 0.22);
      g.add(c);
    }
    g.userData.spin = 1.4;
    g.userData.bob = true;
  } else if (kind === 'iceCrown') {
    const ice = new THREE.MeshStandardMaterial({ color: 0xc8f2ff, emissive: 0x3aa8ff, emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.1, flatShading: true, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      const h = i % 2 ? 0.1 : 0.17;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.03, h, 4), ice);
      sp.position.set(Math.cos(a) * 0.13, h * 0.5, Math.sin(a) * 0.13);
      sp.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
      g.add(sp);
    }
    g.position.y = -0.04;
  }
  return g;
}

// The bone to wear headgear on: a head-top / head-end bone when the rig has one, else the head itself
function findHeadBone(root) {
  let head = null, top = null;
  root.traverse(o => {
    if (!o.isBone) return;
    const n = o.name.toLowerCase();
    if (!top && /head_?end|headtop|head_top/.test(n)) top = o;
    if (!head && /(^|[:_])head$/.test(n)) head = o;
  });
  return { bone: top || head, isTop: !!top };
}

// A short description of what a vestment adds, for the wardrobe and the results card
const PROP_NAMES = { crown: 'a golden crown', circlet: 'an ember circlet', halo: 'a halo', eclipseHalo: 'an eclipse halo',
  crescent: 'a floating crescent moon', horns: 'abyssal horns', voidHorns: 'void horns', antlers: 'bone antlers', iceCrown: 'an ice crown', candles: 'circling soul-candles' };
export function vestmentPerks(id) {
  const c = VESTMENT_FX[id];
  if (!c) return '';
  return [c.prop && PROP_NAMES[c.prop], c.motes && 'an aura'].filter(Boolean).join(' and ');
}

export function createVestmentFx(scene) {
  const MAX = 220;
  const pos = new Float32Array(MAX * 3), vel = new Float32Array(MAX * 3), life = new Float32Array(MAX), max = new Float32Array(MAX), size = new Float32Array(MAX);
  const col = [];
  let n = 0;
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const attached = [];
  const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _e = new THREE.Euler();

  function visible(o) {
    for (let p = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  }

  // root: the fighter's model; body: an object whose world yaw is the fighter's facing; height in metres
  function attach(root, id, height, body = root) {
    detach(root);
    const cfg = VESTMENT_FX[id];
    if (!cfg) return;
    const a = { root, body, cfg, height, acc: 0, t: Math.random() * 10, prop: null, light: null, head: findHeadBone(root) };
    if (cfg.prop && a.head.bone) {
      a.prop = buildProp(cfg.prop);
      a.prop.scale.setScalar(height / 1.8);
      scene.add(a.prop);
    }
    if (cfg.light) {
      a.light = new THREE.PointLight(cfg.light, 0, 4, 2);
      scene.add(a.light);
    }
    attached.push(a);
  }
  function detach(root) {
    const i = attached.findIndex(a => a.root === root);
    if (i < 0) return;
    const a = attached[i];
    if (a.prop) scene.remove(a.prop);
    if (a.light) { scene.remove(a.light); a.light.dispose(); }
    attached.splice(i, 1);
  }

  function emit(a, origin) {
    const m = a.cfg.motes;
    if (!m || n >= MAX) return;
    const k = n * 3, ang = Math.random() * TAU, r = m.spread * (0.4 + Math.random() * 0.6) * (a.height / 1.8);
    const hy = m.from === 'top' ? a.height * 1.05 : Math.random() * a.height * 0.9;
    pos[k] = origin.x + Math.cos(ang) * r; pos[k + 1] = origin.y + hy; pos[k + 2] = origin.z + Math.sin(ang) * r;
    vel[k] = (Math.random() - 0.5) * 0.3; vel[k + 1] = m.rise * (0.6 + Math.random() * 0.8); vel[k + 2] = (Math.random() - 0.5) * 0.3;
    life[n] = max[n] = m.life * (0.6 + Math.random() * 0.6);
    size[n] = m.size * (0.6 + Math.random() * 0.8);
    col[n] = (col[n] || new THREE.Color()).setHex(m.colors[(Math.random() * m.colors.length) | 0]);
    n++;
  }

  function update(dt) {
    for (const a of attached) {
      const on = visible(a.root);
      a.t += dt;
      a.root.getWorldPosition(_v);
      const origin = _v.clone();
      if (on && a.cfg.motes) {
        a.acc += dt * a.cfg.motes.rate;
        while (a.acc >= 1) { a.acc -= 1; emit(a, origin); }
      }
      if (a.prop) {
        a.prop.visible = on;
        if (on) {
          a.root.updateWorldMatrix(true, true);
          a.head.bone.getWorldPosition(a.prop.position);
          // A head bone (not a head-top) sits at the base of the skull: lift to the crown
          if (!a.head.isTop) a.prop.position.y += 0.17 * (a.height / 1.8);
          a.body.getWorldQuaternion(_q);
          _e.setFromQuaternion(_q, 'YXZ');
          a.prop.rotation.set(0, _e.y, 0);
          if (a.prop.userData.spin) a.prop.rotation.y += a.t * a.prop.userData.spin;
          if (a.prop.userData.bob) a.prop.position.y += Math.sin(a.t * 2.2) * 0.02;
        }
      }
      if (a.light) {
        a.light.position.set(origin.x, origin.y + a.height * 0.6, origin.z);
        a.light.intensity = on ? 3 + Math.sin(a.t * 5) * 0.6 : 0;
      }
    }
    // Motes
    let w = 0;
    const arr = mesh.instanceMatrix.array;
    for (let i = 0; i < n; i++) {
      life[i] -= dt;
      if (life[i] <= 0) continue;
      const k = i * 3;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      const f = life[i] / max[i];
      const s = size[i] * Math.min(1, f * 3) ;
      if (w !== i) {
        const kw = w * 3;
        pos[kw] = pos[k]; pos[kw + 1] = pos[k + 1]; pos[kw + 2] = pos[k + 2];
        vel[kw] = vel[k]; vel[kw + 1] = vel[k + 1]; vel[kw + 2] = vel[k + 2];
        life[w] = life[i]; max[w] = max[i]; size[w] = size[i];
        const tmp = col[w]; col[w] = col[i]; col[i] = tmp;
      }
      _m.makeScale(s, s, s);
      _m.setPosition(pos[w * 3], pos[w * 3 + 1], pos[w * 3 + 2]);
      _m.toArray(arr, w * 16);
      mesh.setColorAt(w, col[w]);
      w++;
    }
    n = w;
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  return { attach, detach, update };
}
