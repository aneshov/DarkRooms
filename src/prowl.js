// A run turned into a low, level prowl: the legs keep their own stepping, but the hips stop bouncing, the strides
// lengthen, the feet skim the floor and the body leans into it with a steady head. Baked into the clip once at load.
import * as THREE from 'three';
import { solveTwoBone } from './two-hand.js';

const bone = (root, re) => { let b = null; root.traverse(o => { if (!b && o.isBone && re.test(o.name)) b = o; }); return b; };

export function prowlClip(model, clip, { bob = 0.25, drop = 0.08, stride = 1.25, back = 0.1, lift = 0.6, lean = 10, head = 0.3, roll = 4 } = {}) {
  const hips = bone(model, /hips$/i), legs = ['Left', 'Right'].map(s => ['UpLeg', 'Leg', 'Foot'].map(p => bone(model, new RegExp(s + p + '$'))));
  const spine = bone(model, /Spine02$/) || bone(model, /Spine$/), neck = bone(model, /neck$/i), skull = bone(model, /Head$/);
  const bones = [hips, spine, neck, skull, ...legs.flat()];
  if (bones.some(b => !b)) return false;
  const tracks = bones.map(b => clip.tracks.find(t => t.name === `${b.name}.quaternion`)), pos = clip.tracks.find(t => t.name === `${hips.name}.position`);
  if (!pos || tracks.some(t => !t || t.times.length !== pos.times.length)) return false;
  const n = pos.times.length, mixer = new THREE.AnimationMixer(model), frames = [];
  const at = i => {
    const k = i === n - 1 ? 0 : i; // the last frame is the first again
    mixer.setTime(pos.times[k]);
    bones.forEach((b, j) => b.quaternion.fromArray(tracks[j].values, k * 4));
    hips.position.fromArray(pos.values, k * 3);
    model.updateMatrixWorld(true);
  };
  mixer.clipAction(clip).play();
  const local = b => model.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
  const modelQ = model.getWorldQuaternion(new THREE.Quaternion());
  const rel = b => modelQ.clone().invert().multiply(b.getWorldQuaternion(new THREE.Quaternion()));
  for (let i = 0; i < n; i++) { at(i); frames.push({ h: local(hips), feet: legs.map(l => local(l[2])), turn: legs.map(l => rel(l[2])), skull: rel(skull) }); }
  const mean = f => frames.slice(0, n - 1).reduce((a, x) => a + f(x), 0) / (n - 1);
  const hy = mean(f => f.h.y), low = Math.min(...frames.flatMap(f => f.feet.map(p => p.y))), fz = mean(f => (f.feet[0].z + f.feet[1].z) / 2);
  const headQ = frames.slice(0, n - 1).reduce((a, f) => { const q = f.skull, s = a.dot(q) < 0 ? -1 : 1; a.x += q.x * s; a.y += q.y * s; a.z += q.z * s; a.w += q.w * s; return a; }, new THREE.Quaternion(0, 0, 0, 0)).normalize();
  const out = tracks.map(t => new Float32Array(t.values)), outP = new Float32Array(pos.values);
  const set = (b, q) => { b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(modelQ).multiply(q); b.updateWorldMatrix(false, true); };
  const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < n; i++) {
    at(i);
    const f = frames[i], h = f.h.clone();
    h.y = hy * (1 - drop) + (f.h.y - hy) * bob;
    hips.position.copy(hips.parent.worldToLocal(model.localToWorld(h.clone())));
    // the shoulders roll over whichever leg is forward, like a big cat
    const sway = THREE.MathUtils.clamp((f.feet[0].z - f.feet[1].z) / (hy * 0.9), -1, 1);
    const lay = new THREE.Quaternion().setFromAxisAngle(X, lean * Math.PI / 180).multiply(new THREE.Quaternion().setFromAxisAngle(Z, sway * roll * Math.PI / 180));
    const sq = rel(spine);
    model.updateMatrixWorld(true);
    set(spine, lay.multiply(sq));
    legs.forEach(([u, l, t], s) => {
      const p = f.feet[s].clone();
      p.z = fz - back * hy + (p.z - fz) * stride; p.y = low + (p.y - low) * lift;
      solveTwoBone(u, l, t, model.localToWorld(p));
      model.updateMatrixWorld(true);
      set(t, f.turn[s]);
    });
    // and the head stays on its prey
    set(skull, f.skull.clone().slerp(headQ, 1 - head));
    bones.forEach((b, j) => {
      const q = b.quaternion, v = out[j], k = i * 4;
      if (i && q.x * v[k - 4] + q.y * v[k - 3] + q.z * v[k - 2] + q.w * v[k - 1] < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      q.toArray(v, k);
    });
    hips.position.toArray(outP, i * 3);
  }
  tracks.forEach((t, j) => t.values.set(out[j])); pos.values.set(outP);
  mixer.stopAllAction(); mixer.uncacheRoot(model);
  return true;
}
