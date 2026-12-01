// drift.js — Apex Drift (game 8): top-down arcade racer.
// Arcade-sim hybrid: slip angle, per-surface grip, weight transfer, soft
// collisions, drift-charged mini-turbo, nitro, slipstream, boost pads,
// jumps, oil slicks. 12 spline tracks in 3 cups + seeded procedural
// generator (generateTrack / validateTrack / simulateLap are exported pure
// helpers for the balance tests). Garage with 6 cars, part upgrades,
// tuning sliders, livery editor. Modes: Grand Prix, Time Trial (+ghost),
// Drift Attack, Elimination, Daily Race. 8 AI driver personalities on a
// precomputed racing line, with overtaking/defending and optional
// rubber-banding. Touch + tilt steering. RPM engine hum via audio.synth.
import { makeRng, hashSeed, dailySeed, todayStr } from '../engine/rng.js';
import { createParticles, createShake, tween, easings } from '../engine/particles.js';
import { createRecorder, createGhostPlayer } from '../engine/replay.js';

// ---------------------------------------------------------------- helpers
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapAngle = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

// Catmull-Rom sampling of a closed control-point loop.
function sampleSpline(ctrl, perSeg = 14) {
  const pts = [];
  const n = ctrl.length;
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
    for (let j = 0; j < perSeg; j++) {
      const t = j / perSeg, t2 = t * t, t3 = t2 * t;
      pts.push({
        x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  return pts;
}

function polylineLength(pts, closed = true) {
  let L = 0;
  const n = pts.length;
  for (let i = 0; i < n - (closed ? 0 : 1); i++) {
    const b = pts[(i + 1) % n];
    L += dist(pts[i].x, pts[i].y, b.x, b.y);
  }
  return L;
}

function segIntersects(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

// ---------------------------------------------------------------- tracks
// Control points live in a ~2600x1800 world. width = full road width.
const TRACK_DEFS = [
  // Cup 0 — Sunset Coast (asphalt, warm)
  { id: 'coast-1', cup: 0, name: 'Sunset Coast', theme: 'coast', surface: 'asphalt', width: 150, laps: 3,
    ctrl: [[500, 500], [1100, 350], [1800, 400], [2200, 750], [2100, 1250], [1500, 1500], [900, 1450], [450, 1100]] },
  { id: 'coast-2', cup: 0, name: 'Palm Hairpins', theme: 'coast', surface: 'asphalt', width: 140, laps: 3,
    ctrl: [[600, 600], [1300, 420], [1900, 550], [2250, 950], [1850, 1150], [2050, 1450], [1300, 1550], [700, 1400], [420, 950]] },
  { id: 'coast-3', cup: 0, name: 'Boardwalk Loop', theme: 'coast', surface: 'asphalt', width: 145, laps: 3,
    ctrl: [[800, 450], [1600, 380], [2150, 650], [2250, 1100], [1700, 1350], [1750, 950], [1200, 900], [1000, 1400], [550, 1250], [480, 800]] },
  { id: 'coast-4', cup: 0, name: 'Cliffside Run', theme: 'coast', surface: 'asphalt', width: 135, laps: 3,
    ctrl: [[550, 700], [1000, 380], [1700, 420], [2200, 700], [2000, 1050], [2250, 1400], [1500, 1550], [900, 1300], [1100, 950], [600, 1050]] },
  // Cup 1 — Neon City (asphalt, wet patches, tight)
  { id: 'city-1', cup: 1, name: 'Neon City', theme: 'city', surface: 'asphalt', width: 140, laps: 3,
    ctrl: [[500, 550], [1200, 400], [1900, 480], [2200, 900], [1900, 1300], [1200, 1450], [600, 1300], [450, 900]] },
  { id: 'city-2', cup: 1, name: 'Downtown Grid', theme: 'city', surface: 'asphalt', width: 130, laps: 3,
    ctrl: [[600, 500], [1100, 500], [1100, 900], [1600, 900], [1600, 500], [2100, 500], [2100, 1300], [1500, 1300], [1500, 950], [900, 950], [900, 1400], [550, 1200]] },
  { id: 'city-3', cup: 1, name: 'Metro Spiral', theme: 'city', surface: 'asphalt', width: 135, laps: 3,
    ctrl: [[1300, 450], [1900, 500], [2200, 850], [2000, 1250], [1500, 1500], [1000, 1350], [800, 1000], [1100, 800], [1500, 950], [1700, 700], [1300, 650]] },
  { id: 'city-4', cup: 1, name: 'Harbor Lights', theme: 'city', surface: 'asphalt', width: 140, laps: 3,
    ctrl: [[500, 800], [900, 400], [1600, 380], [2100, 600], [2250, 1000], [1950, 1400], [1300, 1500], [800, 1250], [950, 950], [550, 1100]] },
  // Cup 2 — Dust Canyon (dirt sections, ice patches on shaded corners)
  { id: 'canyon-1', cup: 2, name: 'Dust Canyon', theme: 'canyon', surface: 'dirt', width: 155, laps: 3,
    ctrl: [[550, 600], [1200, 380], [1900, 450], [2250, 850], [2000, 1300], [1400, 1520], [800, 1400], [450, 1000]] },
  { id: 'canyon-2', cup: 2, name: 'Red Rock Pass', theme: 'canyon', surface: 'dirt', width: 150, laps: 3,
    ctrl: [[600, 700], [1000, 400], [1700, 420], [2150, 750], [1900, 1100], [2150, 1450], [1400, 1550], [800, 1300], [950, 900], [550, 1000]] },
  { id: 'canyon-3', cup: 2, name: 'Coyote Flats', theme: 'canyon', surface: 'dirt', width: 160, laps: 3,
    ctrl: [[700, 500], [1500, 380], [2100, 550], [2250, 1000], [1800, 1250], [1900, 1500], [1200, 1550], [600, 1400], [450, 900]] },
  { id: 'canyon-4', cup: 2, name: 'Sunset Ridge', theme: 'canyon', surface: 'dirt', width: 145, laps: 3,
    ctrl: [[550, 550], [1300, 400], [2000, 480], [2250, 900], [1950, 1200], [2200, 1500], [1500, 1560], [900, 1450], [700, 1050], [1000, 850], [800, 700]] },
];
export const CUPS = [
  { name: 'Sunset Cup', color: '#fb923c' },
  { name: 'Neon Cup', color: '#22d3ee' },
  { name: 'Dust Cup', color: '#fbbf24' },
];

// Build a runtime track from a definition (or a generated one).
function buildTrack(def) {
  const pts = sampleSpline(def.ctrl.map(([x, y]) => ({ x, y })));
  const n = pts.length;
  const cum = [0];
  for (let i = 1; i <= n; i++) cum.push(cum[i - 1] + dist(pts[i - 1].x, pts[i - 1].y, pts[i % n].x, pts[i % n].y));
  const total = cum[n];
  // Racing line: centerline smoothed + target speed from curvature.
  const lineSpeed = pts.map((p, i) => {
    const a = pts[(i - 6 + n) % n], b = pts[(i + 6) % n];
    const ang = Math.abs(wrapAngle(Math.atan2(b.y - p.y, b.x - p.x) - Math.atan2(p.y - a.y, p.x - a.x)));
    return clamp(430 - ang * 620, 150, 430); // px/s target
  });
  const checkpoints = [0.125, 0.375, 0.625, 0.875].map((f) => Math.floor(f * n));
  // Deterministic hazards from the track id hash.
  const hrng = makeRng(hashSeed(def.id || def.name));
  const pads = [0.2, 0.55, 0.8].map((f) => ({ prog: f, x: 0, y: 0 }));
  const slicks = [];
  const ramps = [];
  for (let k = 0; k < 3; k++) slicks.push({ prog: hrng.range(0.1, 0.95), off: hrng.range(-30, 30) });
  for (let k = 0; k < 2; k++) ramps.push({ prog: hrng.range(0.15, 0.9), off: 0 });
  const wet = [];
  for (let k = 0; k < (def.theme === 'city' ? 4 : 2); k++) wet.push({ prog: hrng.range(0.05, 0.95), len: hrng.range(0.03, 0.07) });
  const place = (prog, off) => {
    const idx = Math.floor(prog * n) % n;
    const p = pts[idx], q = pts[(idx + 1) % n];
    const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
    return { x: p.x + (-dy / L) * off, y: p.y + (dx / L) * off };
  };
  for (const pd of pads) Object.assign(pd, place(pd.prog, 0));
  for (const s of slicks) Object.assign(s, place(s.prog, s.off));
  for (const r of ramps) Object.assign(r, place(r.prog, 0));
  return { ...def, points: pts, cum, total, lineSpeed, checkpoints, pads, slicks, ramps, wet, width: def.width || 140 };
}

// ---------------------------------------------------------------- procedural
export function generateTrack(seed) {
  const rng = makeRng(seed);
  const cx = 1300, cy = 900;
  const n = rng.int(10, 14);
  const ctrl = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng.range(-0.12, 0.12);
    const r = rng.range(520, 820);
    ctrl.push({ x: cx + Math.cos(a) * r * 1.15, y: cy + Math.sin(a) * r * 0.85 });
  }
  const names = ['Ember Ring', 'Velvet Loop', 'Chrome Circuit', 'Midnight Oval', 'Comet Run', 'Aurora Bend'];
  const name = rng.pick(names) + ' ' + rng.int(2, 99);
  const width = rng.int(130, 170);
  const pts = sampleSpline(ctrl);
  const checkpoints = [0.125, 0.375, 0.625, 0.875].map((f) => Math.floor(f * pts.length));
  return { points: pts, width, checkpoints, name, ctrl, total: polylineLength(pts) };
}

export function validateTrack(track) {
  const issues = [];
  if (!track || !Array.isArray(track.points) || track.points.length < 8) issues.push('too few points');
  const pts = (track && track.points) || [];
  if (pts.length >= 8) {
    const first = pts[0], last = pts[pts.length - 1];
    if (dist(first.x, first.y, last.x, last.y) > (track.width || 140)) issues.push('not a closed loop');
    const len = polylineLength(pts);
    if (len < 2000) issues.push('track too short');
    if (len > 30000) issues.push('track too long');
    // Self-intersection test on a decimated polyline (skip neighbours).
    const step = 4;
    const dec = [];
    for (let i = 0; i < pts.length; i += step) dec.push(pts[i]);
    const m = dec.length;
    outer: for (let i = 0; i < m; i++) {
      for (let j = i + 2; j < m; j++) {
        if (i === 0 && j === m - 1) continue; // adjacent across the seam
        if (segIntersects(dec[i].x, dec[i].y, dec[(i + 1) % m].x, dec[(i + 1) % m].y,
          dec[j].x, dec[j].y, dec[(j + 1) % m].x, dec[(j + 1) % m].y)) {
          issues.push('self-intersection');
          break outer;
        }
      }
    }
  }
  if ((track && track.width) < 50) issues.push('corridor too narrow');
  if (!track || !Array.isArray(track.checkpoints) || track.checkpoints.length < 2) issues.push('missing checkpoints');
  return { ok: issues.length === 0, issues };
}

// Deterministic lap-time estimate for a given AI skill (0..1).
export function simulateLap(track, aiSkill = 0.8) {
  const pts = track.points || [];
  if (pts.length < 8) return 0;
  const len = polylineLength(pts);
  let turn = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - 4 + pts.length) % pts.length], b = pts[(i + 4) % pts.length];
    turn += Math.abs(wrapAngle(Math.atan2(b.y - pts[i].y, b.x - pts[i].x) - Math.atan2(pts[i].y - a.y, pts[i].x - a.x)));
  }
  const skill = clamp(aiSkill, 0, 1);
  const baseSpeed = 300 * (0.72 + 0.38 * skill); // px/s
  const cornerPenalty = 1 + (turn / (pts.length / 4)) * 0.55;
  return (len / baseSpeed) * cornerPenalty;
}

