// particles.js — Pooled particles, floating score texts, screen shake,
// and tweening/easing. All effects are capped so low-end devices stay smooth.
// Reduced motion (setting or media query) disables shake and big flashes.
export const easings = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outBack: (t) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
  outBounce: (t) => {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
  outElastic: (t) => {
    if (t === 0 || t === 1) return t;
    const c = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c) + 1;
  },
};

// Tween a numeric property of an object. Returns a handle with cancel().
export function tween(obj, prop, to, dur, ease = 'outQuad', onDone) {
  const from = obj[prop];
  const fn = typeof ease === 'function' ? ease : (easings[ease] || easings.outQuad);
  let t = 0;
  const tw = {
    done: false,
    update(dt) {
      if (tw.done) return;
      t += dt;
      const k = Math.min(1, t / dur);
      obj[prop] = from + (to - from) * fn(k);
      if (k >= 1) { tw.done = true; if (onDone) onDone(); }
    },
    cancel() { tw.done = true; },
  };
  return tw;
}

export function createParticles(ctx, { max = 400, reducedMotion = false } = {}) {
  const pool = [];
  const texts = [];
  for (let i = 0; i < max; i++) {
    pool.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1,
      size: 2, color: '#fff', grav: 0, drag: 0, shape: 'circle', rot: 0, vr: 0 });
  }
  let cursor = 0;

  function spawnOne(o) {
    const p = pool[cursor];
    cursor = (cursor + 1) % pool.length;
    p.alive = true;
    p.x = o.x; p.y = o.y;
    p.vx = o.vx || 0; p.vy = o.vy || 0;
    p.maxLife = o.life || 0.6; p.life = p.maxLife;
    p.size = o.size || 3; p.color = o.color || '#fff';
    p.grav = o.grav || 0; p.drag = o.drag || 0;
    p.shape = o.shape || 'circle';
    p.rot = o.rot || 0; p.vr = o.vr || 0;
    return p;
  }

  return {
    spawn(o) { if (!reducedMotion || o.essential) spawnOne(o); },
    burst(x, y, { count = 12, color = '#fff', speed = 120, life = 0.6, size = 3, grav = 0, shape = 'circle' } = {}) {
      const n = reducedMotion ? Math.ceil(count / 3) : count;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = speed * (0.3 + Math.random() * 0.7);
        spawnOne({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
          life: life * (0.6 + Math.random() * 0.7), size: size * (0.6 + Math.random() * 0.8),
          color: Array.isArray(color) ? color[i % color.length] : color,
          grav, shape, rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 8 });
      }
    },
    // Floating score / damage text. Pops up and fades.
    text(x, y, str, { color = '#fff', size = 16, life = 0.9, vy = -46, font = null } = {}) {
      if (texts.length > 40) texts.shift();
      texts.push({ x, y, str, color, size, life, maxLife: life, vy, font });
    },
    update(dt) {
      for (const p of pool) {
        if (!p.alive) continue;
        p.life -= dt;
        if (p.life <= 0) { p.alive = false; continue; }
        p.vy += p.grav * dt;
        if (p.drag) { p.vx *= (1 - p.drag * dt); p.vy *= (1 - p.drag * dt); }
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      }
      for (let i = texts.length - 1; i >= 0; i--) {
        const t = texts[i];
        t.life -= dt; t.y += t.vy * dt;
        if (t.life <= 0) texts.splice(i, 1);
      }
    },
    render() {
      for (const p of pool) {
        if (!p.alive) continue;
        const a = Math.max(0, p.life / p.maxLife);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        if (p.shape === 'circle') {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, Math.PI * 2); ctx.fill();
        } else if (p.shape === 'rect') {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6); ctx.restore();
        } else { // spark: line along velocity
          ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1, p.size * 0.5);
          ctx.beginPath(); ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      for (const t of texts) {
        const k = t.life / t.maxLife;
        const pop = k > 0.85 ? 1 + (k - 0.85) * 2 : 1; // pop-in at spawn
        ctx.globalAlpha = Math.min(1, k * 2);
        ctx.font = `900 ${Math.round(t.size * pop)}px ${t.font || 'Arial Black, system-ui, sans-serif'}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.strokeText(t.str, t.x, t.y);
        ctx.fillStyle = t.color;
        ctx.fillText(t.str, t.x, t.y);
      }
      ctx.globalAlpha = 1;
    },
    clear() {
      for (const p of pool) p.alive = false;
      texts.length = 0;
    },
  };
}

export function createShake({ enabled = true } = {}) {
  let trauma = 0;
  let ox = 0, oy = 0;
  return {
    add(mag) { if (enabled) trauma = Math.min(1, trauma + mag); },
    update(dt) {
      trauma = Math.max(0, trauma - dt * 1.6);
      const s = trauma * trauma;
      ox = s * 14 * (Math.random() * 2 - 1);
      oy = s * 14 * (Math.random() * 2 - 1);
    },
    apply(ctx) { if (trauma > 0) ctx.translate(ox, oy); },
    setEnabled(v) { enabled = v; if (!v) trauma = 0; },
  };
}
