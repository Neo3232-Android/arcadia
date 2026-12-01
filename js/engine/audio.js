// audio.js — Procedural audio for ARCADIA (Web Audio API only).
// No audio files. Synthesized SFX + a step-sequencer music engine with
// per-game tracks (style/key/BPM), intensity layers, crossfades and
// sidechain-style ducking. Audio starts only after a user gesture (unlock).
// Timing for rhythm games uses AudioContext.currentTime (never setTimeout
// frame counts) via now().

const NOTE = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
// Natural minor scale degrees (semitone offsets from root).
const MINOR = [0, 2, 3, 5, 7, 8, 10];

// Track definitions: 16-step bars. 0 = rest, 1-7 = scale degree.
// drums: arrays of 16 (1 = hit). pad: chord roots per bar (scale degrees).
const TRACKS = {
  menu:     { bpm: 96,  root: 57, bass: [1,0,0,0,0,0,1,0,0,0,0,0,5,0,0,0], lead: [0,0,3,0,0,5,0,0,0,0,7,0,0,5,0,0], arp: [1,0,3,0,5,0,3,0,7,0,5,0,3,0,5,0], kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0], pad: [1, 6, 3, 5], wave: 'sawtooth' },
  serpent:  { bpm: 112, root: 57, bass: [1,0,1,0,0,0,1,0,3,0,0,0,5,0,6,0], lead: [0,0,0,3,0,0,5,0,0,0,7,0,5,0,3,0], arp: [1,3,5,7,5,3,1,3,5,7,8,7,5,3,5,7], kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,1], hat: [1,1,0,1,1,0,1,1,1,1,0,1,1,0,1,1], pad: [1, 3, 6, 5], wave: 'sawtooth' },
  breaker:  { bpm: 140, root: 60, bass: [1,0,0,1,0,0,1,0,5,0,0,1,0,0,6,0], lead: [1,0,3,0,5,0,3,0,1,0,3,0,7,0,5,0], arp: [1,0,3,5,1,0,3,5,7,5,3,1,5,3,1,0], kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0], pad: [1, 5, 6, 3], wave: 'square' },
  defender: { bpm: 128, root: 50, bass: [1,0,0,0,0,1,0,0,1,0,0,0,0,1,0,0], lead: [0,0,3,0,0,0,5,0,0,7,0,0,5,0,3,0], arp: [1,0,0,3,0,0,5,0,0,7,0,5,0,3,0,0], kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [1,0,1,1,0,1,1,0,1,0,1,1,0,1,1,0], pad: [1, 6, 3, 7], wave: 'sawtooth' },
  paddle:   { bpm: 116, root: 55, bass: [1,0,0,1,0,1,0,0,1,0,0,1,0,0,5,0], lead: [0,3,0,0,5,0,0,3,0,0,7,0,5,0,0,0], arp: [1,0,3,0,5,0,7,0,5,0,3,0,1,0,3,0], kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,1,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [1,1,1,0,1,1,1,0,1,1,1,0,1,1,1,0], pad: [1, 4, 5, 3], wave: 'triangle' },
  lastlight:{ bpm: 90,  root: 52, bass: [1,0,0,0,0,0,0,0,1,0,0,0,0,0,6,0], lead: [0,0,0,0,3,0,0,0,0,0,0,0,5,0,0,0], arp: [0,0,1,0,0,0,3,0,0,0,5,0,0,0,3,0], kick: [1,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0], snare: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0], hat: [0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,0], pad: [1, 6, 3, 5], wave: 'sine' },
  citadel:  { bpm: 100, root: 53, bass: [1,0,0,0,1,0,0,0,5,0,0,0,6,0,0,0], lead: [1,0,0,3,0,0,5,0,0,0,0,7,0,5,0,0], arp: [1,0,3,0,5,0,3,0,1,0,3,0,5,0,7,0], kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0], pad: [1, 3, 6, 5], wave: 'triangle' },
  gravity:  { bpm: 150, root: 60, bass: [1,0,1,0,1,0,1,0,5,0,1,0,6,0,5,0], lead: [1,0,0,3,0,5,0,0,7,0,5,0,3,0,1,0], arp: [1,3,5,7,8,7,5,3,1,3,5,7,8,7,5,3], kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [0,0,1,0,0,0,1,0,0,0,1,0,0,0,1,1], pad: [1, 5, 6, 3], wave: 'square' },
  drift:    { bpm: 174, root: 57, bass: [1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0], lead: [0,0,3,0,0,5,0,0,0,0,7,0,0,5,0,3], arp: [1,0,3,0,5,0,7,0,1,0,3,0,5,0,7,0], kick: [1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,0,0], hat: [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1], pad: [1, 6, 3, 5], wave: 'sawtooth' },
  halo:     { bpm: 140, root: 59, bass: [1,0,0,0,1,0,1,0,1,0,0,0,1,0,0,1], lead: [0,0,0,3,0,0,0,5,0,0,7,0,0,0,5,0], arp: [1,0,0,3,0,5,0,0,7,0,0,5,0,3,0,0], kick: [1,0,0,0,1,0,0,1,0,0,1,0,0,1,0,0], snare: [0,0,0,0,1,0,0,0,0,0,1,0,0,0,1,0], hat: [1,1,0,1,1,1,0,1,1,1,0,1,1,1,0,1], pad: [1, 3, 6, 5], wave: 'sawtooth' },
  boss:     { bpm: 148, root: 57, bass: [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0], lead: [0,3,0,5,0,7,0,5,0,3,0,5,0,7,0,8], arp: [1,3,5,7,8,7,5,3,1,3,5,7,8,7,5,3], kick: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0], snare: [0,0,0,0,1,0,0,0,0,0,0,0,1,0,1,0], hat: [1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1], pad: [1, 6, 3, 5], wave: 'sawtooth' },
};

