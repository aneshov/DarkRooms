import * as THREE from 'three';

// Empty-handed locomotion twists the wrist through a carried greatsword. Keep
// the weapon arm in its ready pose; hips/spine/legs still supply the gait and bob.
export function holdWeaponStance(clips, stance) {
  const ready = clips.find(c => c.name === stance);
  if (!ready) return;
  const arm = ready.tracks.filter(t => /right(?:shoulder|arm|forearm|hand)\.quaternion$/i.test(t.name));
  const time = Math.min(0.25, ready.duration * 0.1);
  for (const clip of clips) {
    if (!['Idle', 'Walk', 'Run'].includes(clip.name)) continue;
    for (const track of arm) {
      const value = Array.from(track.createInterpolant().evaluate(time));
      const held = new THREE.QuaternionKeyframeTrack(track.name, [0, clip.duration], [...value, ...value]);
      const index = clip.tracks.findIndex(t => t.name === track.name);
      if (index >= 0) clip.tracks[index] = held;
      else clip.tracks.push(held);
    }
  }
}

// The borrowed animation rigs were authored holding their own sword, modelled into their skinned
// mesh and bound to the right hand. Retargeting copies each source bone's world rotation (relative
// to rest) onto the matching target bone, so a direction fixed in the source hand maps to one fixed
// direction in the target hand on every frame of every clip. Measure that sword once and return its
// length axis (pommel to tip) and blade-width axis in the target hand's local frame. A prop seated
// along them then swings exactly where the source animation was authored to swing.
// `srcClip` / `tgtClip` are the same motion before and after retargeting (any frame works).
export function sourceWeaponFrame(srcScene, tgtScene, srcClip, tgtClip) {
  const findHand = root => {
    let hand = null;
    root.traverse(o => { if (!hand && o.isBone && /(right.?hand|hand.?r|r.?hand)$/i.test(o.name)) hand = o; });
    return hand;
  };
  const srcHand = findHand(srcScene), tgtHand = findHand(tgtScene);
  if (!srcHand || !tgtHand || !srcClip || !tgtClip) return null;
  let skin = null;
  srcScene.traverse(o => { if (!skin && o.isSkinnedMesh && o.skeleton.bones.includes(srcHand)) skin = o; });
  if (!skin) return null;
  srcScene.updateMatrixWorld(true);
  const bone = skin.skeleton.bones.indexOf(srcHand);
  const toHand = new THREE.Matrix4().multiplyMatrices(skin.skeleton.boneInverses[bone], skin.bindMatrix);
  const a = skin.geometry.attributes;
  if (!a.skinIndex || !a.skinWeight) return null;
  const points = [];
  for (let i = 0; i < a.position.count; i++) {
    let weight = 0;
    for (let j = 0; j < 4; j++) if (a.skinIndex.getComponent(i, j) === bone) weight += a.skinWeight.getComponent(i, j);
    if (weight > 0.5) points.push(new THREE.Vector3().fromBufferAttribute(a.position, i).applyMatrix4(toHand));
  }
  if (points.length < 50) return null;
  const length = principalAxes(points);
  // A sword dwarfs the hand holding it; without one the longest axis is just the hand
  const proj = points.map(p => p.clone().sub(length.centre).dot(length.major));
  const lo = Math.min(...proj), hi = Math.max(...proj);
  const ends = [length.centre.clone().addScaledVector(length.major, lo), length.centre.clone().addScaledVector(length.major, hi)];
  // Point the axis at the tip: the end farther from the wrist (the bone's origin)
  if (ends[0].length() > ends[1].length()) length.major.negate();
  const span = hi - lo;
  // Blade width from the far half only, so the fist and cross-guard don't skew it
  const blade = points.filter(p => p.clone().sub(length.centre).dot(length.major) > 0);
  // Across the blade = the widest spread once the length is taken out
  const width = (blade.length >= 20 ? principalAxes(blade) : length).middle.clone();
  width.addScaledVector(length.major, -width.dot(length.major)).normalize();

  // Pose both rigs at the same instant and carry the two axes into the target hand's frame
  const snapshot = root => {
    const saved = [];
    root.traverse(o => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
    return () => {
      for (const [o, p, q, s] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
      root.updateMatrixWorld(true);
    };
  };
  const restoreSrc = snapshot(srcScene), restoreTgt = snapshot(tgtScene);
  const srcMixer = new THREE.AnimationMixer(srcScene), tgtMixer = new THREE.AnimationMixer(tgtScene);
  srcMixer.clipAction(srcClip).play();
  tgtMixer.clipAction(tgtClip).play();
  const t = Math.min(srcClip.duration, tgtClip.duration) * 0.25;
  srcMixer.setTime(t);
  tgtMixer.setTime(t);
  srcScene.updateMatrixWorld(true);
  tgtScene.updateMatrixWorld(true);
  const toTarget = tgtHand.getWorldQuaternion(new THREE.Quaternion()).invert()
    .multiply(srcHand.getWorldQuaternion(new THREE.Quaternion()));
  srcMixer.stopAllAction(); srcMixer.uncacheRoot(srcScene);
  tgtMixer.stopAllAction(); tgtMixer.uncacheRoot(tgtScene);
  restoreSrc();
  restoreTgt();
  const srcHeight = new THREE.Box3().setFromObject(srcScene).getSize(new THREE.Vector3()).y;
  return {
    axis: length.major.clone().applyQuaternion(toTarget).normalize(),
    width: width.clone().applyQuaternion(toTarget).normalize(),
    lengthRatio: srcHeight > 0 ? span / srcHeight : 0, // sword length / character height, for reference
  };
}

// Centroid plus the largest and smallest spread directions of a point cloud
function principalAxes(points) {
  const centre = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).multiplyScalar(1 / points.length);
  const m = new THREE.Matrix3();
  const e = m.elements; // symmetric, so row/column order does not matter
  e.fill(0);
  for (const p of points) {
    const x = p.x - centre.x, y = p.y - centre.y, z = p.z - centre.z;
    e[0] += x * x; e[1] += x * y; e[2] += x * z;
    e[4] += y * y; e[5] += y * z; e[8] += z * z;
  }
  e[3] = e[1]; e[6] = e[2]; e[7] = e[5];
  const iterate = (matrix, seed) => {
    const v = seed.clone().normalize();
    for (let i = 0; i < 64; i++) {
      v.applyMatrix3(matrix);
      const len = v.length();
      if (len < 1e-12) break;
      v.multiplyScalar(1 / len);
    }
    return v;
  };
  const major = iterate(m, new THREE.Vector3(1, 0.37, 0.21));
  const spread = v => points.reduce((s, p) => s + (p.clone().sub(centre).dot(v)) ** 2, 0);
  // Deflate the largest direction away, then the next largest; the remaining one is the smallest
  const deflate = (matrix, v, k) => {
    const out = matrix.clone();
    const o = out.elements, a = [v.x, v.y, v.z];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 3 + r] -= k * a[r] * a[c];
    return out;
  };
  const m2 = deflate(m, major, spread(major));
  const middle = iterate(m2, new THREE.Vector3(0.23, 1, 0.31));
  middle.addScaledVector(major, -middle.dot(major)).normalize();
  const minor = new THREE.Vector3().crossVectors(major, middle).normalize();
  return { centre, major, middle, minor };
}

