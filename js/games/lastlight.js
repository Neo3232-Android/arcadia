// lastlight.js — Last Light (ARCADIA game 5)
// Survivor roguelite: auto-attacking hero vs a swarming arena. The hero
// carries the last light; XP gems level the hero up into a 3-choice draft;
// weapons pair with passives and EVOLVE at max level. 3 characters,
// 3 stages, 15-minute runs, timed elites, final boss at 15:00.
// All procedural content derives from options.rng / the run seed so a run
// is reproducible. No localStorage, no AudioContext, no top-level DOM access.
import { createParticles, createShake } from '../engine/particles.js';
import { makeRng, hashSeed } from '../engine/rng.js';

export const ARENA_W = 2400;
export const ARENA_H = 1800;
export const RUN_LENGTH = 900; // 15 minutes, seconds
export const BOSS_TIME = 900;
export const ELITE_INTERVAL = 120;

const TAU = Math.PI * 2;
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }

// ---------------------------------------------------------------------------
// Data tables
// ---------------------------------------------------------------------------
export const CHARACTERS = [
  { id: 'wren', name: 'Wren', color: '#fde68a', weapon: 'lance',
    bonus: '+12% move speed', desc: 'A swift lantern-bearer. Starts with the Light Lance.' },
  { id: 'bram', name: 'Bram', color: '#fb923c', weapon: 'orbs',
    bonus: '+30 max HP', desc: 'A stout ember-keeper. Starts with Ember Orbs.' },
  { id: 'sable', name: 'Sable', color: '#a78bfa', weapon: 'chain',
    bonus: '+35% pickup radius', desc: 'A quiet storm-caller. Starts with Chain Lightning.' },
];

export const STAGES = [
  { id: 1, name: 'Ashen Field', color: '#f97316', ground: '#191411',
    hazard: 'ember', hazardName: 'Ember Storms',
    desc: 'Shamblers and crawlers drift through the ash.',
    enemies: ['shambler', 'crawler', 'splitter'],
    boss: { name: 'Ashen Warden', hp: 2600, speed: 42, dmg: 20, r: 42, color: '#f97316' } },
  { id: 2, name: 'Sunken Hollow', color: '#4ade80', ground: '#101a14',
    hazard: 'pool', hazardName: 'Toxic Pools',
    desc: 'Spitters and armored husks lurk in the damp dark.',
    enemies: ['crawler', 'spitter', 'husk', 'shambler'],
    boss: { name: 'Hollow Matriarch', hp: 4300, speed: 48, dmg: 24, r: 46, color: '#4ade80' } },
  { id: 3, name: 'The Hollow Gate', color: '#a78bfa', ground: '#14101d',
    hazard: 'dark', hazardName: 'Darkness Pulses',
    desc: 'Wraiths and brutes guard the gate itself.',
    enemies: ['wraith', 'brute', 'spitter', 'husk', 'crawler'],
    boss: { name: 'The Gatekeeper', hp: 6200, speed: 54, dmg: 28, r: 50, color: '#a78bfa' } },
];

export const ENEMY_TYPES = {
  shambler: { name: 'Shambler', hp: 18, speed: 44, dmg: 8, r: 14, color: '#9a7b4f', xp: 1 },
  crawler:  { name: 'Crawler', hp: 10, speed: 98, dmg: 6, r: 10, color: '#a3e635', xp: 1 },
  splitter: { name: 'Splitter', hp: 26, speed: 56, dmg: 8, r: 16, color: '#f472b6', xp: 2, splits: 2 },
  spitter:  { name: 'Spitter', hp: 22, speed: 50, dmg: 6, r: 13, color: '#4ade80', xp: 2, ranged: true },
  husk:     { name: 'Armored Husk', hp: 72, speed: 30, dmg: 12, r: 19, color: '#94a3b8', xp: 3, armor: 2 },
  wraith:   { name: 'Wraith', hp: 34, speed: 112, dmg: 10, r: 12, color: '#c4b5fd', xp: 3 },
  brute:    { name: 'Brute', hp: 165, speed: 34, dmg: 18, r: 24, color: '#f87171', xp: 5 },
};

// Weapons: each pairs with one passive; at weapon level 5 + passive owned
// the draft can offer its EVOLUTION. maxLevel 5 for every weapon/passive.
export const WEAPONS = {
  lance: { name: 'Light Lance', icon: '➶', color: '#fde68a', passive: 'focus',
    desc: 'Piercing lances fire at the nearest foe.',
    evo: 'Dawnpiercer', evoDesc: 'Endless pierce, searing crits, twin lances.' },
  orbs: { name: 'Ember Orbs', icon: '✦', color: '#fb923c', passive: 'swift',
    desc: 'Burning orbs circle you and scorch what they touch.',
    evo: 'Solar Crown', evoDesc: 'A blazing crown of orbs that leaves fire behind.' },
  nova: { name: 'Frost Nova', icon: '❄', color: '#7dd3fc', passive: 'heart',
    desc: 'A freezing pulse bursts out around you, chilling foes.',
    evo: 'Glacier Heart', evoDesc: 'A vast frozen heart that locks the horde in ice.' },
  chain: { name: 'Chain Lightning', icon: 'ϟ', color: '#c4b5fd', passive: 'magnet',
    desc: 'Lightning arcs between nearby enemies.',
    evo: 'Stormcaller', evoDesc: 'The storm answers you: more arcs, wider reach.' },
  blades: { name: 'Blade Spin', icon: '✕', color: '#e2e8f0', passive: 'armor',
    desc: 'Whirling blades orbit you and shred the swarm.',
    evo: 'Hurricane Edge', evoDesc: 'A hurricane of steel — faster, deadlier, wider.' },
  starfall: { name: 'Starfall', icon: '★', color: '#fbbf24', passive: 'lucky',
    desc: 'Meteors crash down on random enemies.',
    evo: "Comet's End", evoDesc: 'Comets rain down, each one bursting wide.' },
};

export const PASSIVES = {
  focus:  { name: 'Focus', icon: '◎', color: '#fde68a', desc: '+12% damage per level.' },
  swift:  { name: 'Swift Boots', icon: '»', color: '#fb923c', desc: '+8% move speed per level.' },
  heart:  { name: 'Heartstone', icon: '♥', color: '#f87171', desc: '+20 max HP per level (heals 20).' },
  magnet: { name: 'Magnet', icon: '◉', color: '#4ade80', desc: '+25% pickup radius per level.' },
  armor:  { name: 'Armor', icon: '▣', color: '#94a3b8', desc: '-8% damage taken per level.' },
  lucky:  { name: 'Lucky Coin', icon: '☘', color: '#fbbf24', desc: '+8% crit chance per level.' },
};

export const SHOP_ITEMS = [
  { id: 'damage', name: '+Damage', desc: '+6% damage per level', max: 5, cost: (l) => 50 * (l + 1) },
  { id: 'hp', name: '+Max HP', desc: '+15 max HP per level', max: 5, cost: (l) => 50 * (l + 1) },
  { id: 'speed', name: '+Move Speed', desc: '+4% move speed per level', max: 5, cost: (l) => 40 * (l + 1) },
  { id: 'magnet', name: '+Magnet', desc: '+12% pickup radius per level', max: 5, cost: (l) => 40 * (l + 1) },
  { id: 'revive', name: 'Revive', desc: 'Cheat death once per level', max: 2, cost: (l) => 150 * (l + 1) },
];

export const DIFF = {
  easy:   { hp: 0.8, spawn: 0.85, dmg: 0.8, label: 'Easy' },
  normal: { hp: 1.0, spawn: 1.0, dmg: 1.0, label: 'Normal' },
  hard:   { hp: 1.35, spawn: 1.25, dmg: 1.25, label: 'Hard' },
};

function defaultBlob() {
  return {
    embers: 0,
    upgrades: { damage: 0, hp: 0, speed: 0, magnet: 0, revive: 0 },
    unlockedChars: ['wren'],
    unlockedStages: [1],
    best: 0,
    wins: {},
    history: [],
    totalRuns: 0,
    totalKills: 0,
  };
}

function xpNeedFor(level) { return 15 + (level - 1) * 10; }
function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

// ---------------------------------------------------------------------------
// buildRun — pure, deterministic run plan (used by the live run and by tests).
// Same (seed, characterId, stageId) -> same plan, every time.
// ---------------------------------------------------------------------------
export function buildRun(seed, characterId, stageId) {
  const stage = STAGES.find((s) => s.id === stageId) || STAGES[0];
  const rng = makeRng(hashSeed(String(seed) + ':' + String(characterId) + ':stage' + stage.id));
  const spawnSchedule = [];
  for (let t = 0; t < RUN_LENGTH; t += 10) {
    const minute = t / 60;
    const count = Math.round(3 + minute * 2.2 + rng.range(0, 3));
    const types = [];
    for (let i = 0; i < count; i++) {
      // Later minutes weight toward the stage's nastier types.
      const pool = stage.enemies.slice();
      if (minute >= 2 && stage.enemies.length > 2) pool.push(stage.enemies[stage.enemies.length - 1]);
      if (minute >= 5) pool.push(stage.enemies[stage.enemies.length - 1]);
      types.push(rng.pick(pool));
    }
    spawnSchedule.push({ t, types });
  }
  const eliteTimes = [];
  for (let t = ELITE_INTERVAL; t < BOSS_TIME; t += ELITE_INTERVAL) eliteTimes.push(t);
  const hazards = [];
  for (let t = 20; t < RUN_LENGTH; t += 25) {
    hazards.push({
      t,
      kind: stage.hazard,
      x: Math.round(rng.range(200, ARENA_W - 200)),
      y: Math.round(rng.range(200, ARENA_H - 200)),
    });
  }
  return {
    seed: String(seed), characterId, stageId: stage.id,
    spawnSchedule, eliteTimes, bossTime: BOSS_TIME, hazards,
    durationSec: RUN_LENGTH,
  };
}

