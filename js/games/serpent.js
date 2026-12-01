// serpent.js — Neon Serpent (ARCADIA game 1)
// Roguelite snake: eat orbs, chain combos, clear the score target per level,
// draft 1 of 3 perks, survive rotating mutators, and hunt the rival serpent
// boss every 5 levels. All procedural content derives from the seeded RNG
// (options.rng / generateLevel) so a seed reproduces the same run.
import { makeRng, hashSeed } from '../engine/rng.js';
import { createParticles, createShake, tween, easings } from '../engine/particles.js';

export const COLS = 32;
export const ROWS = 20;
const MUTATOR_CYCLE = ['none', 'movingWalls', 'portals', 'ice', 'darkness'];

export const SKINS = {
  default: { name: 'Neon', head: '#a5f3fc', body: '#22d3ee', body2: '#0e7490', glow: '#22d3ee', unlockLevel: 1 },
  ember: { name: 'Ember', head: '#fed7aa', body: '#fb923c', body2: '#b91c1c', glow: '#f97316', unlockLevel: 5 },
  frost: { name: 'Frost', head: '#ffffff', body: '#7dd3fc', body2: '#0369a1', glow: '#38bdf8', unlockLevel: 10 },
  void: { name: 'Void', head: '#e9d5ff', body: '#a78bfa', body2: '#6d28d9', glow: '#c084fc', unlockLevel: 15 },
};
export const SKIN_ORDER = ['default', 'ember', 'frost', 'void'];

const DIFF = {
  easy: { speed: 5.5, targetMult: 0.8, wallMult: 0.6, label: 'Easy — relaxed pace, smaller targets' },
  normal: { speed: 7, targetMult: 1.0, wallMult: 1.0, label: 'Normal — the intended neon crawl' },
  hard: { speed: 8.5, targetMult: 1.25, wallMult: 1.4, label: 'Hard — fast, crowded, hungry' },
};

function freshMods() {
  return {
    speedMult: 1, scoreMult: 1, growth: 1, goldenChance: 0.06, bombChance: 0.08,
    magnetRadius: 0, ghost: false, dash: false, dashCdMax: 5, shed: false,
    slowmo: false, shieldMax: 0, comboWindow: 3, foodBonus: 2, twinHead: false,
    tailArmor: false, phaseCharges: 0, mirror: false, secondWind: false,
    bombRadius: 2, frost: false, vampire: false, coilGuard: false,
    darkRadiusBonus: 0, orbRain: 0,
  };
}

// ---------------------------------------------------------------- perks ---
// Every perk: { id, name, rarity, desc, apply(state) }. apply() mutates the
// run state (state.mods / state flags) so effects are real, not cosmetic.
export const PERKS = [
  { id: 'swift-blood', name: 'Swift Blood', rarity: 'Common', desc: '+12% movement speed.', apply: (s) => { s.mods.speedMult *= 1.12; } },
  { id: 'thick-skin', name: 'Thick Skin', rarity: 'Common', desc: '+1 shield charge (absorbs a lethal hit).', apply: (s) => { s.mods.shieldMax += 1; s.shield = Math.min(s.mods.shieldMax, s.shield + 1); } },
  { id: 'big-appetite', name: 'Big Appetite', rarity: 'Common', desc: 'Grow +1 extra segment per orb.', apply: (s) => { s.mods.growth += 1; } },
  { id: 'lucky-tongue', name: 'Lucky Tongue', rarity: 'Common', desc: '+8% chance orbs spawn golden.', apply: (s) => { s.mods.goldenChance += 0.08; } },
  { id: 'neon-trail', name: 'Neon Trail', rarity: 'Common', desc: 'Orbs are worth +15% score.', apply: (s) => { s.mods.scoreMult *= 1.15; } },
  { id: 'hyper-metabolism', name: 'Hyper Metabolism', rarity: 'Common', desc: 'Orbs are worth +25% score.', apply: (s) => { s.mods.scoreMult *= 1.25; } },
  { id: 'snake-eyes', name: 'Snake Eyes', rarity: 'Common', desc: '+1.5s combo window, +2 darkness sight.', apply: (s) => { s.mods.comboWindow += 1.5; s.mods.darkRadiusBonus += 2; } },
  { id: 'coil-guard', name: 'Coil Guard', rarity: 'Common', desc: 'Every 8th orb restores a shield charge.', apply: (s) => { s.mods.coilGuard = true; } },
  { id: 'magnet', name: 'Magnet', rarity: 'Rare', desc: 'Orbs within 4 cells drift toward you.', apply: (s) => { s.mods.magnetRadius = Math.max(s.mods.magnetRadius, 4); } },
  { id: 'dash', name: 'Dash', rarity: 'Rare', desc: 'Action 1: speed burst. Dashing through the rival hurts it.', apply: (s) => { s.mods.dash = true; } },
  { id: 'shed-tail', name: 'Shed Tail', rarity: 'Rare', desc: 'Action 2: drop tail segments as a decoy that hurts the rival.', apply: (s) => { s.mods.shed = true; } },
  { id: 'golden-apples', name: 'Golden Apples', rarity: 'Rare', desc: '+15% chance orbs spawn golden (worth 50).', apply: (s) => { s.mods.goldenChance += 0.15; } },
  { id: 'tail-armor', name: 'Tail Armor', rarity: 'Rare', desc: 'Once per level, biting your own tail is ignored.', apply: (s) => { s.mods.tailArmor = true; } },
  { id: 'vampire-bite', name: 'Vampire Bite', rarity: 'Rare', desc: 'Every 5th orb restores a shield charge.', apply: (s) => { s.mods.vampire = true; } },
  { id: 'frost-trail', name: 'Frost Trail', rarity: 'Rare', desc: 'Rival serpent and moving walls are 20% slower.', apply: (s) => { s.mods.frost = true; } },
  { id: 'fire-trail', name: 'Fire Trail', rarity: 'Rare', desc: 'Bomb orbs explode in a wider radius (+1).', apply: (s) => { s.mods.bombRadius += 1; } },
  { id: 'mirror-scales', name: 'Mirror Scales', rarity: 'Rare', desc: 'Once per level, a wall hit bounces you back instead of killing you.', apply: (s) => { s.mods.mirror = true; } },
  { id: 'phase-step', name: 'Phase Step', rarity: 'Rare', desc: '+2 charges: pass straight through a wall.', apply: (s) => { s.mods.phaseCharges += 2; } },
  { id: 'shield-shell', name: 'Shield Shell', rarity: 'Rare', desc: '+2 shield charges.', apply: (s) => { s.mods.shieldMax += 2; s.shield = Math.min(s.mods.shieldMax, s.shield + 2); } },
  { id: 'twin-head', name: 'Twin Head', rarity: 'Epic', desc: 'Eating an orb also eats adjacent orbs.', apply: (s) => { s.mods.twinHead = true; } },
  { id: 'orb-rain', name: 'Orb Rain', rarity: 'Epic', desc: '+2 orbs on the arena at all times.', apply: (s) => { s.mods.orbRain += 2; } },
  { id: 'ghost-tail', name: 'Ghost Tail', rarity: 'Epic', desc: 'Pass straight through your own tail.', apply: (s) => { s.mods.ghost = true; } },
  { id: 'bomb-apples', name: 'Bomb Apples', rarity: 'Epic', desc: '18% of orbs are bombs: they explode, score big, and hurt the rival.', apply: (s) => { s.mods.bombChance = Math.max(s.mods.bombChance, 0.18); } },
  { id: 'time-dilation', name: 'Time Dilation', rarity: 'Epic', desc: 'At combo x5, time slows for 3s (rival and walls crawl).', apply: (s) => { s.mods.slowmo = true; } },
  { id: 'second-wind', name: 'Second Wind', rarity: 'Epic', desc: 'Once per run, survive a lethal hit and respawn.', apply: (s) => { s.mods.secondWind = true; } },
  { id: 'void-coil', name: 'Void Coil', rarity: 'Legendary', desc: '+50% score and +1 wall-phase charge.', apply: (s) => { s.mods.scoreMult *= 1.5; s.mods.phaseCharges += 1; } },
];
const PERK_BY_ID = Object.fromEntries(PERKS.map((p) => [p.id, p]));
const RARITY_WEIGHT = { Common: 60, Rare: 28, Epic: 9, Legendary: 3 };
const RARITY_COLOR = { Common: '#a3e635', Rare: '#22d3ee', Epic: '#a78bfa', Legendary: '#fbbf24' };

// ------------------------------------------------------- level generator --
export function generateLevel(seed, levelNum) {
  const rng = makeRng(hashSeed(String(seed) + ':' + String(levelNum)));
  const isBoss = levelNum % 5 === 0;
  const mutator = isBoss ? 'none' : MUTATOR_CYCLE[(levelNum - 1) % MUTATOR_CYCLE.length];
  const walls = [];
  const wallCount = levelNum <= 1 ? 0 : Math.min(4 + levelNum, 16);
  const occupied = new Set(['8,10', '7,10', '6,10', '5,10', '16,10', '15,10', '17,10']);
  let guard = 0;
  while (walls.length < wallCount && guard++ < 500) {
    const x = rng.int(2, COLS - 3);
    const y = rng.int(2, ROWS - 3);
    const key = x + ',' + y;
    if (occupied.has(key)) continue;
    // Keep a clear corridor around the spawn and the centre.
    if (Math.abs(x - 8) + Math.abs(y - 10) < 3) continue;
    if (Math.abs(x - 16) + Math.abs(y - 10) < 2) continue;
    occupied.add(key);
    walls.push({ x, y, axis: mutator === 'movingWalls' ? rng.pick(['x', 'y']) : null, dir: rng.pick([-1, 1]) });
  }
  let portals = [];
  if (mutator === 'portals') {
    portals = [
      { x: rng.int(1, 6), y: rng.int(1, ROWS - 2) },
      { x: rng.int(COLS - 7, COLS - 2), y: rng.int(1, ROWS - 2) },
    ];
  }
  const foodSpots = [];
  guard = 0;
  while (foodSpots.length < 5 && guard++ < 200) {
    const x = rng.int(0, COLS - 1);
    const y = rng.int(0, ROWS - 1);
    const key = x + ',' + y;
    if (occupied.has(key)) continue;
    occupied.add(key);
    foodSpots.push({ x, y });
  }
  return { walls, portals, mutator, foodSpots, isBoss };
}

