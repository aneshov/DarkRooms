import * as THREE from 'three';

// Retargets animation clips from one humanoid rig onto another with different bone names/axes.
// Uses world-space rotation deltas from each rig's rest pose, baked at a fixed frame rate.

function canon(rawName) {
  let s = rawName.toLowerCase().replace(/mixamorig/g, '');
  let side = '';
  if (/left/.test(s) || /(^|[^a-z])l(?=[^a-z]|$)/.test(s)) side = 'L';
  else if (/right/.test(s) || /(^|[^a-z])r(?=[^a-z]|$)/.test(s)) side = 'R';
  s = s.replace(/left|right/g, '').replace(/(^|[^a-z])[lr](?=[^a-z]|$)/g, '$1').replace(/[^a-z0-9]/g, '');
  if (/finger|thumb|index|middle|ring|pinky|twist|end$|nub|ik|pole|ctrl/.test(s)) return null;
  let part = null;
  if (/hips|pelvis/.test(s)) part = 'hips';
  else if (/spine/.test(s)) part = 'spine' + (parseInt(s.replace(/\D/g, '') || '0', 10));
  else if (/chest/.test(s)) part = 'chest';
  else if (/neck/.test(s)) part = 'neck';
  else if (/head/.test(s)) part = 'head';
  else if (/shoulder|clavicle/.test(s)) part = 'shoulder';
  else if (/forearm|lowerarm/.test(s)) part = 'forearm';
  else if (/arm/.test(s)) part = 'arm';
  else if (/hand|wrist/.test(s)) part = 'hand';
  else if (/upleg|thigh|upperleg/.test(s)) part = 'upleg';
  else if (/toe/.test(s)) part = 'toe';
  else if (/foot|ankle/.test(s)) part = 'foot';
  else if (/leg|calf|shin|knee/.test(s)) part = 'leg';
  if (!part) return null;
  const sided = !/hips|spine|chest|neck|head/.test(part);
  if (sided && !side) return null;
  return part + side;
}

function collectBones(root) {
  const bones = [];
  root.traverse(o => { if (o.isBone) bones.push(o); });
  return bones; // traversal order: parents before children
}

