// The edge leads the cut: how far a two-handed sword has to be turned in the hands, about its own handle, so that it
// travels edge first. Read once from the animation itself; the body, the arms and the grip are left alone.
import * as THREE from 'three';

const FPS = 60, HALF = Math.PI;
const near = (a, b) => a - Math.round((a - b) / HALF) * HALF; // a double-edged blade: the same again half a turn on

// A group between the pivot (whose +Y is the blade, its origin in the sword hand) and the weapon, to turn it by
export function bladeTurn(pivot, weapon) {
  const turn = new THREE.Group();
  pivot.add(turn); turn.add(weapon);
  return turn;
}

// The way across the blade's flat, in the pivot's own space
export function bladeWidth(pivot, weapon, from = 0.5) {
  pivot.updateWorldMatrix(true, true);
  const inv = pivot.matrixWorld.clone().invert(), v = new THREE.Vector3();
  let n = 0, mx = 0, mz = 0, xx = 0, zz = 0, xz = 0;
  weapon.traverse(o => {
    if (!o.isMesh) return;
    const m = inv.clone().multiply(o.matrixWorld), p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      if (v.y < from) continue;
      n++; mx += v.x; mz += v.z; xx += v.x * v.x; zz += v.z * v.z; xz += v.x * v.z;
    }
  });
  if (!n) return new THREE.Vector3(1, 0, 0);
  xx -= mx * mx / n; zz -= mz * mz / n; xz -= mx * mz / n;
  const a = Math.atan2(2 * xz, xx - zz) / 2;
  return new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
}

// One curve (radians, 60 a second) per clip of the chain, in order. `cut`: when, in each clip, the next one takes over.
export function edgeCurves(model, pivot, weapon, chain) {
  const width = bladeWidth(pivot, weapon), mixer = new THREE.AnimationMixer(model), curves = {};
  let carried = 0; // how far the sword is already turned when this cut begins
  for (const { clip, span, cut } of chain) {
    mixer.stopAllAction();
    mixer.clipAction(clip).reset().play();
    const n = Math.round(clip.duration * FPS) + 1, tip = [], axis = [], flat = [];
    for (let i = 0; i < n; i++) {
      mixer.setTime(Math.min(i / FPS, clip.duration - 1e-3));
      model.updateMatrixWorld(true);
      tip.push(model.worldToLocal(pivot.localToWorld(new THREE.Vector3(0, 1, 0))));
      const at = d => model.worldToLocal(pivot.localToWorld(d)).sub(model.worldToLocal(pivot.localToWorld(new THREE.Vector3()))).normalize();
      axis.push(at(new THREE.Vector3(0, 1, 0))); flat.push(at(width.clone()));
    }
    const last = Math.min(n - 2, Math.round(span * FPS)), need = [], pull = [];
    for (let i = 0; i < n; i++) {
      const v = i && i <= last ? tip[i + 1].clone().sub(tip[i - 1]).multiplyScalar(FPS / 2) : new THREE.Vector3();
      v.addScaledVector(axis[i], -v.dot(axis[i]));
      const speed = v.length(); v.normalize();
      need.push(speed ? Math.atan2(flat[i].clone().cross(v).dot(axis[i]), flat[i].dot(v)) : 0);
      pull.push(THREE.MathUtils.smoothstep(speed, 7, 16) * speed);
    }
    // the turn the fast part of the swing asks for, smoothed; held where the sword is slow
    let fastest = 0; pull.forEach((p, i) => { if (p > pull[fastest]) fastest = i; });
    const want = need.map((_, i) => {
      let x = 0, y = 0;
      for (let j = Math.max(0, fastest - 14); j <= last; j++) {
        const w = pull[j] * Math.exp(-(((j - i) / 2.2) ** 2)) + pull[j] * 1e-9 / (1 + (j - i) ** 2);
        x += w * Math.cos(2 * need[j]); y += w * Math.sin(2 * need[j]);
      }
      return Math.atan2(y, x) / 2;
    });
    want[fastest] = near(want[fastest], carried);
    for (let i = fastest + 1; i < n; i++) want[i] = near(want[i], want[i - 1]);
    for (let i = fastest - 1; i >= 0; i--) want[i] = near(want[i], want[i + 1]);
    // into the cut in one direct turn, through the wind-up, and back out through the follow-through
    let start = fastest; while (start > 8 && pull[start - 1] > pull[fastest] * 0.45) start--;
    for (let i = 0; i < start; i++) want[i] = want[start];
    const raw = want.map((w, i) => {
      const inn = THREE.MathUtils.smoothstep(i, 0, start), out = 1 - THREE.MathUtils.smoothstep(i, last, n - 4);
      return (carried + (w - carried) * inn) * out;
    });
    curves[clip.name] = raw.map((r, i) => {
      if (!i) return r;
      let a = 0, k = 0;
      for (let d = -4; d <= 4; d++) { const g = Math.exp(-((d / 2) ** 2)); a += g * raw[Math.min(n - 1, Math.max(0, i + d))]; k += g; }
      return a / k;
    });
    carried = curves[clip.name][Math.min(n - 1, Math.round(cut * FPS))];
  }
  mixer.stopAllAction(); mixer.uncacheRoot(model);
  return curves;
}

// Where the sword should be turned now: every clip playing has its say by its weight
export function edgeNow(curves, mixer, clips) {
  let turn = 0;
  for (const name in curves) {
    const a = clips[name] && mixer.existingAction(clips[name]);
    if (!a || !a.isScheduled()) continue;
    const w = a.getEffectiveWeight(), c = curves[name], x = THREE.MathUtils.clamp(a.time * FPS, 0, c.length - 1), i = Math.min(c.length - 2, Math.floor(x));
    turn += w * (c[i] + (c[i + 1] - c[i]) * (x - i));
  }
  return turn;
}
