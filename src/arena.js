import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Three arenas share one footprint so combat plays the same everywhere:
// the walkable disc is ARENA_RADIUS (player held in by a wall collider), the boss clamps to 26.
//   hub     - moonlit ruin used behind the title, fighter select and boss select
//   inferno - Morgrath's molten throne hall
//   glade   - Vesperine's cursed forest clearing
//   frost   - Ymir's frozen glacier caldera
//   cloister - Caelum's flooded moonlit cloister under an eclipse
//   cairns  - Vorhal's moonlit graveyard field
const ARENA_RADIUS = 30;
const TAU = Math.PI * 2;

export const ARENA_NAMES = { hub: 'The Dark Rooms', inferno: 'The Ashen Throne', glade: 'The Weeping Glade', frost: 'The Frozen Maw', cloister: 'The Drowned Cloister', cairns: 'The Field of Cairns', lamplight: 'The Lamplit Square', belfry: 'The Stopped Belfry', starless: 'The Starless Reach' };

export function buildArena(scene, world, renderer, key = 'hub', sky = null) {
  const build = { hub: buildHub, inferno: buildInferno, glade: buildGlade, frost: buildFrost, cloister: buildCloister, cairns: buildCairns, lamplight: buildLamplight, belfry: buildBelfry, starless: buildStarless }[key] || buildHub;
  const kit = makeKit(scene, world);
  const arena = build(kit, renderer);
  kit.setSky(sky);
  return {
    radius: ARENA_RADIUS,
    key,
    name: ARENA_NAMES[key] || ARENA_NAMES.hub,
    setMood: () => {},
    ...arena,
    setSky: kit.setSky,
    dispose: kit.dispose,
  };
}

// ---------- Shared helpers ----------

// Owns everything one arena adds (meshes, lights, physics, fog), so it can be swapped out whole
function makeKit(scene, world) {
  const group = new THREE.Group();
  scene.add(group);
  const bodies = [];
  const extra = []; // geometries/textures not reachable from the group (collider meshes)
  let atmosphere = { fog: 0x2a2470, density: 0.014, sky: 1, env: 0.9, bg: 0x1a1650 };
  let skyTex = null;
  const applySky = () => {
    const a = atmosphere;
    if (!scene.fog) scene.fog = new THREE.FogExp2(a.fog, a.density);
    scene.fog.color.setHex(a.fog);
    scene.fog.density = a.density;
    if (skyTex) {
      skyTex.mapping = THREE.EquirectangularReflectionMapping;
      scene.environment = skyTex;
      scene.environmentIntensity = a.env;
      scene.background = a.sky > 0 ? skyTex : new THREE.Color(a.bg);
      scene.backgroundIntensity = a.sky;
    } else {
      scene.environment = null;
      scene.background = new THREE.Color(a.bg);
    }
  };
  return {
    group,
    rand: mulberry(1337),
    add(...objs) { group.add(...objs); return objs[0]; },
    // Visible and collidable
    solid(mesh) {
      group.add(mesh);
      mesh.updateMatrixWorld(true);
      bodies.push(world.addStaticMesh(mesh));
      return mesh;
    },
    // Collidable only (never rendered)
    collider(mesh) {
      mesh.updateMatrixWorld(true);
      bodies.push(world.addStaticMesh(mesh));
      extra.push(mesh.geometry);
      return mesh;
    },
    atmosphere(a) { atmosphere = { ...atmosphere, ...a }; applySky(); },
    setSky(tex) { skyTex = tex; applySky(); },
    dispose() {
      scene.remove(group);
      for (const b of bodies) b.remove();
      const seen = new Set(extra);
      group.traverse(o => {
        if (o.geometry) seen.add(o.geometry);
        for (const m of [].concat(o.material || [])) {
          seen.add(m);
          for (const k of ['map', 'emissiveMap', 'alphaMap']) if (m[k]) seen.add(m[k]);
        }
        if (o.isLight) o.dispose?.();
      });
      for (const r of seen) r.dispose?.();
    },
  };
}

function mulberry(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function loadStone(renderer, repeat) {
  const tex = new THREE.TextureLoader().load('assets/teal-stone.webp');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

// Small procedural textures, magnified with nearest filtering for the PS2 look
function canvasTex(size, draw, repeat = [1, 1]) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  draw(cv.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

// Draw something at every wrap offset so the texture tiles without seams
function wrapped(size, fn) {
  for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) fn(ox, oy);
}

function blotches(g, size, rand, colors, count, min, max) {
  for (let i = 0; i < count; i++) {
    const x = rand() * size, y = rand() * size, w = min + rand() * (max - min), h = min + rand() * (max - min);
    g.fillStyle = colors[Math.floor(rand() * colors.length)];
    wrapped(size, (ox, oy) => g.fillRect(Math.round(x + ox), Math.round(y + oy), Math.round(w), Math.round(h)));
  }
}

function glowSprite() {
  return canvasTex(32, (g) => {
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.7)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
  });
}

function additive(color, opacity, extra = {}) {
  return { color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, ...extra };
}

// Give every vertex one colour so differently coloured parts can be merged into one draw call
function paint(geo, hex) {
  const c = new THREE.Color(hex);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

// Displace vertices by a function of their position (seam vertices move together, so no cracks)
function warp(geo, fn) {
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function scatter(kit, geo, mat, list, { shadow = true } = {}) {
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const p = new THREE.Vector3(), s = new THREE.Vector3();
  list.forEach((o, i) => {
    e.set(o.rx || 0, o.ry || 0, o.rz || 0);
    q.setFromEuler(e);
    p.set(o.x, o.y || 0, o.z);
    s.setScalar(o.s || 1);
    if (o.sy) s.y *= o.sy;
    m.compose(p, q, s);
    im.setMatrixAt(i, m);
  });
  im.castShadow = shadow;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  kit.add(im);
  return im;
}

// Points around a ring: count, radius range, optional angle gaps to keep clear
function ringPoints(rand, count, r0, r1, skip = () => false) {
  const out = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 20) {
    const a = rand() * TAU;
    const r = r0 + rand() * (r1 - r0);
    if (skip(a, r)) continue;
    out.push({ a, r, x: Math.cos(a) * r, z: Math.sin(a) * r });
  }
  return out;
}

function moonLight(kit, color, intensity, pos) {
  const moon = new THREE.DirectionalLight(color, intensity);
  moon.position.set(...pos);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = -34; sc.right = 34; sc.top = 34; sc.bottom = -34;
  sc.near = 1; sc.far = 90;
  moon.shadow.bias = -0.0005;
  kit.add(moon);
  return moon;
}

// Invisible cylinder that keeps the player inside the arena
function boundary(kit) {
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, 10, 48, 1, true));
  wall.position.y = 5;
  kit.collider(wall);
}

function trunkCollider(kit, x, z, r, h = 8) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10));
  c.position.set(x, h / 2, z);
  kit.collider(c);
}

// Drifting particles in a box around the arena: rising embers, falling ash, fireflies
function drifters(kit, { count, color, size, spread = 60, height = 18, rise = 0.8, sway = 0.3, tex = null, opacity = 0.8, blend = true }) {
  const pos = new Float32Array(count * 3);
  const rand = mulberry(count * 7 + Math.round(size * 1000));
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rand() - 0.5) * spread;
    pos[i * 3 + 1] = rand() * height;
    pos[i * 3 + 2] = (rand() - 0.5) * spread;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color, size, map: tex, transparent: true, opacity, depthWrite: false,
    blending: blend ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  kit.add(new THREE.Points(geo, mat));
  return {
    mat,
    update(dt, time, speed = 1) {
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        pos[k + 1] += dt * rise * (0.6 + (i % 5) * 0.2) * speed;
        pos[k] += Math.sin(time * 0.7 + i) * dt * sway;
        pos[k + 2] += Math.cos(time * 0.6 + i * 1.3) * dt * sway;
        if (rise > 0 && pos[k + 1] > height) pos[k + 1] = 0;
        if (rise < 0 && pos[k + 1] < 0) pos[k + 1] = height;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// ---------- Hub: the original moonlit ruin (title + select screens) ----------
function buildHub(kit, renderer) {
  kit.atmosphere({ fog: 0x2a2470, density: 0.014, sky: 1, env: 0.9, bg: 0x1a1650 });
  kit.add(new THREE.HemisphereLight(0x7a6cff, 0x1f5a4a, 0.9));
  moonLight(kit, 0xc8d4ff, 2.0, [-20, 35, 15]);

  // Floor
  const floorMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [12, 12]), roughness: 0.6, color: 0xc8f0e8 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS + 2, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  kit.solid(floor);

  // Outer ruined wall
  const wallMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [16, 2]), roughness: 0.95, color: 0x8a90c0, side: THREE.DoubleSide });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, 6, 48, 1, true), wallMat);
  wall.position.y = 3;
  wall.receiveShadow = true;
  kit.solid(wall);

  // Broken pillars
  const pillarMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [2, 3]), roughness: 0.9, color: 0x9aa0d0 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const h = 4 + ((i * 37) % 7);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, h, 12), pillarMat);
    pillar.position.set(Math.cos(a) * 26, h / 2, Math.sin(a) * 26);
    pillar.rotation.z = (i % 3 === 0) ? 0.05 : 0;
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    kit.solid(pillar);
  }

  // Torches
  const torches = [];
  const flameMat = new THREE.MeshBasicMaterial(additive(0x9fd8ff, 0.9));
  const postMat = new THREE.MeshStandardMaterial({ color: 0x1a1512, metalness: 0.6, roughness: 0.5 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + Math.PI / 12;
    const x = Math.cos(a) * 28.5;
    const z = Math.sin(a) * 28.5;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 3.2, 8), postMat);
    post.position.set(x, 1.6, z);
    kit.add(post);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), flameMat);
    flame.position.set(x, 3.4, z);
    kit.add(flame);
    const light = new THREE.PointLight(0x6ab8ff, 30, 22, 1.8);
    light.position.set(x * 0.95, 3.6, z * 0.95);
    kit.add(light);
    torches.push({ flame, light, seed: i * 1.7 });
  }

  // Embers (untextured points render as squares: original look)
  const embers = drifters(kit, { count: 400, color: 0xcfe0ff, size: 0.15, rise: 1, sway: 0.3 });

  // Mood: while browsing bosses, the hub's torches, fog and embers lean toward that boss's arena
  const MOODS = {
    none: { torch: 0x6ab8ff, flame: 0x9fd8ff, fog: 0x2a2470, ember: 0xcfe0ff },
    warden: { torch: 0xff6a2a, flame: 0xffb070, fog: 0x3a1626, ember: 0xffa070 },
    witch: { torch: 0x5cff9a, flame: 0xa8ffc8, fog: 0x173029, ember: 0xb8ffd8 },
    frost: { torch: 0x7ad8ff, flame: 0xe0f6ff, fog: 0x1e3050, ember: 0xffffff },
    duelist: { torch: 0x9a8aff, flame: 0xe4e0ff, fog: 0x1c1838, ember: 0xd8d0ff },
    shepherd: { torch: 0x7aff5a, flame: 0xd8ffc8, fog: 0x14241a, ember: 0xb8ff9a },
    lamplighter: { torch: 0xffc870, flame: 0xfff0c8, fog: 0x161826, ember: 0xffe0a0 },
    hourwarden: { torch: 0x7ae8ff, flame: 0xd8f8ff, fog: 0x121a26, ember: 0x9ae8ff },
    starless: { torch: 0xa070ff, flame: 0xe8dcff, fog: 0x100c24, ember: 0xc8a8ff },
    trial: { torch: 0xbfd8ff, flame: 0xffffff, fog: 0x161a2a, ember: 0xdfe8ff },
    gauntlet: { torch: 0xdfe6ff, flame: 0xffffff, fog: 0x14141f, ember: 0xf4f6ff },
  };
  const cur = { torch: new THREE.Color(), flame: new THREE.Color(), fog: new THREE.Color(), ember: new THREE.Color() };
  const target = {};
  const setTarget = m => { for (const k in cur) target[k] = new THREE.Color(m[k]); };
  for (const k in cur) cur[k].setHex(MOODS.none[k]);
  setTarget(MOODS.none);

  function update(dt, time, enraged) {
    const blend = 1 - Math.exp(-2.5 * dt);
    for (const k in cur) cur[k].lerp(target[k], blend);
    for (const t of torches) {
      const f = 0.8 + Math.sin(time * 9 + t.seed) * 0.1 + Math.sin(time * 23 + t.seed * 3) * 0.1;
      t.light.intensity = 30 * f;
      t.light.color.copy(cur.torch);
      t.flame.scale.setScalar(f);
    }
    flameMat.color.copy(cur.flame);
    kit.group.parent?.fog?.color.copy(cur.fog);
    if (enraged) embers.mat.color.setHex(0xb070ff);
    else embers.mat.color.copy(cur.ember);
    embers.update(dt, time, enraged ? 2 : 1);
  }

  return { update, setMood: key => setTarget(MOODS[key] || MOODS.none) };
}

// ---------- Inferno: Morgrath's Ashen Throne ----------
// The roofless ruin of a gothic throne hall at night: laid stone floor around an ember sigil, ruined walls
// with lancet windows to the stars, a rose window glowing behind his throne, banners, braziers, the swords
// of fallen challengers. Cold moonlight and violet fog as in the references; fire only as an accent.
// Phase 2: the fog turns crimson, the moon bleeds and every flame flares.

// Grey stone grain from the hub texture (desaturated, contrast lifted), shared by walls, piers and throne
function greyStone() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 4;
  const made = [];
  new THREE.ImageLoader().load('assets/teal-stone.webp', img => {
    const size = 512;
    cv.width = cv.height = size;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0, size, size);
    const px = g.getImageData(0, 0, size, size), d = px.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = (d[i] * 0.3 + d[i + 1] * 0.5 + d[i + 2] * 0.2) / 255;
      const v = Math.max(0, Math.min(255, (0.5 + (l - 0.32) * 1.9) * 200));
      d[i] = v; d[i + 1] = v * 0.97; d[i + 2] = v * 1.04;
    }
    g.putImageData(px, 0, 0);
    for (const t of made) t.needsUpdate = true;
  });
  return (rx, ry) => {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.magFilter = THREE.NearestFilter;
    made.push(t);
    return t;
  };
}

// A gothic lancet: two arcs meeting in a point. Returns the outline from the left sill, over the apex, to the right
function lancet(cx, sill, width, spring, steps = 8) {
  const pts = [new THREE.Vector2(cx - width / 2, sill), new THREE.Vector2(cx - width / 2, spring)];
  const R = width;
  for (let i = 1; i <= steps; i++) { // left arc: centre on the right jamb, from 180° to 120°
    const a = Math.PI - (Math.PI / 3) * (i / steps);
    pts.push(new THREE.Vector2(cx + width / 2 + R * Math.cos(a), spring + R * Math.sin(a)));
  }
  for (let i = 1; i <= steps; i++) { // right arc: centre on the left jamb, from 60° to 0°
    const a = Math.PI / 3 - (Math.PI / 3) * (i / steps);
    pts.push(new THREE.Vector2(cx - width / 2 + R * Math.cos(a), spring + R * Math.sin(a)));
  }
  pts.push(new THREE.Vector2(cx + width / 2, sill));
  return pts;
}