// ---------------------------------------------------------------- cars / AI
export const CARS = [
  { id: 'comet', name: 'Comet S', archetype: 'balanced', top: 400, accel: 300, grip: 1.0, drift: 1.0, mass: 1.0, color: '#22d3ee' },
  { id: 'viper', name: 'Viper GT', archetype: 'top speed', top: 460, accel: 260, grip: 0.92, drift: 0.9, mass: 1.05, color: '#f472b6' },
  { id: 'gecko', name: 'Gecko X', archetype: 'grip', top: 360, accel: 320, grip: 1.25, drift: 0.7, mass: 0.95, color: '#a3e635' },
  { id: 'slide', name: 'Slide King', archetype: 'drift', top: 380, accel: 290, grip: 0.8, drift: 1.45, mass: 0.95, color: '#fbbf24' },
  { id: 'rhino', name: 'Rhino Heavy', archetype: 'heavy', top: 370, accel: 270, grip: 1.05, drift: 0.85, mass: 1.5, color: '#f87171' },
  { id: 'wasp', name: 'Wasp R', archetype: 'agile', top: 390, accel: 340, grip: 1.1, drift: 1.1, mass: 0.8, color: '#a78bfa' },
];
export const PARTS = [
  { id: 'engine', name: 'Engine', desc: '+top speed & accel', max: 5, cost: (l) => 150 * (l + 1) },
  { id: 'tires', name: 'Tires', desc: '+grip', max: 5, cost: (l) => 120 * (l + 1) },
  { id: 'brakes', name: 'Brakes', desc: '+braking & stability', max: 5, cost: (l) => 100 * (l + 1) },
  { id: 'turbo', name: 'Turbo', desc: '+nitro power', max: 5, cost: (l) => 180 * (l + 1) },
  { id: 'weight', name: 'Weight Cut', desc: '-mass, +agility', max: 5, cost: (l) => 160 * (l + 1) },
];
export const AI_PERSONALITIES = [
  { id: 'aggressive', name: 'Vex', skill: 0.92, error: 0.05, aggro: 1.0, color: '#f87171' },
  { id: 'cautious', name: 'Mira', skill: 0.82, error: 0.02, aggro: 0.3, color: '#a3e635' },
  { id: 'drafter', name: 'Slip', skill: 0.86, error: 0.04, aggro: 0.6, color: '#22d3ee' },
  { id: 'late-braker', name: 'Brak', skill: 0.88, error: 0.06, aggro: 0.7, color: '#fbbf24' },
  { id: 'smooth', name: 'Aria', skill: 0.9, error: 0.02, aggro: 0.4, color: '#a78bfa' },
  { id: 'erratic', name: 'Jinx', skill: 0.8, error: 0.12, aggro: 0.8, color: '#f472b6' },
  { id: 'blocker', name: 'Wall', skill: 0.84, error: 0.03, aggro: 0.9, color: '#94a3b8' },
  { id: 'rookie', name: 'Pip', skill: 0.7, error: 0.09, aggro: 0.2, color: '#fde68a' },
];
// 7 AI opponents (player is 8th car); the 8th personality is the rival pool.
const RIVAL_ID = 'aggressive';

const GP_POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
const DAILY_MODIFIERS = [
  { id: 'rain', name: 'Rainy — low grip', grip: 0.8 },
  { id: 'nitro', name: 'Double nitro', nitroMul: 2 },
  { id: 'slick', name: 'Extra oil slicks', slicks: 3 },
  { id: 'grip', name: 'Sticky tires — high grip', grip: 1.15 },
];

function defaultBlob() {
  return {
    credits: 0, car: 'comet',
    upgrades: { engine: 0, tires: 0, brakes: 0, turbo: 0, weight: 0 },
    tuning: { gear: 0.5, downforce: 0.5, brakeBias: 0.5 },
    livery: { body: '#22d3ee', accent: '#f472b6', pattern: 'stripe' },
    bestLaps: {}, ghost: {}, cupProgress: {}, driftBest: 0, wins: 0, races: 0,
  };
}
const LIVERY_COLORS = ['#22d3ee', '#f472b6', '#a3e635', '#fbbf24', '#a78bfa', '#f87171', '#f8fafc', '#fb923c'];
const LIVERY_PATTERNS = ['stripe', 'flame', 'dots', 'plain'];

// Surface grip multipliers.
const SURFACE_GRIP = { asphalt: 1.0, dirt: 0.72, ice: 0.45, wet: 0.8 };

