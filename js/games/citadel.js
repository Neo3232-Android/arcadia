// citadel.js — Citadel Siege (Game 6, ARCADIA)
// Tower defense: 3 maps, 8 tower types x 2 upgrade paths + capstone,
// enemy resistances, flyers, healers, bosses, a hero with 2 active
// abilities, wave previews, 1x/2x/3x speed, Campaign (10 waves/map) +
// Endless, and a relic tech tree. Canvas-drawn, seeded waves.
import { makeRng, hashSeed } from '../engine/rng.js';
import { createParticles, createShake, tween, easings } from '../engine/particles.js';

export const GAME_ID = 'citadel';

// ---------------------------------------------------------------------------
// Static data
// ---------------------------------------------------------------------------
export const MAPS = [
  {
    id: 1, name: 'Greenwood Pass', desc: 'Winding road through forest.',
    theme: { ground: '#1d3a24', ground2: '#22492c', path: '#8a6b45', pathEdge: '#6b5233', keep: '#fbbf24' },
    routes: [[[-1, 2], [17, 2], [17, 5], [6, 5], [6, 8], [24, 8]]],
    keep: [23, 8],
  },
  {
    id: 2, name: 'Twin Forks', desc: 'Two forks — enemies take both.',
    theme: { ground: '#26324a', ground2: '#2d3c58', path: '#7d6a4d', pathEdge: '#5f5138', keep: '#22d3ee' },
    routes: [
      [[-1, 5], [8, 5], [8, 2], [20, 2], [20, 5], [24, 5]],
      [[-1, 5], [8, 5], [8, 8], [20, 8], [20, 5], [24, 5]],
    ],
    keep: [23, 5],
  },
  {
    id: 3, name: 'The Spiral', desc: 'A spiral road to the citadel.',
    theme: { ground: '#3a2430', ground2: '#462c3a', path: '#8a7a55', pathEdge: '#6b5e40', keep: '#f472b6' },
    routes: [[[-1, 1], [22, 1], [22, 9], [2, 9], [2, 3], [20, 3], [20, 7], [4, 7], [4, 5], [19, 5]]],
    keep: [19, 5],
  },
];

// Damage types: 'phys' | 'energy'. armored resists phys, shielded resists energy.
export const ENEMY_TYPES = {
  grunt:    { name: 'Grunt',    hp: 30,   speed: 55, reward: 6,   lives: 1, color: '#a3e635', r: 11, dmg: 'phys' },
  runner:   { name: 'Runner',   hp: 18,   speed: 98, reward: 7,   lives: 1, color: '#fbbf24', r: 9,  dmg: 'phys' },
  armored:  { name: 'Armored',  hp: 75,   speed: 40, reward: 10,  lives: 1, color: '#94a3b8', r: 12, dmg: 'phys', physResist: 0.5 },
  flyer:    { name: 'Flyer',    hp: 26,   speed: 72, reward: 8,   lives: 1, color: '#e0e7ff', r: 10, dmg: 'phys', flying: true },
  shielded: { name: 'Shielded', hp: 48,   speed: 50, reward: 10,  lives: 1, color: '#22d3ee', r: 11, dmg: 'energy', energyResist: 0.5 },
  healer:   { name: 'Healer',   hp: 38,   speed: 50, reward: 12,  lives: 1, color: '#4ade80', r: 11, dmg: 'energy', heals: true },
  splitter: { name: 'Splitter', hp: 42,   speed: 56, reward: 9,   lives: 1, color: '#f472b6', r: 12, dmg: 'phys', splits: true },
  boss:     { name: 'Warlord',  hp: 1250, speed: 27, reward: 150, lives: 5, color: '#ef4444', r: 20, dmg: 'phys', boss: true, dmgTakenMul: 0.85 },
};

export const TOWER_DEFS = {
  arrow: {
    name: 'Arrow Spire', short: 'Arrow', cost: 50, range: 110, dmg: 8, rate: 2.0,
    dtype: 'phys', color: '#fbbf24', targets: 1,
    desc: 'Fast, cheap arrows. Reliable all-rounder.',
    paths: [
      { key: 'rapid', name: 'Rapid', desc: '+22% attack speed per tier', mods: { rateMul: 0.22 } },
      { key: 'piercing', name: 'Piercing', desc: '+1 target per tier', mods: { targets: 1 } },
    ],
    capstone: { name: 'Storm of Arrows', desc: '+50% speed, +2 targets', mods: { rateMul: 0.5, targets: 2 } },
  },
  cannon: {
    name: 'Cannon', short: 'Cannon', cost: 100, range: 95, dmg: 22, rate: 0.7,
    dtype: 'phys', color: '#f97316', splash: 45,
    desc: 'Splash damage shells. Great vs groups.',
    paths: [
      { key: 'shells', name: 'Big Shells', desc: '+25% dmg, +8 splash per tier', mods: { dmgMul: 0.25, splashAdd: 8 } },
      { key: 'cluster', name: 'Cluster', desc: '+20 splash, +5% speed per tier', mods: { splashAdd: 20, rateMul: 0.05 } },
    ],
    capstone: { name: 'Doom Cannon', desc: '+60% dmg, +30 splash', mods: { dmgMul: 0.6, splashAdd: 30 } },
  },
  frost: {
    name: 'Frost Shrine', short: 'Frost', cost: 80, range: 100, dmg: 4, rate: 1.0,
    dtype: 'energy', color: '#7dd3fc', slowFactor: 0.6, slowDur: 1.2,
    desc: 'Chills enemies, slowing them by 40%.',
    paths: [
      { key: 'freeze', name: 'Deep Freeze', desc: 'Stronger, longer slow per tier', mods: { slowAdd: 0.12, slowDurAdd: 0.4 } },
      { key: 'shatter', name: 'Shatter', desc: '+50% dmg, +10 shatter dmg vs slowed', mods: { dmgMul: 0.5, shatterDmg: 10 } },
    ],
    capstone: { name: 'Absolute Zero', desc: 'Slow 75%, +1s duration, +100% dmg', mods: { slowAdd: 0.35, slowDurAdd: 1, dmgMul: 1 } },
  },
  spark: {
    name: 'Spark Coil', short: 'Spark', cost: 120, range: 120, dmg: 14, rate: 0.8,
    dtype: 'energy', color: '#a78bfa', chain: 3, antiAir: true,
    desc: 'Chain lightning. Hits flyers. Arcs to 3 targets.',
    paths: [
      { key: 'arc', name: 'Long Arc', desc: '+18 range, +1 chain per tier', mods: { rangeAdd: 18, chainAdd: 1 } },
      { key: 'overload', name: 'Overload', desc: '+25% damage per tier', mods: { dmgMul: 0.25 } },
    ],
    capstone: { name: 'Tempest Coil', desc: '+3 chain, +40% damage', mods: { chainAdd: 3, dmgMul: 0.4 } },
  },
  sniper: {
    name: 'Sniper Post', short: 'Sniper', cost: 150, range: 220, dmg: 55, rate: 0.45,
    dtype: 'phys', color: '#e2e8f0', antiAir: true, crit: 0.1, critMul: 2,
    desc: 'Huge range, huge damage. Hits flyers. 10% crit.',
    paths: [
      { key: 'deadeye', name: 'Deadeye', desc: '+12% crit, +0.5x crit dmg per tier', mods: { critAdd: 0.12, critMulAdd: 0.5 } },
      { key: 'bolt', name: 'Rapid Bolt', desc: '+25% attack speed per tier', mods: { rateMul: 0.25 } },
    ],
    capstone: { name: 'One Shot', desc: '+80% dmg, +30% crit', mods: { dmgMul: 0.8, critAdd: 0.3 } },
  },
  mortar: {
    name: 'Mortar', short: 'Mortar', cost: 140, range: 200, dmg: 30, rate: 0.5,
    dtype: 'phys', color: '#fb7185', splash: 60, minRange: 70,
    desc: 'Long-range splash. Cannot hit close enemies.',
    paths: [
      { key: 'napalm', name: 'Napalm', desc: 'Burns: +8 dps for 2s per tier', mods: { burnDps: 8, burnDur: 2 } },
      { key: 'barrage', name: 'Barrage', desc: '+20% speed, +10 splash per tier', mods: { rateMul: 0.2, splashAdd: 10 } },
    ],
    capstone: { name: 'Hellfire', desc: '+50% dmg, +20 burn dps', mods: { dmgMul: 0.5, burnDps: 20 } },
  },
  golem: {
    name: 'Guardian Golem', short: 'Golem', cost: 90, range: 55, dmg: 18, rate: 0.8,
    dtype: 'phys', color: '#a8a29e', hp: 300, blocks: true,
    desc: 'Stands on the road and blocks enemies, fighting in melee.',
    paths: [
      { key: 'bulwark', name: 'Bulwark', desc: '+60% max HP per tier', mods: { hpMul: 0.6 } },
      { key: 'thorns', name: 'Thorns', desc: 'Reflects 25% of damage taken per tier', mods: { reflect: 0.25 } },
    ],
    capstone: { name: 'Titan', desc: '+150% HP, +50% damage', mods: { hpMul: 1.5, dmgMul: 0.5 } },
  },
  beacon: {
    name: 'Beacon', short: 'Beacon', cost: 110, range: 110, dmg: 0, rate: 0,
    dtype: 'energy', color: '#facc15', buff: true, buffDmg: 0.15, buffRate: 0,
    desc: 'Buffs nearby towers: +15% damage.',
    paths: [
      { key: 'amplify', name: 'Amplify', desc: '+8% damage buff per tier', mods: { buffDmg: 0.08 } },
      { key: 'haste', name: 'Haste', desc: '+8% attack-speed buff per tier', mods: { buffRate: 0.08 } },
    ],
    capstone: { name: 'Overcharge', desc: '+15% damage and speed buff', mods: { buffDmg: 0.15, buffRate: 0.15 } },
  },
};
export const TOWER_ORDER = ['arrow', 'cannon', 'frost', 'spark', 'sniper', 'mortar', 'golem', 'beacon'];

export const TECH_NODES = [
  { id: 'coffers1', name: 'Warm Coffers', desc: '+60 starting gold', cost: 1, mods: { startGold: 60 } },
  { id: 'coffers2', name: 'Deep Coffers', desc: '+120 starting gold', cost: 3, mods: { startGold: 120 }, req: 'coffers1' },
  { id: 'walls', name: 'Reinforced Walls', desc: '+4 lives', cost: 2, mods: { lives: 4 } },
  { id: 'steel', name: 'Sharpened Steel', desc: 'All towers +5% damage', cost: 2, mods: { dmgMul: 0.05 } },
  { id: 'smiths', name: 'Master Smiths', desc: 'Upgrades cost 10% less', cost: 3, mods: { upgradeMul: 0.9 } },
  { id: 'sight', name: 'Long Sight', desc: 'All towers +6% range', cost: 2, mods: { rangeMul: 0.06 } },
  { id: 'chest', name: 'War Chest', desc: '+10% gold from kills', cost: 2, mods: { goldMul: 0.1 } },
  { id: 'training', name: 'Hero Training', desc: 'Hero cooldowns -10%', cost: 2, mods: { heroCdMul: 0.9 } },
  { id: 'vigor', name: 'Hero Vigor', desc: 'Hero +20% damage', cost: 2, mods: { heroDmgMul: 0.2 } },
  { id: 'golden', name: 'Golden Age', desc: '+50% wave-clear bonus gold', cost: 3, mods: { waveBonusMul: 0.5 } },
];

export const DIFFICULTY = {
  easy: { lives: 25, startGold: 220, hpMul: 0.85, goldMul: 1.1, label: 'Easy' },
  normal: { lives: 20, startGold: 180, hpMul: 1.0, goldMul: 1.0, label: 'Normal' },
  hard: { lives: 15, startGold: 150, hpMul: 1.2, goldMul: 0.9, label: 'Hard' },
};

// ---------------------------------------------------------------------------
// Pure helpers (also used by tests / balance sims)
// ---------------------------------------------------------------------------
function applyMods(base, mods, tiers) {
  // mods: per-tier additive/multiplicative deltas; tiers = how many applied.
  const s = { ...base };
  for (let i = 0; i < tiers; i++) {
    if (mods.rateMul) s.rate = (s.rate || 0) * (1 + mods.rateMul);
    if (mods.dmgMul) s.dmg = (s.dmg || 0) * (1 + mods.dmgMul);
    if (mods.rangeAdd) s.range = (s.range || 0) + mods.rangeAdd;
    if (mods.targets) s.targets = (s.targets || 1) + mods.targets;
    if (mods.chainAdd) s.chain = (s.chain || 0) + mods.chainAdd;
    if (mods.splashAdd) s.splash = (s.splash || 0) + mods.splashAdd;
    if (mods.slowAdd) s.slowFactor = Math.max(0.15, (s.slowFactor ?? 0.6) - mods.slowAdd);
    if (mods.slowDurAdd) s.slowDur = (s.slowDur || 0) + mods.slowDurAdd;
    if (mods.shatterDmg) s.shatterDmg = (s.shatterDmg || 0) + mods.shatterDmg;
    if (mods.critAdd) s.crit = (s.crit || 0) + mods.critAdd;
    if (mods.critMulAdd) s.critMul = (s.critMul || 2) + mods.critMulAdd;
    if (mods.burnDps) s.burnDps = (s.burnDps || 0) + mods.burnDps;
    if (mods.burnDur) s.burnDur = Math.max(s.burnDur || 0, mods.burnDur);
    if (mods.hpMul) s.hp = (s.hp || 0) * (1 + mods.hpMul);
    if (mods.reflect) s.reflect = (s.reflect || 0) + mods.reflect;
    if (mods.buffDmg) s.buffDmg = (s.buffDmg || 0) + mods.buffDmg;
    if (mods.buffRate) s.buffRate = (s.buffRate || 0) + mods.buffRate;
  }
  return s;
}