// The direction across a fitted prop's blade (its +Y runs pommel to tip), in the prop's own space
function bladeWidth(weapon, above) {
  weapon.updateWorldMatrix(true, true);
  const inverse = weapon.matrixWorld.clone().invert();
  const points = [];
  const p = new THREE.Vector3();
  weapon.traverse(mesh => {
    if (!mesh.isMesh) return;
    const toWeapon = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += stride) {
      p.fromBufferAttribute(pos, i).applyMatrix4(toWeapon);
      if (p.y > above) points.push(new THREE.Vector3(p.x, 0, p.z));
    }
  });
  if (points.length < 20) return new THREE.Vector3(1, 0, 0);
  const w = principalAxes(points).major;
  w.y = 0;
  return w.lengthSq() > 1e-8 ? w.normalize() : new THREE.Vector3(1, 0, 0);
}

// Props are fitted bottom-up, but a curved/asymmetric prop's bounding-box centre
// is not its handle. Centre a cross-section of the actual shaft on the grip.
function seatHandle(weapon, height, fit) {
  weapon.updateWorldMatrix(true, true);
  // A giant's fist is wider than the prop's grip is long, so the pommel and guard end up inside the
  // gauntlet. Lengthen only the grip section (fit.leather = [bottom, top] in fitted units) to
  // fit.length: the pommel stays put, the guard and blade move up. Cloned geometry, as below.
  if (fit?.leather && fit.length > fit.leather[1] - fit.leather[0]) {
    const [lo, hi] = fit.leather;
    const k = fit.length / (hi - lo), extra = fit.length - (hi - lo);
    const toFitted = weapon.matrixWorld.clone().invert();
    const p = new THREE.Vector3();
    weapon.traverse(mesh => {
      if (!mesh.isMesh) return;
      const toWeapon = new THREE.Matrix4().multiplyMatrices(toFitted, mesh.matrixWorld);
      const fromWeapon = toWeapon.clone().invert();
      mesh.geometry = mesh.geometry.clone(); // never change the cached prop
      const positions = mesh.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        p.fromBufferAttribute(positions, i).applyMatrix4(toWeapon);
        if (p.y >= hi) p.y += extra;
        else if (p.y > lo) p.y = lo + (p.y - lo) * k;
        else continue;
        p.applyMatrix4(fromWeapon);
        positions.setXYZ(i, p.x, p.y, p.z);
      }
      positions.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    });
  }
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
  // A giant's gauntlet needs a thicker hilt than a human-sized prop supplies.
  // Fit only the shaft around the grip, fading out before the guard and pommel.
  // Work in fitted weapon units and clone geometry so cached assets stay intact.
  if (fit?.radius > 0 && fit?.halfLength > 0 && !section.isEmpty()) {
    const size = section.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.z) / 2;
    const widen = radius > 1e-6 ? Math.max(1, fit.radius / radius) : 1;
    weapon.traverse(mesh => {
      if (!mesh.isMesh || widen <= 1) return;
      const toWeapon = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
      const fromWeapon = toWeapon.clone().invert();
      mesh.geometry = mesh.geometry.clone();
      const positions = mesh.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(toWeapon);
        const d = Math.abs(point.y - height) / fit.halfLength;
        if (d >= 1) continue;
        const blend = 1 - THREE.MathUtils.smoothstep(d, 0.6, 1);
        const scale = 1 + (widen - 1) * blend;
        point.x = centre.x + (point.x - centre.x) * scale;
        point.z = centre.z + (point.z - centre.z) * scale;
        point.applyMatrix4(fromWeapon);
        positions.setXYZ(i, point.x, point.y, point.z);
      }
      positions.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    });
  }
  weapon.position.sub(centre);
  // Radius of the (possibly thickened) grip where the hand closes
  const size = section.isEmpty() ? new THREE.Vector3() : section.getSize(new THREE.Vector3());
  return { centre, radius: Math.max(size.x, size.z) / 2 };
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
// gripRadius (hand units, optional): close the fingers snugly around a handle of that radius. The curl
// is sized so the inside of the fingers meets the handle's surface, and finger length beyond about one
// wrap stays straight across the palm, as in a real fist. Without it the curl follows finger length.
// palm (hand units, optional): a tight fist whose fingers fold that far from the wrist; long claws run on round it.
function closeFingers({ centre, fingers, normal, vertices }, gripRadius = 0, palm = 0) {
  const tip = Math.max(...vertices.map(v => v.point.dot(fingers)));
  let knuckles = tip * 0.46;
  let radius = (tip - knuckles) / 2.65;
  const depth = centre.dot(normal);
  let wrap = 2.65;
  if (gripRadius > 0) {
    // How far the fingers' inner (palm-side) surface sits from the palm centre's plane
    const inner = vertices.filter(v => v.point.dot(fingers) > knuckles).map(v => v.point.dot(normal) - depth).sort((a, b) => a - b);
    const surface = inner.length ? inner[Math.floor((inner.length - 1) * 0.9)] : 0;
    radius = Math.max(gripRadius * 1.05, gripRadius + surface);
    wrap = 2.9;
    knuckles = Math.max(knuckles, tip - wrap * radius);
    if (palm) { knuckles = Math.min(palm, tip * 0.5); radius = gripRadius + Math.min(Math.max(0, surface), gripRadius * 0.08); }
  }
  const geometries = new Map();
  for (const { mesh, index, point, toHand } of vertices) {
    const distance = point.dot(fingers) - knuckles;
    if (distance <= 0) continue;
    if (!geometries.has(mesh)) {
      mesh.geometry = mesh.geometry.clone(); // never change the cached skin/previews
      geometries.set(mesh, mesh.geometry);
    }
    const theta = Math.min(wrap, distance / radius);
    const fingerDepth = point.dot(normal) - depth;
    const over = palm ? Math.max(0, distance - wrap * radius) : 0; // a talon's extra length, spiralling on inward
    const bent = point.clone()
      .addScaledVector(fingers, radius * Math.sin(theta) - distance - fingerDepth * Math.sin(theta))
      .addScaledVector(normal, radius * (1 - Math.cos(theta)) + fingerDepth * (Math.cos(theta) - 1))
      .addScaledVector(fingers, over * 0.35 * Math.cos(theta)).addScaledVector(normal, over * 0.35 * Math.sin(theta));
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
    .addScaledVector(normal, gripRadius > 0 ? radius : radius * 0.72); // snug grip: the curl's exact centre
  return { knuckles, radius, depth, curled: [...geometries.keys()].length > 0 };
}

const PALM = 0.075; // metres from the wrist to where a fist's fingers fold
// Turn a hand axis to the side that faced (x, y, z) in the bind pose
function bindSide(frame, axis, x, y, z) {
  if (axis.dot(new THREE.Vector3(x, y, z).transformDirection(frame.vertices[0].toHand)) < 0) axis.negate();
}

// A hand's turn from its forearm in the bind pose
function restTurn({ skeleton }, hand) {
  const inv = b => skeleton.boneInverses[skeleton.bones.indexOf(b)];
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(
    new THREE.Matrix4().multiplyMatrices(inv(hand.parent), inv(hand).clone().invert())));
}
// A T-posed hand's axes straight from the bind pose (fingers on along the forearm, palm down): claws, tendrils and
// thumbs skew a fit to the vertices
function bindAxes(f, hand, rest) {
  f.fingers.copy(hand.position).applyQuaternion(rest.clone().invert()).normalize();
  f.normal.set(0, -1, 0).transformDirection(f.vertices[0].toHand);
  f.normal.addScaledVector(f.fingers, -f.normal.dot(f.fingers)).normalize();
  f.shaft.crossVectors(f.fingers, f.normal).normalize();
}

