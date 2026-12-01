// loop.js — Fixed-timestep game loop on requestAnimationFrame.
// update() is always called with dt = 1/60 exactly (up to 5 steps per frame,
// then the accumulator is clamped so a hitch can't spiral). render() runs
// once per frame. Canvas backing store is sized for devicePixelRatio.
export const FIXED_DT = 1 / 60;

export function createLoop({ canvas, update, render, onFps }) {
  let raf = 0;
  let last = 0;
  let acc = 0;
  let running = false;
  let paused = false;
  let fpsFrames = 0;
  let fpsTime = 0;

  function resize(w, h, dpr) {
    const d = dpr || window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(w * d));
    canvas.height = Math.max(1, Math.round(h * d));
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(d, 0, 0, d, 0, 0);
    return ctx;
  }

  function frame(t) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (!last) last = t;
    let delta = (t - last) / 1000;
    last = t;
    if (delta > 0.25) delta = 0.25; // clamp hitches
    fpsFrames++; fpsTime += delta;
    if (fpsTime >= 0.5) {
      if (onFps) onFps(Math.round(fpsFrames / fpsTime));
      fpsFrames = 0; fpsTime = 0;
    }
    if (!paused) {
      acc += delta;
      let steps = 0;
      while (acc >= FIXED_DT && steps < 5) {
        update(FIXED_DT);
        acc -= FIXED_DT;
        steps++;
      }
      if (steps === 5) acc = 0; // drop backlog rather than spiral
    }
    render();
  }

  return {
    start() {
      if (running) return;
      running = true; last = 0; acc = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    setPaused(p) { paused = p; if (p) acc = 0; },
    isPaused() { return paused; },
    resize,
  };
}
