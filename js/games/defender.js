// defender.js — Star Defender (shoot-em-up) for ARCADIA.
// 4 ships, hangar upgrade tree, combinable weapon modules, 5 scripted
// stages with mid-bosses and multi-phase bosses, graze scoring, bombs,
// shields, lives, multiplier chains, difficulty + run modifiers.
// Canvas-drawn everything; pooled bullets/enemies; seeded stage scripts
// (buildStage is pure and deterministic for a given seed + stage).
import { makeRng } from '../engine/rng.js';
import { createParticles, createShake, tween } from '../engine/particles.js';

export const SHIPS = [
  { id: 'vanguard', name: 'Vanguard', desc: 'Balanced interceptor. Reliable in every stage.', color: '#22d3ee', speed: 340, hull: 100, damage: 1.0, fireRate: 0.14, spread: 1, shield: 0, ability: 'Overdrive: +25% fire rate while moving' },
  { id: 'wasp', name: 'Wasp', desc: 'Featherweight dart. Very fast, fragile, rapid fire.', color: '#a3e635', speed: 470, hull: 70, damage: 0.8, fireRate: 0.10, spread: 1, shield: 0, ability: 'Slipstream: graze radius +40%' },
  { id: 'bulwark', name: 'Bulwark', desc: 'Heavy gunboat. Slow, armoured, starts shielded.', color: '#fbbf24', speed: 260, hull: 170, damage: 0.9, fireRate: 0.16, spread: 2, shield: 1, ability: 'Aegis: shield recharges in 8s' },
  { id: 'comet', name: 'Comet', desc: 'Glass cannon. Huge damage, narrow stream.', color: '#f472b6', speed: 330, hull: 85, damage: 1.7, fireRate: 0.20, spread: 1, shield: 0, ability: 'Lance: beam pierces and deals double' },
];

export const STAGES = [
  { num: 1, name: 'Nebula Drift', sub: 'Patrol the violet clouds', boss: 'Hive Matron', color: '#a78bfa', length: 75 },
  { num: 2, name: 'Asteroid Belt', sub: 'Thread the rock field', boss: 'Rockbreaker', color: '#fbbf24', length: 85 },
  { num: 3, name: 'Ion Storm', sub: 'Fly through the lightning', boss: 'Storm Herald', color: '#22d3ee', length: 95 },
  { num: 4, name: 'Void Gate', sub: 'Hold the gate against the swarm', boss: 'Gatekeeper', color: '#f472b6', length: 105 },
  { num: 5, name: 'Core of the Swarm', sub: 'Destroy the heart of the hive', boss: 'Swarm Sovereign', color: '#f87171', length: 115 },
];

const ENEMY_TYPES = {
  drone:    { hp: 3,  score: 100, speed: 90,  r: 12, color: '#f472b6', fire: 0 },
  fighter:  { hp: 6,  score: 200, speed: 120, r: 14, color: '#fb923c', fire: 1.6 },
  weaver:   { hp: 8,  score: 300, speed: 100, r: 13, color: '#a78bfa', fire: 1.2 },
  gunship:  { hp: 22, score: 500, speed: 55,  r: 20, color: '#fbbf24', fire: 2.2 },
  kamikaze: { hp: 4,  score: 250, speed: 170, r: 11, color: '#f87171', fire: 0 },
  carrier:  { hp: 34, score: 800, speed: 45,  r: 24, color: '#34d399', fire: 2.8 },
};

const WAVE_TYPES = ['drone', 'fighter', 'weaver', 'gunship', 'kamikaze', 'carrier'];
const PATTERNS = ['aimed', 'fan', 'spiral', 'ring', 'stream'];

// Hangar upgrade tree: key, label, max level, base cost (credits).
export const UPGRADES = [
  { key: 'hull', label: 'Hull Plating', desc: '+25 max hull per level', max: 5, cost: 100 },
  { key: 'firepower', label: 'Firepower', desc: '+12% damage per level', max: 5, cost: 120 },
  { key: 'speed', label: 'Engine Tuning', desc: '+8% speed per level', max: 5, cost: 100 },
  { key: 'bombs', label: 'Bomb Capacity', desc: '+1 bomb per level', max: 3, cost: 150 },
  { key: 'drones', label: 'Drone Slots', desc: '+1 starting drone per level', max: 2, cost: 200 },
];

const DIFF = {
  easy:   { hp: 0.75, bulletSpeed: 0.85, bulletRate: 0.8, score: 0.8, credits: 0.8, label: 'Easy' },
  normal: { hp: 1.0,  bulletSpeed: 1.0,  bulletRate: 1.0, score: 1.0, credits: 1.0, label: 'Normal' },
  hard:   { hp: 1.35, bulletSpeed: 1.2,  bulletRate: 1.25, score: 1.3, credits: 1.5, label: 'Hard' },
};
const EXTRA_LIFE_AT = [50000, 150000, 300000, 500000];

function defaultBlob() {
  return { credits: 0, hull: 0, firepower: 0, speed: 0, bombs: 0, drones: 0,
    unlockedStages: 1, bestScore: 0, bestStage: 0, ship: 'vanguard',
    weapons: { spread: 0, beam: 0, homing: 0, drones: 0 }, runs: 0, kills: 0 };
}
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function dist2(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }

// ---------------------------------------------------------------------------
// Pure, deterministic stage script. Same (seed, stageNum) -> same script.
// Waves are timed entries; the boss/mid-boss are part of the script.
// ---------------------------------------------------------------------------
export function buildStage(seed, stageNum) {
  const n = clamp(Math.floor(stageNum) || 1, 1, 5);
  const rng = makeRng((seed >>> 0) * 2654435761 + n * 97 + 13);
  const meta = STAGES[n - 1];
  const waves = [];
  const waveCount = 9 + n * 2;
  let t = 2.0;
  for (let i = 0; i < waveCount; i++) {
    // Later stages unlock heavier types.
    const pool = WAVE_TYPES.slice(0, Math.min(WAVE_TYPES.length, 2 + n + (i > waveCount / 2 ? 1 : 0)));
    const type = rng.pick(pool);
    const count = type === 'gunship' || type === 'carrier' ? rng.int(1, 2)
      : type === 'drone' ? rng.int(4, 7) : rng.int(2, 4);
    const pattern = rng.pick(PATTERNS);
    waves.push({ t: +t.toFixed(2), type, count, pattern });
    t += rng.range(3.2, 5.0) - Math.min(1.2, n * 0.15);
  }
  const midT = +(meta.length * 0.45).toFixed(2);
  const bossHp = 650 + n * 320;
  return {
    stage: n, name: meta.name, length: meta.length,
    waves,
    midBoss: { t: midT, type: 'gunship', name: 'Elite ' + meta.boss, hp: Math.round(bossHp * 0.45) },
    boss: { name: meta.boss, hp: bossHp, phases: n >= 4 ? 3 : 2, patterns: rng.shuffle(PATTERNS.slice()).slice(0, 3) },
  };
}