/**
 * Close a T-posed hand into a fist for a handle. Returns, in the hand bone's own space: where the handle passes
 * (`centre`), the way it leaves on the thumb side (`shaft`), and the wrist's neutral turn from the forearm (`rest`).
 * `frame` reuses a hand attachWeapon has already closed.
 */
export function gripHand(model, hand, radius, frame = null) {
  const f = frame || palmFrame(model, hand);
  if (!f) return null;
  const rest = restTurn(f.skin, hand);
  if (!frame) {
    bindAxes(f, hand, rest);
    const unit = hand.getWorldScale(new THREE.Vector3()).x || 1;
    closeFingers(f, radius / unit, PALM / unit);
  }
  const shaft = f.shaft.clone();
  bindSide(f, shaft, 0, 0, 1);
  // The elbow's hinge: in a T-pose it folds the forearm forward. Kept in both arm bones' own space.
  const bind = b => new THREE.Matrix4().copy(f.skin.skeleton.boneInverses[f.skin.skeleton.bones.indexOf(b)]);
  const at = b => new THREE.Vector3().setFromMatrixPosition(bind(b).invert()), lower = hand.parent, upper = lower.parent;
  const fold = at(lower).sub(at(upper)).cross(new THREE.Vector3(0, 0, 1)).normalize();
  const hinge = { upper: fold.clone().transformDirection(bind(upper)), lower: fold.clone().transformDirection(bind(lower)) };
  return { centre: f.centre.clone(), shaft, rest, hinge, supine: fold.y > 0 ? 1 : -1 };
}