// alignRest: optional { src: AnimationClip, tgt: AnimationClip } of matching motions (one per rig)
// used as a shared reference pose, so a T-posed skin follows an A-posed rig without arms stuck out.
export function retargetClips(srcScene, srcClips, tgtScene, fps = 30, alignRest = false) {
  srcScene.updateMatrixWorld(true);
  tgtScene.updateMatrixWorld(true);
  const srcBones = collectBones(srcScene);
  const tgtBones = collectBones(tgtScene);

  const srcByKey = {};
  srcBones.forEach(b => {
    const k = canon(b.name);
    if (k && !srcByKey[k]) srcByKey[k] = b;
  });
  const map = new Map(); // target bone -> source bone
  const used = new Set();
  tgtBones.forEach(b => {
    const k = canon(b.name);
    if (k && srcByKey[k] && !used.has(k)) { map.set(b, srcByKey[k]); used.add(k); }
  });
  if (map.size < 10) return null; // not enough of a match to look right

  const q = () => new THREE.Quaternion();
  // Rest-pose data
  const srcRestWQ = new Map();
  srcBones.forEach(b => srcRestWQ.set(b, b.getWorldQuaternion(q())));
  const tgtRestWQ = new Map();
  const tgtRestLQ = new Map();
  tgtBones.forEach(b => { tgtRestWQ.set(b, b.getWorldQuaternion(q())); tgtRestLQ.set(b, b.quaternion.clone()); });
  // Reference pose: when the two rigs rest in different poses (T vs A), pose each with a
  // matching clip of its own (e.g. both walk cycles at frame 0) and measure the arms from there.
  if (alignRest && alignRest.src && alignRest.tgt) {
    const snapshot = bones => bones.map(b => [b, b.position.clone(), b.quaternion.clone(), b.scale.clone()]);
    const restore = snap => snap.forEach(([b, p, qq, s]) => { b.position.copy(p); b.quaternion.copy(qq); b.scale.copy(s); });
    const posed = (scene, clip, bones) => {
      const snap = snapshot(bones);
      const m = new THREE.AnimationMixer(scene);
      const act = m.clipAction(clip);
      act.play();
      m.setTime(0);
      scene.updateMatrixWorld(true);
      const out = new Map();
      bones.forEach(b => out.set(b, b.getWorldQuaternion(q())));
      act.stop();
      m.uncacheRoot(scene);
      restore(snap);
      scene.updateMatrixWorld(true);
      return out;
    };
    const sPosed = posed(srcScene, alignRest.src, srcBones);
    const tPosed = posed(tgtScene, alignRest.tgt, tgtBones);
    map.forEach((sb, tb) => {
      const part = canon(tb.name) || '';
      if (!/^(shoulder|arm|forearm|hand)/.test(part)) return;
      srcRestWQ.set(sb, sPosed.get(sb));
      tgtRestWQ.set(tb, tPosed.get(tb));
    });
  }
  const tgtRootParentWQ = new Map();
  tgtBones.forEach(b => { if (!b.parent?.isBone) tgtRootParentWQ.set(b, b.parent ? b.parent.getWorldQuaternion(q()) : q()); });

  // Hips vertical motion
  const tgtHips = tgtBones.find(b => map.get(b) && canon(b.name) === 'hips');
  const srcHips = tgtHips ? map.get(tgtHips) : null;
  let hipsData = null;
  if (tgtHips && srcHips) {
    const sRest = srcHips.getWorldPosition(new THREE.Vector3());
    const tRest = tgtHips.getWorldPosition(new THREE.Vector3());
    const srcFloor = new THREE.Box3().setFromObject(srcScene).min.y;
    const tgtFloor = new THREE.Box3().setFromObject(tgtScene).min.y;
    const ratio = Math.abs(tRest.y - tgtFloor) / Math.max(1e-6, Math.abs(sRest.y - srcFloor));
    const parentInv = tgtHips.parent ? tgtHips.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
    hipsData = { sRest, tRest, ratio, parentInv };
  }

  const mixer = new THREE.AnimationMixer(srcScene);
  const out = [];
  const tmp = q();
  const curWQ = new Map();
  const tgtOrder = tgtBones;

  for (const clip of srcClips) {
    const action = mixer.clipAction(clip);
    action.reset().play();
    const frames = Math.max(2, Math.ceil(clip.duration * fps) + 1);
    const times = new Float32Array(frames);
    const qVals = new Map();
    map.forEach((_, tb) => qVals.set(tb, new Float32Array(frames * 4)));
    const posVals = hipsData ? new Float32Array(frames * 3) : null;

    for (let f = 0; f < frames; f++) {
      const t = Math.min(clip.duration, f / fps);
      times[f] = t;
      mixer.setTime(t);
      srcScene.updateMatrixWorld(true);
      curWQ.clear();
      for (const tb of tgtOrder) {
        const parentWQ = tb.parent?.isBone ? curWQ.get(tb.parent) : tgtRootParentWQ.get(tb);
        const sb = map.get(tb);
        let wq;
        if (sb) {
          const sw = sb.getWorldQuaternion(q());
          const delta = sw.multiply(tmp.copy(srcRestWQ.get(sb)).invert());
          wq = delta.multiply(tgtRestWQ.get(tb));
          const local = q().copy(parentWQ).invert().multiply(wq);
          local.toArray(qVals.get(tb), f * 4);
        } else {
          wq = q().copy(parentWQ).multiply(tgtRestLQ.get(tb));
        }
        curWQ.set(tb, wq);
      }
      if (hipsData) {
        const sp = srcHips.getWorldPosition(new THREE.Vector3());
        const dy = (sp.y - hipsData.sRest.y) * hipsData.ratio;
        const wp = hipsData.tRest.clone();
        wp.y += dy; // keep x/z fixed: the physics controller owns movement
        wp.applyMatrix4(hipsData.parentInv).toArray(posVals, f * 3);
      }
    }
    action.stop();
    mixer.uncacheClip(clip);

    const tracks = [];
    qVals.forEach((vals, tb) => tracks.push(new THREE.QuaternionKeyframeTrack(tb.name + '.quaternion', times, vals)));
    if (posVals) tracks.push(new THREE.VectorKeyframeTrack(tgtHips.name + '.position', times, posVals));
    out.push(new THREE.AnimationClip(clip.name, clip.duration, tracks));
  }

  // Leave both rigs in rest pose
  tgtBones.forEach(b => b.quaternion.copy(tgtRestLQ.get(b)));
  tgtScene.updateMatrixWorld(true);
  return out;
}