// Full effective stats for a placed tower instance.
// t: { type, level=1, pathA=0, pathB=0, capstone=false }
export function computeTowerStats(t) {
  const def = TOWER_DEFS[t.type];
  if (!def) return null;
  const level = Math.max(1, t.level || 1);
  let s = {
    type: t.type, name: def.name, dtype: def.dtype, color: def.color,
    cost: def.cost, range: def.range, dmg: def.dmg, rate: def.rate,
    targets: def.targets || 1, chain: def.chain || 0, splash: def.splash || 0,
    minRange: def.minRange || 0, slowFactor: def.slowFactor ?? 1, slowDur: def.slowDur || 0,
    shatterDmg: 0, crit: def.crit || 0, critMul: def.critMul || 2,
    burnDps: 0, burnDur: 0, hp: def.hp || 0, reflect: 0,
    antiAir: !!def.antiAir, buff: !!def.buff, buffDmg: def.buffDmg || 0, buffRate: def.buffRate || 0,
    blocks: !!def.blocks,
  };
  s.dmg *= 1 + 0.18 * (level - 1);
  s.range += 4 * (level - 1);
  s.rate *= 1 + 0.06 * (level - 1);
  if (def.hp) s.hp *= 1 + 0.25 * (level - 1);
  s = applyMods(s, def.paths[0].mods, t.pathA || 0);
  s = applyMods(s, def.paths[1].mods, t.pathB || 0);
  if (t.capstone) s = applyMods(s, def.capstone.mods, 1);
  s.dmg = Math.round(s.dmg * 10) / 10;
  s.range = Math.round(s.range);
  return s;
}

export function upgradeCost(t, kind) {
  const def = TOWER_DEFS[t.type];
  if (!def) return Infinity;
  if (kind === 'level') return Math.round(def.cost * 0.8 * (t.level || 1));
  if (kind === 'pathA') return Math.round(def.cost * 0.6 * ((t.pathA || 0) + 1));
  if (kind === 'pathB') return Math.round(def.cost * 0.6 * ((t.pathB || 0) + 1));
  if (kind === 'capstone') return Math.round(def.cost * 2.5);
  return Infinity;
}

// Damage after resistances. dtype 'phys'/'energy'; enemy is an ENEMY_TYPES entry or live enemy.
export function damageAfterResist(dmg, dtype, enemyType) {
  const e = ENEMY_TYPES[enemyType] || {};
  let m = 1;
  if (dtype === 'phys' && e.physResist) m *= 1 - e.physResist;
  if (dtype === 'energy' && e.energyResist) m *= 1 - e.energyResist;
  if (e.dmgTakenMul) m *= e.dmgTakenMul;
  return dmg * m;
}

// Deterministic wave composition. Same (seed, mapId, count) -> same waves.
export function buildWaves(seed, mapId, count = 10) {
  const rng = makeRng(hashSeed(String(seed) + ':citadel:' + mapId));
  const unlock = { grunt: 1, runner: 2, armored: 3, flyer: 4, shielded: 5, healer: 6, splitter: 7 };
  const weights = { grunt: 10, runner: 7, armored: 5, flyer: 5, shielded: 5, healer: 2, splitter: 4 };
  const waves = [];
  for (let n = 1; n <= count; n++) {
    const isBoss = n % 10 === 0;
    const hpMul = 1 + (n - 1) * 0.32 + (mapId - 1) * 0.12;
    const available = Object.keys(unlock).filter((k) => unlock[k] <= n);
    const total = 5 + n * 2 + rng.int(0, 3);
    const counts = {};
    for (let i = 0; i < total; i++) {
      const bag = [];
      for (const k of available) bag.push([k, weights[k]]);
      const pick = rng.weighted(bag);
      counts[pick] = (counts[pick] || 0) + 1;
    }
    const interval = Math.max(0.35, 0.95 - n * 0.03);
    const groups = available
      .filter((k) => counts[k])
      .map((k) => {
        const base = ENEMY_TYPES[k];
        return {
          type: k,
          count: counts[k],
          hp: Math.round(base.hp * hpMul * rng.range(0.95, 1.05)),
          speed: Math.round(base.speed * rng.range(0.95, 1.05)),
          interval: Math.round(interval * 100) / 100,
        };
      });
    if (isBoss) {
      const bossHp = Math.round(ENEMY_TYPES.boss.hp * (1 + (n - 1) * 0.32 + (mapId - 1) * 0.12));
      groups.push({ type: 'boss', count: 1, hp: bossHp, speed: ENEMY_TYPES.boss.speed, interval: 0 });
    }
    waves.push({ n, boss: isBoss, enemies: groups });
  }
  return waves;
}

// Headless deterministic combat sim using the same stats as the live game.
// towers: [{ type, level?, pathA?, pathB?, capstone?, pathPos? }] — pathPos is
//   distance-along-path (0..1200, default 600) the tower sits at.
// wave: one entry from buildWaves().
// Returns { cleared, leaked, remainingHp }.
export function simulateWave(towers, wave) {
  const L = 1200;
  const stats = (towers || []).map((t) => {
    const s = computeTowerStats(t) || { type: t.type, range: t.range || 100, dmg: t.dmg || 0, rate: t.rate || 1, targets: 1, chain: 0, splash: 0, dtype: t.dtype || 'phys', antiAir: !!t.antiAir, slowFactor: 1, slowDur: 0, crit: 0, critMul: 2, buff: false, burnDps: 0 };
    return { ...s, pathPos: t.pathPos ?? t.x ?? 600, cd: 0, buffDmg: 0, buffRate: 0 };
  });
  // Beacon buffs (static, computed once).
  for (const b of stats) {
    if (!b.buff) continue;
    for (const o of stats) {
      if (o === b || o.buff) continue;
      if (Math.abs(o.pathPos - b.pathPos) <= b.range + 60) {
        o.buffDmg += b.buffDmg || 0;
        o.buffRate += b.buffRate || 0;
      }
    }
  }
  const queue = [];
  let tSpawn = 0;
  for (const g of wave.enemies || []) {
    for (let i = 0; i < g.count; i++) {
      queue.push({ type: g.type, hp: g.hp, speed: g.speed, at: tSpawn + i * (g.interval || 0.8) });
      tSpawn += 0; // groups spawn interleaved from t=0 (matches live game)
    }
  }
  queue.sort((a, b) => a.at - b.at);
  const live = [];
  let qi = 0, leaked = 0, time = 0;
  const dt = 1 / 60;
  const rng = makeRng(12345); // deterministic crits
  function spawn(q) {
    const base = ENEMY_TYPES[q.type];
    live.push({ type: q.type, hp: q.hp, maxHp: q.hp, speed: q.speed, s: 0, slowUntil: -1, slowFactor: 1, burnUntil: -1, burnDps: 0, healCd: 0, dead: false, leaked: false, flying: !!base.flying });
  }
  function hitEnemy(e, dmg, dtype) {
    if (e.dead || e.leaked) return;
    e.hp -= damageAfterResist(dmg, dtype, e.type);
    if (e.hp <= 0) {
      e.dead = true;
      if (ENEMY_TYPES[e.type].splits) {
        for (let i = 0; i < 2; i++) live.push({ type: 'grunt', hp: 15, maxHp: 15, speed: 60, s: e.s, slowUntil: -1, slowFactor: 1, burnUntil: -1, burnDps: 0, healCd: 0, dead: false, leaked: false, flying: false });
      }
    }
  }
  while (time < 600) {
    while (qi < queue.length && queue[qi].at <= time) spawn(queue[qi++]);
    if (qi >= queue.length && live.every((e) => e.dead || e.leaked)) break;
    // Towers fire.
    for (const tw of stats) {
      if (!tw.rate || tw.rate <= 0) continue;
      tw.cd -= dt;
      if (tw.cd > 0) continue;
      const inRange = live.filter((e) => !e.dead && !e.leaked
        && Math.abs(e.s - tw.pathPos) <= tw.range
        && Math.abs(e.s - tw.pathPos) >= (tw.minRange || 0)
        && (tw.antiAir || !e.flying));
      if (!inRange.length) continue;
      inRange.sort((a, b) => b.s - a.s);
      const rateMul = 1 + (tw.buffRate || 0);
      tw.cd = 1 / (tw.rate * rateMul);
      const dmgMul = 1 + (tw.buffDmg || 0);
      if (tw.chain > 0) {
        const hits = inRange.slice(0, tw.chain);
        for (const e of hits) hitEnemy(e, tw.dmg * dmgMul, tw.dtype);
      } else if (tw.splash > 0) {
        const tgt = inRange[0];
        for (const e of live) {
          if (!e.dead && !e.leaked && Math.abs(e.s - tgt.s) <= tw.splash) hitEnemy(e, tw.dmg * dmgMul, tw.dtype);
        }
      } else {
        const hits = inRange.slice(0, tw.targets || 1);
        for (const e of hits) {
          let d = tw.dmg * dmgMul;
          if (tw.crit && rng.chance(tw.crit)) d *= tw.critMul || 2;
          hitEnemy(e, d, tw.dtype);
          if (tw.slowDur) { e.slowUntil = time + tw.slowDur; e.slowFactor = tw.slowFactor; }
          if (tw.burnDps) { e.burnUntil = time + (tw.burnDur || 2); e.burnDps = tw.burnDps; }
        }
      }
    }
    // Enemies move / burn / heal.
    for (const e of live) {
      if (e.dead || e.leaked) continue;
      if (e.burnUntil > time) e.hp -= e.burnDps * dt;
      if (e.hp <= 0) { e.dead = true; continue; }
      const slow = time < e.slowUntil ? e.slowFactor : 1;
      e.s += e.speed * slow * dt;
      if (ENEMY_TYPES[e.type].heals) {
        e.healCd -= dt;
        if (e.healCd <= 0) {
          e.healCd = 2;
          for (const o of live) {
            if (!o.dead && !o.leaked && o !== e && Math.abs(o.s - e.s) <= 90) o.hp = Math.min(o.maxHp, o.hp + 8);
          }
        }
      }
      if (e.s >= L) { e.leaked = true; leaked += ENEMY_TYPES[e.type].lives || 1; }
    }
    time += dt;
  }
  const remainingHp = live.reduce((a, e) => a + (e.dead || e.leaked ? 0 : Math.max(0, Math.round(e.hp))), 0);
  return { cleared: leaked === 0 && remainingHp === 0 && qi >= queue.length, leaked, remainingHp };
}