// ---------------------------------------------------------------------------
// Game factory
// ---------------------------------------------------------------------------
export default function createGame() {
  let S = null; // per-instance state, created in init()

  function safe(fn) { try { fn(); } catch (e) { /* stubbed host: ignore */ } }
  function sfx(name, opts) { if (S && S.audio && typeof S.audio.sfx === 'function') safe(() => S.audio.sfx(name, opts)); }
  function toast(msg) { if (S && S.cb && typeof S.cb.onToast === 'function') safe(() => S.cb.onToast(msg)); }
  function emit(evt, payload) { if (S && S.cb && typeof S.cb.onEvent === 'function') safe(() => S.cb.onEvent(evt, payload)); }

  // ---- save blob ---------------------------------------------------------
  function ensureBlob(save) {
    const base = defaultBlob();
    if (!save || typeof save !== 'object') return base;
    if (!save.games || typeof save.games !== 'object') save.games = {};
    const b = save.games.lastlight;
    if (!b || typeof b !== 'object') { save.games.lastlight = base; return base; }
    for (const k of Object.keys(base)) if (b[k] === undefined) b[k] = base[k];
    b.upgrades = { ...base.upgrades, ...(b.upgrades || {}) };
    if (!Array.isArray(b.unlockedChars)) b.unlockedChars = ['wren'];
    if (!Array.isArray(b.unlockedStages)) b.unlockedStages = [1];
    if (!Array.isArray(b.history)) b.history = [];
    if (!b.wins || typeof b.wins !== 'object') b.wins = {};
    return b;
  }

  // ---- derived player stats ----------------------------------------------
  function passLvl(id) { return S.passives[id] || 0; }
  function dmgMul() {
    return (1 + 0.12 * passLvl('focus')) * (1 + 0.06 * S.blob.upgrades.damage);
  }
  function moveSpeed() {
    const ch = S.character;
    let m = 172 * (1 + 0.08 * passLvl('swift')) * (1 + 0.04 * S.blob.upgrades.speed);
    if (ch.id === 'wren') m *= 1.12;
    return m;
  }
  function pickupRadius() {
    let r = 120 * (1 + 0.25 * passLvl('magnet')) * (1 + 0.12 * S.blob.upgrades.magnet);
    if (S.character.id === 'sable') r *= 1.35;
    return r;
  }
  function maxHp() {
    let hp = 100 + 20 * passLvl('heart') + 15 * S.blob.upgrades.hp;
    if (S.character.id === 'bram') hp += 30;
    return hp;
  }
  function critChance() { return 0.05 + 0.08 * passLvl('lucky'); }
  function armorMul() { return Math.max(0.45, 1 - 0.08 * passLvl('armor')); }

  // ---- pools ---------------------------------------------------------------
  function makePool(n, factory) {
    const arr = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = factory();
    return arr;
  }
  function alloc(pool) {
    for (let i = 0; i < pool.length; i++) if (!pool[i].alive) return pool[i];
    return null;
  }
  function countAlive(pool) { let n = 0; for (const o of pool) if (o.alive) n++; return n; }

  // Spatial hash grid (cell 48px), cells preallocated and reused each frame.
  const CELL = 48;
  const GRID_COLS = Math.ceil(ARENA_W / CELL);
  const GRID_ROWS = Math.ceil(ARENA_H / CELL);
  const grid = [];
  for (let i = 0; i < GRID_COLS * GRID_ROWS; i++) grid.push([]);
  function gridRebuild() {
    for (const c of grid) c.length = 0;
    for (const e of S.enemies) {
      if (!e.alive) continue;
      const cx = clamp(Math.floor(e.x / CELL), 0, GRID_COLS - 1);
      const cy = clamp(Math.floor(e.y / CELL), 0, GRID_ROWS - 1);
      grid[cy * GRID_COLS + cx].push(e);
    }
  }
  function forEachNear(x, y, r, fn) {
    const x0 = clamp(Math.floor((x - r) / CELL), 0, GRID_COLS - 1);
    const x1 = clamp(Math.floor((x + r) / CELL), 0, GRID_COLS - 1);
    const y0 = clamp(Math.floor((y - r) / CELL), 0, GRID_ROWS - 1);
    const y1 = clamp(Math.floor((y + r) / CELL), 0, GRID_ROWS - 1);
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const cell = grid[cy * GRID_COLS + cx];
        for (let i = 0; i < cell.length; i++) fn(cell[i]);
      }
    }
  }

  // ---- spawning ------------------------------------------------------------
  function spawnEnemy(typeId, x, y, elite) {
    const e = alloc(S.enemies);
    if (!e) return null;
    const t = ENEMY_TYPES[typeId];
    const diff = S.diff;
    const hpScale = (1 + (S.time / 60) * 0.22) * diff.hp * (elite ? 6 : 1);
    e.alive = true; e.type = typeId; e.elite = !!elite;
    e.x = clamp(x, 20, ARENA_W - 20); e.y = clamp(y, 20, ARENA_H - 20);
    e.hp = t.hp * hpScale; e.maxHp = e.hp;
    e.speed = t.speed * (elite ? 0.9 : 1) * (1 + Math.min(0.3, S.time / 900));
    e.dmg = t.dmg * diff.dmg * (elite ? 1.5 : 1);
    e.r = t.r * (elite ? 1.55 : 1);
    e.xp = t.xp * (elite ? 5 : 1);
    e.armor = t.armor || 0;
    e.frozen = 0; e.burnT = 0; e.burnDps = 0; e.orbCd = 0; e.bladeCd = 0;
    e.hitT = 0; e.shootT = S.rng.range(1, 2.5); e.wob = S.rng.range(0, TAU);
    e.kx = 0; e.ky = 0;
    return e;
  }
  function spawnRing(typeId, elite) {
    const a = S.rng.range(0, TAU);
    const d = S.rng.range(560, 720);
    return spawnEnemy(typeId, S.player.x + Math.cos(a) * d, S.player.y + Math.sin(a) * d, elite);
  }
  function spawnGem(x, y, value) {
    const g = alloc(S.gems);
    if (!g) return;
    g.alive = true; g.x = x; g.y = y; g.value = value;
    g.vx = S.rng.range(-40, 40); g.vy = S.rng.range(-40, 40);
    g.t = S.rng.range(0, TAU);
  }
  function dropGems(e) {
    let left = e.xp;
    while (left >= 5) { spawnGem(e.x + S.rng.range(-14, 14), e.y + S.rng.range(-14, 14), 5); left -= 5; }
    while (left >= 1) { spawnGem(e.x + S.rng.range(-14, 14), e.y + S.rng.range(-14, 14), 1); left -= 1; }
    if (e.elite) for (let i = 0; i < 3; i++) spawnGem(e.x + S.rng.range(-20, 20), e.y + S.rng.range(-20, 20), 5);
  }
  function killEnemy(e, silent) {
    if (!e.alive) return;
    e.alive = false;
    S.kills++;
    if (e.type === 'splitter' && !silent) {
      for (let i = 0; i < 2; i++) {
        const c = spawnEnemy('crawler', e.x + S.rng.range(-18, 18), e.y + S.rng.range(-18, 18), false);
        if (c) { c.hp = c.maxHp * 0.6; }
      }
    }
    dropGems(e);
    const col = ENEMY_TYPES[e.type] ? ENEMY_TYPES[e.type].color : '#f97316';
    S.particles.burst(e.x, e.y, { count: e.elite ? 22 : 10, color: [col, '#ffffff'], speed: 150, life: 0.5, size: 3 });
    if (!silent) sfx('hit');
    if (e.elite) { sfx('explode'); S.shake.add(0.25); }
  }
  function damageEnemy(e, dmg, opts) {
    if (!e.alive) return;
    const crit = S.rng.next() < critChance();
    let d = dmg * (crit ? 2 : 1);
    if (e.armor) d = Math.max(1, d - e.armor);
    e.hp -= d; e.hitT = 0.12;
    if (opts && opts.burn) { e.burnT = 2.5; e.burnDps = Math.max(e.burnDps, dmg * 0.35); }
    if (opts && opts.freeze) e.frozen = Math.max(e.frozen, opts.freeze);
    if (opts && opts.knock) {
      const dx = e.x - (opts.fx || S.player.x), dy = e.y - (opts.fy || S.player.y);
      const l = Math.hypot(dx, dy) || 1;
      e.kx += (dx / l) * opts.knock; e.ky += (dy / l) * opts.knock;
    }
    if (S.rng.chance(0.25)) S.particles.text(e.x, e.y - e.r - 6, String(Math.round(d)), { color: crit ? '#fbbf24' : '#ffffff', size: crit ? 18 : 13, life: 0.7 });
    if (e.hp <= 0) killEnemy(e);
  }
  function nearestEnemy(x, y, maxD) {
    let best = null; let bd = maxD * maxD;
    forEachNear(x, y, maxD, (e) => {
      if (!e.alive) return;
      const dx = e.x - x, dy = e.y - y, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = e; }
    });
    return best;
  }

  // ---- run lifecycle --------------------------------------------------------
  function startRun() {
    const char = S.character;
    const stage = S.stage;
    S.plan = buildRun(S.seed, char.id, stage.id);
    S.time = 0; S.kills = 0; S.gemsCollected = 0; S.level = 1; S.xp = 0;
    S.xpNeed = xpNeedFor(1); S.ended = false; S.endReason = null;
    S.boss = null; S.bossActive = false; S.bossIntroT = 0; S.bossWarned = false;
    S.spawnIdx = 0; S.pending = []; S.spawnAcc = 0; S.eliteIdx = 0; S.hazardIdx = 0;
    S.hazardT = 14; S.darkPulseT = 0; S.ringFx = null; S.reviveLeft = S.blob.upgrades.revive;
    S.weapons = [{ id: char.weapon, level: 1, evolved: false, cd: 0.4, angle: 0, novaT: 0 }];
    S.passives = {};
    S.player = {
      x: ARENA_W / 2, y: ARENA_H / 2, r: 14, hp: maxHp(), invuln: 0,
      face: 1, walkT: 0, moving: false,
    };
    // Recompute hp now that passives are empty but char bonus applies.
    S.player.hp = maxHp();
    for (const p of S.enemies) p.alive = false;
    for (const p of S.bullets) p.alive = false;
    for (const p of S.ebullets) p.alive = false;
    for (const p of S.gems) p.alive = false;
    S.pools.length = 0; S.telegraphs.length = 0;
    S.particles.clear();
    S.cam.x = S.player.x - S.w / 2; S.cam.y = S.player.y - S.h / 2;
    // Decor dots, deterministic per seed.
    const drng = makeRng(hashSeed(String(S.seed) + ':decor'));
    S.decor.length = 0;
    for (let i = 0; i < 260; i++) {
      S.decor.push({ x: drng.range(0, ARENA_W), y: drng.range(0, ARENA_H), r: drng.range(1, 3.5), a: drng.range(0.08, 0.3) });
    }
    S.state = 'playing';
    S.paused = false;
    safe(() => S.audio.music.start('lastlight'));
    safe(() => S.audio.music.setIntensity(0.35));
    sfx('go');
    toast(stage.name + ' — survive 15:00. The light is yours to keep.');
    emit('runStart', { gameId: 'lastlight', seed: S.seed, stage: stage.id, character: char.id });
  }

  function endRun(victory) {
    if (S.ended) return;
    S.ended = true;
    S.endReason = victory ? 'victory' : 'defeat';
    const seconds = Math.floor(S.time);
    const score = S.kills * 10 + S.level * 100 + seconds;
    const embers = Math.floor(S.kills / 8) + S.level * 5 + Math.floor(seconds / 60) * 5 + (victory ? 100 : 0);
    S.embersEarned = embers;
    S.finalScore = score;
    const blob = S.blob;
    blob.embers += embers;
    blob.totalRuns++;
    blob.totalKills += S.kills;
    if (score > (blob.best || 0)) blob.best = score;
    // Unlocks: beating the stage-1 boss opens stage 2 and Bram; the same
    // victory also unlocks Sable (defeated the stage-1 boss), per spec.
    if (victory) {
      blob.wins[S.stage.id] = (blob.wins[S.stage.id] || 0) + 1;
      if (S.stage.id === 1) {
        if (!blob.unlockedStages.includes(2)) blob.unlockedStages.push(2);
        if (!blob.unlockedChars.includes('bram')) blob.unlockedChars.push('bram');
        if (!blob.unlockedChars.includes('sable')) blob.unlockedChars.push('sable');
      }
      if (S.stage.id === 2 && !blob.unlockedStages.includes(3)) blob.unlockedStages.push(3);
    }
    blob.history.unshift({ gameId: 'lastlight', score, seed: String(S.seed), date: Date.now(), stage: S.stage.id, level: S.level, kills: S.kills, timeSec: seconds, victory });
    if (blob.history.length > 10) blob.history.length = 10;
    S.state = victory ? 'victory' : 'gameover';
    safe(() => S.audio.music.stop());
    sfx(victory ? 'victory' : 'defeat');
    if (victory) sfx('highscore');
    const summary = getRunSummary();
    safe(() => S.cb.addXP && S.cb.addXP(Math.floor(score / 10)));
    safe(() => S.cb.addShards && S.cb.addShards(Math.max(5, Math.floor(embers / 2))));
    safe(() => S.cb.recordRun && S.cb.recordRun({ gameId: 'lastlight', score, seed: String(S.seed), date: Date.now() }));
    emit('runEnd', { gameId: 'lastlight', score, victory, seed: String(S.seed) });
    if (victory && S.cb.onVictory) safe(() => S.cb.onVictory(summary));
    else if (!victory && S.cb.onGameOver) safe(() => S.cb.onGameOver(summary));
  }

  function getRunSummary() {
    if (!S) return { score: 0, best: 0, xpEarned: 0, shardsEarned: 0, stats: { timeSurvivedSec: 0, level: 1, kills: 0, gemsCollected: 0, stage: 1 }, seed: '', durationSec: 0 };
    const seconds = Math.floor(S.time || 0);
    const score = S.finalScore != null ? S.finalScore : (S.kills * 10 + S.level * 100 + seconds);
    return {
      score,
      best: Math.max(S.blob ? S.blob.best || 0 : 0, score),
      xpEarned: Math.floor(score / 10),
      shardsEarned: Math.max(0, Math.floor((S.embersEarned || 0) / 2)),
      stats: { timeSurvivedSec: seconds, level: S.level, kills: S.kills, gemsCollected: S.gemsCollected, stage: S.stage ? S.stage.id : 1 },
      seed: String(S.seed),
      durationSec: seconds,
    };
  }

  // ---- level-up draft --------------------------------------------------------
  function buildDraft() {
    const pool = [];
    const ownedW = S.weapons.map((w) => w.id);
    for (const w of S.weapons) {
      if (w.evolved) continue;
      if (w.level >= 5) {
        const p = WEAPONS[w.id].passive;
        if (passLvl(p) >= 1) pool.push({ kind: 'evo', weapon: w.id, weight: 6 });
      } else {
        pool.push({ kind: 'weapon', weapon: w.id, weight: 3 });
      }
    }
    if (S.weapons.length < 4) {
      for (const id of Object.keys(WEAPONS)) {
        if (!ownedW.includes(id)) pool.push({ kind: 'newWeapon', weapon: id, weight: 2 });
      }
    }
    for (const id of Object.keys(PASSIVES)) {
      const l = passLvl(id);
      if (l < 5) pool.push({ kind: 'passive', passive: id, weight: 2 });
    }
    pool.push({ kind: 'heal', weight: 1 });
    pool.push({ kind: 'embers', weight: 1 });
    // Weighted draw of 3 distinct choices (keyed by kind+id).
    const picks = [];
    const bag = pool.slice();
    while (picks.length < 3 && bag.length) {
      let total = 0;
      for (const c of bag) total += c.weight;
      let r = S.rng.next() * total;
      let idx = 0;
      for (; idx < bag.length; idx++) { r -= bag[idx].weight; if (r <= 0) break; }
      idx = Math.min(idx, bag.length - 1);
      picks.push(bag.splice(idx, 1)[0]);
    }
    return picks;
  }
  function draftLabel(c) {
    if (c.kind === 'evo') return { title: WEAPONS[c.weapon].evo, sub: 'EVOLUTION — ' + WEAPONS[c.weapon].name, desc: WEAPONS[c.weapon].evoDesc, color: '#fbbf24', icon: '★' };
    if (c.kind === 'weapon') {
      const w = S.weapons.find((x) => x.id === c.weapon);
      return { title: WEAPONS[c.weapon].name + '  Lv ' + (w.level + 1), sub: 'Weapon upgrade', desc: WEAPONS[c.weapon].desc, color: WEAPONS[c.weapon].color, icon: WEAPONS[c.weapon].icon };
    }
    if (c.kind === 'newWeapon') return { title: 'New: ' + WEAPONS[c.weapon].name, sub: 'New weapon', desc: WEAPONS[c.weapon].desc, color: WEAPONS[c.weapon].color, icon: WEAPONS[c.weapon].icon };
    if (c.kind === 'passive') {
      const l = passLvl(c.passive);
      return { title: PASSIVES[c.passive].name + '  Lv ' + (l + 1), sub: l === 0 ? 'New passive' : 'Passive upgrade', desc: PASSIVES[c.passive].desc, color: PASSIVES[c.passive].color, icon: PASSIVES[c.passive].icon };
    }
    if (c.kind === 'heal') return { title: 'Second Wind', sub: 'Restore 40 HP', desc: 'Catch your breath. Heal 40 HP now.', color: '#4ade80', icon: '♥' };
    return { title: '+25 Embers', sub: 'Run reward', desc: 'Bank 25 embers for the permanent shop.', color: '#fb923c', icon: '◆' };
  }
  function applyDraft(c) {
    if (c.kind === 'evo') {
      const w = S.weapons.find((x) => x.id === c.weapon);
      w.evolved = true;
      S.particles.burst(S.player.x, S.player.y, { count: 40, color: ['#fbbf24', '#ffffff', WEAPONS[c.weapon].color], speed: 260, life: 1, size: 4 });
      toast(WEAPONS[c.weapon].evo + ' evolved!');
      emit('evolution', { weapon: c.weapon, evo: WEAPONS[c.weapon].evo });
    } else if (c.kind === 'weapon') {
      S.weapons.find((x) => x.id === c.weapon).level++;
    } else if (c.kind === 'newWeapon') {
      S.weapons.push({ id: c.weapon, level: 1, evolved: false, cd: 0.3, angle: S.rng.range(0, TAU), novaT: 0 });
    } else if (c.kind === 'passive') {
      S.passives[c.passive] = passLvl(c.passive) + 1;
      if (c.passive === 'heart') S.player.hp = Math.min(maxHp(), S.player.hp + 20);
    } else if (c.kind === 'heal') {
      S.player.hp = Math.min(maxHp(), S.player.hp + 40);
    } else if (c.kind === 'embers') {
      S.blob.embers += 25;
    }
    sfx('levelup');
    S.state = 'playing';
    S.draft = null;
  }
  function gainXp(amount) {
    S.xp += amount;
    while (S.xp >= S.xpNeed) {
      S.xp -= S.xpNeed;
      S.level++;
      S.xpNeed = xpNeedFor(S.level);
      S.draft = buildDraft();
      S.draftSel = 0;
      S.state = 'levelup';
      sfx('levelup');
      S.particles.burst(S.player.x, S.player.y, { count: 30, color: ['#fde68a', '#ffffff'], speed: 220, life: 0.9, size: 4 });
      emit('levelup', { level: S.level });
      break; // one draft at a time; leftover XP applies after choosing
    }
  }

  // ---- player damage / death --------------------------------------------------
  function hurtPlayer(dmg) {
    const p = S.player;
    if (p.invuln > 0 || S.state !== 'playing' || S.ended) return;
    const d = Math.max(1, Math.round(dmg * armorMul()));
    p.hp -= d;
    p.invuln = 0.6;
    S.shake.add(0.35);
    sfx('hurt');
    S.particles.burst(p.x, p.y, { count: 10, color: ['#f87171', '#ffffff'], speed: 140, life: 0.5, size: 3 });
    S.particles.text(p.x, p.y - 24, '-' + d, { color: '#f87171', size: 16, life: 0.8 });
    if (p.hp <= 0) {
      if (S.reviveLeft > 0) {
        S.reviveLeft--;
        p.hp = Math.round(maxHp() * 0.5);
        p.invuln = 2;
        for (const e of S.enemies) {
          if (!e.alive) continue;
          const dx = e.x - p.x, dy = e.y - p.y, dd = Math.hypot(dx, dy);
          if (dd < 260) damageEnemy(e, 60, { knock: 220 });
        }
        S.particles.burst(p.x, p.y, { count: 40, color: ['#fde68a', '#ffffff'], speed: 300, life: 1, size: 4 });
        toast('Revived! ' + S.reviveLeft + ' left.');
        sfx('powerup');
      } else {
        p.hp = 0;
        S.particles.burst(p.x, p.y, { count: 40, color: ['#f87171', '#fde68a'], speed: 260, life: 1, size: 4 });
        endRun(false);
      }
    }
  }

  // ---- weapons ----------------------------------------------------------------
  function fireBullet(x, y, vx, vy, dmg, pierce, color, size, kind) {
    const b = alloc(S.bullets);
    if (!b) return;
    b.alive = true; b.x = x; b.y = y; b.vx = vx; b.vy = vy;
    b.dmg = dmg; b.pierce = pierce; b.color = color; b.size = size || 5;
    b.life = 1.6; b.kind = kind || 'bolt'; b.hitSet = b.hitSet || new Set();
    b.hitSet.clear();
  }
  function updateWeapons(dt) {
    const p = S.player;
    for (const w of S.weapons) {
      w.cd -= dt;
      const lvl = w.level, evo = w.evolved;
      const dmg = dmgMul();
      if (w.id === 'lance') {
        if (w.cd > 0) continue;
        const target = nearestEnemy(p.x, p.y, 620);
        if (!target) { w.cd = 0.08; continue; }
        const n = (evo ? 2 : 1) + (lvl >= 3 ? 1 : 0);
        const base = (14 + lvl * 5) * dmg;
        for (let i = 0; i < n; i++) {
          const a = Math.atan2(target.y - p.y, target.x - p.x) + (i - (n - 1) / 2) * 0.14;
          fireBullet(p.x, p.y, Math.cos(a) * 520, Math.sin(a) * 520, base, evo ? 99 : 1 + lvl, '#fde68a', 5, 'lance');
        }
        w.cd = Math.max(0.35, 0.85 - lvl * 0.07 - (evo ? 0.15 : 0));
        sfx('shoot');
      } else if (w.id === 'orbs' || w.id === 'blades') {
        const isOrb = w.id === 'orbs';
        const count = (isOrb ? 2 : 3) + Math.floor(lvl / 2) + (evo ? 2 : 0);
        const radius = (isOrb ? 78 : 66) + lvl * 5 + (evo ? 16 : 0);
        const speed = (isOrb ? 2.4 : 3.6) + lvl * 0.12;
        w.angle += speed * dt;
        const odmg = (isOrb ? 10 + lvl * 4 : 12 + lvl * 5) * dmg * dt * 6;
        for (let i = 0; i < count; i++) {
          const a = w.angle + (i / count) * TAU;
          const ox = p.x + Math.cos(a) * radius, oy = p.y + Math.sin(a) * radius;
          forEachNear(ox, oy, 30, (e) => {
            if (!e.alive) return;
            const cdKey = isOrb ? 'orbCd' : 'bladeCd';
            if (e[cdKey] > 0) return;
            const dx = e.x - ox, dy = e.y - oy;
            if (dx * dx + dy * dy < (e.r + 16) * (e.r + 16)) {
              e[cdKey] = 0.32;
              damageEnemy(e, odmg, { burn: isOrb, knock: isOrb ? 0 : 60 });
            }
          });
          if (isOrb && evo && S.rng.chance(dt * 2)) {
            S.particles.spawn({ x: ox, y: oy, vx: 0, vy: 20, life: 0.5, size: 3, color: '#fb923c' });
          }
        }
      } else if (w.id === 'nova') {
        w.novaT = (w.novaT || 0) - dt;
        if (w.novaT > 0) continue;
        const radius = 130 + lvl * 22 + (evo ? 60 : 0);
        const ndmg = (12 + lvl * 6) * dmg;
        const freeze = 0.8 + lvl * 0.25 + (evo ? 0.8 : 0);
        forEachNear(p.x, p.y, radius, (e) => {
          if (!e.alive) return;
          const dx = e.x - p.x, dy = e.y - p.y;
          if (dx * dx + dy * dy < (radius + e.r) * (radius + e.r)) damageEnemy(e, ndmg, { freeze, knock: 120 });
        });
        S.particles.burst(p.x, p.y, { count: 18, color: ['#7dd3fc', '#ffffff'], speed: 200, life: 0.5, size: 3 });
        w.novaT = Math.max(1.6, 3.4 - lvl * 0.25 - (evo ? 0.6 : 0));
        if (S.rng.chance(0.6)) sfx('slash');
      } else if (w.id === 'chain') {
        if (w.cd > 0) continue;
        const first = nearestEnemy(p.x, p.y, 420);
        if (!first) { w.cd = 0.1; continue; }
        const arcs = 2 + Math.floor(lvl / 2) + (evo ? 2 : 0);
        const cdmg = (11 + lvl * 5) * dmg;
        let cur = first; let px = p.x, py = p.y;
        const hitSet = new Set();
        for (let i = 0; i < arcs && cur; i++) {
          hitSet.add(cur);
          S.particles.spawn({ x: (px + cur.x) / 2, y: (py + cur.y) / 2, vx: 0, vy: 0, life: 0.18, size: 4, color: '#c4b5fd' });
          damageEnemy(cur, cdmg, {});
          px = cur.x; py = cur.y;
          let next = null; let bd = 260 * 260;
          forEachNear(px, py, 260, (e) => {
            if (!e.alive || hitSet.has(e)) return;
            const dx = e.x - px, dy = e.y - py, d2 = dx * dx + dy * dy;
            if (d2 < bd) { bd = d2; next = e; }
          });
          cur = next;
        }
        w.cd = Math.max(0.5, 1.5 - lvl * 0.12 - (evo ? 0.3 : 0));
        sfx('shoot');
      } else if (w.id === 'starfall') {
        if (w.cd > 0) continue;
        const n = 1 + Math.floor(lvl / 2) + (evo ? 2 : 0);
        const mdmg = (22 + lvl * 8) * dmg;
        for (let i = 0; i < n; i++) {
          const target = nearestEnemy(p.x + S.rng.range(-260, 260), p.y + S.rng.range(-260, 260), 520);
          const tx = target ? target.x : p.x + S.rng.range(-200, 200);
          const ty = target ? target.y : p.y + S.rng.range(-200, 200);
          S.telegraphs.push({ x: tx, y: ty, r: evo ? 95 : 70, t: 0, dur: 0.45, kind: 'meteor', dmg: mdmg });
        }
        w.cd = Math.max(0.9, 2.4 - lvl * 0.2 - (evo ? 0.4 : 0));
        sfx('wave');
      }
    }
  }

  // ---- boss -------------------------------------------------------------------
  function spawnBoss() {
    const stage = S.stage;
    const b = spawnEnemy('brute', S.player.x + 420, S.player.y - 200, false);
    if (!b) return; // pool full: retried next frame while time >= bossTime
    // Boss is a dedicated object, not a pooled brute: reuse a pooled slot
    // but overwrite its stats with the stage boss definition.
    const bd = stage.boss;
    b.hp = bd.hp * S.diff.hp; b.maxHp = b.hp;
    b.speed = bd.speed; b.dmg = bd.dmg * S.diff.dmg; b.r = bd.r;
    b.type = 'boss'; b.elite = true; b.xp = 50; b.armor = 4;
    b.atkT = 2.5; b.pattern = 0;
    S.boss = b; S.bossActive = true; S.bossIntroT = 2.6;
    safe(() => S.audio.music.crossfade('boss'));
    safe(() => S.audio.music.setIntensity(1));
    sfx('bossWarn');
    toast(bd.name + ' has come for the light!');
    emit('boss', { name: bd.name, stage: stage.id });
    S.shake.add(0.5);
  }
  function bossAttack(dt) {
    const b = S.boss;
    if (!b || !b.alive) return;
    b.atkT -= dt;
    if (b.atkT > 0) return;
    b.pattern = (b.pattern + 1) % 3;
    const p = S.player;
    if (b.pattern === 0) {
      // Radial bullet burst.
      const n = 12 + S.stage.id * 2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + S.rng.range(0, 0.3);
        const eb = alloc(S.ebullets);
        if (!eb) break;
        eb.alive = true; eb.x = b.x; eb.y = b.y;
        eb.vx = Math.cos(a) * 190; eb.vy = Math.sin(a) * 190;
        eb.dmg = b.dmg * 0.6; eb.r = 7; eb.life = 4;
      }
      sfx('shoot');
    } else if (b.pattern === 1) {
      // Summon minions.
      const type = S.stage.id === 3 ? 'wraith' : 'crawler';
      for (let i = 0; i < 4; i++) spawnEnemy(type, b.x + S.rng.range(-90, 90), b.y + S.rng.range(-90, 90), false);
      sfx('wave');
    } else {
      // Charge at the hero.
      const a = Math.atan2(p.y - b.y, p.x - b.x);
      b.kx += Math.cos(a) * 420; b.ky += Math.sin(a) * 420;
      sfx('dash');
    }
    b.atkT = 3.2 - S.stage.id * 0.25;
  }

  // ---- hazards ------------------------------------------------------------------
  function updateHazards(dt) {
    const stage = S.stage;
    // Scheduled hazards from the deterministic plan.
    while (S.hazardIdx < S.plan.hazards.length && S.plan.hazards[S.hazardIdx].t <= S.time) {
      const hz = S.plan.hazards[S.hazardIdx++];
      if (stage.hazard === 'ember') {
        for (let i = 0; i < 4; i++) {
          S.telegraphs.push({ x: clamp(S.player.x + S.rng.range(-320, 320), 60, ARENA_W - 60), y: clamp(S.player.y + S.rng.range(-260, 260), 60, ARENA_H - 60), r: 70, t: 0, dur: 1.2, kind: 'ember', dmg: 14 });
        }
        toast('Ember storm!');
      } else if (stage.hazard === 'pool') {
        S.pools.push({ x: hz.x, y: hz.y, r: 62, t: 0, dur: 14 });
        toast('Toxic pool seeps in...');
      } else {
        S.darkPulseT = 3.5;
        S.ringFx = { x: ARENA_W / 2, y: ARENA_H / 2, r: 40, speed: 620, hit: false };
        toast('Darkness pulse!');
        sfx('bossWarn');
      }
    }
    if (S.darkPulseT > 0) S.darkPulseT -= dt;
    if (S.ringFx) {
      S.ringFx.r += S.ringFx.speed * dt;
      const p = S.player;
      const d = Math.hypot(p.x - S.ringFx.x, p.y - S.ringFx.y);
      if (!S.ringFx.hit && Math.abs(d - S.ringFx.r) < 26) { S.ringFx.hit = true; hurtPlayer(15); }
      if (S.ringFx.r > 1800) S.ringFx = null;
    }
    // Telegraphs resolve.
    for (let i = S.telegraphs.length - 1; i >= 0; i--) {
      const tg = S.telegraphs[i];
      tg.t += dt;
      if (tg.t >= tg.dur) {
        const p = S.player;
        const d = Math.hypot(p.x - tg.x, p.y - tg.y);
        if (d < tg.r + p.r) hurtPlayer(tg.dmg || 12);
        S.particles.burst(tg.x, tg.y, { count: tg.kind === 'meteor' ? 20 : 14, color: tg.kind === 'meteor' ? ['#fbbf24', '#f97316'] : ['#fb923c', '#fde68a'], speed: 200, life: 0.6, size: 4 });
        if (tg.kind === 'meteor') {
          forEachNear(tg.x, tg.y, tg.r, (e) => {
            if (!e.alive) return;
            const dx = e.x - tg.x, dy = e.y - tg.y;
            if (dx * dx + dy * dy < (tg.r + e.r) * (tg.r + e.r)) damageEnemy(e, tg.dmg || 30, { knock: 140 });
          });
        }
        S.telegraphs.splice(i, 1);
      }
    }
    // Toxic pools damage the hero standing in them.
    for (let i = S.pools.length - 1; i >= 0; i--) {
      const pool = S.pools[i];
      pool.t += dt;
      if (pool.t >= pool.dur) { S.pools.splice(i, 1); continue; }
      const p = S.player;
      if (Math.hypot(p.x - pool.x, p.y - pool.y) < pool.r + p.r) {
        S.poolDps = (S.poolDps || 0) + dt;
        if (S.poolDps > 0.5) { S.poolDps = 0; hurtPlayer(4); }
      }
    }
  }

  // ---- main update ---------------------------------------------------------------
  function updatePlaying(dt) {
    const p = S.player;
    const inp = S.input;
    // Movement (keyboard / stick / gamepad, combined by the engine).
    let ax = 0, ay = 0;
    if (inp) {
      ax = (typeof inp.axisX === 'function' ? inp.axisX() : 0) || 0;
      ay = (typeof inp.axisY === 'function' ? inp.axisY() : 0) || 0;
    }
    const len = Math.hypot(ax, ay);
    if (len > 1) { ax /= len; ay /= len; }
    p.moving = len > 0.15;
    if (p.moving) {
      const sp = moveSpeed();
      p.x = clamp(p.x + ax * sp * dt, 20, ARENA_W - 20);
      p.y = clamp(p.y + ay * sp * dt, 20, ARENA_H - 20);
      p.face = ax !== 0 ? Math.sign(ax) : p.face;
      p.walkT += dt * 10;
    }
    if (p.invuln > 0) p.invuln -= dt;

    S.time += dt;
    const diff = S.diff;
    safe(() => S.audio.music.setIntensity(clamp(0.35 + S.time / RUN_LENGTH * 0.6, 0, 1)));

    // Boss intro freeze (enemies hold still, banner shows).
    if (S.bossIntroT > 0) S.bossIntroT -= dt;

    // Timed spawns from the deterministic plan.
    while (S.spawnIdx < S.plan.spawnSchedule.length && S.plan.spawnSchedule[S.spawnIdx].t <= S.time) {
      const entry = S.plan.spawnSchedule[S.spawnIdx++];
      for (const type of entry.types) S.pending.push(type);
    }
    const aliveN = countAlive(S.enemies);
    const cap = 200 + Math.floor(S.time / 60) * 8;
    if (S.pending.length && aliveN < cap) {
      S.spawnAcc += dt * (2.2 + S.time / 90) * diff.spawn;
      while (S.spawnAcc >= 1 && S.pending.length) {
        S.spawnAcc -= 1;
        spawnRing(S.pending.shift(), false);
      }
    }
    // Timed elites.
    while (S.eliteIdx < S.plan.eliteTimes.length && S.plan.eliteTimes[S.eliteIdx] <= S.time) {
      const t = S.plan.eliteTimes[S.eliteIdx++];
      const type = S.rng.pick(S.stage.enemies);
      const e = spawnRing(type, true);
      if (e) { toast('Elite ' + ENEMY_TYPES[type].name + ' appears!'); sfx('bossWarn'); emit('elite', { time: t, type }); }
    }
    // Final boss at 15:00.
    if (!S.bossActive && S.time >= S.plan.bossTime) spawnBoss();
    if (S.bossActive && S.boss && !S.boss.alive) {
      S.bossActive = false;
      endRun(true);
      return;
    }

    updateHazards(dt);
    updateWeapons(dt);

    // Enemy movement + separation (spatial hash).
    gridRebuild();
    for (const e of S.enemies) {
      if (!e.alive) continue;
      if (e.hitT > 0) e.hitT -= dt;
      if (e.orbCd > 0) e.orbCd -= dt;
      if (e.bladeCd > 0) e.bladeCd -= dt;
      if (e.burnT > 0) {
        e.burnT -= dt;
        e.hp -= e.burnDps * dt;
        if (e.hp <= 0) { killEnemy(e); continue; }
      }
      if (e.frozen > 0) { e.frozen -= dt; continue; }
      if (S.bossIntroT > 0 && e.type !== 'boss') continue;
      let tx = p.x - e.x, ty = p.y - e.y;
      const d = Math.hypot(tx, ty) || 1;
      tx /= d; ty /= d;
      let sp = e.speed;
      if (S.darkPulseT > 0) sp *= 1.2;
      if (e.type === 'spitter') {
        // Keep a firing distance.
        if (d < 240) { tx = -tx; ty = -ty; }
        else if (d < 320) { tx = 0; ty = 0; }
        e.shootT -= dt;
        if (e.shootT <= 0 && d < 520) {
          e.shootT = S.rng.range(2.2, 3.2);
          const eb = alloc(S.ebullets);
          if (eb) {
            eb.alive = true; eb.x = e.x; eb.y = e.y;
            eb.vx = (p.x - e.x) / d * 210; eb.vy = (p.y - e.y) / d * 210;
            eb.dmg = e.dmg; eb.r = 6; eb.life = 3.5;
          }
        }
      }
      e.wob += dt * 3;
      const wobble = e.type === 'crawler' ? Math.sin(e.wob) * 0.35 : 0;
      const wx = tx * Math.cos(wobble) - ty * Math.sin(wobble);
      const wy = tx * Math.sin(wobble) + ty * Math.cos(wobble);
      e.x += (wx * sp + e.kx) * dt;
      e.y += (wy * sp + e.ky) * dt;
      e.kx *= (1 - 6 * dt); e.ky *= (1 - 6 * dt);
      e.x = clamp(e.x, 16, ARENA_W - 16);
      e.y = clamp(e.y, 16, ARENA_H - 16);
    }
    // Separation pass: push overlapping enemies apart (same/neighbor cells).
    for (const e of S.enemies) {
      if (!e.alive) continue;
      forEachNear(e.x, e.y, e.r + 22, (o) => {
        if (o === e || !o.alive) return;
        const dx = e.x - o.x, dy = e.y - o.y;
        const dd = Math.hypot(dx, dy);
        const min = e.r + o.r - 2;
        if (dd > 0.01 && dd < min) {
          const push = (min - dd) * 0.4;
          const nx = dx / dd, ny = dy / dd;
          e.x += nx * push; e.y += ny * push;
          o.x -= nx * push; o.y -= ny * push;
        }
      });
    }
    // Player contact damage.
    forEachNear(p.x, p.y, p.r + 30, (e) => {
      if (!e.alive) return;
      const dx = p.x - e.x, dy = p.y - e.y;
      if (Math.hypot(dx, dy) < p.r + e.r) hurtPlayer(e.dmg);
    });
    if (S.ended) return;

    // Bullets vs enemies (spatial hash).
    for (const b of S.bullets) {
      if (!b.alive) continue;
      b.life -= dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.life <= 0 || b.x < 0 || b.x > ARENA_W || b.y < 0 || b.y > ARENA_H) { b.alive = false; continue; }
      forEachNear(b.x, b.y, 30, (e) => {
        if (!e.alive || !b.alive || b.hitSet.has(e)) return;
        const dx = e.x - b.x, dy = e.y - b.y;
        if (dx * dx + dy * dy < (e.r + b.size) * (e.r + b.size)) {
          b.hitSet.add(e);
          damageEnemy(e, b.dmg, { knock: 90, fx: b.x - b.vx * 0.01, fy: b.y - b.vy * 0.01 });
          if (b.pierce > 1) b.pierce--;
          else if (b.pierce <= 1) b.alive = false;
        }
      });
    }
    // Enemy bullets vs player.
    for (const eb of S.ebullets) {
      if (!eb.alive) continue;
      eb.life -= dt;
      eb.x += eb.vx * dt; eb.y += eb.vy * dt;
      if (eb.life <= 0) { eb.alive = false; continue; }
      if (Math.hypot(eb.x - p.x, eb.y - p.y) < eb.r + p.r) { eb.alive = false; hurtPlayer(eb.dmg); }
    }
    if (S.ended) return;

    // Boss attacks.
    if (S.bossActive) bossAttack(dt);

    // Gems: drift, magnet, collect.
    const pr = pickupRadius();
    for (const g of S.gems) {
      if (!g.alive) continue;
      g.t += dt;
      g.x += g.vx * dt; g.y += g.vy * dt;
      g.vx *= (1 - 3 * dt); g.vy *= (1 - 3 * dt);
      const dx = p.x - g.x, dy = p.y - g.y;
      const d = Math.hypot(dx, dy);
      if (d < pr) {
        const pull = 520 * (1 - d / (pr + 1)) + 180;
        g.x += (dx / (d || 1)) * pull * dt;
        g.y += (dy / (d || 1)) * pull * dt;
      }
      if (d < 24) {
        g.alive = false;
        S.gemsCollected++;
        gainXp(g.value);
        if (S.rng.chance(0.3)) sfx('gem');
        S.particles.spawn({ x: g.x, y: g.y, vx: 0, vy: -30, life: 0.3, size: 3, color: '#a3e635' });
        if (S.state !== 'playing') return; // level-up draft opened
      }
    }

    // Camera follows hero.
    const tx = clamp(p.x - S.w / 2, 0, ARENA_W - S.w);
    const ty = clamp(p.y - S.h / 2, 0, ARENA_H - S.h);
    S.cam.x = lerp(S.cam.x, tx, 1 - Math.pow(0.001, dt));
    S.cam.y = lerp(S.cam.y, ty, 1 - Math.pow(0.001, dt));
    S.particles.update(dt);
    S.shake.update(dt);
  }

  // ---- menu input (guarded: one action per rendered frame) -------------------
  function menuPressed(code) {
    if (!S.input || S._menuUsed) return false;
    const ok = (typeof S.input.pressed === 'function' && S.input.pressed(code))
      || (typeof S.input.actionPressed === 'function' && S.input.actionPressed(code));
    if (ok) S._menuUsed = true;
    return ok;
  }
  function padMenuPressed(i) {
    if (!S.input || S._menuUsed || typeof S.input.padPressed !== 'function') return false;
    const ok = S.input.padPressed(i);
    if (ok) S._menuUsed = true;
    return ok;
  }
  function updateTitle(dt) {
    const inp = S.input;
    if (menuPressed('Escape') || menuPressed('KeyH')) {
      S.howto = !S.howto; sfx('uiClick'); return;
    }
    if (S.howto) return;
    if (S.titleTab === 'shop') {
      if (menuPressed('ArrowUp') || menuPressed('KeyW')) { S.shopSel = (S.shopSel + SHOP_ITEMS.length - 1) % SHOP_ITEMS.length; sfx('uiClick'); }
      else if (menuPressed('ArrowDown') || menuPressed('KeyS')) { S.shopSel = (S.shopSel + 1) % SHOP_ITEMS.length; sfx('uiClick'); }
      else if (menuPressed('Enter') || padMenuPressed(0)) buyShop(S.shopSel);
      else if (menuPressed('KeyQ') || menuPressed('Tab')) { S.titleTab = 'play'; sfx('uiClick'); }
      return;
    }
    if (menuPressed('ArrowLeft') || menuPressed('KeyA')) { cycleChar(-1); }
    else if (menuPressed('ArrowRight') || menuPressed('KeyD')) { cycleChar(1); }
    else if (menuPressed('ArrowUp') || menuPressed('KeyW')) { cycleStage(-1); }
    else if (menuPressed('ArrowDown') || menuPressed('KeyS')) { cycleStage(1); }
    else if (menuPressed('Enter') || padMenuPressed(0)) { sfx('go'); startRun(); }
    else if (menuPressed('KeyQ')) { S.titleTab = 'shop'; sfx('uiClick'); }
    void inp;
  }
  function cycleChar(d) {
    const ids = CHARACTERS.map((c) => c.id);
    let i = ids.indexOf(S.character.id);
    for (let k = 0; k < 3; k++) {
      i = (i + d + 3) % 3;
      if (S.blob.unlockedChars.includes(ids[i])) break;
    }
    S.character = CHARACTERS[i];
    sfx('uiClick');
  }
  function cycleStage(d) {
    const ids = STAGES.map((s) => s.id);
    let i = ids.indexOf(S.stage.id);
    for (let k = 0; k < 3; k++) {
      i = (i + d + 3) % 3;
      if (S.blob.unlockedStages.includes(ids[i])) break;
    }
    S.stage = STAGES[i];
    sfx('uiClick');
  }
  function buyShop(idx) {
    const item = SHOP_ITEMS[idx];
    const lvl = S.blob.upgrades[item.id] || 0;
    if (lvl >= item.max) { sfx('error'); toast(item.name + ' is maxed out.'); return; }
    const cost = item.cost(lvl);
    if (S.blob.embers < cost) { sfx('error'); toast('Not enough embers (' + cost + ' needed).'); return; }
    S.blob.embers -= cost;
    S.blob.upgrades[item.id] = lvl + 1;
    sfx('purchase');
    toast(item.name + ' upgraded to Lv ' + (lvl + 1) + '!');
    emit('purchase', { item: item.id, level: lvl + 1 });
  }
  function updateLevelup() {
    if (!S.draft) return;
    if (menuPressed('ArrowLeft') || menuPressed('KeyA')) { S.draftSel = (S.draftSel + 2) % 3; sfx('uiClick'); }
    else if (menuPressed('ArrowRight') || menuPressed('KeyD')) { S.draftSel = (S.draftSel + 1) % 3; sfx('uiClick'); }
    else if (menuPressed('Digit1')) applyDraft(S.draft[0]);
    else if (menuPressed('Digit2')) applyDraft(S.draft[1]);
    else if (menuPressed('Digit3')) applyDraft(S.draft[2]);
    else if (menuPressed('Enter') || padMenuPressed(0)) applyDraft(S.draft[S.draftSel]);
  }
  function updateEnd() {
    if (menuPressed('Enter') || menuPressed('KeyR') || padMenuPressed(0)) { sfx('go'); startRun(); }
    else if (menuPressed('Escape') || menuPressed('KeyQ') || padMenuPressed(1)) { toTitle(); }
  }
  function toTitle() {
    S.state = 'title';
    S.titleTab = 'play';
    S.howto = false;
    S.ended = false; S.finalScore = null; S.embersEarned = 0;
    safe(() => S.audio.music.stop());
    sfx('uiClick');
  }

  // ---- pause overlay input -----------------------------------------------------
  function updatePaused() {
    if (menuPressed('Escape') || menuPressed('KeyP') || menuPressed('Enter') || padMenuPressed(0)) {
      S.state = 'playing';
      safe(() => S.audio.duckMusic(1));
      sfx('uiClick');
    } else if (menuPressed('KeyR')) {
      safe(() => S.audio.duckMusic(1));
      startRun();
    } else if (menuPressed('KeyQ')) {
      safe(() => S.audio.duckMusic(1));
      toTitle();
    }
  }

  // ---- factory object -----------------------------------------------------------
  function update(dt) {
    if (!S) return;
    if (S.paused && S.state !== 'paused') return; // shell-paused: frozen
    if (S.state === 'title') updateTitle(dt);
    else if (S.state === 'playing') {
      if (menuPressed('Escape') || menuPressed('KeyP') || padMenuPressed(9)) {
        S.state = 'paused';
        safe(() => S.audio.duckMusic(0.25));
        sfx('uiClick');
        if (S.cb && typeof S.cb.onPause === 'function') safe(() => S.cb.onPause());
      } else {
        updatePlaying(dt);
      }
    } else if (S.state === 'levelup') updateLevelup();
    else if (S.state === 'paused') updatePaused();
    else if (S.state === 'gameover' || S.state === 'victory') updateEnd();
  }

  function init(ctx, options) {
    const opts = options || {};
    const save = opts.save || {};
    const blob = ensureBlob(save);
    const seed = opts.seed != null ? opts.seed : 'll-' + Math.floor(Math.random() * 1000000000);
    const reduced = !!(save.settings && save.settings.reducedMotion);
    const shakeOn = save.settings ? save.settings.shake !== false : true;
    S = {
      ctx, opts,
      canvas: opts.canvas || null,
      w: opts.width || 960, h: opts.height || 600, dpr: opts.dpr || 1,
      save, blob, seed,
      rng: opts.rng || makeRng(hashSeed(String(seed))),
      audio: opts.audio || null, input: opts.input || null,
      cb: opts.callbacks || {},
      difficulty: opts.difficulty || 'normal',
      diff: DIFF[opts.difficulty] || DIFF.normal,
      particles: createParticles(ctx, { reducedMotion: reduced }),
      shake: createShake({ enabled: shakeOn && !reduced }),
      state: 'title', titleTab: 'play', shopSel: 0, howto: false,
      character: CHARACTERS[0],
      stage: STAGES[0],
      time: 0, kills: 0, gemsCollected: 0, level: 1, xp: 0, xpNeed: xpNeedFor(1),
      weapons: [], passives: {},
      player: { x: ARENA_W / 2, y: ARENA_H / 2, r: 14, hp: 100, invuln: 0, face: 1, walkT: 0, moving: false },
      enemies: makePool(320, () => ({ alive: false, type: 'shambler', elite: false, x: 0, y: 0, hp: 1, maxHp: 1, speed: 0, dmg: 0, r: 10, xp: 1, armor: 0, frozen: 0, burnT: 0, burnDps: 0, orbCd: 0, bladeCd: 0, hitT: 0, shootT: 0, wob: 0, kx: 0, ky: 0 })),
      bullets: makePool(256, () => ({ alive: false, x: 0, y: 0, vx: 0, vy: 0, dmg: 0, pierce: 0, color: '#fff', size: 5, life: 0, kind: 'bolt', hitSet: new Set() })),
      ebullets: makePool(160, () => ({ alive: false, x: 0, y: 0, vx: 0, vy: 0, dmg: 0, r: 6, life: 0 })),
      gems: makePool(400, () => ({ alive: false, x: 0, y: 0, vx: 0, vy: 0, value: 1, t: 0 })),
      pools: [], telegraphs: [], decor: [],
      cam: { x: ARENA_W / 2 - 480, y: ARENA_H / 2 - 300 },
      plan: null, pending: [], spawnIdx: 0, spawnAcc: 0, eliteIdx: 0, hazardIdx: 0,
      hazardT: 14, darkPulseT: 0, ringFx: null, poolDps: 0,
      boss: null, bossActive: false, bossIntroT: 0, bossWarned: false,
      draft: null, draftSel: 0, reviveLeft: 0,
      ended: false, endReason: null, finalScore: null, embersEarned: 0,
      paused: false, _menuUsed: false, _clickables: [], _listeners: [],
    };
    // Default character: first unlocked (Wren is always unlocked).
    S.character = CHARACTERS.find((c) => blob.unlockedChars.includes(c.id)) || CHARACTERS[0];
    // Mouse / pointer clicks on canvas menus (removed in destroy).
    if (S.canvas && typeof S.canvas.addEventListener === 'function') {
      const onDown = (ev) => {
        if (!S || !S.canvas) return;
        let rect = { left: 0, top: 0, width: S.w, height: S.h };
        try { rect = S.canvas.getBoundingClientRect(); } catch (e) { /* stub canvas */ }
        const lx = (ev.clientX - rect.left) * (S.w / (rect.width || S.w));
        const ly = (ev.clientY - rect.top) * (S.h / (rect.height || S.h));
        const list = S._clickables.slice();
        for (const c of list) {
          if (lx >= c.x && lx <= c.x + c.w && ly >= c.y && ly <= c.y + c.h) {
            sfx('uiClick');
            c.fn();
            return;
          }
        }
      };
      S.canvas.addEventListener('mousedown', onDown);
      S._listeners.push([S.canvas, 'mousedown', onDown]);
    }
    safe(() => S.audio.music.start('lastlight'));
    safe(() => S.audio.music.setIntensity(0.25));
  }

  function pause() {
    if (!S) return;
    S.paused = true;
    safe(() => S.audio.duckMusic(0.25));
  }
  function resume() {
    if (!S) return;
    S.paused = false;
    if (S.state === 'paused') S.state = 'playing';
    safe(() => S.audio.duckMusic(1));
  }
  function destroy() {
    if (!S) return;
    safe(() => S.audio.music.stop());
    for (const [el, type, fn] of S._listeners) {
      try { el.removeEventListener(type, fn); } catch (e) { /* ignore */ }
    }
    S._listeners.length = 0;
    S.particles.clear();
    S = null;
  }

  return {
    id: 'lastlight',
    title: 'Last Light',
    init,
    update,
    render,
    pause,
    resume,
    destroy,
    getRunSummary,
  };

  // ---- rendering ---------------------------------------------------------------
  // (function declaration hoisted above the return)
  function render() {
    if (!S || !S.ctx) return;
    const ctx = S.ctx;
    const W = S.w, H = S.h;
    S._menuUsed = false;
    S._clickables.length = 0;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    if (S.state === 'title') { renderTitle(ctx); ctx.restore(); return; }
    // World view.
    const camX = clamp(S.cam.x, 0, Math.max(0, ARENA_W - W));
    const camY = clamp(S.cam.y, 0, Math.max(0, ARENA_H - H));
    ctx.save();
    S.shake.apply(ctx);
    ctx.translate(-camX, -camY);
    renderWorld(ctx, camX, camY);
    S.particles.render();
    ctx.restore();
    renderFog(ctx, camX, camY);
    renderHud(ctx);
    if (S.state === 'levelup') renderDraft(ctx);
    else if (S.state === 'paused' || S.paused) renderPause(ctx);
    else if (S.state === 'gameover' || S.state === 'victory') renderEnd(ctx);
    if (S.bossIntroT > 0 && S.boss) renderBossBanner(ctx);
    ctx.restore();
  }

  function renderWorld(ctx, camX, camY) {
    const stage = S.stage;
    const W = S.w, H = S.h;
    // Ground.
    ctx.fillStyle = stage.ground;
    ctx.fillRect(camX - 20, camY - 20, W + 40, H + 40);
    // Arena bounds.
    ctx.strokeStyle = stage.color;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, ARENA_W - 4, ARENA_H - 4);
    ctx.globalAlpha = 1;
    // Faint grid.
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    const gx0 = Math.floor(camX / 120) * 120, gy0 = Math.floor(camY / 120) * 120;
    ctx.beginPath();
    for (let x = gx0; x < camX + W + 120; x += 120) { ctx.moveTo(x, camY - 10); ctx.lineTo(x, camY + H + 10); }
    for (let y = gy0; y < camY + H + 120; y += 120) { ctx.moveTo(camX - 10, y); ctx.lineTo(camX + W + 10, y); }
    ctx.stroke();
    // Decor embers / stones (only visible ones).
    for (const d of S.decor) {
      if (d.x < camX - 10 || d.x > camX + W + 10 || d.y < camY - 10 || d.y > camY + H + 10) continue;
      ctx.globalAlpha = d.a;
      ctx.fillStyle = '#fde68a';
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Toxic pools.
    for (const pool of S.pools) {
      ctx.globalAlpha = 0.45 + 0.1 * Math.sin(pool.t * 4);
      ctx.fillStyle = '#22c55e';
      ctx.beginPath(); ctx.arc(pool.x, pool.y, pool.r, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(pool.x, pool.y, pool.r, 0, TAU); ctx.stroke();
    }
    // Telegraphs (ember storms / meteors).
    for (const tg of S.telegraphs) {
      const k = tg.t / tg.dur;
      ctx.globalAlpha = 0.25 + 0.45 * k;
      ctx.fillStyle = tg.kind === 'meteor' ? '#fbbf24' : '#fb923c';
      ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#fde68a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(tg.x, tg.y, tg.r, 0, TAU); ctx.stroke();
    }
    // Darkness pulse ring.
    if (S.ringFx) {
      ctx.strokeStyle = '#a78bfa'; ctx.lineWidth = 10;
      ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.arc(S.ringFx.x, S.ringFx.y, S.ringFx.r, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Gems (batched by value color).
    for (const g of S.gems) {
      if (!g.alive) continue;
      const bob = Math.sin(g.t * 5) * 2;
      ctx.fillStyle = g.value >= 5 ? '#38bdf8' : '#a3e635';
      ctx.save();
      ctx.translate(g.x, g.y + bob);
      ctx.rotate(Math.PI / 4);
      const s = g.value >= 5 ? 6 : 4.5;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }
    // Enemies.
    for (const e of S.enemies) {
      if (!e.alive) continue;
      if (e.x < camX - 60 || e.x > camX + W + 60 || e.y < camY - 60 || e.y > camY + H + 60) continue;
      const base = ENEMY_TYPES[e.type] ? ENEMY_TYPES[e.type].color : '#f97316';
      const frozen = e.frozen > 0;
      ctx.fillStyle = frozen ? '#bae6fd' : base;
      if (e.elite) {
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 5, 0, TAU); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, TAU); ctx.fill();
      // Eyes.
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(e.x - e.r * 0.35, e.y - e.r * 0.2, Math.max(1.5, e.r * 0.16), 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(e.x + e.r * 0.35, e.y - e.r * 0.2, Math.max(1.5, e.r * 0.16), 0, TAU); ctx.fill();
      if (e.hitT > 0) {
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (e.burnT > 0) {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath(); ctx.arc(e.x, e.y - e.r - 4, 3, 0, TAU); ctx.fill();
      }
      if (e.hp < e.maxHp && (e.elite || e.type === 'boss' || e.maxHp > 60)) {
        const bw = e.r * 2;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(e.x - bw / 2, e.y - e.r - 10, bw, 4);
        ctx.fillStyle = '#f87171';
        ctx.fillRect(e.x - bw / 2, e.y - e.r - 10, bw * clamp(e.hp / e.maxHp, 0, 1), 4);
      }
    }
    // Enemy bullets.
    ctx.fillStyle = '#4ade80';
    for (const eb of S.ebullets) {
      if (!eb.alive) continue;
      ctx.beginPath(); ctx.arc(eb.x, eb.y, eb.r, 0, TAU); ctx.fill();
    }
    // Player bullets.
    for (const b of S.bullets) {
      if (!b.alive) continue;
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.size, 0, TAU); ctx.fill();
    }
    // Orbiting weapons (orbs / blades) drawn around the hero.
    const p = S.player;
    for (const w of S.weapons) {
      if (w.id !== 'orbs' && w.id !== 'blades') continue;
      const isOrb = w.id === 'orbs';
      const count = (isOrb ? 2 : 3) + Math.floor(w.level / 2) + (w.evolved ? 2 : 0);
      const radius = (isOrb ? 78 : 66) + w.level * 5 + (w.evolved ? 16 : 0);
      ctx.fillStyle = isOrb ? '#fb923c' : '#e2e8f0';
      for (let i = 0; i < count; i++) {
        const a = w.angle + (i / count) * TAU;
        ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * radius, p.y + Math.sin(a) * radius, isOrb ? 8 : 6, 0, TAU); ctx.fill();
      }
    }
    // Hero: hooded lantern-bearer, bobbing while walking.
    const bob = p.moving ? Math.sin(p.walkT) * 2 : 0;
    ctx.save();
    ctx.translate(p.x, p.y + bob * 0.4);
    if (p.invuln > 0 && Math.floor(p.invuln * 12) % 2 === 0) ctx.globalAlpha = 0.45;
    ctx.fillStyle = S.character.color;
    ctx.beginPath(); ctx.arc(0, 0, p.r, 0, TAU); ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(-4, -2, 2.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(4, -2, 2.5, 0, TAU); ctx.fill();
    // Lantern glow dot.
    ctx.fillStyle = '#fef9c3';
    ctx.beginPath(); ctx.arc(10 * p.face, 6, 3.5, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function renderFog(ctx, camX, camY) {
    const p = S.player;
    const sx = p.x - camX, sy = p.y - camY;
    let lightR = 230 + Math.min(120, S.level * 6);
    if (S.darkPulseT > 0) lightR = 90;
    const g = ctx.createRadialGradient(sx, sy, lightR * 0.25, sx, sy, lightR * 1.7);
    g.addColorStop(0, 'rgba(2,4,12,0)');
    g.addColorStop(0.55, 'rgba(2,4,12,0.35)');
    g.addColorStop(1, 'rgba(2,4,12,0.88)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S.w, S.h);
    // Vignette corners.
    const v = ctx.createRadialGradient(S.w / 2, S.h / 2, Math.min(S.w, S.h) * 0.42, S.w / 2, S.h / 2, Math.max(S.w, S.h) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, S.w, S.h);
  }

  function renderHud(ctx) {
    const W = S.w;
    const p = S.player;
    // XP bar (top).
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, W, 34);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(12, 8, W - 24, 10);
    ctx.fillStyle = '#a3e635';
    ctx.fillRect(12, 8, (W - 24) * clamp(S.xp / S.xpNeed, 0, 1), 10);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('Lv ' + S.level, 14, 27);
    ctx.textAlign = 'center';
    ctx.fillText(fmtTime(S.time) + '  /  15:00', W / 2, 27);
    ctx.textAlign = 'right';
    ctx.fillText('Kills ' + S.kills, W - 14, 27);
    // HP bar.
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(12, 42, 220, 20);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(16, 46, 212, 12);
    ctx.fillStyle = p.hp / maxHp() > 0.3 ? '#4ade80' : '#f87171';
    ctx.fillRect(16, 46, 212 * clamp(p.hp / maxHp(), 0, 1), 12);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('HP ' + Math.ceil(p.hp) + ' / ' + maxHp(), 20, 52);
    ctx.textAlign = 'right';
    ctx.fillText('Embers ' + S.blob.embers + '   ◆ Gems ' + S.gemsCollected, W - 14, 52);
    // Boss HP.
    if (S.bossActive && S.boss) {
      const b = S.boss;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(W / 2 - 210, 66, 420, 22);
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(W / 2 - 204, 71, 408, 12);
      ctx.fillStyle = S.stage.boss.color;
      ctx.fillRect(W / 2 - 204, 71, 408 * clamp(b.hp / b.maxHp, 0, 1), 12);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 12px "Arial Black", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(S.stage.boss.name, W / 2, 77);
    }
    // Owned weapons (bottom-left icons + levels).
    let wx = 14;
    ctx.textAlign = 'center';
    for (const w of S.weapons) {
      const def = WEAPONS[w.id];
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath(); ctx.arc(wx + 16, S.h - 26, 17, 0, TAU); ctx.fill();
      ctx.strokeStyle = def.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(wx + 16, S.h - 26, 17, 0, TAU); ctx.stroke();
      ctx.fillStyle = def.color;
      ctx.font = '16px system-ui, sans-serif';
      ctx.fillText(def.icon, wx + 16, S.h - 25);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.fillText(w.evolved ? 'MAX★' : 'Lv' + w.level, wx + 16, S.h - 8);
      wx += 42;
    }
    // Passives (bottom-right, tiny).
    let px = W - 14;
    ctx.textAlign = 'center';
    for (const id of Object.keys(S.passives)) {
      ctx.fillStyle = PASSIVES[id].color;
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.fillText(PASSIVES[id].icon + ' ' + S.passives[id], px - 14, S.h - 16);
      px -= 44;
    }
    // Touch stick (only when a touch stick is active).
    if (S.input && typeof S.input.drawStick === 'function') {
      const st = S.input.stick ? S.input.stick() : null;
      if (st && st.active) S.input.drawStick(ctx, 90, S.h - 90, 48);
    }
  }

  function panel(ctx, x, y, w, h, alpha) {
    ctx.fillStyle = 'rgba(8,12,24,' + (alpha == null ? 0.88 : alpha) + ')';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, 14);
    else ctx.rect(x, y, w, h);
    ctx.fill(); ctx.stroke();
  }
  function button(ctx, x, y, w, h, label, cb, opts) {
    panel(ctx, x, y, w, h, 0.92);
    ctx.fillStyle = (opts && opts.color) || '#fde68a';
    ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    if (cb) S._clickables.push({ x, y, w, h, fn: cb });
  }
  function titleText(ctx, x, y, str, size, color) {
    ctx.fillStyle = color || '#fde68a';
    ctx.font = '900 ' + size + 'px "Arial Black", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  function renderTitle(ctx) {
    const W = S.w, H = S.h;
    ctx.fillStyle = '#0a0a14';
    ctx.fillRect(0, 0, W, H);
    // Ember drift backdrop.
    ctx.fillStyle = '#fde68a';
    for (let i = 0; i < 40; i++) {
      const x = ((i * 173) % W), y = ((i * 97 + Math.floor(S.time * 0)) % H);
      ctx.globalAlpha = 0.12 + (i % 5) * 0.04;
      ctx.beginPath(); ctx.arc(x, y, 2 + (i % 3), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
    titleText(ctx, W / 2, 56, 'LAST LIGHT', 52, '#fde68a');
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('One light against the endless horde. Survive 15:00. Slay the boss.', W / 2, 92);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('Embers: ' + S.blob.embers + '    Best score: ' + (S.blob.best || 0) + '    Runs: ' + S.blob.totalRuns, W / 2, 112);
    // Tabs.
    const tabY = 132;
    button(ctx, W / 2 - 190, tabY, 180, 34, '▶ PLAY', () => { S.titleTab = 'play'; }, { color: S.titleTab === 'play' ? '#fde68a' : '#94a3b8' });
    button(ctx, W / 2 + 10, tabY, 180, 34, '◆ EMBER SHOP', () => { S.titleTab = 'shop'; }, { color: S.titleTab === 'shop' ? '#fde68a' : '#94a3b8' });
    if (S.titleTab === 'shop') { renderShop(ctx); return; }
    // Character cards.
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('CHOOSE YOUR LIGHT-BEARER  (← → to change)', 60, 192);
    const cw = (W - 120 - 2 * 16) / 3;
    CHARACTERS.forEach((c, i) => {
      const x = 60 + i * (cw + 16), y = 204;
      const unlocked = S.blob.unlockedChars.includes(c.id);
      const sel = S.character.id === c.id;
      ctx.fillStyle = unlocked ? 'rgba(15,23,42,0.9)' : 'rgba(15,23,42,0.55)';
      ctx.strokeStyle = sel ? c.color : '#334155';
      ctx.lineWidth = sel ? 3 : 1.5;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, cw, 108, 12); else ctx.rect(x, y, cw, 108);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = c.color;
      ctx.beginPath(); ctx.arc(x + 30, y + 30, 16, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 16px "Arial Black", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(c.name + (sel ? '  ★' : ''), x + 54, y + 26);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(unlocked ? c.bonus : '🔒 Defeat the Stage 1 boss', x + 14, y + 58);
      ctx.fillText(WEAPONS[c.weapon].name + '  ·  ' + c.desc.split('.')[0] + '.', x + 14, y + 80, cw - 28);
      if (unlocked) S._clickables.push({ x, y, w: cw, h: 108, fn: () => { S.character = c; sfx('uiClick'); } });
    });
    // Stage cards.
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('CHOOSE A STAGE  (↑ ↓ to change)', 60, 336);
    STAGES.forEach((st, i) => {
      const x = 60 + i * (cw + 16), y = 348;
      const unlocked = S.blob.unlockedStages.includes(st.id);
      const sel = S.stage.id === st.id;
      ctx.fillStyle = unlocked ? 'rgba(15,23,42,0.9)' : 'rgba(15,23,42,0.55)';
      ctx.strokeStyle = sel ? st.color : '#334155';
      ctx.lineWidth = sel ? 3 : 1.5;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, cw, 96, 12); else ctx.rect(x, y, cw, 96);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = st.color;
      ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(st.name + (sel ? '  ★' : ''), x + 14, y + 24);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(unlocked ? st.desc : '🔒 Defeat the previous stage boss', x + 14, y + 48, cw - 28);
      ctx.fillText('Hazard: ' + st.hazardName + '  ·  Boss: ' + st.boss.name, x + 14, y + 72, cw - 28);
      if (unlocked) S._clickables.push({ x, y, w: cw, h: 96, fn: () => { S.stage = st; sfx('uiClick'); } });
    });
    // Difficulty + start.
    ctx.fillStyle = '#94a3b8';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Difficulty: ' + S.diff.label + '   ·   Move: WASD / arrows / stick / gamepad   ·   H: how to play   ·   Q: shop', W / 2, 472);
    button(ctx, W / 2 - 130, 492, 260, 48, 'BEGIN THE NIGHT  ▶', () => { sfx('go'); startRun(); });
    button(ctx, W / 2 - 130, 548, 260, 30, 'HOW TO PLAY  (H)', () => { S.howto = true; sfx('uiClick'); }, { color: '#94a3b8' });
    if (S.howto) renderHowto(ctx);
  }

  function renderShop(ctx) {
    const W = S.w;
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('PERMANENT UPGRADES — spend embers earned from runs  (↑ ↓ select, Enter buys, Q back)', 60, 192);
    SHOP_ITEMS.forEach((item, i) => {
      const x = 60, y = 206 + i * 56, w = W - 120, h = 48;
      const lvl = S.blob.upgrades[item.id] || 0;
      const maxed = lvl >= item.max;
      const cost = maxed ? 0 : item.cost(lvl);
      ctx.fillStyle = S.shopSel === i ? 'rgba(253,230,138,0.16)' : 'rgba(15,23,42,0.9)';
      ctx.strokeStyle = S.shopSel === i ? '#fde68a' : '#334155';
      ctx.lineWidth = S.shopSel === i ? 2.5 : 1.5;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, 10); else ctx.rect(x, y, w, h);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(item.name, x + 14, y + 20);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(item.desc + '   ·   Lv ' + lvl + '/' + item.max, x + 14, y + 38);
      ctx.fillStyle = maxed ? '#4ade80' : '#fbbf24';
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(maxed ? 'MAXED' : cost + ' embers', x + w - 14, y + 26);
      S._clickables.push({ x, y, w, h, fn: () => { S.shopSel = i; buyShop(i); } });
    });
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Your embers: ' + S.blob.embers + '  ·  Upgrades apply to every future run.', W / 2, 512);
    button(ctx, W / 2 - 90, 530, 180, 36, '← BACK', () => { S.titleTab = 'play'; sfx('uiClick'); }, { color: '#94a3b8' });
  }

  function renderHowto(ctx) {
    const W = S.w, H = S.h;
    ctx.fillStyle = 'rgba(2,6,18,0.92)';
    ctx.fillRect(0, 0, W, H);
    panel(ctx, W / 2 - 320, H / 2 - 190, 640, 380);
    titleText(ctx, W / 2, H / 2 - 158, 'HOW TO PLAY', 26);
    const lines = [
      'Move with WASD / arrows, touch stick, or gamepad. Your weapons fire on their own.',
      'Slain enemies drop XP gems — green 1 XP, blue 5 XP. Walk over them to collect.',
      'Fill the XP bar to level up: pick 1 of 3 draft cards (weapons, upgrades, passives).',
      'A weapon at Lv 5 + its paired passive EVOLVES into a far stronger form.',
      'Elites glow gold and drop bonus gems. The stage boss arrives at 15:00 — beat it to win.',
      'Ember storms, toxic pools and darkness pulses are telegraphed: get clear.',
      'Embers earned from runs buy permanent upgrades in the Ember Shop.',
      'Esc / P pauses. R restarts from the pause screen.',
    ];
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '14px system-ui, sans-serif';
    ctx.textAlign = 'left';
    lines.forEach((ln, i) => ctx.fillText('•  ' + ln, W / 2 - 296, H / 2 - 118 + i * 30, 592));
    button(ctx, W / 2 - 90, H / 2 + 138, 180, 36, 'GOT IT', () => { S.howto = false; sfx('uiClick'); });
  }

  function renderDraft(ctx) {
    const W = S.w, H = S.h;
    ctx.fillStyle = 'rgba(2,6,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    titleText(ctx, W / 2, 96, 'LEVEL UP!  —  CHOOSE ONE', 30, '#fde68a');
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Level ' + S.level + '  ·  ← → or 1/2/3 to pick', W / 2, 126);
    const cw = 250, ch = 210, gap = 24;
    const total = cw * 3 + gap * 2;
    S.draft.forEach((c, i) => {
      const x = W / 2 - total / 2 + i * (cw + gap), y = 160;
      const lab = draftLabel(c);
      const sel = S.draftSel === i;
      ctx.fillStyle = 'rgba(15,23,42,0.95)';
      ctx.strokeStyle = sel ? '#fde68a' : lab.color;
      ctx.lineWidth = sel ? 4 : 2;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, cw, ch, 14); else ctx.rect(x, y, cw, ch);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = lab.color;
      ctx.font = '34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(lab.icon, x + cw / 2, y + 52);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 17px "Arial Black", system-ui, sans-serif';
      ctx.fillText(lab.title, x + cw / 2, y + 96, cw - 24);
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillText(lab.sub.toUpperCase(), x + cw / 2, y + 120);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '13px system-ui, sans-serif';
      const words = lab.desc.split(' ');
      let line = '', ly = y + 148;
      for (const wd of words) {
        if ((line + ' ' + wd).length > 30) { ctx.fillText(line, x + cw / 2, ly); ly += 18; line = wd; }
        else line = line ? line + ' ' + wd : wd;
      }
      if (line) ctx.fillText(line, x + cw / 2, ly);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillText('[' + (i + 1) + ']', x + cw / 2, y + ch - 14);
      S._clickables.push({ x, y, w: cw, h: ch, fn: () => applyDraft(c) });
    });
  }

  function renderPause(ctx) {
    const W = S.w, H = S.h;
    ctx.fillStyle = 'rgba(2,6,18,0.72)';
    ctx.fillRect(0, 0, W, H);
    panel(ctx, W / 2 - 220, H / 2 - 130, 440, 260);
    titleText(ctx, W / 2, H / 2 - 96, 'PAUSED', 32);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Time ' + fmtTime(S.time) + '  ·  Level ' + S.level + '  ·  Kills ' + S.kills, W / 2, H / 2 - 58);
    button(ctx, W / 2 - 110, H / 2 - 34, 220, 40, 'RESUME  (Esc)', () => { S.state = 'playing'; S.paused = false; safe(() => S.audio.duckMusic(1)); sfx('uiClick'); });
    button(ctx, W / 2 - 110, H / 2 + 16, 220, 40, 'RESTART  (R)', () => { safe(() => S.audio.duckMusic(1)); startRun(); }, { color: '#94a3b8' });
    button(ctx, W / 2 - 110, H / 2 + 66, 220, 40, 'QUIT TO TITLE  (Q)', () => { safe(() => S.audio.duckMusic(1)); toTitle(); }, { color: '#94a3b8' });
  }

  function renderBossBanner(ctx) {
    const W = S.w;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 110, W, 64);
    titleText(ctx, W / 2, 132, S.stage.boss.name.toUpperCase(), 30, S.stage.boss.color);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('The final boss has arrived — defeat it to win!', W / 2, 158);
  }

  function renderEnd(ctx) {
    const W = S.w, H = S.h;
    const victory = S.state === 'victory';
    ctx.fillStyle = 'rgba(2,6,18,0.78)';
    ctx.fillRect(0, 0, W, H);
    panel(ctx, W / 2 - 280, H / 2 - 190, 560, 380);
    titleText(ctx, W / 2, H / 2 - 152, victory ? 'THE LIGHT HOLDS!' : 'THE LIGHT FADES…', 32, victory ? '#fde68a' : '#f87171');
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const sum = getRunSummary();
    ctx.fillText(victory ? S.stage.name + ' cleared — ' + S.stage.boss.name + ' defeated!' : 'You survived ' + fmtTime(S.time) + ' in ' + S.stage.name + '.', W / 2, H / 2 - 112);
    const rows = [
      ['Score', String(sum.score)],
      ['Best', String(sum.best)],
      ['Time survived', fmtTime(S.time)],
      ['Level reached', String(S.level)],
      ['Kills', String(S.kills)],
      ['Gems collected', String(S.gemsCollected)],
      ['Embers earned', '+' + (S.embersEarned || 0)],
      ['Seed', String(S.seed)],
    ];
    ctx.textAlign = 'left';
    rows.forEach((r, i) => {
      const y = H / 2 - 78 + i * 24;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(r[0], W / 2 - 200, y);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(r[1], W / 2 + 200, y);
      ctx.textAlign = 'left';
    });
    button(ctx, W / 2 - 130, H / 2 + 128, 260, 44, 'PLAY AGAIN  (Enter)', () => { sfx('go'); startRun(); });
    button(ctx, W / 2 - 130, H / 2 + 180 - 12, 260, 32, 'BACK TO TITLE  (Esc)', () => { toTitle(); }, { color: '#94a3b8' });
  }
}