function buildInferno(kit, renderer) {
  const rand = mulberry(7);
  kit.atmosphere({ fog: 0x1d1530, density: 0.021, sky: 0.55, env: 0.5, bg: 0x100c22 });
  kit.add(new THREE.HemisphereLight(0x7a76c8, 0x1c0c18, 0.68));
  const key = moonLight(kit, 0xc8d0f4, 1.7, [-6, 34, -30]); // the moon sits behind the throne
  const stone = greyStone();
  const NORTH = -Math.PI / 2; // throne side (behind the boss spawn)
  const fromNorth = a => Math.abs(Math.atan2(Math.sin(a - NORTH), Math.cos(a - NORTH)));

  // ---- Floor: rings of laid slabs around the sigil, each one a little different ----
  const grain = canvasTex(256, (g, size) => {
    g.fillStyle = '#8e8a98';
    g.fillRect(0, 0, size, size);
    const r = mulberry(17);
    blotches(g, size, r, ['#9a96a6', '#84808f', '#a29eae', '#7a7686', '#928e9c'], 900, 3, 22);
    blotches(g, size, r, ['#6a6676', '#b0acbb'], 500, 1, 3);
    g.strokeStyle = 'rgba(40,36,52,0.5)';
    g.lineWidth = 1;
    for (let i = 0; i < 14; i++) { // hairline cracks
      let x = r() * size, y = r() * size, a = r() * TAU;
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 6; s++) { a += (r() - 0.5) * 1.2; x += Math.cos(a) * 8; y += Math.sin(a) * 8; g.lineTo(x, y); }
      g.stroke();
    }
  }, [1, 1]);
  const pos = [], col = [], uv = [];
  const c = new THREE.Color();
  let uvOff = [0, 0];
  const slab = (r0, r1, a0, a1, top, tint, tilt) => {
    uvOff = [rand(), rand()]; // each stone shows a different patch of the texture
    const seg = Math.max(1, Math.ceil((a1 - a0) * r1 / 0.9));
    const ring = (r, y, i) => {
      const a = a0 + (a1 - a0) * (i / seg);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      return [x, y + (x * tilt[0] + z * tilt[1]), z];
    };
    const quad = (p, q, s, t) => {
      for (const v of [p, q, s, p, s, t]) {
        pos.push(v[0], v[1], v[2]);
        col.push(tint.r, tint.g, tint.b);
        uv.push(v[0] / 4.5 + uvOff[0], v[2] / 4.5 + uvOff[1]);
      }
    };
    const low = top - 0.07; // thin slabs over a shallow ember bed: the joints read as seams, not slits
    for (let i = 0; i < seg; i++) {
      const a = ring(r0, top, i), b = ring(r1, top, i), d = ring(r1, top, i + 1), e = ring(r0, top, i + 1);
      quad(a, e, d, b); // top
      quad(ring(r1, low, i), b, d, ring(r1, low, i + 1)); // outer side
      quad(ring(r0, low, i + 1), e, a, ring(r0, low, i)); // inner side
    }
    quad(ring(r0, low, 0), ring(r0, top, 0), ring(r1, top, 0), ring(r1, low, 0)); // ends
    quad(ring(r1, low, seg), ring(r1, top, seg), ring(r0, top, seg), ring(r0, low, seg));
  };
  const GAP = 0.07;
  let r = 3.6, row = 0;
  while (r < ARENA_RADIUS + 0.6) {
    const w = r < 10 ? 1.5 : r < 20 ? 1.8 : 2.1;
    const n = Math.max(8, Math.round((TAU * r) / (w * 1.35)));
    const off = rand() * TAU;
    for (let i = 0; i < n; i++) {
      // joints between neighbouring stones as wide as between rings (GAP in total)
      const a0 = off + (i / n) * TAU + GAP / (2 * r), a1 = off + ((i + 1) / n) * TAU - GAP / (2 * r);
      const ruined = r > 8 && rand() < (r > 22 ? 0.06 : 0.025);
      if (ruined) continue; // a missing slab: the ember bed shows through
      const shade = 0.47 + rand() * 0.26 - (r > 24 ? 0.08 : 0) - (rand() < 0.12 ? 0.12 : 0); // a few soot-dark stones
      c.setRGB(shade * (0.94 + rand() * 0.08), shade * (0.9 + rand() * 0.06), shade * (1.0 + rand() * 0.08));
      const top = (rand() - 0.5) * 0.05 + (r > 22 ? (rand() - 0.5) * 0.06 : 0);
      slab(r + GAP / 2, r + w - GAP / 2, a0, a1, top, c.clone(), [(rand() - 0.5) * 0.012, (rand() - 0.5) * 0.012]);
    }
    r += w;
    row++;
  }
  // The round centre stone under the sigil
  c.setRGB(0.5, 0.48, 0.56);
  slab(0.001, 3.6 - GAP / 2, 0, TAU, 0.0, c.clone(), [0, 0]);
  const floorGeo = new THREE.BufferGeometry();
  floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  floorGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  floorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  floorGeo.computeVertexNormals();
  // Worn stone on every slab (the hub's stone, desaturated: its cracks read as wear); per-slab tint varies it
  const floorMat = new THREE.MeshStandardMaterial({ map: stone(1, 1), vertexColors: true, roughness: 0.92, metalness: 0.05, flatShading: true });
  grain.dispose();
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  kit.add(floor);
  // Walking surface (flat, invisible) and the arena wall
  const walk = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS + 0.6, 64));
  walk.rotation.x = -Math.PI / 2;
  kit.collider(walk);
  boundary(kit);
  // Ember bed under the slabs: glows faintly through the joints and the missing stones
  const emberBedTex = canvasTex(128, (g, size) => {
    g.fillStyle = '#0a0608';
    g.fillRect(0, 0, size, size);
    blotches(g, size, mulberry(23), ['#2a0a06', '#3a0e06', '#1a0806'], 240, 2, 10);
    blotches(g, size, mulberry(24), ['#ff5a14', '#c0300a', '#ffa040'], 70, 1, 2);
  }, [14, 14]);
  const emberBedMat = new THREE.MeshBasicMaterial({ map: emberBedTex, color: 0xffffff });
  const emberBed = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS + 1, 64), emberBedMat);
  emberBed.rotation.x = -Math.PI / 2;
  emberBed.position.y = -0.045;
  kit.add(emberBed);

  // ---- The sigil carved into the centre stone ----
  const sigilTex = canvasTex(256, (g, size) => {
    const m = size / 2;
    g.clearRect(0, 0, size, size);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    for (const rr of [124, 112, 66, 40]) { g.beginPath(); g.arc(m, m, rr, 0, TAU); g.stroke(); }
    const rr = mulberry(31);
    for (let i = 0; i < 30; i++) { // runes between the outer rings
      const a = (i / 30) * TAU;
      g.save(); g.translate(m + Math.cos(a) * 118, m + Math.sin(a) * 118); g.rotate(a + Math.PI / 2);
      for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo((rr() - 0.5) * 7, (rr() - 0.5) * 7); g.lineTo((rr() - 0.5) * 7, (rr() - 0.5) * 7); g.stroke(); }
      g.restore();
    }
    // An inverted crown of eight blades between the inner rings
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      g.beginPath();
      g.moveTo(m + Math.cos(a - 0.12) * 66, m + Math.sin(a - 0.12) * 66);
      g.lineTo(m + Math.cos(a) * 108, m + Math.sin(a) * 108);
      g.lineTo(m + Math.cos(a + 0.12) * 66, m + Math.sin(a + 0.12) * 66);
      g.stroke();
    }
    // The cross-hilt sigil of his banners at the heart
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(m, m - 34); g.lineTo(m, m + 34); g.moveTo(m - 22, m - 8); g.lineTo(m + 22, m - 8); g.stroke();
  });
  sigilTex.wrapS = sigilTex.wrapT = THREE.ClampToEdgeWrapping;
  const sigilMat = new THREE.MeshBasicMaterial(additive(0xff4a1a, 0.3, { map: sigilTex }));
  const sigil = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), sigilMat);
  sigil.rotation.x = -Math.PI / 2;
  sigil.position.y = 0.025;
  kit.add(sigil);

  // ---- Ruined walls with lancet windows, buttresses and pinnacles ----
  const wallMat = new THREE.MeshStandardMaterial({ map: stone(0.22, 0.22), color: 0x8a86a0, roughness: 0.95, flatShading: true });
  const darkStoneMat = new THREE.MeshStandardMaterial({ map: stone(0.3, 0.3), color: 0x6a6680, roughness: 0.95, flatShading: true });
  const WALL_R = 32.2, SEGMENTS = 16;
  const apseIndex = Math.round(((NORTH + TAU) % TAU) / (TAU / SEGMENTS)) % SEGMENTS;
  const banners = [];
  const bannerTex = canvasTex(64, (g, size) => {
    g.clearRect(0, 0, size, size);
    // crimson cloth, darker hem, frayed bottom edge (transparent teeth)
    const grad = g.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#5a0a10'); grad.addColorStop(0.7, '#7a121a'); grad.addColorStop(1, '#3a0408');
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(size, 0);
    for (let x = size; x >= 0; x -= 4) g.lineTo(x, size - 2 - ((x * 7) % 11));
    g.closePath(); g.fill();
    g.fillStyle = '#c8a050'; // gold trim and the cross-hilt sigil
    g.fillRect(0, 2, size, 2);
    g.fillRect(size / 2 - 2, 14, 4, 30);
    g.fillRect(size / 2 - 10, 22, 20, 4);
  });
  bannerTex.wrapS = bannerTex.wrapT = THREE.ClampToEdgeWrapping;
  bannerTex.magFilter = THREE.NearestFilter;
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, side: THREE.DoubleSide, alphaTest: 0.5, roughness: 1, emissive: 0x200204 });
  for (let i = 0; i < SEGMENTS; i++) {
    const a0 = (i / SEGMENTS) * TAU, a1 = ((i + 1) / SEGMENTS) * TAU, am = (a0 + a1) / 2;
    const w = 2 * WALL_R * Math.sin(Math.PI / SEGMENTS) + 0.3;
    const apse = i === apseIndex;
    const h = apse ? 17 : 9 + rand() * 4;
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, -1);
    shape.lineTo(w / 2, -1);
    // ruined top: higher at the ends (where buttresses stand), broken in between
    const steps = 7;
    for (let k = 0; k <= steps; k++) {
      const x = w / 2 - (w * k) / steps;
      const end = k === 0 || k === steps;
      shape.lineTo(x, end ? h : h - (apse ? 0 : 0.5 + rand() * 3.5));
    }
    shape.lineTo(-w / 2, -1);
    if (apse) {
      const rose = new THREE.Path();
      rose.absarc(0, 10.5, 3.6, 0, TAU, true);
      shape.holes.push(rose);
      shape.holes.push(new THREE.Path(lancet(-3.4, 1.5, 1.4, 6.5)));
      shape.holes.push(new THREE.Path(lancet(3.4, 1.5, 1.4, 6.5)));
    } else {
      shape.holes.push(new THREE.Path(lancet(0, 2.2, 2.3, 5.6 + rand() * 0.8)));
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.4, bevelEnabled: false, curveSegments: 6 });
    geo.translate(0, 0, -0.7);
    const wall = new THREE.Mesh(geo, wallMat);
    wall.position.set(Math.cos(am) * WALL_R, 0, Math.sin(am) * WALL_R);
    wall.lookAt(0, 0, 0);
    wall.castShadow = wall.receiveShadow = true;
    kit.add(wall);
    // Buttress with a pinnacle at the joint
    const ba = a1;
    const butt = new THREE.Mesh(mergeGeometries([
      new THREE.BoxGeometry(1.6, h + 1.5, 3.2).translate(0, (h + 1.5) / 2, 1.0),
      new THREE.BoxGeometry(1.3, 3, 2.2).translate(0, h + 3, 0.6),
      new THREE.ConeGeometry(0.75, 3.6, 4).rotateY(Math.PI / 4).translate(0, h + 6.3, 0.6),
    ].map(g2 => g2.toNonIndexed())), darkStoneMat);
    butt.position.set(Math.cos(ba) * (WALL_R + 0.4), 0, Math.sin(ba) * (WALL_R + 0.4));
    butt.lookAt(Math.cos(ba) * 100, 0, Math.sin(ba) * 100);
    butt.castShadow = true;
    kit.add(butt);
    // A banner on every other plain wall, hung on its inner face beside the window
    if (!apse && i % 2 === 0) {
      const bg = new THREE.PlaneGeometry(1.6, 5.2, 1, 8);
      bg.translate(0, -2.6, 0);
      const banner = new THREE.Mesh(bg, bannerMat);
      const side = rand() < 0.5 ? -1 : 1;
      const lx = side * (w / 2 - 1.3);
      // inner face of the wall, in world space
      const inward = new THREE.Vector3(-Math.cos(am), 0, -Math.sin(am));
      const along = new THREE.Vector3(-Math.sin(am), 0, Math.cos(am));
      banner.position.set(Math.cos(am) * WALL_R, 8.2, Math.sin(am) * WALL_R).addScaledVector(inward, 0.78).addScaledVector(along, lx);
      banner.lookAt(banner.position.clone().add(inward));
      kit.add(banner);
      banners.push({ mesh: banner, base: bg.attributes.position.array.slice(), seed: rand() * 10 });
    }
  }
  // The rose window: tracery glass glowing behind the throne
  const glassTex = canvasTex(256, (g, size) => {
    const m = size / 2;
    g.fillStyle = '#05030a';
    g.fillRect(0, 0, size, size);
    const panes = ['#8a1020', '#c02a18', '#5a1a7a', '#3a1660', '#d0601a', '#7a0c30'];
    const rr = mulberry(41);
    for (let ring = 0; ring < 4; ring++) {
      const r0 = 18 + ring * 27, r1 = r0 + 25, n = 8 + ring * 8;
      for (let i = 0; i < n; i++) {
        g.fillStyle = panes[Math.floor(rr() * panes.length)];
        g.beginPath();
        g.arc(m, m, r1 - 2, (i / n) * TAU + 0.03, ((i + 1) / n) * TAU - 0.03);
        g.arc(m, m, r0 + 2, ((i + 1) / n) * TAU - 0.03, (i / n) * TAU + 0.03, true);
        g.closePath(); g.fill();
      }
    }
    g.fillStyle = '#e0702a'; g.beginPath(); g.arc(m, m, 16, 0, TAU); g.fill();
  });
  glassTex.magFilter = THREE.NearestFilter;
  const glassMat = new THREE.MeshBasicMaterial({ map: glassTex, color: 0xffffff, side: THREE.DoubleSide });
  const apseA = ((apseIndex + 0.5) / SEGMENTS) * TAU;
  const glass = new THREE.Mesh(new THREE.CircleGeometry(3.7, 40), glassMat);
  glass.position.set(Math.cos(apseA) * (WALL_R + 0.1), 10.5, Math.sin(apseA) * (WALL_R + 0.1));
  glass.lookAt(0, 10.5, 0);
  kit.add(glass);
  const roseLight = new THREE.PointLight(0xff4020, 30, 30, 1.6);
  roseLight.position.set(Math.cos(apseA) * (WALL_R - 2), 10, Math.sin(apseA) * (WALL_R - 2));
  kit.add(roseLight);

  // ---- Distant ruined cathedral spires against the sky (fogged silhouettes) ----
  const spireMat = new THREE.MeshStandardMaterial({ color: 0x1a1628, roughness: 1, flatShading: true });
  for (let i = 0; i < 9; i++) {
    const a = NORTH + (rand() - 0.5) * 2.4 + (i % 2 ? Math.PI * (0.6 + rand() * 0.8) : 0);
    const d = 60 + rand() * 35, h = 26 + rand() * 30, wdt = 3 + rand() * 4;
    const tower = new THREE.Mesh(mergeGeometries([
      new THREE.BoxGeometry(wdt, h, wdt).translate(0, h / 2 - 3, 0),
      new THREE.ConeGeometry(wdt * 0.75, h * 0.45, 4).rotateY(Math.PI / 4).translate(0, h - 3 + h * 0.22, 0),
      new THREE.BoxGeometry(wdt * 1.6, h * 0.35, wdt * 1.6).translate(0, h * 0.17 - 3, 0),
    ].map(g2 => g2.toNonIndexed())), spireMat);
    tower.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    tower.rotation.y = rand() * TAU;
    kit.add(tower);
  }
  // Rough ground beyond the walls so the windows never show a void
  const outer = new THREE.Mesh(new THREE.RingGeometry(ARENA_RADIUS + 1, 140, 64, 1), new THREE.MeshStandardMaterial({ color: 0x14101c, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.05;
  kit.add(outer);

  // ---- The moon behind the throne ----
  const moonTex = canvasTex(128, (g, size) => {
    const m = size / 2;
    const grad = g.createRadialGradient(m, m, 0, m, m, m);
    grad.addColorStop(0, '#f4f2ff'); grad.addColorStop(0.42, '#d8dcf4'); grad.addColorStop(0.47, 'rgba(200,205,240,0.35)'); grad.addColorStop(1, 'rgba(160,160,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, size, size);
    const rr = mulberry(51);
    for (let i = 0; i < 26; i++) { // maria
      const a = rr() * TAU, d = rr() * 40, s = 3 + rr() * 9;
      g.fillStyle = 'rgba(150,150,190,0.35)';
      g.beginPath(); g.arc(m + Math.cos(a) * d, m + Math.sin(a) * d, s, 0, TAU); g.fill();
    }
  });
  moonTex.wrapS = moonTex.wrapT = THREE.ClampToEdgeWrapping;
  const moonMat = new THREE.SpriteMaterial({ map: moonTex, color: 0xffffff, fog: false, depthWrite: false, transparent: true });
  const moon = new THREE.Sprite(moonMat);
  // low over the hall, just right of the rose window as seen from the arena
  moon.position.set(70, 100, -250);
  moon.scale.setScalar(80);
  kit.add(moon);

  // ---- Clustered gothic piers (cover, as before), some snapped ----
  const pierMat = new THREE.MeshStandardMaterial({ map: stone(0.6, 1.2), color: 0x9a96b0, roughness: 0.92, flatShading: true });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + TAU / 20;
    if (fromNorth(a) < 0.45) continue; // leave the throne clear
    const broken = i % 3 === 1;
    const h = broken ? 3.5 + rand() * 3 : 11 + rand() * 2.5;
    const x = Math.cos(a) * 26.6, z = Math.sin(a) * 26.6;
    const parts = [
      new THREE.CylinderGeometry(1.45, 1.6, 0.5, 8).translate(0, 0.25, 0),
      new THREE.CylinderGeometry(1.25, 1.35, 0.6, 8).translate(0, 0.8, 0),
      new THREE.CylinderGeometry(0.72, 0.78, h, 8).translate(0, 1.1 + h / 2, 0),
    ];
    for (let k = 0; k < 4; k++) { // clustered shafts
      const ka = (k / 4) * TAU + Math.PI / 4;
      parts.push(new THREE.CylinderGeometry(0.26, 0.28, h, 6).translate(Math.cos(ka) * 0.78, 1.1 + h / 2, Math.sin(ka) * 0.78));
    }
    if (!broken) {
      parts.push(new THREE.CylinderGeometry(1.35, 0.95, 0.9, 8).translate(0, 1.1 + h + 0.45, 0)); // capital
      parts.push(new THREE.CylinderGeometry(1.5, 1.5, 0.4, 8).translate(0, 1.1 + h + 1.1, 0));
      // the spring of a fallen arch, leaning toward the centre
      parts.push(new THREE.BoxGeometry(1.1, 3.5, 1.3).translate(0, 1.75, 0).rotateZ(-0.55).translate(-0.4, 1.1 + h + 1.2, 0));
    } else {
      parts.push(new THREE.ConeGeometry(1.0, 1.3, 7).rotateX(Math.PI).rotateZ(0.5).translate(0, 1.1 + h + 0.4, 0));
    }
    const pier = new THREE.Mesh(mergeGeometries(parts.map(p => p.index ? p.toNonIndexed() : p)), pierMat);
    pier.position.set(x, 0, z);
    pier.rotation.y = Math.atan2(x, z) + Math.PI / 2; // arch spring leans inward
    pier.castShadow = pier.receiveShadow = true;
    kit.add(pier);
    trunkCollider(kit, x, z, 1.35, h + 1);
  }

  // ---- The throne ----
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x24222e, roughness: 0.45, metalness: 0.8, flatShading: true, emissive: 0x3a0806, emissiveIntensity: 0.4 });
  const throneStone = new THREE.MeshStandardMaterial({ map: stone(0.5, 0.5), color: 0x7a7690, roughness: 0.9, flatShading: true });
  const TZ = -26.6;
  const dais = new THREE.Mesh(mergeGeometries([
    new THREE.BoxGeometry(11, 0.5, 6.4).translate(0, 0.25, 0.2),
    new THREE.BoxGeometry(8.6, 0.5, 5.2).translate(0, 0.75, -0.3),
    new THREE.BoxGeometry(6.2, 0.5, 4.0).translate(0, 1.25, -0.8),
  ].map(g2 => g2.toNonIndexed())), throneStone);
  dais.position.set(0, 0, TZ);
  dais.castShadow = dais.receiveShadow = true;
  kit.solid(dais);
  const back = new THREE.Shape();
  { // a tall pointed back with a lancet of tracery cut through it
    back.moveTo(-1.7, 0); back.lineTo(1.7, 0); back.lineTo(1.7, 4.2);
    back.lineTo(1.1, 5.6); back.lineTo(0, 7.4); back.lineTo(-1.1, 5.6); back.lineTo(-1.7, 4.2); back.lineTo(-1.7, 0);
    back.holes.push(new THREE.Path(lancet(0, 2.2, 1.1, 4.4, 5)));
  }
  const throneParts = [
    new THREE.ExtrudeGeometry(back, { depth: 0.5, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1 }).translate(0, 0, -1.0),
    new THREE.BoxGeometry(3.2, 1.0, 2.2).translate(0, 0.5, 0.1), // seat block
    new THREE.BoxGeometry(3.4, 0.25, 2.4).translate(0, 1.1, 0.1),
  ];
  for (const sx of [-1, 1]) {
    throneParts.push(new THREE.BoxGeometry(0.45, 1.2, 2.3).translate(sx * 1.75, 1.6, 0.1)); // arms
    throneParts.push(new THREE.CylinderGeometry(0.28, 0.32, 3.6, 6).translate(sx * 1.95, 1.8, -0.8)); // posts
    throneParts.push(new THREE.SphereGeometry(0.32, 6, 4).translate(sx * 1.75, 2.35, 1.1)); // arm finials
    throneParts.push(new THREE.ConeGeometry(0.3, 1.6, 4).translate(sx * 1.95, 4.4, -0.8)); // post spires
  }
  for (let s = -3; s <= 3; s++) { // a crown of spikes along the back's edge
    const x = s * 0.5, y = 7.4 - Math.abs(s) * 0.62;
    throneParts.push(new THREE.ConeGeometry(0.13, 1.1 - Math.abs(s) * 0.08, 4).translate(x, y + 0.45, -0.75));
  }
  const throne = new THREE.Mesh(mergeGeometries(throneParts.map(g2 => (g2.index ? g2.toNonIndexed() : g2)).map(g2 => {
    g2.deleteAttribute('uv'); g2.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g2.attributes.position.count * 2), 2));
    return g2;
  })), ironMat);
  throne.position.set(0, 1.5, TZ - 1.0);
  throne.castShadow = true;
  kit.add(throne);
  // A torn cloth draped over the seat back
  const drape = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 3.0, 1, 6).translate(0, -1.5, 0), bannerMat);
  drape.position.set(0, 1.5 + 4.2, TZ - 1.42);
  drape.rotation.x = -0.12;
  kit.add(drape);
  // Candles on the steps (no lights: glow sprites)
  const candleGeo = paint(new THREE.CylinderGeometry(0.06, 0.07, 1, 5).translate(0, 0.5, 0), 0xd8ccb0);
  const candles = [];
  // on the visible strip of each step: [half width, front of the step above, front of this step]
  const steps = [[5.3, TZ + 2.4, TZ + 3.3], [4.1, TZ + 1.3, TZ + 2.2], [2.9, TZ - 0.1, TZ + 1.1]];
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 1 : -1;
    const step = Math.floor(rand() * 3);
    const [half, z0, z1] = steps[step];
    const x = side * (1.9 + rand() * (half - 2.1)), z = z0 + rand() * (z1 - z0);
    candles.push({ x, z, y: 0.5 * (step + 1), sy: 0.25 + rand() * 0.5, s: 1 });
  }
  scatter(kit, candleGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, emissive: 0x402010, emissiveIntensity: 0.4 }), candles, { shadow: false });
  const flamePos = new Float32Array(candles.length * 3);
  candles.forEach((cd, i) => flamePos.set([cd.x, cd.y + cd.sy + 0.08, cd.z], i * 3));
  const flameGeo = new THREE.BufferGeometry();
  flameGeo.setAttribute('position', new THREE.BufferAttribute(flamePos, 3));
  const glowTex = glowSprite();
  const flameMat = new THREE.PointsMaterial({ map: glowTex, color: 0xffb060, size: 0.38, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  kit.add(new THREE.Points(flameGeo, flameMat));

  // ---- Braziers: two at the throne, six around the hall ----
  const braziers = [];
  const fireMat = new THREE.MeshBasicMaterial(additive(0xffa040, 0.9));
  const fireCore = new THREE.MeshBasicMaterial(additive(0xfff0b0, 0.9));
  const brazierAt = (x, z, tall, lit) => {
    const bowl = new THREE.Mesh(mergeGeometries([
      new THREE.CylinderGeometry(0.5, 0.7, 0.3, 6).translate(0, 0.15, 0),
      new THREE.CylinderGeometry(0.12, 0.18, tall, 6).translate(0, tall / 2 + 0.3, 0),
      new THREE.CylinderGeometry(0.85, 0.35, 0.6, 8).translate(0, tall + 0.6, 0),
      ...[0, 1, 2].map(k => new THREE.BoxGeometry(0.08, 0.7, 0.08).translate(0, 0.35, 0).rotateZ(0.5).translate(0.55, tall - 0.1, 0).rotateY(k * TAU / 3)),
    ].map(g2 => g2.toNonIndexed())), ironMat);
    bowl.position.set(x, 0, z);
    bowl.castShadow = true;
    kit.add(bowl);
    trunkCollider(kit, x, z, 0.7, tall + 1);
    const fire = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.6, 7), fireMat);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 6), fireCore);
    fire.position.set(x, tall + 1.6, z);
    core.position.set(x, tall + 1.3, z);
    kit.add(fire, core);
    let light = null;
    if (lit) {
      light = new THREE.PointLight(0xff7a2a, 26, 18, 1.7);
      light.position.set(x * 0.97, tall + 2, z * 0.97);
      kit.add(light);
    }
    braziers.push({ fire, core, light, seed: x * 3 + z });
  };
  brazierAt(-6.6, TZ + 2.4, 2.4, true);
  brazierAt(6.6, TZ + 2.4, 2.4, true);
  for (let i = 0; i < 6; i++) {
    const a = NORTH + ((i + 1) / 7) * TAU;
    brazierAt(Math.cos(a) * 28.6, Math.sin(a) * 28.6, 1.8, true);
  }

  // ---- The swords of those who came before, rubble and ash ----
  // Tip at the bottom (buried), guard, grip and pommel above
  const swordGeo = paint(mergeGeometries([
    new THREE.BoxGeometry(0.16, 2.0, 0.04).translate(0, 1.0, 0),
    new THREE.ConeGeometry(0.11, 0.3, 4).rotateY(Math.PI / 4).scale(1, 1, 0.35).rotateX(Math.PI).translate(0, -0.15, 0),
    new THREE.BoxGeometry(0.62, 0.08, 0.1).translate(0, 2.03, 0),
    new THREE.CylinderGeometry(0.035, 0.035, 0.42, 5).translate(0, 2.28, 0),
    new THREE.SphereGeometry(0.06, 5, 3).translate(0, 2.52, 0),
  ].map(g2 => g2.toNonIndexed())), 0x7a7888);
  const swords = ringPoints(rand, 34, 21, ARENA_RADIUS - 0.4, a => fromNorth(a) < 0.4).map(p => ({
    x: p.x, z: p.z, y: -0.55 - rand() * 0.4, s: 0.85 + rand() * 0.3, ry: rand() * TAU, rx: (rand() - 0.5) * 0.4, rz: (rand() - 0.5) * 0.4,
  }));
  scatter(kit, swordGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.7, flatShading: true }), swords);
  const rubbleGeo = paint(new THREE.DodecahedronGeometry(0.5, 0), 0x6a6680);
  const rubble = ringPoints(rand, 110, 23, ARENA_RADIUS + 1.5).map(p => ({
    x: p.x, z: p.z, y: 0.05, s: 0.35 + rand() * rand() * 1.4, sy: 0.5 + rand() * 0.5, ry: rand() * TAU, rx: rand(), rz: rand(),
  }));
  scatter(kit, rubbleGeo, new THREE.MeshStandardMaterial({ map: stone(1, 1), vertexColors: true, roughness: 1, flatShading: true }), rubble);

  // ---- Low mist, embers rising, ash falling ----
  const mistTex = glowSprite();
  const mists = [];
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(28, 28),
      new THREE.MeshBasicMaterial({ map: mistTex, color: 0x6a5a86, transparent: true, opacity: 0.1, depthWrite: false }));
    const a = (i / 7) * TAU;
    m.rotation.x = -Math.PI / 2;
    m.position.set(Math.cos(a) * 13, 0.3 + i * 0.1, Math.sin(a) * 13);
    kit.add(m);
    mists.push({ m, a, seed: i });
  }
  const embers = drifters(kit, { count: 380, color: 0xff8a30, size: 0.16, rise: 1.2, sway: 0.5, tex: glowTex, height: 18, spread: 64, opacity: 0.85 });
  const ash = drifters(kit, { count: 320, color: 0x8a8090, size: 0.1, rise: -0.4, sway: 0.7, height: 18, spread: 64, opacity: 0.6, blend: false });

  // ---- Phase 2: the hall ignites ----
  const fogCalm = new THREE.Color(0x1d1530), fogWrath = new THREE.Color(0x30101c);
  const moonCalm = new THREE.Color(0xffffff), moonBlood = new THREE.Color(0xff5a50);
  const keyCalm = new THREE.Color(0xc8d0f4), keyWrath = new THREE.Color(0xf09080);
  let rage = 0;
  function update(dt, time, enraged) {
    rage = THREE.MathUtils.damp(rage, enraged ? 1 : 0, 1.2, dt);
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.4);
    sigilMat.opacity = 0.2 + pulse * 0.12 + rage * 0.35;
    sigil.rotation.z = time * 0.02 * (1 + rage * 4);
    emberBedMat.color.setScalar(0.55 + pulse * 0.15 + rage * 0.6);
    emberBedTex.offset.set(time * 0.004, time * 0.003);
    glassMat.color.setScalar(0.75 + pulse * 0.15 + rage * 0.5);
    roseLight.intensity = 20 + pulse * 8 + rage * 40;
    ironMat.emissiveIntensity = 0.3 + rage * 0.8;
    moonMat.color.copy(moonCalm).lerp(moonBlood, rage);
    key.color.copy(keyCalm).lerp(keyWrath, rage * 0.6);
    flameMat.size = 0.34 + Math.sin(time * 9) * 0.04;
    for (const b of braziers) {
      const f = 0.85 + Math.sin(time * 11 + b.seed) * 0.1 + Math.sin(time * 27 + b.seed) * 0.08;
      b.fire.scale.set(f, f * (1 + rage * 0.6), f);
      b.core.scale.set(f, f, f);
      if (b.light) b.light.intensity = 24 * f * (1 + rage * 0.5);
    }
    for (const bn of banners) { // slow sway, more at the hem
      const p = bn.mesh.geometry.attributes.position, base = bn.base;
      for (let i = 0; i < p.count; i++) {
        const y = base[i * 3 + 1]; // 0 at the top, -5.2 at the hem
        const k = -y / 5.2;
        p.setZ(i, base[i * 3 + 2] + Math.sin(time * 1.3 + bn.seed + y * 0.6) * 0.18 * k * k * (1 + rage));
      }
      p.needsUpdate = true;
    }
    for (const m of mists) {
      m.m.rotation.z = time * 0.02 + m.seed;
      m.m.position.x = Math.cos(m.a + time * 0.01) * 13;
      m.m.position.z = Math.sin(m.a + time * 0.01) * 13;
      m.m.material.color.setHex(0x6a5a86).lerp(fogWrath, rage * 0.5);
    }
    const fog = kit.group.parent?.fog;
    if (fog) {
      fog.color.copy(fogCalm).lerp(fogWrath, rage);
      fog.density = 0.021 + rage * 0.004;
    }
    embers.update(dt, time, 1 + rage * 1.5);
    ash.update(dt, time, 1);
  }
  return { update };
}