// ---------------------------------------------------------------------------
// Layout helpers (pure geometry, shared by update/render/click)
// ---------------------------------------------------------------------------
const TILE = 40, GRID_OX = 0, GRID_OY = 48, COLS = 24, ROWS = 11;
function tileCenter(c, r) { return { x: GRID_OX + (c + 0.5) * TILE, y: GRID_OY + (r + 0.5) * TILE }; }
function routePoints(route) {
  return route.map(([c, r]) => tileCenter(c, r));
}
function pathLength(route) {
  const pts = routePoints(route);
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return L;
}
function routeTiles(route) {
  const set = new Set();
  for (let i = 1; i < route.length; i++) {
    const [c0, r0] = route[i - 1];
    const [c1, r1] = route[i];
    const dc = Math.sign(c1 - c0), dr = Math.sign(r1 - r0);
    let c = c0, r = r0;
    set.add(c + ',' + r);
    while (c !== c1 || r !== r1) { c += dc; r += dr; set.add(c + ',' + r); }
  }
  return set;
}
function pointInRect(x, y, r) { return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------
export default function createGame() {
  const G = {
    id: 'citadel',
    title: 'Citadel Siege',
    // --- injected ---
    ctx: null, canvas: null, W: 960, H: 600, dpr: 1,
    save: null, blob: null, audio: null, input: null, rng: null,
    seed: 1, difficulty: 'normal', cb: {},
    // --- fx ---
    fx: null, shake: null, tweens: [],
    // --- state ---
    screen: 'title', // title | tech | howto | playing | victory | gameover
    paused: false, over: false,
    mapId: 1, mode: 'campaign', // campaign | endless
    waves: [], waveIndex: 0, totalWaves: 10,
    gold: 0, lives: 20, kills: 0, leakedCount: 0, wavesCleared: 0,
    score: 0, speed: 1, phase: 'build', // build | wave | intermission
    enemies: [], towers: [], projectiles: [], bolts: [], spawnQueue: [],
    spawnTimer: 0, interTimer: 0, elapsed: 0, time: 0,
    selectedType: null, placing: null, selectedTower: null, hoverTile: null,
    hero: null, meteorTarget: false,
    techMods: {}, runEnded: false, xpEarned: 0, shardsEarned: 0,
    musicId: null, bossWarned: false, flash: 0,
    ui: {}, listeners: [], _destroyed: false,
    toastCd: 0,

    // ------------------------------------------------------------- init
    init(ctx, options) {
      this.ctx = ctx;
      this.canvas = options.canvas || null;
      this.W = options.width || 960;
      this.H = options.height || 600;
      this.dpr = options.dpr || 1;
      this.save = options.save || { settings: {}, meta: {}, games: {} };
      if (!this.save.games) this.save.games = {};
      if (!this.save.games.citadel) this.save.games.citadel = { relics: 0, tech: {}, best: {} };
      this.blob = this.save.games.citadel;
      if (this.blob.relics == null) this.blob.relics = 0;
      if (!this.blob.tech) this.blob.tech = {};
      if (!this.blob.best) this.blob.best = {};
      this.audio = options.audio || null;
      this.input = options.input || null;
      this.rng = options.rng || makeRng(options.seed || 1);
      this.seed = options.seed ?? 1;
      this.difficulty = options.difficulty || 'normal';
      this.cb = options.callbacks || {};
      const reduced = !!(this.save.settings && this.save.settings.reducedMotion);
      this.fx = createParticles(ctx, { reducedMotion: reduced });
      this.shake = createShake({ enabled: !reduced && !(this.save.settings && this.save.settings.shake === false) });
      this.screen = 'title';
      this.mapId = 1;
      this.mode = 'campaign';
      this.techMods = this.techEffects();
      this.refreshUI();
      this._addMouse();
    },

    // ------------------------------------------------------------- helpers
    sfx(name, opts) {
      try { if (this.audio && this.audio.sfx) this.audio.sfx(name, opts); } catch (e) { /* stubbed audio */ }
    },
    musicStart(id) {
      try {
        if (this.audio && this.audio.music && this.audio.music.start) this.audio.music.start(id);
        this.musicId = id;
      } catch (e) { /* ignore */ }
    },
    musicCross(id) {
      try {
        if (this.audio && this.audio.music && this.audio.music.crossfade) this.audio.music.crossfade(id);
        else this.musicStart(id);
        this.musicId = id;
      } catch (e) { /* ignore */ }
    },
    musicStop() {
      try { if (this.audio && this.audio.music && this.audio.music.stop) this.audio.music.stop(); } catch (e) { /* ignore */ }
      this.musicId = null;
    },
    toast(msg) {
      if (this.cb.onToast) { try { this.cb.onToast(msg); } catch (e) { /* ignore */ } }
    },
    emit(evt, payload) {
      if (this.cb.onEvent) { try { this.cb.onEvent(evt, payload); } catch (e) { /* ignore */ } }
    },
    techEffects() {
      const mods = { startGold: 0, lives: 0, dmgMul: 0, upgradeMul: 1, rangeMul: 0, goldMul: 0, heroCdMul: 1, heroDmgMul: 0, waveBonusMul: 0 };
      for (const node of TECH_NODES) {
        if (this.blob.tech && this.blob.tech[node.id]) {
          for (const k of Object.keys(node.mods)) {
            if (k === 'upgradeMul' || k === 'heroCdMul') mods[k] *= node.mods[k];
            else mods[k] += node.mods[k];
          }
        }
      }
      return mods;
    },

    map() { return MAPS[this.mapId - 1]; },
    pathTiles() {
      const set = new Set();
      for (const r of this.map().routes) for (const k of routeTiles(r)) set.add(k);
      return set;
    },
    keepPos() { const [c, r] = this.map().keep; return tileCenter(c, r); },

    // ------------------------------------------------------------- run setup
    startRun() {
      const diff = DIFFICULTY[this.difficulty] || DIFFICULTY.normal;
      this.techMods = this.techEffects();
      this.totalWaves = this.mode === 'endless' ? 999 : 10;
      this.waves = buildWaves(this.seed, this.mapId, this.mode === 'endless' ? 200 : 10);
      this.waveIndex = 0;
      this.gold = diff.startGold + this.techMods.startGold;
      this.lives = diff.lives + this.techMods.lives;
      this.kills = 0; this.leakedCount = 0; this.wavesCleared = 0;
      this.score = 0; this.speed = 1; this.phase = 'build';
      this.enemies = []; this.towers = []; this.projectiles = []; this.bolts = [];
      this.spawnQueue = []; this.elapsed = 0; this.time = 0;
      this.selectedType = null; this.placing = null; this.selectedTower = null;
      this.runEnded = false; this.xpEarned = 0; this.shardsEarned = 0;
      this.bossWarned = false; this.over = false; this.paused = false;
      const kp = this.keepPos();
      this.hero = {
        x: kp.x - 70, y: kp.y, hp: 220, maxHp: 220, level: 1, xp: 0,
        dmg: 22, range: 95, rate: 1.1, cd: 0, speed: 130,
        tx: null, ty: null, moving: false,
        meteorCd: 0, meteorMax: 25 * this.techMods.heroCdMul,
        rallyCd: 0, rallyMax: 30 * this.techMods.heroCdMul,
        rallyUntil: 0, rallyX: 0, rallyY: 0,
      };
      this.screen = 'playing';
      this.musicStart('citadel');
      this.sfx('go');
      this.toast(this.map().name + ' — ' + (this.mode === 'endless' ? 'Endless Siege' : 'Campaign') + '. Build, then start Wave 1!');
      this.refreshUI();
    },

    wavePreview(n) {
      // n is 1-based wave number; returns { groups, boss, total } or null.
      const w = this.waves[n - 1];
      if (!w) return null;
      let total = 0;
      for (const g of w.enemies) total += g.count;
      return { groups: w.enemies, boss: w.boss, total };
    },

    startWave() {
      if (this.phase !== 'build' || this.screen !== 'playing') return;
      const n = this.waveIndex + 1;
      const wave = this.waves[this.waveIndex];
      if (!wave) { this.winCampaign(); return; }
      const diff = DIFFICULTY[this.difficulty] || DIFFICULTY.normal;
      // Build spawn queue: interleave groups, one enemy per interval tick.
      this.spawnQueue = [];
      const maxCount = Math.max(...wave.enemies.map((g) => g.count));
      for (let i = 0; i < maxCount; i++) {
        for (const g of wave.enemies) {
          if (i < g.count) {
            this.spawnQueue.push({
              type: g.type, hp: Math.round(g.hp * diff.hpMul), speed: g.speed,
              at: i * (g.interval || 0.8) + (g.type === 'boss' ? 1.5 : 0),
            });
          }
        }
      }
      this.spawnQueue.sort((a, b) => a.at - b.at);
      this.spawnTimer = 0;
      this.phase = 'wave';
      this.bossWarned = false;
      if (wave.boss) {
        this.sfx('bossWarn');
        this.toast('⚠ WARLORD APPROACHES — Wave ' + n + '!');
        this.musicCross('boss');
        try { if (this.audio && this.audio.music) this.audio.music.setIntensity(1); } catch (e) { /* ignore */ }
      } else {
        this.sfx('wave');
        try { if (this.audio && this.audio.music) this.audio.music.setIntensity(Math.min(1, 0.35 + n * 0.05)); } catch (e) { /* ignore */ }
      }
      this.refreshUI();
    },

    spawnEnemy(spec) {
      const map = this.map();
      const base = ENEMY_TYPES[spec.type];
      const routeIdx = map.routes.length > 1
        ? (this.rng ? this.rng.int(0, map.routes.length - 1) : (this.enemies.length % map.routes.length))
        : 0;
      const pts = routePoints(map.routes[routeIdx]);
      const e = {
        type: spec.type, hp: spec.hp, maxHp: spec.hp, speed: spec.speed,
        route: pts, seg: 0, x: pts[0].x, y: pts[0].y, r: base.r,
        slowUntil: -1, slowFactor: 1, burnUntil: -1, burnDps: 0,
        healCd: 1 + (this.rng ? this.rng.range(0, 1) : 0), attackCd: 0,
        blockedBy: null, flash: 0, dead: false, leaked: false,
        flying: !!base.flying, wobble: this.rng ? this.rng.range(0, Math.PI * 2) : 0,
      };
      if (e.flying) {
        const kp = this.keepPos();
        e.flyFrom = { x: pts[0].x, y: pts[0].y };
        e.flyTo = { x: kp.x, y: kp.y };
        e.flyT = 0;
        e.flyLen = Math.hypot(kp.x - pts[0].x, kp.y - pts[0].y);
      }
      this.enemies.push(e);
      return e;
    },

    killEnemy(e, awardGold = true) {
      if (e.dead) return;
      e.dead = true;
      this.kills++;
      const base = ENEMY_TYPES[e.type];
      const diff = DIFFICULTY[this.difficulty] || DIFFICULTY.normal;
      if (awardGold) {
        const g = Math.round(base.reward * diff.goldMul * (1 + this.techMods.goldMul));
        this.gold += g;
        if (this.fx) this.fx.text(e.x, e.y - 14, '+' + g + 'g', { color: '#fbbf24', size: 14 });
      }
      if (this.fx) {
        this.fx.burst(e.x, e.y, { count: e.type === 'boss' ? 40 : 12, color: [base.color, '#ffffff', '#fbbf24'], speed: 140, life: 0.6 });
      }
      this.sfx(e.type === 'boss' ? 'explode' : 'hit');
      if (e.type === 'boss') {
        this.shake.add(0.7);
        this.sfx('victory');
        this.toast('Warlord slain! +' + base.reward + 'g');
      }
      if (base.splits) {
        for (let i = 0; i < 2; i++) {
          const child = this.spawnEnemy({ type: 'grunt', hp: 15, speed: 62 });
          child.x = e.x + (i === 0 ? -12 : 12); child.y = e.y + (i === 0 ? 8 : -8);
          child.seg = e.seg; child.route = e.route;
          // Place child at same progress: snap to current segment point.
          const pts = e.route;
          if (pts[e.seg + 1]) { child.x = e.x; child.y = e.y; }
        }
      }
      // Hero XP for nearby kills.
      if (this.hero) {
        const d = Math.hypot(this.hero.x - e.x, this.hero.y - e.y);
        if (d < 260) this.heroXp(4);
      }
    },

    heroXp(n) {
      const h = this.hero;
      if (!h) return;
      h.xp += n;
      const need = h.level * 40;
      if (h.xp >= need) {
        h.xp -= need;
        h.level++;
        h.maxHp += 40; h.hp = Math.min(h.maxHp, h.hp + 40);
        h.dmg += 4;
        if (this.fx) this.fx.text(h.x, h.y - 26, 'HERO Lv' + h.level + '!', { color: '#a78bfa', size: 16 });
        this.sfx('levelup');
      }
    },

    leakEnemy(e) {
      if (e.leaked) return;
      e.leaked = true;
      const base = ENEMY_TYPES[e.type];
      this.lives -= base.lives || 1;
      this.leakedCount += 1;
      this.shake.add(0.35);
      this.flash = 0.35;
      this.sfx('hurt');
      if (this.fx) this.fx.text(this.keepPos().x, this.keepPos().y - 30, '-' + (base.lives || 1) + ' ❤', { color: '#f87171', size: 16 });
      if (this.lives <= 0) { this.lives = 0; this.gameOver(); }
    },

    waveCleared() {
      const n = this.waveIndex + 1;
      const diff = DIFFICULTY[this.difficulty] || DIFFICULTY.normal;
      const bonus = Math.round((25 + n * 5) * (1 + this.techMods.waveBonusMul) * diff.goldMul);
      this.gold += bonus;
      this.wavesCleared = n;
      this.score = this.wavesCleared * 100 + this.kills * 5 + Math.max(0, this.lives) * 50;
      this.sfx('coin');
      if (this.fx) this.fx.text(this.W / 2, 120, 'WAVE ' + n + ' CLEAR!  +' + bonus + 'g', { color: '#a3e635', size: 22 });
      this.emit('waveClear', { wave: n });
      if (this.mode === 'campaign' && n >= 10) { this.winCampaign(); return; }
      if (this.mode === 'endless' && n % 5 === 0) {
        this.blob.relics = (this.blob.relics || 0) + 1;
        this.toast('Endless milestone! +1 Relic (total ' + this.blob.relics + ')');
      }
      this.waveIndex++;
      this.phase = 'intermission';
      this.interTimer = 2.2;
      if (this.musicId === 'boss') this.musicCross('citadel');
      this.refreshUI();
    },

    winCampaign() {
      if (this.runEnded) return;
      this.runEnded = true;
      this.wavesCleared = 10;
      this.score = this.wavesCleared * 100 + this.kills * 5 + Math.max(0, this.lives) * 50;
      this.blob.relics = (this.blob.relics || 0) + 3;
      this.xpEarned = 150;
      this.shardsEarned = 25;
      const key = 'map' + this.mapId;
      const prev = (this.blob.best && this.blob.best[key]) || 0;
      if (this.score > prev) this.blob.best[key] = this.score;
      this.screen = 'victory';
      this.phase = 'build';
      this.musicStop();
      this.sfx('victory');
      this.sfx('highscore');
      this.emit('victory', { score: this.score, mapId: this.mapId });
      if (this.cb.addXP) { try { this.cb.addXP(this.xpEarned); } catch (e) { /* ignore */ } }
      if (this.cb.addShards) { try { this.cb.addShards(this.shardsEarned); } catch (e) { /* ignore */ } }
      if (this.cb.recordRun) { try { this.cb.recordRun(this.getRunSummary()); } catch (e) { /* ignore */ } }
      if (this.cb.onVictory) { try { this.cb.onVictory(this.getRunSummary()); } catch (e) { /* ignore */ } }
      this.refreshUI();
    },

    gameOver() {
      if (this.runEnded) return;
      this.runEnded = true;
      this.over = true;
      this.xpEarned = 20 + this.wavesCleared * 15;
      this.shardsEarned = this.wavesCleared * 2;
      this.score = this.wavesCleared * 100 + this.kills * 5;
      this.screen = 'gameover';
      this.phase = 'build';
      this.musicStop();
      this.sfx('defeat');
      this.emit('gameOver', { score: this.score, wave: this.waveIndex + 1 });
      if (this.cb.addXP) { try { this.cb.addXP(this.xpEarned); } catch (e) { /* ignore */ } }
      if (this.cb.addShards) { try { this.cb.addShards(this.shardsEarned); } catch (e) { /* ignore */ } }
      if (this.cb.recordRun) { try { this.cb.recordRun(this.getRunSummary()); } catch (e) { /* ignore */ } }
      if (this.cb.onGameOver) { try { this.cb.onGameOver(this.getRunSummary()); } catch (e) { /* ignore */ } }
      this.refreshUI();
    },

    // ------------------------------------------------------------- towers
    towerAtTile(c, r) {
      return this.towers.find((t) => t.col === c && t.row === r) || null;
    },
    isPathTile(c, r) { return this.pathTiles().has(c + ',' + r); },
    isKeepTile(c, r) { const [kc, kr] = this.map().keep; return c === kc && r === kr; },

    placeTower(type, c, r) {
      const def = TOWER_DEFS[type];
      if (!def) return false;
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
      if (this.towerAtTile(c, r)) { this.sfx('error'); return false; }
      const onPath = this.isPathTile(c, r);
      if (onPath && type !== 'golem') { this.sfx('error'); this.toast('Only the Guardian Golem can stand on the road!'); return false; }
      if (!onPath && type === 'golem') { /* golem may also guard beside the road */ }
      if (this.isKeepTile(c, r)) { this.sfx('error'); return false; }
      if (this.gold < def.cost) { this.sfx('error'); this.toast('Not enough gold!'); return false; }
      this.gold -= def.cost;
      const p = tileCenter(c, r);
      const t = { type, col: c, row: r, x: p.x, y: p.y, level: 1, pathA: 0, pathB: 0, capstone: false, cd: 0, kills: 0, hp: def.hp || 0, maxHp: def.hp || 0, angle: 0, flash: 0 };
      this.towers.push(t);
      this.recomputeBuffs();
      this.sfx('pickup');
      if (this.fx) this.fx.burst(p.x, p.y, { count: 10, color: [def.color, '#ffffff'], speed: 90 });
      return true;
    },

    sellTower(t) {
      const def = TOWER_DEFS[t.type];
      const invested = def.cost
        + (t.level - 1) * Math.round(def.cost * 0.8)
        + (t.pathA || 0) * Math.round(def.cost * 0.6) + (t.pathB || 0) * Math.round(def.cost * 0.6)
        + (t.capstone ? Math.round(def.cost * 2.5) : 0);
      const refund = Math.round(invested * 0.7);
      this.gold += refund;
      this.towers = this.towers.filter((x) => x !== t);
      this.selectedTower = null;
      this.recomputeBuffs();
      this.sfx('coin');
      this.toast('Sold ' + def.name + ' for ' + refund + 'g');
      this.refreshUI();
    },

    upgradeTower(t, kind) {
      const cost = Math.round(upgradeCost(t, kind) * this.techMods.upgradeMul);
      if (this.gold < cost) { this.sfx('error'); this.toast('Not enough gold!'); return false; }
      if (kind === 'level' && t.level >= 5) return false;
      if (kind === 'pathA' && (t.pathA || 0) >= 3) return false;
      if (kind === 'pathB' && (t.pathB || 0) >= 3) return false;
      if (kind === 'capstone' && (t.capstone || t.level < 4 || ((t.pathA || 0) < 3 && (t.pathB || 0) < 3))) return false;
      this.gold -= cost;
      if (kind === 'level') { t.level++; const def = TOWER_DEFS[t.type]; if (def.hp) { t.maxHp = computeTowerStats(t).hp; t.hp = t.maxHp; } }
      if (kind === 'pathA') t.pathA = (t.pathA || 0) + 1;
      if (kind === 'pathB') t.pathB = (t.pathB || 0) + 1;
      if (kind === 'capstone') t.capstone = true;
      this.recomputeBuffs();
      this.sfx('powerup');
      if (this.fx) this.fx.burst(t.x, t.y, { count: 14, color: ['#a3e635', '#ffffff'], speed: 110 });
      this.refreshUI();
      return true;
    },

    recomputeBuffs() {
      for (const t of this.towers) {
        const s = computeTowerStats(t);
        t.buffDmg = 0; t.buffRate = 0;
        if (s.buff) continue;
        for (const b of this.towers) {
          if (b === t) continue;
          const bs = computeTowerStats(b);
          if (!bs.buff) continue;
          const d = Math.hypot(b.x - t.x, b.y - t.y);
          if (d <= bs.range + TILE * 0.5) { t.buffDmg += bs.buffDmg; t.buffRate += bs.buffRate; }
        }
      }
    },

    effectiveStats(t) {
      const s = computeTowerStats(t);
      if (!s) return null;
      s.dmg *= 1 + this.techMods.dmgMul;
      s.range *= 1 + this.techMods.rangeMul;
      s.dmg *= 1 + (t.buffDmg || 0);
      s.rate *= 1 + (t.buffRate || 0);
      return s;
    },

    // ------------------------------------------------------------- hero abilities
    castMeteor(x, y) {
      const h = this.hero;
      if (!h || h.meteorCd > 0 || this.phase !== 'wave') return false;
      h.meteorCd = h.meteorMax;
      const dmg = 120 * (1 + this.techMods.heroDmgMul) * (1 + (h.level - 1) * 0.1);
      const R = 85;
      for (const e of this.enemies) {
        if (e.dead || e.leaked) continue;
        const d = Math.hypot(e.x - x, e.y - y);
        if (d <= R) {
          e.hp -= damageAfterResist(dmg, 'energy', e.type);
          e.flash = 0.2;
          if (e.hp <= 0) this.killEnemy(e);
        }
      }
      this.shake.add(0.4);
      if (this.fx) {
        this.fx.burst(x, y, { count: 30, color: ['#fb923c', '#fbbf24', '#ef4444'], speed: 220, life: 0.7 });
        this.fx.text(x, y - R - 8, 'METEOR!', { color: '#fb923c', size: 18 });
      }
      this.sfx('explode');
      return true;
    },

    castRally() {
      const h = this.hero;
      if (!h || h.rallyCd > 0) return false;
      h.rallyCd = h.rallyMax;
      h.rallyUntil = this.time + 10;
      h.rallyX = h.x; h.rallyY = h.y;
      if (this.fx) this.fx.burst(h.x, h.y, { count: 20, color: ['#a78bfa', '#ffffff'], speed: 130 });
      this.sfx('powerup');
      this.toast('Rally! Towers near the hero fight 30% harder for 10s.');
      return true;
    },

    // ------------------------------------------------------------- input (mouse/touch)
    _addMouse() {
      const cv = this.canvas;
      if (!cv || typeof cv.addEventListener !== 'function') return;
      const toLogical = (clientX, clientY) => {
        if (typeof cv.getBoundingClientRect !== 'function') return { x: clientX, y: clientY };
        const r = cv.getBoundingClientRect();
        return { x: (clientX - r.left) * (this.W / (r.width || this.W)), y: (clientY - r.top) * (this.H / (r.height || this.H)) };
      };
      const onMove = (e) => {
        const p = toLogical(e.clientX, e.clientY);
        this.hoverTile = this._tileAt(p.x, p.y);
      };
      const onClick = (e) => {
        const p = toLogical(e.clientX, e.clientY);
        this.handleClick(p.x, p.y);
      };
      const onTouch = (e) => {
        if (e.preventDefault) e.preventDefault();
        const t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        const p = toLogical(t.clientX, t.clientY);
        this.handleClick(p.x, p.y);
      };
      cv.addEventListener('mousemove', onMove);
      cv.addEventListener('click', onClick);
      cv.addEventListener('touchstart', onTouch, { passive: false });
      this.listeners.push([cv, 'mousemove', onMove], [cv, 'click', onClick], [cv, 'touchstart', onTouch]);
    },
    _tileAt(x, y) {
      const c = Math.floor((x - GRID_OX) / TILE);
      const r = Math.floor((y - GRID_OY) / TILE);
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return null;
      return { c, r };
    },

    handleClick(x, y) {
      if (this.paused) { this._clickPaused(x, y); return; }
      if (this.screen === 'title') { this._clickTitle(x, y); return; }
      if (this.screen === 'tech') { this._clickTech(x, y); return; }
      if (this.screen === 'howto') { if (pointInRect(x, y, this.ui.backBtn)) { this.screen = this._prevScreen || 'title'; this.sfx('uiClick'); this.refreshUI(); } return; }
      if (this.screen === 'victory' || this.screen === 'gameover') { this._clickEnd(x, y); return; }
      if (this.screen !== 'playing') return;
      // HUD buttons
      if (pointInRect(x, y, this.ui.pauseBtn)) { this.pauseGame(); return; }
      if (pointInRect(x, y, this.ui.helpBtn)) { this.screen = 'howto'; this._prevScreen = 'playing'; this.sfx('uiClick'); this.refreshUI(); return; }
      if (pointInRect(x, y, this.ui.speedBtn)) { this.speed = this.speed >= 3 ? 1 : this.speed + 1; this.sfx('uiClick'); this.refreshUI(); return; }
      if (pointInRect(x, y, this.ui.startBtn)) {
        if (this.phase === 'build') this.startWave();
        return;
      }
      // Hero ability buttons
      if (pointInRect(x, y, this.ui.meteorBtn)) {
        if (this.hero && this.hero.meteorCd <= 0 && this.phase === 'wave') { this.meteorTarget = true; this.sfx('uiClick'); this.toast('Meteor Strike: click a point on the map!'); }
        else { this.sfx('error'); }
        return;
      }
      if (pointInRect(x, y, this.ui.rallyBtn)) { this.castRally(); return; }
      // Tower palette
      for (let i = 0; i < TOWER_ORDER.length; i++) {
        const r = this.ui.palette && this.ui.palette[i];
        if (pointInRect(x, y, r)) {
          const type = TOWER_ORDER[i];
          if (this.selectedType === type) { this.selectedType = null; this.placing = null; }
          else { this.selectedType = type; this.placing = type; this.selectedTower = null; }
          this.sfx('uiClick');
          return;
        }
      }
      // Selected-tower panel buttons (upgrade/sell)
      if (this.selectedTower) {
        const p = this.ui.towerPanel;
        if (p) {
          if (pointInRect(x, y, p.upLevel)) { this.upgradeTower(this.selectedTower, 'level'); return; }
          if (pointInRect(x, y, p.upA)) { this.upgradeTower(this.selectedTower, 'pathA'); return; }
          if (pointInRect(x, y, p.upB)) { this.upgradeTower(this.selectedTower, 'pathB'); return; }
          if (pointInRect(x, y, p.cap)) { this.upgradeTower(this.selectedTower, 'capstone'); return; }
          if (pointInRect(x, y, p.sell)) { this.sellTower(this.selectedTower); return; }
          if (pointInRect(x, y, p.close)) { this.selectedTower = null; this.refreshUI(); return; }
        }
      }
      // Map clicks
      const tile = this._tileAt(x, y);
      if (!tile) { this.selectedTower = null; this.placing = null; this.selectedType = null; return; }
      if (this.meteorTarget) {
        const p = tileCenter(tile.c, tile.r);
        if (this.castMeteor(p.x, p.y)) this.meteorTarget = false;
        return;
      }
      // Hero move: click hero first, then a tile.
      if (this.hero && Math.hypot(this.hero.x - x, this.hero.y - y) < 26) {
        this._heroSelected = !this._heroSelected;
        this.sfx('uiClick');
        return;
      }
      if (this._heroSelected && this.hero) {
        const p = tileCenter(tile.c, tile.r);
        this.hero.tx = p.x; this.hero.ty = p.y; this.hero.moving = true;
        this._heroSelected = false;
        this.sfx('uiClick');
        return;
      }
      if (this.placing) {
        if (this.placeTower(this.placing, tile.c, tile.r)) {
          // Keep placing while affordable + shift-like flow: stop placing after one.
          this.placing = null; this.selectedType = null;
        }
        return;
      }
      const t = this.towerAtTile(tile.c, tile.r);
      if (t) { this.selectedTower = t; this.sfx('uiClick'); this.refreshUI(); return; }
      this.selectedTower = null;
    },

    _clickTitle(x, y) {
      const u = this.ui;
      if (pointInRect(x, y, u.howtoBtn)) { this.screen = 'howto'; this._prevScreen = 'title'; this.sfx('uiClick'); this.refreshUI(); return; }
      if (pointInRect(x, y, u.techBtn)) { this.screen = 'tech'; this.sfx('uiClick'); this.refreshUI(); return; }
      if (pointInRect(x, y, u.modeBtn)) { this.mode = this.mode === 'campaign' ? 'endless' : 'campaign'; this.sfx('uiClick'); this.refreshUI(); return; }
      if (pointInRect(x, y, u.startBtn)) { this.sfx('go'); this.startRun(); return; }
      for (let i = 0; i < 3; i++) {
        if (pointInRect(x, y, u.mapCards && u.mapCards[i])) {
          this.mapId = i + 1; this.sfx('uiClick'); this.refreshUI(); return;
        }
      }
    },
    _clickTech(x, y) {
      const u = this.ui;
      if (pointInRect(x, y, u.backBtn)) { this.screen = 'title'; this.sfx('uiClick'); this.refreshUI(); return; }
      for (let i = 0; i < TECH_NODES.length; i++) {
        const r = u.techNodes && u.techNodes[i];
        if (pointInRect(x, y, r)) {
          const node = TECH_NODES[i];
          if (this.blob.tech[node.id]) { this.sfx('error'); return; }
          if (node.req && !this.blob.tech[node.req]) { this.sfx('error'); this.toast('Requires ' + TECH_NODES.find((n) => n.id === node.req).name + ' first.'); return; }
          if ((this.blob.relics || 0) < node.cost) { this.sfx('error'); this.toast('Need ' + node.cost + ' relics — win campaigns / endless milestones!'); return; }
          this.blob.relics -= node.cost;
          this.blob.tech[node.id] = true;
          this.sfx('purchase');
          this.toast(node.name + ' unlocked!');
          this.refreshUI();
          return;
        }
      }
    },
    _clickPaused(x, y) {
      const u = this.ui;
      if (pointInRect(x, y, u.resumeBtn)) { this.resumeGame(); return; }
      if (pointInRect(x, y, u.restartBtn)) { this.startRun(); return; }
      if (pointInRect(x, y, u.quitBtn)) { this.screen = 'title'; this.paused = false; this.musicStop(); this.sfx('uiClick'); this.refreshUI(); return; }
    },
    _clickEnd(x, y) {
      const u = this.ui;
      if (pointInRect(x, y, u.againBtn)) { this.sfx('go'); this.startRun(); return; }
      if (pointInRect(x, y, u.menuBtn)) { this.screen = 'title'; this.musicStop(); this.sfx('uiClick'); this.refreshUI(); return; }
    },

    pauseGame() {
      if (this.screen !== 'playing') return;
      this.paused = true;
      try { if (this.audio && this.audio.duckMusic) this.audio.duckMusic(0.3); } catch (e) { /* ignore */ }
      if (this.cb.onPause) { try { this.cb.onPause(true); } catch (e) { /* ignore */ } }
      this.refreshUI();
    },
    resumeGame() {
      this.paused = false;
      try { if (this.audio && this.audio.duckMusic) this.audio.duckMusic(1); } catch (e) { /* ignore */ }
      if (this.cb.onPause) { try { this.cb.onPause(false); } catch (e) { /* ignore */ } }
      this.refreshUI();
    },

    // ------------------------------------------------------------- UI layout
    refreshUI() {
      const W = this.W, H = this.H;
      const ui = {};
      // Title screen
      ui.mapCards = [0, 1, 2].map((i) => ({ x: 60 + i * 290, y: 170, w: 270, h: 150 }));
      ui.modeBtn = { x: 60, y: 340, w: 270, h: 46 };
      ui.techBtn = { x: 350, y: 340, w: 270, h: 46 };
      ui.howtoBtn = { x: 640, y: 340, w: 270, h: 46 };
      ui.startBtn = { x: W / 2 - 130, y: 410, w: 260, h: 56 };
      ui.backBtn = { x: W / 2 - 90, y: H - 70, w: 180, h: 44 };
      // Tech tree: 2 rows x 5
      ui.techNodes = TECH_NODES.map((n, i) => ({
        x: 60 + (i % 5) * 176, y: 150 + Math.floor(i / 5) * 150, w: 164, h: 132,
      }));
      // HUD
      ui.pauseBtn = { x: W - 92, y: 6, w: 84, h: 32 };
      ui.helpBtn = { x: W - 184, y: 6, w: 84, h: 32 };
      ui.speedBtn = { x: W - 276, y: 6, w: 84, h: 32 };
      ui.startBtn = { x: W - 300, y: H - 96, w: 130, h: 40 }; // playing: overwritten below if title
      if (this.screen === 'title') ui.startBtn = { x: W / 2 - 130, y: 410, w: 260, h: 56 };
      // Bottom bar: palette + hero abilities + start wave
      ui.palette = TOWER_ORDER.map((t, i) => ({ x: 8 + i * 88, y: H - 100, w: 84, h: 92 }));
      ui.meteorBtn = { x: 716, y: H - 100, w: 108, h: 44 };
      ui.rallyBtn = { x: 716, y: H - 52, w: 108, h: 44 };
      ui.startBtn = this.screen === 'playing'
        ? { x: 836, y: H - 100, w: 116, h: 92 }
        : ui.startBtn;
      // Selected tower panel (right side, above palette)
      if (this.selectedTower) {
        const px = W - 268, py = 56;
        ui.towerPanel = {
          x: px, y: py, w: 260, h: 210,
          upLevel: { x: px + 10, y: py + 108, w: 118, h: 32 },
          upA: { x: px + 10, y: py + 146, w: 118, h: 32 },
          upB: { x: px + 132, y: py + 146, w: 118, h: 32 },
          cap: { x: px + 132, y: py + 108, w: 118, h: 32 },
          sell: { x: px + 10, y: py + 182, w: 118, h: 20 },
          close: { x: px + 228, y: py + 4, w: 26, h: 22 },
        };
      } else ui.towerPanel = null;
      // Pause / end screens
      ui.resumeBtn = { x: W / 2 - 110, y: 250, w: 220, h: 46 };
      ui.restartBtn = { x: W / 2 - 110, y: 308, w: 220, h: 46 };
      ui.quitBtn = { x: W / 2 - 110, y: 366, w: 220, h: 46 };
      ui.againBtn = { x: W / 2 - 230, y: 430, w: 210, h: 52 };
      ui.menuBtn = { x: W / 2 + 20, y: 430, w: 210, h: 52 };
      this.ui = ui;
    },

    // ------------------------------------------------------------- update
    update(dt) {
      if (this._destroyed) return;
      this.time += dt;
      if (this.fx) this.fx.update(dt);
      if (this.shake) this.shake.update(dt);
      if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);
      for (let i = this.tweens.length - 1; i >= 0; i--) {
        this.tweens[i].update(dt);
        if (this.tweens[i].done) this.tweens.splice(i, 1);
      }
      if (this.paused) return;
      // Keyboard
      if (this.input) {
        if (this.input.pressed('Escape')) {
          if (this.paused) this.resumeGame();
          else if (this.screen === 'playing') this.pauseGame();
          else if (this.screen === 'howto') { this.screen = this._prevScreen || 'title'; this.refreshUI(); }
        }
        if (this.screen === 'playing') {
          for (let i = 0; i < 8; i++) {
            if (this.input.pressed('Digit' + (i + 1))) {
              this.selectedType = TOWER_ORDER[i]; this.placing = TOWER_ORDER[i]; this.selectedTower = null;
            }
          }
          if (this.input.pressed('Space')) {
            if (this.phase === 'build') this.startWave();
            else { this.speed = this.speed >= 3 ? 1 : this.speed + 1; this.refreshUI(); }
          }
          if (this.input.pressed('KeyQ')) {
            if (this.hero && this.hero.meteorCd <= 0 && this.phase === 'wave') { this.meteorTarget = true; this.toast('Meteor Strike: click a point on the map!'); }
          }
          if (this.input.pressed('KeyE')) this.castRally();
        } else if (this.screen === 'title' && this.input.pressed('Enter')) {
          this.startRun();
        }
      }
      if (this.screen !== 'playing' || this.paused) return;
      this.elapsed += dt;
      // Speed multiplier via substeps (keeps dt per step <= 1/60).
      const steps = this.speed;
      const sdt = dt; // update() already receives fixed 1/60; apply speed by repeating
      for (let s = 0; s < steps; s++) this._step(sdt);
    },

    _step(dt) {
      // Spawning
      if (this.phase === 'wave' && this.spawnQueue.length) {
        this.spawnTimer += dt;
        while (this.spawnQueue.length && this.spawnQueue[0].at <= this.spawnTimer) {
          const spec = this.spawnQueue.shift();
          this.spawnEnemy(spec);
        }
      }
      // Intermission countdown
      if (this.phase === 'intermission') {
        this.interTimer -= dt;
        if (this.interTimer <= 0) {
          this.phase = 'build';
          this.refreshUI();
        }
      }
      this._updateEnemies(dt);
      this._updateTowers(dt);
      this._updateHero(dt);
      this._updateProjectiles(dt);
      // Prune dead/leaked
      this.enemies = this.enemies.filter((e) => !e.dead && !e.leaked);
      // Wave clear check
      if (this.phase === 'wave' && !this.spawnQueue.length && !this.enemies.length && !this.runEnded) {
        this.waveCleared();
      }
      // Lightning bolts fade
      for (let i = this.bolts.length - 1; i >= 0; i--) {
        this.bolts[i].ttl -= dt;
        if (this.bolts[i].ttl <= 0) this.bolts.splice(i, 1);
      }
    },

    _updateEnemies(dt) {
      const kp = this.keepPos();
      for (const e of this.enemies) {
        if (e.dead || e.leaked) continue;
        if (e.flash > 0) e.flash -= dt;
        // Burn
        if (this.time < e.burnUntil) {
          e.hp -= e.burnDps * dt;
          if (e.hp <= 0) { this.killEnemy(e); continue; }
        }
        // Golem blocking: stop and attack a nearby golem on/near the path.
        let blocker = null;
        if (!e.flying) {
          for (const t of this.towers) {
            if (t.type !== 'golem' || t.hp <= 0) continue;
            if (Math.hypot(t.x - e.x, t.y - e.y) < 46) { blocker = t; break; }
          }
        }
        if (blocker) {
          e.attackCd -= dt;
          if (e.attackCd <= 0) {
            e.attackCd = 1;
            const s = computeTowerStats(blocker);
            blocker.hp -= 12 + this.waveIndex * 2;
            if (s.reflect) {
              e.hp -= (12 + this.waveIndex * 2) * s.reflect;
              if (e.hp <= 0) { this.killEnemy(e); }
            }
            if (blocker.hp <= 0) {
              if (this.fx) this.fx.burst(blocker.x, blocker.y, { count: 18, color: ['#a8a29e', '#78716c'], speed: 120 });
              this.towers = this.towers.filter((t) => t !== blocker);
              this.selectedTower = null;
              this.recomputeBuffs();
              this.sfx('hurt');
              this.toast('A Guardian Golem fell!');
            }
          }
          continue; // blocked: does not advance
        }
        const slow = this.time < e.slowUntil ? e.slowFactor : 1;
        const spd = e.speed * slow;
        if (e.flying) {
          e.flyT += (spd * dt) / Math.max(1, e.flyLen);
          const k = Math.min(1, e.flyT);
          e.x = e.flyFrom.x + (e.flyTo.x - e.flyFrom.x) * k;
          e.y = e.flyFrom.y + (e.flyTo.y - e.flyFrom.y) * k + Math.sin(this.time * 6 + e.wobble) * 4;
          if (k >= 1) this.leakEnemy(e);
          continue;
        }
        // Follow route waypoints.
        let remaining = spd * dt;
        while (remaining > 0 && e.seg < e.route.length - 1) {
          const a = e.route[e.seg], b = e.route[e.seg + 1];
          const dx = b.x - e.x, dy = b.y - e.y;
          const d = Math.hypot(dx, dy);
          if (d <= remaining) { e.x = b.x; e.y = b.y; e.seg++; remaining -= d; }
          else { e.x += (dx / d) * remaining; e.y += (dy / d) * remaining; remaining = 0; }
        }
        if (e.seg >= e.route.length - 1) {
          const end = e.route[e.route.length - 1];
          if (Math.hypot(end.x - e.x, end.y - e.y) < 6) this.leakEnemy(e);
        }
        // Healer aura
        const base = ENEMY_TYPES[e.type];
        if (base.heals) {
          e.healCd -= dt;
          if (e.healCd <= 0) {
            e.healCd = 2;
            for (const o of this.enemies) {
              if (o !== e && !o.dead && !o.leaked && Math.hypot(o.x - e.x, o.y - e.y) <= 90) {
                o.hp = Math.min(o.maxHp, o.hp + 8);
                if (this.fx) this.fx.text(o.x, o.y - 16, '+8', { color: '#4ade80', size: 11 });
              }
            }
          }
        }
      }
    },

    _pickTarget(t, s) {
      let best = null;
      for (const e of this.enemies) {
        if (e.dead || e.leaked) continue;
        const d = Math.hypot(e.x - t.x, e.y - t.y);
        if (d > s.range || d < s.minRange) continue;
        if (e.flying && !s.antiAir) continue;
        // Prefer furthest along the path (closest to the keep).
        const prog = e.flying ? e.flyT : e.seg * 1000 + Math.hypot(e.x - (e.route[e.seg] || e).x, e.y - (e.route[e.seg] || e).y);
        if (!best || prog > best._prog) { best = e; best._prog = prog; }
      }
      return best;
    },

    _updateTowers(dt) {
      const rallyOn = this.hero && this.time < this.hero.rallyUntil;
      for (const t of this.towers) {
        if (t.flash > 0) t.flash -= dt;
        const s = this.effectiveStats(t);
        if (!s || s.buff || !s.rate) continue;
        t.cd -= dt;
        if (t.cd > 0) continue;
        const target = this._pickTarget(t, s);
        if (!target) continue;
        let rateMul = 1;
        if (rallyOn && this.hero && Math.hypot(this.hero.x - t.x, this.hero.y - t.y) <= 170) rateMul = 1.3;
        t.cd = 1 / (s.rate * rateMul);
        t.angle = Math.atan2(target.y - t.y, target.x - t.x);
        t.flash = 0.08;
        const dmgMul = rallyOn && this.hero && Math.hypot(this.hero.x - t.x, this.hero.y - t.y) <= 170 ? 1.3 : 1;
        if (s.chain > 0) {
          // Instant chain lightning.
          const inRange = this.enemies.filter((e) => !e.dead && !e.leaked && Math.hypot(e.x - t.x, e.y - t.y) <= s.range && (s.antiAir || !e.flying));
          inRange.sort((a, b) => Math.hypot(a.x - t.x, a.y - t.y) - Math.hypot(b.x - t.x, b.y - t.y));
          const hits = inRange.slice(0, s.chain);
          let px = t.x, py = t.y;
          const pts = [{ x: px, y: py }];
          for (const e of hits) {
            this._damageEnemy(e, s.dmg * dmgMul, s.dtype, t, s);
            pts.push({ x: e.x, y: e.y });
          }
          this.bolts.push({ pts, ttl: 0.15 });
          this.sfx('shoot');
        } else if (t.type === 'frost') {
          // Instant chill + small damage.
          this._damageEnemy(target, s.dmg * dmgMul, s.dtype, t, s);
          target.slowUntil = this.time + s.slowDur;
          target.slowFactor = s.slowFactor;
          if (this.fx) this.fx.burst(target.x, target.y, { count: 5, color: ['#7dd3fc', '#e0f2fe'], speed: 60, life: 0.4 });
        } else {
          // Projectile (arrow / cannon / sniper / mortar / golem swing).
          this.projectiles.push({
            x: t.x, y: t.y - 6, tx: target.x, ty: target.y, target,
            speed: t.type === 'sniper' ? 900 : t.type === 'mortar' ? 420 : 520,
            dmg: s.dmg * dmgMul, dtype: s.dtype, splash: s.splash || 0,
            burnDps: s.burnDps || 0, burnDur: s.burnDur || 0,
            slowFactor: s.slowFactor, slowDur: s.slowDur, shatterDmg: s.shatterDmg || 0,
            crit: s.crit || 0, critMul: s.critMul || 2, from: t, color: s.color, type: t.type,
          });
          this.sfx('shoot');
        }
      }
    },

    _damageEnemy(e, dmg, dtype, fromTower, stats) {
      if (e.dead || e.leaked) return;
      let d = dmg;
      if (stats && stats.crit && this.rng && this.rng.chance(stats.crit)) d *= stats.critMul || 2;
      if (stats && stats.shatterDmg && this.time < e.slowUntil) d += stats.shatterDmg;
      e.hp -= damageAfterResist(d, dtype, e.type);
      e.flash = 0.12;
      if (stats && stats.slowDur) { e.slowUntil = this.time + stats.slowDur; e.slowFactor = stats.slowFactor; }
      if (stats && stats.burnDps) { e.burnUntil = this.time + (stats.burnDur || 2); e.burnDps = stats.burnDps; }
      if (e.hp <= 0) {
        this.killEnemy(e);
        if (fromTower) fromTower.kills = (fromTower.kills || 0) + 1;
      }
    },

    _updateHero(dt) {
      const h = this.hero;
      if (!h) return;
      h.meteorCd = Math.max(0, h.meteorCd - dt);
      h.rallyCd = Math.max(0, h.rallyCd - dt);
      if (h.hp < h.maxHp && this.phase === 'build') h.hp = Math.min(h.maxHp, h.hp + 6 * dt);
      if (h.moving && h.tx != null) {
        const dx = h.tx - h.x, dy = h.ty - h.y;
        const d = Math.hypot(dx, dy);
        const step = h.speed * dt;
        if (d <= step) { h.x = h.tx; h.y = h.ty; h.moving = false; }
        else { h.x += (dx / d) * step; h.y += (dy / d) * step; }
      }
      // Hero auto-attack.
      h.cd -= dt;
      if (h.cd <= 0 && this.phase === 'wave') {
        let best = null; let bestD = 1e9;
        for (const e of this.enemies) {
          if (e.dead || e.leaked || e.flying) continue;
          const d = Math.hypot(e.x - h.x, e.y - h.y);
          if (d <= h.range && d < bestD) { best = e; bestD = d; }
        }
        if (best) {
          h.cd = 1 / h.rate;
          this.projectiles.push({
            x: h.x, y: h.y - 8, tx: best.x, ty: best.y, target: best,
            speed: 600, dmg: h.dmg * (1 + this.techMods.heroDmgMul), dtype: 'phys',
            splash: 0, burnDps: 0, burnDur: 0, crit: 0, critMul: 2, from: null,
            color: '#a78bfa', type: 'hero',
          });
          this.sfx('slash');
        }
      }
      // Enemies adjacent to the hero hit him.
      for (const e of this.enemies) {
        if (e.dead || e.leaked || e.flying) continue;
        if (Math.hypot(e.x - h.x, e.y - h.y) < 26) {
          e.attackCd -= dt;
          if (e.attackCd <= 0) {
            e.attackCd = 1;
            h.hp -= 8 + this.waveIndex;
            if (h.hp <= 0) {
              h.hp = 1; // hero is knocked down, not killed: respawns at keep
              h.x = this.keepPos().x - 70; h.y = this.keepPos().y; h.tx = null; h.moving = false;
              this.toast('Hero knocked down! He recovers at the keep.');
              this.sfx('hurt');
            }
          }
        }
      }
    },

    _updateProjectiles(dt) {
      for (let i = this.projectiles.length - 1; i >= 0; i--) {
        const p = this.projectiles[i];
        const tgt = p.target;
        if (!tgt || tgt.dead || tgt.leaked) { this.projectiles.splice(i, 1); continue; }
        p.tx = tgt.x; p.ty = tgt.y;
        const dx = p.tx - p.x, dy = p.ty - p.y;
        const d = Math.hypot(dx, dy);
        const step = p.speed * dt;
        if (d <= Math.max(step, 10)) {
          // Impact.
          if (p.splash > 0) {
            for (const e of this.enemies) {
              if (!e.dead && !e.leaked && Math.hypot(e.x - p.tx, e.y - p.ty) <= p.splash) {
                this._damageEnemy(e, p.dmg, p.dtype, p.from, p);
              }
            }
            if (this.fx) this.fx.burst(p.tx, p.ty, { count: 10, color: [p.color, '#f97316'], speed: 130, life: 0.4 });
          } else {
            this._damageEnemy(tgt, p.dmg, p.dtype, p.from, p);
          }
          this.projectiles.splice(i, 1);
        } else {
          p.x += (dx / d) * step; p.y += (dy / d) * step;
          if (p.type === 'mortar') p.y -= 30 * dt; // lob arc flavour (visual only)
        }
      }
    },

    // ------------------------------------------------------------- pause/resume/destroy/summary
    pause() { this.pauseGame(); },
    resume() { this.resumeGame(); },

    destroy() {
      this._destroyed = true;
      for (const [el, type, fn, opts] of this.listeners) {
        try { el.removeEventListener(type, fn, opts); } catch (e) { /* ignore */ }
      }
      this.listeners = [];
      this.musicStop();
      try { if (this.audio && this.audio.duckMusic) this.audio.duckMusic(1); } catch (e) { /* ignore */ }
      if (this.fx) this.fx.clear();
    },

    getRunSummary() {
      const score = this.wavesCleared * 100 + this.kills * 5 + Math.max(0, this.lives) * 50;
      const key = 'map' + this.mapId;
      const prevBest = (this.blob.best && this.blob.best[key]) || 0;
      return {
        score,
        best: Math.max(score, prevBest),
        xpEarned: this.xpEarned,
        shardsEarned: this.shardsEarned,
        stats: { wavesCleared: this.wavesCleared, kills: this.kills, leaked: this.leakedCount, mapId: this.mapId, mode: this.mode, lives: this.lives },
        seed: this.seed,
        durationSec: Math.round(this.elapsed),
      };
    },
  };

  // ------------------------------------------------------------- render (no logic)
  G.render = function render() {
    const ctx = this.ctx;
    if (!ctx) return;
    const W = this.W, H = this.H;
    ctx.save();
    if (this.shake) { this.shake.apply(ctx); }
    if (this.screen === 'title') this._renderTitle(ctx);
    else if (this.screen === 'tech') this._renderTech(ctx);
    else if (this.screen === 'howto') this._renderHowto(ctx);
    else if (this.screen === 'victory') { this._renderMap(ctx); this._renderVictory(ctx); }
    else if (this.screen === 'gameover') { this._renderMap(ctx); this._renderGameOver(ctx); }
    else {
      this._renderMap(ctx);
      if (this.paused) this._renderPause(ctx);
    }
    if (this.fx) this.fx.render();
    ctx.restore();
    if (this.flash > 0) {
      ctx.fillStyle = 'rgba(239,68,68,' + (this.flash * 0.5) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  };

  G._rr = function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  G._text = function text(ctx, str, x, y, size, color, align = 'center', weight = 900) {
    ctx.font = weight + ' ' + size + 'px "Arial Black", system-ui, sans-serif';
    ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.strokeText(str, x, y);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  };
  G._btn = function btn(ctx, r, label, color, enabled = true) {
    ctx.globalAlpha = enabled ? 1 : 0.45;
    ctx.fillStyle = color;
    this._rr(ctx, r.x, r.y, r.w, r.h, 10); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    this._rr(ctx, r.x, r.y + r.h - 6, r.w, 6, 4); ctx.fill();
    this._text(ctx, label, r.x + r.w / 2, r.y + r.h / 2, Math.min(16, r.h * 0.42), '#0f172a');
    ctx.globalAlpha = 1;
  };

  G._renderTitle = function title(ctx) {
    const W = this.W, H = this.H;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0f172a'); g.addColorStop(1, '#1e293b');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Decorative towers silhouette
    ctx.fillStyle = 'rgba(34,211,238,0.08)';
    for (let i = 0; i < 5; i++) {
      const x = 60 + i * 190;
      ctx.fillRect(x, 90, 46, 60);
      ctx.beginPath(); ctx.moveTo(x - 8, 90); ctx.lineTo(x + 23, 52); ctx.lineTo(x + 54, 90); ctx.closePath(); ctx.fill();
    }
    this._text(ctx, 'CITADEL SIEGE', W / 2, 78, 44, '#fbbf24');
    this._text(ctx, 'Hold the keep. Break the siege. Spend relics, raise towers.', W / 2, 122, 15, '#cbd5e1', 'center', 600);
    this._text(ctx, 'Relics: ' + (this.blob.relics || 0) + '   •   Best: ' + JSON.stringify(this.blob.best || {}).replace(/[{}"]/g, '').replace(/,/g, '  '), W / 2, 148, 13, '#a78bfa', 'center', 600);
    for (let i = 0; i < 3; i++) {
      const m = MAPS[i];
      const r = this.ui.mapCards[i];
      const sel = this.mapId === m.id;
      ctx.fillStyle = sel ? 'rgba(251,191,36,0.25)' : 'rgba(255,255,255,0.07)';
      this._rr(ctx, r.x, r.y, r.w, r.h, 12); ctx.fill();
      ctx.strokeStyle = sel ? '#fbbf24' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = sel ? 3 : 1.5;
      this._rr(ctx, r.x, r.y, r.w, r.h, 12); ctx.stroke();
      this._text(ctx, (sel ? '★ ' : '') + m.name, r.x + r.w / 2, r.y + 30, 17, '#fff');
      this._text(ctx, m.desc, r.x + r.w / 2, r.y + 62, 12, '#cbd5e1', 'center', 600);
      this._text(ctx, m.routes.length > 1 ? 'BRANCHING PATH' : 'SINGLE PATH', r.x + r.w / 2, r.y + 92, 11, m.theme.keep, 'center', 700);
      const best = (this.blob.best || {})['map' + m.id];
      this._text(ctx, best ? 'Best score: ' + best : 'Not yet conquered', r.x + r.w / 2, r.y + 120, 12, best ? '#a3e635' : '#94a3b8', 'center', 600);
    }
    this._btn(ctx, this.ui.modeBtn, 'MODE: ' + (this.mode === 'campaign' ? 'CAMPAIGN (10 waves)' : 'ENDLESS'), '#22d3ee');
    this._btn(ctx, this.ui.techBtn, 'TECH TREE (' + (this.blob.relics || 0) + ' relics)', '#a78bfa');
    this._btn(ctx, this.ui.howtoBtn, 'HOW TO PLAY', '#94a3b8');
    this._btn(ctx, this.ui.startBtn, '▶  START SIEGE', '#a3e635');
    this._text(ctx, 'Difficulty: ' + (DIFFICULTY[this.difficulty] || DIFFICULTY.normal).label + '   •   Seed: ' + this.seed, W / 2, 492, 13, '#94a3b8', 'center', 600);
    this._text(ctx, '1–8 select tower • Click a tile to build • Q Meteor • E Rally • Space start wave • Esc pause', W / 2, 520, 12, '#64748b', 'center', 600);
  };

  G._renderTech = function tech(ctx) {
    const W = this.W, H = this.H;
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, W, H);
    this._text(ctx, 'TECH TREE', W / 2, 60, 32, '#a78bfa');
    this._text(ctx, 'Spend relics earned from campaign wins (+3) and endless milestones (+1 per 5 waves).', W / 2, 96, 14, '#cbd5e1', 'center', 600);
    this._text(ctx, 'Your relics: ' + (this.blob.relics || 0), W / 2, 122, 16, '#fbbf24');
    for (let i = 0; i < TECH_NODES.length; i++) {
      const n = TECH_NODES[i];
      const r = this.ui.techNodes[i];
      const owned = !!(this.blob.tech && this.blob.tech[n.id]);
      const locked = n.req && !(this.blob.tech && this.blob.tech[n.req]);
      ctx.fillStyle = owned ? 'rgba(163,230,53,0.22)' : locked ? 'rgba(255,255,255,0.04)' : 'rgba(167,139,250,0.16)';
      this._rr(ctx, r.x, r.y, r.w, r.h, 10); ctx.fill();
      ctx.strokeStyle = owned ? '#a3e635' : '#a78bfa';
      ctx.lineWidth = 1.5;
      this._rr(ctx, r.x, r.y, r.w, r.h, 10); ctx.stroke();
      this._text(ctx, n.name, r.x + r.w / 2, r.y + 24, 14, '#fff');
      this._text(ctx, n.desc, r.x + r.w / 2, r.y + 58, 11, '#cbd5e1', 'center', 600);
      this._text(ctx, owned ? '✓ OWNED' : locked ? '🔒 ' + (TECH_NODES.find((x) => x.id === n.req) || {}).name : 'Cost: ' + n.cost + ' relic' + (n.cost > 1 ? 's' : ''), r.x + r.w / 2, r.y + 100, 12, owned ? '#a3e635' : locked ? '#f87171' : '#fbbf24', 'center', 700);
    }
    this._btn(ctx, this.ui.backBtn, '← BACK', '#94a3b8');
  };

  G._renderHowto = function howto(ctx) {
    const W = this.W, H = this.H;
    ctx.fillStyle = 'rgba(15,23,42,0.97)'; ctx.fillRect(0, 0, W, H);
    this._text(ctx, 'HOW TO PLAY', W / 2, 60, 32, '#22d3ee');
    const lines = [
      'Enemies march the road toward your keep. Stop them all.',
      'Click a tower in the palette (or press 1–8), then click a grass tile to build it.',
      'Only the Guardian Golem can stand on the road — it blocks enemies and fights in melee.',
      'Click a placed tower to upgrade it: +Level, two upgrade paths, and a Capstone.',
      'Flyers ignore the road — only Sniper Posts and Spark Coils can hit them.',
      'Armored enemies resist physical damage; Shielded enemies resist energy damage.',
      'Healers mend nearby enemies. Splitters burst into two grunts when killed.',
      'Your hero fights beside the towers. Q = Meteor Strike (click a target), E = Rally buff.',
      'Click the hero, then click a tile, to move him. He levels up as he fights.',
      'Start a wave when ready — check the wave preview first. Speed: 1x / 2x / 3x.',
      'Campaign: clear all 10 waves. Endless: survive as long as you can. Lives: 20.',
      'Win campaigns to earn Relics, then spend them in the Tech Tree.',
    ];
    lines.forEach((l, i) => this._text(ctx, l, W / 2, 110 + i * 32, 14, '#e2e8f0', 'center', 600));
    this._btn(ctx, this.ui.backBtn, '← BACK', '#94a3b8');
  };

  G._renderMap = function map(ctx) {
    const W = this.W, H = this.H;
    const map = this.map();
    const th = map.theme;
    // Ground checkerboard
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        ctx.fillStyle = (c + r) % 2 === 0 ? th.ground : th.ground2;
        ctx.fillRect(GRID_OX + c * TILE, GRID_OY + r * TILE, TILE, TILE);
      }
    }
    // Path tiles
    const tiles = this.pathTiles();
    for (const key of tiles) {
      const [c, r] = key.split(',').map(Number);
      ctx.fillStyle = th.path;
      ctx.fillRect(GRID_OX + c * TILE + 1, GRID_OY + r * TILE + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = th.pathEdge;
      ctx.fillRect(GRID_OX + c * TILE + 1, GRID_OY + r * TILE + 1, TILE - 2, 3);
    }
    // Keep
    const kp = this.keepPos();
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = th.keep; ctx.lineWidth = 3;
    this._rr(ctx, kp.x - 22, kp.y - 22, 44, 44, 8); ctx.fill(); ctx.stroke();
    this._text(ctx, '♛', kp.x, kp.y, 26, th.keep);
    // Hover / placement preview
    if (this.hoverTile && this.screen === 'playing' && !this.paused) {
      const { c, r } = this.hoverTile;
      const p = tileCenter(c, r);
      const ok = !this.towerAtTile(c, r) && !this.isKeepTile(c, r)
        && (!this.isPathTile(c, r) || this.placing === 'golem');
      ctx.strokeStyle = ok ? 'rgba(163,230,53,0.9)' : 'rgba(248,113,113,0.9)';
      ctx.lineWidth = 2;
      ctx.strokeRect(GRID_OX + c * TILE + 2, GRID_OY + r * TILE + 2, TILE - 4, TILE - 4);
      if (this.selectedType) {
        const s = computeTowerStats({ type: this.selectedType, level: 1 });
        ctx.beginPath(); ctx.arc(p.x, p.y, s.range * (1 + this.techMods.rangeMul), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.stroke();
      }
    }
    // Range ring for selected tower
    if (this.selectedTower) {
      const s = this.effectiveStats(this.selectedTower);
      if (s && s.range) {
        ctx.beginPath(); ctx.arc(this.selectedTower.x, this.selectedTower.y, s.range, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.stroke();
      }
    }
    // Towers
    for (const t of this.towers) this._drawTower(ctx, t);
    // Hero
    if (this.hero) this._drawHero(ctx);
    // Enemies
    for (const e of this.enemies) this._drawEnemy(ctx, e);
    // Projectiles
    for (const p of this.projectiles) {
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.type === 'cannon' || p.type === 'mortar' ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
    }
    // Lightning bolts
    for (const b of this.bolts) {
      ctx.strokeStyle = 'rgba(167,139,250,' + Math.min(1, b.ttl * 6) + ')';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      b.pts.forEach((pt, i) => { if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y); });
      ctx.stroke();
    }
    // Meteor targeting crosshair
    if (this.meteorTarget) {
      ctx.strokeStyle = '#fb923c'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(this.hoverTile ? tileCenter(this.hoverTile.c, this.hoverTile.r).x : W / 2, this.hoverTile ? tileCenter(this.hoverTile.c, this.hoverTile.r).y : 200, 85, 0, Math.PI * 2); ctx.stroke();
      this._text(ctx, 'CLICK A TARGET FOR METEOR STRIKE', W / 2, 70, 15, '#fb923c');
    }
    this._renderHUD(ctx);
    this._renderPalette(ctx);
    if (this.selectedTower) this._renderTowerPanel(ctx);
  };

  G._drawTower = function tower(ctx, t) {
    const s = computeTowerStats(t);
    const def = TOWER_DEFS[t.type];
    // Base
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(t.x, t.y + 12, 16, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = def.color;
    if (t.type === 'golem') {
      ctx.fillRect(t.x - 13, t.y - 16, 26, 30);
      ctx.fillStyle = '#57534e'; ctx.fillRect(t.x - 9, t.y - 24, 18, 10);
      // HP bar
      ctx.fillStyle = '#1f2937'; ctx.fillRect(t.x - 16, t.y - 30, 32, 5);
      ctx.fillStyle = '#4ade80'; ctx.fillRect(t.x - 16, t.y - 30, 32 * Math.max(0, t.hp / t.maxHp), 5);
    } else if (t.type === 'beacon') {
      ctx.beginPath(); ctx.arc(t.x, t.y, 12, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fef08a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(t.x, t.y, 18 + Math.sin(this.time * 3) * 2, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(t.x, t.y, 13, 0, Math.PI * 2); ctx.fill();
      // Barrel toward target
      ctx.save();
      ctx.translate(t.x, t.y); ctx.rotate(t.angle || 0);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, -3, 18, 6);
      ctx.restore();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(t.x, t.y, 5, 0, Math.PI * 2); ctx.fill();
    }
    // Level pips
    ctx.fillStyle = '#fff';
    for (let i = 0; i < (t.level || 1); i++) ctx.fillRect(t.x - 10 + i * 5, t.y + 16, 3, 3);
    if (t.capstone) this._text(ctx, '★', t.x + 14, t.y - 14, 12, '#fbbf24');
    if (t.flash > 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.arc(t.x, t.y, 15, 0, Math.PI * 2); ctx.fill();
    }
  };

  G._drawHero = function hero(ctx) {
    const h = this.hero;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(h.x, h.y + 12, 14, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = this._heroSelected ? '#c4b5fd' : '#a78bfa';
    ctx.beginPath(); ctx.arc(h.x, h.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath(); ctx.arc(h.x, h.y - 3, 6, 0, Math.PI * 2); ctx.fill();
    this._text(ctx, '⚔', h.x, h.y + 2, 13, '#fff');
    // HP bar + level
    ctx.fillStyle = '#1f2937'; ctx.fillRect(h.x - 16, h.y - 26, 32, 5);
    ctx.fillStyle = '#a78bfa'; ctx.fillRect(h.x - 16, h.y - 26, 32 * Math.max(0, h.hp / h.maxHp), 5);
    this._text(ctx, 'Lv' + h.level, h.x, h.y - 34, 10, '#e9d5ff');
    if (this.time < h.rallyUntil) {
      ctx.strokeStyle = 'rgba(167,139,250,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(h.x, h.y, 170, 0, Math.PI * 2); ctx.stroke();
    }
  };

  G._drawEnemy = function enemy(ctx, e) {
    const base = ENEMY_TYPES[e.type];
    const bob = e.flying ? 0 : Math.sin(this.time * 8 + e.wobble) * 1.5;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(e.x, e.y + e.r, e.r * 0.8, e.r * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = e.flash > 0 ? '#ffffff' : base.color;
    if (e.type === 'boss') {
      ctx.fillRect(e.x - 16, e.y - 16 + bob, 32, 32);
      ctx.fillStyle = '#7f1d1d'; ctx.fillRect(e.x - 10, e.y - 24 + bob, 20, 8);
      this._text(ctx, '♛', e.x, e.y + bob, 18, '#fff');
    } else if (e.flying) {
      ctx.beginPath(); ctx.ellipse(e.x, e.y + bob, 13, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath(); ctx.ellipse(e.x - 8, e.y - 4 + bob, 8, 3, -0.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(e.x + 8, e.y - 4 + bob, 8, 3, 0.5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(e.x, e.y + bob, e.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath(); ctx.arc(e.x - 4, e.y - 3 + bob, 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(e.x + 4, e.y - 3 + bob, 2.5, 0, Math.PI * 2); ctx.fill();
      if (e.type === 'armored') { ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(e.x, e.y + bob, e.r - 2, 0, Math.PI * 2); ctx.stroke(); }
      if (e.type === 'shielded') { ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(e.x, e.y + bob, e.r + 2, 0, Math.PI * 2); ctx.stroke(); }
      if (e.type === 'healer') this._text(ctx, '+', e.x, e.y + bob, 14, '#052e16');
      if (e.type === 'splitter') this._text(ctx, '✦', e.x, e.y + bob, 12, '#fff');
    }
    // Slow tint
    if (this.time < e.slowUntil) {
      ctx.strokeStyle = 'rgba(125,211,252,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(e.x, e.y + bob, e.r + 3, 0, Math.PI * 2); ctx.stroke();
    }
    // HP bar (only when hurt)
    if (e.hp < e.maxHp) {
      const w = e.r * 2;
      ctx.fillStyle = '#1f2937'; ctx.fillRect(e.x - w / 2, e.y - e.r - 9, w, 4);
      ctx.fillStyle = e.type === 'boss' ? '#ef4444' : '#4ade80';
      ctx.fillRect(e.x - w / 2, e.y - e.r - 9, w * Math.max(0, e.hp / e.maxHp), 4);
    }
  };

  G._renderHUD = function hud(ctx) {
    const W = this.W;
    ctx.fillStyle = 'rgba(15,23,42,0.92)';
    ctx.fillRect(0, 0, W, 46);
    ctx.fillStyle = '#fbbf24';
    this._text(ctx, '◉ ' + this.gold + 'g', 70, 24, 17, '#fbbf24', 'left');
    this._text(ctx, '❤ ' + this.lives, 190, 24, 17, '#f87171', 'left');
    const waveLabel = this.mode === 'endless'
      ? 'Wave ' + (this.waveIndex + 1) + ' (Endless)'
      : 'Wave ' + (this.waveIndex + 1) + ' / 10';
    this._text(ctx, waveLabel, 330, 24, 16, '#fff', 'left');
    const remaining = this.enemies.length + this.spawnQueue.length;
    // The wave label grows with the wave number in endless mode, so place
    // the enemy count after its measured width instead of at a fixed x.
    ctx.font = '900 16px "Arial Black", system-ui, sans-serif';
    const enemiesX = 330 + ctx.measureText(waveLabel).width + 18;
    this._text(ctx, this.phase === 'wave' ? 'Enemies: ' + remaining : '— build phase —', enemiesX, 24, 14, '#cbd5e1', 'left');
    // Wave preview (next wave composition)
    const prev = this.wavePreview(this.waveIndex + 1);
    if (prev && this.phase === 'build') {
      const parts = prev.groups.map((g) => ENEMY_TYPES[g.type].name + ' x' + g.count);
      this._text(ctx, 'Next: ' + parts.join('  '), 500, 40, 11, '#94a3b8', 'left', 600);
    }
    this._btn(ctx, this.ui.speedBtn, this.speed + 'x', '#22d3ee');
    this._btn(ctx, this.ui.helpBtn, '? HELP', '#94a3b8');
    this._btn(ctx, this.ui.pauseBtn, 'II PAUSE', '#94a3b8');
  };

  G._renderPalette = function palette(ctx) {
    const H = this.H;
    ctx.fillStyle = 'rgba(15,23,42,0.95)';
    ctx.fillRect(0, H - 104, this.W, 104);
    for (let i = 0; i < TOWER_ORDER.length; i++) {
      const type = TOWER_ORDER[i];
      const def = TOWER_DEFS[type];
      const r = this.ui.palette[i];
      const sel = this.selectedType === type;
      const afford = this.gold >= def.cost;
      ctx.fillStyle = sel ? 'rgba(251,191,36,0.3)' : 'rgba(255,255,255,0.06)';
      this._rr(ctx, r.x, r.y, r.w, r.h, 10); ctx.fill();
      ctx.strokeStyle = sel ? '#fbbf24' : 'rgba(255,255,255,0.2)';
      ctx.lineWidth = sel ? 2.5 : 1;
      this._rr(ctx, r.x, r.y, r.w, r.h, 10); ctx.stroke();
      ctx.globalAlpha = afford ? 1 : 0.45;
      ctx.fillStyle = def.color;
      ctx.beginPath(); ctx.arc(r.x + r.w / 2, r.y + 24, 11, 0, Math.PI * 2); ctx.fill();
      this._text(ctx, (i + 1) + ' ' + def.short, r.x + r.w / 2, r.y + 50, 12, '#fff');
      this._text(ctx, def.cost + 'g', r.x + r.w / 2, r.y + 68, 12, '#fbbf24');
      this._text(ctx, def.antiAir ? '✈ anti-air' : def.buff ? 'buff' : def.blocks ? 'blocks' : '', r.x + r.w / 2, r.y + 84, 9, '#94a3b8', 'center', 600);
      ctx.globalAlpha = 1;
    }
    // Hero abilities
    const h = this.hero;
    const mCd = h ? Math.ceil(h.meteorCd) : 0;
    const rCd = h ? Math.ceil(h.rallyCd) : 0;
    this._btn(ctx, this.ui.meteorBtn, mCd > 0 ? 'METEOR ' + mCd + 's' : 'Q METEOR', mCd > 0 ? '#64748b' : '#fb923c', mCd <= 0 && this.phase === 'wave');
    this._btn(ctx, this.ui.rallyBtn, rCd > 0 ? 'RALLY ' + rCd + 's' : 'E RALLY', rCd > 0 ? '#64748b' : '#a78bfa', rCd <= 0);
    // Start wave / status
    const sb = this.ui.startBtn;
    if (this.phase === 'build') {
      this._btn(ctx, sb, '▶ START\nWAVE ' + (this.waveIndex + 1), '#a3e635');
    } else if (this.phase === 'wave') {
      ctx.fillStyle = 'rgba(248,113,113,0.9)';
      this._rr(ctx, sb.x, sb.y, sb.w, sb.h, 10); ctx.fill();
      this._text(ctx, 'WAVE ' + (this.waveIndex + 1), sb.x + sb.w / 2, sb.y + 34, 14, '#fff');
      this._text(ctx, 'IN PROGRESS', sb.x + sb.w / 2, sb.y + 58, 11, '#fff', 'center', 700);
    } else {
      ctx.fillStyle = 'rgba(163,230,53,0.9)';
      this._rr(ctx, sb.x, sb.y, sb.w, sb.h, 10); ctx.fill();
      this._text(ctx, 'WAVE CLEAR!', sb.x + sb.w / 2, sb.y + 46, 13, '#0f172a');
    }
  };

  G._renderTowerPanel = function panel(ctx) {
    const t = this.selectedTower;
    if (!t) return;
    const p = this.ui.towerPanel;
    const def = TOWER_DEFS[t.type];
    const s = this.effectiveStats(t);
    ctx.fillStyle = 'rgba(15,23,42,0.96)';
    this._rr(ctx, p.x, p.y, p.w, p.h, 12); ctx.fill();
    ctx.strokeStyle = def.color; ctx.lineWidth = 2;
    this._rr(ctx, p.x, p.y, p.w, p.h, 12); ctx.stroke();
    this._text(ctx, def.name + '  Lv' + t.level, p.x + 12, p.y + 20, 15, '#fff', 'left');
    this._text(ctx, '✕', p.x + p.w - 14, p.y + 14, 14, '#94a3b8');
    const lines = s.buff
      ? ['Buff: +' + Math.round(s.buffDmg * 100) + '% dmg, +' + Math.round(s.buffRate * 100) + '% speed', 'Range: ' + s.range, 'Kills: ' + (t.kills || 0)]
      : ['Damage: ' + s.dmg + (s.crit ? '  (crit ' + Math.round(s.crit * 100) + '%)' : ''),
         'Range: ' + s.range + '  •  Rate: ' + s.rate.toFixed(1) + '/s',
         (s.splash ? 'Splash: ' + s.splash + '  ' : '') + (s.chain ? 'Chain: ' + s.chain + '  ' : '') + (s.targets > 1 ? 'Targets: ' + s.targets : ''),
         'Paths: ' + def.paths[0].name + ' ' + (t.pathA || 0) + '/3  •  ' + def.paths[1].name + ' ' + (t.pathB || 0) + '/3',
         'Kills: ' + (t.kills || 0) + (t.maxHp ? '  •  HP: ' + Math.max(0, Math.round(t.hp)) + '/' + t.maxHp : '')];
    lines.forEach((l, i) => { if (l.trim()) this._text(ctx, l, p.x + 12, p.y + 46 + i * 17, 11, '#cbd5e1', 'left', 600); });
    const upMul = this.techMods.upgradeMul;
    const cL = Math.round(upgradeCost(t, 'level') * upMul);
    const cA = Math.round(upgradeCost(t, 'pathA') * upMul);
    const cB = Math.round(upgradeCost(t, 'pathB') * upMul);
    const cC = Math.round(upgradeCost(t, 'capstone') * upMul);
    this._btn(ctx, p.upLevel, t.level >= 5 ? 'MAX LEVEL' : 'Lv UP ' + cL + 'g', t.level >= 5 ? '#64748b' : '#a3e635', t.level < 5);
    const canCap = t.level >= 4 && ((t.pathA || 0) >= 3 || (t.pathB || 0) >= 3) && !t.capstone;
    this._btn(ctx, p.cap, t.capstone ? '★ ' + def.capstone.name : canCap ? '★ CAP ' + cC + 'g' : '★ CAP (Lv4+3★)', canCap || t.capstone ? '#fbbf24' : '#64748b', canCap || t.capstone);
    this._btn(ctx, p.upA, def.paths[0].name + ' ' + (t.pathA || 0) + '/3 · ' + cA + 'g', (t.pathA || 0) >= 3 ? '#64748b' : '#22d3ee', (t.pathA || 0) < 3);
    this._btn(ctx, p.upB, def.paths[1].name + ' ' + (t.pathB || 0) + '/3 · ' + cB + 'g', (t.pathB || 0) >= 3 ? '#64748b' : '#22d3ee', (t.pathB || 0) < 3);
    this._text(ctx, 'Sell (70% refund)', p.x + 12, p.y + 192, 11, '#f87171', 'left', 700);
  };

  G._renderPause = function pause(ctx) {
    const W = this.W, H = this.H;
    ctx.fillStyle = 'rgba(2,6,23,0.78)'; ctx.fillRect(0, 0, W, H);
    this._text(ctx, 'PAUSED', W / 2, 190, 36, '#fff');
    this._text(ctx, this.map().name + ' — Wave ' + (this.waveIndex + 1) + ' — ' + this.kills + ' kills', W / 2, 226, 14, '#cbd5e1', 'center', 600);
    this._btn(ctx, this.ui.resumeBtn, '▶ RESUME', '#a3e635');
    this._btn(ctx, this.ui.restartBtn, '↻ RESTART RUN', '#22d3ee');
    this._btn(ctx, this.ui.quitBtn, 'QUIT TO TITLE', '#94a3b8');
  };

  G._renderVictory = function victory(ctx) {
    const W = this.W, H = this.H;
    ctx.fillStyle = 'rgba(2,6,23,0.82)'; ctx.fillRect(0, 0, W, H);
    this._text(ctx, '🏆 CITADEL HELD!', W / 2, 170, 36, '#fbbf24');
    this._text(ctx, this.map().name + ' campaign complete — all 10 waves broken upon your walls.', W / 2, 214, 15, '#e2e8f0', 'center', 600);
    const s = this.getRunSummary();
    this._text(ctx, 'Score: ' + s.score + '   •   Kills: ' + this.kills + '   •   Lives left: ' + this.lives, W / 2, 260, 16, '#fff');
    this._text(ctx, '+3 Relics earned!   •   +' + this.xpEarned + ' XP   •   +' + this.shardsEarned + ' Shards', W / 2, 296, 15, '#a3e635');
    this._text(ctx, 'Seed: ' + this.seed + '   •   Time: ' + s.durationSec + 's', W / 2, 330, 13, '#94a3b8', 'center', 600);
    this._btn(ctx, this.ui.againBtn, '↻ PLAY AGAIN', '#a3e635');
    this._btn(ctx, this.ui.menuBtn, 'TITLE SCREEN', '#94a3b8');
  };

  G._renderGameOver = function over(ctx) {
    const W = this.W, H = this.H;
    ctx.fillStyle = 'rgba(2,6,23,0.85)'; ctx.fillRect(0, 0, W, H);
    this._text(ctx, 'THE KEEP HAS FALLEN', W / 2, 170, 34, '#f87171');
    this._text(ctx, this.map().name + ' — the siege broke through on Wave ' + (this.waveIndex + 1) + '.', W / 2, 214, 15, '#e2e8f0', 'center', 600);
    const s = this.getRunSummary();
    this._text(ctx, 'Score: ' + s.score + '   •   Kills: ' + this.kills + '   •   Waves cleared: ' + this.wavesCleared, W / 2, 260, 16, '#fff');
    this._text(ctx, '+' + this.xpEarned + ' XP   •   +' + this.shardsEarned + ' Shards', W / 2, 296, 15, '#a3e635');
    this._text(ctx, 'Seed: ' + this.seed + '   •   Time: ' + s.durationSec + 's', W / 2, 330, 13, '#94a3b8', 'center', 600);
    this._btn(ctx, this.ui.againBtn, '↻ TRY AGAIN', '#a3e635');
    this._btn(ctx, this.ui.menuBtn, 'TITLE SCREEN', '#94a3b8');
  };

  return G;
}
