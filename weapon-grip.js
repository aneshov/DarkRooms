import * as THREE from 'three';

// Props are fitted bottom-up, but a curved/asymmetric prop's bounding-box centre
// is not its handle. Centre a cross-section of the actual shaft on the grip.
function seatHandle(weapon, height) {
  weapon.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(weapon);
  const band = bounds.getSize(new THREE.Vector3()).y * 0.02;
  const section = new THREE.Box3();
  const inverse = weapon.matrixWorld.clone().invert();
  const point = new THREE.Vector3();
  weapon.traverse(mesh => {
    if (!mesh.isMesh) return;
    const toWeapon = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(toWeapon);
      if (Math.abs(point.y - height) <= band) section.expandByPoint(point);
    }
  });
  const centre = section.isEmpty() ? new THREE.Vector3() : section.getCenter(new THREE.Vector3());
  centre.y = height;
  weapon.position.sub(centre);
  return centre;
}

function palmFrame(model, hand) {
  const points = [];
  const vertices = [];
  let skin = null;
  model.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const index = mesh.skeleton.bones.indexOf(hand);
    const a = mesh.geometry.attributes;
    if (index < 0 || !a.skinIndex || !a.skinWeight) return;
    const toHand = new THREE.Matrix4().multiplyMatrices(mesh.skeleton.boneInverses[index], mesh.bindMatrix);
    for (let i = 0; i < a.position.count; i++) {
      let weight = 0;
      for (let j = 0; j < 4; j++) {
        if (a.skinIndex.getComponent(i, j) === index) weight += a.skinWeight.getComponent(i, j);
      }
      if (weight < 0.6) continue;
      const point = new THREE.Vector3().fromBufferAttribute(a.position, i).applyMatrix4(toHand);
      points.push(point);
      vertices.push({ mesh, index: i, point, toHand });
      skin ??= mesh;
    }
  });
  if (!skin || points.length < 8) return null;

  const centre = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / points.length);
  // The wrist is the bone origin; +centre points along the fingers. A handle
  // crosses the palm, perpendicular to this direction, rather than along the arm.
  const fingers = centre.clone().normalize();
  const u = new THREE.Vector3(1, 0, 0).addScaledVector(fingers, -fingers.x).normalize();
  const v = new THREE.Vector3().crossVectors(fingers, u).normalize();
  let xx = 0, xy = 0, yy = 0;
  for (const p of points) {
    const d = p.clone().sub(centre);
    const x = d.dot(u), y = d.dot(v);
    xx += x * x; xy += x * y; yy += y * y;
  }
  // Smallest transverse variance is the palm normal; the other axis runs
  // across the knuckles, from the little-finger side toward the thumb.
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy) + Math.PI / 2;
  const normal = u.multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle)).normalize();
  const shaft = new THREE.Vector3().crossVectors(fingers, normal).normalize();
  return { skin, centre, fingers, shaft, normal, vertices };
}

// These low-poly skins have rigid open hands and no finger joints. Bend only
// the distal hand vertices around the handle once, preserving UVs and weights.
function closeFingers({ centre, fingers, normal, vertices }) {
  const tip = Math.max(...vertices.map(v => v.point.dot(fingers)));
  const knuckles = tip * 0.46;
  const radius = (tip - knuckles) / 2.65;
  const depth = centre.dot(normal);
  const geometries = new Map();
  for (const { mesh, index, point, toHand } of vertices) {
    const distance = point.dot(fingers) - knuckles;
    if (distance <= 0) continue;
    if (!geometries.has(mesh)) {
      mesh.geometry = mesh.geometry.clone(); // never change the cached skin/previews
      geometries.set(mesh, mesh.geometry);
    }
    const theta = Math.min(2.65, distance / radius);
    const fingerDepth = point.dot(normal) - depth;
    const bent = point.clone()
      .addScaledVector(fingers, radius * Math.sin(theta) - distance - fingerDepth * Math.sin(theta))
      .addScaledVector(normal, radius * (1 - Math.cos(theta)) + fingerDepth * (Math.cos(theta) - 1));
    const inverse = toHand.clone().invert();
    bent.applyMatrix4(inverse);
    mesh.geometry.attributes.position.setXYZ(index, bent.x, bent.y, bent.z);
    const normals = mesh.geometry.attributes.normal;
    if (normals) {
      const n = new THREE.Vector3().fromBufferAttribute(normals, index).transformDirection(toHand);
      const along = n.dot(fingers), out = n.dot(normal);
      n.addScaledVector(fingers, along * (Math.cos(theta) - 1) - out * Math.sin(theta))
        .addScaledVector(normal, along * Math.sin(theta) + out * (Math.cos(theta) - 1))
        .transformDirection(inverse);
      normals.setXYZ(index, n.x, n.y, n.z);
      normals.needsUpdate = true;
    }
  }
  for (const [mesh, geometry] of geometries) {
    geometry.attributes.position.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    mesh.boundingBox = null;
    mesh.boundingSphere = null;
  }
  centre.addScaledVector(fingers, knuckles - centre.dot(fingers))
    .addScaledVector(normal, radius * 0.72);
}