export default function createGame() {
  let ctx = null, opt = null, W = 960, H = 600;
  let particles = null, shake = null, tweens = [];
  let blob = defaultBlob();
  let reducedMotion = false;
  let destroyed = false;
  const listeners = [];

  // --- run / screen state ---
  const S = {
    screen: 'title', // title | hangar | howto | playing | paused | stageclear | gameover | victory
    prevScreen: 'title',
    menuIdx: 0, shipIdx: 0, stageIdx: 0, hangarIdx: 0,
    modNoBomb: false, modOneLife: false, autoFire: false,
    time: 0, duration: 0, stage: 1, stageScript: null, waveIdx: 0,
    midBossSpawned: false, bossSpawned: false, boss: null,
    score: 0, best: 0, chain: 0, mult: 1, maxMult: 1,
    kills: 0, grazes: 0, bosses: 0, lives: 3, bombs: 2,
    shield: 0, shieldTimer: 0, power: 0, extraLifeIdx: 0,
    xpEarned: 0, shardsEarned: 0, creditsEarned: 0, runCredits: 0,
    stageClearInfo: null, flash: 0, warnT: 0, bossWarned: false,
    paused: false, over: false, musicTrack: null,
  };

  // --- player ---
  const P = {
    x: 480, y: 500, vx: 0, vy: 0, r: 9, hull: 100, maxHull: 100,
    fireT: 0, beamT: 0, missileT: 0, invuln: 0, alive: true,
    tilt: 0, muzzle: 0, weapons: { spread: 0, beam: 0, homing: 0, drones: 0 },
  };

  // --- pools (preallocated, reused) ---
  const PB_MAX = 140, EB_MAX = 420, EN_MAX = 56, PK_MAX = 28;
  const pBullets = [], eBullets = [], enemies = [], pickups = [];
  for (let i = 0; i < PB_MAX; i++) pBullets.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, r: 4, dmg: 1, pierce: false, homing: 0, kind: 'bolt', life: 0 });
  for (let i = 0; i < EB_MAX; i++) eBullets.push({ alive: false, x: 0, y: 0, vx: 0, vy: 0, r: 5, grazed: false, life: 0 });
  for (let i = 0; i < EN_MAX; i++) enemies.push({ alive: false, type: 'drone', x: 0, y: 0, vx: 0, vy: 0, hp: 0, maxHp: 0, r: 12, score: 0, fireT: 0, t: 0, baseX: 0, phase: 0, isBoss: false, isMid: false, name: '', pattern: 'aimed', angle: 0, flash: 0 });
  for (let i = 0; i < PK_MAX; i++) pickups.push({ alive: false, kind: 'P', x: 0, y: 0, vy: 60, t: 0 });

  const drones = []; // orbiting helpers, max 4
  for (let i = 0; i < 4; i++) drones.push({ alive: false, angle: 0, fireT: 0 });

  // Parallax starfield: 3 layers, canvas-drawn.
  const stars = [[], [], []];
  function initStars(seed) {
    const r = makeRng((seed >>> 0) + 999);
    const counts = [46, 34, 22];
    for (let l = 0; l < 3; l++) {
      stars[l].length = 0;
      for (let i = 0; i < counts[l]; i++) {
        stars[l].push({ x: r.range(0, 960), y: r.range(0, 600), s: 0.6 + l * 0.7 + r.range(0, 0.8), tw: r.range(0, 6.28) });
      }
    }
  }

  // --- safe wrappers around host-provided services ---
  function sfx(name, o) { try { if (opt && opt.audio && opt.audio.sfx) opt.audio.sfx(name, o); } catch (e) {} }
  function musicStart(id) {
    try {
      if (opt && opt.audio && opt.audio.music && opt.audio.music.start) { opt.audio.music.start(id); S.musicTrack = id; }
    } catch (e) {}
  }
  function musicXfade(id) {
    try {
      if (opt && opt.audio && opt.audio.music && opt.audio.music.crossfade) { opt.audio.music.crossfade(id); S.musicTrack = id; }
      else musicStart(id);
    } catch (e) {}
  }
  function musicStop() { try { if (opt && opt.audio && opt.audio.music && opt.audio.music.stop) opt.audio.music.stop(); } catch (e) {} }
  function duck(v) { try { if (opt && opt.audio && opt.audio.duckMusic) opt.audio.duckMusic(v); } catch (e) {} }
  function toast(msg, type) { try { if (opt && opt.callbacks && opt.callbacks.onToast) opt.callbacks.onToast(msg, type || 'info'); } catch (e) {} }
  function emit(evt, payload) { try { if (opt && opt.callbacks && opt.callbacks.onEvent) opt.callbacks.onEvent(evt, payload); } catch (e) {} }
  function addXP(n) { try { if (opt && opt.callbacks && opt.callbacks.addXP) opt.callbacks.addXP(n); } catch (e) {} }
  function addShards(n) { try { if (opt && opt.callbacks && opt.callbacks.addShards) opt.callbacks.addShards(n); } catch (e) {} }

  function shipDef() { return SHIPS[S.shipIdx]; }
  function diffDef() { return DIFF[opt && opt.difficulty ? opt.difficulty : 'normal'] || DIFF.normal; }
  function creditMult() {
    let m = diffDef().credits;
    if (S.modNoBomb) m *= 1.5;
    if (S.modOneLife) m *= 2;
    return m;
  }

  // --- pooling helpers ---
  function spawnPB(x, y, vx, vy, dmg, kind, homing) {
    for (let i = 0; i < PB_MAX; i++) {
      const b = pBullets[i];
      if (!b.alive) {
        b.alive = true; b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.dmg = dmg;
        b.kind = kind || 'bolt'; b.homing = homing || 0; b.pierce = kind === 'beam';
        b.r = kind === 'beam' ? 5 : 4; b.life = 2.2; return b;
      }
    }
    return null;
  }
  function spawnEB(x, y, vx, vy) {
    for (let i = 0; i < EB_MAX; i++) {
      const b = eBullets[i];
      if (!b.alive) { b.alive = true; b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.r = 5; b.grazed = false; b.life = 9; return b; }
    }
    return null;
  }
  function spawnEnemy(type, x, y, opts) {
    for (let i = 0; i < EN_MAX; i++) {
      const e = enemies[i];
      if (!e.alive) {
        const d = ENEMY_TYPES[type] || ENEMY_TYPES.drone;
        const dh = diffDef();
        e.alive = true; e.type = type; e.x = x; e.y = y; e.vx = 0; e.vy = d.speed;
        e.maxHp = Math.round(d.hp * dh.hp * (1 + (S.stage - 1) * 0.12));
        e.hp = e.maxHp; e.r = d.r; e.score = d.score; e.t = 0;
        e.fireT = 1 + Math.random() * 1.2; e.baseX = x; e.phase = 0;
        e.isBoss = !!(opts && opts.isBoss); e.isMid = !!(opts && opts.isMid);
        e.name = (opts && opts.name) || ''; e.pattern = (opts && opts.pattern) || 'aimed';
        e.angle = 0; e.flash = 0;
        if (opts && opts.hp) { e.maxHp = opts.hp; e.hp = opts.hp; }
        if (opts && opts.r) e.r = opts.r;
        return e;
      }
    }
    return null;
  }
  function spawnPickup(kind, x, y) {
    for (let i = 0; i < PK_MAX; i++) {
      const p = pickups[i];
      if (!p.alive) { p.alive = true; p.kind = kind; p.x = x; p.y = y; p.vy = 62; p.t = 0; return p; }
    }
  }
  function clearPools() {
    for (const b of pBullets) b.alive = false;
    for (const b of eBullets) b.alive = false;
    for (const e of enemies) e.alive = false;
    for (const p of pickups) p.alive = false;
    for (const d of drones) d.alive = false;
  }

  // --- scoring ---
  function addScore(n, x, y, silent) {
    const gained = Math.round(n * diffDef().score * S.mult);
    S.score += gained;
    if (x !== undefined && !silent && particles) particles.text(x, y, '+' + gained, { color: '#fbbf24', size: 13 });
    while (S.extraLifeIdx < EXTRA_LIFE_AT.length && S.score >= EXTRA_LIFE_AT[S.extraLifeIdx]) {
      S.extraLifeIdx++;
      S.lives++;
      sfx('levelup');
      toast('Extra life!', 'reward');
      if (particles) particles.text(P.x, P.y - 30, 'EXTRA LIFE', { color: '#a3e635', size: 18 });
    }
    if (S.score > S.best) S.best = S.score;
  }
  function onKill(e) {
    S.kills++; S.chain++;
    S.mult = Math.min(8, 1 + Math.floor(S.chain / 8));
    if (S.mult > S.maxMult) S.maxMult = S.mult;
    addScore(e.score, e.x, e.y);
    if (particles) particles.burst(e.x, e.y, { count: reducedMotion ? 6 : 14, color: ['#f472b6', '#fbbf24', '#22d3ee'], speed: 150, life: 0.5, size: 3 });
    sfx('explode');
    // Drops: ~12% power, 6% shield, 5% bomb, carriers always drop.
    const r = opt && opt.rng ? opt.rng.next() : Math.random();
    if (e.type === 'carrier' || r < 0.12) spawnPickup('P', e.x, e.y);
    else if (r < 0.18) spawnPickup('S', e.x, e.y);
    else if (r < 0.23) spawnPickup('B', e.x, e.y);
    if (e.isBoss) {
      S.bosses++;
      if (particles) particles.burst(e.x, e.y, { count: 40, color: ['#f87171', '#fbbf24', '#fff'], speed: 260, life: 0.9, size: 4 });
      shake.add(0.7); sfx('explode'); sfx('victory');
      emit('bossDefeated', { stage: S.stage, boss: e.name });
    }
  }

  function damagePlayer(fromX, fromY) {
    if (!P.alive || P.invuln > 0 || S.screen !== 'playing') return;
    if (S.shield > 0) {
      S.shield--;
      S.shieldTimer = shipDef().id === 'bulwark' ? 8 : 12;
      P.invuln = 1.0;
      sfx('hit');
      if (particles) particles.burst(P.x, P.y, { count: 12, color: '#22d3ee', speed: 140, life: 0.4, size: 3 });
      toast('Shield absorbed the hit', 'info');
      return;
    }
    S.lives--;
    S.chain = 0; S.mult = 1;
    P.powerDrop();
    P.invuln = 2.0;
    shake.add(0.8); sfx('hurt');
    if (particles) particles.burst(P.x, P.y, { count: 26, color: ['#f87171', '#fbbf24'], speed: 220, life: 0.7, size: 4 });
    if (S.lives < 0) { gameOver(); return; }
    emit('playerHit', { lives: S.lives });
  }
  P.powerDrop = function () {
    // Losing a life costs one weapon level (lowest first) — classic shmup sting.
    if (P.weapons.spread > 0) P.weapons.spread--;
    else if (P.weapons.homing > 0) P.weapons.homing--;
    else if (P.weapons.beam > 0) P.weapons.beam--;
    S.power = Math.max(0, S.power - 1);
  };

  function useBomb() {
    if (S.screen !== 'playing' || S.bombs <= 0 || S.modNoBomb) { if (S.modNoBomb) sfx('error'); return; }
    S.bombs--;
    S.flash = 0.35;
    shake.add(0.5);
    sfx('explode'); sfx('wave');
    // Clear all enemy bullets -> small score each; damage every enemy.
    let cleared = 0;
    for (const b of eBullets) if (b.alive) { b.alive = false; cleared++; }
    if (cleared) addScore(cleared * 5, P.x, P.y - 40, true);
    for (const e of enemies) {
      if (!e.alive) continue;
      e.hp -= 60;
      if (e.hp <= 0) { e.alive = false; onKill(e); }
    }
    if (particles) particles.burst(P.x, P.y, { count: 30, color: ['#fff', '#22d3ee'], speed: 320, life: 0.6, size: 3 });
    emit('bombUsed', { bombs: S.bombs });
  }

  // --- enemy bullet patterns ---
  function firePattern(e, pattern) {
    const dh = diffDef();
    const sp = 150 * dh.bulletSpeed;
    const dx = P.x - e.x, dy = P.y - e.y;
    const base = Math.atan2(dy, dx);
    if (pattern === 'aimed') {
      spawnEB(e.x, e.y + e.r, Math.cos(base) * sp, Math.sin(base) * sp);
    } else if (pattern === 'fan') {
      for (let k = -2; k <= 2; k++) {
        const a = base + k * 0.22;
        spawnEB(e.x, e.y + e.r, Math.cos(a) * sp, Math.sin(a) * sp);
      }
    } else if (pattern === 'ring') {
      const n = 12;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + e.angle;
        spawnEB(e.x, e.y, Math.cos(a) * sp * 0.8, Math.sin(a) * sp * 0.8);
      }
    } else if (pattern === 'spiral') {
      for (let k = 0; k < 3; k++) {
        const a = e.angle + k * (Math.PI * 2 / 3);
        spawnEB(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp);
      }
      e.angle += 0.55;
    } else { // stream: 3 quick aimed shots
      for (let k = 0; k < 3; k++) spawnEB(e.x, e.y + e.r, Math.cos(base + (k - 1) * 0.08) * sp, Math.sin(base + (k - 1) * 0.08) * sp);
    }
  }

  function spawnWave(wave) {
    const rng = opt && opt.rng ? opt.rng : makeRng(1);
    for (let i = 0; i < wave.count; i++) {
      const x = 60 + rng.range(0, 1) * (W - 120);
      const y = -30 - i * 34;
      const e = spawnEnemy(wave.type, x, y, { pattern: wave.pattern });
      if (e) e.baseX = x;
    }
    sfx('wave');
  }

  function spawnBoss(isMid) {
    const script = S.stageScript;
    const meta = STAGES[S.stage - 1];
    if (isMid) {
      const mb = script.midBoss;
      const e = spawnEnemy('gunship', W / 2, -60, { isMid: true, name: mb.name, hp: mb.hp, r: 30, pattern: 'fan' });
      if (e) { e.vy = 40; }
      S.midBossSpawned = true;
      sfx('bossWarn'); toast(mb.name + ' approaches!', 'info');
      emit('midBoss', { stage: S.stage });
    } else {
      const b = script.boss;
      const e = spawnEnemy('gunship', W / 2, -80, { isBoss: true, name: b.name, hp: b.hp, r: 38, pattern: b.patterns[0] });
      if (e) { e.vy = 34; S.boss = e; }
      S.bossSpawned = true; S.bossWarned = true;
      S.warnT = 1.6;
      sfx('bossWarn');
      musicXfade('boss');
      if (opt && opt.audio && opt.audio.music && opt.audio.music.setIntensity) { try { opt.audio.music.setIntensity(0.9); } catch (err) {} }
      toast('WARNING — ' + b.name, 'info');
      emit('boss', { stage: S.stage, boss: b.name });
    }
  }

  function startRun(stageNum) {
    const ship = shipDef();
    S.stage = clamp(stageNum || 1, 1, 5);
    S.stageScript = buildStage(opt && opt.seed !== undefined ? opt.seed : 1337, S.stage);
    S.time = 0; S.duration = 0; S.waveIdx = 0;
    S.midBossSpawned = false; S.bossSpawned = false; S.boss = null; S.bossWarned = false;
    S.score = 0; S.chain = 0; S.mult = 1; S.maxMult = 1;
    S.kills = 0; S.grazes = 0; S.bosses = 0;
    S.lives = S.modOneLife ? 1 : 3;
    S.bombs = (S.modNoBomb ? 0 : 2) + (blob.bombs || 0);
    S.shield = ship.shield || 0;
    S.shieldTimer = 0; S.power = 0; S.extraLifeIdx = 0;
    S.xpEarned = 0; S.shardsEarned = 0; S.creditsEarned = 0; S.runCredits = 0;
    S.stageClearInfo = null; S.flash = 0; S.warnT = 0; S.over = false;
    clearPools();
    P.x = W / 2; P.y = H - 90;
    P.maxHull = ship.hull + (blob.hull || 0) * 25;
    P.hull = P.maxHull;
    P.fireT = 0; P.beamT = 0; P.missileT = 0; P.invuln = 1.0; P.alive = true; P.tilt = 0; P.muzzle = 0;
    P.weapons = {
      spread: (blob.weapons && blob.weapons.spread) || 0,
      beam: (blob.weapons && blob.weapons.beam) || 0,
      homing: (blob.weapons && blob.weapons.homing) || 0,
      drones: (blob.weapons && blob.weapons.drones) || 0,
    };
    const startDrones = (blob.drones || 0) + P.weapons.drones;
    for (let i = 0; i < drones.length; i++) {
      drones[i].alive = i < startDrones;
      drones[i].angle = (i / Math.max(1, startDrones)) * Math.PI * 2;
      drones[i].fireT = 0;
    }
    S.screen = 'playing'; S.paused = false;
    musicStart('defender');
    if (opt && opt.audio && opt.audio.music && opt.audio.music.setIntensity) { try { opt.audio.music.setIntensity(0.5); } catch (err) {} }
    duck(1);
    sfx('go');
    emit('runStart', { stage: S.stage, ship: ship.id, difficulty: opt ? opt.difficulty : 'normal', seed: opt ? opt.seed : 0 });
  }

  function finishStage() {
    const stageBonus = 500 * S.stage;
    const grazeBonus = S.grazes * 5;
    const noDeathBonus = S.lives >= 3 ? 250 : 0;
    const total = stageBonus + grazeBonus + noDeathBonus;
    addScore(total, W / 2, H / 2, true);
    const credits = Math.round((100 + S.stage * 50 + S.score / 200) * creditMult());
    S.creditsEarned = credits; S.runCredits = credits;
    blob.credits = (blob.credits || 0) + credits;
    blob.unlockedStages = Math.max(blob.unlockedStages || 1, Math.min(5, S.stage + 1));
    blob.bestStage = Math.max(blob.bestStage || 0, S.stage);
    if (S.score > (blob.bestScore || 0)) blob.bestScore = S.score;
    blob.runs = (blob.runs || 0) + 1; blob.kills = (blob.kills || 0) + S.kills;
    const xp = 40 + S.stage * 20 + Math.floor(S.score / 1000);
    const shards = 5 + S.stage * 2;
    S.xpEarned += xp; S.shardsEarned += shards;
    addXP(xp); addShards(shards);
    sfx('victory');
    musicXfade('defender');
    S.stageClearInfo = { stage: S.stage, score: S.score, grazes: S.grazes, kills: S.kills, stageBonus, grazeBonus, noDeathBonus, credits, xp, shards, maxMult: S.maxMult };
    try { if (opt && opt.callbacks && opt.callbacks.recordRun) opt.callbacks.recordRun({ gameId: 'defender', score: S.score, stage: S.stage, seed: opt ? opt.seed : 0, won: S.stage >= 5 }); } catch (e) {}
    if (S.stage >= 5) {
      S.screen = 'victory';
      emit('victory', { score: S.score });
      try { if (opt && opt.callbacks && opt.callbacks.onVictory) opt.callbacks.onVictory(getRunSummary()); } catch (e) {}
    } else {
      S.screen = 'stageclear';
      emit('stageClear', S.stageClearInfo);
    }
  }

  function gameOver() {
    S.over = true; S.screen = 'gameover'; P.alive = false;
    const credits = Math.round((S.score / 400) * creditMult());
    S.creditsEarned = credits;
    blob.credits = (blob.credits || 0) + credits;
    blob.runs = (blob.runs || 0) + 1; blob.kills = (blob.kills || 0) + S.kills;
    if (S.score > (blob.bestScore || 0)) blob.bestScore = S.score;
    const xp = 15 + Math.floor(S.score / 2000);
    S.xpEarned += xp; addXP(xp);
    sfx('defeat'); musicStop();
    if (particles) particles.burst(P.x, P.y, { count: 40, color: ['#f87171', '#fbbf24', '#fff'], speed: 280, life: 1, size: 4 });
    try { if (opt && opt.callbacks && opt.callbacks.recordRun) opt.callbacks.recordRun({ gameId: 'defender', score: S.score, stage: S.stage, seed: opt ? opt.seed : 0, won: false }); } catch (e) {}
    emit('gameOver', { score: S.score, stage: S.stage });
    try { if (opt && opt.callbacks && opt.callbacks.onGameOver) opt.callbacks.onGameOver(getRunSummary()); } catch (e) {}
  }

  function getRunSummary() {
    return {
      score: S.score, best: Math.max(S.best, blob.bestScore || 0),
      xpEarned: S.xpEarned, shardsEarned: S.shardsEarned,
      stats: { stage: S.stage, kills: S.kills, grazes: S.grazes, maxMultiplier: S.maxMult, bossesDefeated: S.bosses },
      seed: opt ? opt.seed : 0, durationSec: Math.round(S.duration),
    };
  }

  // --- firing ---
  function fireWeapons() {
    const ship = shipDef();
    const dmgMul = ship.damage * (1 + (blob.firepower || 0) * 0.12);
    const spreadLvl = P.weapons.spread;
    const n = ship.spread + spreadLvl;
    const homing = P.weapons.homing > 0;
    // Spread + homing combine into a seeking spread.
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 0.16;
      const sp = 640;
      spawnPB(P.x + (k - (n - 1) / 2) * 7, P.y - 16, Math.sin(off) * sp, -Math.cos(off) * sp, dmgMul, 'bolt', homing ? 1 : 0);
    }
    P.muzzle = 0.06;
    sfx('shoot');
  }
  function fireBeam() {
    const ship = shipDef();
    const dmg = (ship.id === 'comet' ? 2 : 1) * 3 * (1 + (blob.firepower || 0) * 0.12);
    spawnPB(P.x, P.y - 20, 0, -820, dmg, 'beam', 0);
    sfx('shoot');
  }
  function fireMissiles() {
    const dmgMul = shipDef().damage * (1 + (blob.firepower || 0) * 0.12);
    spawnPB(P.x - 12, P.y, -90, -420, dmgMul * 1.4, 'missile', 2);
    spawnPB(P.x + 12, P.y, 90, -420, dmgMul * 1.4, 'missile', 2);
    sfx('shoot');
  }

  // --- input helpers (keyboard + gamepad edges) ---
  function inp() { return opt ? opt.input : null; }
  function pressedAny(codes) {
    const i = inp(); if (!i) return false;
    for (const c of codes) { try { if (i.pressed && i.pressed(c)) return true; } catch (e) {} }
    return false;
  }
  function actionP(name) { const i = inp(); return !!(i && i.actionPressed && i.actionPressed(name)); }
  function actionD(name) { const i = inp(); return !!(i && i.actionDown && i.actionDown(name)); }
  function padP(idx) { const i = inp(); return !!(i && i.padPressed && i.padPressed(idx)); }
  function padD(idx) { const i = inp(); return !!(i && i.padButton && i.padButton(idx)); }
  const upP = () => pressedAny(['ArrowUp', 'KeyW']) || actionP('up') || padP(12);
  const downP = () => pressedAny(['ArrowDown', 'KeyS']) || actionP('down') || padP(13);
  const leftP = () => pressedAny(['ArrowLeft', 'KeyA']) || actionP('left') || padP(14);
  const rightP = () => pressedAny(['ArrowRight', 'KeyD']) || actionP('right') || padP(15);
  const confirmP = () => pressedAny(['Enter', 'Space']) || actionP('confirm') || padP(0);
  const backP = () => pressedAny(['Escape', 'KeyQ']) || actionP('pause') || padP(1);
  const pauseP = () => pressedAny(['Escape', 'KeyP']) || actionP('pause') || padP(9);

  // --- menu updates ---
  function updateTitle(dt) {
    scrollStars(dt, 0.4);
    // Menu rows: 0 Start Stage, 1 Stage, 2 Ship, 3 Hangar, 4 Modifiers, 5 How to Play
    if (downP()) { S.menuIdx = (S.menuIdx + 1) % 6; sfx('uiClick'); }
    if (upP()) { S.menuIdx = (S.menuIdx + 5) % 6; sfx('uiClick'); }
    if (leftP() || rightP()) {
      const d = leftP() ? -1 : 1;
      if (S.menuIdx === 1) { S.stageIdx = clamp(S.stageIdx + d, 0, (blob.unlockedStages || 1) - 1); sfx('uiClick'); }
      else if (S.menuIdx === 2) { S.shipIdx = (S.shipIdx + d + SHIPS.length) % SHIPS.length; blob.ship = SHIPS[S.shipIdx].id; sfx('uiClick'); }
      else if (S.menuIdx === 4) { S.modNoBomb = !S.modNoBomb; sfx('uiClick'); }
    }
    if (pressedAny(['KeyH'])) { S.prevScreen = 'title'; S.screen = 'howto'; sfx('uiClick'); }
    if (pressedAny(['KeyM'])) { S.modOneLife = !S.modOneLife; sfx('uiClick'); }
    if (pressedAny(['KeyF'])) { S.autoFire = !S.autoFire; toast('Auto-fire ' + (S.autoFire ? 'ON' : 'OFF'), 'info'); }
    if (confirmP()) {
      sfx('uiClick');
      if (S.menuIdx === 0) startRun(S.stageIdx + 1);
      else if (S.menuIdx === 1) { S.stageIdx = (S.stageIdx + 1) % (blob.unlockedStages || 1); }
      else if (S.menuIdx === 2) { S.shipIdx = (S.shipIdx + 1) % SHIPS.length; blob.ship = SHIPS[S.shipIdx].id; }
      else if (S.menuIdx === 3) { S.screen = 'hangar'; S.hangarIdx = 0; }
      else if (S.menuIdx === 4) { S.modNoBomb = !S.modNoBomb; }
      else if (S.menuIdx === 5) { S.prevScreen = 'title'; S.screen = 'howto'; }
    }
  }
  function updateHangar(dt) {
    scrollStars(dt, 0.3);
    if (downP()) { S.hangarIdx = (S.hangarIdx + 1) % (UPGRADES.length + 1); sfx('uiClick'); }
    if (upP()) { S.hangarIdx = (S.hangarIdx + UPGRADES.length) % (UPGRADES.length + 1); sfx('uiClick'); }
    if (backP()) { S.screen = 'title'; sfx('uiClick'); return; }
    if (confirmP()) {
      if (S.hangarIdx >= UPGRADES.length) { S.screen = 'title'; sfx('uiClick'); return; }
      const up = UPGRADES[S.hangarIdx];
      const lvl = blob[up.key] || 0;
      if (lvl >= up.max) { sfx('error'); toast('Already maxed', 'info'); return; }
      const cost = up.cost * (lvl + 1);
      if ((blob.credits || 0) < cost) { sfx('error'); toast('Not enough credits (' + cost + ' needed)', 'info'); return; }
      blob.credits -= cost; blob[up.key] = lvl + 1;
      sfx('purchase'); toast(up.label + ' -> Lv' + (lvl + 1), 'reward');
      emit('upgradeBought', { key: up.key, level: lvl + 1 });
    }
  }
  function updateHowto() {
    scrollStars(1 / 60, 0.3);
    if (confirmP() || backP()) { S.screen = S.prevScreen || 'title'; sfx('uiClick'); }
  }
  function updatePaused() {
    // Q quits to title (Esc/Enter resume — Esc is also the pause key, so it
    // must not double as quit here).
    if (pressedAny(['KeyQ'])) { S.screen = 'title'; S.paused = false; duck(1); musicStart('defender'); return; }
    if (pauseP() || confirmP()) { resumeGame(); return; }
    if (pressedAny(['KeyR'])) { startRun(S.stage); }
  }
  function updateStageClear(dt) {
    scrollStars(dt, 0.5);
    if (confirmP()) {
      if (S.stage >= 5) { S.screen = 'title'; }
      else startRun(S.stage + 1);
    }
    if (backP()) S.screen = 'title';
  }
  function updateGameOver() {
    scrollStars(1 / 60, 0.3);
    if (pressedAny(['KeyR']) || confirmP()) startRun(S.stage);
    if (backP()) S.screen = 'title';
  }
  function updateVictory() {
    scrollStars(1 / 60, 0.4);
    if (confirmP() || backP()) S.screen = 'title';
  }
  function resumeGame() {
    if (S.screen !== 'paused') return;
    S.screen = 'playing'; S.paused = false; duck(1); sfx('uiClick');
    try { if (opt && opt.callbacks && opt.callbacks.onPause) opt.callbacks.onPause(false); } catch (e) {}
  }
  function scrollStars(dt, mul) {
    for (let l = 0; l < 3; l++) {
      const sp = (14 + l * 26) * mul;
      for (const s of stars[l]) {
        s.y += sp * dt; s.tw += dt * 2;
        if (s.y > H + 4) { s.y = -4; s.x = (s.x + 37) % W; }
      }
    }
  }

  // --- gameplay update ---
  function updatePlaying(dt) {
    S.time += dt; S.duration += dt;
    scrollStars(dt, 1);
    if (S.flash > 0) S.flash -= dt;
    if (S.warnT > 0) S.warnT -= dt;
    const ship = shipDef();
    const i = inp();

    if (pauseP()) {
      S.screen = 'paused'; S.paused = true; duck(0.3); sfx('uiClick');
      try { if (opt && opt.callbacks && opt.callbacks.onPause) opt.callbacks.onPause(true); } catch (e) {}
      return;
    }
    if (pressedAny(['KeyB']) || (i && i.actionPressed && i.actionPressed('action2')) || padP(1)) useBomb();
    if (pressedAny(['KeyF'])) { S.autoFire = !S.autoFire; toast('Auto-fire ' + (S.autoFire ? 'ON' : 'OFF'), 'info'); }

    // Movement (focus/slow on action3 halves speed, tightens graze).
    let ax = i ? i.axisX() : 0;
    let ay = i ? i.axisY() : 0;
    if (i && i.padAxis) { const px = i.padAxis(0), py = i.padAxis(1); if (px) ax = px; if (py) ay = py; }
    const focus = actionD('action3') || padD(6) || (i && i.touchDown && i.touchDown('focus'));
    const spd = ship.speed * (1 + (blob.speed || 0) * 0.08) * (focus ? 0.45 : 1);
    P.x = clamp(P.x + ax * spd * dt, 24, W - 24);
    P.y = clamp(P.y + ay * spd * dt, 60, H - 24);
    P.tilt = clamp(ax * 0.35, -0.35, 0.35);
    if (P.invuln > 0) P.invuln -= dt;
    if (P.muzzle > 0) P.muzzle -= dt;

    // Shield recharge.
    if (S.shield === 0 && S.shieldTimer > 0) {
      S.shieldTimer -= dt;
      if (S.shieldTimer <= 0 && ship.id === 'bulwark') { S.shield = 1; sfx('powerup'); }
      else if (S.shieldTimer <= 0 && (blob.hull || 0) >= 3) { /* hull 3+ grants a slow recharge for any ship */ S.shieldTimer = 20; }
    }
    if (S.shield === 0 && S.shieldTimer <= 0 && ship.id !== 'bulwark' && (blob.hull || 0) >= 3) S.shieldTimer = 20;

    // Firing.
    const firing = S.autoFire || actionD('action1') || padD(0) || padD(7) || (i && i.touchDown && i.touchDown('fire'));
    const rateMul = ship.id === 'vanguard' ? 0.75 : 1; // Vanguard ability: faster fire while moving
    const moving = Math.abs(ax) + Math.abs(ay) > 0.1;
    P.fireT -= dt;
    if (firing && P.fireT <= 0) {
      fireWeapons();
      P.fireT = ship.fireRate * (moving && ship.id === 'vanguard' ? rateMul : 1);
    }
    if (P.weapons.beam > 0) {
      P.beamT -= dt;
      if (firing && P.beamT <= 0) { fireBeam(); P.beamT = 0.85 - P.weapons.beam * 0.1; }
    }
    if (P.weapons.homing > 0) {
      P.missileT -= dt;
      if (P.missileT <= 0) { fireMissiles(); P.missileT = 1.1 - P.weapons.homing * 0.15; }
    }

    // Drones orbit + shoot.
    let droneCount = 0;
    for (const d of drones) if (d.alive) droneCount++;
    for (const d of drones) {
      if (!d.alive) continue;
      d.angle += dt * 2.4;
      d.fireT -= dt;
      if (d.fireT <= 0) {
        const dx = P.x + Math.cos(d.angle) * 46, dy = P.y + Math.sin(d.angle) * 46;
        spawnPB(dx, dy - 8, 0, -560, ship.damage * 0.7, 'bolt', 0);
        d.fireT = 0.42;
      }
    }

    // Wave schedule.
    const script = S.stageScript;
    while (S.waveIdx < script.waves.length && S.time >= script.waves[S.waveIdx].t) {
      spawnWave(script.waves[S.waveIdx]); S.waveIdx++;
    }
    if (!S.midBossSpawned && S.time >= script.midBoss.t) spawnBoss(true);
    const bossTime = script.length - 8;
    if (!S.bossSpawned && S.time >= bossTime) {
      // Wait for the field to thin out a little, then spawn the boss.
      let alive = 0; for (const e of enemies) if (e.alive && !e.isBoss) alive++;
      if (alive <= 2) spawnBoss(false);
    }

    updateEnemies(dt);
    updateBullets(dt);
    updatePickups(dt);

    // Boss death -> stage clear (boss flag cleared in updateEnemies).
    if (S.bossSpawned && !S.boss && S.screen === 'playing') {
      // Boss object nulled on death; confirm no boss alive.
      let anyBoss = false;
      for (const e of enemies) if (e.alive && e.isBoss) anyBoss = true;
      if (!anyBoss) { finishStage(); return; }
    }
    // Safety: stage overruns its script and the field is empty -> spawn boss.
    if (S.time > script.length + 6 && !S.bossSpawned) spawnBoss(false);
    if (S.time > script.length + 40 && S.bossSpawned && !S.boss) finishStage();
  }

  function updateEnemies(dt) {
    const dh = diffDef();
    for (const e of enemies) {
      if (!e.alive) continue;
      e.t += dt;
      if (e.flash > 0) e.flash -= dt;
      if (e.isBoss || e.isMid) {
        // Boss: hover near the top, drift in sine, phase changes by HP.
        const targetY = e.isBoss ? 110 : 120;
        e.y += (targetY - e.y) * Math.min(1, dt * 1.2);
        e.x = W / 2 + Math.sin(e.t * 0.7) * (e.isBoss ? 260 : 200);
        const frac = e.hp / e.maxHp;
        const phases = S.stageScript ? S.stageScript.boss.phases : 2;
        const phase = frac > 0.66 ? 0 : (frac > 0.33 || phases < 3 ? 1 : 2);
        if (phase !== e.phase) {
          e.phase = phase;
          e.pattern = (S.stageScript && S.stageScript.boss.patterns[phase % S.stageScript.boss.patterns.length]) || 'fan';
          sfx('bossWarn');
          if (particles) particles.burst(e.x, e.y, { count: 20, color: '#f87171', speed: 200, life: 0.6, size: 3 });
          toast('Boss phase ' + (phase + 1), 'info');
        }
        e.fireT -= dt;
        if (e.fireT <= 0) {
          firePattern(e, e.pattern);
          e.fireT = (e.isBoss ? 1.1 : 1.4) / dh.bulletRate;
          if (e.phase === 2) e.fireT *= 0.7;
        }
        continue;
      }
      // Regular enemies.
      if (e.type === 'weaver') {
        e.y += e.vy * dt * 0.8;
        e.x = e.baseX + Math.sin(e.t * 2.4) * 90;
      } else if (e.type === 'kamikaze') {
        const dx = P.x - e.x, dy = P.y - e.y, len = Math.hypot(dx, dy) || 1;
        e.x += (dx / len) * e.vy * dt; e.y += (dy / len) * e.vy * dt;
      } else if (e.type === 'gunship' || e.type === 'carrier') {
        e.y += e.vy * dt;
        if (e.y > 130) e.vy = 0;
        e.x = e.baseX + Math.sin(e.t * 0.8) * 40;
      } else {
        e.y += e.vy * dt;
        e.x = e.baseX + Math.sin(e.t * 1.6) * 24;
      }
      const d = ENEMY_TYPES[e.type];
      if (d && d.fire) {
        e.fireT -= dt;
        if (e.fireT <= 0 && e.y > 0 && e.y < H * 0.7) {
          firePattern(e, e.pattern);
          e.fireT = d.fire / dh.bulletRate * (1 + (S.stage - 1) * -0.05);
          if (e.fireT < 0.7) e.fireT = 0.7;
        }
      }
      if (e.y > H + 40 || e.x < -60 || e.x > W + 60) e.alive = false;
      // Ram the player.
      if (P.alive && dist2(e.x, e.y, P.x, P.y) < (e.r + P.r) * (e.r + P.r)) {
        e.hp -= 999; // ramming destroys the enemy too
        if (e.hp <= 0) { e.alive = false; onKill(e); }
        damagePlayer(e.x, e.y);
      }
    }
  }

  function updateBullets(dt) {
    // Player bullets.
    for (const b of pBullets) {
      if (!b.alive) continue;
      b.life -= dt;
      if (b.life <= 0 || b.y < -30 || b.x < -20 || b.x > W + 20) { b.alive = false; continue; }
      if (b.homing) {
        // Seek nearest enemy (seeking spread when combined with spread).
        let best = null, bd = 1e9;
        for (const e of enemies) {
          if (!e.alive) continue;
          const dd = dist2(b.x, b.y, e.x, e.y);
          if (dd < bd) { bd = dd; best = e; }
        }
        if (best) {
          const want = Math.atan2(best.y - b.y, best.x - b.x);
          const cur = Math.atan2(b.vy, b.vx);
          let diff = want - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const na = cur + clamp(diff, -3.2 * dt * b.homing, 3.2 * dt * b.homing);
          const sp = Math.hypot(b.vx, b.vy);
          b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      for (const e of enemies) {
        if (!e.alive) continue;
        const rr = e.r + b.r;
        if (dist2(b.x, b.y, e.x, e.y) < rr * rr) {
          e.hp -= b.dmg; e.flash = 0.08;
          if (particles) particles.spawn({ x: b.x, y: b.y, vx: 0, vy: -40, life: 0.2, size: 2, color: '#fff' });
          sfx('hit');
          if (!b.pierce) b.alive = false;
          if (e.hp <= 0) {
            const wasBoss = e.isBoss;
            e.alive = false;
            if (wasBoss) S.boss = null;
            onKill(e);
          }
          break;
        }
      }
    }
    // Enemy bullets.
    const grazeR = shipDef().id === 'wasp' ? 34 : 26;
    for (const b of eBullets) {
      if (!b.alive) continue;
      b.life -= dt;
      if (b.life <= 0 || b.y > H + 20 || b.y < -30 || b.x < -20 || b.x > W + 20) { b.alive = false; continue; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (!P.alive) continue;
      const d2 = dist2(b.x, b.y, P.x, P.y);
      const hitR = P.r + b.r - 2;
      if (d2 < hitR * hitR) {
        b.alive = false;
        damagePlayer(b.x, b.y);
      } else if (!b.grazed && d2 < grazeR * grazeR) {
        b.grazed = true;
        S.grazes++;
        addScore(10, b.x, b.y, true);
        if (particles && S.grazes % 10 === 0) particles.text(P.x, P.y - 24, 'GRAZE x' + S.grazes, { color: '#22d3ee', size: 12 });
        if (S.grazes % 25 === 0) sfx('gem');
      }
    }
  }

  function updatePickups(dt) {
    for (const p of pickups) {
      if (!p.alive) continue;
      p.t += dt;
      p.y += p.vy * dt;
      p.x += Math.sin(p.t * 3) * 20 * dt;
      if (p.y > H + 20) { p.alive = false; continue; }
      if (P.alive && dist2(p.x, p.y, P.x, P.y) < 30 * 30) {
        p.alive = false;
        if (p.kind === 'P') {
          S.power++;
          // Power cycles through weapon modules: spread -> homing -> beam -> drones, then +spread.
          const order = ['spread', 'homing', 'beam', 'drones'];
          const key = order[(S.power - 1) % order.length];
          if (P.weapons[key] < 3) P.weapons[key]++;
          else P.weapons.spread = Math.min(3, P.weapons.spread + 1);
          if (P.weapons.drones > 0) {
            for (let i = 0; i < drones.length; i++) drones[i].alive = i < Math.min(4, (blob.drones || 0) + P.weapons.drones);
          }
          sfx('powerup');
          if (particles) particles.text(P.x, P.y - 26, key.toUpperCase() + ' UP', { color: '#a3e635', size: 14 });
          addScore(50, p.x, p.y, true);
        } else if (p.kind === 'S') {
          S.shield = Math.min(2, S.shield + 1);
          sfx('pickup');
          if (particles) particles.text(P.x, P.y - 26, 'SHIELD', { color: '#22d3ee', size: 14 });
        } else if (p.kind === 'B') {
          if (!S.modNoBomb) { S.bombs = Math.min(5, S.bombs + 1); sfx('pickup'); if (particles) particles.text(P.x, P.y - 26, '+1 BOMB', { color: '#fbbf24', size: 14 }); }
          else { addScore(200, p.x, p.y, true); sfx('coin'); }
        }
        emit('pickup', { kind: p.kind });
      }
    }
  }

  // --- drawing helpers ---
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function text(str, x, y, size, color, align, font) {
    ctx.font = `${font || '900'} ${size}px ${font ? 'system-ui, sans-serif' : '"Arial Black", system-ui, sans-serif'}`;
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color || '#fff';
    ctx.fillText(str, x, y);
  }
  function drawShipShape(x, y, color, tilt, scale, kind) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(tilt || 0); ctx.scale(scale || 1, scale || 1);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (kind === 'wasp') {
      ctx.moveTo(0, -16); ctx.lineTo(5, 6); ctx.lineTo(16, 12); ctx.lineTo(4, 10); ctx.lineTo(0, 14); ctx.lineTo(-4, 10); ctx.lineTo(-16, 12); ctx.lineTo(-5, 6);
    } else if (kind === 'bulwark') {
      ctx.moveTo(0, -14); ctx.lineTo(10, -4); ctx.lineTo(14, 10); ctx.lineTo(6, 14); ctx.lineTo(-6, 14); ctx.lineTo(-14, 10); ctx.lineTo(-10, -4);
    } else if (kind === 'comet') {
      ctx.moveTo(0, -20); ctx.lineTo(4, -2); ctx.lineTo(12, 10); ctx.lineTo(0, 8); ctx.lineTo(-12, 10); ctx.lineTo(-4, -2);
    } else {
      ctx.moveTo(0, -17); ctx.lineTo(6, 2); ctx.lineTo(15, 12); ctx.lineTo(5, 9); ctx.lineTo(0, 13); ctx.lineTo(-5, 9); ctx.lineTo(-15, 12); ctx.lineTo(-6, 2);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Cockpit + engine glow.
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, -4, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fb923c';
    ctx.beginPath(); ctx.moveTo(-4, 13); ctx.lineTo(0, 13 + 6 + Math.random() * 5); ctx.lineTo(4, 13); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function drawEnemyShape(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    const col = (ENEMY_TYPES[e.type] || ENEMY_TYPES.drone).color;
    ctx.fillStyle = e.flash > 0 ? '#fff' : col;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (e.type === 'fighter') {
      ctx.moveTo(0, e.r); ctx.lineTo(e.r * 0.8, -e.r * 0.4); ctx.lineTo(0, -e.r); ctx.lineTo(-e.r * 0.8, -e.r * 0.4);
    } else if (e.type === 'weaver') {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + e.t;
        const px = Math.cos(a) * e.r, py = Math.sin(a) * e.r;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    } else if (e.type === 'gunship' || e.isBoss || e.isMid) {
      ctx.moveTo(0, e.r); ctx.lineTo(e.r, 0); ctx.lineTo(0, -e.r); ctx.lineTo(-e.r, 0);
      ctx.moveTo(-e.r * 0.6, 0); ctx.lineTo(e.r * 0.6, 0);
    } else if (e.type === 'kamikaze') {
      ctx.moveTo(0, e.r); ctx.lineTo(e.r * 0.7, 0); ctx.lineTo(0, -e.r); ctx.lineTo(-e.r * 0.7, 0);
    } else {
      ctx.arc(0, 0, e.r, 0, Math.PI * 2);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#0b1020';
    ctx.beginPath(); ctx.arc(0, 0, Math.max(2, e.r * 0.3), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if ((e.isBoss || e.isMid) && e.maxHp > 0) {
      const w = 90;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(e.x - w / 2, e.y - e.r - 14, w, 6);
      ctx.fillStyle = '#f87171';
      ctx.fillRect(e.x - w / 2, e.y - e.r - 14, w * clamp(e.hp / e.maxHp, 0, 1), 6);
    }
  }

  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#070a1c'); g.addColorStop(0.55, '#0b1030'); g.addColorStop(1, '#12082a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Nebula tint per stage.
    const tint = STAGES[S.stage - 1] ? STAGES[S.stage - 1].color : '#a78bfa';
    ctx.globalAlpha = 0.10;
    ctx.fillStyle = tint;
    ctx.beginPath(); ctx.arc(W * 0.8, H * 0.2, 180, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(W * 0.15, H * 0.75, 140, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    for (let l = 0; l < 3; l++) {
      for (const s of stars[l]) {
        const a = 0.35 + l * 0.2 + Math.sin(s.tw) * 0.15;
        ctx.globalAlpha = clamp(a, 0.1, 1);
        ctx.fillStyle = l === 2 ? '#fff' : '#c7d2fe';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.s, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawHUD() {
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    text('SCORE ' + S.score.toLocaleString(), 16, 14, 18, '#fff', 'left');
    text('BEST ' + Math.max(S.best, blob.bestScore || 0).toLocaleString(), 16, 36, 12, '#94a3b8', 'left');
    text('x' + S.mult + '  CHAIN ' + S.chain, 16, 54, 13, S.mult >= 4 ? '#fbbf24' : '#a3e635', 'left');
    text('GRAZE ' + S.grazes, 16, 72, 12, '#22d3ee', 'left');
    // Lives / bombs / shield, top-right.
    text('♥'.repeat(Math.max(0, S.lives + 1)) , W - 16, 14, 16, '#f87171', 'right');
    text('BOMB x' + S.bombs + (S.modNoBomb ? ' (NO-BOMB)' : ''), W - 16, 36, 13, '#fbbf24', 'right');
    if (S.shield > 0) text('SHIELD x' + S.shield, W - 16, 54, 13, '#22d3ee', 'right');
    text('HULL ' + Math.ceil(P.hull) + '/' + P.maxHull, W - 16, 72, 12, '#94a3b8', 'right');
    // Stage progress bar.
    const prog = clamp(S.time / (S.stageScript ? S.stageScript.length : 75), 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(W / 2 - 140, 12, 280, 8);
    ctx.fillStyle = STAGES[S.stage - 1].color;
    ctx.fillRect(W / 2 - 140, 12, 280 * prog, 8);
    text('STAGE ' + S.stage + ' — ' + STAGES[S.stage - 1].name, W / 2, 32, 12, '#e2e8f0');
    // Weapons line.
    const wline = 'SPREAD ' + P.weapons.spread + '  HOMING ' + P.weapons.homing + '  BEAM ' + P.weapons.beam + '  DRONES ' + (drones.filter((d) => d.alive).length);
    text(wline, W / 2, H - 18, 11, '#94a3b8');
    // Boss HP bar.
    let boss = null;
    for (const e of enemies) if (e.alive && (e.isBoss || e.isMid)) { boss = e; break; }
    if (boss) {
      const bw = 420;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(W / 2 - bw / 2, 52, bw, 14, 7); ctx.fill();
      ctx.fillStyle = '#f87171'; rr(W / 2 - bw / 2, 52, bw * clamp(boss.hp / boss.maxHp, 0, 1), 14, 7); ctx.fill();
      text((boss.name || 'BOSS') + '  ' + Math.max(0, boss.hp) + ' / ' + boss.maxHp, W / 2, 74, 12, '#fecaca');
    }
    if (S.warnT > 0) {
      const blink = Math.floor(S.warnT * 6) % 2 === 0;
      if (blink) text('!! WARNING !!', W / 2, H / 2 - 60, 30, '#f87171');
    }
  }

  function drawPlaying() {
    drawBackground();
    // Pickups.
    for (const p of pickups) {
      if (!p.alive) continue;
      const col = p.kind === 'P' ? '#a3e635' : (p.kind === 'S' ? '#22d3ee' : '#fbbf24');
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(Math.sin(p.t * 3) * 0.2);
      ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
      rr(-11, -11, 22, 22, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#0b1020';
      text(p.kind, 0, 1, 13, '#0b1020');
      ctx.restore();
    }
    for (const e of enemies) if (e.alive) drawEnemyShape(e);
    // Drones.
    for (const d of drones) {
      if (!d.alive) continue;
      const dx = P.x + Math.cos(d.angle) * 46, dy = P.y + Math.sin(d.angle) * 46;
      ctx.fillStyle = '#a3e635';
      ctx.beginPath(); ctx.arc(dx, dy, 6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(163,230,53,0.4)'; ctx.beginPath(); ctx.moveTo(P.x, P.y); ctx.lineTo(dx, dy); ctx.stroke();
    }
    // Player (blink while invulnerable).
    if (P.alive && !(P.invuln > 0 && Math.floor(P.invuln * 12) % 2 === 0)) {
      // Focus hitbox dot.
      const focus = actionD('action3');
      drawShipShape(P.x, P.y, shipDef().color, P.tilt, 1, shipDef().id);
      if (P.muzzle > 0) {
        ctx.fillStyle = 'rgba(255,240,150,0.9)';
        ctx.beginPath(); ctx.arc(P.x, P.y - 20, 5, 0, Math.PI * 2); ctx.fill();
      }
      if (S.shield > 0) {
        ctx.strokeStyle = 'rgba(34,211,238,0.8)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(P.x, P.y, 24 + Math.sin(S.time * 4) * 2, 0, Math.PI * 2); ctx.stroke();
      }
      if (focus) {
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(P.x, P.y, 3, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(P.x, P.y, 8, 0, Math.PI * 2); ctx.stroke();
      }
    }
    // Player bullets (glow).
    for (const b of pBullets) {
      if (!b.alive) continue;
      ctx.save();
      ctx.shadowColor = b.kind === 'beam' ? '#f472b6' : '#22d3ee';
      ctx.shadowBlur = 8;
      ctx.fillStyle = b.kind === 'beam' ? '#f472b6' : (b.kind === 'missile' ? '#fb923c' : '#a5f3fc');
      if (b.kind === 'beam') ctx.fillRect(b.x - 3, b.y - 16, 6, 32);
      else { ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    // Enemy bullets (glow orbs).
    for (const b of eBullets) {
      if (!b.alive) continue;
      ctx.save();
      ctx.shadowColor = '#f87171'; ctx.shadowBlur = 10;
      ctx.fillStyle = '#fca5a5';
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(b.x, b.y, 2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (particles) particles.render();
    drawHUD();
    if (S.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,' + clamp(S.flash * 2, 0, 0.7) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    // Touch controls hint (stick drawn by the shared helper when active).
    const i = inp();
    if (i && i.stick && i.stick().active && i.drawStick) i.drawStick(ctx, 90, H - 90, 48);
    if (i && i.gamepadConnected && i.gamepadConnected()) text('GAMEPAD CONNECTED', W - 16, H - 36, 11, '#a3e635', 'right');
  }

  function menuRow(y, label, value, selected, hint) {
    ctx.fillStyle = selected ? 'rgba(34,211,238,0.18)' : 'rgba(255,255,255,0.04)';
    rr(W / 2 - 260, y - 20, 520, 40, 10); ctx.fill();
    ctx.strokeStyle = selected ? '#22d3ee' : 'rgba(255,255,255,0.15)';
    ctx.lineWidth = selected ? 2 : 1; rr(W / 2 - 260, y - 20, 520, 40, 10); ctx.stroke();
    text(label, W / 2 - 244, y, 15, selected ? '#fff' : '#cbd5e1', 'left');
    if (value) text(value, W / 2 + 244, y, 15, '#fbbf24', 'right');
    if (hint && selected) text(hint, W / 2, y + 30, 11, '#94a3b8');
  }

  function drawTitle() {
    drawBackground();
    text('STAR DEFENDER', W / 2, 84, 46, '#22d3ee');
    text('A shoot-em-up across five stages  •  graze, bomb, survive', W / 2, 122, 14, '#94a3b8');
    const ship = shipDef();
    drawShipShape(W / 2, 168, ship.color, 0, 1.6, ship.id);
    text(ship.name + ' — ' + ship.ability, W / 2, 200, 13, ship.color);
    const rows = [
      ['▶  START STAGE', 'Stage ' + (S.stageIdx + 1) + ' — ' + STAGES[S.stageIdx].name],
      ['STAGE', '◀ ' + STAGES[S.stageIdx].name + ' ▶  (' + (blob.unlockedStages || 1) + ' unlocked)'],
      ['SHIP', '◀ ' + ship.name + ' ▶'],
      ['HANGAR — upgrades', (blob.credits || 0) + ' credits'],
      ['MODIFIERS', (S.modNoBomb ? 'NO-BOMB ' : '') + (S.modOneLife ? '1-LIFE ' : '') + ((!S.modNoBomb && !S.modOneLife) ? 'none' : '') + '  (x' + creditMult().toFixed(2) + ' credits)'],
      ['HOW TO PLAY', 'H for help'],
    ];
    for (let k = 0; k < rows.length; k++) menuRow(240 + k * 46, rows[k][0], rows[k][1], S.menuIdx === k, k === 4 ? 'No-bomb x1.5, 1-life x2 — press M to toggle 1-life, F auto-fire' : null);
    text('BEST ' + (blob.bestScore || 0).toLocaleString() + '   •   ' + (blob.credits || 0) + ' credits   •   ' + (opt && opt.difficulty ? opt.difficulty.toUpperCase() : 'NORMAL') + ' difficulty', W / 2, 540, 13, '#94a3b8');
    text('↑↓ select   ←→ change   Enter start   Esc pause in-game', W / 2, 566, 12, '#64748b');
  }

  function drawHangar() {
    drawBackground();
    text('HANGAR', W / 2, 70, 36, '#fbbf24');
    text('Spend run credits on permanent upgrades. Credits: ' + (blob.credits || 0), W / 2, 106, 14, '#e2e8f0');
    for (let k = 0; k < UPGRADES.length; k++) {
      const up = UPGRADES[k];
      const lvl = blob[up.key] || 0;
      const cost = up.cost * (lvl + 1);
      const val = lvl >= up.max ? 'MAX' : (cost + ' credits  •  Lv ' + lvl + '/' + up.max);
      menuRow(160 + k * 52, up.label + ' — ' + up.desc, val, S.hangarIdx === k);
    }
    menuRow(160 + UPGRADES.length * 52, '◀  BACK TO TITLE', '', S.hangarIdx === UPGRADES.length);
    text('↑↓ select   Enter buy   Esc back', W / 2, 540, 12, '#64748b');
  }

  function drawHowto() {
    drawBackground();
    ctx.fillStyle = 'rgba(2,6,23,0.82)'; rr(W / 2 - 340, 60, 680, 480, 16); ctx.fill();
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2; rr(W / 2 - 340, 60, 680, 480, 16); ctx.stroke();
    text('HOW TO PLAY', W / 2, 96, 28, '#22d3ee');
    const lines = [
      'MOVE — WASD / arrows / left stick / gamepad',
      'FIRE — hold J / Space / A button (F toggles auto-fire)',
      'BOMB — K / B button: clears bullets, hurts everything',
      'FOCUS — hold L / LB: slow down, show hitbox, graze easier',
      'GRAZE — skim enemy bullets for points + score',
      'CHAIN — kills without taking a hit raise your x8 multiplier',
      'POWER-UPS — P power, S shield, B bomb. Power cycles weapons:',
      '  spread → homing → beam → drones. Spread + homing = seeking spread.',
      'SHIELD — absorbs one hit, then recharges (Bulwark: 8s).',
      'LIVES — 3 (1 on 1-life runs). Extra life at 50k / 150k / 300k.',
      'BOSSES — mid-boss, then a multi-phase boss per stage. 5 stages.',
      'HANGAR — spend credits on hull, firepower, speed, bombs, drones.',
    ];
    for (let k = 0; k < lines.length; k++) text(lines[k], W / 2, 140 + k * 30, 14, k === 6 ? '#fbbf24' : '#e2e8f0');
    text('Enter / Esc — back', W / 2, 516, 13, '#94a3b8');
  }

  function overlayPanel(title, lines, footer) {
    ctx.fillStyle = 'rgba(2,6,23,0.78)'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(15,23,42,0.92)'; rr(W / 2 - 300, H / 2 - 150, 600, 300, 16); ctx.fill();
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2; rr(W / 2 - 300, H / 2 - 150, 600, 300, 16); ctx.stroke();
    text(title, W / 2, H / 2 - 116, 28, '#22d3ee');
    for (let k = 0; k < lines.length; k++) text(lines[k], W / 2, H / 2 - 70 + k * 28, 15, '#e2e8f0');
    if (footer) text(footer, W / 2, H / 2 + 122, 13, '#94a3b8');
  }

  function drawStageClear() {
    drawBackground();
    const inf = S.stageClearInfo || { stage: S.stage, score: S.score, grazes: 0, kills: 0, stageBonus: 0, grazeBonus: 0, noDeathBonus: 0, credits: 0, xp: 0, shards: 0, maxMult: 1 };
    overlayPanel('STAGE ' + inf.stage + ' CLEAR!', [
      'Score: ' + inf.score.toLocaleString(),
      'Kills: ' + inf.kills + '    Grazes: ' + inf.grazes + '    Max multiplier: x' + inf.maxMult,
      'Stage bonus +' + inf.stageBonus + '   Graze bonus +' + inf.grazeBonus + '   No-death +' + inf.noDeathBonus,
      'Credits earned: +' + inf.credits + '   XP +' + inf.xp + '   Shards +' + inf.shards,
      inf.stage < 5 ? 'Next: Stage ' + (inf.stage + 1) + ' — ' + STAGES[inf.stage].name : 'Campaign complete!',
    ], 'Enter — continue    Esc — title');
  }
  function drawGameOver() {
    drawBackground();
    overlayPanel('GAME OVER', [
      'Score: ' + S.score.toLocaleString() + '    Best: ' + Math.max(S.best, blob.bestScore || 0).toLocaleString(),
      'Reached Stage ' + S.stage + ' — ' + STAGES[S.stage - 1].name,
      'Kills: ' + S.kills + '    Grazes: ' + S.grazes + '    Bosses: ' + S.bosses,
      'Credits earned: +' + (S.creditsEarned || 0) + '   XP +' + S.xpEarned,
      'Seed: ' + (opt ? opt.seed : 0),
    ], 'R / Enter — retry    Esc — title');
  }
  function drawVictory() {
    drawBackground();
    overlayPanel('★ CAMPAIGN VICTORY ★', [
      'All 5 stages cleared — the Swarm Sovereign is destroyed!',
      'Final score: ' + S.score.toLocaleString(),
      'Kills: ' + S.kills + '    Grazes: ' + S.grazes + '    Max multiplier: x' + S.maxMult,
      'Credits earned: +' + (S.creditsEarned || 0) + '   XP +' + S.xpEarned + '   Shards +' + S.shardsEarned,
      'Seed: ' + (opt ? opt.seed : 0),
    ], 'Enter — title');
  }

  // --- public interface ---
  function update(dt) {
    if (destroyed || !ctx) return;
    const step = dt || 1 / 60;
    for (let i = tweens.length - 1; i >= 0; i--) {
      tweens[i].update(step);
      if (tweens[i].done) tweens.splice(i, 1);
    }
    if (particles) particles.update(step);
    if (shake) shake.update(step);
    switch (S.screen) {
      case 'title': updateTitle(step); break;
      case 'hangar': updateHangar(step); break;
      case 'howto': updateHowto(); break;
      case 'playing': updatePlaying(step); break;
      case 'paused': updatePaused(); break;
      case 'stageclear': updateStageClear(step); break;
      case 'gameover': updateGameOver(); break;
      case 'victory': updateVictory(); break;
      default: updateTitle(step); break;
    }
  }

  function render() {
    if (destroyed || !ctx) return;
    ctx.save();
    if (shake) shake.apply(ctx);
    switch (S.screen) {
      case 'title': drawTitle(); break;
      case 'hangar': drawHangar(); break;
      case 'howto': drawHowto(); break;
      case 'playing': drawPlaying(); break;
      case 'paused': drawPlaying(); overlayPanel('PAUSED', ['Score: ' + S.score.toLocaleString() + '   Stage ' + S.stage, 'Enter / Esc — resume', 'R — restart stage'], 'Esc — quit to title'); break;
      case 'stageclear': drawStageClear(); break;
      case 'gameover': drawGameOver(); break;
      case 'victory': drawVictory(); break;
      default: drawTitle(); break;
    }
    ctx.restore();
  }

  return {
    id: 'defender',
    title: 'Star Defender',
    init(c, options) {
      ctx = c; opt = options || {};
      W = (opt.width || 960); H = (opt.height || 600);
      reducedMotion = !!(opt.save && opt.save.settings && opt.save.settings.reducedMotion);
      blob = defaultBlob();
      if (opt.save && opt.save.games && opt.save.games.defender) {
        const b = opt.save.games.defender;
        blob = Object.assign(defaultBlob(), b);
        blob.weapons = Object.assign({ spread: 0, beam: 0, homing: 0, drones: 0 }, b.weapons || {});
      }
      if (opt.save && opt.save.games) opt.save.games.defender = blob;
      S.best = blob.bestScore || 0;
      S.shipIdx = Math.max(0, SHIPS.findIndex((s) => s.id === blob.ship));
      if (S.shipIdx < 0) S.shipIdx = 0;
      S.stageIdx = 0;
      const seed = opt.seed !== undefined ? opt.seed : 1337;
      initStars(seed);
      particles = createParticles(ctx, { max: reducedMotion ? 160 : 400, reducedMotion });
      shake = createShake({ enabled: !reducedMotion });
      // Click-to-select on menus (mouse/touch): map clicks to the menu rows.
      if (opt.canvas && typeof opt.canvas.addEventListener === 'function') {
        const onClick = (ev) => {
          try {
            const r = opt.canvas.getBoundingClientRect();
            const mx = ((ev.clientX - r.left) / r.width) * W;
            const my = ((ev.clientY - r.top) / r.height) * H;
            if (S.screen === 'title') {
              for (let k = 0; k < 6; k++) {
                if (my >= 220 + k * 46 && my <= 260 + k * 46 && mx >= W / 2 - 260 && mx <= W / 2 + 260) {
                  S.menuIdx = k;
                  if (k === 0) startRun(S.stageIdx + 1);
                  else if (k === 3) S.screen = 'hangar';
                  else if (k === 5) { S.prevScreen = 'title'; S.screen = 'howto'; }
                  else if (k === 1) S.stageIdx = (S.stageIdx + 1) % (blob.unlockedStages || 1);
                  else if (k === 2) { S.shipIdx = (S.shipIdx + 1) % SHIPS.length; blob.ship = SHIPS[S.shipIdx].id; }
                  else if (k === 4) S.modNoBomb = !S.modNoBomb;
                  sfx('uiClick');
                }
              }
            } else if (S.screen === 'hangar') {
              for (let k = 0; k <= UPGRADES.length; k++) {
                if (my >= 140 + k * 52 && my <= 180 + k * 52) { S.hangarIdx = k; if (k >= UPGRADES.length) S.screen = 'title'; }
              }
            } else if (S.screen === 'howto' || S.screen === 'stageclear' || S.screen === 'victory') {
              if (S.screen === 'howto') S.screen = S.prevScreen || 'title';
              else if (S.screen === 'stageclear' && S.stage < 5) startRun(S.stage + 1);
              else S.screen = 'title';
            }
          } catch (e) {}
        };
        opt.canvas.addEventListener('click', onClick);
        listeners.push([opt.canvas, 'click', onClick]);
      }
      S.screen = 'title';
      // A tiny intro tween on the title ship (uses the shared tween helper).
      tweens.push(tween(S, 'warnT', 0, 0.1, 'outQuad'));
      emit('ready', { id: 'defender' });
    },
    update,
    render,
    pause() {
      if (S.screen === 'playing') {
        S.screen = 'paused'; S.paused = true; duck(0.3);
        try { if (opt && opt.callbacks && opt.callbacks.onPause) opt.callbacks.onPause(true); } catch (e) {}
      }
    },
    resume() { resumeGame(); },
    destroy() {
      destroyed = true;
      musicStop();
      if (particles) particles.clear();
      for (const [el, type, fn] of listeners) {
        try { el.removeEventListener(type, fn); } catch (e) {}
      }
      listeners.length = 0;
      tweens.length = 0;
    },
    getRunSummary,
  };
}
