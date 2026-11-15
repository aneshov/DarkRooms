// TEMPORARY test harness for the animation pass (loaded into the running game from the browser tools).
// Captures the real game at chosen moments into a contact sheet. Deleted before hand-off.
window.initHarness = () => {
  const d = window.__dbg, T = d.THREE;
  const sheet = document.createElement('canvas');
  sheet.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:99999;display:none;background:#111';
  document.body.appendChild(sheet);
  const cam = new T.PerspectiveCamera(38, 1, 0.1, 300);
  let tiles = [], cols = 4;
  const fill = new T.AmbientLight(0xffffff, 2.5);
  const h = {
    cam, tiles,
    keepAlive: null,
    start() {
      this.keepAlive = setInterval(() => { if (d.s.hp < 200) d.setHp(9999); d.setStamina(999); }, 100);
    },
    stop() { clearInterval(this.keepAlive); },
    clear(c = 4) { tiles = []; cols = c; sheet.style.display = 'none'; },
    // view: where the camera sits relative to the subject's facing (angle in degrees, 0 = in front)
    snap(label, subject = 'boss', angle = 25, dist, height) {
      const isBoss = subject === 'boss';
      const pos = isBoss ? d.boss.pos.clone() : new T.Vector3().copy(d.player.position);
      const yaw = isBoss ? d.boss.yaw : Math.atan2(d.player.forward.x, d.player.forward.z);
      const size = isBoss ? d.boss.def.height : d.cls.height;
      const a = yaw + angle * Math.PI / 180;
      const dd = dist ?? size * 2.6;
      const target = pos.clone(); target.y += size * (height ?? 0.5);
      if (isBoss) target.y = d.boss.root.position.y + size * (height ?? 0.5);
      cam.position.set(target.x + Math.sin(a) * dd, target.y + size * 0.15, target.z + Math.cos(a) * dd);
      cam.lookAt(target);
      const el = d.renderer.domElement;
      cam.aspect = 1; cam.updateProjectionMatrix();
      d.scene.add(fill); // inspection light only for this capture
      d.renderer.render(d.scene, cam);
      d.scene.remove(fill);
      const c = document.createElement('canvas');
      c.width = c.height = 360;
      const s = Math.min(el.width, el.height);
      c.getContext('2d').drawImage(el, (el.width - s) / 2, (el.height - s) / 2, s, s, 0, 0, 360, 360);
      tiles.push({ label, c });
    },
    show() {
      const rows = Math.ceil(tiles.length / cols);
      sheet.width = cols * 360; sheet.height = rows * 360;
      const g = sheet.getContext('2d');
      g.fillStyle = '#111'; g.fillRect(0, 0, sheet.width, sheet.height);
      tiles.forEach((t, i) => {
        const x = (i % cols) * 360, y = Math.floor(i / cols) * 360;
        g.drawImage(t.c, x, y);
        g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, y, 360, 26);
        g.fillStyle = '#fff'; g.font = '16px monospace'; g.fillText(t.label, x + 6, y + 18);
        g.strokeStyle = '#000'; g.strokeRect(x, y, 360, 360);
      });
      sheet.style.display = 'block';
      sheet.style.objectFit = 'contain';
      return tiles.length;
    },
    hide() { sheet.style.display = 'none'; },
    frame() { return new Promise(r => requestAnimationFrame(() => r())); },
    // Wait until cond() is true (checked every frame), up to `ms`
    async until(cond, ms = 8000) {
      const t0 = performance.now();
      while (performance.now() - t0 < ms) { if (cond()) return true; await this.frame(); }
      return false;
    },
    wait(ms) { return new Promise(r => setTimeout(r, ms)); },
  };
  window.T_ = h;
  h.start();
  // Run one boss combo and capture at given moments: marks = [label, moveIndex, m => time, angle, dist, height]
  window.runMove = async (name, marks, dist) => {
    const b = d.boss;
    b.cooldown = 99;
    await h.until(() => b.state === 'idle', 6000);
    b.cooldown = 99;
    b.startCombo(Array.isArray(name) ? name : [name]);
    const log = [];
    for (const [label, idx, at, ang, dd, hh] of marks) {
      await h.until(() => !b.combo || b.combo.index > idx || (b.combo.index === idx && b.combo.t >= at(b.moves[b.combo.list[idx]])), 8000);
      h.snap(label, 'boss', ang ?? 25, dd ?? dist, hh);
      log.push([label, b.current, b.currentAction ? +b.currentAction.time.toFixed(2) : null, b.combo ? +b.combo.t.toFixed(2) : null]);
    }
    await h.until(() => b.state !== 'combo', 9000);
    b.cooldown = 99;
    return log;
  };
  return h;
};

// Selection flow helper: pick class/boss by number of "next" presses, then wait for the arena button
window.pickFight = async (classSteps, bossSteps) => {
  const $ = id => document.getElementById(id);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < classSteps; i++) { $('sel-next').click(); await wait(200); }
  await wait(300);
  const cname = $('sel-name').textContent;
  $('sel-go').click();
  await wait(800);
  for (let i = 0; i < bossSteps; i++) { $('sel-next').click(); await wait(300); }
  let t0 = performance.now();
  while ($('sel-go').disabled && performance.now() - t0 < 30000) await wait(200);
  const bname = $('sel-name').textContent;
  $('sel-go').click();
  t0 = performance.now();
  while ($('play-btn').classList.contains('hidden') && performance.now() - t0 < 90000) await wait(200);
  return { cname, bname, ready: !$('play-btn').classList.contains('hidden') };
};
