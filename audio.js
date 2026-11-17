// Sound effects and boss voices on one Web Audio graph.
//
// Every effect is a small mono AAC clip (22 kHz: the PS2's dull top end) in assets/audio/sfx/, generated
// with ElevenLabs and trimmed/levelled offline. Clips are decoded once into AudioBuffers, so firing one is
// a cheap buffer source; each play gets a slight random pitch so repeated swings never sound identical.
// World sounds (the boss, impacts) are panned and attenuated from the listener. A short synthetic hall
// reverb is shared by everything (wetter in the stone hall than in the glade). Voice lines duck the music.
// Missing files or a blocked AudioContext never throw: the game simply runs quieter.

const SFX_DIR = 'assets/audio/sfx/';

export function createAudio({ music = null } = {}) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = Ctx ? new Ctx() : null;
  const buffers = new Map();
  const lastPlayed = new Map();
  const live = new Set();
  let master, sfxBus, voiceBus, wet;
  let listener = { x: 0, z: 0, rx: 1, rz: 0 };
  let voice = null;
  let musicBase = music ? music.volume : 0;
  let duckUntil = 0;

  if (ctx) {
    master = ctx.createGain();
    master.gain.value = 0.9;
    // Gentle bus compression keeps stacked hits from clipping
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain();
    voiceBus = ctx.createGain();
    voiceBus.gain.value = 1.5; // the lines carry their own baked echo and reverb
    sfxBus.connect(master);
    voiceBus.connect(master);
    // Shared room: a short decaying-noise impulse
    const verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    verb.buffer = ir;
    wet = ctx.createGain();
    wet.gain.value = 0.22;
    const tone = ctx.createBiquadFilter(); // dark, old-console reverb
    tone.type = 'lowpass';
    tone.frequency.value = 3800;
    wet.connect(verb).connect(tone).connect(master);
    const resume = () => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); };
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
  }

  async function loadOne(name) {
    if (!ctx || buffers.has(name)) return;
    buffers.set(name, null); // in flight: never fetched twice
    try {
      const res = await fetch(SFX_DIR + name + '.m4a');
      if (!res.ok) return;
      buffers.set(name, await ctx.decodeAudioData(await res.arrayBuffer()));
    } catch (_) { /* missing or undecodable: stays silent */ }
  }

  function load(names) {
    return Promise.all([...new Set(names)].map(loadOne));
  }

  // opts: vol, rate, jitter (pitch spread), at {x,z} for a world position, maxDur (fade out after),
  // reverb (send amount), gap (seconds before the same sound may restart)
  // Never throws: a sound must not be able to stop the game loop
  function play(name, opts = {}) {
    try {
      return playUnsafe(name, opts);
    } catch (e) {
      console.warn('sound failed', name, e);
      return null;
    }
  }

  function playUnsafe(name, opts) {
    const buf = ctx && buffers.get(name);
    if (!buf) return null;
    const now = ctx.currentTime;
    const gap = opts.gap ?? 0.04;
    if (now - (lastPlayed.get(name) ?? -1) < gap) return null;
    lastPlayed.set(name, now);
    if (live.size > 28) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const jitter = opts.jitter ?? 0.06;
    src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter);
    const g = ctx.createGain();
    let vol = opts.vol ?? 1;
    let node = src;
    if (opts.at && ctx.createStereoPanner) {
      const dx = opts.at.x - listener.x, dz = opts.at.z - listener.z;
      const d = Math.hypot(dx, dz);
      vol *= Math.max(0.3, 1 / (1 + Math.max(0, d - 4) / 14));
      const right = (dx * listener.rx + dz * listener.rz) / Math.max(1, d); // along the camera's right
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.75, Math.min(0.75, right));
      node.connect(pan);
      node = pan;
    }
    g.gain.value = vol;
    node.connect(g).connect(opts.voice ? voiceBus : sfxBus);
    const send = opts.reverb ?? 0.5;
    if (send > 0 && wet) {
      const s = ctx.createGain();
      s.gain.value = send * vol;
      node.connect(s).connect(wet);
    }
    const length = buf.duration / src.playbackRate.value;
    src.start(now); // before any stop(): stopping a source that hasn't started throws
    if (opts.maxDur && opts.maxDur < length) {
      const end = now + opts.maxDur;
      g.gain.setValueAtTime(vol, Math.max(now, end - 0.35));
      g.gain.linearRampToValueAtTime(0.0001, end);
      src.stop(end + 0.02);
    }
    const handle = {
      stop(fade = 0.15) {
        try {
          const t = ctx.currentTime;
          g.gain.cancelScheduledValues(t);
          g.gain.setValueAtTime(g.gain.value, t);
          g.gain.linearRampToValueAtTime(0.0001, t + fade);
          src.stop(t + fade + 0.02);
        } catch (_) { /* already stopped */ }
      },
    };
    live.add(handle);
    src.onended = () => { live.delete(handle); try { src.disconnect(); g.disconnect(); } catch (_) {} };
    return handle;
  }

  // One line at a time; the music dips underneath it
  function say(name, opts = {}) {
    const buf = ctx && buffers.get(name);
    if (!buf) return null;
    voice?.stop(0.2);
    voice = play(name, { jitter: 0, gap: 0, reverb: 0.05, ...opts, voice: true });
    if (voice && music) duckUntil = performance.now() + (buf.duration + 0.4) * 1000;
    return voice;
  }

  // Per frame: the listener (camera position and its horizontal right vector) and the music duck
  function update(x, z, rx, rz) {
    listener.x = x; listener.z = z; listener.rx = rx; listener.rz = rz;
    if (!music) return;
    const target = performance.now() < duckUntil ? musicBase * 0.25 : musicBase;
    music.volume = Math.min(1, Math.max(0, music.volume + (target - music.volume) * 0.08));
  }

  return {
    load,
    play,
    say,
    update,
    setRoom(wetLevel) { if (wet) wet.gain.value = wetLevel; },
    // Effects and voices together (the player's volume setting), 0..1
    setVolume(v) { if (master) master.gain.value = 0.9 * Math.max(0, Math.min(1, v)); },
    setMusicVolume(v) { musicBase = v; if (music && performance.now() >= duckUntil) music.volume = v; },
    stopAll(fade = 0.2) { for (const h of [...live]) h.stop(fade); voice = null; duckUntil = 0; },
    get context() { return ctx; },
  };
}