// ---------- Glade: Vesperine's cursed forest clearing ----------
function buildGlade(kit, renderer) {
  const rand = mulberry(21);
  kit.atmosphere({ fog: 0x13241e, density: 0.023, sky: 0.45, env: 0.55, bg: 0x0c1814 });
  kit.add(new THREE.HemisphereLight(0x6a86ff, 0x0f2618, 0.75));
  moonLight(kit, 0xb0c8ff, 1.7, [-14, 36, 18]);

  // Mossy forest floor, a little leaf litter
  const floorTex = canvasTex(128, (g, size) => {
    g.fillStyle = '#1b2a1c';
    g.fillRect(0, 0, size, size);
    const r = mulberry(5);
    blotches(g, size, r, ['#22361f', '#16231a', '#2a3a22', '#1e2e1a', '#263222'], 500, 2, 9);
    blotches(g, size, r, ['#3a3020', '#2e2618', '#463620'], 90, 1, 3);
    blotches(g, size, r, ['#3e5a2a', '#4a6830'], 50, 1, 2);
  }, [26, 26]);
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 1, color: 0xa8c8a8 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(80, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  kit.solid(floor);
  boundary(kit);

  // Rune circle carved into the clearing's heart
  const runeTex = canvasTex(256, (g, size) => {
    const c = size / 2;
    g.clearRect(0, 0, size, size);
    g.strokeStyle = '#fff';
    g.fillStyle = '#fff';
    g.lineWidth = 2;
    for (const r of [122, 108, 60]) { g.beginPath(); g.arc(c, c, r, 0, TAU); g.stroke(); }
    const rr = mulberry(9);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      g.save();
      g.translate(c + Math.cos(a) * 115, c + Math.sin(a) * 115);
      g.rotate(a + Math.PI / 2);
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo((rr() - 0.5) * 8, (rr() - 0.5) * 8);
        g.lineTo((rr() - 0.5) * 8, (rr() - 0.5) * 8);
        g.stroke();
      }
      g.restore();
    }
    // Five-pointed star between the inner rings
    g.beginPath();
    for (let i = 0; i <= 5; i++) {
      const a = (i * 2 / 5) * TAU - Math.PI / 2;
      const x = c + Math.cos(a) * 104, y = c + Math.sin(a) * 104;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  });
  runeTex.wrapS = runeTex.wrapT = THREE.ClampToEdgeWrapping;
  const runeMat = new THREE.MeshBasicMaterial(additive(0x6aff9a, 0.35, { map: runeTex }));
  const rune = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), runeMat);
  rune.rotation.x = -Math.PI / 2;
  rune.position.y = 0.03;
  kit.add(rune);

  // Trees: a few merged variants instanced many times
  const barkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  function deadTree(r, h, r0 = 0.42, branches = 4) {
    const seed = r() * 10;
    const bend = v => { v.x += Math.sin(v.y * 0.35 + seed) * 0.25 * (v.y / h); v.z += Math.cos(v.y * 0.3 + seed) * 0.2 * (v.y / h); };
    const parts = [warp(new THREE.CylinderGeometry(r0 * 0.35, r0, h, 6, 4).translate(0, h / 2, 0), bend)];
    // Flared roots at the base
    for (let i = 0; i < 4; i++) {
      parts.push(new THREE.ConeGeometry(r0 * 0.5, r0 * 3.2, 4).rotateZ(Math.PI / 2 + 0.5).translate(r0 * 1.2, r0 * 0.4, 0).rotateY(i * TAU / 4 + r()));
    }
    for (let i = 0; i < branches; i++) {
      const len = h * (0.25 + r() * 0.3);
      const b = new THREE.CylinderGeometry(r0 * 0.06, r0 * 0.28, len, 5).translate(0, len / 2, 0).rotateZ(0.5 + r() * 0.7);
      const twig = new THREE.CylinderGeometry(0.02, r0 * 0.1, len * 0.5, 4).translate(0, len * 0.25, 0).rotateZ(-0.6).translate(0, len * 0.75, 0).rotateZ(0.5 + r() * 0.7);
      const ry = r() * TAU, y = h * (0.4 + r() * 0.5);
      parts.push(b.rotateY(ry).translate(0, y, 0), twig.rotateY(ry).translate(0, y, 0));
    }
    return mergeGeometries(parts.map(p => paint(p.toNonIndexed(), 0x2a2520)));
  }
  function pine(r) {
    const parts = [paint(new THREE.CylinderGeometry(0.12, 0.3, 3, 5).translate(0, 1.5, 0).toNonIndexed(), 0x241c16)];
    for (let i = 0; i < 4; i++) {
      const w = 2.4 - i * 0.5, y = 2 + i * 1.6;
      parts.push(paint(new THREE.ConeGeometry(w, 2.6, 7).translate(0, y + 1.3, 0).toNonIndexed(), i % 2 ? 0x10211a : 0x142a1f));
    }
    return warp(mergeGeometries(parts), v => { v.x += Math.sin(v.y * 1.7 + r() * 0.01) * 0.05; });
  }
  const NORTH = -Math.PI / 2;

  // Inner tree line hugs the boundary so the wall reads as forest, then dense dead wood and pines behind
  const dead = [deadTree(rand, 9), deadTree(rand, 11, 0.5, 5), deadTree(rand, 8, 0.36, 3)];
  const deadSpots = ringPoints(rand, 130, ARENA_RADIUS + 0.8, 42);
  dead.forEach((g, vi) => scatter(kit, g, barkMat, deadSpots.filter((_, i) => i % 3 === vi).map(p => ({
    x: p.x, z: p.z, s: 0.8 + rand() * 0.6, ry: rand() * TAU, rz: (rand() - 0.5) * 0.12,
  }))));
  const pineGeo = pine(rand);
  scatter(kit, pineGeo, barkMat, ringPoints(rand, 190, 36, 75).map(p => ({ x: p.x, z: p.z, s: 1.1 + rand() * 1.2, ry: rand() * TAU })));

  // Gnarled roots arching out of the ground along the boundary
  const rootGeo = paint(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-1.2, -0.1, 0), new THREE.Vector3(0, 1.1, 0), new THREE.Vector3(1.2, -0.1, 0)), 8, 0.14, 5).toNonIndexed(), 0x2e261e);
  scatter(kit, rootGeo, barkMat, ringPoints(rand, 90, ARENA_RADIUS - 0.4, ARENA_RADIUS + 2).map(p => ({
    x: p.x, z: p.z, s: 0.8 + rand() * 1.0, ry: -p.a + (rand() - 0.5) * 0.8, rz: (rand() - 0.5) * 0.3,
  })));

  // Six ancient great trees just inside the edge (cover, like the hub's pillars), the heart tree behind her spawn
  const greatGeo = deadTree(rand, 14, 1.05, 6);
  const greats = [];
  for (let i = 0; i < 6; i++) {
    const a = NORTH + (i / 6) * TAU;
    const r = i === 0 ? 28.2 : 27.3;
    greats.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: i === 0 ? 1.35 : 0.95 + rand() * 0.25, ry: rand() * TAU });
  }
  scatter(kit, greatGeo, barkMat, greats);
  greats.forEach(g => trunkCollider(kit, g.x, g.z, 1.0 * g.s, 10));
  // The heart tree's glowing hollow
  const hollowMat = new THREE.MeshBasicMaterial(additive(0x9a50ff, 0.85));
  const hollow = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), hollowMat);
  hollow.scale.set(0.8, 1.5, 0.4);
  hollow.position.set(greats[0].x * 0.955, 2.4, greats[0].z * 0.955);
  kit.add(hollow);
  const hollowLight = new THREE.PointLight(0x9a50ff, 18, 12, 1.8);
  hollowLight.position.set(greats[0].x * 0.9, 2.6, greats[0].z * 0.9);
  kit.add(hollowLight);

  // Standing stones between the great trees
  const stoneMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [1, 2]), color: 0x6c7c72, roughness: 0.95, flatShading: true });
  const stoneGeo = warp(new THREE.CylinderGeometry(0.45, 0.75, 3.4, 5, 2), v => { v.x += v.y * 0.05; });
  for (let i = 0; i < 6; i++) {
    const a = NORTH + ((i + 0.5) / 6) * TAU;
    const x = Math.cos(a) * 25.5, z = Math.sin(a) * 25.5;
    const st = new THREE.Mesh(stoneGeo, stoneMat);
    st.position.set(x, 1.55, z);
    st.rotation.set((rand() - 0.5) * 0.2, rand() * TAU, (rand() - 0.5) * 0.2);
    st.scale.setScalar(0.8 + rand() * 0.4);
    st.castShadow = st.receiveShadow = true;
    kit.add(st);
    trunkCollider(kit, x, z, 0.75, 4);
  }

  // Ground cover: dark grass tufts and glowing mushrooms (no collision, out of the way)
  const tuftGeo = paint(mergeGeometries([0, 1, 2].map(i => new THREE.ConeGeometry(0.05, 0.45, 3).translate(0.08, 0.22, 0).rotateZ(-0.25).rotateY(i * TAU / 3).toNonIndexed())), 0x24361c);
  scatter(kit, tuftGeo, barkMat, ringPoints(rand, 700, 3, ARENA_RADIUS + 6).map(p => ({ x: p.x, z: p.z, s: 0.7 + rand() * 0.9, ry: rand() * TAU })), { shadow: false });
  const shroomGeo = mergeGeometries([
    paint(new THREE.CylinderGeometry(0.04, 0.06, 0.3, 5).translate(0, 0.15, 0).toNonIndexed(), 0xa0c0b0),
    paint(new THREE.SphereGeometry(0.16, 6, 3, 0, TAU, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.3, 0).toNonIndexed(), 0x40ffb0),
  ]);
  const shroomMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x30ff90, emissiveIntensity: 0.7, roughness: 0.6 });
  const shrooms = [];
  for (const g of greats) for (let k = 0; k < 7; k++) {
    const a = rand() * TAU, r = 1.4 + rand() * 1.4;
    shrooms.push({ x: g.x + Math.cos(a) * r, z: g.z + Math.sin(a) * r, s: 0.7 + rand() * 1.3, ry: rand() * TAU });
  }
  for (const p of ringPoints(rand, 50, ARENA_RADIUS - 2.5, ARENA_RADIUS + 1)) shrooms.push({ x: p.x, z: p.z, s: 0.6 + rand(), ry: rand() * TAU });
  scatter(kit, shroomGeo, shroomMat, shrooms, { shadow: false });

  // Low ground mist
  const mistTex = glowSprite();
  const mists = [];
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(30, 30),
      new THREE.MeshBasicMaterial({ map: mistTex, color: 0x7a9a90, transparent: true, opacity: 0.09, depthWrite: false }));
    const a = (i / 7) * TAU;
    m.rotation.x = -Math.PI / 2;
    m.position.set(Math.cos(a) * 14, 0.3 + i * 0.12, Math.sin(a) * 14);
    kit.add(m);
    mists.push({ m, a, seed: i });
  }

  // Will-o'-wisps drifting among the trees, four of them carrying light
  const WISPS = 16;
  const wispPos = new Float32Array(WISPS * 3);
  const wispGeo = new THREE.BufferGeometry();
  wispGeo.setAttribute('position', new THREE.BufferAttribute(wispPos, 3));
  const wispMat = new THREE.PointsMaterial({ map: mistTex, color: 0x7affb8, size: 0.9, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  kit.add(new THREE.Points(wispGeo, wispMat));
  const wisps = [];
  for (let i = 0; i < WISPS; i++) wisps.push({ a: rand() * TAU, r: 22 + rand() * 10, y: 1.5 + rand() * 4, sp: (rand() - 0.5) * 0.12, seed: rand() * 10 });
  const wispLights = [];
  for (let i = 0; i < 4; i++) {
    const l = new THREE.PointLight(0x7affb8, 12, 12, 1.8);
    kit.add(l);
    wispLights.push(l);
  }

  const fireflies = drifters(kit, { count: 260, color: 0xd8ff80, size: 0.08, rise: 0.15, sway: 0.6, height: 6, spread: 56, opacity: 0.85 });

  const calm = new THREE.Color(0x7affb8), curse = new THREE.Color(0xb060ff);
  const fogCalm = new THREE.Color(0x13241e), fogCurse = new THREE.Color(0x1e1430);
  const tint = new THREE.Color();
  let rage = 0;
  function update(dt, time, enraged) {
    rage = THREE.MathUtils.damp(rage, enraged ? 1 : 0, 1.2, dt);
    tint.copy(calm).lerp(curse, rage);
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.3);
    runeMat.color.copy(tint);
    runeMat.opacity = 0.22 + pulse * 0.18 + rage * 0.2;
    rune.rotation.z = time * 0.03 * (1 + rage * 3);
    wispMat.color.copy(tint);
    shroomMat.emissive.copy(calm).lerp(curse, rage * 0.7);
    shroomMat.emissiveIntensity = 0.5 + pulse * 0.35;
    for (let i = 0; i < WISPS; i++) {
      const w = wisps[i];
      w.a += w.sp * dt * (1 + rage);
      const bob = Math.sin(time * 0.9 + w.seed) * 0.6;
      const x = Math.cos(w.a) * w.r, y = w.y + bob, z = Math.sin(w.a) * w.r;
      wispPos.set([x, y, z], i * 3);
      if (i < wispLights.length) {
        wispLights[i].position.set(x, y, z);
        wispLights[i].color.copy(tint);
        wispLights[i].intensity = 10 + Math.sin(time * 3 + w.seed) * 3;
      }
    }
    wispGeo.attributes.position.needsUpdate = true;
    hollowLight.intensity = 14 + pulse * 8 + rage * 20;
    hollow.scale.set(0.8, 1.5 + pulse * 0.15, 0.4);
    for (const m of mists) {
      m.m.rotation.z = time * 0.02 + m.seed;
      m.m.position.x = Math.cos(m.a + time * 0.01) * 14;
      m.m.position.z = Math.sin(m.a + time * 0.01) * 14;
      m.m.material.color.setHex(0x7a9a90).lerp(curse, rage * 0.3);
    }
    const fog = kit.group.parent?.fog;
    if (fog) {
      fog.color.copy(fogCalm).lerp(fogCurse, rage);
      fog.density = 0.023 + rage * 0.004;
    }
    fireflies.update(dt, time, 1);
  }
  return { update };
}