// ------------------------------------------------------------------ game --
export default function createGame() {
  let ctx = null;
  let opts = {};
  let W = 960, H = 600;
  let arena = { x: 12, y: 64, cell: 28, w: 896, h: 560 };
  let particles = null;
  let shake = null;
  let reducedMotion = false;
  let rng = null;
  let seed = 'serpent-1';
  let difficulty = 'normal';
  let diffCfg = DIFF.normal;
  let saveBlob = null;
  let skinId = 'default';
  let _listeners = [];
  let _clicks = [];
  let _destroyed = false;
  let _musicOn = false;

  // UI state
  let screen = 'title'; // title | howto | countdown | playing | draft | paused | gameover
  let screenBeforePause = 'playing';
  let time = 0;
  let durationSec = 0;
  let countdownT = 0; // seconds left in the 3-2-1 opening countdown
  let runPlaySec = 0; // seconds of active play this run (opening speed ramp)
  let flash = 0; // hit-flash timer
  let banner = null; // { text, sub, t, dur }
  let titlePulse = 0;
  let ui = {}; // clickable rects rebuilt in render
  let draftOptions = [];
  let draftIndex = 0;
  let newBest = false;
  let runOver = false; // summary already reported
  let startTime = 0;

  // Run state
  let S = null;

  function defaultBlob() {
    return { bestScore: 0, bestLevel: 0, skinsUnlocked: ['default'], skin: 'default', runs: 0, totalOrbs: 0 };
  }
  function freshRunState(level) {
    const gen = generateLevel(seed, level);
    return {
      level,
      score: 0, levelScore: 0,
      target: levelTarget(level),
      combo: 0, maxCombo: 0, comboTimer: 0, orbsEaten: 0, orbStreak: 0,
      perksTaken: 0, perksOwned: {},
      mods: freshMods(),
      snake: [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }, { x: 5, y: 10 }],
      dir: { x: 1, y: 0 }, queuedDir: null, icePending: null,
      stepAcc: 0, growPending: 0,
      dashCd: 0, dashTime: 0, shedCd: 0, slowmoTimer: 0,
      shield: 0, invuln: 0, tailArmorUsed: false, mirrorUsed: false,
      secondWindUsed: false,
      food: [], walls: gen.walls, portals: gen.portals,
      mutator: gen.mutator, isBoss: gen.isBoss,
      boss: null, bossAcc: 0, wallTimer: 0, portalCd: 0,
      decoys: [], // { cells:[{x,y}], ttl }
    };
  }
  function levelTarget(level) {
    let t = Math.round((60 + level * 60) * diffCfg.targetMult);
    if (level > 10) t = Math.round(t * (1 + (level - 10) * 0.05)); // ascension
    return t;
  }
  function foodTargetCount() {
    let n = 4 + Math.min(S.level, 5) + S.mods.orbRain;
    if (S.level > 10) n -= 1; // ascension: less food
    return Math.max(2, n);
  }
  function baseSpeed() {
    let sp = diffCfg.speed * S.mods.speedMult;
    sp *= 1 + (S.level - 1) * 0.02; // gentle ramp: +2% per level
    if (S.level > 10) sp *= 1 + (S.level - 10) * 0.03; // ascension
    // Opening ramp: the first 6s of a run start at 55% speed so a new
    // player can react before the snake is at full pace.
    sp *= 0.55 + 0.45 * Math.min(1, runPlaySec / 6);
    return Math.min(sp, 16);
  }
  function skin() { return SKINS[skinId] || SKINS.default; }
  function sfx(name, o) { try { if (opts.audio) opts.audio.sfx(name, o); } catch (e) { /* noop */ } }
  function musicStart(id) { try { if (opts.audio) { opts.audio.music.start(id); _musicOn = true; } } catch (e) { /* noop */ } }
  function musicCross(id) { try { if (opts.audio) opts.audio.music.crossfade(id); } catch (e) { /* noop */ } }
  function musicStop() { try { if (opts.audio) opts.audio.music.stop(); _musicOn = false; } catch (e) { /* noop */ } }
  function duck(v) { try { if (opts.audio && opts.audio.duckMusic) opts.audio.duckMusic(v); } catch (e) { /* noop */ } }
  function toast(msg) { try { if (opts.callbacks && opts.callbacks.onToast) opts.callbacks.onToast(msg); } catch (e) { /* noop */ } }
  function emit(evt, payload) { try { if (opts.callbacks && opts.callbacks.onEvent) opts.callbacks.onEvent(evt, payload); } catch (e) { /* noop */ } }

  function cellFree(x, y, ignoreSnake) {
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return false;
    for (const w of S.walls) if (w.x === x && w.y === y) return false;
    for (const p of S.portals) if (p.x === x && p.y === y) return false;
    for (const f of S.food) if (f.x === x && f.y === y) return false;
    if (!ignoreSnake) for (const s of S.snake) if (s.x === x && s.y === y) return false;
    if (S.boss) for (const s of S.boss.body) if (s.x === x && s.y === y) return false;
    for (const d of S.decoys) for (const c of d.cells) if (c.x === x && c.y === y) return false;
    return true;
  }
  function spawnFood(spot) {
    let x, y, guard = 0;
    if (spot && cellFree(spot.x, spot.y)) { x = spot.x; y = spot.y; }
    else {
      do { x = rng.int(0, COLS - 1); y = rng.int(0, ROWS - 1); } while (!cellFree(x, y) && guard++ < 200);
      if (guard >= 200) return;
    }
    const r = rng.next();
    let type = 'normal';
    if (r < S.mods.bombChance) type = 'bomb';
    else if (r < S.mods.bombChance + S.mods.goldenChance) type = 'golden';
    S.food.push({ x, y, type, pulse: rng.range(0, Math.PI * 2) });
  }
  function refillFood() {
    while (S.food.length < foodTargetCount()) spawnFood();
  }
  function cellToPx(cx, cy) {
    return { x: arena.x + (cx + 0.5) * arena.cell, y: arena.y + (cy + 0.5) * arena.cell };
  }

  function startBoss() {
    const hp = 3 + Math.floor(S.level / 5);
    S.boss = {
      body: [{ x: 26, y: 4 }, { x: 27, y: 4 }, { x: 28, y: 4 }, { x: 29, y: 4 }, { x: 30, y: 4 }, { x: 31, y: 4 }],
      dir: { x: -1, y: 0 }, hp, maxHp: hp, phase: 1,
    };
    sfx('bossWarn');
    musicCross('boss');
    banner = { text: 'RIVAL SERPENT', sub: 'Hunt it down — make it crash, or dash through it', t: 0, dur: 2.6 };
    toast('Boss level — the rival serpent hunts your orbs!');
    emit('boss', { level: S.level, hp });
  }

  function setupLevel(level, keepScore) {
    const prevScore = keepScore && S ? S.score : 0;
    const prevMods = keepScore && S ? S.mods : null;
    const prevOwned = keepScore && S ? S.perksOwned : {};
    const prevTaken = keepScore && S ? S.perksTaken : 0;
    const prevOrbs = keepScore && S ? S.orbsEaten : 0;
    const prevMaxCombo = keepScore && S ? S.maxCombo : 0;
    const prevSecondWindUsed = keepScore && S ? S.secondWindUsed : false;
    S = freshRunState(level);
    S.score = prevScore;
    if (prevMods) S.mods = prevMods;
    S.perksOwned = prevOwned;
    S.perksTaken = prevTaken;
    S.orbsEaten = prevOrbs;
    S.maxCombo = prevMaxCombo;
    S.secondWindUsed = prevSecondWindUsed;
    S.shield = Math.min(S.mods.shieldMax, S.shield + S.mods.shieldMax);
    const gen = generateLevel(seed, level);
    // Seed the first foods from the deterministic foodSpots, then top up.
    for (const spot of gen.foodSpots.slice(0, 3)) spawnFood(spot);
    refillFood();
    if (S.isBoss) startBoss();
    else if (level > 1) {
      banner = { text: 'LEVEL ' + level, sub: mutatorLabel(S.mutator), t: 0, dur: 1.8 };
    }
    if (opts.audio && opts.audio.music) { try { opts.audio.music.setIntensity(Math.min(1, 0.35 + level * 0.05)); } catch (e) { /* noop */ } }
  }
  function mutatorLabel(m) {
    return { none: 'Clear arena — eat fast, chain combos', movingWalls: 'MUTATOR: Moving Walls — the walls slide!', portals: 'MUTATOR: Portals — ride the paired pads', ice: 'MUTATOR: Ice Floor — turns lag, momentum rules', darkness: 'MUTATOR: Darkness — only your head glows' }[m] || '';
  }

  function startRun() {
    seed = opts.seed !== undefined && opts.seed !== null ? String(opts.seed) : ('serpent-' + Math.floor(Math.random() * 1e9));
    rng = opts.rng || makeRng(hashSeed(seed));
    // Full reset: every run (including PLAY AGAIN on the same instance)
    // starts from a clean slate — stale timers/flags from a previous run
    // must not leak in.
    durationSec = 0;
    runPlaySec = 0;
    countdownT = 2.4; // 3-2-1 at 0.8s per number
    flash = 0;
    banner = null;
    draftOptions = [];
    draftIndex = 0;
    newBest = false;
    runOver = false;
    screenBeforePause = 'playing';
    startTime = time;
    setupLevel(1, false);
    // Spawn protection: one shield charge for the opening level, so the
    // first wall/tail hit bounces the snake back instead of ending the run.
    // It does not refill (shieldMax stays 0 without perks), so it is gone
    // from level 2 onward.
    S.shield = 1;
    screen = 'countdown';
    musicStart('serpent');
    emit('runStart', { seed, difficulty });
  }

  function draftPerks() {
    const pool = PERKS.slice();
    const picks = [];
    let guard = 0;
    while (picks.length < 3 && guard++ < 200) {
      const total = pool.reduce((a, p) => a + RARITY_WEIGHT[p.rarity], 0);
      let r = rng.next() * total;
      let chosen = pool[pool.length - 1];
      for (const p of pool) { r -= RARITY_WEIGHT[p.rarity]; if (r <= 0) { chosen = p; break; } }
      if (picks.some((p) => p.id === chosen.id)) continue;
      picks.push(chosen);
    }
    draftOptions = picks;
    draftIndex = 0;
    screen = 'draft';
    sfx('levelup');
    emit('draft', { level: S.level, options: picks.map((p) => p.id) });
  }

  function pickPerk(i) {
    const perk = draftOptions[i];
    if (!perk) return;
    perk.apply(S);
    S.perksTaken += 1;
    S.perksOwned[perk.id] = (S.perksOwned[perk.id] || 0) + 1;
    sfx('powerup');
    toast('Perk: ' + perk.name + ' — ' + perk.desc);
    emit('perk', { id: perk.id, name: perk.name, rarity: perk.rarity });
    const nextLevel = S.level + 1;
    if (S.level > (saveBlob.bestLevel || 0)) saveBlob.bestLevel = S.level;
    setupLevel(nextLevel, true);
    screen = 'playing';
    if (S.isBoss) { /* startBoss already ran inside setupLevel */ }
    else musicCross('serpent');
  }

  function levelCleared() {
    const bonus = 50 + S.level * 25;
    S.score += bonus;
    const head = cellToPx(S.snake[0].x, S.snake[0].y);
    particles.burst(head.x, head.y, { count: 30, color: ['#22d3ee', '#fbbf24', '#a3e635'], speed: 220, life: 0.9 });
    particles.text(head.x, head.y - 20, 'LEVEL CLEAR +' + bonus, { color: '#fbbf24', size: 22 });
    sfx('victory');
    emit('levelClear', { level: S.level, score: S.score });
    // NOTE: do NOT call callbacks.onVictory here — the shell treats
    // onVictory as the end of the whole run (it stops the loop and shows
    // the run summary). Clearing a level just opens the perk draft; the
    // run only ends on death (onGameOver). Calling onVictory here made
    // level 1 unpassable in the shell.
    draftPerks();
  }

  function damageBoss(n, cause) {
    if (!S.boss || S.boss.hp <= 0) return;
    S.boss.hp -= n;
    shake.add(0.35);
    sfx('hit');
    const head = cellToPx(S.boss.body[0].x, S.boss.body[0].y);
    particles.burst(head.x, head.y, { count: 16, color: '#f87171', speed: 180, life: 0.6 });
    if (S.boss.hp <= S.boss.maxHp / 2 && S.boss.phase === 1) {
      S.boss.phase = 2;
      banner = { text: 'RIVAL ENRAGED', sub: 'It moves faster now — finish it!', t: 0, dur: 1.8 };
      sfx('bossWarn');
    }
    if (S.boss.hp <= 0) {
      const bonus = 200 + S.level * 50;
      S.score += bonus;
      S.levelScore += bonus;
      const bp = cellToPx(S.boss.body[0].x, S.boss.body[0].y);
      particles.burst(bp.x, bp.y, { count: 40, color: ['#f87171', '#fbbf24', '#fff'], speed: 280, life: 1 });
      shake.add(0.6);
      sfx('explode');
      S.boss = null;
      musicCross('serpent');
      banner = { text: 'RIVAL DOWN!', sub: 'Boss bonus +' + bonus, t: 0, dur: 2 };
      emit('bossDown', { level: S.level, score: S.score });
      levelCleared();
    }
  }

  function die(cause) {
    if (S.invuln > 0) return;
    // Shield absorbs a lethal hit.
    if (S.shield > 0) {
      S.shield -= 1;
      S.invuln = 2;
      flash = 0.35;
      shake.add(0.5);
      sfx('hurt');
      const head = cellToPx(S.snake[0].x, S.snake[0].y);
      particles.burst(head.x, head.y, { count: 18, color: '#22d3ee', speed: 160, life: 0.6 });
      particles.text(head.x, head.y - 18, 'SHIELD!', { color: '#22d3ee', size: 18 });
      // Bounce off the danger: reverse direction so the player escapes.
      S.dir = { x: -S.dir.x, y: -S.dir.y };
      S.queuedDir = null;
      return;
    }
    // Second Wind: one respawn per run.
    if (S.mods.secondWind && !S.secondWindUsed) {
      S.secondWindUsed = true;
      S.snake = [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }];
      S.dir = { x: 1, y: 0 };
      S.queuedDir = null;
      S.invuln = 3;
      S.combo = 0;
      flash = 0.3;
      shake.add(0.5);
      sfx('powerup');
      particles.burst(cellToPx(8, 10).x, cellToPx(8, 10).y, { count: 26, color: ['#a78bfa', '#fff'], speed: 200, life: 0.8 });
      banner = { text: 'SECOND WIND', sub: 'You cheat death — once', t: 0, dur: 2 };
      toast('Second Wind saved you!');
      return;
    }
    // Real death.
    const head = cellToPx(S.snake[0].x, S.snake[0].y);
    particles.burst(head.x, head.y, { count: 42, color: [skin().body, '#f87171', '#fff'], speed: 260, life: 1 });
    shake.add(0.9);
    flash = 0.5;
    sfx('explode');
    sfx('defeat');
    musicStop();
    const isBest = S.score > (saveBlob.bestScore || 0);
    if (isBest) { saveBlob.bestScore = S.score; newBest = true; sfx('highscore'); }
    if (S.level > (saveBlob.bestLevel || 0)) saveBlob.bestLevel = S.level;
    saveBlob.runs = (saveBlob.runs || 0) + 1;
    saveBlob.totalOrbs = (saveBlob.totalOrbs || 0) + S.orbsEaten;
    unlockSkins();
    if (opts.save && opts.save.games) opts.save.games.serpent = saveBlob;
    screen = 'gameover';
    if (!runOver) {
      runOver = true;
      const summary = getRunSummary();
      // Awards + run recording are owned by the shell (gamepage endRun),
      // which reads this summary — the game must not award/record itself
      // or XP/Shards/runs get counted twice.
      emit('runEnd', summary);
      try { if (opts.callbacks && opts.callbacks.onGameOver) opts.callbacks.onGameOver(summary); } catch (e) { /* noop */ }
    }
  }
  function unlockSkins() {
    for (const id of SKIN_ORDER) {
      if (S.level >= SKINS[id].unlockLevel && !saveBlob.skinsUnlocked.includes(id)) {
        saveBlob.skinsUnlocked.push(id);
        toast('Skin unlocked: ' + SKINS[id].name + '!');
        emit('skinUnlock', { id });
      }
    }
  }

  function eatFood(food, idx) {
    const base = food.type === 'golden' ? 50 : food.type === 'bomb' ? 25 : 10;
    S.combo = S.comboTimer > 0 ? S.combo + 1 : 1;
    S.comboTimer = S.mods.comboWindow;
    S.maxCombo = Math.max(S.maxCombo, S.combo);
    const mult = (1 + Math.min(S.combo - 1, 20) * 0.1) * S.mods.scoreMult;
    const gained = Math.round(base * mult);
    S.score += gained;
    S.levelScore += gained;
    S.orbsEaten += 1;
    S.orbStreak += 1;
    S.growPending += S.mods.growth;
    const p = cellToPx(food.x, food.y);
    particles.burst(p.x, p.y, { count: food.type === 'golden' ? 18 : 10, color: food.type === 'golden' ? '#fbbf24' : food.type === 'bomb' ? '#f87171' : '#a3e635', speed: 140, life: 0.6 });
    particles.text(p.x, p.y - 14, '+' + gained + (S.combo > 1 ? '  x' + S.combo : ''), { color: food.type === 'golden' ? '#fbbf24' : '#a3e635', size: S.combo >= 5 ? 22 : 16 });
    sfx(food.type === 'golden' ? 'gem' : 'coin');
    if (food.type === 'bomb') {
      sfx('explode');
      shake.add(0.25);
      particles.burst(p.x, p.y, { count: 22, color: ['#f87171', '#fb923c', '#fff'], speed: 240, life: 0.7 });
      if (S.boss) {
        const b = S.boss.body[0];
        if (Math.abs(b.x - food.x) + Math.abs(b.y - food.y) <= S.mods.bombRadius + 1) damageBoss(1, 'bomb');
      }
    }
    if (S.mods.twinHead) {
      // Eat adjacent orbs too.
      for (let i = S.food.length - 1; i >= 0; i--) {
        const f2 = S.food[i];
        if (f2 !== food && Math.abs(f2.x - food.x) + Math.abs(f2.y - food.y) === 1) {
          const g2 = Math.round(10 * mult);
          S.score += g2; S.levelScore += g2; S.orbsEaten += 1;
          const p2 = cellToPx(f2.x, f2.y);
          particles.text(p2.x, p2.y - 12, '+' + g2, { color: '#22d3ee', size: 14 });
          S.food.splice(i, 1);
        }
      }
    }
    if (S.mods.vampire && S.orbStreak % 5 === 0 && S.shield < S.mods.shieldMax) S.shield += 1;
    if (S.mods.coilGuard && S.orbStreak % 8 === 0 && S.shield < S.mods.shieldMax) S.shield += 1;
    if (S.mods.slowmo && S.combo === 5) {
      S.slowmoTimer = 3;
      banner = { text: 'TIME DILATION', sub: 'The world slows — feast!', t: 0, dur: 1.6 };
      sfx('powerup');
    }
    S.food.splice(idx, 1);
    spawnFood();
    refillFood();
    if (!S.isBoss && S.levelScore >= S.target) levelCleared();
  }

  function stepPlayer() {
    // Ice: queued turns apply one step late.
    if (S.mutator === 'ice' && S.icePending) {
      S.queuedDir = S.icePending;
      S.icePending = null;
    }
    if (S.queuedDir) {
      const q = S.queuedDir;
      const cur = S.dir;
      if (!(q.x === -cur.x && q.y === -cur.y) || S.snake.length <= 1) S.dir = q;
      S.queuedDir = null;
    }
    const head = S.snake[0];
    let nx = head.x + S.dir.x;
    let ny = head.y + S.dir.y;
    // Portals.
    if (S.portalCd <= 0 && S.portals.length === 2) {
      const hit = S.portals.findIndex((p) => p.x === nx && p.y === ny);
      if (hit >= 0) {
        const other = S.portals[1 - hit];
        nx = other.x; ny = other.y;
        S.portalCd = 0.6;
        sfx('jump');
        const pp = cellToPx(nx, ny);
        particles.burst(pp.x, pp.y, { count: 12, color: '#a78bfa', speed: 120, life: 0.5 });
      }
    }
    // Wall collision (bounds + placed walls).
    const out = nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS;
    const wallHit = !out && S.walls.some((w) => w.x === nx && w.y === ny);
    if (out || wallHit) {
      if (S.mods.phaseCharges > 0 && wallHit) {
        S.mods.phaseCharges -= 1;
        particles.text(cellToPx(nx, ny).x, cellToPx(nx, ny).y, 'PHASE!', { color: '#a78bfa', size: 16 });
      } else if (S.mods.mirror && !S.mirrorUsed) {
        S.mirrorUsed = true;
        S.dir = { x: -S.dir.x, y: -S.dir.y };
        sfx('block');
        particles.text(cellToPx(head.x, head.y).x, cellToPx(head.x, head.y).y - 16, 'MIRROR!', { color: '#22d3ee', size: 16 });
        return;
      } else {
        die(out ? 'wall' : 'wall');
        return;
      }
    }
    // Own tail.
    if (!S.mods.ghost) {
      const tailHit = S.snake.some((s, i) => i > 0 && s.x === nx && s.y === ny);
      if (tailHit) {
        if (S.mods.tailArmor && !S.tailArmorUsed) {
          S.tailArmorUsed = true;
          particles.text(cellToPx(nx, ny).x, cellToPx(nx, ny).y, 'ARMOR!', { color: '#a3e635', size: 16 });
        } else { die('tail'); return; }
      }
    }
    // Boss body.
    if (S.boss) {
      const bossHit = S.boss.body.some((s) => s.x === nx && s.y === ny);
      if (bossHit) {
        if (S.dashTime > 0) { damageBoss(1, 'dash'); }
        else { die('boss'); return; }
      }
    }
    // Decoy is harmless to the player.
    S.snake.unshift({ x: nx, y: ny });
    if (S.growPending > 0) S.growPending -= 1;
    else S.snake.pop();
    // Eat.
    const fi = S.food.findIndex((f) => f.x === nx && f.y === ny);
    if (fi >= 0) eatFood(S.food[fi], fi);
    // Magnet: pull nearby orbs one cell toward the head.
    if (S.mods.magnetRadius > 0) {
      for (const f of S.food) {
        const d = Math.abs(f.x - nx) + Math.abs(f.y - ny);
        if (d > 0 && d <= S.mods.magnetRadius) {
          const mx = f.x + Math.sign(nx - f.x);
          const my = f.y + Math.sign(ny - f.y);
          const stepX = Math.abs(nx - f.x) >= Math.abs(ny - f.y) ? { x: mx, y: f.y } : { x: f.x, y: my };
          if (cellFree(stepX.x, stepX.y, true) && !S.food.some((o) => o !== f && o.x === stepX.x && o.y === stepX.y)) { f.x = stepX.x; f.y = stepX.y; }
        }
      }
    }
  }

  function stepBoss() {
    const b = S.boss;
    if (!b) return;
    const head = b.body[0];
    const target = S.food.length ? S.food.reduce((best, f) => {
      const d = Math.abs(f.x - head.x) + Math.abs(f.y - head.y);
      const bd = Math.abs(best.x - head.x) + Math.abs(best.y - head.y);
      return d < bd ? f : best;
    }) : { x: 16, y: 10 };
    const dirs = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]
      .filter((d) => !(d.x === -b.dir.x && d.y === -b.dir.y));
    let bestDir = null;
    let bestScore = -Infinity;
    for (const d of dirs) {
      const nx = head.x + d.x, ny = head.y + d.y;
      let sc = rng.range(-0.4, 0.4);
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) sc -= 100;
      else if (S.walls.some((w) => w.x === nx && w.y === ny)) sc -= 100;
      else if (S.snake.some((s) => s.x === nx && s.y === ny)) sc -= 60; // cutting off the player is good for it, but lethal to touch
      else if (b.body.some((s) => s.x === nx && s.y === ny)) sc -= 100;
      else if (S.decoys.some((dc) => dc.cells.some((c) => c.x === nx && c.y === ny))) sc -= 100;
      else {
        sc -= (Math.abs(target.x - nx) + Math.abs(target.y - ny)) * 1.5;
        // Prefer cutting across the player's path.
        const ph = S.snake[0];
        sc -= (Math.abs(ph.x - nx) + Math.abs(ph.y - ny)) * 0.4;
      }
      if (sc > bestScore) { bestScore = sc; bestDir = d; }
    }
    if (!bestDir || bestScore < -50) {
      // No safe move: the rival crashes.
      damageBoss(1, 'crash');
      if (S.boss) {
        S.boss.body = [{ x: 26, y: 4 }, { x: 27, y: 4 }, { x: 28, y: 4 }, { x: 29, y: 4 }, { x: 30, y: 4 }];
        S.boss.dir = { x: -1, y: 0 };
        banner = { text: 'RIVAL CRASHED!', sub: 'It slammed into something — HP down', t: 0, dur: 1.6 };
      }
      return;
    }
    b.dir = bestDir;
    const nx = head.x + bestDir.x, ny = head.y + bestDir.y;
    // Rival head-on with the player: player dies unless dashing.
    if (nx === S.snake[0].x && ny === S.snake[0].y) {
      if (S.dashTime > 0) damageBoss(1, 'dash');
      else { die('boss-head'); return; }
    }
    b.body.unshift({ x: nx, y: ny });
    const fi = S.food.findIndex((f) => f.x === nx && f.y === ny);
    if (fi >= 0) {
      const eaten = S.food[fi];
      S.food.splice(fi, 1);
      if (eaten.type === 'bomb') {
        // The rival swallowed a live bomb orb — it hurts. This is the
        // baseline boss weapon: bombs spawn from the start (8% of orbs),
        // so the boss is beatable even without dash/shed perks.
        const bp = cellToPx(nx, ny);
        particles.burst(bp.x, bp.y, { count: 18, color: ['#f87171', '#fb923c', '#fff'], speed: 220, life: 0.7 });
        damageBoss(1, 'bomb-eaten');
        if (!S.boss) return; // boss died -> level cleared, draft is up
      }
      spawnFood();
    }
    else b.body.pop();
    // Rival eats orbs to grow; keep its length bounded.
    if (b.body.length > 12) b.body.pop();
  }

  function stepWalls() {
    if (S.mutator !== 'movingWalls') return;
    for (const w of S.walls) {
      if (!w.axis) continue;
      let nx = w.x, ny = w.y;
      if (w.axis === 'x') nx += w.dir;
      else ny += w.dir;
      if (nx < 1 || nx > COLS - 2 || ny < 1 || ny > ROWS - 2 || S.walls.some((o) => o !== w && o.x === nx && o.y === ny)) {
        w.dir *= -1;
        continue;
      }
      // Never slide onto the player's head.
      if (S.snake[0].x === nx && S.snake[0].y === ny) { w.dir *= -1; continue; }
      w.x = nx; w.y = ny;
    }
  }

  // ------------------------------------------------------------ update ----
  function updatePlaying(dt) {
    durationSec += dt;
    runPlaySec += dt;
    if (S.comboTimer > 0) {
      S.comboTimer -= dt;
      if (S.comboTimer <= 0) {
        if (S.combo >= 5) { sfx('comboLost'); }
        S.combo = 0;
      }
    }
    if (S.invuln > 0) S.invuln -= dt;
    if (S.portalCd > 0) S.portalCd -= dt;
    if (S.dashCd > 0) S.dashCd -= dt;
    if (S.dashTime > 0) S.dashTime -= dt;
    if (S.shedCd > 0) S.shedCd -= dt;
    if (S.slowmoTimer > 0) S.slowmoTimer -= dt;
    if (flash > 0) flash -= dt;
    for (const d of S.decoys) d.ttl -= dt;
    S.decoys = S.decoys.filter((d) => d.ttl > 0);

    // Direction input (keyboard / stick / gamepad axes).
    const ax = opts.input ? opts.input.axisX() : 0;
    const ay = opts.input ? opts.input.axisY() : 0;
    let want = null;
    if (Math.abs(ax) > Math.abs(ay) && Math.abs(ax) > 0.35) want = { x: Math.sign(ax), y: 0 };
    else if (Math.abs(ay) > 0.35) want = { x: 0, y: Math.sign(ay) };
    if (want) {
      const cur = S.dir;
      if (!(want.x === -cur.x && want.y === -cur.y) || S.snake.length <= 1) {
        if (S.mutator === 'ice' && S.icePending === null && S.queuedDir === null) S.icePending = want;
        else S.queuedDir = want;
      }
    }
    // Dash (action1).
    if (opts.input && opts.input.actionPressed('action1') && S.mods.dash && S.dashCd <= 0) {
      S.dashTime = 0.35; S.dashCd = S.mods.dashCdMax;
      sfx('dash');
      const head = cellToPx(S.snake[0].x, S.snake[0].y);
      particles.burst(head.x, head.y, { count: 10, color: '#22d3ee', speed: 160, life: 0.4 });
    }
    // Shed tail (action2).
    if (opts.input && opts.input.actionPressed('action2') && S.mods.shed && S.shedCd <= 0 && S.snake.length > 5) {
      const dropped = S.snake.splice(S.snake.length - 3, 3);
      S.decoys.push({ cells: dropped, ttl: 8 });
      S.shedCd = 8;
      sfx('slash');
      particles.text(cellToPx(dropped[0].x, dropped[0].y).x, cellToPx(dropped[0].x, dropped[0].y).y, 'DECOY!', { color: '#a78bfa', size: 15 });
    }

    const slow = S.slowmoTimer > 0 ? 0.5 : 1;
    const stepInterval = 1 / (baseSpeed() * (S.dashTime > 0 ? 2.2 : 1) * (slow < 1 ? 1.15 : 1));
    S.stepAcc += dt / stepInterval;
    let steps = 0;
    while (S.stepAcc >= 1 && steps < 4 && screen === 'playing') {
      S.stepAcc -= 1;
      steps += 1;
      stepPlayer();
      if (screen !== 'playing') break;
    }
    // Boss steps on its own clock.
    if (S.boss && screen === 'playing') {
      const bossSpeed = baseSpeed() * 0.82 * (S.mods.frost ? 0.8 : 1) * (S.boss.phase === 2 ? 1.18 : 1) * slow;
      S.bossAcc += dt * bossSpeed;
      let bsteps = 0;
      while (S.bossAcc >= 1 && bsteps < 3 && screen === 'playing') {
        S.bossAcc -= 1; bsteps += 1;
        stepBoss();
        if (screen !== 'playing') break;
        // Boss crashing into a decoy hurts it.
        if (S.boss) {
          const bh = S.boss.body[0];
          const di = S.decoys.findIndex((d) => d.cells.some((c) => c.x === bh.x && c.y === bh.y));
          if (di >= 0) { S.decoys.splice(di, 1); damageBoss(1, 'decoy'); }
        }
      }
    }
    // Moving walls.
    if (S.mutator === 'movingWalls') {
      S.wallTimer += dt * slow * (S.mods.frost ? 0.7 : 1);
      if (S.wallTimer >= 0.7) { S.wallTimer = 0; stepWalls(); }
    }
    // Food pulse.
    for (const f of S.food) f.pulse += dt * 4;
  }

  function cycleSkin(dir) {
    const unlocked = SKIN_ORDER.filter((id) => (saveBlob.skinsUnlocked || []).includes(id));
    if (!unlocked.length) return;
    let i = unlocked.indexOf(skinId);
    if (i < 0) i = 0;
    i = (i + dir + unlocked.length) % unlocked.length;
    skinId = unlocked[i];
    saveBlob.skin = skinId;
    if (opts.save && opts.save.games) opts.save.games.serpent = saveBlob;
    sfx('uiClick');
  }

  function processClicks() {
    while (_clicks.length) {
      const c = _clicks.shift();
      if (screen === 'title') {
        if (inRect(c, ui.start)) { sfx('uiClick'); startRun(); }
        else if (inRect(c, ui.howto)) { sfx('uiClick'); screen = 'howto'; }
        else if (inRect(c, ui.skinL)) cycleSkin(-1);
        else if (inRect(c, ui.skinR)) cycleSkin(1);
      } else if (screen === 'howto') {
        if (inRect(c, ui.back)) { sfx('uiBack'); screen = 'title'; }
      } else if (screen === 'draft') {
        for (let i = 0; i < 3; i++) if (inRect(c, ui['card' + i])) { pickPerk(i); break; }
      } else if (screen === 'paused') {
        if (inRect(c, ui.resume)) { sfx('uiClick'); resumeGame(); }
        else if (inRect(c, ui.quit)) { sfx('uiBack'); toTitle(); }
      } else if (screen === 'gameover') {
        if (inRect(c, ui.again)) { sfx('uiClick'); startRun(); }
        else if (inRect(c, ui.menu)) { sfx('uiBack'); toTitle(); }
      }
    }
  }
  function inRect(c, r) { return !!r && c.x >= r.x && c.x <= r.x + r.w && c.y >= r.y && c.y <= r.y + r.h; }

  function resumeGame() {
    if (screen !== 'paused') return;
    screen = screenBeforePause;
    duck(1);
    sfx('uiClick');
  }
  function toTitle() {
    screen = 'title';
    musicStop();
    duck(1);
    if (S) unlockSkins();
  }
  function pauseGame() {
    if (screen !== 'playing' && screen !== 'draft' && screen !== 'countdown') return;
    screenBeforePause = screen;
    screen = 'paused';
    duck(0.3);
    sfx('uiClick');
    try { if (opts.callbacks && opts.callbacks.onPause) opts.callbacks.onPause(); } catch (e) { /* noop */ }
  }

  // ------------------------------------------------------------ render ----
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
    ctx.font = (font || '900 ') + size + 'px Arial Black, system-ui, sans-serif';
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }
  function drawButton(key, x, y, w, h, label, accent) {
    ui[key] = { x, y, w, h };
    ctx.save();
    ctx.shadowColor = accent || '#22d3ee';
    ctx.shadowBlur = 14;
    ctx.fillStyle = 'rgba(10,16,32,0.85)';
    rr(x, y, w, h, 10); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = accent || '#22d3ee';
    ctx.lineWidth = 2; ctx.stroke();
    text(label, x + w / 2, y + h / 2 + 1, Math.min(18, h * 0.42), accent || '#e2f5ff');
    ctx.restore();
  }

  function drawArena() {
    const sk = skin();
    ctx.save();
    // Backdrop.
    ctx.fillStyle = '#05070f';
    ctx.fillRect(0, 0, W, H);
    // Ambient glow blobs.
    const g1 = ctx.createRadialGradient(W * 0.2, H * 0.15, 10, W * 0.2, H * 0.15, 320);
    g1.addColorStop(0, 'rgba(34,211,238,0.10)'); g1.addColorStop(1, 'rgba(34,211,238,0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);
    const g2 = ctx.createRadialGradient(W * 0.85, H * 0.9, 10, W * 0.85, H * 0.9, 300);
    g2.addColorStop(0, 'rgba(167,139,250,0.10)'); g2.addColorStop(1, 'rgba(167,139,250,0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
    // Grid.
    ctx.strokeStyle = 'rgba(34,211,238,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= COLS; i++) { ctx.moveTo(arena.x + i * arena.cell, arena.y); ctx.lineTo(arena.x + i * arena.cell, arena.y + arena.h); }
    for (let j = 0; j <= ROWS; j++) { ctx.moveTo(arena.x, arena.y + j * arena.cell); ctx.lineTo(arena.x + arena.w, arena.y + j * arena.cell); }
    ctx.stroke();
    // Arena frame.
    ctx.strokeStyle = sk.glow;
    ctx.lineWidth = 2;
    ctx.shadowColor = sk.glow; ctx.shadowBlur = 16;
    ctx.strokeRect(arena.x - 1, arena.y - 1, arena.w + 2, arena.h + 2);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function drawWalls() {
    for (const w of S.walls) {
      const p = cellToPx(w.x, w.y);
      const s = arena.cell * 0.86;
      ctx.save();
      ctx.shadowColor = '#f472b6'; ctx.shadowBlur = 10;
      ctx.fillStyle = 'rgba(244,114,182,0.85)';
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s * 0.22);
      ctx.restore();
    }
  }
  function drawPortals() {
    for (let i = 0; i < S.portals.length; i++) {
      const p = cellToPx(S.portals[i].x, S.portals[i].y);
      const r = arena.cell * (0.42 + 0.06 * Math.sin(time * 4 + i * 2));
      ctx.save();
      ctx.shadowColor = '#a78bfa'; ctx.shadowBlur = 16;
      ctx.strokeStyle = i === 0 ? '#a78bfa' : '#f472b6';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(167,139,250,0.25)';
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      text(i === 0 ? 'A' : 'B', p.x, p.y, 13, '#fff');
    }
  }
  function drawFood() {
    for (const f of S.food) {
      const p = cellToPx(f.x, f.y);
      const pulse = 1 + 0.18 * Math.sin(f.pulse);
      const r = arena.cell * 0.3 * pulse;
      const color = f.type === 'golden' ? '#fbbf24' : f.type === 'bomb' ? '#f87171' : '#a3e635';
      ctx.save();
      ctx.shadowColor = color; ctx.shadowBlur = 14;
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath(); ctx.arc(p.x - r * 0.3, p.y - r * 0.3, r * 0.28, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      if (f.type === 'bomb') text('!', p.x, p.y, 12, '#fff');
    }
  }
  function drawSnake() {
    const sk = skin();
    const blink = S.invuln > 0 && Math.floor(time * 10) % 2 === 0;
    for (let i = S.snake.length - 1; i >= 0; i--) {
      const seg = S.snake[i];
      const p = cellToPx(seg.x, seg.y);
      const k = S.snake.length <= 1 ? 0 : i / (S.snake.length - 1);
      const r = arena.cell * (i === 0 ? 0.46 : 0.42 - k * 0.08);
      ctx.save();
      if (blink) ctx.globalAlpha = 0.4;
      ctx.shadowColor = sk.glow; ctx.shadowBlur = i === 0 ? 16 : 8;
      ctx.fillStyle = i === 0 ? sk.head : (i % 2 ? sk.body : sk.body2);
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(4, r), 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      if (i === 0) {
        // Eyes look along the direction of travel.
        const ex = S.dir.x, ey = S.dir.y;
        const px = -ey, py = ex;
        for (const sgn of [-1, 1]) {
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(p.x + ex * r * 0.4 + px * sgn * r * 0.38, p.y + ey * r * 0.4 + py * sgn * r * 0.38, r * 0.22, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    // Shield ring.
    if (S.shield > 0) {
      const hp = cellToPx(S.snake[0].x, S.snake[0].y);
      ctx.save();
      ctx.strokeStyle = 'rgba(34,211,238,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(hp.x, hp.y, arena.cell * 0.62 + 2 * Math.sin(time * 5), 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }
  function drawBoss() {
    const b = S.boss;
    if (!b) return;
    for (let i = b.body.length - 1; i >= 0; i--) {
      const seg = b.body[i];
      const p = cellToPx(seg.x, seg.y);
      const r = arena.cell * (i === 0 ? 0.48 : 0.42);
      ctx.save();
      ctx.shadowColor = '#f87171'; ctx.shadowBlur = i === 0 ? 18 : 8;
      ctx.fillStyle = i === 0 ? '#fecaca' : (i % 2 ? '#ef4444' : '#991b1b');
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(4, r), 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      if (i === 0) {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath(); ctx.arc(p.x - 4, p.y - 3, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(p.x + 4, p.y - 3, 2.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }
  function drawDecoys() {
    for (const d of S.decoys) {
      for (const c of d.cells) {
        const p = cellToPx(c.x, c.y);
        ctx.save();
        ctx.globalAlpha = Math.min(1, d.ttl / 2);
        ctx.fillStyle = '#a78bfa';
        ctx.beginPath(); ctx.arc(p.x, p.y, arena.cell * 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
  }
  function drawDarkness() {
    if (S.mutator !== 'darkness') return;
    const head = cellToPx(S.snake[0].x, S.snake[0].y);
    const radius = (5 + S.mods.darkRadiusBonus) * arena.cell;
    ctx.save();
    ctx.fillStyle = 'rgba(2,4,12,0.82)';
    ctx.fillRect(arena.x, arena.y, arena.w, arena.h);
    ctx.globalCompositeOperation = 'destination-out';
    const g = ctx.createRadialGradient(head.x, head.y, radius * 0.25, head.x, head.y, radius);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(head.x, head.y, radius, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawHUD() {
    ctx.save();
    // Title + level.
    text('NEON SERPENT', 16, 20, 20, '#22d3ee', 'left');
    text('LEVEL ' + S.level + (S.isBoss ? '  •  BOSS' : ''), 16, 44, 13, '#94a3b8', 'left');
    // Score.
    text('SCORE ' + S.score, W - 16, 20, 20, '#fff', 'right');
    // Target progress bar.
    const bw = 300, bx = W - 16 - bw, by = 34;
    const prog = S.isBoss ? 1 : Math.min(1, S.levelScore / S.target);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    rr(bx, by, bw, 12, 6); ctx.fill();
    ctx.fillStyle = S.isBoss ? '#f87171' : '#a3e635';
    if (prog > 0) { rr(bx, by, bw * prog, 12, 6); ctx.fill(); }
    // Target label: white with a dark outline so it reads on both the dark
    // track (early level) and the bright fill (nearly cleared).
    {
      const label = S.isBoss ? 'DEFEAT THE RIVAL' : ('TARGET ' + S.levelScore + ' / ' + S.target);
      ctx.save();
      ctx.font = '900 10px Arial Black, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(label, bx + bw / 2, by + 6);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, bx + bw / 2, by + 6);
      ctx.restore();
    }
    // Combo.
    if (S.combo >= 2) {
      text('COMBO x' + S.combo, W / 2, 22, 18, S.combo >= 5 ? '#fbbf24' : '#a3e635');
      const cw = 90;
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(W / 2 - cw / 2, 34, cw, 4);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(W / 2 - cw / 2, 34, cw * Math.max(0, S.comboTimer / S.mods.comboWindow), 4);
    }
    // Mutator tag.
    if (S.mutator !== 'none') {
      text('◈ ' + S.mutator.toUpperCase(), W / 2, 52, 11, '#a78bfa');
    }
    // Perks owned (icons row, bottom-left of HUD area).
    let px = 16;
    const owned = Object.keys(S.perksOwned);
    for (const id of owned.slice(0, 14)) {
      const perk = PERK_BY_ID[id];
      if (!perk) continue;
      ctx.save();
      ctx.fillStyle = RARITY_COLOR[perk.rarity];
      ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(px + 9, 58, 8, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#0f172a';
      ctx.font = '900 10px Arial Black, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(perk.name.split(' ').map((w) => w[0]).join('').slice(0, 2), px + 9, 58);
      if (S.perksOwned[id] > 1) text('x' + S.perksOwned[id], px + 9, 70, 9, '#fff');
      ctx.restore();
      px += 22;
    }
    // Dash / shed cooldown pips.
    let cx = W - 16;
    if (S.mods.dash) {
      text(S.dashCd > 0 ? 'DASH ' + Math.ceil(S.dashCd) + 's' : 'DASH READY [J]', cx, 58, 11, S.dashCd > 0 ? '#64748b' : '#22d3ee', 'right');
      cx -= 130;
    }
    if (S.mods.shed) {
      text(S.shedCd > 0 ? 'SHED ' + Math.ceil(S.shedCd) + 's' : 'SHED READY [K]', cx, 58, 11, S.shedCd > 0 ? '#64748b' : '#a78bfa', 'right');
    }
    // Boss HP bar.
    if (S.boss) {
      const bbw = 360, bbx = W / 2 - bbw / 2, bby = H - 26;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      rr(bbx - 8, bby - 8, bbw + 16, 22, 8); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      rr(bbx, bby, bbw, 10, 5); ctx.fill();
      ctx.fillStyle = '#ef4444';
      rr(bbx, bby, bbw * Math.max(0, S.boss.hp / S.boss.maxHp), 10, 5); ctx.fill();
      // Label above the bar.
      ctx.fillStyle = '#fecaca';
      ctx.font = '900 11px Arial Black, system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('RIVAL SERPENT  ' + S.boss.hp + ' / ' + S.boss.maxHp + (S.boss.phase === 2 ? '  •  ENRAGED' : ''), W / 2, bby - 2);
    }
    ctx.restore();
  }

  function drawBanner() {
    if (!banner) return;
    const k = Math.min(1, banner.t / 0.25);
    const a = banner.t > banner.dur - 0.4 ? Math.max(0, (banner.dur - banner.t) / 0.4) : 1;
    ctx.save();
    ctx.globalAlpha = a * k;
    ctx.translate(W / 2, H * 0.34);
    ctx.scale(0.9 + 0.1 * easings.outBack(Math.min(1, banner.t / 0.3)), 0.9 + 0.1 * easings.outBack(Math.min(1, banner.t / 0.3)));
    text(banner.text, 0, 0, 34, '#fff');
    ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 20;
    text(banner.text, 0, 0, 34, '#22d3ee');
    ctx.shadowBlur = 0;
    text(banner.sub, 0, 30, 14, '#e2e8f0');
    ctx.restore();
  }

  function drawCountdown() {
    drawArena();
    drawWalls();
    drawPortals();
    drawFood();
    drawDecoys();
    drawBoss();
    drawSnake();
    drawHUD();
    ctx.save();
    ctx.fillStyle = 'rgba(3,6,16,0.45)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    const n = Math.max(1, Math.ceil(countdownT / 0.8));
    text('GET READY', W / 2, H * 0.30, 22, '#94a3b8');
    ctx.save();
    ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 26;
    text(String(n), W / 2, H * 0.5, 92, '#22d3ee');
    ctx.restore();
    text('Steer with WASD / Arrows / Stick — your first hit is free (shield)', W / 2, H * 0.5 + 82, 14, '#cbd5e1');
    text('Press Enter to skip', W / 2, H * 0.5 + 108, 12, '#64748b');
  }

  function drawTitle() {
    drawArena();
    const sk = skin();
    const bob = Math.sin(titlePulse * 2) * 6;
    text('NEON', W / 2, 150 + bob, 64, '#22d3ee');
    ctx.save();
    ctx.shadowColor = '#f472b6'; ctx.shadowBlur = 26;
    text('SERPENT', W / 2, 210 + bob, 64, '#f472b6');
    ctx.restore();
    text('A roguelite snake — eat, combo, draft perks, survive the dark', W / 2, 268, 15, '#cbd5e1');
    text('Best score: ' + (saveBlob.bestScore || 0) + '   •   Best level: ' + (saveBlob.bestLevel || 0), W / 2, 296, 14, '#fbbf24');
    // Skin selector.
    text('SKIN: ' + sk.name + (sk.unlockLevel > 1 ? '  (unlocked at level ' + sk.unlockLevel + ')' : ''), W / 2, 336, 15, sk.glow);
    drawButton('skinL', W / 2 - 170, 352, 44, 36, '◀', '#64748b');
    drawButton('skinR', W / 2 + 126, 352, 44, 36, '▶', '#64748b');
    // Skin preview serpent.
    ctx.save();
    ctx.shadowColor = sk.glow; ctx.shadowBlur = 14;
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i === 0 ? sk.head : (i % 2 ? sk.body : sk.body2);
      ctx.beginPath(); ctx.arc(W / 2 - 60 + i * 30, 370, 13 - i, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    drawButton('start', W / 2 - 110, 420, 220, 48, '▶  START RUN', '#22d3ee');
    drawButton('howto', W / 2 - 110, 480, 220, 40, 'HOW TO PLAY', '#a78bfa');
    text(DIFF[difficulty].label + '  •  Seed: ' + seed, W / 2, 548, 12, '#64748b');
    text('WASD / Arrows / Stick to steer  •  J dash  •  K shed tail  •  Esc pause', W / 2, 570, 12, '#64748b');
  }

  function drawHowto() {
    drawArena();
    ctx.save();
    ctx.fillStyle = 'rgba(3,6,16,0.82)';
    rr(W / 2 - 330, 70, 660, 460, 16); ctx.fill();
    ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
    text('HOW TO PLAY', W / 2, 108, 28, '#22d3ee');
    const lines = [
      'Steer with WASD, arrow keys, the virtual stick, or a gamepad.',
      'Eat glowing orbs to grow and score. Chain eats quickly to',
      'build a COMBO multiplier — the timer bar shows your window.',
      'Golden orbs are worth 50. Bomb orbs explode (and hurt the boss).',
      'Reach the level target to clear the level, then draft 1 of 3 perks.',
      'Perks stack. 26 perks across Common / Rare / Epic / Legendary.',
      'Mutators rotate: moving walls, portals, ice floors, darkness.',
      'Every 5th level a RIVAL SERPENT hunts you. Make it crash into',
      'walls, your tail, or a decoy — or dash straight through it.',
      'Walls, your own tail, and the rival are lethal. Shields, armor,',
      'phase charges and Second Wind can save you — once each.',
      'After level 10, ascension kicks in: faster, more walls, less food.',
    ];
    lines.forEach((l, i) => text(l, W / 2, 150 + i * 26, 13, '#e2e8f0'));
    drawButton('back', W / 2 - 90, 478, 180, 42, '←  BACK', '#22d3ee');
  }

  function drawDraft() {
    drawArena();
    if (S) { drawWalls(); drawPortals(); drawFood(); drawDecoys(); drawBoss(); drawSnake(); }
    ctx.save();
    ctx.fillStyle = 'rgba(3,6,16,0.78)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    text('LEVEL ' + S.level + ' CLEAR!', W / 2, 96, 30, '#fbbf24');
    text('Choose a perk — press 1 / 2 / 3, ← → + Enter, or tap a card', W / 2, 130, 14, '#cbd5e1');
    const cw = 250, ch = 250, gap = 24;
    const total = cw * 3 + gap * 2;
    const x0 = (W - total) / 2, y0 = 168;
    draftOptions.forEach((perk, i) => {
      const x = x0 + i * (cw + gap);
      const sel = i === draftIndex;
      ui['card' + i] = { x, y: y0, w: cw, h: ch };
      ctx.save();
      if (sel) { ctx.shadowColor = RARITY_COLOR[perk.rarity]; ctx.shadowBlur = 24; }
      ctx.fillStyle = 'rgba(10,16,32,0.95)';
      rr(x, y0, cw, ch, 14); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = RARITY_COLOR[perk.rarity];
      ctx.lineWidth = sel ? 3 : 2; ctx.stroke();
      ctx.restore();
      // Rarity ribbon.
      ctx.fillStyle = RARITY_COLOR[perk.rarity];
      rr(x, y0, cw, 30, 14); ctx.fill();
      ctx.fillRect(x, y0 + 16, cw, 14);
      text(perk.rarity.toUpperCase(), x + cw / 2, y0 + 15, 13, '#0f172a');
      text('[' + (i + 1) + ']', x + cw / 2, y0 + 62, 13, '#64748b');
      // Perk glyph: initials in a neon ring.
      ctx.save();
      ctx.strokeStyle = RARITY_COLOR[perk.rarity]; ctx.lineWidth = 3;
      ctx.shadowColor = RARITY_COLOR[perk.rarity]; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(x + cw / 2, y0 + 112, 30, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      text(perk.name.split(' ').map((w) => w[0]).join(''), x + cw / 2, y0 + 112, 20, RARITY_COLOR[perk.rarity]);
      text(perk.name, x + cw / 2, y0 + 164, 17, '#fff');
      // Word-wrap the description.
      const words = perk.desc.split(' ');
      const lines = [''];
      for (const w of words) {
        if ((lines[lines.length - 1] + ' ' + w).trim().length > 26) lines.push(w);
        else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + w).trim();
      }
      lines.slice(0, 3).forEach((l, li) => text(l, x + cw / 2, y0 + 196 + li * 20, 12, '#cbd5e1'));
      if (S.perksOwned[perk.id]) text('Owned x' + S.perksOwned[perk.id] + ' — stacks!', x + cw / 2, y0 + ch - 18, 11, '#fbbf24');
    });
    text('Score: ' + S.score + '   •   Next level: ' + (S.level + 1) + (S.level + 1 > 10 ? ' (ascension!)' : ''), W / 2, 452, 13, '#94a3b8');
  }

  function drawPaused() {
    if (S) { drawArena(); drawWalls(); drawPortals(); drawFood(); drawDecoys(); drawBoss(); drawSnake(); drawHUD(); }
    ctx.save();
    ctx.fillStyle = 'rgba(3,6,16,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    text('PAUSED', W / 2, 220, 40, '#22d3ee');
    text('Score ' + (S ? S.score : 0) + '  •  Level ' + (S ? S.level : 1), W / 2, 268, 15, '#cbd5e1');
    drawButton('resume', W / 2 - 110, 300, 220, 46, '▶  RESUME', '#22d3ee');
    drawButton('quit', W / 2 - 110, 360, 220, 42, 'QUIT TO MENU', '#64748b');
    text('Esc / P to resume', W / 2, 430, 12, '#64748b');
  }

  function drawGameOver() {
    drawArena();
    ctx.save();
    ctx.fillStyle = 'rgba(3,6,16,0.8)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    text('GAME OVER', W / 2, 130, 44, '#f87171');
    if (newBest) {
      ctx.save();
      ctx.shadowColor = '#fbbf24'; ctx.shadowBlur = 18;
      text('★ NEW BEST SCORE! ★', W / 2, 176, 20, '#fbbf24');
      ctx.restore();
    }
    const sum = getRunSummary();
    text('SCORE  ' + sum.score + '     BEST  ' + sum.best, W / 2, 220, 20, '#fff');
    text('Level reached: ' + sum.stats.level + '   •   Orbs eaten: ' + sum.stats.orbsEaten, W / 2, 256, 15, '#cbd5e1');
    text('Perks taken: ' + sum.stats.perksTaken + '   •   Max combo: x' + sum.stats.maxCombo, W / 2, 282, 15, '#cbd5e1');
    text('XP earned: +' + sum.xpEarned + '    Shards earned: +' + sum.shardsEarned, W / 2, 318, 15, '#a3e635');
    text('Seed: ' + seed + '   •   Run time: ' + Math.round(sum.durationSec) + 's', W / 2, 348, 12, '#64748b');
    // Perks collected row.
    const owned = Object.keys(S ? S.perksOwned : {});
    if (owned.length) {
      text('PERKS COLLECTED', W / 2, 384, 12, '#94a3b8');
      let px = W / 2 - (Math.min(owned.length, 12) * 22) / 2;
      for (const id of owned.slice(0, 12)) {
        const perk = PERK_BY_ID[id];
        if (!perk) continue;
        ctx.save();
        ctx.fillStyle = RARITY_COLOR[perk.rarity];
        ctx.beginPath(); ctx.arc(px + 9, 408, 9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.font = '900 10px Arial Black, system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(perk.name.split(' ').map((w) => w[0]).join('').slice(0, 2), px + 9, 408);
        ctx.restore();
        px += 22;
      }
    }
    drawButton('again', W / 2 - 110, 448, 220, 48, '↻  PLAY AGAIN', '#22d3ee');
    drawButton('menu', W / 2 - 110, 508, 220, 40, 'MAIN MENU', '#64748b');
  }

  // ---------------------------------------------------------- interface ---
  function getRunSummary() {
    const score = S ? S.score : 0;
    const level = S ? S.level : 1;
    return {
      score,
      best: Math.max(saveBlob ? saveBlob.bestScore || 0 : 0, score),
      xpEarned: Math.round(score / 10) + level * 5,
      shardsEarned: Math.floor(score / 100) + level,
      stats: {
        level,
        perksTaken: S ? S.perksTaken : 0,
        orbsEaten: S ? S.orbsEaten : 0,
        maxCombo: S ? S.maxCombo : 0,
      },
      seed,
      durationSec: Math.round(durationSec),
    };
  }

  return {
    id: 'serpent',
    title: 'Neon Serpent',

    init(_ctx, _options) {
      ctx = _ctx;
      opts = _options || {};
      W = opts.width || 960;
      H = opts.height || 600;
      const cell = Math.floor(Math.min((W - 24) / COLS, (H - 56 - 16) / ROWS));
      arena = { x: Math.floor((W - cell * COLS) / 2), y: 56 + Math.floor((H - 56 - cell * ROWS) / 2), cell, w: cell * COLS, h: cell * ROWS };
      reducedMotion = !!(opts.save && opts.save.settings && opts.save.settings.reducedMotion);
      particles = createParticles(ctx, { reducedMotion });
      shake = createShake({ enabled: !reducedMotion && !(opts.save && opts.save.settings && opts.save.settings.shake === false) });
      seed = opts.seed !== undefined && opts.seed !== null ? String(opts.seed) : 'serpent-1';
      rng = opts.rng || makeRng(hashSeed(seed));
      difficulty = DIFF[opts.difficulty] ? opts.difficulty : 'normal';
      diffCfg = DIFF[difficulty];
      const games = (opts.save && opts.save.games) || {};
      saveBlob = games.serpent && typeof games.serpent === 'object' ? games.serpent : defaultBlob();
      if (!Array.isArray(saveBlob.skinsUnlocked) || !saveBlob.skinsUnlocked.length) saveBlob.skinsUnlocked = ['default'];
      if (typeof saveBlob.bestScore !== 'number') saveBlob.bestScore = 0;
      if (typeof saveBlob.bestLevel !== 'number') saveBlob.bestLevel = 0;
      if (opts.save) { opts.save.games = games; opts.save.games.serpent = saveBlob; }
      skinId = SKINS[saveBlob.skin] ? saveBlob.skin : 'default';
      // Fresh title-run state so the title screen has an arena to draw over.
      S = freshRunState(1);
      for (const spot of generateLevel(seed, 1).foodSpots.slice(0, 3)) spawnFood(spot);
      refillFood();
      screen = 'title';
      _listeners = [];
      _clicks = [];
      _destroyed = false;
      if (opts.canvas) {
        const onClick = (e) => {
          try {
            const r = opts.canvas.getBoundingClientRect();
            const x = (e.clientX - r.left) * (W / Math.max(1, r.width));
            const y = (e.clientY - r.top) * (H / Math.max(1, r.height));
            _clicks.push({ x, y });
          } catch (err) { /* noop */ }
        };
        opts.canvas.addEventListener('click', onClick);
        _listeners.push([opts.canvas, 'click', onClick]);
      }
      // Keep a tween handle alive (UI easing hook; satisfies the tween import
      // usage and gives the title a soft intro scale via titlePulse).
      const intro = { v: 0 };
      tween(intro, 'v', 1, 0.6, 'outBack');
      void intro;
    },

    update(dt) {
      if (_destroyed) return;
      dt = Math.min(dt || 1 / 60, 0.1);
      time += dt;
      titlePulse += dt;
      if (particles) particles.update(dt);
      if (shake) shake.update(dt);
      if (banner) { banner.t += dt; if (banner.t >= banner.dur) banner = null; }
      processClicks();
      const input = opts.input;
      // Global pause toggle.
      if (input && (input.actionPressed('pause') || input.pressed('Escape') || input.pressed('KeyP'))) {
        if (screen === 'playing' || screen === 'draft' || screen === 'countdown') pauseGame();
        else if (screen === 'paused') resumeGame();
        else if (screen === 'howto') screen = 'title';
      }
      if (screen === 'title') {
        if (input && (input.actionPressed('confirm') || input.pressed('Enter') || input.pressed('Space'))) { sfx('uiClick'); startRun(); }
        else if (input && input.pressed('KeyH')) { sfx('uiClick'); screen = 'howto'; }
        else if (input && (input.pressed('ArrowLeft') || input.pressed('KeyA'))) cycleSkin(-1);
        else if (input && (input.pressed('ArrowRight') || input.pressed('KeyD'))) cycleSkin(1);
      } else if (screen === 'howto') {
        if (input && (input.actionPressed('confirm') || input.pressed('Enter') || input.pressed('Space'))) { sfx('uiBack'); screen = 'title'; }
      } else if (screen === 'countdown') {
        countdownT -= dt;
        // Pre-steer: the player can choose the opening direction during
        // the countdown; it applies on the first step of play.
        if (input) {
          const ax = input.axisX(), ay = input.axisY();
          if (Math.abs(ax) > Math.abs(ay) && Math.abs(ax) > 0.35) S.queuedDir = { x: Math.sign(ax), y: 0 };
          else if (Math.abs(ay) > 0.35) S.queuedDir = { x: 0, y: Math.sign(ay) };
          if (input.actionPressed('confirm') || input.pressed('Enter') || input.pressed('Space')) countdownT = 0;
        }
        if (countdownT <= 0) {
          screen = 'playing';
          banner = { text: 'GO!', sub: 'Level 1 — reach ' + S.target + ' points', t: 0, dur: 0.9 };
          sfx('go');
        }
      } else if (screen === 'playing') {
        updatePlaying(dt);
      } else if (screen === 'draft') {
        if (input && input.pressed('Digit1')) pickPerk(0);
        else if (input && input.pressed('Digit2')) pickPerk(1);
        else if (input && input.pressed('Digit3')) pickPerk(2);
        else if (input && (input.pressed('ArrowLeft') || input.pressed('KeyA'))) { draftIndex = (draftIndex + 2) % 3; sfx('uiClick'); }
        else if (input && (input.pressed('ArrowRight') || input.pressed('KeyD'))) { draftIndex = (draftIndex + 1) % 3; sfx('uiClick'); }
        else if (input && (input.actionPressed('confirm') || input.pressed('Enter') || input.pressed('Space'))) pickPerk(draftIndex);
      } else if (screen === 'paused') {
        if (input && (input.actionPressed('confirm') || input.pressed('Enter'))) resumeGame();
        else if (input && input.pressed('KeyQ')) toTitle();
      } else if (screen === 'gameover') {
        if (input && (input.actionPressed('confirm') || input.pressed('Enter') || input.pressed('KeyR') || input.pressed('Space'))) { sfx('uiClick'); startRun(); }
        else if (input && input.pressed('Escape')) toTitle();
      }
    },

    render() {
      if (!ctx || _destroyed) return;
      ctx.save();
      ctx.clearRect(0, 0, W, H);
      if (shake) shake.apply(ctx);
      ui = {};
      if (screen === 'title') drawTitle();
      else if (screen === 'howto') drawHowto();
      else if (screen === 'countdown') drawCountdown();
      else if (screen === 'draft') drawDraft();
      else if (screen === 'paused') drawPaused();
      else if (screen === 'gameover') drawGameOver();
      else {
        drawArena();
        drawWalls();
        drawPortals();
        drawFood();
        drawDecoys();
        drawBoss();
        drawSnake();
        drawDarkness();
        drawHUD();
        drawBanner();
      }
      // Hit flash.
      if (flash > 0 && !reducedMotion) {
        ctx.fillStyle = 'rgba(248,113,113,' + Math.min(0.35, flash) + ')';
        ctx.fillRect(0, 0, W, H);
      }
      if (particles) particles.render();
      // Touch stick (drawn last, on top).
      if (opts.input && opts.input.stick && opts.input.stick().active) {
        opts.input.drawStick(ctx, 90, H - 90, 48);
      }
      ctx.restore();
    },

    pause() {
      if (screen === 'playing' || screen === 'draft' || screen === 'countdown') {
        screenBeforePause = screen;
        screen = 'paused';
        duck(0.3);
      }
    },
    resume() {
      if (screen === 'paused') { screen = screenBeforePause; duck(1); }
    },

    destroy() {
      _destroyed = true;
      musicStop();
      if (particles) particles.clear();
      for (const [el, type, fn] of _listeners) {
        try { el.removeEventListener(type, fn); } catch (e) { /* noop */ }
      }
      _listeners = [];
      _clicks = [];
      ctx = null;
    },

    getRunSummary,
  };
}
