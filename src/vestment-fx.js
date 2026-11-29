// Vestment effects: what makes an unlocked vestment feel like a reward, not just a recolour.
// Each vestment can add a particle aura (motes rising, falling or drifting around the fighter) and a prop worn
// at the head (crowns, horns, halos, a crescent moon). Props follow the head bone's position and the body's
// facing (not the head's own axes, which differ from rig to rig), so they sit right on every fighter.
// Used on the select-screen preview and in the fight. Everything is procedural and cheap.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const TAU = Math.PI * 2;

// motes: colors, rate (per second), rise (m/s, negative falls), spread (radius), size, life
// prop: the headgear's kind; light: a faint coloured light that travels with the fighter
export const VESTMENT_FX = {
  midnight: { motes: { colors: [0x3a4ab0, 0x7a88ff], rate: 9, rise: 0.35, spread: 0.55, size: 0.045, life: 1.6 } },
  bone: { prop: 'antlers', motes: { colors: [0xe8e0c8, 0xb8b0a0], rate: 7, rise: 0.15, spread: 0.6, size: 0.04, life: 2 } },
  gilded: { perk: 'gold-filled seams and drifting gold leaf', motes: { colors: [0xffd060, 0xfff0b0, 0xc89020], rate: 8, rise: -0.25, spread: 0.6, size: 0.04, life: 2.2, from: 'top' } },
  ember: { perk: 'molten cracks and a storm of embers', motes: { colors: [0xff6a1a, 0xffb040, 0xff3010], rate: 34, rise: 1.6, spread: 0.4, size: 0.05, life: 1.1 }, light: 0xff5a20 },
  void: { prop: 'voidHorns', motes: { colors: [0x8a3aff, 0x4a10a0, 0xc890ff], rate: 18, rise: 0.6, spread: 0.6, size: 0.06, life: 1.5 } },
  rime: { prop: 'iceCrown', motes: { colors: [0xeaf8ff, 0x9fdcff], rate: 18, rise: -0.7, spread: 0.75, size: 0.045, life: 1.6, from: 'top' }, light: 0x8ad8ff },
  eclipse: { prop: 'eclipseHalo', motes: { colors: [0x9a8aff, 0x5a3ad0, 0xe0dcff], rate: 16, rise: 0.4, spread: 0.6, size: 0.05, life: 1.6 } },
  clockwork: { perk: 'afterimages that trail behind you', echo: { count: 3, every: 0.07, color: 0x5ad8ff }, motes: { colors: [0x9ae8ff, 0xd8f4ff], rate: 8, rise: 0.2, spread: 0.6, size: 0.035, life: 1.6 } },
  horizon: { perk: 'a void for skin and two black holes circling you', wisps: { count: 2, color: 0xa070ff, radius: 0.85, hole: true }, motes: { colors: [0xa070ff, 0xe8dcff, 0x3a1890], rate: 12, rise: -0.15, spread: 0.7, size: 0.035, life: 1.2 } },
  moonsilver: { prop: 'crescent', motes: { colors: [0xffffff, 0xd8e4ff, 0xb8c8ff], rate: 18, rise: 0.45, spread: 0.6, size: 0.045, life: 1.5 }, light: 0xd8e4ff },
  barrow: { perk: 'three soul-wisps circling you', wisps: { count: 3, color: 0x8aff6a, radius: 0.75 }, motes: { colors: [0x7aff5a, 0xd8ffc8, 0x2a6a1a], rate: 6, rise: 0.5, spread: 0.6, size: 0.04, life: 1.4 }, light: 0x6aff4a },
  lantern: { perk: 'a living shadow, smoke rising off it', motes: { colors: [0x3a3a44, 0x5a5a66, 0x26262e], rate: 30, rise: 0.9, spread: 0.35, size: 0.09, life: 1.6, swirl: 0.15 } },
  starfall: { perk: 'a night sky for skin', motes: { colors: [0xfff2c4, 0xffe08a, 0xc8d0ff], rate: 16, rise: -0.55, spread: 0.7, size: 0.045, life: 1.7, from: 'top' }, light: 0xffe8a8 },
  vigil: { prop: 'dawn', motes: { colors: [0xffd8b0, 0xffb890, 0xfff2e0], rate: 16, rise: 0.5, spread: 0.55, size: 0.045, life: 1.4 }, light: 0xffc8a0 },
  spectral: { perk: 'a body half out of this world', motes: { colors: [0x6affe0, 0xd0fff4, 0x2ab8a0], rate: 22, rise: 0.3, spread: 0.55, size: 0.05, life: 1.4 }, light: 0x5affd8 },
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
    // A pattern drawn on the body (bind-pose position, in metres): 1 veins, 2 a night sky, 3 sweeping bands, 4 a phantom
    vestPat: { value: 0 }, vestPatCol: { value: new THREE.Color() }, vestPatCol2: { value: new THREE.Color() }, vestPatK: { value: new THREE.Vector4() }, vestUnit: { value: 1 },
  };
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float vestUnit; varying vec3 vVestP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvVestP = transformed * vestUnit;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 vestDark; uniform vec3 vestMid; uniform vec3 vestLight; uniform float vestAmount; uniform float vestGain; uniform float vestLift;
uniform vec3 vestRim; uniform float vestPulse; uniform float vestTime;
uniform float vestPat; uniform vec3 vestPatCol; uniform vec3 vestPatCol2; uniform vec4 vestPatK; varying vec3 vVestP;
vec3 vHash3(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
// Distance to the nearest cell border of a 3D Voronoi pattern (x), and the cell's id (y)
vec2 vVein(vec3 p) {
  vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z)), h = vHash3(i + g), r = g + h - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = h.x; } else if (d < d2) d2 = d;
  }
  return vec2(sqrt(d2) - sqrt(d1), id);
}
float vStars(vec3 p, float density) {
  vec3 c = floor(p), h = vHash3(c);
  if (h.x < 1.0 - density) return 0.0;
  float d = length(fract(p) - (0.25 + 0.5 * h));
  return smoothstep(0.3, 0.0, d) * (0.45 + 0.55 * sin(vestTime * (1.5 + h.y * 4.0) + h.z * 40.0));
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vestAmount > 0.0) {
  vec3 c0 = diffuseColor.rgb;
  float lum = dot(c0, vec3(0.2126, 0.7152, 0.0722));
  float l = clamp(pow(lum, 0.4545) * vestGain, 0.0, 1.0);
  vec3 g = l < 0.5 ? mix(vestDark, vestMid, l * 2.0) : mix(vestMid, vestLight, l * 2.0 - 1.0);
  float sat = max(c0.r, max(c0.g, c0.b)) - min(c0.r, min(c0.g, c0.b));
  // Keep only details that are both strongly coloured and bright (eyes, gems, glowing cracks)
  float keep = smoothstep(0.35, 0.65, sat / max(0.05, max(c0.r, max(c0.g, c0.b)))) * smoothstep(0.5, 0.85, pow(lum, 0.4545) * vestGain);
  if (vestPat > 1.5 && vestPat < 2.5) keep *= step(0.9, sat / max(0.05, max(c0.r, max(c0.g, c0.b)))); // the night sky swallows all but glowing eyes
  diffuseColor.rgb = mix(c0, g, vestAmount * (1.0 - 0.85 * keep));
}
// The phantom: a screen-door that ripples up the body, half here, half not (no sorting, PS2-style)
if (vestPat > 3.5) {
  float dth = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
  if (dth > vestPatK.x + vestPatK.y * sin(vVestP.y * 7.0 - vestTime * 2.6)) discard;
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float rimK = 1.0 - abs(dot(normal, normalize(vViewPosition)));
  float breathe = 1.0 + vestPulse * 0.35 * sin(vestTime * 2.4);
  totalEmissiveRadiance += vestRim * pow(rimK, 2.6) * breathe;
  // A little self-light that follows the recoloured texture, so pale vestments still read by moonlight
  totalEmissiveRadiance += diffuseColor.rgb * vestLift;
  if (vestPat > 0.5 && vestPat < 1.5) {
    // Veins: thin seams along cell borders (kintsugi gold), or molten cracks that pulse cell by cell
    vec2 v = vVein(vVestP * vestPatK.x);
    float seam = 1.0 - smoothstep(0.0, vestPatK.y, v.x);
    float beat = mix(1.0, 0.35 + 0.65 * (0.5 + 0.5 * sin(vestTime * 2.2 + v.y * 6.283 + vVestP.y * 2.0)), vestPatK.z);
    totalEmissiveRadiance += vestPatCol * seam * beat * vestPatK.w;
    totalEmissiveRadiance += vestPatCol2 * (1.0 - smoothstep(0.0, vestPatK.y * 2.5, v.x)) * beat * vestPatK.w * 0.18;
  } else if (vestPat > 1.5 && vestPat < 2.5) {
    // A night sky for skin: two layers of twinkling stars over a slow nebula
    vec3 p = vVestP * vestPatK.x;
    float st = vStars(p, vestPatK.y) + 0.6 * vStars(p * 2.1 + 7.0, vestPatK.y);
    float neb = 0.5 + 0.5 * sin(vVestP.x * 3.1 + vestTime * 0.21) * sin(vVestP.y * 2.3 - vestTime * 0.13) * sin(vVestP.z * 2.7 + 1.3);
    totalEmissiveRadiance += vestPatCol * st * vestPatK.w + vestPatCol2 * pow(neb, 3.0) * vestPatK.z;
  } else if (vestPat > 2.5 && vestPat < 3.5) {
    // Bands of light sweeping up the body, the hours running out
    float b = fract(vVestP.y * vestPatK.x - vestTime * vestPatK.y);
    float line = smoothstep(0.0, 0.03, b) * (1.0 - smoothstep(0.03, 0.12, b));
    totalEmissiveRadiance += vestPatCol * line * vestPatK.w;
  }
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
      // pattern: [kind, colour, second colour, k (four numbers)]
      const pat = vest.pattern;
      u.vestPat.value = pat ? PATTERNS[pat[0]] : 0;
      if (pat) { u.vestPatCol.value.setHex(pat[1]); u.vestPatCol2.value.setHex(pat[2]); u.vestPatK.value.set(...pat[3]); }
    }
    // The pattern is measured in metres on the bind pose, whatever the rig's units
    if (!o.userData.vestUnit) {
      o.userData.vestUnit = true;
      const prev = o.onBeforeRender, sc = new THREE.Vector3();
      o.onBeforeRender = function (...args) {
        prev?.apply(this, args);
        // Skinned meshes often keep their geometry in other units than their bones show: measure once how big
        // the posed mesh is against its raw geometry
        if (this.userData.vestK == null) {
          const g = this.geometry; if (!g.boundingBox) g.computeBoundingBox();
          let hw = g.boundingBox.max.y - g.boundingBox.min.y;
          if (this.isSkinnedMesh) { try { this.computeBoundingBox(); hw = this.boundingBox.max.y - this.boundingBox.min.y; } catch { /* keep the raw height */ } }
          const hg = g.boundingBox.max.y - g.boundingBox.min.y;
          this.userData.vestK = hg > 1e-6 ? hw / hg : 1;
        }
        const k = sc.setFromMatrixScale(this.matrixWorld).x * this.userData.vestK;
        for (const m of [].concat(this.material)) if (m?.userData.vestU) m.userData.vestU.vestUnit.value = k;
      };
    }
  });
}
const PATTERNS = { veins: 1, sky: 2, bands: 3, phantom: 4 };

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
  if (kind === 'eclipseHalo') {
    // A black sun behind the head with a burning rim
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32), new THREE.MeshBasicMaterial({ color: 0x050308 }));
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.235, 40), add(0xe0dcff, 0.95));
    const corona = new THREE.Mesh(new THREE.RingGeometry(0.235, 0.36, 40), add(0x8a7aff, 0.35));
    const back = new THREE.Group();
    back.add(corona, disc, rim);
    back.position.set(0, -0.05, -0.12);
    g.add(back);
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
const PROP_NAMES = { eclipseHalo: 'an eclipse halo', crescent: 'a floating crescent moon', dawn: 'a rising sun',
  horns: 'abyssal horns', voidHorns: 'void horns', antlers: 'bone antlers', iceCrown: 'an ice crown' };
