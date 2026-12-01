// replay.js — Input recorder + ghost playback.
// Games record one input sample per fixed step (or a state snapshot for
// ghosts). Used for personal-best ghosts (Gravity Dash, Apex Drift time
// trials) and for seed replay verification in tests.
export function createRecorder() {
  let samples = [];
  let recording = false;
  let seed = 0;
  return {
    start(s) { seed = s; samples = []; recording = true; },
    record(step, input) {
      if (!recording) return;
      samples.push({ step, input });
    },
    stop() {
      recording = false;
      return { seed, samples };
    },
    isRecording() { return recording; },
  };
}

// Ghost: replays recorded state snapshots (e.g. {x, y, t}) on a timeline.
export function createGhostPlayer() {
  let frames = [];
  let t = 0;
  let playing = false;
  return {
    load(data) { frames = data || []; t = 0; playing = frames.length > 0; },
    update(dt) { if (playing) t += dt; },
    // Returns the interpolated snapshot at time t, or null when finished.
    sample() {
      if (!playing || !frames.length) return null;
      if (t >= frames[frames.length - 1].t) { playing = false; return frames[frames.length - 1]; }
      let i = 0;
      while (i < frames.length - 1 && frames[i + 1].t < t) i++;
      const a = frames[i], b = frames[i + 1];
      if (!b || b.t === a.t) return a;
      const k = (t - a.t) / (b.t - a.t);
      const out = { t };
      for (const key of Object.keys(a)) {
        if (key === 't') continue;
        out[key] = typeof a[key] === 'number' ? a[key] + (b[key] - a[key]) * k : a[key];
      }
      return out;
    },
    isPlaying() { return playing; },
    reset() { t = 0; playing = frames.length > 0; },
  };
}