// ---------------------------------------------------------------- factory
export default function createGame() {
  let ctx = null, opts = null, canvas = null;
  let W = 960, H = 600;
  let save = null, blob = null, audio = null, input = null, rng = null;
  let settings = {};
  let particles = null, shake = null;
  let state = 'title'; // title|select|garage|howto|countdown|race|paused|results|cupstandings|victory
  let menuSel = 0, menuItems = [];
  let selectCtx = null; // {kind:'cup'|'track', mode}
  let garageRow = 0, garageCol = 0;
  let race = null; // active race state
  let cam = { x: 0, y: 0, zoom: 0.62 };
  let elapsed = 0, runStart = 0;
  let engineOsc = null, engineGain = null, engineFilter = null;
  let recorder = null, ghost = null;
  let listeners = [];
  let tiltSteer = 0, rainLevel = 0;
  let pendingClick = null;
  let touchState = { left: false, right: false, gas: false, brake: false, nitro: false, drift: false };
  let toast = (m) => { if (opts && opts.callbacks && opts.callbacks.onToast) opts.callbacks.onToast(m); };
  let tweens = [];
  let uiPulse = 0;

  function on(el, type, fn, o) {
    if (!el || typeof el.addEventListener !== 'function') return;
    el.addEventListener(type, fn, o);
    listeners.push([el, type, fn, o]);
  }

  function defaultSave() {
    return { settings: { reducedMotion: false, rubberBand: true, tiltSteering: false } };
  }

  // ---- car stats with upgrades + tuning applied
  function carStats(carDef) {
    const u = blob.upgrades;
    const t = blob.tuning;
    return {
      top: carDef.top * (1 + 0.05 * u.engine) * (1 + (t.gear - 0.5) * 0.24),
      accel: carDef.accel * (1 + 0.04 * u.engine) * (1 - 0.06 * u.weight),
      grip: carDef.grip * (1 + 0.06 * u.tires) * (1 + (t.downforce - 0.5) * 0.3),
      drift: carDef.drift * (1 + 0.05 * u.turbo),
      brake: 340 * (1 + 0.08 * u.brakes),
      mass: carDef.mass * (1 - 0.05 * u.weight),
      turboPow: 1 + 0.12 * u.turbo,
    };
  }

  function playerCarDef() {
    return CARS.find((c) => c.id === blob.car) || CARS[0];
  }

  // ---- track helpers
  function nearestIndex(track, x, y, hint) {
    const pts = track.points, n = pts.length;
    let best = hint || 0, bd = Infinity;
    for (let k = -24; k <= 24; k++) {
      const i = (((hint || 0) + k) % n + n) % n;
      const d = (pts[i].x - x) ** 2 + (pts[i].y - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    // Fallback full scan if far off (spawn / respawn).
    if (bd > 400 * 400) {
      for (let i = 0; i < n; i++) {
        const d = (pts[i].x - x) ** 2 + (pts[i].y - y) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    }
    return { idx: best, dist: Math.sqrt(bd) };
  }

  function trackProgress(track, car) {
    const { idx, dist: d } = nearestIndex(track, car.x, car.y, car.trackIdx);
    car.trackIdx = idx;
    const p = track.points[idx], q = track.points[(idx + 1) % track.points.length];
    const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
    const along = clamp(((car.x - p.x) * dx + (car.y - p.y) * dy) / L, 0, L);
    const lateral = ((car.x - p.x) * (-dy) + (car.y - p.y) * dx) / L;
    const frac = (track.cum[idx] + along) / track.total;
    return { idx, dist: d, lateral, frac, along: track.cum[idx] + along };
  }

  function surfaceAt(track, car, prog) {
    let grip = SURFACE_GRIP[track.surface] || 1;
    // Wet patches (city tracks + rain).
    for (const w of track.wet) {
      let f = prog.frac - w.prog; if (f < -0.5) f += 1; if (f > 0.5) f -= 1;
      if (f >= 0 && f < w.len) grip *= SURFACE_GRIP.wet;
    }
    if (race && race.raining) grip *= 0.85;
    if (race && race.modifier && race.modifier.grip) grip *= race.modifier.grip;
    // Ice patches on canyon tracks: shaded corners near 0.33 / 0.66.
    if (track.theme === 'canyon') {
      for (const f0 of [0.33, 0.66]) {
        let f = prog.frac - f0; if (f < -0.5) f += 1; if (f > 0.5) f -= 1;
        if (f >= 0 && f < 0.04) grip *= SURFACE_GRIP.ice / SURFACE_GRIP[track.surface];
      }
    }
    return grip;
  }

  function makeCar(def, stats, isPlayer, ai, gridSlot, track) {
    const n = track.points.length;
    const startIdx = 0;
    const p = track.points[startIdx];
    const q = track.points[1];
    const ang = Math.atan2(q.y - p.y, q.x - p.x);
    const back = 26 + gridSlot * 34;
    const side = (gridSlot % 2 === 0 ? -1 : 1) * 34;
    const fx = Math.cos(ang), fy = Math.sin(ang);
    return {
      def, stats, isPlayer, ai: ai || null,
      x: p.x - fx * back - fy * side, y: p.y - fy * back + fx * side,
      heading: ang, vx: 0, vy: 0, speed: 0, slip: 0,
      trackIdx: startIdx, lap: 1, progress: -back, totalProgress: -back,
      nextCp: 0, finished: false, finishTime: 0, lapStart: 0, lapTimes: [],
      bestLap: Infinity, lastLapMs: 0, position: gridSlot + 1,
      nitro: 60, nitroActive: false, driftCharge: 0, driftTier: 0, drifting: false,
      turboBoost: 0, driftScore: 0, chain: 0, chainTimer: 0, airTime: 0, spin: 0, spinVel: 0,
      offTrack: false, boostTimer: 0, slipstream: false, eliminated: false,
      color: isPlayer ? blob.livery.body : (ai ? ai.color : '#fff'),
      accent: isPlayer ? blob.livery.accent : '#111827',
      gridSlot, lastSplit: 0, weightShift: 0, stuckTimer: 0,
    };
  }

  function startRace(cfg) {
    const trackDef = cfg.track;
    const track = buildTrack(trackDef);
    const isFinal = cfg.cupIdx === 2 && cfg.raceIdx === 3;
    const diffMul = opts.difficulty === 'easy' ? 0.88 : opts.difficulty === 'hard' ? 1.06 : 1;
    const personalities = rng.shuffle(AI_PERSONALITIES.slice());
    const cars = [];
    const playerStats = carStats(playerCarDef());
    const player = makeCar(playerCarDef(), playerStats, true, null, 7, track);
    // 7 AI opponents; grid shuffled, player starts last.
    const aiGrid = [0, 1, 2, 3, 4, 5, 6];
    for (let i = 0; i < 7; i++) {
      const pers = personalities[i];
      const aiDef = CARS[i % CARS.length];
      const st = {
        top: aiDef.top * (0.94 + 0.1 * pers.skill) * diffMul,
        accel: aiDef.accel * (0.94 + 0.1 * pers.skill),
        grip: aiDef.grip, drift: aiDef.drift, brake: 340, mass: aiDef.mass, turboPow: 1,
      };
      cars.push(makeCar(aiDef, st, false, pers, aiGrid[i], track));
    }
    cars.push(player);
    race = {
      cfg, track, cars, player, mode: cfg.mode,
      laps: cfg.mode === 'drift' ? 99 : (cfg.laps || trackDef.laps || 3),
      time: 0, countdown: 3.6, started: false, over: false,
      raining: false, rainAt: cfg.mode === 'daily' && cfg.modifier && cfg.modifier.id === 'rain' ? 0 : rng.range(45, 110),
      rainChance: cfg.track.theme === 'coast' ? 0.5 : 0.35,
      modifier: cfg.modifier || null,
      standings: cfg.standings || null, cupIdx: cfg.cupIdx, raceIdx: cfg.raceIdx,
      results: null, eliminatedCount: 0, driftTimer: cfg.mode === 'drift' ? 90 : 0,
      elapsed: 0, xpEarned: 0, shardsEarned: 0, score: 0,
      ghostFrames: [], ghostBest: null, prevPos: 8, posFlash: 0,
      seed: opts.seed,
    };
    if (cfg.mode === 'tt') {
      const g = blob.ghost[cfg.track.id];
      if (g && g.frames) { ghost = createGhostPlayer(); ghost.load(g.frames); }
      recorder = createRecorder(); recorder.start(opts.seed);
    } else { recorder = null; ghost = null; }
    // Grid order: player last.
    race.player.trackIdx = 0;
    state = 'countdown';
    menuSel = 0;
    cam.zoom = Math.min(W / 1500, H / 950) * 1.15;
    cam.x = player.x; cam.y = player.y;
    if (audio && audio.music) audio.music.start(isFinal ? 'boss' : 'drift');
    if (audio && audio.music) audio.music.setIntensity(0.5);
    if (audio) audio.sfx('engineStart');
    startEngineHum();
    if (opts.callbacks && opts.callbacks.onEvent) opts.callbacks.onEvent({ type: 'raceStart', mode: cfg.mode, track: trackDef.id });
  }

  // ---- engine hum (RPM-driven sawtooth via synth building blocks)
  function startEngineHum() {
    stopEngineHum();
    try {
      if (!audio || !audio.synth || !audio.synth.ctx()) return;
      const ac = audio.synth.ctx();
      const bus = audio.synth.sfxBus ? audio.synth.sfxBus() : null;
      if (!ac || !bus) return;
      engineOsc = ac.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineFilter = ac.createBiquadFilter();
      engineFilter.type = 'lowpass'; engineFilter.frequency.value = 420;
      engineGain = ac.createGain(); engineGain.gain.value = 0.0;
      engineOsc.connect(engineFilter); engineFilter.connect(engineGain); engineGain.connect(bus);
      engineOsc.start();
      engineGain.gain.setTargetAtTime(0.045, ac.currentTime, 0.2);
    } catch (e) { engineOsc = null; }
  }
  function updateEngineHum() {
    if (!engineOsc || !race || !race.player) return;
    try {
      const ac = audio.synth.ctx();
      const ratio = clamp(Math.abs(race.player.speed) / Math.max(1, race.player.stats.top), 0, 1);
      const gear = 1 + Math.floor(ratio * 4); // 5 gears
      const inGear = (ratio * 5) % 1;
      const freq = 55 + gear * 22 + inGear * 55 + (race.player.drifting ? 18 : 0);
      engineOsc.frequency.setTargetAtTime(freq, ac.currentTime, 0.05);
      if (engineFilter) engineFilter.frequency.setTargetAtTime(320 + ratio * 900, ac.currentTime, 0.1);
      if (engineGain) engineGain.gain.setTargetAtTime(state === 'race' ? 0.045 + ratio * 0.03 : 0.02, ac.currentTime, 0.1);
    } catch (e) { /* ignore */ }
  }
  function stopEngineHum() {
    try {
      if (engineGain) engineGain.gain.setTargetAtTime(0, audio && audio.synth.ctx ? audio.synth.ctx().currentTime : 0, 0.05);
      if (engineOsc) { try { engineOsc.stop(); } catch (e) {} engineOsc = null; }
      engineGain = null; engineFilter = null;
    } catch (e) { engineOsc = null; }
  }

  // ---- physics
  function updateCar(car, dt, inputState) {
    const track = race.track;
    const st = car.stats;
    const prog = trackProgress(track, car);
    car.progress = prog.frac * track.total + (car.lap - 1) * track.total;
    car.totalProgress = car.progress;
    const gripBase = surfaceAt(track, car, prog) * st.grip;
    const fx = Math.cos(car.heading), fy = Math.sin(car.heading);
    let fSpeed = car.vx * fx + car.vy * fy;
    let lSpeed = -car.vx * fy + car.vy * fx;
    // Weight transfer: accel shifts weight back (less front grip on turn-in),
    // braking shifts forward (more turn-in grip, less rear stability).
    const throttle = inputState.throttle, brake = inputState.brake, steer = inputState.steer;
    car.weightShift = lerp(car.weightShift, throttle - brake, dt * 4);
    const steerGrip = gripBase * (1 - 0.12 * Math.max(0, car.weightShift)) * (1 + 0.1 * Math.max(0, -car.weightShift));

    // Airborne (jump): no grip, no steering.
    if (car.airTime > 0) {
      car.airTime -= dt;
      car.x += car.vx * dt; car.y += car.vy * dt;
      return;
    }
    // Spin-out (oil slick).
    if (car.spin > 0) {
      car.spin -= dt;
      car.heading += car.spinVel * dt;
      car.vx *= (1 - 1.2 * dt); car.vy *= (1 - 1.2 * dt);
      car.x += car.vx * dt; car.y += car.vy * dt;
      return;
    }

    const speedAbs = Math.abs(fSpeed);
    const steerAuthority = clamp(speedAbs / 90, 0, 1) * (1 - clamp(speedAbs / st.top, 0, 1) * 0.45);
    const maxSteer = 0.55;
    const steerAngle = steer * maxSteer * steerAuthority;
    const handbrake = inputState.drift;
    const drifting = handbrake && speedAbs > 120 && Math.abs(steer) > 0.15;
    car.drifting = drifting;

    // Yaw: heading follows steering; drift adds extra rotation (slip).
    const yawRate = (fSpeed / 95) * Math.tan(steerAngle) * (drifting ? 1.9 : 1.15);
    car.heading += yawRate * dt * (fSpeed >= 0 ? 1 : -1);
    car.slip = lerp(car.slip, drifting ? clamp(steer * 0.9, -1, 1) : lSpeed / 140, dt * 6);

    // Longitudinal forces.
    let accel = 0;
    if (throttle > 0) accel += st.accel * throttle * (1 - clamp(fSpeed / st.top, 0, 1) * 0.85);
    if (brake > 0) accel -= st.brake * brake * Math.sign(fSpeed || 1);
    if (throttle <= 0 && brake <= 0) accel -= fSpeed * 0.25; // engine braking / drag
    accel -= fSpeed * 0.12 * (1 / st.mass); // aero drag
    // Boost pads / nitro / mini-turbo.
    if (car.boostTimer > 0) { car.boostTimer -= dt; accel += 260; }
    if (inputState.nitro && car.nitro > 0 && fSpeed > 40) {
      car.nitroActive = true;
      car.nitro = Math.max(0, car.nitro - dt * 34 * (race.modifier && race.modifier.nitroMul ? race.modifier.nitroMul : 1) * 0.5);
      accel += 300 * st.turboPow;
    } else car.nitroActive = false;
    if (car.turboBoost > 0) { car.turboBoost -= dt; accel += 340 * st.turboPow; }

    fSpeed += accel * dt;
    fSpeed = clamp(fSpeed, -140, st.top * 1.25);

    // Lateral grip: lateral velocity decays toward slip; drifting keeps slip.
    const latGrip = drifting ? 1.1 * steerGrip : 5.2 * steerGrip;
    const targetLat = drifting ? steer * 120 * st.drift : 0;
    lSpeed = lerp(lSpeed, targetLat, clamp(latGrip * dt, 0, 1));

    // Drift charge (3 tiers) while drifting; release or nitro fires turbo.
    if (drifting) {
      car.driftCharge = Math.min(3, car.driftCharge + dt * (0.9 + Math.abs(car.slip) * 0.7));
      const tier = Math.floor(car.driftCharge);
      if (tier > car.driftTier) {
        car.driftTier = tier;
        if (car.isPlayer && audio) audio.sfx('drift');
      }
      car.driftScore += dt * 40 * (1 + car.driftTier * 0.6) * speedAbs / 200;
      car.chainTimer = 2.5;
      if (car.isPlayer) {
        const tierColor = ['#22d3ee', '#fb923c', '#a78bfa'][Math.max(0, car.driftTier - 1)] || '#22d3ee';
        if (rng.chance(0.5)) particles.spawn({ x: car.x - fx * 14, y: car.y - fy * 14, vx: (rng.next() - 0.5) * 40, vy: (rng.next() - 0.5) * 40, life: 0.5, size: 5, color: tierColor, shape: 'spark' });
        particles.spawn({ x: car.x - fx * 12, y: car.y - fy * 12, vx: (rng.next() - 0.5) * 20, vy: (rng.next() - 0.5) * 20, life: 0.7, size: 7, color: '#e5e7eb', drag: 2 });
      }
    } else if (car.driftCharge > 0.5) {
      // Releasing drift fires the mini-turbo.
      car.turboBoost = 0.35 + car.driftTier * 0.3;
      if (car.isPlayer && audio) audio.sfx('boost');
      if (car.isPlayer) particles.text(car.x, car.y - 26, 'TURBO x' + car.driftTier, { color: ['#22d3ee', '#fb923c', '#a78bfa'][car.driftTier - 1] || '#fff', size: 15 });
      car.driftCharge = 0; car.driftTier = 0;
    } else { car.driftCharge = Math.max(0, car.driftCharge - dt * 2); car.driftTier = 0; }
    if (car.chainTimer > 0) { car.chainTimer -= dt; if (car.chainTimer <= 0 && car.chain > 0) { car.chain = 0; } }

    // Nitro refill from drifting.
    if (drifting) car.nitro = Math.min(100, car.nitro + dt * 10);

    // Recompose velocity.
    const nfx = Math.cos(car.heading), nfy = Math.sin(car.heading);
    car.vx = nfx * fSpeed - nfy * lSpeed;
    car.vy = nfy * fSpeed + nfx * lSpeed;
    car.speed = fSpeed;
    car.x += car.vx * dt;
    car.y += car.vy * dt;

    // Soft wall: beyond half-width, push back along the normal + speed loss.
    const halfW = track.width / 2;
    if (Math.abs(prog.lateral) > halfW - 12) {
      const over = Math.abs(prog.lateral) - (halfW - 12);
      const dir = Math.sign(prog.lateral);
      const p = track.points[prog.idx], q = track.points[(prog.idx + 1) % track.points.length];
      const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
      const nx = -dy / L, ny = dx / L;
      car.x -= nx * dir * over; car.y -= ny * dir * over;
      // Kill outward velocity component.
      const outV = car.vx * nx * dir + car.vy * ny * dir;
      if (outV > 0) { car.vx -= nx * dir * outV * 0.9; car.vy -= ny * dir * outV * 0.9; }
      car.vx *= (1 - 0.25 * dt); car.vy *= (1 - 0.25 * dt);
      car.offTrack = true;
      if (car.isPlayer && speedAbs > 150 && rng.chance(0.3)) {
        shake.add(0.12);
        if (audio) audio.sfx('hit');
        particles.burst(car.x, car.y, { count: 6, color: '#fbbf24', speed: 90, life: 0.4, size: 3 });
      }
    } else car.offTrack = false;

    // Hazards: boost pads, oil slicks, ramps.
    for (const pd of track.pads) {
      if (dist(car.x, car.y, pd.x, pd.y) < 34 && car.boostTimer <= 0) {
        car.boostTimer = 0.9; car.nitro = Math.min(100, car.nitro + 12);
        if (car.isPlayer) { if (audio) audio.sfx('boost'); particles.burst(car.x, car.y, { count: 10, color: '#22d3ee', speed: 140, life: 0.4, size: 3, shape: 'spark' }); }
      }
    }
    for (const s of track.slicks) {
      if (dist(car.x, car.y, s.x, s.y) < 26 && car.spin <= 0 && car.airTime <= 0) {
        car.spin = 0.9; car.spinVel = (rng.next() > 0.5 ? 1 : -1) * 9;
        if (car.isPlayer) { if (audio) audio.sfx('hit'); shake.add(0.35); particles.text(car.x, car.y - 24, 'SPIN!', { color: '#f87171', size: 16 }); }
      }
    }
    for (const r of track.ramps) {
      if (dist(car.x, car.y, r.x, r.y) < 30 && car.airTime <= 0 && speedAbs > 200) {
        car.airTime = 0.7; car.nitro = Math.min(100, car.nitro + 8);
        if (car.isPlayer) { if (audio) audio.sfx('jump'); particles.text(car.x, car.y - 26, 'AIR!', { color: '#a3e635', size: 15 }); }
      }
    }
    // Checkpoint / lap logic.
    const cpIdx = track.checkpoints[car.nextCp % track.checkpoints.length];
    if (prog.idx >= cpIdx - 6 && prog.idx <= cpIdx + 6 && car.lap >= 1) {
      // Only advance when passing near the checkpoint index in order.
      const rel = ((prog.idx - cpIdx) % track.points.length + track.points.length) % track.points.length;
      if (rel < 12) car.nextCp++;
    }
    const startIdx = 0;
    const nearStart = ((prog.idx - startIdx) % track.points.length + track.points.length) % track.points.length;
    if (nearStart < 10 && car.nextCp >= track.checkpoints.length && (race.time - car.lapStart) > 2) {
      // Lap complete.
      const lapMs = Math.round((race.time - car.lapStart) * 1000);
      car.lapTimes.push(lapMs);
      if (lapMs < car.bestLap) car.bestLap = lapMs;
      car.lastLapMs = lapMs;
      car.lap++;
      car.lapStart = race.time;
      car.nextCp = 0;
      if (car.isPlayer) {
        if (audio) audio.sfx('wave');
        particles.text(car.x, car.y - 30, 'LAP ' + car.lap, { color: '#22d3ee', size: 18 });
        const best = blob.bestLaps[race.track.id];
        if (race.mode === 'tt' && (!best || lapMs < best)) {
          blob.bestLaps[race.track.id] = lapMs;
          if (audio) audio.sfx('highscore');
          toast('New best lap!');
        }
      }
      if (race.mode === 'elim') onEliminationLap(car);
      if (car.lap > race.laps && !car.finished) {
        car.finished = true; car.finishTime = race.time;
        if (car.isPlayer) finishRace();
      }
    }
    if (car.lapStart === 0 && race.started) car.lapStart = race.time;
    // Stuck detection: wedged against a wall (or spun into a corner) for
    // >2.5s while trying to drive -> respawn on the racing line.
    if (speedAbs < 25 && (throttle > 0 || !car.isPlayer)) car.stuckTimer = (car.stuckTimer || 0) + dt;
    else car.stuckTimer = 0;
    if (car.stuckTimer > 2.5) {
      car.stuckTimer = 0;
      const p = track.points[car.trackIdx], q = track.points[(car.trackIdx + 1) % track.points.length];
      car.x = p.x; car.y = p.y;
      car.heading = Math.atan2(q.y - p.y, q.x - p.x);
      car.vx = Math.cos(car.heading) * 60; car.vy = Math.sin(car.heading) * 60;
      car.speed = 60; car.spin = 0;
      if (car.isPlayer) {
        if (audio) audio.sfx('pickup');
        particles.text(car.x, car.y - 26, 'RESPAWN', { color: '#22d3ee', size: 14 });
        toast('Back on track!');
      }
      particles.burst(car.x, car.y, { count: 10, color: '#22d3ee', speed: 100, life: 0.4, size: 3 });
    }
  }

  function onEliminationLap(car) {
    if (!race || race.mode !== 'elim') return;
    // At each lap, the last-place unfinished car is eliminated.
    const alive = race.cars.filter((c) => !c.eliminated && !c.finished);
    alive.sort((a, b) => b.totalProgress - a.totalProgress);
    const last = alive[alive.length - 1];
    if (last) {
      last.eliminated = true;
      race.eliminatedCount++;
      if (last.isPlayer) { finishRace(); return; }
      if (audio) audio.sfx('explode');
      particles.burst(last.x, last.y, { count: 20, color: '#f87171', speed: 180, life: 0.7, size: 4 });
      toast(last.ai ? last.ai.name + ' eliminated!' : 'Eliminated!');
    }
  }

  // ---- AI driver
  function aiInput(car, dt) {
    const track = race.track;
    const pers = car.ai;
    const prog = trackProgress(track, car);
    const n = track.points.length;
    // Look-ahead point on the racing line, scaled by speed.
    const look = clamp(10 + Math.abs(car.speed) / 22, 10, 34);
    let ti = Math.floor(prog.idx + look) % n;
    // Error: personality wobble.
    const err = pers ? pers.error * 46 * rng.gaussian() : 0;
    let tx = track.points[ti].x, ty = track.points[ti].y;
    // Overtaking: if a slower car is ahead within range, offset laterally.
    let targetCar = null;
    for (const other of race.cars) {
      if (other === car || other.eliminated) continue;
      const d = dist(car.x, car.y, other.x, other.y);
      if (d < 110 && other.totalProgress > car.totalProgress - 40) {
        const rel = ((other.trackIdx - car.trackIdx) % n + n) % n;
        if (rel < 40) { targetCar = other; break; }
      }
    }
    let lateralOff = err;
    if (targetCar) {
      // Steer around: pick the side with more room.
      const p = track.points[prog.idx], q = track.points[(prog.idx + 1) % n];
      const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
      const side = ((targetCar.x - p.x) * (-dy) + (targetCar.y - p.y) * dx) / L;
      lateralOff = (side > 0 ? -1 : 1) * 55;
    }
    // Defending: rival (aggressive) blocks the inside when the player is behind.
    if (pers && pers.id === RIVAL_ID && race.player && !race.player.finished) {
      const gap = race.player.totalProgress - car.totalProgress;
      if (gap > -160 && gap < 60) {
        const p = track.points[prog.idx], q = track.points[(prog.idx + 1) % n];
        const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
        const pSide = ((race.player.x - p.x) * (-dy) + (race.player.y - p.y) * dx) / L;
        lateralOff = clamp(pSide * 0.7, -50, 50);
      }
    }
    if (lateralOff !== 0) {
      const p = track.points[ti], q = track.points[(ti + 1) % n];
      const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1;
      tx += (-dy / L) * lateralOff; ty += (dx / L) * lateralOff;
    }
    const desired = Math.atan2(ty - car.y, tx - car.x);
    const steer = clamp(wrapAngle(desired - car.heading) * 1.6, -1, 1);
    // Target speed from the racing line, personality skill, rubber band.
    let targetSpeed = track.lineSpeed[ti] * (0.86 + 0.2 * (pers ? pers.skill : 0.8));
    if (settings.rubberBand && race.player) {
      const gap = car.totalProgress - race.player.totalProgress;
      if (gap < -400) targetSpeed *= 1.06; // behind: catch up a touch
      if (gap > 500) targetSpeed *= 0.94;  // ahead: ease off a touch
    }
    if (opts.difficulty === 'easy') targetSpeed *= 0.9;
    if (opts.difficulty === 'hard') targetSpeed *= 1.05;
    const fSpeed = car.vx * Math.cos(car.heading) + car.vy * Math.sin(car.heading);
    let throttle = 0, brake = 0;
    if (fSpeed < targetSpeed) throttle = 1; else if (fSpeed > targetSpeed + 30) brake = 0.7;
    // Late-braker personality: brake later, harder.
    if (pers && pers.id === 'late-braker' && brake > 0) brake = 1;
    // Cautious: lift earlier into corners.
    if (pers && pers.id === 'cautious' && track.lineSpeed[ti] < 220) throttle = Math.min(throttle, 0.6);
    // AI drifts on tight corners if it is a drifter.
    const drift = pers && (pers.id === 'erratic' || pers.id === 'aggressive') && track.lineSpeed[ti] < 200 && fSpeed > 220 && Math.abs(steer) > 0.5;
    // AI nitro on straights when available.
    const nitro = fSpeed > 260 && track.lineSpeed[ti] > 380 && car.nitro > 40 && rng.chance(0.02);
    return { throttle, brake, steer, drift: !!drift, nitro: !!nitro };
  }

  // ---- car-car soft collisions
  function collideCars(dt) {
    const cars = race.cars.filter((c) => !c.eliminated);
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i], b = cars[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = 30;
        if (d > 0.01 && d < min) {
          const nx = dx / d, ny = dy / d;
          const overlap = (min - d) / 2;
          const ma = a.stats.mass, mb = b.stats.mass;
          const tot = ma + mb;
          a.x -= nx * overlap * (mb / tot) * 2; a.y -= ny * overlap * (mb / tot) * 2;
          b.x += nx * overlap * (ma / tot) * 2; b.y += ny * overlap * (ma / tot) * 2;
          // Exchange a bit of velocity along the normal.
          const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
          const rel = rvx * nx + rvy * ny;
          if (rel < 0) {
            const imp = -rel * 0.5;
            a.vx -= nx * imp * (mb / tot); a.vy -= ny * imp * (mb / tot);
            b.vx += nx * imp * (ma / tot); b.vy += ny * imp * (ma / tot);
          }
          if ((a.isPlayer || b.isPlayer) && Math.abs(rel) > 60) {
            shake.add(0.18);
            if (audio) audio.sfx('hit');
            particles.burst((a.x + b.x) / 2, (a.y + b.y) / 2, { count: 8, color: '#fbbf24', speed: 120, life: 0.4, size: 3, shape: 'spark' });
          }
        }
      }
    }
  }

  // ---- slipstream drafting
  function updateSlipstream(car) {
    car.slipstream = false;
    for (const other of race.cars) {
      if (other === car || other.eliminated) continue;
      const dx = other.x - car.x, dy = other.y - car.y;
      const d = Math.hypot(dx, dy);
      if (d < 90 && d > 20) {
        const fx = Math.cos(car.heading), fy = Math.sin(car.heading);
        const ahead = dx * fx + dy * fy;
        if (ahead > 0) {
          car.slipstream = true;
          car.nitro = Math.min(100, car.nitro + 0.25);
          // Small speed boost applied via extra accel in updateCar through boostTimer-like path:
          car.vx += fx * 6 * 0.016; car.vy += fy * 6 * 0.016;
        }
      }
    }
  }

  // ---- race flow
  function computePositions() {
    const alive = race.cars.filter((c) => !c.eliminated);
    const sorted = [...alive].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    sorted.forEach((c, i) => { c.position = i + 1; });
    return sorted;
  }

  function finishRace() {
    if (!race || race.over) return;
    race.over = true;
    const sorted = computePositions();
    const pos = race.player.position;
    const won = pos === 1;
    const mode = race.mode;
    let score = 0, xp = 0, shards = 0;
    if (mode === 'drift') {
      score = Math.round(race.player.driftScore);
      xp = 20 + Math.floor(score / 200);
      shards = Math.floor(score / 500);
      if (score > blob.driftBest) { blob.driftBest = score; if (audio) audio.sfx('highscore'); }
    } else if (mode === 'tt') {
      const best = race.player.bestLap === Infinity ? 0 : race.player.bestLap;
      score = best;
      xp = 25; shards = best ? 5 : 0;
      // Persist the ghost of this run if it beat the stored ghost's lap.
      const prevGhost = blob.ghost[race.track.id];
      if (best && (!prevGhost || best <= (prevGhost.bestLap || Infinity)) && race.ghostFrames.length > 10) {
        blob.ghost[race.track.id] = { bestLap: best, frames: race.ghostFrames };
      }
    } else {
      score = GP_POINTS[pos - 1] || 0;
      xp = 30 + (won ? 30 : 0) + (8 - pos) * 5;
      shards = won ? 15 : 5;
      if (won) blob.wins++;
      // Credits (garage currency).
      blob.credits += 40 + (8 - pos) * 15 + (mode === 'elim' ? 20 : 0);
    }
    blob.races++;
    race.score = score; race.xpEarned = xp; race.shardsEarned = shards;
    race.results = { sorted, pos, won, score, xp, shards };
    stopEngineHum();
    if (audio) audio.sfx(won ? 'victory' : 'defeat');
    if (audio && audio.music) audio.music.stop();
    if (won && race.cupIdx === 2 && race.raceIdx === 3) state = 'victory';
    else state = 'results';
    if (opts.callbacks) {
      if (opts.callbacks.addXP) opts.callbacks.addXP(xp);
      if (opts.callbacks.addShards) opts.callbacks.addShards(shards);
      if (opts.callbacks.recordRun) opts.callbacks.recordRun({ gameId: 'drift', score, seed: opts.seed, mode, position: pos });
      if (opts.callbacks.onGameOver) opts.callbacks.onGameOver({ score, position: pos, won });
      if (won && opts.callbacks.onVictory) opts.callbacks.onVictory({ score, mode });
    }
    // Grand Prix standings.
    if (mode === 'gp' && race.standings) {
      for (const c of sorted) {
        const key = c.isPlayer ? 'YOU' : c.ai.name;
        race.standings[key] = (race.standings[key] || 0) + (GP_POINTS[c.position - 1] || 0);
      }
      blob.cupProgress[race.cupIdx] = Math.max(blob.cupProgress[race.cupIdx] || 0, race.raceIdx + 1);
    }
    elapsed = race.time;
  }

  function nextGpRace() {
    const cupIdx = race.cupIdx, raceIdx = race.raceIdx;
    const cupTracks = TRACK_DEFS.filter((t) => t.cup === cupIdx);
    if (raceIdx + 1 < cupTracks.length) {
      startRace({ mode: 'gp', track: cupTracks[raceIdx + 1], cupIdx, raceIdx: raceIdx + 1, standings: race.standings });
    } else {
      state = 'cupstandings';
    }
  }

  function dailyConfig() {
    const seed = dailySeed(todayStr());
    const drng = makeRng(seed);
    const gen = generateTrack(seed);
    const valid = validateTrack(gen);
    const trackDef = valid.ok
      ? { id: 'daily-' + todayStr(), cup: 0, name: 'Daily: ' + gen.name, theme: 'city', surface: 'asphalt', width: gen.width, laps: 3, ctrl: gen.ctrl }
      : TRACK_DEFS[drng.int(0, TRACK_DEFS.length - 1)];
    const modifier = drng.pick(DAILY_MODIFIERS);
    return { trackDef, modifier, seed };
  }

  // ---- menus
  function titleItems() {
    return ['Grand Prix', 'Time Trial', 'Drift Attack', 'Elimination', 'Daily Race', 'Random Track', 'Garage', 'How to Play'];
  }
  function showTitle() {
    state = 'title'; menuItems = titleItems(); menuSel = 0;
    if (audio && audio.music) audio.music.stop();
    stopEngineHum();
  }
  function showSelect(kind, mode) {
    state = 'select'; selectCtx = { kind, mode }; menuSel = 0;
    if (kind === 'cup') menuItems = CUPS.map((c) => c.name);
    else if (kind === 'track') menuItems = TRACK_DEFS.map((t) => t.name + '  (' + CUPS[t.cup].name + ')');
    else menuItems = [];
  }
  function showGarage() { state = 'garage'; garageRow = 0; garageCol = 0; }
  function showHowto() { state = 'howto'; }

  function menuConfirm() {
    if (state === 'title') {
      const item = menuItems[menuSel];
      if (audio) audio.sfx('uiClick');
      if (item === 'Grand Prix') showSelect('cup', 'gp');
      else if (item === 'Time Trial') showSelect('track', 'tt');
      else if (item === 'Drift Attack') showSelect('track', 'drift');
      else if (item === 'Elimination') showSelect('track', 'elim');
      else if (item === 'Daily Race') {
        const d = dailyConfig();
        startRace({ mode: 'daily', track: d.trackDef, modifier: d.modifier, laps: 3 });
        toast('Daily modifier: ' + d.modifier.name);
      } else if (item === 'Random Track') {
        const gen = generateTrack(hashSeed('drift-random-' + Date.now()));
        const def = { id: 'random-' + gen.name, cup: 0, name: gen.name, theme: 'coast', surface: 'asphalt', width: gen.width, laps: 3, ctrl: gen.ctrl };
        startRace({ mode: 'race', track: def, laps: 3 });
      } else if (item === 'Garage') showGarage();
      else if (item === 'How to Play') showHowto();
    } else if (state === 'select') {
      if (audio) audio.sfx('uiClick');
      if (selectCtx.kind === 'cup') {
        const cupIdx = menuSel;
        const cupTracks = TRACK_DEFS.filter((t) => t.cup === cupIdx);
        startRace({ mode: 'gp', track: cupTracks[0], cupIdx, raceIdx: 0, standings: {} });
      } else {
        const track = TRACK_DEFS[menuSel];
        const mode = selectCtx.mode;
        startRace({ mode, track, laps: mode === 'drift' ? 99 : 3 });
      }
    } else if (state === 'howto') showTitle();
    else if (state === 'results') {
      if (audio) audio.sfx('uiClick');
      if (race && race.mode === 'gp' && race.raceIdx < 3) nextGpRace();
      else if (race && race.mode === 'gp') state = 'cupstandings';
      else showTitle();
    } else if (state === 'cupstandings' || state === 'victory') showTitle();
  }

  function menuBack() {
    if (state === 'select' || state === 'garage' || state === 'howto') showTitle();
    else if (state === 'results' || state === 'cupstandings' || state === 'victory') showTitle();
    else if (state === 'paused') { state = 'race'; if (audio) audio.duckMusic(1); if (audio && audio.music) audio.music.setIntensity(0.7); }
  }

  function garageAction(dir) {
    // Rows: 0 car select, 1-5 parts, 6-8 tuning, 9-11 livery.
    const row = garageRow;
    if (row === 0) {
      const idx = CARS.findIndex((c) => c.id === blob.car);
      const next = CARS[(idx + dir + CARS.length) % CARS.length];
      blob.car = next.id;
      if (audio) audio.sfx('uiClick');
    } else if (row >= 1 && row <= 5) {
      const part = PARTS[row - 1];
      if (dir > 0) {
        const lvl = blob.upgrades[part.id];
        if (lvl >= part.max) { if (audio) audio.sfx('error'); toast('Max level'); return; }
        const cost = part.cost(lvl);
        if (blob.credits < cost) { if (audio) audio.sfx('error'); toast('Need ' + cost + ' credits'); return; }
        blob.credits -= cost; blob.upgrades[part.id] = lvl + 1;
        if (audio) audio.sfx('purchase');
        toast(part.name + ' → Lv' + (lvl + 1));
      }
    } else if (row >= 6 && row <= 8) {
      const keys = ['gear', 'downforce', 'brakeBias'];
      const k = keys[row - 6];
      blob.tuning[k] = clamp(blob.tuning[k] + dir * 0.1, 0, 1);
      if (audio) audio.sfx('uiClick');
    } else if (row === 9) {
      const idx = LIVERY_COLORS.indexOf(blob.livery.body);
      blob.livery.body = LIVERY_COLORS[(idx + dir + LIVERY_COLORS.length) % LIVERY_COLORS.length];
      if (audio) audio.sfx('uiClick');
    } else if (row === 10) {
      const idx = LIVERY_COLORS.indexOf(blob.livery.accent);
      blob.livery.accent = LIVERY_COLORS[(idx + dir + LIVERY_COLORS.length) % LIVERY_COLORS.length];
      if (audio) audio.sfx('uiClick');
    } else if (row === 11) {
      const idx = LIVERY_PATTERNS.indexOf(blob.livery.pattern);
      blob.livery.pattern = LIVERY_PATTERNS[(idx + dir + LIVERY_PATTERNS.length) % LIVERY_PATTERNS.length];
      if (audio) audio.sfx('uiClick');
    }
  }

  function handleMenuKeys() {
    const up = input.pressed('ArrowUp') || input.pressed('KeyW');
    const down = input.pressed('ArrowDown') || input.pressed('KeyS');
    const left = input.pressed('ArrowLeft') || input.pressed('KeyA');
    const right = input.pressed('ArrowRight') || input.pressed('KeyD');
    const confirm = input.pressed('Enter') || input.pressed('Space') || input.actionPressed('action1');
    const back = input.pressed('Escape') || input.actionPressed('action2');
    if (state === 'garage') {
      const rows = 12;
      if (up) { garageRow = (garageRow - 1 + rows) % rows; if (audio) audio.sfx('uiHover'); }
      if (down) { garageRow = (garageRow + 1) % rows; if (audio) audio.sfx('uiHover'); }
      if (left) garageAction(-1);
      if (right) garageAction(1);
      if (confirm && garageRow >= 1 && garageRow <= 5) garageAction(1);
      if (back) showTitle();
      return;
    }
    if (up) { menuSel = (menuSel - 1 + menuItems.length) % Math.max(1, menuItems.length); if (audio) audio.sfx('uiHover'); }
    if (down) { menuSel = (menuSel + 1) % Math.max(1, menuItems.length); if (audio) audio.sfx('uiHover'); }
    if (confirm) menuConfirm();
    if (back) menuBack();
    if (state === 'howto' && confirm) showTitle();
  }

  // ---- race input (keyboard + gamepad + touch + tilt)
  function readRaceInput() {
    let steer = 0, throttle = 0, brake = 0;
    if (input) {
      steer += input.axisX();
      if (input.padAxis) steer += input.padAxis(0) * 0.7;
      steer = clamp(steer + tiltSteer, -1, 1);
      const ay = input.axisY();
      if (ay < 0) throttle = -ay;
      if (ay > 0) brake = ay;
      if (input.padTrigger) {
        throttle = Math.max(throttle, input.padTrigger(7));
        brake = Math.max(brake, input.padTrigger(6));
      }
      if (input.actionDown && input.actionDown('action1')) throttle = Math.max(throttle, 1);
    }
    if (touchState.left) steer -= 1;
    if (touchState.right) steer += 1;
    if (touchState.gas) throttle = 1;
    if (touchState.brake) brake = 1;
    steer = clamp(steer, -1, 1);
    const nitro = (input && input.actionDown && input.actionDown('action1')) || touchState.nitro || (input && input.padButton && input.padButton(0));
    const drift = (input && input.actionDown && input.actionDown('action2')) || touchState.drift || (input && input.padButton && input.padButton(1));
    return { steer, throttle, brake, nitro: !!nitro, drift: !!drift };
  }

  function updateRace(dt) {
    if (!race) return;
    if (state === 'countdown') {
      race.countdown -= dt;
      const prev = Math.ceil(race.countdown + dt);
      const cur = Math.ceil(race.countdown);
      if (cur !== prev && cur > 0 && audio) audio.sfx('countTick');
      if (race.countdown <= 0) {
        state = 'race'; race.started = true; race.time = 0;
        for (const c of race.cars) c.lapStart = 0;
        if (audio) audio.sfx('go');
        if (audio && audio.music) audio.music.setIntensity(0.8);
      }
      return;
    }
    if (state !== 'race') return;
    race.time += dt; race.elapsed = race.time;
    // Weather: rain can start mid-race.
    if (!race.raining && race.time > race.rainAt && rng.chance(0.5)) {
      race.raining = true;
      toast('Rain! Grip is down — be careful');
      if (audio) audio.sfx('wave');
      rainLevel = 1;
    }
    if (race.raining) rainLevel = Math.min(1, rainLevel + dt * 0.2);
    // Drift Attack timer.
    if (race.mode === 'drift') {
      race.driftTimer -= dt;
      if (race.driftTimer <= 0) { race.player.finished = true; finishRace(); return; }
    }
    const pInput = readRaceInput();
    // Player.
    if (!race.player.finished && !race.player.eliminated) updateCar(race.player, dt, pInput);
    // AI.
    for (const c of race.cars) {
      if (c.isPlayer || c.finished || c.eliminated) continue;
      updateCar(c, dt, aiInput(c, dt));
    }
    collideCars(dt);
    for (const c of race.cars) if (!c.finished && !c.eliminated) updateSlipstream(c);
    computePositions();
    // Position-change pop-ups.
    if (race.player.position !== race.prevPos) {
      const better = race.player.position < race.prevPos;
      race.prevPos = race.player.position;
      race.posFlash = 1;
      particles.text(race.player.x, race.player.y - 34, 'P' + race.player.position, { color: better ? '#a3e635' : '#f87171', size: 18 });
      if (audio) audio.sfx(better ? 'pickup' : 'hit');
    }
    race.posFlash = Math.max(0, race.posFlash - dt);
    // Ghost recording (time trial): snapshot every 3rd step.
    if (race.mode === 'tt' && recorder && race.player && !race.player.finished) {
      if (Math.floor(race.time * 60) % 3 === 0) {
        race.ghostFrames.push({ t: race.time, x: race.player.x, y: race.player.y, heading: race.player.heading });
      }
    }
    if (ghost) ghost.update(dt);
    // Speed lines + drift smoke handled in render via player state.
    updateEngineHum();
    if (audio && audio.music) audio.music.setIntensity(clamp(0.5 + Math.abs(race.player.speed) / 500, 0, 1));
    // Camera follows player.
    const targetZoom = Math.min(W / 1500, H / 950) * 1.15;
    cam.zoom = lerp(cam.zoom, targetZoom, dt * 2);
    cam.x = lerp(cam.x, race.player.x, dt * 5);
    cam.y = lerp(cam.y, race.player.y, dt * 5);
    // Escape / pause.
    if (input && (input.pressed('Escape') || input.pressed('KeyP'))) {
      state = 'paused';
      if (opts.callbacks && opts.callbacks.onPause) opts.callbacks.onPause(true);
      if (audio) audio.duckMusic(0.3);
      stopEngineHum();
    }
  }

  function updateMenus(dt) {
    uiPulse += dt;
    for (const tw of tweens) tw.update(dt);
    tweens = tweens.filter((t) => !t.done);
    // Mouse / touch click on menu buttons.
    if (pendingClick) {
      const c = pendingClick; pendingClick = null;
      handleClick(c.x, c.y);
    }
    handleMenuKeys();
  }

  function handleClick(x, y) {
    // Menu items are drawn as a vertical list; hit-test them.
    const items = state === 'title' || state === 'select' ? menuItems : null;
    if (!items) return;
    const startY = H * 0.34;
    for (let i = 0; i < items.length; i++) {
      const iy = startY + i * 34;
      if (x > W / 2 - 220 && x < W / 2 + 220 && y > iy - 15 && y < iy + 17) {
        menuSel = i; menuConfirm(); return;
      }
    }
  }

  // ---- touch controls (canvas listeners, removed in destroy)
  function logicalPos(e) {
    if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return { x: 0, y: 0 };
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }
  function touchButtonsAt(x, y) {
    // Returns button name hit, or null.
    const btns = [
      { n: 'left', x: 30, y: H - 110, w: 64, h: 64 },
      { n: 'right', x: 110, y: H - 110, w: 64, h: 64 },
      { n: 'gas', x: W - 180, y: H - 110, w: 70, h: 64 },
      { n: 'brake', x: W - 96, y: H - 110, w: 70, h: 64 },
      { n: 'nitro', x: W - 180, y: H - 190, w: 70, h: 56 },
      { n: 'drift', x: W - 96, y: H - 190, w: 70, h: 56 },
    ];
    for (const b of btns) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.n;
    return null;
  }
  function onTouchStart(e) {
    if (!e || !e.changedTouches) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    for (const t of e.changedTouches) {
      const p = logicalPos(t);
      const b = touchButtonsAt(p.x, p.y);
      if (b) { touchState[b] = true; if (input && input.touchButton) input.touchButton(b, true); }
      else pendingClick = { x: p.x, y: p.y };
    }
  }
  function onTouchEnd(e) {
    if (!e || !e.changedTouches) return;
    for (const t of e.changedTouches) {
      const p = logicalPos(t);
      const b = touchButtonsAt(p.x, p.y);
      if (b) { touchState[b] = false; if (input && input.touchButton) input.touchButton(b, false); }
    }
    // Clear all touch buttons on full release (multi-touch safety).
    if (e.touches && e.touches.length === 0) {
      for (const k of Object.keys(touchState)) touchState[k] = false;
    }
  }
  function onPointerDown(e) {
    if (!e) return;
    const p = logicalPos(e);
    pendingClick = { x: p.x, y: p.y };
  }
  function onOrientation(e) {
    if (!e || typeof e.gamma !== 'number') return;
    tiltSteer = clamp(e.gamma / 30, -1, 1);
  }

  // ---- rendering
  function themeColors(theme) {
    if (theme === 'city') return { bg: '#0b1020', road: '#1f2937', edge: '#22d3ee', dash: '#fbbf24', ground: '#111827' };
    if (theme === 'canyon') return { bg: '#1c1410', road: '#7c4a2d', edge: '#fbbf24', dash: '#fef3c7', ground: '#292018' };
    return { bg: '#160f1e', road: '#3b2d4d', edge: '#fb923c', dash: '#fde68a', ground: '#241a2e' };
  }

  function drawCar(c, isGhost) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.heading);
    if (isGhost) ctx.globalAlpha = 0.45;
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(2, 3, 17, 10, 0, 0, TAU); ctx.fill();
    // Body.
    ctx.fillStyle = c.color;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.5;
    roundRect(-17, -9, 34, 18, 6); ctx.fill(); ctx.stroke();
    // Livery pattern.
    ctx.fillStyle = c.accent;
    if (!c.isPlayer || blob.livery.pattern === 'stripe') { ctx.fillRect(-4, -9, 6, 18); }
    else if (blob.livery.pattern === 'flame') { ctx.beginPath(); ctx.moveTo(10, -9); ctx.lineTo(17, 0); ctx.lineTo(10, 9); ctx.closePath(); ctx.fill(); }
    else if (blob.livery.pattern === 'dots') { ctx.beginPath(); ctx.arc(6, -4, 2.5, 0, TAU); ctx.arc(6, 4, 2.5, 0, TAU); ctx.fill(); }
    // Windshield + rear.
    ctx.fillStyle = 'rgba(15,23,42,0.85)';
    roundRect(4, -7, 8, 14, 3); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(-15, -8, 3, 16);
    // Wheels.
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-12, -11, 8, 4); ctx.fillRect(-12, 7, 8, 4);
    ctx.fillRect(6, -11, 8, 4); ctx.fillRect(6, 7, 8, 4);
    // Drift tier sparks.
    if (c.drifting && c.driftTier > 0) {
      ctx.fillStyle = ['#22d3ee', '#fb923c', '#a78bfa'][c.driftTier - 1];
      ctx.beginPath(); ctx.arc(-16, 0, 4 + c.driftTier * 1.5, 0, TAU); ctx.fill();
    }
    // Airborne: lift shadow scale.
    ctx.restore();
    if (c.airTime > 0) {
      ctx.save(); ctx.globalAlpha = 0.5; ctx.fillStyle = '#fff';
      ctx.font = '900 11px Arial Black, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('AIR', c.x, c.y - 26); ctx.restore();
    }
    // Name tag for AI.
    if (c.ai && !isGhost) {
      ctx.save(); ctx.font = '700 10px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillText(c.ai.name, c.x, c.y - 20); ctx.restore();
    }
    if (c.isPlayer) {
      ctx.save(); ctx.strokeStyle = '#a3e635'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, 24, 0, TAU); ctx.stroke(); ctx.restore();
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawTrack() {
    const track = race.track;
    const col = themeColors(track.theme);
    const pts = track.points;
    // Ground.
    ctx.fillStyle = col.ground;
    ctx.fillRect(cam.x - W / cam.zoom, cam.y - H / cam.zoom, (W / cam.zoom) * 2, (H / cam.zoom) * 2);
    // Road: outer edge, asphalt, center dashes.
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
    };
    ctx.strokeStyle = col.edge; ctx.lineWidth = track.width + 10; path(); ctx.stroke();
    ctx.strokeStyle = col.road; ctx.lineWidth = track.width; path(); ctx.stroke();
    // Dirt patches on canyon: inner lighter band.
    if (track.theme === 'canyon') {
      ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = track.width * 0.6; path(); ctx.stroke();
    }
    // Center dashes.
    ctx.strokeStyle = col.dash; ctx.lineWidth = 3; ctx.setLineDash([18, 26]);
    path(); ctx.stroke(); ctx.setLineDash([]);
    // Wet patches.
    ctx.fillStyle = 'rgba(56,189,248,0.25)';
    for (const w of track.wet) {
      const idx = Math.floor(w.prog * pts.length);
      ctx.beginPath(); ctx.arc(pts[idx].x, pts[idx].y, track.width * 0.32, 0, TAU); ctx.fill();
    }
    // Start line.
    const p0 = pts[0], p1 = pts[1];
    const dx = p1.x - p0.x, dy = p1.y - p0.y, L = Math.hypot(dx, dy) || 1;
    ctx.save(); ctx.translate(p0.x, p0.y); ctx.rotate(Math.atan2(dy, dx));
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#0f172a' : '#f8fafc';
      ctx.fillRect(-4, -track.width / 2 + i * (track.width / 8), 8, track.width / 8);
    }
    ctx.restore();
    // Boost pads.
    for (const pd of track.pads) {
      ctx.save(); ctx.translate(pd.x, pd.y);
      ctx.fillStyle = '#22d3ee'; ctx.globalAlpha = 0.8 + 0.2 * Math.sin(uiPulse * 6);
      ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#0f172a';
      ctx.font = '900 13px Arial Black, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('»', 0, 0); ctx.restore();
    }
    // Oil slicks.
    for (const s of track.slicks) {
      ctx.fillStyle = 'rgba(15,23,42,0.9)';
      ctx.beginPath(); ctx.ellipse(s.x, s.y, 20, 13, 0.4, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(168,85,247,0.5)';
      ctx.beginPath(); ctx.ellipse(s.x - 4, s.y - 3, 8, 5, 0.4, 0, TAU); ctx.fill();
    }
    // Ramps.
    for (const r of track.ramps) {
      ctx.fillStyle = '#fbbf24';
      ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(0.5);
      ctx.fillRect(-16, -10, 32, 20); ctx.restore();
      ctx.fillStyle = '#0f172a'; ctx.font = '900 11px Arial Black, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('JUMP', r.x, r.y + 4);
    }
    // Ghost.
    if (ghost) {
      const g = ghost.sample();
      if (g) drawCar({ ...g, color: '#e5e7eb', accent: '#22d3ee', isPlayer: false, ai: null, drifting: false, driftTier: 0, airTime: 0, heading: g.heading || 0 }, true);
    }
    // Cars sorted by y for a hint of depth.
    const sorted = [...race.cars].filter((c) => !c.eliminated).sort((a, b) => a.y - b.y);
    for (const c of sorted) drawCar(c);
    // Speed lines.
    const p = race.player;
    if (Math.abs(p.speed) > 300 && !settings.reducedMotion) {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * TAU, r0 = 60 + Math.random() * 60;
        const x = p.x + Math.cos(a) * r0, y = p.y + Math.sin(a) * r0;
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x - Math.cos(p.heading) * 26, y - Math.sin(p.heading) * 26); ctx.stroke();
      }
    }
    // Rain.
    if (race.raining && rainLevel > 0) {
      ctx.strokeStyle = 'rgba(147,197,253,' + (0.35 * rainLevel) + ')'; ctx.lineWidth = 1;
      const vw = W / cam.zoom, vh = H / cam.zoom;
      for (let i = 0; i < 40; i++) {
        const rx = cam.x - vw / 2 + ((i * 137 + race.time * 900) % vw);
        const ry = cam.y - vh / 2 + ((i * 89 + race.time * 1400) % vh);
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 6, ry + 16); ctx.stroke();
      }
    }
  }

  function drawMinimap() {
    const track = race.track;
    const mw = 150, mh = 96, mx = W - mw - 14, my = 14;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = 'rgba(2,6,23,0.7)';
    roundRect(mx - 6, my - 6, mw + 12, mh + 12, 10); ctx.fill();
    // Bounds.
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of track.points) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    const sx = (x) => mx + ((x - minX) / (maxX - minX)) * mw;
    const sy = (y) => my + ((y - minY) / (maxY - minY)) * mh;
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath();
    track.points.forEach((p, i) => { if (i === 0) ctx.moveTo(sx(p.x), sy(p.y)); else ctx.lineTo(sx(p.x), sy(p.y)); });
    ctx.closePath(); ctx.stroke();
    for (const c of race.cars) {
      if (c.eliminated) continue;
      ctx.fillStyle = c.isPlayer ? '#a3e635' : c.color;
      ctx.beginPath(); ctx.arc(sx(c.x), sy(c.y), c.isPlayer ? 5 : 3.5, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function fmtMs(ms) {
    if (!ms || !isFinite(ms)) return '--:--.---';
    const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), mm = Math.floor(ms % 1000);
    return m + ':' + String(s).padStart(2, '0') + '.' + String(mm).padStart(3, '0');
  }
  function fmtTime(sec) {
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
    return m + ':' + String(s).padStart(2, '0');
  }

  function drawHUD() {
    const p = race.player;
    ctx.save();
    // Top-left: position + lap.
    ctx.fillStyle = 'rgba(2,6,23,0.75)';
    roundRect(12, 12, 170, 86, 12); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = '900 30px Arial Black, sans-serif';
    ctx.fillText('P' + p.position + '/8', 24, 46);
    ctx.font = '700 14px system-ui, sans-serif'; ctx.fillStyle = '#cbd5e1';
    if (race.mode === 'drift') ctx.fillText('DRIFT  ' + Math.round(p.driftScore), 24, 68);
    else ctx.fillText('LAP ' + Math.min(p.lap, race.laps) + '/' + race.laps, 24, 68);
    ctx.fillText(fmtTime(race.time), 24, 88);
    if (race.mode === 'drift') {
      ctx.fillStyle = '#fbbf24'; ctx.font = '900 16px Arial Black, sans-serif';
      ctx.fillText(fmtTime(Math.max(0, race.driftTimer)), 120, 46);
    }
    if (race.raining) { ctx.fillStyle = '#93c5fd'; ctx.font = '700 12px system-ui, sans-serif'; ctx.fillText('RAIN — LOW GRIP', 24, 106); }
    // Lap / split times.
    ctx.fillStyle = 'rgba(2,6,23,0.75)';
    roundRect(12, 108, 170, 64, 12); ctx.fill();
    ctx.fillStyle = '#cbd5e1'; ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('LAST  ' + fmtMs(p.lastLapMs), 24, 130);
    ctx.fillText('BEST  ' + fmtMs(p.bestLap), 24, 150);
    const trackBest = blob.bestLaps[race.track.id];
    ctx.fillStyle = trackBest ? '#a3e635' : '#64748b';
    ctx.fillText('TRACK ' + fmtMs(trackBest), 24, 168);
    drawMinimap();
    // Speedometer (bottom-right, above touch buttons area offset).
    const kmh = Math.round(Math.abs(p.speed) * 0.55);
    ctx.fillStyle = 'rgba(2,6,23,0.75)';
    roundRect(W - 190, H - 96, 178, 84, 12); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 32px Arial Black, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText(String(kmh), W - 60, H - 40);
    ctx.font = '700 12px system-ui, sans-serif'; ctx.fillStyle = '#94a3b8';
    ctx.fillText('km/h', W - 28, H - 40);
    // Nitro bar.
    ctx.fillStyle = '#1e293b'; roundRect(W - 178, H - 26, 154, 10, 5); ctx.fill();
    ctx.fillStyle = p.nitroActive ? '#f472b6' : '#22d3ee';
    roundRect(W - 178, H - 26, 154 * (p.nitro / 100), 10, 5); ctx.fill();
    ctx.fillStyle = '#cbd5e1'; ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('NITRO', W - 178, H - 32);
    // Drift tier indicator (bottom-left, above touch buttons).
    if (p.driftCharge > 0.05 || p.drifting) {
      const tiers = ['#22d3ee', '#fb923c', '#a78bfa'];
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i < p.driftTier ? tiers[i] : '#1e293b';
        ctx.beginPath(); ctx.arc(40 + i * 30, H - 130, 12, 0, TAU); ctx.fill();
        ctx.fillStyle = '#0f172a'; ctx.font = '900 11px Arial Black, sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(String(i + 1), 40 + i * 30, H - 126);
      }
      ctx.fillStyle = '#fff'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText('DRIFT x' + Math.max(1, p.driftTier), 30, H - 152);
    }
    if (p.slipstream) {
      ctx.fillStyle = '#a3e635'; ctx.font = '900 14px Arial Black, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('SLIPSTREAM!', W / 2, 110);
    }
    if (race.posFlash > 0) {
      ctx.globalAlpha = race.posFlash;
      ctx.fillStyle = p.position <= 3 ? '#a3e635' : '#f87171';
      ctx.font = '900 40px Arial Black, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('P' + p.position, W / 2, 90);
      ctx.globalAlpha = 1;
    }
    // Countdown.
    if (state === 'countdown') {
      const n = Math.ceil(race.countdown);
      ctx.fillStyle = 'rgba(2,6,23,0.45)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = n > 0 ? '#fbbf24' : '#a3e635';
      ctx.font = '900 96px Arial Black, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(n > 0 ? String(n) : 'GO!', W / 2, H / 2);
      ctx.font = '700 18px system-ui, sans-serif'; ctx.fillStyle = '#e2e8f0';
      ctx.fillText(race.track.name + '  •  ' + race.laps + ' laps', W / 2, H / 2 + 70);
      ctx.textBaseline = 'alphabetic';
    }
    // Touch buttons.
    drawTouchButtons();
    ctx.restore();
  }

  function drawTouchButtons() {
    const btns = [
      { n: 'left', label: '◀', x: 30, y: H - 110, w: 64, h: 64 },
      { n: 'right', label: '▶', x: 110, y: H - 110, w: 64, h: 64 },
      { n: 'gas', label: 'GAS', x: W - 180, y: H - 110, w: 70, h: 64 },
      { n: 'brake', label: 'BRK', x: W - 96, y: H - 110, w: 70, h: 64 },
      { n: 'nitro', label: 'NITRO', x: W - 180, y: H - 190, w: 70, h: 56 },
      { n: 'drift', label: 'DRIFT', x: W - 96, y: H - 190, w: 70, h: 56 },
    ];
    ctx.save();
    for (const b of btns) {
      const active = touchState[b.n];
      ctx.globalAlpha = active ? 0.85 : 0.45;
      ctx.fillStyle = b.n === 'nitro' ? '#22d3ee' : b.n === 'drift' ? '#fbbf24' : '#334155';
      roundRect(b.x, b.y, b.w, b.h, 12); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff'; ctx.font = '900 14px Arial Black, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
    }
    ctx.restore();
    ctx.textBaseline = 'alphabetic';
  }

  function panel(title) {
    ctx.save();
    ctx.fillStyle = 'rgba(2,6,23,0.82)';
    roundRect(W / 2 - 320, 60, 640, H - 120, 18); ctx.fill();
    ctx.strokeStyle = 'rgba(34,211,238,0.5)'; ctx.lineWidth = 1.5;
    roundRect(W / 2 - 320, 60, 640, H - 120, 18); ctx.stroke();
    ctx.fillStyle = '#22d3ee'; ctx.font = '900 30px Arial Black, sans-serif';
    ctx.textAlign = 'center'; ctx.fillText(title, W / 2, 104);
    ctx.restore();
  }

  function menuList(items, sel, y0) {
    ctx.save();
    ctx.textAlign = 'center';
    items.forEach((it, i) => {
      const y = y0 + i * 34;
      const isSel = i === sel;
      if (isSel) {
        ctx.fillStyle = 'rgba(34,211,238,0.18)';
        roundRect(W / 2 - 220, y - 15, 440, 30, 8); ctx.fill();
        ctx.fillStyle = '#22d3ee';
      } else ctx.fillStyle = '#e2e8f0';
      ctx.font = (isSel ? '900 17px' : '700 15px') + ' system-ui, sans-serif';
      ctx.fillText(it, W / 2, y + 5);
    });
    ctx.restore();
  }

  function drawTitle() {
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
    // Animated background: moving diagonal stripes + particles.
    ctx.save();
    ctx.globalAlpha = 0.08;
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#22d3ee' : '#f472b6';
      const x = ((i * 180 + uiPulse * 40) % (W + 200)) - 100;
      ctx.save(); ctx.translate(x, 0); ctx.rotate(0.5); ctx.fillRect(0, -100, 40, H + 200); ctx.restore();
    }
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fbbf24'; ctx.font = '900 54px Arial Black, sans-serif';
    ctx.fillText('APEX DRIFT', W / 2, 110);
    ctx.fillStyle = '#22d3ee'; ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText('TOP-DOWN ARCADE RACER  •  12 TRACKS  •  3 CUPS', W / 2, 140);
    ctx.fillStyle = '#94a3b8'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('Credits: ' + blob.credits + '   •   Wins: ' + blob.wins + '   •   Races: ' + blob.races + '   •   Best drift: ' + blob.driftBest, W / 2, 168);
    menuList(menuItems, menuSel, H * 0.34);
    ctx.fillStyle = '#64748b'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('WASD / Arrows — steer & throttle   •   J — nitro   •   K — drift   •   Enter — select   •   Esc — back', W / 2, H - 28);
    ctx.fillText('Touch: on-screen buttons   •   Tilt steering in Settings', W / 2, H - 10);
  }

  function drawSelect() {
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
    panel(selectCtx && selectCtx.kind === 'cup' ? 'CHOOSE A CUP' : 'CHOOSE A TRACK');
    menuList(menuItems, menuSel, 150);
    if (selectCtx && selectCtx.kind === 'track') {
      const t = TRACK_DEFS[menuSel];
      if (t) {
        ctx.textAlign = 'center'; ctx.fillStyle = '#94a3b8'; ctx.font = '700 14px system-ui, sans-serif';
        ctx.fillText(t.surface.toUpperCase() + '  •  width ' + t.width + '  •  ' + t.laps + ' laps  •  best lap ' + fmtMs(blob.bestLaps[t.id]), W / 2, H - 60);
      }
    }
    if (selectCtx && selectCtx.kind === 'cup') {
      const cupTracks = TRACK_DEFS.filter((t) => t.cup === menuSel);
      ctx.textAlign = 'center'; ctx.fillStyle = '#94a3b8'; ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillText(cupTracks.map((t) => t.name).join('  •  '), W / 2, H - 60);
      ctx.fillText('Progress: race ' + ((blob.cupProgress[menuSel] || 0) + 1) + ' of 4', W / 2, H - 38);
    }
  }

  function drawGarage() {
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
    panel('GARAGE');
    const car = playerCarDef();
    const st = carStats(car);
    ctx.textAlign = 'left';
    const rows = [
      { label: 'Car: ' + car.name + '  (' + car.archetype + ')', val: '◀ ▶ to switch' },
      ...PARTS.map((p) => ({ label: p.name + '  Lv' + blob.upgrades[p.id] + '/' + p.max + '  — ' + p.desc, val: blob.upgrades[p.id] >= p.max ? 'MAX' : blob.credits + 'cr / ' + p.cost(blob.upgrades[p.id]) + 'cr' })),
      { label: 'Gear ratio', val: sliderBar(blob.tuning.gear) },
      { label: 'Downforce', val: sliderBar(blob.tuning.downforce) },
      { label: 'Brake bias', val: sliderBar(blob.tuning.brakeBias) },
      { label: 'Body color', val: blob.livery.body },
      { label: 'Accent color', val: blob.livery.accent },
      { label: 'Pattern', val: blob.livery.pattern },
    ];
    rows.forEach((r, i) => {
      const y = 140 + i * 30;
      const isSel = i === garageRow;
      if (isSel) { ctx.fillStyle = 'rgba(34,211,238,0.18)'; roundRect(W / 2 - 300, y - 16, 600, 26, 8); ctx.fill(); }
      ctx.fillStyle = isSel ? '#22d3ee' : '#e2e8f0';
      ctx.font = (isSel ? '900 15px' : '700 14px') + ' system-ui, sans-serif';
      ctx.fillText(r.label, W / 2 - 290, y + 4);
      ctx.fillStyle = '#94a3b8'; ctx.textAlign = 'right';
      ctx.fillText(r.val, W / 2 + 290, y + 4);
      ctx.textAlign = 'left';
    });
    // Car preview + stats.
    ctx.save();
    ctx.translate(W / 2, H - 78);
    ctx.fillStyle = blob.livery.body;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2;
    roundRect(-46, -16, 92, 32, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = blob.livery.accent; ctx.fillRect(-12, -16, 14, 32);
    ctx.fillStyle = '#0f172a'; ctx.fillRect(-38, -19, 12, 5); ctx.fillRect(-38, 14, 12, 5);
    ctx.fillRect(26, -19, 12, 5); ctx.fillRect(26, 14, 12, 5);
    ctx.restore();
    ctx.textAlign = 'center'; ctx.fillStyle = '#cbd5e1'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('TOP ' + Math.round(st.top * 0.55) + ' km/h   •   GRIP ' + st.grip.toFixed(2) + '   •   DRIFT ' + st.drift.toFixed(2) + '   •   Credits: ' + blob.credits, W / 2, H - 34);
    ctx.fillStyle = '#64748b';
    ctx.fillText('↑↓ select  •  ←→ adjust / buy  •  Enter buys part  •  Esc back', W / 2, H - 14);
  }
  function sliderBar(v) {
    const n = Math.round(v * 10);
    return '[' + '█'.repeat(n) + '·'.repeat(10 - n) + ']';
  }

  function drawHowto() {
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
    panel('HOW TO PLAY');
    const lines = [
      'Steer with A/D or ←/→, throttle W/↑, brake S/↓.',
      'Hold K (drift) + steer at speed to drift — sparks charge',
      'a 3-level mini-turbo. Release drift (or press J) to fire it.',
      'J / nitro button: nitro boost. Drifting and slipstream refill it.',
      'Draft behind a rival for a slipstream speed boost.',
      'Cyan pads boost you. Ramps launch you airborne (nitro +).',
      'Oil slicks spin you out. Rain lowers grip mid-race.',
      'Modes: Grand Prix (3 cups × 4 races, points), Time Trial',
      '(ghost of your best lap), Drift Attack (90s score chase),',
      'Elimination (last place out each lap), Daily Race (seeded).',
      'Spend race credits in the Garage: parts, tuning, livery.',
      'Gamepad: stick steers, RT gas, LT brake, A nitro, B drift.',
    ];
    ctx.textAlign = 'center'; ctx.fillStyle = '#e2e8f0'; ctx.font = '700 15px system-ui, sans-serif';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 150 + i * 26));
    ctx.fillStyle = '#64748b'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('Enter / Esc — back', W / 2, H - 40);
  }

  function drawResults() {
    if (!race || !race.results) return;
    const r = race.results;
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
    const title = race.mode === 'drift' ? 'DRIFT ATTACK — RESULTS' : race.mode === 'tt' ? 'TIME TRIAL — RESULTS' : r.won ? 'VICTORY!' : 'RACE RESULTS';
    panel(title);
    ctx.textAlign = 'center';
    if (race.mode === 'drift') {
      ctx.fillStyle = '#fbbf24'; ctx.font = '900 26px Arial Black, sans-serif';
      ctx.fillText('DRIFT SCORE  ' + r.score, W / 2, 150);
      ctx.fillStyle = '#94a3b8'; ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillText('Best: ' + blob.driftBest, W / 2, 178);
    } else if (race.mode === 'tt') {
      ctx.fillStyle = '#22d3ee'; ctx.font = '900 26px Arial Black, sans-serif';
      ctx.fillText('BEST LAP  ' + fmtMs(r.score), W / 2, 150);
    } else {
      ctx.fillStyle = r.won ? '#a3e635' : '#e2e8f0'; ctx.font = '900 26px Arial Black, sans-serif';
      ctx.fillText('FINISHED P' + r.pos + ' / 8   •   +' + r.score + ' PTS', W / 2, 150);
    }
    ctx.fillStyle = '#e2e8f0'; ctx.font = '700 15px system-ui, sans-serif';
    r.sorted.forEach((c, i) => {
      const y = 200 + i * 26;
      const name = c.isPlayer ? 'YOU (' + playerCarDef().name + ')' : (c.ai ? c.ai.name : 'AI');
      const time = c.finished ? fmtTime(c.finishTime) : (c.eliminated ? 'ELIMINATED' : 'Lap ' + c.lap);
      ctx.fillStyle = c.isPlayer ? '#22d3ee' : '#e2e8f0';
      ctx.fillText('P' + (i + 1) + '   ' + name + '    ' + time + '    best ' + fmtMs(c.bestLap), W / 2, y);
    });
    ctx.fillStyle = '#94a3b8'; ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText('XP +' + r.xp + '   •   Shards +' + r.shards + '   •   Credits ' + blob.credits, W / 2, 200 + 8 * 26 + 16);
    ctx.fillStyle = '#64748b';
    ctx.fillText(race.mode === 'gp' ? 'Enter — next race' : 'Enter — back to title', W / 2, H - 40);
  }

  function drawCupStandings() {
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
    panel(CUPS[race.cupIdx].name.toUpperCase() + ' — STANDINGS');
    const entries = Object.entries(race.standings || {}).sort((a, b) => b[1] - a[1]);
    ctx.textAlign = 'center'; ctx.font = '700 17px system-ui, sans-serif';
    entries.forEach(([name, pts], i) => {
      ctx.fillStyle = name === 'YOU' ? '#22d3ee' : '#e2e8f0';
      ctx.fillText((i + 1) + '.  ' + name + '   —   ' + pts + ' pts', W / 2, 160 + i * 32);
    });
    const won = entries[0] && entries[0][0] === 'YOU';
    ctx.fillStyle = won ? '#a3e635' : '#f87171'; ctx.font = '900 22px Arial Black, sans-serif';
    ctx.fillText(won ? 'CUP CHAMPION!' : 'Cup over — ' + (entries[0] ? entries[0][0] : '') + ' takes it', W / 2, 160 + entries.length * 32 + 30);
    ctx.fillStyle = '#64748b'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('Enter — back to title', W / 2, H - 40);
  }

  function drawVictory() {
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
    panel('DUST CUP CHAMPION!');
    ctx.textAlign = 'center'; ctx.fillStyle = '#fbbf24';
    ctx.font = '900 26px Arial Black, sans-serif';
    ctx.fillText('YOU WON THE GRAND PRIX!', W / 2, 180);
    ctx.fillStyle = '#e2e8f0'; ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText('All three cups conquered. The trophy is yours, champion.', W / 2, 220);
    ctx.fillText('XP +' + (race.results ? race.results.xp : 0) + '   •   Shards +' + (race.results ? race.results.shards : 0), W / 2, 250);
    ctx.fillStyle = '#64748b'; ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('Enter — back to title', W / 2, H - 40);
  }

  function drawPaused() {
    if (race) {
      ctx.save();
      ctx.translate(W / 2, H / 2); ctx.scale(cam.zoom, cam.zoom); ctx.translate(-cam.x, -cam.y);
      drawTrack();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(2,6,23,0.6)'; ctx.fillRect(0, 0, W, H);
    panel('PAUSED');
    ctx.textAlign = 'center'; ctx.fillStyle = '#e2e8f0'; ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText('Esc — resume   •   R — restart race   •   Q — quit to title', W / 2, H / 2);
    if (race) {
      ctx.fillStyle = '#94a3b8'; ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillText(race.track.name + '  •  Lap ' + race.player.lap + '/' + race.laps + '  •  P' + race.player.position, W / 2, H / 2 + 30);
    }
  }

  // ---- public API
  return {
    id: 'drift',
    title: 'Apex Drift',

    init(c, options) {
      ctx = c; opts = options || {};
      canvas = opts.canvas || null;
      W = opts.width || 960; H = opts.height || 600;
      audio = opts.audio || null;
      input = opts.input || null;
      rng = opts.rng || makeRng(opts.seed || 1);
      save = opts.save || defaultSave();
      settings = save.settings || {};
      if (!save.games) save.games = {};
      blob = save.games.drift || defaultBlob();
      if (!blob.upgrades) blob.upgrades = defaultBlob().upgrades;
      if (!blob.tuning) blob.tuning = defaultBlob().tuning;
      if (!blob.livery) blob.livery = defaultBlob().livery;
      if (!blob.bestLaps) blob.bestLaps = {};
      if (!blob.ghost) blob.ghost = {};
      if (!blob.cupProgress) blob.cupProgress = {};
      save.games.drift = blob;
      particles = createParticles(ctx, { max: 400, reducedMotion: !!settings.reducedMotion });
      shake = createShake({ enabled: !settings.reducedMotion && settings.shake !== false });
      elapsed = 0; runStart = Date.now();
      showTitle();
      // Canvas listeners (pointer for menu clicks, touch for race buttons).
      if (canvas && typeof canvas.addEventListener === 'function') {
        on(canvas, 'touchstart', onTouchStart, { passive: false });
        on(canvas, 'touchmove', onTouchStart, { passive: false });
        on(canvas, 'touchend', onTouchEnd, { passive: false });
        on(canvas, 'touchcancel', onTouchEnd, { passive: false });
        on(canvas, 'pointerdown', onPointerDown);
      }
      // Tilt steering.
      try {
        if (typeof window !== 'undefined' && window.DeviceOrientationEvent && settings.tiltSteering) {
          on(window, 'deviceorientation', onOrientation);
        }
      } catch (e) { /* tilt unavailable */ }
    },

    update(dt) {
      dt = dt || 1 / 60;
      uiPulse += dt;
      if (particles) particles.update(dt);
      if (shake) shake.update(dt);
      if (state === 'race' || state === 'countdown') updateRace(dt);
      else if (state === 'paused') {
        if (input && (input.pressed('Escape') || input.pressed('KeyP'))) {
          state = 'race';
          if (opts.callbacks && opts.callbacks.onPause) opts.callbacks.onPause(false);
          if (audio) audio.duckMusic(1);
          startEngineHum();
        } else if (input && input.pressed('KeyR')) {
          const cfg = race ? race.cfg : null;
          if (cfg) startRace(cfg);
        } else if (input && input.pressed('KeyQ')) {
          showTitle();
        }
      } else updateMenus(dt);
    },

    render() {
      if (!ctx) return;
      ctx.save();
      if (state === 'title') drawTitle();
      else if (state === 'select') drawSelect();
      else if (state === 'garage') drawGarage();
      else if (state === 'howto') drawHowto();
      else if (state === 'results') drawResults();
      else if (state === 'cupstandings') drawCupStandings();
      else if (state === 'victory') drawVictory();
      else if (state === 'paused') drawPaused();
      else if (race) {
        // Race / countdown: world view with camera + shake. Particles are
        // spawned in world coords, so render them inside the transform.
        ctx.save();
        if (shake) shake.apply(ctx);
        ctx.translate(W / 2, H / 2);
        ctx.scale(cam.zoom, cam.zoom);
        ctx.translate(-cam.x, -cam.y);
        drawTrack();
        if (particles) particles.render();
        ctx.restore();
        drawHUD();
      }
    },

    pause() {
      if (state === 'race' || state === 'countdown') {
        state = 'paused';
        if (audio) audio.duckMusic(0.3);
        stopEngineHum();
      }
    },

    resume() {
      if (state === 'paused') {
        state = 'race';
        if (audio) audio.duckMusic(1);
        startEngineHum();
      }
    },

    destroy() {
      stopEngineHum();
      if (audio && audio.music) { try { audio.music.stop(); } catch (e) {} }
      for (const [el, type, fn, o] of listeners) {
        try { el.removeEventListener(type, fn, o); } catch (e) {}
      }
      listeners.length = 0;
      if (particles) particles.clear();
      particles = null; shake = null; race = null; ghost = null; recorder = null;
      ctx = null; opts = null; canvas = null;
    },

    // Debug accessor for headless tests (not part of the SPEC interface).
    _debugState() {
      return {
        state,
        race: race ? {
          time: race.time, laps: race.laps, over: race.over,
          cars: race.cars.map((c) => ({
            name: c.isPlayer ? 'YOU' : (c.ai ? c.ai.name : 'AI'),
            x: Math.round(c.x), y: Math.round(c.y), speed: Math.round(c.speed),
            lap: c.lap, nextCp: c.nextCp, trackIdx: c.trackIdx,
            progress: Math.round(c.totalProgress), finished: c.finished,
            position: c.position, lapTimes: c.lapTimes,
          })),
        } : null,
      };
    },

    getRunSummary() {
      const p = race ? race.player : null;
      return {
        score: race ? race.score : 0,
        best: race && race.mode === 'tt' ? (p ? p.bestLap : 0) : (blob ? blob.driftBest : 0),
        xpEarned: race ? race.xpEarned : 0,
        shardsEarned: race ? race.shardsEarned : 0,
        stats: {
          position: p ? p.position : 0,
          bestLapMs: p && p.bestLap !== Infinity ? p.bestLap : 0,
          driftScore: p ? Math.round(p.driftScore) : 0,
          racesWon: blob ? blob.wins : 0,
        },
        seed: opts ? opts.seed : 0,
        durationSec: Math.round((race ? race.elapsed : elapsed) || 0),
      };
    },
  };
}