export function vestmentPerks(id) {
  const c = VESTMENT_FX[id];
  if (!c) return '';
  return c.perk || [c.prop && PROP_NAMES[c.prop], c.motes && 'an aura'].filter(Boolean).join(' and ');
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
    // Wisps: little souls circling the body at different heights, each trailing motes
    if (cfg.wisps) {
      a.wisps = [];
      for (let i = 0; i < cfg.wisps.count; i++) {
        const w = new THREE.Group();
        if (cfg.wisps.hole) { // a tiny black hole: a dark core inside a bright tilted ring
          w.add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0x000000 })));
          const disc = new THREE.Mesh(new THREE.RingGeometry(0.085, 0.17, 20), add(cfg.wisps.color, 0.9));
          disc.rotation.x = Math.PI / 2 - 0.4;
          w.add(disc);
        } else {
          w.add(new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), add(0xeaffe0, 1)));
          w.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), add(cfg.wisps.color, 0.35)));
        }
        w.scale.setScalar(height / 1.8);
        scene.add(w);
        a.wisps.push(w);
      }
    }
    // Echoes: copies of the fighter that replay where she was a moment ago (her pose and place, from a history)
    if (cfg.echo) {
      a.bones = [];
      root.traverse(o => { if (o.isBone) a.bones.push(o); });
      a.hist = [];
      a.echoes = [];
      for (let i = 0; i < cfg.echo.count; i++) {
        const e = cloneSkinned(root);
        const mat = new THREE.MeshBasicMaterial({ color: cfg.echo.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
        e.traverse(o => { if (o.isMesh) { o.material = mat; o.frustumCulled = false; } if (o.isLight) o.visible = false; });
        e.matrixAutoUpdate = false;
        e.userData.mat = mat;
        e.userData.bones = [];
        e.traverse(o => { if (o.isBone) e.userData.bones.push(o); });
        scene.add(e);
        a.echoes.push(e);
      }
    }
    attached.push(a);
  }
  function detach(root) {
    const i = attached.findIndex(a => a.root === root);
    if (i < 0) return;
    const a = attached[i];
    if (a.prop) scene.remove(a.prop);
    if (a.light) { scene.remove(a.light); a.light.dispose(); }
    for (const w of a.wisps || []) scene.remove(w);
    for (const e of a.echoes || []) { scene.remove(e); e.userData.mat.dispose(); }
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

  function emitAt(p, colors, sz, lf) {
    if (n >= MAX) return;
    const k = n * 3;
    pos[k] = p.x; pos[k + 1] = p.y; pos[k + 2] = p.z;
    vel[k] = (Math.random() - 0.5) * 0.1; vel[k + 1] = 0.1; vel[k + 2] = (Math.random() - 0.5) * 0.1;
    life[n] = max[n] = lf * (0.7 + Math.random() * 0.5);
    size[n] = sz;
    col[n] = (col[n] || new THREE.Color()).setHex(colors[(Math.random() * colors.length) | 0]);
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
        }
      }
      if (a.wisps) {
        const W = a.cfg.wisps, s = a.height / 1.8;
        a.wisps.forEach((w, i) => {
          w.visible = on;
          const ang = a.t * (1.3 + i * 0.25) + (i / a.wisps.length) * TAU;
          w.position.set(origin.x + Math.cos(ang) * W.radius * s, origin.y + a.height * (0.35 + 0.22 * i) + Math.sin(a.t * 2 + i) * 0.08, origin.z + Math.sin(ang) * W.radius * s);
          if (on && Math.random() < dt * 22) emitAt(w.position, [W.color, W.hole ? 0xe8dcff : 0xd8ffc8], 0.035 * s, 0.7);
        });
      }
      if (a.echoes) {
        // Record a snapshot every `every` seconds: where she stood and every bone's pose
        a.root.updateWorldMatrix(true, false);
        if ((a.snap = (a.snap || 0) - dt) <= 0) {
          a.snap = a.cfg.echo.every;
          const q = new Float32Array(a.bones.length * 7);
          a.bones.forEach((b, j) => { b.quaternion.toArray(q, j * 7); b.position.toArray(q, j * 7 + 4); });
          a.hist.unshift({ m: a.root.matrixWorld.clone(), q });
          a.hist.length = Math.min(a.hist.length, a.echoes.length + 1);
        }
        a.echoes.forEach((e, i) => {
          const h = a.hist[i + 1];
          e.visible = on && !!h;
          if (!e.visible) return;
          e.matrix.copy(h.m);
          e.userData.bones.forEach((b, j) => { if (j < a.bones.length) { b.quaternion.fromArray(h.q, j * 7); b.position.fromArray(h.q, j * 7 + 4); } });
          e.updateMatrixWorld(true);
          // Brighter the farther it lags behind; a faint shimmer even standing still
          const lag = _v.setFromMatrixPosition(h.m).distanceTo(origin);
          e.userData.mat.opacity = (0.015 + 0.1 * Math.min(1, lag / 0.9)) * (1 - i / (a.echoes.length + 0.5)); // a whisper: it must never hide the fight
        });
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
