import * as THREE from 'three';

const ARENA_RADIUS = 30;

function loadStone(renderer, repeat) {
  const tex = new THREE.TextureLoader().load('assets/teal-stone.webp');
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

export function buildArena(scene, world, renderer) {
  // Lights
  scene.add(new THREE.HemisphereLight(0x7a6cff, 0x1f5a4a, 0.9));
  const moon = new THREE.DirectionalLight(0xc8d4ff, 2.0);
  moon.position.set(-20, 35, 15);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = -34;
  sc.right = 34;
  sc.top = 34;
  sc.bottom = -34;
  sc.near = 1;
  sc.far = 90;
  moon.shadow.bias = -0.0005;
  scene.add(moon);

  // Floor
  const floorMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [12, 12]), roughness: 0.6, color: 0xc8f0e8 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_RADIUS + 2, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  floor.updateMatrixWorld(true);
  world.addStaticMesh(floor);

  // Outer ruined wall
  const wallMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [16, 2]), roughness: 0.95, color: 0x8a90c0, side: THREE.DoubleSide });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, 6, 48, 1, true), wallMat);
  wall.position.y = 3;
  wall.receiveShadow = true;
  scene.add(wall);
  wall.updateMatrixWorld(true);
  world.addStaticMesh(wall);

  // Broken pillars
  const pillarMat = new THREE.MeshStandardMaterial({ map: loadStone(renderer, [2, 3]), roughness: 0.9, color: 0x9aa0d0 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const h = 4 + ((i * 37) % 7);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, h, 12), pillarMat);
    pillar.position.set(Math.cos(a) * 26, h / 2, Math.sin(a) * 26);
    pillar.rotation.z = (i % 3 === 0) ? 0.05 : 0;
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    scene.add(pillar);
    pillar.updateMatrixWorld(true);
    world.addStaticMesh(pillar);
  }

  // Torches
  const torches = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 12;
    const x = Math.cos(a) * 28.5;
    const z = Math.sin(a) * 28.5;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 3.2, 8), new THREE.MeshStandardMaterial({ color: 0x1a1512, metalness: 0.6, roughness: 0.5 }));
    post.position.set(x, 1.6, z);
    scene.add(post);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), flameMat);
    flame.position.set(x, 3.4, z);
    scene.add(flame);
    const light = new THREE.PointLight(0x6ab8ff, 30, 22, 1.8);
    light.position.set(x * 0.95, 3.6, z * 0.95);
    scene.add(light);
    torches.push({ flame, light, seed: i * 1.7 });
  }

  // Embers
  const emberCount = 400;
  const emberPos = new Float32Array(emberCount * 3);
  for (let i = 0; i < emberCount; i++) {
    emberPos[i * 3] = (Math.random() - 0.5) * 60;
    emberPos[i * 3 + 1] = Math.random() * 18;
    emberPos[i * 3 + 2] = (Math.random() - 0.5) * 60;
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberMat = new THREE.PointsMaterial({ color: 0xcfe0ff, size: 0.15, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
  const embers = new THREE.Points(emberGeo, emberMat);
  scene.add(embers);

  function update(dt, time, enraged) {
    for (const t of torches) {
      const f = 0.8 + Math.sin(time * 9 + t.seed) * 0.1 + Math.sin(time * 23 + t.seed * 3) * 0.1;
      t.light.intensity = 30 * f;
      t.flame.scale.setScalar(f);
    }
    emberMat.color.setHex(enraged ? 0xb070ff : 0xcfe0ff);
    const arr = emberGeo.attributes.position.array;
    for (let i = 0; i < emberCount; i++) {
      arr[i * 3 + 1] += dt * (0.6 + (i % 5) * 0.2) * (enraged ? 2 : 1);
      arr[i * 3] += Math.sin(time + i) * dt * 0.3;
      if (arr[i * 3 + 1] > 18) {
        arr[i * 3 + 1] = 0;
      }
    }
    emberGeo.attributes.position.needsUpdate = true;
  }

  return { update, radius: ARENA_RADIUS };
}
