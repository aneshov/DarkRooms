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
  clockwork: { prop: 'cogHalo', motes: { colors: [0x9ae8ff, 0xd8f4ff, 0xc8a860], rate: 14, rise: 0.25, spread: 0.6, size: 0.045, life: 1.8 }, light: 0x7ae8ff },
  moonsilver: { prop: 'crescent', motes: { colors: [0xffffff, 0xd8e4ff, 0xb8c8ff], rate: 18, rise: 0.45, spread: 0.6, size: 0.045, life: 1.5 }, light: 0xd8e4ff },
  barrow: { prop: 'candles', motes: { colors: [0x7aff5a, 0xd8ffc8, 0x2a6a1a], rate: 18, rise: 0.7, spread: 0.6, size: 0.05, life: 1.4 }, light: 0x6aff4a },
  lantern: { prop: 'lantern', motes: { colors: [0xffe0a0, 0xffc870, 0xfff6e0], rate: 14, rise: 0.35, spread: 0.6, size: 0.045, life: 1.6 }, light: 0xffc870 },
  starfall: { prop: 'starCrown', motes: { colors: [0xfff2c4, 0xffe08a, 0xc8d0ff], rate: 16, rise: -0.55, spread: 0.7, size: 0.045, life: 1.7, from: 'top' }, light: 0xffe8a8 },
  vigil: { prop: 'dawn', motes: { colors: [0xffd8b0, 0xffb890, 0xfff2e0], rate: 16, rise: 0.5, spread: 0.55, size: 0.045, life: 1.4 }, light: 0xffc8a0 },
  spectral: { prop: 'halo', motes: { colors: [0x6affe0, 0xd0fff4, 0x2ab8a0], rate: 22, rise: 0.3, spread: 0.55, size: 0.05, life: 1.4 }, light: 0x5affd8 },
  abyssal: { prop: 'horns', motes: { colors: [0x6a1aa0, 0x2a0a40, 0xb040ff], rate: 30, rise: 1.2, spread: 0.45, size: 0.065, life: 1.0 }, light: 0x8a2aff },
};