function degreeToMidi(root, degree, octave = 0) {
  if (!degree) return null;
  const idx = ((degree - 1) % 7 + 7) % 7;
  const oct = Math.floor((degree - 1) / 7) + octave;
  return root + MINOR[idx] + oct * 12;
}

export function createAudio() {
  let ctx = null;
  let master, musicBus, sfxBus, analyser, musicGain;
  let volumes = { master: 0.8, music: 0.7, sfx: 0.8 };
  let muted = false;
  let musicTimer = null;
  let currentTrack = null;
  let intensity = 0.5;
  let duckLevel = 1;
  let step = 0;
  let nextStepTime = 0;
  let bar = 0;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.connect(ctx.destination);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      musicBus = ctx.createGain();
      musicGain = ctx.createGain();
      musicBus.connect(musicGain);
      musicGain.connect(analyser);
      analyser.connect(master);
      sfxBus = ctx.createGain();
      sfxBus.connect(master);
      applyVolumes();
      return true;
    } catch (e) { return false; }
  }

  function applyVolumes() {
    if (!ctx) return;
    const m = muted ? 0 : volumes.master;
    master.gain.setTargetAtTime(m, ctx.currentTime, 0.02);
    musicBus.gain.setTargetAtTime(volumes.music * duckLevel, ctx.currentTime, 0.05);
    sfxBus.gain.setTargetAtTime(volumes.sfx, ctx.currentTime, 0.02);
  }

  // ---- synth voices (all take absolute time t) ----
  function env(g, t, a, peak, d, sustain = 0.0001) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + a + d);
  }
  function osc(type, freq, t, dur, peak = 0.2, dest = sfxBus, filterFreq = null) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    let node = o;
    if (filterFreq) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.setValueAtTime(filterFreq, t);
      o.connect(f); node = f;
    }
    node.connect(g); g.connect(dest);
    env(g, t, 0.005, peak, dur);
    o.start(t); o.stop(t + dur + 0.1);
    return o;
  }
  function noise(t, dur, peak = 0.2, filterType = 'highpass', freq = 4000, dest = sfxBus) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq;
    const g = ctx.createGain();
    src.connect(f); f.connect(g); g.connect(dest);
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.start(t); src.stop(t + dur);
  }

  // ---- SFX recipes ----
  const SFX = {
    uiClick: (t) => osc('square', 880, t, 0.06, 0.12),
    uiHover: (t) => osc('sine', 1320, t, 0.03, 0.05),
    uiBack: (t) => osc('square', 440, t, 0.08, 0.1),
    coin: (t) => { osc('sine', 988, t, 0.08, 0.15); osc('sine', 1319, t + 0.07, 0.18, 0.15); },
    gem: (t) => { osc('triangle', 1175, t, 0.1, 0.12); osc('triangle', 1760, t + 0.05, 0.14, 0.1); },
    powerup: (t) => { const o = osc('sawtooth', 220, t, 0.3, 0.14); o.frequency.exponentialRampToValueAtTime(880, t + 0.28); },
    levelup: (t) => { [523, 659, 784, 1047].forEach((f, i) => osc('triangle', f, t + i * 0.07, 0.16, 0.14)); },
    hit: (t) => { noise(t, 0.08, 0.2, 'bandpass', 1200); osc('square', 180, t, 0.07, 0.14); },
    hurt: (t) => { const o = osc('sawtooth', 160, t, 0.2, 0.16); o.frequency.exponentialRampToValueAtTime(60, t + 0.18); },
    explode: (t) => { noise(t, 0.5, 0.35, 'lowpass', 800); osc('sine', 90, t, 0.4, 0.3); },
    shoot: (t) => { const o = osc('square', 720, t, 0.09, 0.1); o.frequency.exponentialRampToValueAtTime(180, t + 0.08); },
    slash: (t) => { noise(t, 0.12, 0.18, 'bandpass', 3000); },
    jump: (t) => { const o = osc('sine', 300, t, 0.14, 0.12); o.frequency.exponentialRampToValueAtTime(640, t + 0.12); },
    dash: (t) => { noise(t, 0.16, 0.14, 'highpass', 2000); },
    pickup: (t) => osc('sine', 1047, t, 0.09, 0.12),
    wave: (t) => { osc('sawtooth', 110, t, 0.35, 0.14); osc('sawtooth', 165, t + 0.1, 0.3, 0.1); },
    bossWarn: (t) => { [220, 233, 220].forEach((f, i) => osc('sawtooth', f, t + i * 0.22, 0.2, 0.16, sfxBus, 900)); },
    victory: (t) => { [523, 659, 784, 1047, 1319].forEach((f, i) => osc('triangle', f, t + i * 0.09, 0.22, 0.14)); },
    defeat: (t) => { [392, 370, 349, 311].forEach((f, i) => osc('triangle', f, t + i * 0.14, 0.24, 0.12)); },
    highscore: (t) => { [784, 988, 1175, 1568].forEach((f, i) => { osc('triangle', f, t + i * 0.08, 0.2, 0.13); osc('sine', f * 2, t + i * 0.08, 0.12, 0.05); }); },
    achievement: (t) => { [659, 784, 988].forEach((f, i) => osc('triangle', f, t + i * 0.08, 0.18, 0.13)); },
    purchase: (t) => { osc('sine', 1319, t, 0.1, 0.12); osc('sine', 1760, t + 0.08, 0.16, 0.12); },
    error: (t) => osc('square', 160, t, 0.16, 0.1),
    countTick: (t) => osc('sine', 1000, t, 0.04, 0.1),
    go: (t) => { osc('sine', 784, t, 0.12, 0.16); osc('sine', 1047, t + 0.1, 0.25, 0.16); },
    punch: (t) => { noise(t, 0.09, 0.28, 'lowpass', 600); osc('sine', 70, t, 0.12, 0.3); },
    block: (t) => { noise(t, 0.06, 0.14, 'bandpass', 900); },
    ko: (t) => { noise(t, 0.6, 0.35, 'lowpass', 500); osc('sine', 55, t, 0.5, 0.35); },
    roundStart: (t) => { osc('sawtooth', 440, t, 0.1, 0.12); osc('sawtooth', 440, t + 0.16, 0.1, 0.12); osc('sawtooth', 880, t + 0.32, 0.3, 0.14); },
    noteHit: (t) => osc('sine', 1568, t, 0.06, 0.1),
    noteMiss: (t) => osc('square', 140, t, 0.14, 0.1),
    comboLost: (t) => { const o = osc('sawtooth', 330, t, 0.2, 0.1); o.frequency.exponentialRampToValueAtTime(110, t + 0.18); },
    engineStart: (t) => { const o = osc('sawtooth', 50, t, 0.5, 0.12); o.frequency.exponentialRampToValueAtTime(120, t + 0.45); },
    drift: (t) => noise(t, 0.25, 0.1, 'bandpass', 1800),
    boost: (t) => { noise(t, 0.4, 0.16, 'highpass', 1200); const o = osc('sine', 200, t, 0.35, 0.1); o.frequency.exponentialRampToValueAtTime(900, t + 0.3); },
  };

  // ---- music sequencer ----
  function playStep(track, s, t) {
    const stepDur = 60 / track.bpm / 4;
    const idx = s % 16;
    const barIdx = Math.floor(s / 16) % track.pad.length;
    if (track.kick[idx]) { // kick
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      o.connect(g); g.connect(musicBus);
      env(g, t, 0.004, 0.5, 0.14); o.start(t); o.stop(t + 0.2);
    }
    if (track.snare[idx]) noise(t, 0.12, 0.16, 'bandpass', 1800, musicBus);
    if (track.hat[idx]) noise(t, 0.03, 0.06, 'highpass', 7000, musicBus);
    const bassDeg = track.bass[idx];
    if (bassDeg) {
      const m = degreeToMidi(track.root, bassDeg, -1);
      if (m) osc(track.wave, NOTE(m), t, stepDur * 1.8, 0.2, musicBus, 500);
    }
    if (intensity > 0.35) {
      const leadDeg = track.lead[idx];
      if (leadDeg) {
        const m = degreeToMidi(track.root, leadDeg, 1);
        if (m) osc('square', NOTE(m), t, stepDur * 1.5, 0.07, musicBus, 2400);
      }
    }
    if (intensity > 0.6) {
      const arpDeg = track.arp[idx];
      if (arpDeg) {
        const m = degreeToMidi(track.root, arpDeg, 2);
        if (m) osc('square', NOTE(m), t, stepDur * 0.9, 0.05, musicBus, 3200);
      }
    }
    if (idx === 0) { // pad chord at bar start
      const rootDeg = track.pad[barIdx];
      for (const iv of [0, 2, 4]) {
        const m = degreeToMidi(track.root, rootDeg + iv, 0);
        if (m) {
          const o = ctx.createOscillator(); const g = ctx.createGain();
          o.type = 'sawtooth'; o.frequency.value = NOTE(m);
          const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
          o.connect(f); f.connect(g); g.connect(musicBus);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.035, t + 0.4);
          g.gain.setValueAtTime(0.035, t + stepDur * 14);
          g.gain.linearRampToValueAtTime(0.0001, t + stepDur * 16);
          o.start(t); o.stop(t + stepDur * 16 + 0.1);
        }
      }
    }
    // Sidechain-style duck: dip music bus briefly on each kick.
    if (track.kick[idx]) {
      musicGain.gain.cancelScheduledValues(t);
      musicGain.gain.setValueAtTime(0.82, t);
      musicGain.gain.linearRampToValueAtTime(1, t + 0.12);
    }
  }

  function schedulerTick() {
    if (!ctx || !currentTrack) return;
    const track = TRACKS[currentTrack];
    const stepDur = 60 / track.bpm / 4;
    while (nextStepTime < ctx.currentTime + 0.12) {
      playStep(track, step, nextStepTime);
      step++;
      nextStepTime += stepDur;
    }
  }

  function startMusic(id) {
    if (!ensure() || !TRACKS[id]) return;
    currentTrack = id;
    step = 0; bar = 0;
    nextStepTime = ctx.currentTime + 0.06;
    if (musicTimer) clearInterval(musicTimer);
    musicTimer = setInterval(schedulerTick, 25);
  }

  function stopMusic() {
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
    currentTrack = null;
  }

  return {
    unlock() {
      if (!ensure()) return false;
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    },
    get ready() { return !!ctx; },
    now() { return ctx ? ctx.currentTime : 0; },
    setVolume(v) {
      volumes = { ...volumes, ...v };
      if (v.muted !== undefined) muted = !!v.muted;
      applyVolumes();
    },
    duckMusic(level) { duckLevel = level; applyVolumes(); },
    sfx(name, opts = {}) {
      if (!ensure()) return;
      if (ctx.state === 'suspended') ctx.resume();
      const fn = SFX[name];
      if (!fn) return;
      const t = ctx.currentTime + (opts.delay || 0);
      try { fn(t, opts); } catch (e) { /* ignore */ }
    },
    music: {
      start: startMusic,
      stop: stopMusic,
      crossfade(id) {
        if (!ctx || !TRACKS[id]) return;
        const t = ctx.currentTime;
        musicBus.gain.setTargetAtTime(0.0001, t, 0.08);
        setTimeout(() => { startMusic(id); musicBus.gain.setTargetAtTime(volumes.music * duckLevel, ctx.currentTime, 0.15); }, 220);
      },
      setIntensity(v) { intensity = Math.max(0, Math.min(1, v)); },
      getIntensity() { return intensity; },
      current() { return currentTrack; },
      tracks() { return Object.keys(TRACKS); },
    },
    analyser() { return analyser || null; },
    // Raw building blocks for games that need custom voices (e.g. Beatfall
    // composer, Drift engine hum). Returns null before unlock.
    synth: {
      osc, noise, env,
      ctx: () => ctx,
      musicBus: () => musicBus,
      sfxBus: () => sfxBus,
    },
    destroy() {
      stopMusic();
      if (ctx) { ctx.close().catch(() => {}); ctx = null; }
    },
  };
}