// ---------- The Frozen Maw: Ymir's glacier caldera ----------
// A frozen lake at the bottom of a glacier bowl, under an aurora. A rune sigil glows beneath the ice,
// snow drifts pile against the edge, and great ice-crystal spires stand where the hub has pillars.
// Outside the ring: glacier cliffs with a frozen waterfall, the half-buried skeleton of an older giant,
// and his throne of ice. Enraged, a blizzard rises: snow thickens and races, the fog closes in, the
// aurora and the sigil burn brighter.
function loadTex(path, repeat) {
  const tex = new THREE.TextureLoader().load(path);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

function crystalCluster(rand, scale, count = 6) {
  const parts = [];
  for (let i = 0; i < count; i++) {
    const main = i === 0;
    const h = scale * (main ? 1 : 0.35 + rand() * 0.5);
    const r = h * (0.13 + rand() * 0.06);
    const g = new THREE.CylinderGeometry(0, r, h, 5, 1).translate(0, h / 2, 0);
    g.rotateX((rand() - 0.5) * (main ? 0.2 : 0.9));
    g.rotateZ((rand() - 0.5) * (main ? 0.2 : 0.9));
    const a = rand() * TAU, d = main ? 0 : scale * (0.1 + rand() * 0.18);
    g.translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    parts.push(g.toNonIndexed());
  }
  const geo = mergeGeometries(parts);
  geo.computeVertexNormals();
  return geo;
}

function buildFrost(kit, renderer) {
  const rand = mulberry(77);
  kit.atmosphere({ fog: 0x1a2a4c, density: 0.015, sky: 0.85, env: 0.8, bg: 0x101a36 });
  kit.add(new THREE.HemisphereLight(0x9ab8ff, 0x16243c, 0.85));
  moonLight(kit, 0xd8e8ff, 2.3, [-12, 38, 24]); // from behind the player's spawn, so the giant is lit as you face him

  // ---- Frozen lake floor (Meshy-generated cracked ice), glossy so the moon and aurora glint on it
  const iceTex = loadTex('assets/frost-ice.jpg', [7, 7]);
  const floorMat = new THREE.MeshStandardMaterial({ map: iceTex, color: 0xb8dcf0, roughness: 0.18, metalness: 0.15 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(90, 72), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  kit.solid(floor);
  boundary(kit);

  // ---- The sigil frozen beneath the ice: concentric runic rings and the giant's eight-pointed mark
  const sigilTex = canvasTex(256, (g, size) => {
    const c = size / 2;
    g.clearRect(0, 0, size, size);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    for (const r of [124, 112, 74, 30]) { g.beginPath(); g.arc(c, c, r, 0, TAU); g.stroke(); }
    const rr = mulberry(31);
    for (let i = 0; i < 32; i++) { // runes between the outer rings
      const a = (i / 32) * TAU;
      g.save();
      g.translate(c + Math.cos(a) * 118, c + Math.sin(a) * 118);
      g.rotate(a + Math.PI / 2);
      g.beginPath();
      g.moveTo(0, -5); g.lineTo(0, 5);
      g.moveTo(0, (rr() - 0.5) * 6); g.lineTo(rr() > 0.5 ? 4 : -4, (rr() - 0.5) * 8);
      g.stroke();
      g.restore();
    }
    g.beginPath(); // eight-pointed star
    for (let i = 0; i <= 8; i++) {
      const a = (i * 3 / 8) * TAU - Math.PI / 2;
      const x = c + Math.cos(a) * 108, y = c + Math.sin(a) * 108;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  });
  sigilTex.wrapS = sigilTex.wrapT = THREE.ClampToEdgeWrapping;
  const sigilMat = new THREE.MeshBasicMaterial(additive(0x6fd8ff, 0.3, { map: sigilTex }));
  const sigil = new THREE.Mesh(new THREE.PlaneGeometry(22, 22), sigilMat);
  sigil.rotation.x = -Math.PI / 2;
  sigil.position.y = 0.025;
  kit.add(sigil);

  // ---- Snow drifts piled against the edge (ragged inner rim), and soft mounds
  const snowTex = canvasTex(64, (g, size) => {
    g.fillStyle = '#dfe9f6';
    g.fillRect(0, 0, size, size);
    blotches(g, size, mulberry(3), ['#c8d6ea', '#eef4fb', '#b8c8e0', '#d4e0f0'], 160, 1, 5);
  }, [10, 10]);
  const snowMat = new THREE.MeshStandardMaterial({ map: snowTex, roughness: 0.95, color: 0xd6e2f4 });
  const driftGeo = warp(new THREE.RingGeometry(23.5, 60, 96, 6).rotateX(-Math.PI / 2), v => {
    const a = Math.atan2(v.z, v.x), r = Math.hypot(v.x, v.z);
    const ragged = 1.6 * Math.sin(a * 7 + 1.3) + 1.1 * Math.sin(a * 13) + 0.6 * Math.sin(a * 29);
    const inner = 23.5 + 2.4;
    if (r < inner + 0.5) { v.x *= (r + ragged * 0.5) / r; v.z *= (r + ragged * 0.5) / r; }
    v.y = Math.max(0, Math.min(1.4, (r - 24) * 0.12)) + Math.sin(a * 5 + r * 0.3) * 0.15 * Math.min(1, (r - 24) / 6) + 0.03;
  });
  const drifts = new THREE.Mesh(driftGeo, snowMat);
  drifts.receiveShadow = true;
  kit.add(drifts);
  const moundGeo = new THREE.SphereGeometry(1, 9, 5, 0, TAU, 0, Math.PI / 2);
  scatter(kit, moundGeo, snowMat, ringPoints(rand, 40, 25, 31).map(p => ({ x: p.x, z: p.z, s: 1 + rand() * 1.6, sy: 0.35 + rand() * 0.2, ry: rand() * TAU })));

  // ---- Ice-crystal spires: six just inside the edge (cover, like the hub's pillars), many beyond
  const crystalMat = new THREE.MeshStandardMaterial({ color: 0x9fdcff, emissive: 0x2a7ccc, emissiveIntensity: 0.45,
    roughness: 0.1, metalness: 0.1, flatShading: true, transparent: true, opacity: 0.88 });
  const spireGeo = crystalCluster(rand, 9, 7);
  const spires = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.26;
    spires.push({ x: Math.cos(a) * 26.6, z: Math.sin(a) * 26.6, s: 0.9 + rand() * 0.35, ry: rand() * TAU });
  }
  scatter(kit, spireGeo, crystalMat, spires);
  spires.forEach(sp => trunkCollider(kit, sp.x, sp.z, 2.3 * sp.s, 10)); // as wide as the crystals, so the camera never ends up inside one
  const smallGeo = crystalCluster(rand, 4, 5);
  scatter(kit, smallGeo, crystalMat, ringPoints(rand, 70, 31, 60).map(p => ({ x: p.x, z: p.z, s: 0.6 + rand() * 1.8, ry: rand() * TAU, rz: (rand() - 0.5) * 0.3 })));
  scatter(kit, crystalCluster(rand, 1.4, 4), crystalMat, ringPoints(rand, 60, 24, 30).map(p => ({ x: p.x, z: p.z, s: 0.5 + rand() * 0.9, ry: rand() * TAU })), { shadow: false });
  // A cold light inside some spires
  const spireLights = spires.filter((_, i) => i % 2 === 0).map(sp => {
    const l = new THREE.PointLight(0x5fc8ff, 14, 14, 1.8);
    l.position.set(sp.x * 0.92, 3.5, sp.z * 0.92);
    kit.add(l);
    return l;
  });

  // ---- Glacier cliffs ringing the bowl (Meshy-generated frosted rock), with icicles along the top
  const rockTex = loadTex('assets/frost-rock.jpg', [14, 2]);
  const rockMat = new THREE.MeshStandardMaterial({ map: rockTex, color: 0xa8b8d8, roughness: 0.85, flatShading: true, side: THREE.DoubleSide });
  const cliffGeo = warp(new THREE.CylinderGeometry(46, 54, 22, 64, 6, true), v => {
    const a = Math.atan2(v.z, v.x);
    const n = Math.sin(a * 9) * 2.2 + Math.sin(a * 23 + v.y * 0.3) * 1.1 + Math.sin(a * 4 + 1) * 3;
    const k = 1 + n / 50;
    v.x *= k; v.z *= k;
    if (v.y > 9) v.y += Math.sin(a * 11) * 3 + Math.sin(a * 5) * 4; // jagged crest
  });
  const cliff = new THREE.Mesh(cliffGeo, rockMat);
  cliff.position.y = 10;
  cliff.receiveShadow = true;
  kit.add(cliff);
  const icicleGeo = new THREE.ConeGeometry(0.35, 3, 4).rotateX(Math.PI).translate(0, -1.5, 0);
  scatter(kit, icicleGeo, crystalMat, ringPoints(rand, 140, 44, 46).map(p => ({ x: p.x, z: p.z, y: 13 + rand() * 6, s: 0.7 + rand() * 1.6, ry: rand() * TAU })), { shadow: false });

  // A frozen waterfall pouring down the cliff behind his throne (north)
  const fallMat = new THREE.MeshStandardMaterial({ color: 0xbfeaff, emissive: 0x3a9ae0, emissiveIntensity: 0.55, roughness: 0.08,
    transparent: true, opacity: 0.82, flatShading: true });
  const fallGeo = warp(new THREE.CylinderGeometry(7, 10, 24, 16, 8, true, Math.PI * 0.2, Math.PI * 0.6), v => {
    v.x += Math.sin(v.y * 0.8) * 0.4; v.z += Math.cos(v.y * 1.3 + v.x) * 0.5;
  });
  const fall = new THREE.Mesh(fallGeo, fallMat);
  fall.position.set(0, 10, -49);
  fall.rotation.y = Math.PI;
  kit.add(fall);

  // ---- Ymir's throne of ice, just outside the edge behind his spawn
  const throne = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(6, 2.4, 4), crystalMat);
  seat.position.set(0, 1.2, 0);
  const back = new THREE.Mesh(crystalCluster(mulberry(5), 11, 9), crystalMat);
  back.position.set(0, 0, -1.6);
  const armL = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.4, 4), crystalMat);
  armL.position.set(-3.2, 1.7, 0);
  const armR = armL.clone();
  armR.position.x = 3.2;
  throne.add(seat, back, armL, armR);
  throne.position.set(0, 0, -34);
  throne.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  kit.add(throne);
  const throneLight = new THREE.PointLight(0x6fd8ff, 26, 18, 1.6);
  throneLight.position.set(0, 6, -31);
  kit.add(throneLight);

  // ---- The skeleton of an older giant, half sunk in the ice to the south-east
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xcfd6dc, roughness: 0.8, flatShading: true });
  const ribs = [];
  for (let i = 0; i < 7; i++) {
    const r = 5.5 - Math.abs(i - 3) * 0.6;
    const rib = new THREE.TorusGeometry(r, 0.35, 5, 14, Math.PI * 0.9).rotateZ(Math.PI * 0.05).translate(0, -1.2, (i - 3) * 1.6);
    ribs.push(rib.toNonIndexed());
  }
  ribs.push(new THREE.CylinderGeometry(0.6, 0.6, 12, 6).rotateX(Math.PI / 2).translate(0, -1.3, 0).toNonIndexed()); // spine
  const skel = new THREE.Mesh(mergeGeometries(ribs), boneMat);
  skel.position.set(29, 0, 26);
  skel.rotation.set(0, -0.8, 0.12);
  skel.castShadow = true;
  kit.add(skel);
  const skull = new THREE.Mesh(warp(new THREE.SphereGeometry(3, 10, 8), v => { v.z *= 1.3; if (v.y < -1) v.y *= 0.6; }), boneMat);
  skull.position.set(36, 0.6, 18);
  skull.rotation.set(0.3, -1.1, 0.25);
  skull.castShadow = true;
  kit.add(skull);
  const socketMat = new THREE.MeshBasicMaterial(additive(0x6fd8ff, 0.9));
  for (const sx of [-0.9, 0.9]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.45, 6, 4), socketMat);
    eye.position.set(sx, 0.6, 3.4);
    skull.add(eye);
  }

  // ---- A big pale moon, and the aurora drifting across the sky
  const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: 0xe8f0ff, fog: false }));
  moonDisc.position.set(30, 70, -120);
  moonDisc.lookAt(0, 0, 0);
  kit.add(moonDisc);
  const halo = new THREE.Mesh(new THREE.CircleGeometry(22, 32), new THREE.MeshBasicMaterial(additive(0x9ab8ff, 0.18, { map: glowSprite(), fog: false })));
  halo.position.copy(moonDisc.position).multiplyScalar(1.01);
  halo.lookAt(0, 0, 0);
  kit.add(halo);

  const auroraMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { time: { value: 0 }, rage: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vUv; uniform float time; uniform float rage;
      void main() {
        float x = vUv.x * 9.0;
        float wave = sin(x * 1.3 + time * 0.35) * 0.5 + sin(x * 3.1 - time * 0.6) * 0.25;
        float curtain = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
        float rays = 0.55 + 0.45 * sin(x * 14.0 + wave * 6.0 + time);
        float edge = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x));
        vec3 green = vec3(0.25, 1.0, 0.65), teal = vec3(0.2, 0.75, 1.0), violet = vec3(0.65, 0.3, 1.0);
        vec3 col = mix(green, teal, vUv.y + wave * 0.3);
        col = mix(col, violet, smoothstep(0.55, 1.0, vUv.y) * 0.8 + rage * 0.35);
        float a = curtain * rays * edge * (0.32 + rage * 0.25);
        gl_FragColor = vec4(col * a, a);
      }`,
  });
  const ribbons = [];
  for (let i = 0; i < 3; i++) {
    const curve = new THREE.CatmullRomCurve3([0, 1, 2, 3, 4].map(k => {
      const a = -1.2 + i * 0.7 + k * 0.45;
      return new THREE.Vector3(Math.sin(a) * (110 + i * 15), 0, -Math.cos(a) * (110 + i * 15) * 0.8);
    }));
    const pts = curve.getPoints(40);
    const pos = [], uv = [];
    pts.forEach((p, k) => {
      pos.push(p.x, 45 + i * 6, p.z, p.x, 80 + i * 8, p.z);
      uv.push(k / 40, 0, k / 40, 1);
    });
    const idx = [];
    for (let k = 0; k < 40; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const ribbon = new THREE.Mesh(g, auroraMat);
    ribbon.frustumCulled = false;
    kit.add(ribbon);
    ribbons.push(ribbon);
  }
  const auroraLight = new THREE.PointLight(0x5affc0, 0, 120, 0);
  auroraLight.position.set(0, 40, -40);
  kit.add(auroraLight);

  // ---- Low drifting frost mist, and the snowfall
  const mistTex = glowSprite();
  const mists = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(30, 30),
      new THREE.MeshBasicMaterial({ map: mistTex, color: 0xa8c8f0, transparent: true, opacity: 0.08, depthWrite: false }));
    const a = (i / 6) * TAU;
    m.rotation.x = -Math.PI / 2;
    m.position.set(Math.cos(a) * 15, 0.25 + i * 0.1, Math.sin(a) * 15);
    kit.add(m);
    mists.push({ m, a, seed: i });
  }
  const snow = drifters(kit, { count: 1100, color: 0xeef6ff, size: 0.11, rise: -1.6, sway: 1.2, height: 26, spread: 80, opacity: 0.85, blend: false });

  const sigilCalm = new THREE.Color(0x6fd8ff), sigilRage = new THREE.Color(0xa8f0ff);
  const fogCalm = new THREE.Color(0x1a2a4c), fogRage = new THREE.Color(0x8a9cc0);
  let rage = 0;
  function update(dt, time, enraged) {
    rage = THREE.MathUtils.damp(rage, enraged ? 1 : 0, 1.0, dt);
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.1);
    auroraMat.uniforms.time.value = time;
    auroraMat.uniforms.rage.value = rage;
    auroraLight.intensity = 0.6 + 0.4 * Math.sin(time * 0.3) + rage * 0.8;
    sigilMat.color.copy(sigilCalm).lerp(sigilRage, rage);
    sigilMat.opacity = 0.22 + pulse * 0.14 + rage * 0.25;
    sigil.rotation.z = time * 0.02 * (1 + rage * 4);
    crystalMat.emissiveIntensity = 0.38 + pulse * 0.15 + rage * 0.35;
    for (const l of spireLights) l.intensity = 11 + pulse * 5 + rage * 10;
    throneLight.intensity = 22 + pulse * 8;
    for (const m of mists) {
      m.m.rotation.z = time * (0.03 + rage * 0.1) + m.seed;
      m.m.position.x = Math.cos(m.a + time * (0.02 + rage * 0.08)) * 15;
      m.m.position.z = Math.sin(m.a + time * (0.02 + rage * 0.08)) * 15;
      m.m.material.opacity = 0.08 + rage * 0.08;
    }
    // Blizzard: the snow drives sideways and faster, the fog closes in and pales
    snow.update(dt, time * (1 + rage * 2), 1 + rage * 2.2);
    snow.mat.size = 0.11 + rage * 0.05;
    const fog = kit.group.parent?.fog;
    if (fog) {
      fog.color.copy(fogCalm).lerp(fogRage, rage * 0.55);
      fog.density = 0.015 + rage * 0.012;
    }
  }
  return { update };
}

// ---------- The Drowned Cloister: Caelum's arena ----------
// A roofless cloister flooded ankle-deep, under an eclipse. Moonlit flagstones show through glossy water
// with drifting caustics; an eclipse sigil sleeps in the centre; a ring of arched columns (some broken)
// gives cover at the edge; kneeling stone mourners and moon-blue votive flames line the arcade.
// Phase 2: the eclipse goes total: the corona flares violet, the fog closes in, the motes rise faster.
function buildCloister(kit, renderer) {
  const rand = mulberry(911);
  kit.atmosphere({ fog: 0x232c48, density: 0.011, sky: 0.8, env: 0.9, bg: 0x141a30 });
  kit.add(new THREE.HemisphereLight(0xaab4ff, 0x1a2234, 1.25));
  moonLight(kit, 0xdde4ff, 2.7, [-10, 36, 26]);

  // ---- Flagstones under shallow water
  const stoneTex = loadStone(renderer, [12, 12]);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(90, 72), new THREE.MeshStandardMaterial({ map: stoneTex, color: 0x8494b0, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  kit.solid(floor);
  boundary(kit);
  const water = new THREE.Mesh(new THREE.CircleGeometry(33, 72), new THREE.MeshStandardMaterial({
    color: 0x2a4a6a, roughness: 0.06, metalness: 0.6, transparent: true, opacity: 0.32, depthWrite: false }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.04;
  water.receiveShadow = true;
  kit.add(water);
  // Moonlight caustics: soft wavy lines drifting across the water
  const causticTex = canvasTex(128, (g, size) => {
    g.clearRect(0, 0, size, size);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1.5;
    const r = mulberry(5);
    for (let i = 0; i < 18; i++) {
      const y0 = r() * size, amp = 3 + r() * 6, f = 1 + Math.floor(r() * 3);
      wrapped(size, (ox, oy) => {
        g.beginPath();
        for (let x = 0; x <= size; x += 4) {
          const y = y0 + Math.sin((x / size) * TAU * f + i) * amp;
          x ? g.lineTo(x + ox, y + oy) : g.moveTo(x + ox, y + oy);
        }
        g.stroke();
      });
    }
  }, [9, 9]);
  const causticMat = new THREE.MeshBasicMaterial(additive(0x9fb4ff, 0.07, { map: causticTex }));
  const caustics = new THREE.Mesh(new THREE.CircleGeometry(33, 72), causticMat);
  caustics.rotation.x = -Math.PI / 2;
  caustics.position.y = 0.06;
  kit.add(caustics);

  // ---- The eclipse sigil beneath the water: a black sun ringed by a corona of runes and a crescent
  const sigilTex = canvasTex(256, (g, size) => {
    const c = size / 2;
    g.clearRect(0, 0, size, size);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    for (const r of [122, 108, 46]) { g.beginPath(); g.arc(c, c, r, 0, TAU); g.stroke(); }
    for (let i = 0; i < 24; i++) { // corona rays
      const a = (i / 24) * TAU, r0 = 52, r1 = i % 2 ? 78 : 96;
      g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.stroke();
    }
    g.beginPath(); g.arc(c + 14, c - 6, 40, 0, TAU); g.stroke(); // the moon sliding over the sun
    const rr = mulberry(17);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU;
      g.save(); g.translate(c + Math.cos(a) * 115, c + Math.sin(a) * 115); g.rotate(a);
      g.beginPath(); g.moveTo(-3, 0); g.lineTo(3, 0); g.moveTo(0, -3); g.lineTo(rr() > 0.5 ? 3 : -3, 3); g.stroke();
      g.restore();
    }
  });
  sigilTex.wrapS = sigilTex.wrapT = THREE.ClampToEdgeWrapping;
  const sigilMat = new THREE.MeshBasicMaterial(additive(0xb8b0ff, 0.26, { map: sigilTex }));
  const sigil = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), sigilMat);
  sigil.rotation.x = -Math.PI / 2;
  sigil.position.y = 0.03;
  kit.add(sigil);

  // ---- The cloister arcade: sixteen columns with arches, a few fallen
  const stoneMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [1, 3]), color: 0x8a96b0, roughness: 0.9 });
  const N = 16, R = 27.5, H = 9;
  const broken = new Set([3, 9, 12]);
  const colGeo = new THREE.CylinderGeometry(0.72, 0.82, 1, 8).translate(0, 0.5, 0);
  const capGeo = new THREE.BoxGeometry(2, 0.7, 2).translate(0, 0.35, 0);
  const cols = [], caps = [], bases = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + 0.1;
    const x = Math.cos(a) * R, z = Math.sin(a) * R;
    const h = broken.has(i) ? 3 + rand() * 2.5 : H;
    cols.push({ x, z, s: 1, sy: h, ry: rand() * TAU, rx: broken.has(i) ? (rand() - 0.5) * 0.12 : 0 });
    bases.push({ x, z, s: 1, ry: a });
    if (!broken.has(i)) caps.push({ x, y: H, z, s: 1, ry: a });
    trunkCollider(kit, x, z, 1.05, h);
  }
  scatter(kit, colGeo, stoneMat, cols);
  scatter(kit, capGeo, stoneMat, caps);
  scatter(kit, new THREE.BoxGeometry(2.1, 0.8, 2.1).translate(0, 0.4, 0), stoneMat, bases);
  // Arches between standing neighbours, and the cornice ring above them
  const span = 2 * R * Math.sin(Math.PI / N);
  const archGeo = new THREE.TorusGeometry(span / 2 - 0.9, 0.42, 5, 12, Math.PI);
  const arches = [];
  for (let i = 0; i < N; i++) {
    if (broken.has(i) || broken.has((i + 1) % N)) continue;
    const a = ((i + 0.5) / N) * TAU + 0.1;
    arches.push({ x: Math.cos(a) * R * Math.cos(Math.PI / N), y: H + 0.7, z: Math.sin(a) * R * Math.cos(Math.PI / N), ry: -a + Math.PI / 2 });
  }
  scatter(kit, archGeo, stoneMat, arches);
  const cornice = new THREE.Mesh(new THREE.TorusGeometry(R, 0.55, 4, 64), stoneMat);
  cornice.rotation.x = Math.PI / 2;
  cornice.position.y = H + span / 2 - 0.1;
  kit.add(cornice);
  // Rubble from the fallen columns
  const rubble = [];
  for (const i of broken) {
    const a = (i / N) * TAU + 0.1;
    for (let k = 0; k < 5; k++) rubble.push({ x: Math.cos(a) * (R - 1.5 + rand() * 3), y: 0.2, z: Math.sin(a) * (R - 1.5 + rand() * 3), s: 0.5 + rand() * 0.7, ry: rand() * TAU, rx: rand(), rz: rand() });
  }
  scatter(kit, new THREE.DodecahedronGeometry(0.8, 0), stoneMat, rubble);

  // ---- The outer wall with tall lancet windows glowing faintly with moonlight
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 16, 48, 1, true), new THREE.MeshStandardMaterial({ map: loadStone(renderer, [16, 2]), color: 0x4a5468, roughness: 0.95, side: THREE.BackSide }));
  wall.position.y = 8;
  kit.add(wall);
  const lancetGeo = new THREE.PlaneGeometry(1.6, 6);
  const lancetMat = new THREE.MeshBasicMaterial(additive(0x8a9cff, 0.35));
  const lancets = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    lancets.push({ x: Math.cos(a) * 35.8, y: 7, z: Math.sin(a) * 35.8, ry: -a - Math.PI / 2 });
  }
  scatter(kit, lancetGeo, lancetMat, lancets, { shadow: false });

  // ---- Kneeling stone mourners behind the arcade, facing the centre
  const mourner = mergeGeometries([
    new THREE.CylinderGeometry(0.2, 0.9, 1.6, 7).translate(0, 0.8, 0).toNonIndexed(), // robed body, kneeling
    new THREE.SphereGeometry(0.42, 7, 5).translate(0, 1.85, 0.15).toNonIndexed(),     // bowed hooded head
    new THREE.BoxGeometry(1.2, 0.5, 1.2).translate(0, 0.25, 0).toNonIndexed(),        // plinth
  ]);
  mourner.computeVertexNormals();
  const mourners = [];
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU + 0.1;
    mourners.push({ x: Math.cos(a) * 31.5, z: Math.sin(a) * 31.5, s: 1.5, ry: -a - Math.PI / 2, rx: 0.15 });
  }
  scatter(kit, mourner, stoneMat, mourners);

  // ---- Votive flames: four moon-blue braziers in the arcade (the only point lights)
  const flameTex = glowSprite();
  const flames = [], flameLights = [];
  const brazier = new THREE.CylinderGeometry(0.5, 0.35, 1.1, 8).translate(0, 0.55, 0);
  const brPos = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.1 + Math.PI / N;
    const x = Math.cos(a) * 25.6, z = Math.sin(a) * 25.6;
    brPos.push({ x, z });
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: 0xc8d0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    f.position.set(x, 1.6, z);
    f.scale.set(1.3, 1.8, 1);
    kit.add(f);
    flames.push(f);
    const l = new THREE.PointLight(0x9aa6ff, 14, 16, 1.8);
    l.position.set(x, 2.2, z);
    kit.add(l);
    flameLights.push(l);
  }
  scatter(kit, brazier, stoneMat, brPos);

  // ---- Water lilies drifting near the edge
  const lilyGeo = new THREE.CircleGeometry(0.32, 7).rotateX(-Math.PI / 2);
  const lilyMat = new THREE.MeshStandardMaterial({ color: 0x3a5a54, emissive: 0x6a4ab0, emissiveIntensity: 0.12, roughness: 0.8 });
  scatter(kit, lilyGeo, lilyMat, ringPoints(rand, 44, 19, 26).map(p => ({ x: p.x, y: 0.07, z: p.z, s: 0.6 + rand() * 0.8, ry: rand() * TAU })), { shadow: false });

  // ---- The eclipse: a black disc, its corona, and a thin burning rim
  const sky = new THREE.Group();
  sky.position.set(0, 30, -95);
  sky.lookAt(0, 0, 0);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshBasicMaterial({ color: 0x020206, fog: false }));
  const coronaMat = new THREE.MeshBasicMaterial(additive(0xd8d8ff, 0.75, { map: flameTex, fog: false }));
  const corona = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), coronaMat);
  corona.position.z = -0.5;
  const rimMat = new THREE.MeshBasicMaterial(additive(0xffffff, 0.9, { fog: false, side: THREE.DoubleSide }));
  const rim = new THREE.Mesh(new THREE.RingGeometry(7.9, 8.5, 64), rimMat);
  rim.position.z = 0.1;
  sky.add(corona, disc, rim);
  kit.add(sky);

  const motes = drifters(kit, { count: 520, color: 0xd8d4ff, size: 0.09, rise: 0.3, sway: 0.6, height: 14, spread: 60, opacity: 0.75 });

  const fogCalm = new THREE.Color(0x232c48), fogRage = new THREE.Color(0x2a1844);
  const coronaCalm = new THREE.Color(0xd8d8ff), coronaRage = new THREE.Color(0xb08aff);
  const moteCalm = new THREE.Color(0xd8d4ff), moteRage = new THREE.Color(0xa070ff);
  let rage = 0;
  function update(dt, time, enraged) {
    rage = THREE.MathUtils.damp(rage, enraged ? 1 : 0, 0.9, dt);
    const pulse = 0.5 + 0.5 * Math.sin(time * 0.9);
    causticTex.offset.set(time * 0.006, time * 0.004);
    causticMat.opacity = 0.06 + pulse * 0.03;
    sigil.rotation.z = -time * 0.015 * (1 + rage * 3);
    sigilMat.color.copy(coronaCalm).lerp(coronaRage, rage);
    sigilMat.opacity = 0.2 + pulse * 0.1 + rage * 0.25;
    corona.scale.setScalar(1 + 0.05 * Math.sin(time * 0.5) + rage * 0.45);
    corona.rotation.z = time * 0.01;
    coronaMat.color.copy(coronaCalm).lerp(coronaRage, rage);
    rimMat.opacity = 0.75 + 0.2 * pulse + rage * 0.1;
    for (let i = 0; i < flames.length; i++) {
      const k = 0.85 + 0.15 * Math.sin(time * 9 + i * 2) + 0.05 * Math.sin(time * 23 + i);
      flames[i].scale.set(1.3 * k, 1.8 * k, 1);
      flames[i].material.color.copy(coronaCalm).lerp(coronaRage, rage);
      flameLights[i].intensity = (12 + 4 * k) * (1 + rage * 0.4);
    }
    motes.update(dt, time, 1 + rage * 2.5);
    motes.mat.color.copy(moteCalm).lerp(moteRage, rage);
    const scene = kit.group.parent;
    if (scene?.fog) {
      scene.fog.color.copy(fogCalm).lerp(fogRage, rage);
      scene.fog.density = 0.011 + rage * 0.008;
    }
    if (scene) scene.backgroundIntensity = 0.8 * (1 - rage * 0.45);
  }
  return { update };
}

// ---------- The Field of Cairns: Vorhal's arena ----------
// A moonlit graveyard: mossy earth, crooked headstones and crosses, burial mounds, a ram-skull sigil in the middle,
// mausoleum crypts at the edge (cover), a rusted iron fence, dead trees, and his great grave-bell on a gallows.
// Green ground mist and will-o'-wisps drift through it. Phase 2: the graves and sigil flare, the fog closes in.
function buildCairns(kit, renderer) {
  const rand = mulberry(4242);
  kit.atmosphere({ fog: 0x1a2620, density: 0.013, sky: 0.85, env: 0.75, bg: 0x10181a });
  kit.add(new THREE.HemisphereLight(0xa8b8ff, 0x1a2418, 1.1));
  moonLight(kit, 0xd8e4ff, 2.4, [-12, 36, 24]);

  // ---- Mossy earth
  const earthTex = canvasTex(64, (g, size) => {
    g.fillStyle = '#2c3a26';
    g.fillRect(0, 0, size, size);
    blotches(g, size, mulberry(9), ['#24301f', '#3a4a2c', '#33301f', '#41503a', '#2a2a1c'], 140, 2, 7);
  }, [16, 16]);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(90, 72), new THREE.MeshStandardMaterial({ map: earthTex, color: 0x9aa890, roughness: 1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  kit.solid(floor);
  boundary(kit);

  // ---- The sigil: a ram skull in a ring of grave-marks
  const sigilTex = canvasTex(256, (g, size) => {
    const c = size / 2;
    g.clearRect(0, 0, size, size);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    for (const r of [122, 110]) { g.beginPath(); g.arc(c, c, r, 0, TAU); g.stroke(); }
    for (let i = 0; i < 24; i++) { // little crosses between the rings
      const a = (i / 24) * TAU, x = c + Math.cos(a) * 116, y = c + Math.sin(a) * 116;
      g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x + 4, y); g.moveTo(x, y - 5); g.lineTo(x, y + 5); g.stroke();
    }
    // ram skull: a long face, eye sockets, and two curling horns
    g.beginPath(); g.ellipse(c, c + 6, 26, 40, 0, 0, TAU); g.stroke();
    g.beginPath(); g.arc(c - 11, c - 6, 7, 0, TAU); g.stroke();
    g.beginPath(); g.arc(c + 11, c - 6, 7, 0, TAU); g.stroke();
    for (const sd of [-1, 1]) {
      g.beginPath();
      for (let t = 0; t <= 1.0001; t += 0.05) {
        const a = sd > 0 ? -Math.PI / 2 + t * 4.2 : Math.PI * 1.5 - t * 4.2, r = 46 - t * 26;
        const x = c + sd * 30 + Math.cos(a) * r * 0.9, y = c - 22 + Math.sin(a) * r * 0.9;
        t ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
  });
  sigilTex.wrapS = sigilTex.wrapT = THREE.ClampToEdgeWrapping;
  const sigilMat = new THREE.MeshBasicMaterial(additive(0x8aff6a, 0.24, { map: sigilTex }));
  const sigil = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), sigilMat);
  sigil.rotation.x = -Math.PI / 2;
  sigil.position.y = 0.03;
  kit.add(sigil);

  // ---- Headstones, crosses and burial mounds, thicker toward the edge
  const stoneMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [1, 1]), color: 0x8a948a, roughness: 0.95 });
  const headGeo = mergeGeometries([
    new THREE.BoxGeometry(0.75, 1.0, 0.16).translate(0, 0.5, 0).toNonIndexed(),
    new THREE.CylinderGeometry(0.375, 0.375, 0.16, 10, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 1.0, 0).toNonIndexed(),
  ]);
  headGeo.computeVertexNormals();
  const crossGeo = mergeGeometries([
    new THREE.BoxGeometry(0.16, 1.4, 0.14).translate(0, 0.7, 0).toNonIndexed(),
    new THREE.BoxGeometry(0.7, 0.14, 0.14).translate(0, 1.05, 0).toNonIndexed(),
  ]);
  const clearOfCentre = (a, r) => r < 10 || (Math.abs(Math.sin(a)) < 0.25 && Math.cos(a) * r > 0 && r < 16); // keep the spawn lane open
  const stones = ringPoints(rand, 70, 10, 29, clearOfCentre).map(p => ({ x: p.x, z: p.z, s: 0.8 + rand() * 0.6, ry: rand() * TAU, rx: (rand() - 0.5) * 0.35, rz: (rand() - 0.5) * 0.3 }));
  scatter(kit, headGeo, stoneMat, stones.slice(0, 48));
  scatter(kit, crossGeo, stoneMat, stones.slice(48));
  const dirtMat = new THREE.MeshStandardMaterial({ color: 0x3a3424, roughness: 1 });
  const moundGeo = new THREE.SphereGeometry(1, 10, 6, 0, TAU, 0, Math.PI / 2);
  scatter(kit, moundGeo, dirtMat, ringPoints(rand, 40, 11, 28, clearOfCentre).map(p => ({ x: p.x, z: p.z, s: 1, sy: 0.32, ry: rand() * TAU, rx: 0, rz: 0, sx: 0 })).map(o => ({ ...o, s: 0.9 + rand() * 0.4 })));

  // ---- Mausoleum crypts at the edge: cover, like the hub's pillars
  const cryptGeo = mergeGeometries([
    new THREE.BoxGeometry(3, 3.6, 3).translate(0, 1.8, 0).toNonIndexed(),
    new THREE.ConeGeometry(2.4, 1.6, 4).rotateY(Math.PI / 4).translate(0, 4.4, 0).toNonIndexed(),
    new THREE.BoxGeometry(1.2, 2.2, 0.3).translate(0, 1.1, 1.55).toNonIndexed(),
  ]);
  cryptGeo.computeVertexNormals();
  const crypts = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.5;
    const x = Math.cos(a) * 26.8, z = Math.sin(a) * 26.8;
    crypts.push({ x, z, s: 0.95 + rand() * 0.15, ry: -a - Math.PI / 2 });
    trunkCollider(kit, x, z, 2.1, 6);
  }
  scatter(kit, cryptGeo, stoneMat, crypts);
  // Green light seeping from the crypt doors
  const doorGlow = new THREE.MeshBasicMaterial(additive(0x6aff4a, 0.35));
  scatter(kit, new THREE.PlaneGeometry(1.0, 2.0), doorGlow, crypts.map(c => {
    const a = -c.ry - Math.PI / 2;
    return { x: c.x - Math.cos(a) * 1.72, y: 1.0, z: c.z - Math.sin(a) * 1.72, ry: c.ry };
  }), { shadow: false });

  // ---- Iron fence around the field, and dead trees beyond it
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x2a2620, roughness: 0.7, metalness: 0.6 });
  const bars = [];
  for (let i = 0; i < 140; i++) {
    const a = (i / 140) * TAU;
    bars.push({ x: Math.cos(a) * 31, z: Math.sin(a) * 31, s: 1, ry: 0, rz: (rand() - 0.5) * 0.12 });
  }
  scatter(kit, new THREE.CylinderGeometry(0.04, 0.04, 2.4, 4).translate(0, 1.2, 0), ironMat, bars, { shadow: false });
  for (const h of [0.6, 2.1]) {
    const rail = new THREE.Mesh(new THREE.TorusGeometry(31, 0.05, 4, 140), ironMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = h;
    kit.add(rail);
  }
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x241e18, roughness: 1 });
  const treeParts = [new THREE.CylinderGeometry(0.25, 0.5, 7, 6).translate(0, 3.5, 0).toNonIndexed()];
  for (let k = 0; k < 5; k++) {
    const b = new THREE.CylinderGeometry(0.05, 0.16, 2.8, 4).translate(0, 1.4, 0);
    b.rotateZ((k % 2 ? 1 : -1) * (0.6 + k * 0.1));
    b.rotateY(k * 1.3);
    b.translate(0, 3.5 + k * 0.6, 0);
    treeParts.push(b.toNonIndexed());
  }
  const treeGeo = mergeGeometries(treeParts);
  treeGeo.computeVertexNormals();
  scatter(kit, treeGeo, barkMat, ringPoints(rand, 16, 33, 45).map(p => ({ x: p.x, z: p.z, s: 0.9 + rand() * 0.6, ry: rand() * TAU, rz: (rand() - 0.5) * 0.15 })));

  // ---- The grave-bell on its gallows, behind where Vorhal stands
  const gallows = new THREE.Group();
  const post = new THREE.CylinderGeometry(0.22, 0.28, 9, 6);
  const p1 = new THREE.Mesh(post, barkMat); p1.position.set(-3, 4.5, 0);
  const p2 = new THREE.Mesh(post, barkMat); p2.position.set(3, 4.5, 0);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.4, 0.4), barkMat); beam.position.y = 8.8;
  const bellPts = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; bellPts.push(new THREE.Vector2(0.4 + Math.pow(t, 2.2) * 1.7 + (t > 0.9 ? (t - 0.9) * 3 : 0), 3 - t * 3)); }
  const bell = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 16), new THREE.MeshStandardMaterial({ color: 0x5a5444, roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide }));
  bell.position.y = 5.2;
  gallows.add(p1, p2, beam, bell);
  gallows.position.set(0, 0, -36);
  kit.add(gallows);

  // ---- Ground mist and will-o'-wisps
  const mistTex = glowSprite();
  const mists = [];
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(30, 30),
      new THREE.MeshBasicMaterial({ map: mistTex, color: 0x8ab890, transparent: true, opacity: 0.09, depthWrite: false }));
    const a = (i / 7) * TAU;
    m.rotation.x = -Math.PI / 2;
    m.position.set(Math.cos(a) * 14, 0.3 + i * 0.08, Math.sin(a) * 14);
    kit.add(m);
    mists.push({ m, a, seed: i });
  }
  const wisps = drifters(kit, { count: 90, color: 0x8aff6a, size: 0.22, rise: 0.15, sway: 0.9, height: 5, spread: 60, tex: mistTex, opacity: 0.9 });
  const motes = drifters(kit, { count: 300, color: 0xd8e4ff, size: 0.07, rise: -0.3, sway: 0.4, height: 16, spread: 70, opacity: 0.6 });

  const fogCalm = new THREE.Color(0x1a2620), fogRage = new THREE.Color(0x1e3a1a);
  let rage = 0;
  function update(dt, time, enraged) {
    rage = THREE.MathUtils.damp(rage, enraged ? 1 : 0, 0.9, dt);
    const pulse = 0.5 + 0.5 * Math.sin(time * 1.3);
    sigilMat.opacity = 0.18 + pulse * 0.1 + rage * 0.3;
    sigil.rotation.z = time * 0.01 * (1 + rage * 3);
    doorGlow.opacity = 0.25 + pulse * 0.15 + rage * 0.35;
    bell.rotation.z = Math.sin(time * 0.6) * (0.04 + rage * 0.12); // he rings it harder when enraged
    for (const m of mists) {
      m.m.rotation.z = time * 0.02 + m.seed;
      m.m.material.opacity = 0.09 + rage * 0.06;
      m.m.material.color.setHex(rage > 0.5 ? 0x9ad890 : 0x8ab890);
    }
    wisps.update(dt, time, 1 + rage * 2);
    wisps.mat.size = 0.22 + rage * 0.08;
    motes.update(dt, time);
    const scene = kit.group.parent;
    if (scene?.fog) {
      scene.fog.color.copy(fogCalm).lerp(fogRage, rage);
      scene.fog.density = 0.013 + rage * 0.006;
    }
  }
  return { update };
}


// ---------- Ossian's square: "The Lamplit Square" ----------
// A cobbled square in a dead town, ringed by six iron lamp posts. He snuffs them all (main.js calls
// setDarkness); striking a post lights them again. Half-timbered townhouses close in beyond the square, a few
// windows still warm and strings of lanterns sagging between them, a church spire behind him; crates at the
// edge are the cover.

// A triangular prism (a gable roof): ridge along z, apex up, base width w, height h, length len, base at y = 0
function gableGeo(w, h, len) {
  const g = new THREE.CylinderGeometry(1, 1, len, 3, 1).rotateX(-Math.PI / 2);
  g.scale(w / 1.732, h / 1.5, 1).translate(0, h / 3, 0);
  return g;
}
const nonIndexed = g => (g.index ? g.toNonIndexed() : g);

function buildLamplight(kit, renderer) {
  const rand = mulberry(7177);
  kit.atmosphere({ fog: 0x161a2a, density: 0.015, sky: 0.8, env: 0.75, bg: 0x0e1020 });
  const hemi = kit.add(new THREE.HemisphereLight(0x9aa8e8, 0x1c1c2a, 1.15));
  const moon = moonLight(kit, 0xc8d4ff, 2.1, [16, 34, -20]);

  // ---- Cobbles: rounded setts in dark mortar, cool grey-blue, the odd mossy or pale stone
  const cobbleTex = canvasTex(128, (g, size) => {
    g.fillStyle = '#15161c';
    g.fillRect(0, 0, size, size);
    const r = mulberry(3);
    for (let y = 0; y < size; y += 8) for (let x = (y / 8) % 2 ? -4 : 0; x < size; x += 8) {
      const v = 44 + Math.floor(r() * 26), moss = r() < 0.07, pale = r() < 0.05;
      const c = moss ? [v - 6, v + 12, v + 6] : pale ? [v + 22, v + 24, v + 32] : [v, v + 2, v + 12];
      g.fillStyle = `rgb(${c})`;
      g.fillRect(x + 1, y + 1, 6, 6);
      g.fillStyle = 'rgba(255,255,255,0.09)'; g.fillRect(x + 2, y + 1, 4, 1); // moonlit top edge
      g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x + 2, y + 6, 4, 1);
      g.fillStyle = '#15161c'; // clipped corners: the stones read round
      for (const [cx, cy] of [[x + 1, y + 1], [x + 6, y + 1], [x + 1, y + 6], [x + 6, y + 6]]) g.fillRect(cx, cy, 1, 1);
    }
  }, [26, 26]);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(90, 72), new THREE.MeshStandardMaterial({ map: cobbleTex, color: 0xa4aac2, roughness: 0.8 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  kit.solid(floor);
  boundary(kit);

  // A kerb of pale slabs around the lamp ring
  const kerb = [];
  for (let i = 0; i < 64; i++) { const a = (i / 64) * TAU; kerb.push({ x: Math.cos(a) * 21.6, y: 0.03, z: Math.sin(a) * 21.6, ry: -a - Math.PI / 2 }); }
  scatter(kit, new THREE.BoxGeometry(2.08, 0.06, 1.1), new THREE.MeshStandardMaterial({ color: 0x4a4e62, roughness: 0.9 }), kerb, { shadow: false });
  // ---- A brass compass-rose inlaid in the square, his sigil
  const sigilTex = canvasTex(256, (g, size) => {
    const c = size / 2;
    g.clearRect(0, 0, size, size);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    for (const rr of [122, 104, 40]) { g.beginPath(); g.arc(c, c, rr, 0, TAU); g.stroke(); }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU, long = i % 2 ? 70 : 104;
      g.beginPath(); g.moveTo(c + Math.cos(a) * 40, c + Math.sin(a) * 40); g.lineTo(c + Math.cos(a) * long, c + Math.sin(a) * long); g.stroke();
    }
    // the candle at its heart
    g.beginPath(); g.moveTo(c, c - 26); g.quadraticCurveTo(c + 12, c - 6, c, c + 8); g.quadraticCurveTo(c - 12, c - 6, c, c - 26); g.stroke();
  });
  sigilTex.wrapS = sigilTex.wrapT = THREE.ClampToEdgeWrapping;
  const sigilMat = new THREE.MeshBasicMaterial(additive(0xffc870, 0.2, { map: sigilTex }));
  const sigil = new THREE.Mesh(new THREE.PlaneGeometry(22, 22), sigilMat);
  sigil.rotation.x = -Math.PI / 2;
  sigil.position.y = 0.03;
  kit.add(sigil);

  // ---- Six lamp posts around the square: the lights he puts out, and the way to bring them back
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x22222a, roughness: 0.55, metalness: 0.7 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0x7a6028, roughness: 0.45, metalness: 0.7, emissive: 0x1a1004 });
  const postGeo = mergeGeometries([
    new THREE.BoxGeometry(0.64, 0.3, 0.64).translate(0, 0.15, 0), // plinth
    new THREE.CylinderGeometry(0.2, 0.3, 0.75, 8).translate(0, 0.67, 0), // fluted foot
    new THREE.CylinderGeometry(0.07, 0.11, 3.2, 8).translate(0, 2.6, 0), // shaft
    new THREE.CylinderGeometry(0.16, 0.16, 0.12, 8).translate(0, 1.15, 0), // collars
    new THREE.CylinderGeometry(0.13, 0.13, 0.1, 8).translate(0, 3.45, 0),
    new THREE.CylinderGeometry(0.04, 0.08, 0.55, 6).translate(0, 4.45, 0), // finial
    new THREE.SphereGeometry(0.09, 6, 4).translate(0, 4.75, 0),
    new THREE.BoxGeometry(0.06, 0.06, 0.78).translate(0, 4.15, 0.34), // the arm
    new THREE.TorusGeometry(0.21, 0.025, 4, 10, Math.PI).rotateY(Math.PI / 2).translate(0, 3.94, 0.22), // scroll under it
  ].map(nonIndexed));
  postGeo.computeVertexNormals();
  const cageGeo = mergeGeometries([
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => new THREE.BoxGeometry(0.035, 0.5, 0.035).translate(sx * 0.18, -0.03, sz * 0.18)),
    new THREE.BoxGeometry(0.42, 0.05, 0.42).translate(0, -0.29, 0),
    new THREE.BoxGeometry(0.44, 0.05, 0.44).translate(0, 0.22, 0),
    new THREE.ConeGeometry(0.12, 0.16, 4).rotateY(Math.PI / 4).rotateX(Math.PI).translate(0, -0.39, 0),
    new THREE.ConeGeometry(0.32, 0.3, 4).rotateY(Math.PI / 4).translate(0, 0.39, 0),
    new THREE.SphereGeometry(0.05, 5, 3).translate(0, 0.57, 0),
  ].map(nonIndexed));
  cageGeo.computeVertexNormals();
  const poolTex = glowSprite();
  const lamps = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU; // posts at 0, 60, 120... degrees: none on the spawn line (x = 0) behind the camera
    const x = Math.cos(a) * 18, z = Math.sin(a) * 18;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = -a - Math.PI / 2; // the arm reaches in toward the centre
    const post = new THREE.Mesh(postGeo, ironMat);
    post.castShadow = true;
    const box = new THREE.Group();
    box.position.set(0, 3.74, 0.68);
    const cage = new THREE.Mesh(cageGeo, ironMat);
    const glassMat = new THREE.MeshBasicMaterial({ color: 0xffd890, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.46, 0.33), glassMat);
    glass.position.y = -0.03;
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 5), new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc870, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
    box.add(cage, glass, flame, halo);
    const light = new THREE.PointLight(0xffc870, 20, 18, 2);
    light.position.set(0, 3.6, 0.68);
    // A warm pool of light on the cobbles under it
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial(additive(0xffb860, 0.2, { map: poolTex })));
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.04, 0.9);
    g.add(post, box, light, pool);
    kit.add(g);
    lamps.push({ x: x * (16.9 / 18), z: z * (16.9 / 18), head: new THREE.Vector3(), group: g, light, glass, flame, halo, pool, lit: 1, seed: i * 1.7 });
  }
  for (const l of lamps) l.group.updateMatrixWorld(true), l.head.setFromMatrixPosition(l.group.children[1].matrixWorld);

  // ---- Townhouses: a stone ground floor, a jettied half-timbered upper storey, a steep slate gable, chimneys,
  // shutters and doors. Batched by material: the whole ring is seven draw calls.
  const stone = greyStone();
  const plasterTex = canvasTex(32, (g, size) => {
    g.fillStyle = '#8c8a98'; g.fillRect(0, 0, size, size);
    blotches(g, size, mulberry(11), ['#7e7c8c', '#9896a4', '#84828f', '#6e6c7c'], 40, 2, 6);
  }, [2, 2]);
  const slateTex = canvasTex(32, (g, size) => {
    g.fillStyle = '#16161e'; g.fillRect(0, 0, size, size);
    const r = mulberry(5);
    for (let y = 0; y < size; y += 4) for (let x = (y / 4) % 2 ? -3 : 0; x < size; x += 6) {
      const v = 40 + Math.floor(r() * 18); g.fillStyle = `rgb(${v},${v + 2},${v + 12})`; g.fillRect(x, y, 5, 3);
    }
  }, [3, 3]);
  const M = {
    stone: new THREE.MeshStandardMaterial({ map: stone(2, 1), color: 0x8a8ca0, roughness: 0.95 }),
    plaster: new THREE.MeshStandardMaterial({ map: plasterTex, color: 0x9a9cb0, roughness: 0.95 }),
    timber: new THREE.MeshStandardMaterial({ color: 0x2a2228, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ map: slateTex, color: 0x8a90a8, roughness: 0.8 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0x5a2a34, roughness: 1, side: THREE.DoubleSide }),
  };
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffb860 });
  const darkWinMat = new THREE.MeshBasicMaterial({ color: 0x0a0a14 });
  const G = { stone: [], plaster: [], timber: [], roof: [], cloth: [], lit: [], dark: [] };
  const place = new THREE.Object3D();
  const put = (key, geo) => G[key].push(nonIndexed(geo.applyMatrix4(place.matrix)));
  const fronts = []; // where each house's front sits: the lantern strings hang between them
  function house(a, r, w, d, floors, back = false) {
    const fh = 3.1, h = floors * fh;
    place.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    place.rotation.set(0, -a - Math.PI / 2, (rand() - 0.5) * 0.03); // old, settling
    place.updateMatrix();
    const zf = d / 2; // the front faces the square (+z)
    put('stone', new THREE.BoxGeometry(w, fh, d).translate(0, fh / 2, 0));
    const jet = back ? 0 : 0.45;
    if (floors > 1) {
      put('plaster', new THREE.BoxGeometry(w + 0.3, h - fh, d + jet).translate(0, fh + (h - fh) / 2, jet / 2));
      if (!back) { // timber framing on the upper front
        const zt = zf + jet + 0.06;
        for (let f = 1; f <= floors; f++) put('timber', new THREE.BoxGeometry(w + 0.5, 0.22, 0.2).translate(0, f * fh, zt));
        for (const sx of [-1, 0, 1]) put('timber', new THREE.BoxGeometry(0.2, h - fh, 0.18).translate(sx * (w / 2 + 0.05), fh + (h - fh) / 2, zt));
        for (let f = 1; f < floors; f++) for (const sx of [-1, 1]) { // a brace in each outer bay
          const brace = new THREE.BoxGeometry(0.16, Math.hypot(w / 2, fh) * 0.9, 0.14).rotateZ(sx * Math.atan2(w / 2, fh) * 0.9);
          put('timber', brace.translate(sx * w / 4, f * fh + fh / 2, zt - 0.02));
        }
      }
    }
    // The roof: gable to the square, or now and then the ridge along the street
    const rh = 3 + rand() * 2.6;
    if (rand() < 0.3) put('roof', gableGeo(d + jet + 1, rh, w + 0.9).rotateY(Math.PI / 2).translate(0, h, jet / 2));
    else put('roof', gableGeo(w + 1, rh, d + jet + 0.9).translate(0, h, jet / 2));
    if (rand() < 0.65) { const cx = (rand() - 0.5) * w * 0.6; put('stone', new THREE.BoxGeometry(0.75, rh + 1.2, 0.75).translate(cx, h + (rh + 1.2) / 2 - 0.4, -d * 0.2)); }
    if (back) {
      for (let f = 1; f < floors; f++) if (rand() < 0.4) put(rand() < 0.4 ? 'lit' : 'dark', new THREE.PlaneGeometry(0.8, 1.1).translate((rand() - 0.5) * w * 0.6, f * fh + 1.5, zf + jet + 0.02));
      return;
    }
    // Windows on the upper floors: framed, some warm, some shuttered
    const cols = w > 7 ? 3 : 2;
    for (let f = 1; f < floors; f++) for (let c = 0; c < cols; c++) {
      const wx = (c - (cols - 1) / 2) * (w / cols), wy = f * fh + 1.5, wz = zf + jet + 0.08;
      put('timber', new THREE.BoxGeometry(0.98, 1.38, 0.1).translate(wx, wy, wz));
      const lit = rand() < 0.22;
      put(lit ? 'lit' : 'dark', new THREE.PlaneGeometry(0.72, 1.12).translate(wx, wy, wz + 0.06));
      if (!lit && rand() < 0.45) for (const sx of [-1, 1]) put('timber', new THREE.BoxGeometry(0.42, 1.2, 0.05).rotateY(sx * 0.5).translate(wx + sx * 0.72, wy, wz + 0.12));
    }
    // The ground floor: a door, and a shop window or a plain one
    const dx = (rand() - 0.5) * w * 0.4;
    put('timber', new THREE.BoxGeometry(1.4, 2.4, 0.12).translate(dx, 1.2, zf + 0.05));
    put('dark', new THREE.PlaneGeometry(1.1, 2.15).translate(dx, 1.08, zf + 0.12));
    put('stone', new THREE.BoxGeometry(1.6, 0.18, 0.5).translate(dx, 0.09, zf + 0.25));
    const sx = dx > 0 ? -1 : 1, shop = rand() < 0.4;
    const ww = shop ? 1.9 : 0.9;
    put('timber', new THREE.BoxGeometry(ww + 0.24, 1.3, 0.1).translate(sx * w * 0.26, 1.6, zf + 0.05));
    put(rand() < 0.3 ? 'lit' : 'dark', new THREE.PlaneGeometry(ww, 1.04).translate(sx * w * 0.26, 1.6, zf + 0.11));
    if (shop) put('cloth', new THREE.BoxGeometry(ww + 0.8, 0.05, 1.1).rotateX(0.42).translate(sx * w * 0.26, 2.55, zf + 0.5)); // a faded awning
    if (rand() < 0.35) { // a hanging sign on an iron bracket
      put('timber', new THREE.BoxGeometry(0.06, 0.06, 1.0).translate(-sx * w * 0.42, 3.4, zf + 0.5));
      put('cloth', new THREE.BoxGeometry(0.06, 0.6, 0.75).translate(-sx * w * 0.42, 3.0, zf + 0.62));
    }
    const at = new THREE.Vector3(0, fh + 2.6, zf + jet + 0.2).applyMatrix4(place.matrix);
    fronts.push(at);
  }
  const N = 24;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + (rand() - 0.5) * 0.04;
    house(a, 36 + rand() * 2.5, 6.2 + rand() * 2.4, 7, 2 + Math.floor(rand() * 2.3));
  }
  for (let i = 0; i < 18; i++) { // the roofs of the next street, a skyline behind
    const a = (i / 18) * TAU + 0.15 + rand() * 0.1;
    if (Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) < 0.3) continue; // the church stands there
    house(a, 50 + rand() * 6, 7 + rand() * 4, 8, 3 + Math.floor(rand() * 2.5), true);
  }
  for (const [key, mat] of [['stone', M.stone], ['plaster', M.plaster], ['timber', M.timber], ['roof', M.roof], ['cloth', M.cloth], ['lit', winMat], ['dark', darkWinMat]]) {
    if (!G[key].length) continue;
    const g = mergeGeometries(G[key]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = key !== 'lit' && key !== 'dark';
    m.receiveShadow = true;
    kit.add(m);
  }

  // ---- Strings of little lanterns sagging between neighbouring houses
  const bulbs = [], wire = [];
  for (let i = 0; i < fronts.length; i++) {
    if (i % 3 === 1) continue;
    const p0 = fronts[i], p1 = fronts[(i + 1) % fronts.length];
    for (let k = 0; k <= 14; k++) {
      const t = k / 14, sag = Math.sin(t * Math.PI) * 1.3;
      const p = new THREE.Vector3().lerpVectors(p0, p1, t);
      p.y -= sag;
      wire.push(p);
      if (k > 0 && k < 14 && k % 2 === 0) bulbs.push(p.x, p.y - 0.12, p.z);
    }
    wire.push(new THREE.Vector3(NaN, NaN, NaN)); // break the line between strings
  }
  const wireGeo = new THREE.BufferGeometry();
  const segs = [];
  for (let i = 1; i < wire.length; i++) if (!isNaN(wire[i].x) && !isNaN(wire[i - 1].x)) segs.push(wire[i - 1], wire[i]);
  wireGeo.setFromPoints(segs);
  kit.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x0c0c12 })));
  const bulbGeo = new THREE.BufferGeometry();
  bulbGeo.setAttribute('position', new THREE.Float32BufferAttribute(bulbs, 3));
  const bulbMat = new THREE.PointsMaterial({ color: 0xffc070, size: 0.32, map: glowSprite(), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  kit.add(new THREE.Points(bulbGeo, bulbMat));

  // ---- The church behind where he waits: buttressed nave, lit lancets, a belfry and a slate spire
  const church = new THREE.Group();
  const cs = M.stone;
  const nave = new THREE.Mesh(new THREE.BoxGeometry(10, 13, 16), cs); nave.position.y = 6.5;
  const naveRoof = new THREE.Mesh(gableGeo(11, 6, 16.6), M.roof); naveRoof.position.y = 13;
  const tower = new THREE.Mesh(new THREE.BoxGeometry(5.6, 24, 5.6), cs); tower.position.set(0, 12, 6);
  const belfry = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.6, 6.2), cs); belfry.position.set(0, 24.3, 6);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(3.9, 13, 4).rotateY(Math.PI / 4), M.roof); spire.position.set(0, 31.1, 6);
  church.add(nave, naveRoof, tower, belfry, spire);
  for (const [px, pz] of [[-3.1, 3.1], [3.1, 3.1], [-3.1, 8.9], [3.1, 8.9]]) { // pinnacles at the belfry corners
    const pin = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.6, 4), M.roof); pin.position.set(px, 25.9, pz); church.add(pin);
  }
  for (let k = -1; k <= 1; k++) for (const sx of [-1, 1]) { // buttresses
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 1.6), cs); b.position.set(sx * 5.4, 4.5, k * 5); church.add(b);
  }
  const lancetGeo = new THREE.ShapeGeometry(new THREE.Shape(lancet(0, 0, 1.4, 2.2)));
  for (const sx of [-1, 1]) for (const k of [-1, 0, 1]) { // tall windows down the nave's sides, faintly lit
    const w = new THREE.Mesh(lancetGeo, k ? darkWinMat : winMat); w.scale.set(1, 1.6, 1);
    w.position.set(sx * 5.03, 4, k * 5 + 2.5); w.rotation.y = sx * Math.PI / 2; church.add(w);
  }
  for (const [rx, rz, ry] of [[0, 8.83, 0], [2.83, 6, Math.PI / 2], [-2.83, 6, -Math.PI / 2]]) { // belfry openings
    const w = new THREE.Mesh(lancetGeo, darkWinMat); w.scale.set(1.3, 1.5, 1); w.position.set(rx, 18.5, rz); w.rotation.y = ry; church.add(w);
  }
  const rose = new THREE.Mesh(new THREE.CircleGeometry(1.4, 16), winMat); rose.position.set(0, 13.5, 8.83);
  const door = new THREE.Mesh(lancetGeo, darkWinMat); door.scale.set(1.5, 1.3, 1); door.position.set(0, 0, 8.83);
  church.add(rose, door);
  church.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  church.position.set(0, 0, -52);
  kit.add(church);

  // ---- Crates, barrels and sacks at the edge: cover
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1 });
  const crateSpots = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.9;
    const x = Math.cos(a) * 26.5, z = Math.sin(a) * 26.5;
    crateSpots.push({ x, y: 0.75, z, s: 1.5, ry: rand() * TAU }, { x: x + 1.2, y: 0.6, z: z + 0.6, s: 1.2, ry: rand() * TAU }, { x: x + 0.4, y: 2.1, z: z + 0.2, s: 1.1, ry: rand() * TAU });
    trunkCollider(kit, x + 0.5, z + 0.3, 1.6, 3);
  }
  scatter(kit, new THREE.BoxGeometry(1, 1, 1), woodMat, crateSpots);
  const barrelGeo = warp(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 10, 4).translate(0, 0.55, 0), v => { const k = 1 + 0.14 * Math.sin((v.y / 1.1) * Math.PI); v.x *= k; v.z *= k; });
  const barrels = ringPoints(rand, 26, 30.8, 32.2).map(p => ({ x: p.x, z: p.z, ry: rand() * TAU, s: 0.9 + rand() * 0.3 }));
  scatter(kit, barrelGeo, new THREE.MeshStandardMaterial({ color: 0x3e3028, roughness: 0.9 }), barrels);

  // ---- Fog sheets and slow motes of soot
  const mistTex = glowSprite();
  const mists = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(32, 32), new THREE.MeshBasicMaterial({ map: mistTex, color: 0x8a90b0, transparent: true, opacity: 0.08, depthWrite: false }));
    const a = (i / 8) * TAU;
    m.rotation.x = -Math.PI / 2;
    m.position.set(Math.cos(a) * 15, 0.4 + i * 0.07, Math.sin(a) * 15);
    kit.add(m);
    mists.push({ m, seed: i });
  }
  const motes = drifters(kit, { count: 260, color: 0xffe0a0, size: 0.06, rise: 0.2, sway: 0.5, height: 12, spread: 60, opacity: 0.55 });

  // ---- Darkness: 0 lit, 1 every light out. Light counts never change (no shader recompiles), only intensities.
  let dark = 0, want = 0, rage = 0;
  const fogLit = new THREE.Color(0x161a2a), fogDark = new THREE.Color(0x05060c), fogRage = new THREE.Color(0x1a1220);
  function setDarkness(k) { want = k; }
  function update(dt, time, enraged) {
    dark = THREE.MathUtils.damp(dark, want, want > dark ? 2.2 : 3.5, dt);
    rage = THREE.MathUtils.damp(rage, enraged ? 1 : 0, 0.9, dt);
    const lit = 1 - dark;
    hemi.intensity = 1.15 * (0.12 + 0.88 * lit);
    moon.intensity = 2.1 * (0.08 + 0.92 * lit) * (1 - rage * 0.35);
    for (const l of lamps) {
      const f = 0.85 + 0.1 * Math.sin(time * 11 + l.seed) + 0.05 * Math.sin(time * 29 + l.seed);
      l.light.intensity = 20 * f * lit;
      l.glass.material.opacity = 0.08 + 0.42 * lit;
      l.halo.material.opacity = 0.18 * f * lit;
      l.pool.material.opacity = 0.2 * f * lit;
      l.flame.visible = lit > 0.15;
    }
    bulbMat.opacity = 0.9 * lit * (0.9 + 0.1 * Math.sin(time * 3));
    sigilMat.opacity = (0.14 + 0.08 * Math.sin(time * 1.2) + rage * 0.12) * lit;
    winMat.color.setHex(lit > 0.5 ? 0xffb860 : 0x3a2a1a);
    for (const m of mists) { m.m.rotation.z = time * 0.015 + m.seed; m.m.material.opacity = 0.08 + rage * 0.05; }
    motes.update(dt, time, 1 + rage);
    const scene = kit.group.parent;
    if (scene?.fog) {
      scene.fog.color.copy(fogLit).lerp(fogRage, rage).lerp(fogDark, dark);
      scene.fog.density = 0.015 + rage * 0.004 + dark * 0.02;
      if (scene.backgroundIntensity !== undefined) scene.backgroundIntensity = 0.8 * (0.15 + 0.85 * lit);
    }
  }
  return { update, setDarkness, lamps };
}

// ---------- The Stopped Belfry (Velmoor): a clock-face court in the moonlight, where time has stopped ----------
// The court is the top of a ruined clock tower: a ring of stone piers carries a lintel, bells hang caught
// mid-swing between them, brass gears turn on the piers and in the sky, and a broken parapet runs beyond.
// A cog: a disc with square teeth, about r across, axis along y (one geometry)
function gearGeo(r, teeth, thick) {
  const parts = [new THREE.CylinderGeometry(r, r, thick, Math.max(12, teeth * 2)).toNonIndexed(),
    new THREE.CylinderGeometry(r * 0.25, r * 0.25, thick * 1.6, 10).toNonIndexed()];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * TAU;
    parts.push(new THREE.BoxGeometry(r * 0.22, thick, r * 0.2).translate(r * 1.06, 0, 0).rotateY(a).toNonIndexed());
  }
  for (let i = 0; i < 4; i++) { // spokes, so the face reads as a wheel rather than a plate
    parts.push(new THREE.BoxGeometry(r * 1.5, thick * 1.3, r * 0.12).rotateY((i / 4) * Math.PI).toNonIndexed());
  }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}
// A clock hand lying flat: shaft, a pierced spade at the tip and a counterweight on the tail, pointing along -z
function clockHandGeo(len, w, tip, tail) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, -tail);
  s.lineTo(w / 2, -tail);
  s.lineTo(w / 2, len - tip * 2);
  s.lineTo(tip * 0.7, len - tip * 1.2);
  s.lineTo(0, len);
  s.lineTo(-tip * 0.7, len - tip * 1.2);
  s.lineTo(-w / 2, len - tip * 2);
  s.closePath();
  const eye = new THREE.Path();
  eye.absarc(0, len - tip * 1.2, tip * 0.28, 0, TAU, true);
  s.holes.push(eye);
  const blade = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: false, curveSegments: 8 }).rotateX(-Math.PI / 2);
  const weight = new THREE.CylinderGeometry(tip * 0.42, tip * 0.42, 0.14, 14).translate(0, 0.07, tail);
  const g = mergeGeometries([nonIndexed(blade), nonIndexed(weight)].map(x => { x.clearGroups(); return x; }));
  g.computeVertexNormals();
  return g;
}
function buildBelfry(kit, renderer) {
  const rand = mulberry(4242);
  kit.atmosphere({ fog: 0x141a2c, density: 0.013, sky: 0.85, env: 0.75, bg: 0x0c1020 });
  const hemi = kit.add(new THREE.HemisphereLight(0x9ab0e8, 0x20242e, 1.3));
  const moon = moonLight(kit, 0xc8d8ff, 2.6, [-18, 36, -16]);
  const brassMat = new THREE.MeshStandardMaterial({ color: 0x9a7a38, roughness: 0.4, metalness: 0.75, emissive: 0x2a1c06 });
  const darkBrass = new THREE.MeshStandardMaterial({ color: 0x7a5e2c, roughness: 0.5, metalness: 0.7, emissive: 0x2a1c08 });
  const stone = greyStone();
  const stoneMat = new THREE.MeshStandardMaterial({ map: stone(1, 2), color: 0x8a8ea4, roughness: 0.95 });

  // ---- The floor: a vast clock face of pale stone, its numerals inlaid in brass
  const faceTex = canvasTex(512, (g, size) => {
    const c = size / 2;
    g.fillStyle = '#4a4e5e';
    g.fillRect(0, 0, size, size);
    const r = mulberry(9);
    for (let i = 0; i < 1400; i++) { const v = 60 + Math.floor(r() * 30); g.fillStyle = `rgba(${v},${v + 3},${v + 12},0.6)`; g.fillRect(r() * size, r() * size, 3, 3); }
    g.strokeStyle = '#c8a050'; g.lineWidth = 5;
    for (const rr of [250, 236, 176, 60]) { g.beginPath(); g.arc(c, c, rr, 0, TAU); g.stroke(); }
    g.lineWidth = 2;
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * TAU, l = i % 5 ? 10 : 22;
      g.beginPath(); g.moveTo(c + Math.cos(a) * 236, c + Math.sin(a) * 236); g.lineTo(c + Math.cos(a) * (236 - l), c + Math.sin(a) * (236 - l)); g.stroke();
    }
    g.fillStyle = '#e0bc64'; g.font = 'bold 34px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const ROM = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    ROM.forEach((t, i) => {
      const a = (i / 12) * TAU - Math.PI / 2;
      g.save(); g.translate(c + Math.cos(a) * 200, c + Math.sin(a) * 200); g.rotate(a + Math.PI / 2); g.fillText(t, 0, 0); g.restore();
    });
  });
  faceTex.wrapS = faceTex.wrapT = THREE.ClampToEdgeWrapping;
  const face = new THREE.Mesh(new THREE.CircleGeometry(31, 72), new THREE.MeshStandardMaterial({ map: faceTex, color: 0xd0d6ec, roughness: 0.75, metalness: 0.05 }));
  face.rotation.x = -Math.PI / 2;
  face.receiveShadow = true;
  kit.solid(face);
  // A raised brass bezel around the face, then worn flagstones out to the parapet
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(31.2, 0.32, 6, 120).rotateX(Math.PI / 2).scale(1, 0.55, 1), brassMat);
  bezel.position.y = 0.06;
  kit.add(bezel);
  const outer = new THREE.Mesh(new THREE.RingGeometry(31, 90, 72), new THREE.MeshStandardMaterial({ map: stone(18, 18), color: 0x60647a, roughness: 0.95 }));
  outer.rotation.x = -Math.PI / 2;
  outer.receiveShadow = true;
  kit.add(outer);
  boundary(kit);

  // ---- The two hands of the face, lying flat: they creep forward, and run backwards when he is roused
  const hands = new THREE.Group();
  const hourHand = new THREE.Mesh(clockHandGeo(12.5, 0.7, 2.3, 2.6), brassMat);
  const minHand = new THREE.Mesh(clockHandGeo(19.5, 0.42, 1.7, 3.6), brassMat);
  hourHand.position.y = 0.03; minHand.position.y = 0.18;
  const hub = new THREE.Mesh(mergeGeometries([
    new THREE.CylinderGeometry(1.5, 1.7, 0.22, 20).translate(0, 0.11, 0),
    new THREE.CylinderGeometry(0.8, 0.9, 0.3, 16).translate(0, 0.37, 0),
    new THREE.SphereGeometry(0.4, 10, 6).translate(0, 0.55, 0),
  ].map(nonIndexed)), darkBrass);
  hands.add(hourHand, minHand, hub);
  hourHand.castShadow = minHand.castShadow = true;
  hourHand.receiveShadow = minHand.receiveShadow = true;
  kit.add(hands);
  // A cold glow in the centre: his sigil, the hourglass
  const sigilTex = canvasTex(128, (g, size) => {
    const c = size / 2; g.clearRect(0, 0, size, size); g.strokeStyle = '#fff'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(c - 30, c - 44); g.lineTo(c + 30, c - 44); g.lineTo(c - 30, c + 44); g.lineTo(c + 30, c + 44); g.closePath(); g.stroke();
    g.beginPath(); g.arc(c, c, 58, 0, TAU); g.stroke();
  });
  sigilTex.wrapS = sigilTex.wrapT = THREE.ClampToEdgeWrapping;
  const sigilMat = new THREE.MeshBasicMaterial(additive(0x7ae8ff, 0.22, { map: sigilTex }));
  const sigil = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), sigilMat);
  sigil.rotation.x = -Math.PI / 2;
  sigil.position.y = 0.2;
  kit.add(sigil);

  // ---- The arcade: twelve stone piers on a ring, a lintel running round their tops, pinnacles above
  const R = 33, H = 10;
  const pierGeo = mergeGeometries([
    new THREE.BoxGeometry(2.8, 0.7, 2.8).translate(0, 0.35, 0),
    new THREE.BoxGeometry(2.3, 0.4, 2.3).translate(0, 0.9, 0),
    new THREE.BoxGeometry(1.7, H - 1.7, 1.7).translate(0, 1.1 + (H - 1.7) / 2, 0),
    new THREE.BoxGeometry(2.3, 0.45, 2.3).translate(0, H - 0.4, 0),
    new THREE.ConeGeometry(0.75, 3, 4).rotateY(Math.PI / 4).translate(0, H + 1.2 + 1.5, 0),
  ].map(nonIndexed));
  pierGeo.computeVertexNormals();
  const pierSpots = [], lintelSpots = [], cogs = [], bells = [];
  const chord = 2 * R * Math.sin(Math.PI / 12);
  const cogGeo = gearGeo(1.35, 12, 0.3).rotateX(Math.PI / 2); // axis along z: the face looks where the mesh looks
  const bellGeo = (() => {
    const pts = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(0.9 + 0.9 * t * t + (t > 0.85 ? 0.35 : 0), 2.6 * (1 - t))); }
    const g = new THREE.LatheGeometry(pts, 14);
    g.computeVertexNormals();
    return g;
  })();
  const bellMat = new THREE.MeshStandardMaterial({ color: 0x5a6a50, roughness: 0.5, metalness: 0.65, side: THREE.DoubleSide, emissive: 0x0a1008 });
  const yokeMat = new THREE.MeshStandardMaterial({ color: 0x2a2226, roughness: 0.9 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + TAU / 24; // between the numerals, none on the spawn line behind the camera
    pierSpots.push({ x: Math.cos(a) * R, z: Math.sin(a) * R, ry: -a });
    const b = a + TAU / 24; // the bay to its right
    lintelSpots.push({ x: Math.cos(b) * R * Math.cos(Math.PI / 12), y: H + 0.6, z: Math.sin(b) * R * Math.cos(Math.PI / 12), ry: -b - Math.PI / 2 });
    const cog = new THREE.Mesh(cogGeo, i % 3 ? darkBrass : brassMat);
    cog.position.set(Math.cos(a) * (R - 1.1), 6.2, Math.sin(a) * (R - 1.1));
    cog.lookAt(0, 6.2, 0);
    cog.castShadow = true;
    kit.add(cog);
    cogs.push({ m: cog, dir: i % 2 ? 1 : -1 });
    if (i % 2 === 0) { // a bell in every other bay, caught mid-swing
      const pivot = new THREE.Group();
      const br = R * Math.cos(Math.PI / 12);
      pivot.position.set(Math.cos(b) * br, H, Math.sin(b) * br);
      pivot.rotation.y = -b - Math.PI / 2;
      const swing = new THREE.Group();
      const bell = new THREE.Mesh(bellGeo, bellMat);
      bell.scale.setScalar(0.72);
      bell.position.y = -3.4;
      const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 2.4), yokeMat);
      yoke.position.y = -1.3;
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.4, 0.16), yokeMat);
      strap.position.y = -0.6;
      swing.add(bell, yoke, strap);
      const tilt = (rand() < 0.5 ? -1 : 1) * (0.35 + rand() * 0.25); // caught mid-swing, across the bay
      swing.rotation.z = tilt;
      pivot.add(swing);
      bell.castShadow = true;
      kit.add(pivot);
      bells.push({ swing, tilt, seed: i });
    }
  }
  scatter(kit, pierGeo, stoneMat, pierSpots);
  scatter(kit, mergeGeometries([
    new THREE.BoxGeometry(chord + 1.6, 1.2, 1.9).toNonIndexed(),
    new THREE.BoxGeometry(chord + 1.9, 0.3, 2.2).translate(0, 0.72, 0).toNonIndexed(),
  ]), stoneMat, lintelSpots);

  // ---- Fallen bells at the edge: cover (r >= 25)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.5;
    const x = Math.cos(a) * 26.5, z = Math.sin(a) * 26.5;
    const bell = new THREE.Mesh(bellGeo, bellMat);
    bell.position.set(x, 1.6, z);
    bell.rotation.set(Math.PI / 2 - 0.25, rand() * TAU, 0, 'YXZ');
    bell.castShadow = bell.receiveShadow = true;
    kit.add(bell);
    trunkCollider(kit, x, z, 1.9, 3.2);
  }

  // ---- A broken parapet beyond: crenellated wall pieces round the tower top, some fallen away
  const parapetGeo = mergeGeometries([
    new THREE.BoxGeometry(7.5, 2.2, 1.3).translate(0, 1.1, 0),
    ...[-2.7, -0.9, 0.9, 2.7].map(x => new THREE.BoxGeometry(1.1, 1.0, 1.3).translate(x, 2.7, 0)),
  ].map(nonIndexed));
  parapetGeo.computeVertexNormals();
  const parapet = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    if (Math.abs(Math.sin(a) - 1) < 0.06 || rand() < 0.2) continue; // a gap behind the camera, and the fallen
    parapet.push({ x: Math.cos(a) * 43, z: Math.sin(a) * 43, ry: -a - Math.PI / 2, sy: rand() < 0.25 ? 0.5 + rand() * 0.3 : 1 });
  }
  scatter(kit, parapetGeo, stoneMat, parapet);

  // ---- The clock tower beyond, broken open, its great face glowing and stopped
  const tower = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(12, 36, 10), stoneMat); shaft.position.y = 18;
  tower.add(shaft);
  for (const [bx, bz] of [[-6, 5], [6, 5], [-6, -5], [6, -5]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(2.4, 30, 2.4), stoneMat); b.position.set(bx, 15, bz); tower.add(b); }
  const crown = [[-5, 38.5, 3], [-1.5, 37.5, 1], [2.5, 39.5, 5], [5, 37.8, 1.6]]; // a jagged broken top
  for (const [cx, cy, hgt] of crown) { const c = new THREE.Mesh(new THREE.BoxGeometry(2.4, hgt, 9), stoneMat); c.position.set(cx, cy - 2 + hgt / 2, 0); tower.add(c); }
  const spire = new THREE.Mesh(new THREE.ConeGeometry(5, 9, 4).rotateY(Math.PI / 4), new THREE.MeshStandardMaterial({ color: 0x1c1e28, roughness: 0.9 }));
  spire.position.set(-3, 40.5, -1); spire.rotation.z = 0.5; // the spire, fallen against what is left
  tower.add(spire);
  const dialMat = new THREE.MeshBasicMaterial({ color: 0x8adcf0, transparent: true, opacity: 0.55 });
  const dial = new THREE.Mesh(new THREE.CircleGeometry(4.6, 32), dialMat); dial.position.set(0, 26, 5.05);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(4.7, 0.35, 6, 32), brassMat); rim.position.set(0, 26, 5.1);
  const th1 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.2, 0.1).translate(0, 1.5, 0), darkBrass); th1.position.set(0, 26, 5.2); th1.rotation.z = -0.5;
  const th2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.2, 0.1).translate(0, 2, 0), darkBrass); th2.position.set(0, 26, 5.25); th2.rotation.z = 2.2;
  const opening = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(lancet(0, 0, 3.2, 2))), new THREE.MeshBasicMaterial({ color: 0x0a0e18 }));
  opening.position.set(0, 31, 5.04);
  const bigBell = new THREE.Mesh(bellGeo, bellMat); bigBell.scale.setScalar(0.9); bigBell.position.set(0, 31.6, 5.9);
  tower.add(dial, rim, th1, th2, opening, bigBell);
  tower.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  tower.position.set(0, 0, -60);
  kit.add(tower);
  const towerGlow = new THREE.PointLight(0x7ae8ff, 40, 30, 2);
  towerGlow.position.set(0, 26, -52);
  kit.add(towerGlow);

  // ---- Great brass gears hanging in the sky, meshing in pairs and turning, faces to the court
  const skyMat = new THREE.MeshStandardMaterial({ color: 0xb08a40, roughness: 0.45, metalness: 0.5, emissive: 0x4a3414, fog: false });
  const skyCogs = [];
  const clusters = [[-0.9, 70, 34], [0.55, 74, 40], [2.1, 68, 30], [3.8, 76, 44]];
  for (const [ang, dist, y] of clusters) {
    const r1 = 5 + rand() * 3, r2 = 2.6 + rand() * 1.6;
    const c = new THREE.Vector3(Math.sin(ang) * dist, y, -Math.cos(ang) * dist);
    const side = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)); // across the line of sight
    const up = new THREE.Vector3(0, 1, 0);
    const lean = rand() * TAU;
    const off = side.clone().multiplyScalar(Math.cos(lean)).addScaledVector(up, Math.sin(lean)).multiplyScalar((r1 + r2) * 1.02);
    [[r1, c, 1], [r2, c.clone().add(off), -r1 / r2]].forEach(([r, p, k]) => {
      const m = new THREE.Mesh(gearGeo(r, Math.round(r * 3.2), 0.6).rotateX(Math.PI / 2), skyMat);
      m.position.copy(p);
      m.lookAt(0, p.y * 0.4, 0);
      kit.add(m);
      skyCogs.push({ m, sp: 0.06 * k });
    });
  }

  // ---- Motes of time: pale sand hanging in the air, drifting up
  const motes = drifters(kit, { count: 320, color: 0x9ae8ff, size: 0.06, rise: 0.12, sway: 0.25, height: 14, spread: 64, opacity: 0.6 });
  const sand = drifters(kit, { count: 120, color: 0xe8d8a8, size: 0.05, rise: -0.35, sway: 0.1, height: 16, spread: 50, opacity: 0.5 });

  let rage = 0, handA = 0;
  const fogCalm = new THREE.Color(0x141a2c), fogRage = new THREE.Color(0x0e2430);
  function update(dt, time, enraged) {
    rage = THREE.MathUtils.damp(rage, enraged ? 1 : 0, 0.9, dt);
    // Time runs forward, slowly; in his second phase it runs backwards, fast
    handA += dt * (0.02 - rage * 0.14);
    minHand.rotation.y = handA * 12;
    hourHand.rotation.y = handA;
    for (const c of cogs) c.m.rotateZ(dt * c.dir * (0.25 - rage * 0.7));
    for (const c of skyCogs) c.m.rotateZ(dt * c.sp * (1 - rage * 3));
    // The bells hang frozen mid-swing; when time runs backwards they begin to sway
    for (const b of bells) b.swing.rotation.z = b.tilt * (1 - rage) + rage * 0.45 * Math.sin(time * 1.6 + b.seed);
    sigilMat.opacity = 0.16 + 0.08 * Math.sin(time * 1.4) + rage * 0.2;
    dialMat.opacity = 0.45 + 0.1 * Math.sin(time * 0.8) + rage * 0.3;
    towerGlow.intensity = 40 + rage * 50;
    motes.update(dt, time, 1 - rage * 2.2); // rage: the motes fall back down
    sand.update(dt, time, 1 + rage);
    hemi.intensity = 1.3 - rage * 0.2;
    moon.intensity = 2.6 * (1 - rage * 0.25);
    const scene = kit.group.parent;
    if (scene?.fog) { scene.fog.color.copy(fogCalm).lerp(fogRage, rage); scene.fog.density = 0.013 + rage * 0.005; }
  }
  return { update };
}

// Noctael's arena: the last floor of a dead kingdom, adrift in the void under the black hole that ate its sky.
// A star-chart disc with nothing beyond its rim, broken monoliths as cover, and rubble slowly falling inward.
function buildStarless(kit, renderer) {
  const rand = mulberry(777);
  kit.atmosphere({ fog: 0x0c0a1e, density: 0.006, sky: 0, env: 0.45, bg: 0x03030a });
  const hemi = kit.add(new THREE.HemisphereLight(0xa8b0e8, 0x14142a, 1.25));
  const moon = moonLight(kit, 0xd0d4ff, 2.2, [10, 38, -30]);
  const stoneMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [2, 2]), color: 0x5a5478, roughness: 0.92, flatShading: true });
  const obsidian = new THREE.MeshStandardMaterial({ color: 0x15121f, roughness: 0.35, metalness: 0.55, flatShading: true });

  // ---- The floor: a star chart cut into dark stone
  const chart = canvasTex(1024, (g, size) => {
    const c = size / 2, r = mulberry(31);
    g.fillStyle = '#1c1a30'; g.fillRect(0, 0, size, size);
    for (let i = 0; i < 5000; i++) { const v = 22 + Math.floor(r() * 24); g.fillStyle = `rgba(${v},${v - 2},${v + 16},0.7)`; g.fillRect(r() * size, r() * size, 3, 3); }
    g.strokeStyle = '#0a0914'; g.lineWidth = 2;
    for (const rr of [120, 210, 300, 390, 480]) { g.beginPath(); g.arc(c, c, rr, 0, TAU); g.stroke(); }
    for (let i = 0; i < 40; i++) { const a = (i / 40) * TAU; g.beginPath(); g.moveTo(c + Math.cos(a) * 120, c + Math.sin(a) * 120); g.lineTo(c + Math.cos(a) * 500, c + Math.sin(a) * 500); g.stroke(); }
    g.strokeStyle = '#7a62d0'; g.lineWidth = 3;
    for (const rr of [496, 470]) { g.beginPath(); g.arc(c, c, rr, 0, TAU); g.stroke(); }
    // Constellations, their stars long dead
    for (let k = 0; k < 14; k++) {
      const a = r() * TAU, d = 150 + r() * 290; let x = c + Math.cos(a) * d, y = c + Math.sin(a) * d;
      g.strokeStyle = 'rgba(160,130,255,.55)'; g.fillStyle = '#d8ccff'; g.lineWidth = 1.5;
      for (let i = 0; i < 5; i++) {
        const nx = x + (r() - 0.5) * 80, ny = y + (r() - 0.5) * 80;
        g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        g.fillRect(x - 2, y - 2, 5, 5); x = nx; y = ny;
      }
      g.fillRect(x - 2, y - 2, 5, 5);
    }
  });
  chart.wrapS = chart.wrapT = THREE.ClampToEdgeWrapping;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(32, 72), new THREE.MeshStandardMaterial({ map: chart, color: 0xffffff, roughness: 0.62, metalness: 0.1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  kit.solid(floor);
  boundary(kit);
  // The floor's broken underside and a burning rim where it ends
  const under = new THREE.Mesh(new THREE.ConeGeometry(32, 22, 28, 3, true).rotateX(Math.PI), obsidian);
  under.position.y = -11.1;
  kit.add(under);
  const rimMat = additive(0xa070ff, 0.75);
  const rim = new THREE.Mesh(new THREE.RingGeometry(31.7, 32.15, 96).rotateX(-Math.PI / 2), rimMat);
  rim.position.y = 0.04;
  kit.add(rim);
  const sigilMat = additive(0xa070ff, 0.2);
  const sigil = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.65, 48).rotateX(-Math.PI / 2), sigilMat);
  sigil.position.y = 0.05;
  kit.add(sigil);

  // ---- Broken monoliths at the rim, as cover
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.35, R = 26 + rand() * 2.4, h = 5 + rand() * 5;
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.2, h, 1.5, 1, 3, 1).translate(0, h / 2, 0), i % 2 ? obsidian : stoneMat);
    const p = m.geometry.attributes.position;
    for (let v = 0; v < p.count; v++) if (p.getY(v) > h * 0.9) p.setY(v, p.getY(v) - rand() * 1.6);
    m.geometry.computeVertexNormals();
    m.position.set(Math.cos(a) * R, -0.2, Math.sin(a) * R);
    m.rotation.set((rand() - 0.5) * 0.14, -a, (rand() - 0.5) * 0.14);
    m.castShadow = m.receiveShadow = true;
    kit.add(m);
    trunkCollider(kit, m.position.x, m.position.z, 1.35, h);
  }

  // ---- The thing in the sky: a black hole with a blazing tilted disc
  const hole = new THREE.Group();
  hole.position.set(0, 34, -112);
  const core = new THREE.Mesh(new THREE.SphereGeometry(21, 36, 24), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }));
  const photon = new THREE.Mesh(new THREE.TorusGeometry(21.6, 0.42, 8, 96), new THREE.MeshBasicMaterial({ color: 0xf6f0ff, fog: false }));
  const discTex = canvasTex(512, (g, size) => {
    const c = size / 2, r = mulberry(5);
    g.clearRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
      const rr = 92 + Math.pow(r(), 1.6) * 160, a0 = r() * TAU, len = 0.2 + r() * 0.9, t = 1 - (rr - 92) / 160;
      g.strokeStyle = `rgba(${150 + t * 105},${90 + t * 150},255,${0.08 + t * 0.34})`; g.lineWidth = 1 + r() * 3;
      g.beginPath(); g.arc(c, c, rr, a0, a0 + len); g.stroke();
    }
  });
  discTex.wrapS = discTex.wrapT = THREE.ClampToEdgeWrapping;
  const discMat = new THREE.MeshBasicMaterial({ map: discTex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(112, 112), discMat);
  const discSpin = new THREE.Group();
  discSpin.add(disc);
  discSpin.rotation.x = Math.PI / 2 - 0.3;
  discSpin.rotation.y = 0.16;
  // The light bent over the top of the hole
  const halo = new THREE.Mesh(new THREE.RingGeometry(21.8, 27, 72), new THREE.MeshBasicMaterial({ color: 0x7a4ae0, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  hole.add(halo, discSpin, core, photon);
  kit.add(hole);

  // ---- A thin field of stars that have not been eaten yet
  const starGeo = new THREE.BufferGeometry(), sp = [];
  for (let i = 0; i < 1400; i++) {
    const a = rand() * TAU, e = Math.asin(rand() * 2 - 1), R = 230;
    sp.push(Math.cos(a) * Math.cos(e) * R, Math.sin(e) * R, Math.sin(a) * Math.cos(e) * R);
  }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  kit.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xd8d0ff, size: 0.9, fog: false, transparent: true, opacity: 0.85 })));

  // ---- Rubble of the kingdom, adrift and spiralling slowly toward the hole
  const rocks = [];
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < 34; i++) {
    const m = new THREE.Mesh(rockGeo, i % 3 ? stoneMat : obsidian), a = rand() * TAU, R = 42 + rand() * 60, s = 0.6 + rand() * 3.4;
    m.scale.set(s, s * (0.6 + rand() * 0.6), s);
    m.rotation.set(rand() * TAU, rand() * TAU, 0);
    kit.add(m);
    rocks.push({ m, a, R, y: -8 + rand() * 34, sp: (0.012 + rand() * 0.02) * (rand() < 0.5 ? 1 : -1), rx: (rand() - 0.5) * 0.4, ry: (rand() - 0.5) * 0.4 });
  }
  const motes = drifters(kit, { count: 260, color: 0xc8a8ff, size: 0.06, rise: 0.16, sway: 0.28, height: 15, spread: 60, opacity: 0.6 });

  let rage = 0;
  const fogCalm = new THREE.Color(0x0c0a1e), fogRage = new THREE.Color(0x1a0a34);
  function update(dt, time, enraged) {
    rage = THREE.MathUtils.damp(rage, enraged ? 1 : 0, 0.8, dt);
    disc.rotation.z -= dt * (0.05 + rage * 0.2);
    // Enraged, the hole swells and the sky falls toward you
    hole.scale.setScalar(1 + rage * 0.42);
    hole.position.y = 34 + rage * 5;
    discMat.opacity = 0.85 + 0.1 * Math.sin(time * 1.1) + rage * 0.05;
    for (const r of rocks) {
      r.a += r.sp * dt * (1 + rage * 3.5);
      r.m.position.set(Math.cos(r.a) * r.R, r.y + Math.sin(time * 0.3 + r.a) * 1.2, Math.sin(r.a) * r.R);
      r.m.rotation.x += r.rx * dt; r.m.rotation.y += r.ry * dt;
    }
    rimMat.opacity = 0.55 + 0.2 * Math.sin(time * 1.6) + rage * 0.2;
    sigilMat.opacity = 0.18 + 0.08 * Math.sin(time * 1.3) + rage * 0.3;
    motes.update(dt, time, 1 + rage * 2);
    hemi.intensity = 1.25 + rage * 0.1;
    moon.intensity = 2.2 * (1 - rage * 0.2);
    const scene = kit.group.parent;
    if (scene?.fog) { scene.fog.color.copy(fogCalm).lerp(fogRage, rage); scene.fog.density = 0.006 + rage * 0.003; }
  }
  update(0, 0, false);
  return { update };
}