// ---------- The vestment's look on the fighter ----------
// A gradient map over the model's own shading instead of a flat multiply: the texture's brightness picks a
// colour between the vestment's shadow, middle and highlight tones, so folds, seams and highlights survive
// and nothing turns muddy. Strongly coloured details (eyes, gems, glowing cracks) keep their own colour. A
// soft rim light in the vestment's colour lifts the silhouette; no flat glow is laid over the whole body.
// Uniforms are per material, so switching vestments on the select screen never recompiles a shader.
const vestTime = { value: 0 };
const _c = new THREE.Color();
// How much to brighten a texture's tones so its average lands mid-gradient: a near-black knight and a pale
// fairy both get the whole range from shadow to highlight. Measured once per texture on a tiny canvas.
const gainCache = new WeakMap();
function textureGain(m) {
  const img = m.map?.image;
  if (!img || typeof document === 'undefined') return 1.15;
  if (gainCache.has(img)) return gainCache.get(img);
  let gain = 1.15;
  try {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 32;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data;
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
      n++;
    }
    const mean = n ? sum / n : 0.4;
    gain = Math.min(3.6, Math.max(0.9, 0.5 / Math.max(0.05, mean)));
  } catch { /* a texture the canvas cannot read keeps the default */ }
  gainCache.set(img, gain);
  return gain;
}
function vestUniforms(m) {
  if (m.userData.vestU) return m.userData.vestU;
  const u = m.userData.vestU = {
    vestDark: { value: new THREE.Color() }, vestMid: { value: new THREE.Color() }, vestLight: { value: new THREE.Color() },
    vestAmount: { value: 0 }, vestLift: { value: 0 }, vestGain: { value: textureGain(m) }, vestRim: { value: new THREE.Color(0, 0, 0) }, vestPulse: { value: 0 }, vestTime,
  };
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 vestDark; uniform vec3 vestMid; uniform vec3 vestLight; uniform float vestAmount; uniform float vestGain; uniform float vestLift;
uniform vec3 vestRim; uniform float vestPulse; uniform float vestTime;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vestAmount > 0.0) {
  vec3 c0 = diffuseColor.rgb;
  float lum = dot(c0, vec3(0.2126, 0.7152, 0.0722));
  float l = clamp(pow(lum, 0.4545) * vestGain, 0.0, 1.0);
  vec3 g = l < 0.5 ? mix(vestDark, vestMid, l * 2.0) : mix(vestMid, vestLight, l * 2.0 - 1.0);
  float sat = max(c0.r, max(c0.g, c0.b)) - min(c0.r, min(c0.g, c0.b));
  // Keep only details that are both strongly coloured and bright (eyes, gems, glowing cracks)
  float keep = smoothstep(0.35, 0.65, sat / max(0.05, max(c0.r, max(c0.g, c0.b)))) * smoothstep(0.5, 0.85, pow(lum, 0.4545) * vestGain);
  diffuseColor.rgb = mix(c0, g, vestAmount * (1.0 - 0.85 * keep));
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float rimK = 1.0 - abs(dot(normal, normalize(vViewPosition)));
  float breathe = 1.0 + vestPulse * 0.35 * sin(vestTime * 2.4);
  totalEmissiveRadiance += vestRim * pow(rimK, 2.6) * breathe;
  // A little self-light that follows the recoloured texture, so pale vestments still read by moonlight
  totalEmissiveRadiance += diffuseColor.rgb * vestLift;
}`);
  };
  const key = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => (key ? key() : '') + '|vest';
  m.needsUpdate = true;
  return u;
}
// vest: an entry of VESTMENTS in progression.js (tone, rim)
export function applyVestmentLook(root, vest) {
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m || !m.isMeshStandardMaterial) continue;
      // Undo the old flat-multiply recolour if a material still carries it
      if (m.userData.vestBase) { m.color.copy(m.userData.vestBase.color); delete m.userData.vestBase; }
      const u = vestUniforms(m);
      const [d, mid, l, amt] = vest.tone || [0, 0, 0, 0];
      u.vestDark.value.setHex(d); u.vestMid.value.setHex(mid); u.vestLight.value.setHex(l);
      u.vestAmount.value = amt;
      u.vestLift.value = vest.tone?.[4] ?? 0.05;
      if (vest.rim) u.vestRim.value.setHex(vest.rim[0]).multiplyScalar(vest.rim[1]);
      else u.vestRim.value.setRGB(0, 0, 0);
      u.vestPulse.value = vest.rim?.[2] ? 1 : 0;
    }
  });
}

const add = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const solid = (color, emissive = 0x000000, ei = 0) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: ei, roughness: 0.45, metalness: 0.6, flatShading: true });

// A tapered horn/tine along a curve: rings shrinking from r0 to r1, closed at the tip
function taper(points, r0, r1, radial = 7, seg = 14) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const frames = curve.computeFrenetFrames(seg, false);
  const pos = [], idx = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, c = curve.getPointAt(t), r = THREE.MathUtils.lerp(r0, r1, Math.pow(t, 0.8));
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * TAU;
      const n = frames.normals[i].clone().multiplyScalar(Math.cos(a)).add(frames.binormals[i].clone().multiplyScalar(Math.sin(a)));
      pos.push(c.x + n.x * r, c.y + n.y * r, c.z + n.z * r);
    }
  }
  const tip = curve.getPointAt(1);
  pos.push(tip.x, tip.y, tip.z);
  for (let i = 0; i < seg; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + (j + 1) % radial, c = a + radial, d = b + radial;
    idx.push(a, c, b, b, c, d);
  }
  const top = (seg + 1) * radial, last = seg * radial;
  for (let j = 0; j < radial; j++) idx.push(last + j, top, last + (j + 1) % radial);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Props are built about 1 m wide for a 1.8 m fighter and scaled per fighter. Origin: the top of the head.
function buildProp(kind) {
  const g = new THREE.Group();
  if (kind === 'crown') {
    const gold = solid(0xd8a830, 0x5a3a00, 0.6);
    gold.flatShading = false;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.07, 18, 1, true), gold);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.01, 4, 24), gold);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = -0.035;
    g.add(lip);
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
  } else if (kind === 'dawn') {
    // A rising sun behind the head: a half disc of light and its rays
    const sun = new THREE.Mesh(new THREE.CircleGeometry(0.12, 20, 0, Math.PI), add(0xffe2c4, 0.9));
    sun.position.set(0, 0.0, -0.12);
    g.add(sun);
    for (let i = 0; i < 9; i++) {
      const a = (i / 8) * Math.PI;
      const ray = new THREE.Mesh(new THREE.PlaneGeometry(0.025, 0.14).translate(0, 0.21, 0), add(0xffb890, 0.7));
      ray.position.set(0, 0, -0.125);
      ray.rotation.z = a - Math.PI / 2;
      g.add(ray);
    }
    g.userData.bob = true;
  } else if (kind === 'cogHalo') {
    // A brass cog standing behind the head, slowly turning, a cold glow at its hub
    const brass = solid(0x8a7038, 0x2a2008, 0.5);
    const cog = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 4, 24), brass);
    cog.add(ring);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03), brass);
      tooth.position.set(Math.cos(a) * 0.235, Math.sin(a) * 0.235, 0);
      tooth.rotation.z = a;
      cog.add(tooth);
    }
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.018, 0.018), brass);
      spoke.rotation.z = (i / 3) * Math.PI;
      cog.add(spoke);
    }
    const hubGlow = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12), add(0x9ae8ff, 0.95));
    hubGlow.position.z = 0.012;
    cog.add(hubGlow);
    cog.position.set(0, 0.02, -0.14);
    cog.userData.turn = true;
    g.add(cog);
    g.userData.cog = cog;
  } else if (kind === 'starCrown') {
    // Seven little four-pointed stars circling over the head on a faint ring, slowly turning
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.005, 3, 32), add(0xc8d0ff, 0.35));
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU, big = i % 2 === 0;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(big ? 0.032 : 0.022), add(big ? 0xfff2c4 : 0xffe08a, 1));
      star.scale.set(0.45, 1, 0.45);
      star.position.set(Math.cos(a) * 0.19, 0.02 + (big ? 0.025 : 0), Math.sin(a) * 0.19);
      g.add(star);
    }
    g.position.y = 0.12;
    g.userData.spin = 0.6;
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
    const mat = voidH ? solid(0x2a0a50, 0x8a3aff, 0.9) : solid(0x140818, 0x7a20c0, 0.6);
    mat.flatShading = false;
    const tipMat = add(voidH ? 0xc890ff : 0xb040ff, 0.9);
    for (const side of [-1, 1]) {
      // Abyssal: ram horns sweeping back and out; void: thin horns curling up and inward
      const pts = voidH
        ? [[0.07, 0, 0], [0.12, 0.1, -0.02], [0.13, 0.22, -0.05], [0.08, 0.32, -0.06]]
        : [[0.08, 0, 0], [0.16, 0.06, -0.04], [0.22, 0.04, -0.12], [0.21, -0.04, -0.17], [0.16, -0.06, -0.12]];
      const horn = new THREE.Mesh(taper(pts.map(([x, y, z]) => [x * side, y, z]), voidH ? 0.026 : 0.04, 0.003), mat);
      g.add(horn);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(voidH ? 0.016 : 0.012, 6, 4), tipMat);
      const tip = pts[pts.length - 1];
      glint.position.set(tip[0] * side, tip[1], tip[2]);
      g.add(glint);
    }
    g.position.y = -0.05;
  } else if (kind === 'antlers') {
    const bone = solid(0xe8e0c8, 0x403828, 0.25);
    bone.flatShading = false;
    for (const side of [-1, 1]) {
      const S = ([x, y, z]) => [x * side, y, z];
      g.add(new THREE.Mesh(taper([[0.07, 0, 0], [0.12, 0.08, -0.02], [0.2, 0.17, -0.04], [0.26, 0.28, -0.03]].map(S), 0.02, 0.004), bone));
      g.add(new THREE.Mesh(taper([[0.12, 0.08, -0.02], [0.1, 0.16, 0.01], [0.09, 0.23, 0.02]].map(S), 0.011, 0.003), bone));
      g.add(new THREE.Mesh(taper([[0.2, 0.17, -0.04], [0.25, 0.2, 0.0], [0.31, 0.22, 0.02]].map(S), 0.01, 0.003), bone));
    }
    g.position.y = -0.05;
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
  } else if (kind === 'lantern') {
    // A little caged lantern that floats beside the head, swinging gently
    const brass = solid(0x8a6a2a, 0x3a2408, 0.4);
    const lantern = new THREE.Group();
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.12, 6, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a2620, wireframe: true }));
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.05, 6), brass); cap.position.y = 0.085;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 6), brass); base.position.y = -0.065;
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), add(0xfff0c8, 1));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), add(0xffc870, 0.35));
    lantern.add(cage, cap, base, flame, halo);
    lantern.position.set(0.22, 0.05, 0.02);
    g.add(lantern);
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
  crescent: 'a floating crescent moon', cogHalo: 'a turning cog', dawn: 'a rising sun', starCrown: 'a ring of stars', lantern: 'a floating lantern', horns: 'abyssal horns', voidHorns: 'void horns', antlers: 'bone antlers', iceCrown: 'an ice crown', candles: 'circling soul-candles' };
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
  const _fade = new THREE.Color();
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
    // A slow spiral around the fighter rather than a random jitter
    const swirl = (m.swirl ?? 0.35) * (Math.random() < 0.5 ? 1 : 0.6);
    vel[k] = -Math.sin(ang) * swirl + (Math.random() - 0.5) * 0.1; vel[k + 1] = m.rise * (0.6 + Math.random() * 0.8);
    vel[k + 2] = Math.cos(ang) * swirl + (Math.random() - 0.5) * 0.1;
    life[n] = max[n] = m.life * (0.6 + Math.random() * 0.6);
    size[n] = m.size * (0.6 + Math.random() * 0.8);
    col[n] = (col[n] || new THREE.Color()).setHex(m.colors[(Math.random() * m.colors.length) | 0]);
    n++;
  }

  function update(dt) {
    vestTime.value += dt;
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
          if (a.prop.userData.cog) a.prop.userData.cog.rotation.z = a.t * 0.8;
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
      // Grow in, twinkle, shrink and fade out (additive: a darker colour is a fainter mote)
      const s = size[i] * Math.min(1, f * 3, (1 - f) * 8 + 0.3) * (0.85 + 0.15 * Math.sin(life[i] * 18 + i));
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
      mesh.setColorAt(w, _fade.copy(col[w]).multiplyScalar(Math.min(1, f * 2.2, (1 - f) * 6)));
      w++;
    }
    n = w;
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  return { attach, detach, update };
}