// The gauntlet's weighted vertices include the cuff, so their centroid sits on the
// forearm and a long hilt runs back inside the arm. Keep the outer half of the
// hand, past the wrist, and seat the handle there.
function fistCentre(vertices, outward) {
  const scored = vertices.map(v => ({ point: v.point, d: v.point.dot(outward) }));
  scored.sort((a, b) => a.d - b.d);
  const fist = scored.slice(Math.floor(scored.length * 0.55));
  return fist.reduce((sum, v) => sum.add(v.point.clone()), new THREE.Vector3()).multiplyScalar(1 / fist.length);
}

// Use the same transform as GPU skinning. Parenting directly to the imported
// wrist bone misses the mesh/bind transforms and can put the prop inside the hip.
// `frame` (from sourceWeaponFrame) seats the prop the way the animation rig held its own sword; the
// wrist is then left exactly as animated. Without it, `aim` picks a ready-stance direction and the
// wrist is bent toward it.
export function attachWeapon(model, pivot, { grip, gripFit, clips = [], stance = 'Idle', aim = [0, -0.35, 1], fist = false, snug = 0, asIs = [], frame: held = null } = {}) {
  const weapon = pivot.children[0];
  if (!weapon) return null;
  const seat = seatHandle(weapon, grip, gripFit);
  const handle = seat.centre;
  if (!clips.length) return null;
  let hand = null;
  model.traverse(o => {
    if (!hand && o.isBone && /(right.?hand|hand.?r|r.?hand)$/i.test(o.name)) hand = o;
  });
  if (!hand) return null;
  const frame = palmFrame(model, hand);
  if (!frame) return null;
  if (snug) bindAxes(frame, hand, restTurn(frame.skin, hand));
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
  let wristTurn = null;
  if (held) {
    // The sword must point where the rig's sword pointed, but this skin's fist closes around a different
    // line across its palm. Turn the wrist so the closed fist lines up with the handle; the prop is turned
    // back by the same amount below, so the blade still swings exactly as animated.
    const across = shaft.dot(held.axis) < 0 ? shaft.clone().negate() : shaft.clone();
    wrist.setFromUnitVectors(across, held.axis);
    // How much of that is forearm twist (rolling the fist) versus bending the wrist, for checks
    const f = frame.fingers;
    const along = f.x * wrist.x + f.y * wrist.y + f.z * wrist.z;
    const twist = new THREE.Quaternion(f.x * along, f.y * along, f.z * along, wrist.w).normalize();
    const bend = twist.clone().invert().premultiply(wrist);
    wristTurn = {
      total: THREE.MathUtils.radToDeg(new THREE.Quaternion().angleTo(wrist)),
      twist: THREE.MathUtils.radToDeg(new THREE.Quaternion().angleTo(twist)),
      bend: THREE.MathUtils.radToDeg(new THREE.Quaternion().angleTo(bend)),
    };
  }
  const right = new THREE.Vector3(1, 0, 0).transformDirection(model.matrixWorld);
  // Pick the palm side after wrist alignment. A large wrist correction can
  // otherwise reverse this test and curl the gauntlet away from the handle.
  const closedRotation = rotation.clone().multiply(wrist);
  if (normal.clone().applyQuaternion(closedRotation).dot(right) < 0) normal.negate();
  // `snug` (metres): a T-posed hand's palm faces down, so the side is known; close the fingers round that radius
  if (snug) { bindAxes(frame, hand, restTurn(frame.skin, hand)); bindSide(frame, shaft, 0, 0, 1); }
  // A source-matched grip closes the hand around the actual handle; others keep the generic curl
  const curl = closeFingers(frame, held ? seat.radius / (scale.x || 1) : snug / (scale.x || 1), held ? 0 : snug && PALM / (scale.x || 1));
  const curlCentre = centre.clone(); // where the curled fingers wrap: the seat without the fist adjustment
  if (fist && hand.parent && !held) {
    const wrist = new THREE.Vector3();
    const elbow = new THREE.Vector3();
    hand.getWorldPosition(wrist);
    hand.parent.getWorldPosition(elbow);
    const outward = wrist.sub(elbow).transformDirection(chain.clone().invert());
    centre.copy(fistCentre(frame.vertices, outward)).addScaledVector(normal, 0.025);
  }
  if (held) {
    // Slide the seat along the handle to the middle of what the closed hand actually wraps (its curled
    // fingers and palm near the handle, not the cuff and spikes further out), so the fist sits in the
    // middle of the grip instead of crowding the pommel or the guard.
    const line = shaft.dot(held.axis) < 0 ? shaft.clone().negate() : shaft.clone();
    const reach = (seat.radius > 0 ? seat.radius * 2.6 : 0.15) / (scale.x || 1); // world -> hand units
    const along = [];
    const p = new THREE.Vector3();
    for (const v of frame.vertices) {
      p.fromBufferAttribute(v.mesh.geometry.attributes.position, v.index).applyMatrix4(v.toHand).sub(centre);
      const t = p.dot(line);
      if (p.addScaledVector(line, -t).length() < reach) along.push(t);
    }
    if (along.length >= 20) {
      along.sort((a, b) => a - b);
      const lo = along[Math.floor(along.length * 0.05)], hi = along[Math.floor(along.length * 0.95)];
      centre.addScaledVector(line, (lo + hi) / 2);
    }
  }
  let orientation;
  if (held) {
    // Prop +Y (pommel to tip) along the source sword, and its blade flat turned to match
    const propWidth = bladeWidth(weapon, grip);
    const propBasis = new THREE.Matrix4().makeBasis(propWidth, new THREE.Vector3(0, 1, 0),
      new THREE.Vector3().crossVectors(propWidth, new THREE.Vector3(0, 1, 0)));
    const width = held.width.clone().addScaledVector(held.axis, -held.width.dot(held.axis)).normalize();
    const handBasis = new THREE.Matrix4().makeBasis(width, held.axis, new THREE.Vector3().crossVectors(width, held.axis));
    orientation = new THREE.Quaternion().setFromRotationMatrix(handBasis.multiply(propBasis.transpose()));
    orientation.premultiply(wrist.clone().invert()); // undo the wrist turn: the blade stays on the rig's line
  } else {
    const across = new THREE.Vector3().crossVectors(shaft, normal).normalize();
    normal.crossVectors(across, shaft).normalize();
    orientation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, shaft, normal));
  }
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
    if (asIs.includes(animation.name)) continue; // animated with this weapon already in hand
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
  return { hand, skin, local, handle, centre, shaft, wristTurn, curl, curlCentre, fingers: frame.fingers, normal, vertices: frame.vertices };
}