// Use the same transform as GPU skinning. Parenting directly to the imported
// wrist bone misses the mesh/bind transforms and can put the prop inside the hip.
export function attachWeapon(model, pivot, { grip, clips = [], stance = 'Idle', aim = [0, -0.35, 1] } = {}) {
  const weapon = pivot.children[0];
  if (!weapon) return null;
  const handle = seatHandle(weapon, grip);
  if (!clips.length) return null;
  let hand = null;
  model.traverse(o => {
    if (!hand && o.isBone && /(right.?hand|hand.?r|r.?hand)$/i.test(o.name)) hand = o;
  });
  if (!hand) return null;
  const frame = palmFrame(model, hand);
  if (!frame) return null;
  const { skin, centre, shaft, normal } = frame;
  const chain = new THREE.Matrix4();
  const handChain = () => chain.copy(skin.matrixWorld).multiply(skin.bindMatrixInverse).multiply(hand.matrixWorld);

  const clip = clips.find(c => c.name === stance) || clips.find(c => c.name === 'Idle');
  const poser = clip ? new THREE.AnimationMixer(model) : null;
  if (poser) {
    poser.clipAction(clip).play();
    poser.setTime(Math.min(0.25, clip.duration * 0.1));
  }
  model.updateWorldMatrix(true, true);
  // SkinnedMesh refreshes its bind inverse in updateMatrixWorld, not in
  // updateWorldMatrix. This also makes attachment before the first render safe.
  model.updateMatrixWorld(true);
  handChain();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  chain.decompose(new THREE.Vector3(), rotation, scale);
  const desired = new THREE.Vector3(...aim).transformDirection(model.matrixWorld);
  if (shaft.clone().applyQuaternion(rotation).dot(desired) < 0) shaft.negate();
  // Turn the wrist together with the fist, rather than rotating a weapon through
  // an unchanged hand. Limit the adjustment to a comfortable 45-degree bend.
  const wrist = new THREE.Quaternion().setFromUnitVectors(
    shaft, desired.clone().applyQuaternion(rotation.clone().invert()).normalize());
  const wristAngle = new THREE.Quaternion().angleTo(wrist);
  if (wristAngle > Math.PI / 4) wrist.copy(new THREE.Quaternion().slerp(wrist, (Math.PI / 4) / wristAngle));
  const right = new THREE.Vector3(1, 0, 0).transformDirection(model.matrixWorld);
  if (normal.clone().applyQuaternion(rotation).dot(right) < 0) normal.negate();
  closeFingers(frame);
  const across = new THREE.Vector3().crossVectors(shaft, normal).normalize();
  normal.crossVectors(across, shaft).normalize();
  const orientation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, shaft, normal));
  const size = 1 / (scale.x || 1);
  const local = new THREE.Matrix4().compose(centre, orientation, new THREE.Vector3(size, size, size));
  if (poser) {
    poser.stopAllAction();
    poser.uncacheRoot(model);
    model.updateWorldMatrix(true, true);
    model.updateMatrixWorld(true);
  }
  const q = new THREE.Quaternion();
  for (const animation of clips) {
    for (const track of animation.tracks) {
      if (track.name !== `${hand.name}.quaternion`) continue;
      for (let i = 0; i < track.values.length; i += 4) {
        q.fromArray(track.values, i).multiply(wrist).normalize().toArray(track.values, i);
      }
    }
  }
  hand.quaternion.multiply(wrist);

  model.add(pivot);
  pivot.name = 'WeaponGrip';
  pivot.matrixAutoUpdate = false;
  pivot.updateMatrixWorld = function () {
    hand.updateWorldMatrix(true, false);
    skin.updateWorldMatrix(true, false);
    this.matrixWorld.copy(handChain()).multiply(local);
    this.matrix.copy(model.matrixWorld).invert().multiply(this.matrixWorld);
    this.matrixWorldNeedsUpdate = false;
    for (const child of this.children) child.updateMatrixWorld(true);
  };
  return { hand, skin, local, handle, centre, shaft };
}
