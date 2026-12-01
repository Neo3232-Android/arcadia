// Iron Halo — 2D fighting game for ARCADIA.
// Deterministic 60 Hz frame simulation: startup/active/recovery, hitboxes &
// hurtboxes, hitstun/blockstun, hitstop, pushback, input buffering (~6f),
// cancel windows, combo scaling, throws + throw-tech, dodge/roll, block
// (stand/crouch), jump attacks, air dash. Halo meter: EX moves (25%),
// cancels (50%), supers (100%), combo-breaker burst (100% while being hit).
// 8 original fighters as procedural skeletal rigs (no sprites, no art).
// Modes: Arcade ladder + rival + 2-phase boss, local Versus, Survival,
// Training (hitboxes, frame data, dummy record/playback), Combo Trials.
// AI: 5 tiers, behaviour-tree style, fed through the SAME virtual inputs
// and frame data as the player (no cheats, per-tier reaction delays).
// Headless AI-vs-AI balance sim exported as simulateMatch (Node-safe).
import { createParticles, createShake, tween, easings } from '../engine/particles.js';
import { makeRng } from '../engine/rng.js';

export const STAGE_HALF = 420;      // stage half-width (world px)
export const GROUND_Y = 0;          // fighters stand at y = 0 (y grows upward)
export const ROUND_TIME = 99;       // seconds per round
export const MAX_METER = 100;
export const GRAVITY = 0.85;
export const JUMP_VEL = 16.5;

// ---------------------------------------------------------------------------
// Fighters
// ---------------------------------------------------------------------------
// Move fields: id, name, input, startup, active, recovery, damage, range,
// type ('mid'|'low'|'overhead'|'grab'), kind ('strike'|'projectile'|'grab'|'counter'|'trap'|'dash'|'super'),
// height band used for hitbox placement, knockback.
function mv(id, name, input, startup, active, recovery, damage, range, type, kind, extra = {}) {
  return { id, name, input, startup, active, recovery, damage, range, type, kind,
    height: extra.height || 'mid', knockback: extra.knockback || 6, chip: extra.chip ?? 4,
    projSpeed: extra.projSpeed || 0, ...extra };
}

// Normal-move template set; cfg tunes a fighter's normals.
function normals(cfg) {
  const s = cfg.startup || 1, d = cfg.dmg || 1, r = cfg.range || 1;
  return [
    mv('light', 'Jab', 'light', Math.max(3, Math.round(5 * s)), 3, 7, Math.round(42 * d), Math.round(62 * r), 'mid', 'strike'),
    mv('heavy', 'Roundhouse', 'heavy', Math.round(11 * s), 4, 16, Math.round(78 * d), Math.round(78 * r), 'mid', 'strike', { knockback: 10 }),
    mv('crouchLight', 'Low Jab', 'crouchLight', Math.max(3, Math.round(6 * s)), 3, 8, Math.round(38 * d), Math.round(58 * r), 'low', 'strike'),
    mv('crouchHeavy', 'Sweep', 'crouchHeavy', Math.round(14 * s), 4, 20, Math.round(92 * d), Math.round(84 * r), 'low', 'strike', { knockback: 12 }),
    mv('jumpLight', 'Air Jab', 'jumpLight', Math.max(3, Math.round(5 * s)), 6, 0, Math.round(40 * d), Math.round(60 * r), 'overhead', 'strike'),
    mv('jumpHeavy', 'Air Slam', 'jumpHeavy', Math.round(9 * s), 6, 0, Math.round(85 * d), Math.round(76 * r), 'overhead', 'strike', { knockback: 10 }),
    mv('throw', 'Throw', 'throw', 3, 2, 12, Math.round(90 * d), Math.round(54 * r), 'grab', 'grab', { knockback: 14 }),
  ];
}

function buildFighter(o) {
  const moves = [...normals(o.cfg || {}), ...o.specials];
  return { id: o.id, name: o.name, archetype: o.archetype, title: o.title,
    palette: o.palette, costumes: o.costumes,
    stats: { hp: o.hp || 1000, walk: o.walk || 3.2, jump: o.jump || 1, dmg: o.dmg || 1,
      meter: o.meter || 1, defense: o.defense || 1, speed: o.speed || 1 },
    moves, rival: o.rival, blurb: o.blurb };
}

const C = (primary, secondary, accent, skin) => ({ primary, secondary, accent, skin });
export const FIGHTERS = [
  buildFighter({ id: 'kael', name: 'Kael Voss', archetype: 'rushdown', title: 'Blitz Fang',
    blurb: 'A street brawler who never stops moving. Fast jabs, relentless pressure.',
    palette: C('#f59e0b', '#1f2937', '#fde68a', '#e8b98a'), hp: 1000, walk: 3.5, dmg: 0.85, speed: 1.15,
    cfg: { startup: 0.85, dmg: 0.9, range: 0.95 }, rival: 'nyx',
    costumes: [C('#f59e0b', '#1f2937', '#fde68a', '#e8b98a'), C('#22d3ee', '#0f172a', '#a5f3fc', '#c98d5f'), C('#a78bfa', '#111827', '#ddd6fe', '#8a5a3b')],
    specials: [
      mv('special1', 'Falcon Rush', 'special1', 12, 5, 18, 90, 135, 'mid', 'dash', { knockback: 14 }),
      mv('special2', 'Rising Talon', 'special2', 8, 5, 20, 120, 72, 'mid', 'strike', { height: 'high', knockback: 16 }),
      mv('super', 'Storm of Talons', 'super', 9, 10, 30, 280, 220, 'mid', 'super', { knockback: 22 }),
    ] }),
  buildFighter({ id: 'mira', name: 'Mira Solen', archetype: 'zoner', title: 'Ember Choir',
    blurb: 'Keeps you at arm\'s length with fire. Zone, punish, repeat.',
    palette: C('#ef4444', '#450a0a', '#fca5a5', '#f0c8a0'), hp: 950, walk: 3.0, dmg: 1.03, speed: 0.95,
    cfg: { startup: 1.0, dmg: 0.97, range: 1.1 }, rival: 'sera',
    costumes: [C('#ef4444', '#450a0a', '#fca5a5', '#f0c8a0'), C('#f472b6', '#3b0764', '#fbcfe8', '#e8b98a'), C('#fb923c', '#431407', '#fed7aa', '#c98d5f')],
    specials: [
      mv('special1', 'Ember Bolt', 'special1', 16, 3, 20, 85, 999, 'mid', 'projectile', { projSpeed: 8 }),
      mv('special2', 'Flame Wall', 'special2', 18, 3, 24, 110, 999, 'mid', 'projectile', { projSpeed: 4.5 }),
      mv('super', 'Inferno Choir', 'super', 12, 10, 30, 300, 999, 'mid', 'super', { projSpeed: 9 }),
    ] }),
  buildFighter({ id: 'brakk', name: 'Brakk Ironhold', archetype: 'grappler', title: 'Stonehold',
    blurb: 'A walking wall. Slow, huge, and once he grabs you the round is over.',
    palette: C('#94a3b8', '#1e293b', '#e2e8f0', '#b98a5f'), hp: 1250, walk: 3.4, dmg: 1.3, speed: 0.85,
    cfg: { startup: 0.95, dmg: 1.2, range: 1.05 }, rival: 'ren',
    costumes: [C('#94a3b8', '#1e293b', '#e2e8f0', '#b98a5f'), C('#65a30d', '#1a2e05', '#d9f99d', '#8a5a3b'), C('#b45309', '#451a03', '#fde68a', '#c98d5f')],
    specials: [
      mv('special1', 'Iron Grasp', 'special1', 10, 3, 22, 150, 95, 'grab', 'grab', { knockback: 16 }),
      mv('special2', 'Quake Slam', 'special2', 15, 5, 26, 140, 92, 'low', 'strike', { knockback: 18 }),
      mv('super', "Titan's Verdict", 'super', 12, 4, 30, 320, 96, 'grab', 'super', { knockback: 24 }),
    ] }),
  buildFighter({ id: 'nyx', name: 'Nyx Vey', archetype: 'trickster', title: 'Veilstep',
    blurb: 'Fights from everywhere at once. Teleport dashes and a mirror counter.',
    palette: C('#a78bfa', '#1e1b4b', '#ddd6fe', '#d9a06b'), hp: 950, walk: 3.3, dmg: 0.94, speed: 1.1,
    cfg: { startup: 0.95, dmg: 1.0, range: 0.95 }, rival: 'kael',
    costumes: [C('#a78bfa', '#1e1b4b', '#ddd6fe', '#d9a06b'), C('#22d3ee', '#082f49', '#a5f3fc', '#e8b98a'), C('#f472b6', '#500724', '#fbcfe8', '#c98d5f')],
    specials: [
      mv('special1', 'Veil Step', 'special1', 10, 5, 16, 80, 150, 'mid', 'dash', { knockback: 12 }),
      mv('special2', 'Mirror Strike', 'special2', 4, 28, 10, 150, 80, 'mid', 'counter', { knockback: 18 }),
      mv('super', 'Thousand Cuts', 'super', 8, 12, 28, 290, 200, 'mid', 'super', { knockback: 20 }),
    ] }),
  buildFighter({ id: 'ren', name: 'Ren Okafor', archetype: 'all-rounder', title: 'Balanced Blade',
    blurb: 'No weaknesses, no gimmicks. Honest fundamentals, sharpened to a point.',
    palette: C('#22d3ee', '#0c4a6e', '#a5f3fc', '#c98d5f'), hp: 1000, walk: 3.2, dmg: 0.9, speed: 1.0,
    cfg: { startup: 1.0, dmg: 0.9, range: 1.0 }, rival: 'brakk',
    costumes: [C('#22d3ee', '#0c4a6e', '#a5f3fc', '#c98d5f'), C('#a3e635', '#1a2e05', '#d9f99d', '#e8b98a'), C('#f59e0b', '#451a03', '#fde68a', '#8a5a3b')],
    specials: [
      mv('special1', 'Crescent Arc', 'special1', 17, 3, 18, 95, 999, 'mid', 'projectile', { projSpeed: 7.5 }),
      mv('special2', 'Rising Arc', 'special2', 9, 5, 20, 115, 74, 'mid', 'strike', { height: 'high', knockback: 16 }),
      mv('super', 'Arc Finale', 'super', 9, 10, 28, 280, 220, 'mid', 'super', { knockback: 22 }),
    ] }),
  buildFighter({ id: 'sera', name: 'Sera Quill', archetype: 'glass cannon', title: 'Glass Requiem',
    blurb: 'Fragile as spun glass, hits like a falling chandelier. Do not get touched.',
    palette: C('#f472b6', '#500724', '#fbcfe8', '#f0c8a0'), hp: 920, walk: 3.2, dmg: 0.93, speed: 1.08,
    cfg: { startup: 0.9, dmg: 0.88, range: 1.0 }, rival: 'mira',
    costumes: [C('#f472b6', '#500724', '#fbcfe8', '#f0c8a0'), C('#a78bfa', '#1e1b4b', '#ddd6fe', '#e8b98a'), C('#ef4444', '#450a0a', '#fca5a5', '#c98d5f')],
    specials: [
      mv('special1', 'Glass Shard', 'special1', 16, 3, 16, 95, 999, 'mid', 'projectile', { projSpeed: 7.5 }),
      mv('special2', 'Shatter Rush', 'special2', 11, 5, 18, 100, 130, 'mid', 'dash', { knockback: 16 }),
      mv('super', 'Requiem Burst', 'super', 8, 10, 28, 260, 230, 'mid', 'super', { knockback: 24 }),
    ] }),
  buildFighter({ id: 'dorian', name: 'Dorian Hale', archetype: 'counter-fighter', title: 'Mirror Guard',
    blurb: 'Every blow you throw is a blow he returns. Patience is his weapon.',
    palette: C('#a3e635', '#1a2e05', '#d9f99d', '#8a5a3b'), hp: 1000, walk: 3.4, dmg: 1.18, speed: 0.98,
    cfg: { startup: 0.9, dmg: 1.18, range: 1.0 }, rival: 'pip',
    costumes: [C('#a3e635', '#1a2e05', '#d9f99d', '#8a5a3b'), C('#f59e0b', '#451a03', '#fde68a', '#e8b98a'), C('#22d3ee', '#082f49', '#a5f3fc', '#c98d5f')],
    specials: [
      mv('special1', 'Mirror Riposte', 'special1', 4, 30, 8, 190, 80, 'mid', 'counter', { knockback: 20 }),
      mv('special2', 'Aegis Rush', 'special2', 12, 5, 18, 125, 150, 'mid', 'dash', { knockback: 14 }),
      mv('super', 'Perfect Mirror', 'super', 6, 12, 26, 300, 210, 'mid', 'super', { knockback: 22 }),
    ] }),
  buildFighter({ id: 'pip', name: 'Pip Marlowe', archetype: 'setplay', title: 'Gadgeteer',
    blurb: 'Wins the fight before it starts. Traps, drones, and a very unfair toolkit.',
    palette: C('#fbbf24', '#451a03', '#fde68a', '#e8b98a'), hp: 950, walk: 3.2, dmg: 1.0, speed: 1.0,
    cfg: { startup: 1.0, dmg: 1.0, range: 1.0 }, rival: 'dorian',
    costumes: [C('#fbbf24', '#451a03', '#fde68a', '#e8b98a'), C('#34d399', '#022c22', '#a7f3d0', '#c98d5f'), C('#f472b6', '#500724', '#fbcfe8', '#8a5a3b')],
    specials: [
      mv('special1', 'Spark Trap', 'special1', 14, 3, 20, 100, 120, 'mid', 'trap', { knockback: 12 }),
      mv('special2', 'Bolt Drone', 'special2', 12, 3, 18, 90, 999, 'mid', 'projectile', { projSpeed: 6.5 }),
      mv('super', 'Overload Field', 'super', 10, 10, 28, 280, 260, 'mid', 'super', { knockback: 22 }),
    ] }),
];

export const FIGHTER_MAP = Object.fromEntries(FIGHTERS.map((f) => [f.id, f]));

// Arcade boss: NOT a selectable fighter. Two phases (phase 2 below 50% HP).
export const WARDEN = buildFighter({ id: 'warden', name: 'The Warden', archetype: 'boss', title: 'Keeper of the Halo',
  blurb: 'The final gate. Two phases, no mercy.',
  palette: C('#e2e8f0', '#0f172a', '#f87171', '#9a8a7a'), hp: 1400, walk: 3.0, dmg: 1.1, speed: 1.0,
  cfg: { startup: 1.0, dmg: 1.1, range: 1.1 }, rival: null,
  costumes: [C('#e2e8f0', '#0f172a', '#f87171', '#9a8a7a')],
  specials: [
    mv('special1', 'Halo Judgement', 'special1', 13, 4, 18, 120, 999, 'mid', 'projectile', { projSpeed: 7 }),
    mv('special2', 'Warden Slam', 'special2', 16, 5, 24, 150, 100, 'low', 'strike', { knockback: 20 }),
    mv('super', 'Iron Verdict', 'super', 10, 12, 28, 330, 240, 'mid', 'super', { knockback: 26 }),
  ] });

export const STAGES = [
  { id: 'dojo', name: 'Neon Dojo', sky: ['#0b1026', '#1e1b4b'], floor: '#111827', accent: '#22d3ee', ambient: 'dust', desc: 'Paper lanterns hum over polished wood.' },
  { id: 'rooftop', name: 'Rain Rooftop', sky: ['#0f172a', '#334155'], floor: '#1e293b', accent: '#38bdf8', ambient: 'rain', desc: 'Rain hammers the rooftop neon.' },
  { id: 'foundry', name: 'The Foundry', sky: ['#1c0a00', '#451a03'], floor: '#292524', accent: '#fb923c', ambient: 'embers', desc: 'Molten light, hammered steel.' },
  { id: 'bridge', name: 'Sky Bridge', sky: ['#312e81', '#0ea5e9'], floor: '#1e1b4b', accent: '#a78bfa', ambient: 'dust', desc: 'A bridge between storm clouds.' },
  { id: 'junkyard', name: 'Junkyard', sky: ['#111827', '#3f3f46'], floor: '#27272a', accent: '#a3e635', ambient: 'sparks', desc: 'Scrap towers lean over the pit.' },
  { id: 'void', name: 'Void Arena', sky: ['#000000', '#1e1b4b'], floor: '#0f172a', accent: '#f472b6', ambient: 'stars', desc: 'Nowhere. The Halo burns here.' },
];

// 10 combo trials per character (move-id sequences; meter is refilled in trials).
export const TRIAL_TEMPLATES = [
  { name: 'Warm-Up', seq: ['light', 'light'] },
  { name: 'Heavy Finish', seq: ['light', 'heavy'] },
  { name: 'Low Sweep', seq: ['crouchLight', 'crouchHeavy'] },
  { name: 'Air Raid', seq: ['jumpHeavy', 'light', 'heavy'] },
  { name: 'Special Link', seq: ['light', 'light', 'special1'] },
  { name: 'Heavy Special', seq: ['heavy', 'special1'] },
  { name: 'Charge Combo', seq: ['light', 'heavy', 'special2'] },
  { name: 'Low Special', seq: ['crouchLight', 'special2'] },
  { name: 'Super Finish', seq: ['light', 'heavy', 'super'] },
  { name: 'Throw Mix', seq: ['heavy', 'throw'] },
];

export const AI_TIERS = {
  1: { name: 'Beginner', reaction: 20, aggression: 0.35, punish: 0.15, mixup: 0.1, read: 0, burst: 0, ex: 0.05 },
  2: { name: 'Novice', reaction: 14, aggression: 0.5, punish: 0.35, mixup: 0.25, read: 0.1, burst: 0.1, ex: 0.1 },
  3: { name: 'Skilled', reaction: 9, aggression: 0.62, punish: 0.6, mixup: 0.45, read: 0.35, burst: 0.3, ex: 0.2 },
  4: { name: 'Expert', reaction: 6, aggression: 0.72, punish: 0.8, mixup: 0.6, read: 0.6, burst: 0.5, ex: 0.35 },
  5: { name: 'Master', reaction: 4, aggression: 0.8, punish: 0.95, mixup: 0.75, read: 0.85, burst: 0.7, ex: 0.5 },
};

// ---------------------------------------------------------------------------
// Deterministic fight simulation (shared by the live game and simulateMatch)
// ---------------------------------------------------------------------------
export function blankInput() {
  return { x: 0, y: 0, light: false, heavy: false, special: false, block: false,
    throw: false, ex: false, super: false, burst: false, cancel: false,
    qcf: false, charge: false, dashFwd: false, dashBack: false };
}

export function makeFighterState(def, side, x) {
  return {
    def, side, x, y: 0, vx: 0, vy: 0, facing: side === 0 ? 1 : -1,
    hp: def.stats.hp, maxHp: def.stats.hp, meter: 0,
    state: 'idle', stateFrame: 0, move: null, moveFrame: 0, moveHitDone: false,
    moveEx: false, hitstun: 0, blockstun: 0, hitstop: 0, invuln: 0,
    crouching: false, blocking: false, airDashUsed: false, jumped: false,
    chargeFrames: 0, buffer: [], hist: [], lastMoveId: null, lastMoveFrame: -999,
    combo: 0, comboTimer: 0, comboDamage: 0, damageDealt: 0, damageTaken: 0,
    roundsWon: 0, downed: 0, ko: false, burstUsed: false, phase: 1,
    throwTechWindow: 0, counterActive: false, superFlash: 0,
    repeatCount: 0, lastAttackId: null, timesHit: 0,
  };
}

export function createSim(defA, defB, opts = {}) {
  return {
    a: makeFighterState(defA, 0, -170),
    b: makeFighterState(defB, 1, 170),
    projectiles: [], traps: [], events: [], frame: 0,
    timerFrames: (opts.timerSeconds || ROUND_TIME) * 60,
    round: opts.round || 1, over: false, winner: null, winKind: 'ko',
    superFreeze: 0, shake: 0, rng: opts.rng || null,
  };
}

function fighterHurtbox(f) {
  const crouch = f.crouching || f.state === 'crouch';
  const h = f.y > 0 ? 120 : (crouch ? 100 : 150);
  const w = 46;
  return { x: f.x - w / 2, y: f.y, w, h };
}
function moveHitbox(f, move) {
  const range = move.range;
  const h = move.height === 'high' ? 60 : (move.height === 'low' ? 50 : 70);
  const yOff = move.height === 'low' ? 10 : (move.height === 'high' ? 90 : 45);
  const x0 = f.facing > 0 ? f.x + 10 : f.x - 10 - range;
  return { x: x0, y: f.y + yOff, w: range, h };
}
function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function moveOf(def, id) { return def.moves.find((m) => m.id === id) || null; }

// Motion-input detection from the fighter's direction history.
// hist entries: {x, y, frame}. QCF = down, down-forward, forward within 18f.
function detectQCF(f) {
  const h = f.hist;
  if (h.length < 3) return false;
  const now = f.hist[f.hist.length - 1].frame;
  let stage = 0; // 0 want down, 1 want down-fwd, 2 want fwd
  for (let i = h.length - 1; i >= 0 && now - h[i].frame <= 18; i--) {
    const d = h[i];
    if (stage === 0 && d.y === 1 && d.x === 0) stage = 1;
    else if (stage === 1 && d.y === 1 && d.x === 1) stage = 2;
    else if (stage === 2 && d.y === 0 && d.x === 1) return true;
  }
  return false;
}

function startMove(sim, f, move, opts = {}) {
  f.state = 'attack'; f.stateFrame = 0; f.move = move; f.moveFrame = 0;
  f.moveHitDone = false; f.moveEx = !!opts.ex; f.counterActive = false;
  f.lastMoveId = move.id; f.lastMoveFrame = sim.frame;
  if (f.lastAttackId === move.id) f.repeatCount++; else { f.lastAttackId = move.id; f.repeatCount = 1; }
  if (move.kind === 'dash' || move.kind === 'grab') { f.vx = f.facing * (opts.ex ? 13 : 10); }
  if (move.kind === 'super') {
    sim.superFreeze = 14; sim.events.push({ type: 'super', side: f.side, move: move.id });
    f.superFlash = 10;
  }
  if (move.kind === 'projectile' || move.kind === 'super') {
    // projectile spawns at the start of the active window (handled in step)
  }
  if (move.kind === 'trap') {
    sim.traps.push({ x: f.x + f.facing * 120, owner: f.side, arm: 12, dmg: move.damage, life: 360, move });
  }
  sim.events.push({ type: 'moveStart', side: f.side, move: move.id, ex: !!opts.ex });
}

function endMove(f) {
  f.state = f.crouching ? 'crouch' : 'idle'; f.stateFrame = 0; f.move = null;
  f.vx = 0; f.counterActive = false;
}

// Resolve which move an attack press should start. Returns move or null.
// simpleMode: direction + special = special, no motion required.
function resolveAttack(sim, f, inp, simpleMode) {
  const def = f.def;
  const airborne = f.y > 0;
  const crouch = f.crouching && !airborne;
  if (inp.throw) return moveOf(def, 'throw');
  if (inp.super) return moveOf(def, 'super');
  if (inp.special) {
    if (simpleMode) {
      if (inp.y === 1) return moveOf(def, 'special2');
      return moveOf(def, 'special1');
    }
    if (inp.qcf || detectQCF(f)) return moveOf(def, 'special1');
    if (inp.charge || f.chargeFrames >= 30) return moveOf(def, 'special2');
    // no motion yet: buffer the special and keep waiting for the motion
    return moveOf(def, 'special1'); // motionless special still fires (slow), motion is a bonus
  }
  if (airborne) return inp.heavy ? moveOf(def, 'jumpHeavy') : moveOf(def, 'jumpLight');
  if (crouch) return inp.heavy ? moveOf(def, 'crouchHeavy') : moveOf(def, 'crouchLight');
  return inp.heavy ? moveOf(def, 'heavy') : moveOf(def, 'light');
}

function isBlocking(f, opp) {
  if (f.y > 0 || f.state === 'attack' || f.state === 'hitstun' || f.state === 'blockstun') return false;
  // hold away from opponent, or hold the block button
  const away = f.facing > 0 ? -1 : 1;
  return f._heldBack === away || f._blockHeld === true;
}

// Apply a hit from attacker `atk` (move) onto defender `def`. Returns 'hit'|'block'|'counter'|'whiff'|'tech'.
function applyHit(sim, atk, def, move, isProjectile = false) {
  const dmgScale = Math.max(0.35, 1 - 0.12 * Math.max(0, atk.combo - 0));
  // Counter stance: defender eats the hit and answers it.
  if (def.state === 'attack' && def.move && def.move.kind === 'counter' &&
      def.moveFrame >= def.move.startup && def.moveFrame < def.move.startup + def.move.active &&
      move.kind !== 'grab' && move.kind !== 'super') {
    const cdmg = Math.round(def.move.damage * (def.moveEx ? 1.45 : 1));
    atk.hp = Math.max(0, atk.hp - cdmg);
    atk.damageTaken += cdmg; def.damageDealt += cdmg;
    atk.state = 'hitstun'; atk.stateFrame = 0; atk.hitstun = 18; atk.move = null;
    atk.x += (atk.x < def.x ? -1 : 1) * 40;
    def.counterActive = false; endMove(def);
    sim.events.push({ type: 'counter', side: def.side, damage: cdmg, x: def.x, y: def.y + 90 });
    sim.shake = Math.max(sim.shake, 0.5);
    return 'counter';
  }
  // Throws / command grabs: unblockable, whiff on airborne or rolling targets.
  if (move.kind === 'grab' || move.type === 'grab') {
    if (def.y > 0 || def.invuln > 0) return 'whiff';
    if (def.throwTechWindow > 0) {
      sim.events.push({ type: 'tech', side: def.side, x: def.x, y: def.y + 90 });
      return 'tech';
    }
    const finalDmg = Math.round(move.damage * (atk.moveEx ? 1.45 : 1));
    def.hp = Math.max(0, def.hp - finalDmg);
    def.damageTaken += finalDmg; atk.damageDealt += finalDmg;
    def.state = 'hitstun'; def.stateFrame = 0; def.hitstun = 26; def.move = null;
    def.x += (def.x < atk.x ? -1 : 1) * 60;
    atk.meter = Math.min(MAX_METER, atk.meter + finalDmg * 0.08 * atk.def.stats.meter);
    def.meter = Math.min(MAX_METER, def.meter + finalDmg * 0.05 * def.def.stats.meter);
    atk.combo = 0;
    sim.events.push({ type: 'hit', side: def.side, damage: finalDmg, x: def.x, y: def.y + 90, heavy: true, move: move.id });
    sim.shake = Math.max(sim.shake, 0.45);
    atk.hitstop = Math.max(atk.hitstop, 5); def.hitstop = Math.max(def.hitstop, 5);
    return 'hit';
  }
  // Block check
  if (isBlocking(def, atk)) {
    const blockedLow = move.type === 'low' && !def.crouching;
    const blockedHigh = move.type === 'overhead' && def.crouching;
    if (!blockedLow && !blockedHigh) {
      const chip = Math.max(1, Math.round(move.chip));
      def.hp = Math.max(0, def.hp - chip);
      def.state = 'blockstun'; def.stateFrame = 0;
      def.blockstun = Math.round(8 + move.damage * 0.25); def.move = null;
      def.x += (def.x < atk.x ? -1 : 1) * (move.knockback * 0.5);
      atk.meter = Math.min(MAX_METER, atk.meter + 3);
      sim.events.push({ type: 'block', side: def.side, damage: chip, x: def.x, y: def.y + 90, move: move.id });
      atk.hitstop = Math.max(atk.hitstop, 2);
      return 'block';
    }
  }
  if (def.invuln > 0) return 'whiff';
  // Clean hit
  const raw = move.damage * (atk.moveEx ? 1.45 : 1) * atk.def.stats.dmg * (2 - def.def.stats.defense) * dmgScale;
  const dmg = Math.max(1, Math.round(raw));
  def.hp = Math.max(0, def.hp - dmg);
  def.damageTaken += dmg; atk.damageDealt += dmg;
  atk.combo += 1; atk.comboTimer = 90; atk.comboDamage += dmg;
  def.combo = 0; def.timesHit += 1;
  def.state = 'hitstun'; def.stateFrame = 0;
  def.hitstun = Math.round(10 + move.damage * 0.35); def.move = null;
  def.x += (def.x < atk.x ? -1 : 1) * move.knockback;
  atk.meter = Math.min(MAX_METER, atk.meter + dmg * 0.08 * atk.def.stats.meter);
  def.meter = Math.min(MAX_METER, def.meter + dmg * 0.05 * def.def.stats.meter);
  const hs = move.damage >= 80 ? 6 : (move.damage >= 60 ? 4 : 3);
  atk.hitstop = Math.max(atk.hitstop, hs); def.hitstop = Math.max(def.hitstop, hs);
  sim.events.push({ type: 'hit', side: def.side, damage: dmg, x: def.x, y: def.y + 90,
    heavy: move.damage >= 80, move: move.id, combo: atk.combo });
  if (move.damage >= 80) sim.shake = Math.max(sim.shake, 0.4);
  return 'hit';
}

function stepProjectiles(sim) {
  for (const p of sim.projectiles) {
    if (!p.alive) continue;
    p.x += p.vx; p.life--;
    if (p.life <= 0 || Math.abs(p.x) > STAGE_HALF + 80) { p.alive = false; continue; }
    const target = p.owner === 0 ? sim.b : sim.a;
    const src = p.owner === 0 ? sim.a : sim.b;
    const box = { x: p.x - 14, y: p.y - 14, w: 28, h: 28 };
    if (rectsOverlap(box, fighterHurtbox(target))) {
      p.alive = false;
      applyHit(sim, src, target, p.move, true);
      sim.events.push({ type: 'projHit', side: target.side, x: p.x, y: p.y });
    }
  }
  sim.projectiles = sim.projectiles.filter((p) => p.alive);
  for (const t of sim.traps) {
    t.life--; if (t.arm > 0) t.arm--;
    const target = t.owner === 0 ? sim.b : sim.a;
    const src = t.owner === 0 ? sim.a : sim.b;
    if (t.arm <= 0 && Math.abs(target.x - t.x) < 46 && target.y === 0) {
      t.life = 0;
      applyHit(sim, src, target, t.move, true);
      sim.events.push({ type: 'trapHit', side: target.side, x: t.x, y: 60 });
    }
  }
  sim.traps = sim.traps.filter((t) => t.life > 0);
}

// One fighter's frame. `inp` is the per-frame input struct (edges for attacks).
function stepFighter(sim, f, opp, inp, simpleMode) {
  f.stateFrame++;
  if (f.hitstop > 0) { f.hitstop--; return; }
  if (f.invuln > 0) f.invuln--;
  if (f.throwTechWindow > 0) f.throwTechWindow--;
  if (f.superFlash > 0) f.superFlash--;
  if (f.comboTimer > 0) { f.comboTimer--; if (f.comboTimer === 0) f.combo = 0; }
  // Boss phase 2
  if (f.def.id === 'warden' && f.phase === 1 && f.hp < f.maxHp * 0.5) {
    f.phase = 2; sim.events.push({ type: 'phase', side: f.side, x: f.x, y: f.y + 100 });
  }
  const phaseMul = f.phase === 2 ? 1.12 : 1;

  // --- states that lock control ---
  if (f.state === 'hitstun') {
    if (inp.burst && f.meter >= MAX_METER) {
      f.meter = 0; f.state = 'idle'; f.stateFrame = 0; f.hitstun = 0; f.burstUsed = true;
      opp.x += (opp.x < f.x ? -1 : 1) * 220; opp.state = 'hitstun'; opp.stateFrame = 0;
      opp.hitstun = 22; opp.move = null;
      sim.events.push({ type: 'burst', side: f.side, x: f.x, y: f.y + 90 });
      return;
    }
    if (--f.hitstun <= 0) { f.state = 'idle'; f.stateFrame = 0; }
    return;
  }
  if (f.state === 'blockstun') {
    if (--f.blockstun <= 0) { f.state = 'idle'; f.stateFrame = 0; }
    return;
  }
  if (f.state === 'downed') {
    if (--f.downed <= 0) { f.state = 'idle'; f.stateFrame = 0; }
    return;
  }
  if (f.state === 'roll' || f.state === 'dash') {
    if (f.stateFrame >= 14) { f.state = 'idle'; f.stateFrame = 0; f.vx = 0; }
    else f.x = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, f.x + f.vx));
    return;
  }

  // --- attack state ---
  if (f.state === 'attack' && f.move) {
    const move = f.move;
    const total = (move.startup + move.active + move.recovery) * (move.kind === 'counter' ? 1 : 1);
    f.moveFrame++;
    const inActive = f.moveFrame > move.startup && f.moveFrame <= move.startup + move.active;
    // Roman cancel: light+heavy during recovery, 50% meter
    if (inp.cancel && f.moveFrame > move.startup + move.active && f.meter >= 50) {
      f.meter -= 50; endMove(f);
      sim.events.push({ type: 'cancel', side: f.side, x: f.x, y: f.y + 90 });
      return;
    }
    // Cancel window: light -> heavy -> special (chain during active/recovery)
    if ((inp.light || inp.heavy || inp.special) && f.moveFrame > move.startup) {
      const chainOk = (f.move.id === 'light' && (inp.heavy || inp.special)) ||
        (f.move.id === 'crouchLight' && (inp.heavy || inp.special)) ||
        ((f.move.id === 'heavy' || f.move.id === 'crouchHeavy') && inp.special);
      if (chainOk && f.moveFrame <= move.startup + move.active + 6) {
        const next = resolveAttack(sim, f, inp, simpleMode);
        if (next && next.id !== f.move.id) { startMove(sim, f, next, { ex: inp.ex }); return; }
      }
    }
    if (inActive) {
      // Dash / lunging-grab moves carry the fighter forward during active frames.
      if (move.kind === 'dash' || move.kind === 'grab') {
        f.x = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, f.x + f.vx));
      }
      if (move.kind === 'projectile' || (move.kind === 'super' && move.projSpeed)) {
        if (!f.moveHitDone) {
          f.moveHitDone = true;
          const count = move.kind === 'super' ? 3 : 1;
          for (let i = 0; i < count; i++) {
            sim.projectiles.push({ x: f.x + f.facing * 40, y: f.y + 80 + i * 0, vx: f.facing * (move.projSpeed || 7),
              owner: f.side, move, alive: true, life: 150, delay: i * 10 });
          }
          sim.events.push({ type: 'projectile', side: f.side, x: f.x, y: f.y + 80 });
        }
      } else if (move.kind === 'counter') {
        f.counterActive = true;
      } else if (!f.moveHitDone) {
        const hb = moveHitbox(f, move);
        if (rectsOverlap(hb, fighterHurtbox(opp))) {
          f.moveHitDone = true;
          applyHit(sim, f, opp, move);
        }
      }
    }
    if (f.moveFrame >= total) endMove(f);
    return;
  }

  // --- free control ---
  // facing (only on ground, not attacking)
  if (f.y === 0) f.facing = opp.x >= f.x ? 1 : -1;
  // direction history (for motion inputs), recorded relative to facing
  const relX = inp.x * f.facing;
  f.hist.push({ x: relX, y: inp.y, frame: sim.frame });
  if (f.hist.length > 40) f.hist.shift();
  // charge tracking: holding away from opponent
  if (relX === -1) f.chargeFrames++; else if (relX === 1) f.chargeFrames = 0;
  f._heldBack = inp.x; f._blockHeld = inp.block;

  // buffer attack presses
  const attackPress = inp.light || inp.heavy || inp.special || inp.throw || inp.super;
  if (attackPress) f.buffer.push({ inp: { ...inp }, frame: sim.frame });
  f.buffer = f.buffer.filter((b) => sim.frame - b.frame <= 6);
  if (inp.throw) f.throwTechWindow = 6;

  // dash / roll (double-tap handled by the caller via dashFwd/dashBack flags)
  if (inp.dashFwd && f.y === 0) { f.state = 'dash'; f.stateFrame = 0; f.vx = f.facing * 9; sim.events.push({ type: 'dash', side: f.side }); return; }
  if (inp.dashBack && f.y === 0) { f.state = 'roll'; f.stateFrame = 0; f.vx = -f.facing * 7; f.invuln = 12; sim.events.push({ type: 'roll', side: f.side }); return; }
  // air dash (once per jump)
  if (inp.dashFwd && f.y > 0 && !f.airDashUsed) {
    f.airDashUsed = true; f.vx = f.facing * 10; f.vy = 0;
    sim.events.push({ type: 'airdash', side: f.side }); return;
  }

  // consume buffered attack
  if (f.buffer.length > 0) {
    const b = f.buffer[0];
    const move = resolveAttack(sim, f, b.inp, simpleMode);
    if (move) {
      // meter gates
      if (b.inp.super && f.meter < MAX_METER) { f.buffer.shift(); }
      else if (b.inp.ex && f.meter < 25) { startMove(sim, f, move, { ex: false }); f.buffer.shift(); }
      else {
        if (b.inp.super) f.meter = 0;
        else if (b.inp.ex) f.meter -= 25;
        startMove(sim, f, move, { ex: b.inp.ex && !b.inp.super });
        f.buffer.shift();
        return;
      }
    } else f.buffer.shift();
  }

  // movement
  f.crouching = inp.y === 1 && f.y === 0;
  f.blocking = isBlocking(f, opp);
  if (f.y === 0) {
    if (f.crouching) { f.state = 'crouch'; f.vx = 0; }
    else {
      f.state = 'idle';
      const spd = f.def.stats.walk * phaseMul;
      f.vx = inp.x * spd;
      f.x = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, f.x + f.vx));
      if (inp.x !== 0) f.state = 'walk';
    }
  }
  // jump
  if (inp.y === -1 && f.y === 0 && !f.jumped) {
    f.vy = JUMP_VEL * f.def.stats.jump; f.y = 1; f.jumped = true; f.airDashUsed = false;
    f.vx = inp.x * f.def.stats.walk;
    sim.events.push({ type: 'jump', side: f.side });
  }
  // airborne physics
  if (f.y > 0 || f.vy !== 0) {
    f.vy -= GRAVITY; f.y += f.vy; f.x = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, f.x + f.vx));
    if (f.y <= 0) { f.y = 0; f.vy = 0; f.vx = 0; f.jumped = false; f.state = 'idle'; }
    else f.state = 'jump';
  }
}

// Step the whole sim one 1/60s frame. Returns events generated this frame.
export function stepSim(sim, inputA, inputB, simpleMode = false) {
  sim.events.length = 0;
  sim.frame++;
  if (sim.superFreeze > 0) { sim.superFreeze--; return sim.events; }
  if (sim.over) return sim.events;
  stepFighter(sim, sim.a, sim.b, inputA, simpleMode);
  stepFighter(sim, sim.b, sim.a, inputB, simpleMode);
  stepProjectiles(sim);
  // body push: fighters cannot overlap
  const minDist = 40;
  if (sim.a.y === 0 && sim.b.y === 0 && Math.abs(sim.a.x - sim.b.x) < minDist) {
    const push = (minDist - Math.abs(sim.a.x - sim.b.x)) / 2;
    const dir = sim.a.x < sim.b.x ? -1 : 1;
    sim.a.x = Math.max(-STAGE_HALF, sim.a.x + dir * push);
    sim.b.x = Math.min(STAGE_HALF, sim.b.x - dir * push);
  }
  // timer
  sim.timerFrames--;
  const aDead = sim.a.hp <= 0, bDead = sim.b.hp <= 0;
  if (aDead || bDead || sim.timerFrames <= 0) {
    sim.over = true;
    if (aDead && bDead) { sim.winner = sim.a.hp === sim.b.hp ? null : (sim.a.hp > sim.b.hp ? 0 : 1); sim.winKind = 'draw'; }
    else if (aDead) { sim.winner = 1; sim.winKind = 'ko'; }
    else if (bDead) { sim.winner = 0; sim.winKind = 'ko'; }
    else { sim.winner = sim.a.hp >= sim.b.hp ? 0 : 1; sim.winKind = 'time'; }
    if (sim.winner === 0) sim.a.roundsWon++; else if (sim.winner === 1) sim.b.roundsWon++;
    sim.events.push({ type: 'roundEnd', winner: sim.winner, kind: sim.winKind });
  }
  return sim.events;
}

// ---------------------------------------------------------------------------
// AI — behaviour-tree style, fed through the SAME virtual inputs as a player.
// Per-tier reaction delay, no frame-perfect reactions, no input reading:
// the AI only sees positions, states and move ids (public fight info).
// ---------------------------------------------------------------------------
export function makeAI(tier) {
  const t = AI_TIERS[Math.max(1, Math.min(5, tier || 3))];
  return { tier: t, decideIn: 0, intent: 'approach', intentFrames: 0,
    seq: [], seqFrames: 0, oppHist: [], holdDir: 0, lastOppMove: null,
    chargeHeld: 0, dashTap: 0, lastTapDir: 0, lastTapFrame: -999 };
}

function aiMotionQCF(ai) {
  // Perform a real quarter-circle: down, down-forward, forward, then special.
  ai.seq = [
    { x: 0, y: 1, frames: 2 }, { x: 1, y: 1, frames: 2 }, { x: 1, y: 0, frames: 2 },
    { special: true, frames: 1 },
  ];
}
function aiCharge(ai) {
  ai.seq = [{ x: -1, y: 0, frames: 32 }, { x: 1, y: 0, special: true, frames: 1 }];
}

// Decide a new intent from public fight state. `rng` is the caller's seeded RNG.
function aiDecide(sim, me, opp, ai, rng) {
  const t = ai.tier;
  const dist = Math.abs(opp.x - me.x);
  const toward = opp.x > me.x ? 1 : -1;
  const oppAttacking = opp.state === 'attack' && opp.move;
  const oppMove = opp.move;
  const inRange = dist < 90;
  const midRange = dist < 260;
  const oppAir = opp.y > 0;
  const meLow = me.hp < me.maxHp * 0.3;
  const r = rng.next();

  // Track opponent's repeated options (reads).
  if (opp.lastMoveId && opp.lastMoveId !== ai.lastOppMove) {
    ai.oppHist.push(opp.lastMoveId);
    if (ai.oppHist.length > 8) ai.oppHist.shift();
    ai.lastOppMove = opp.lastMoveId;
  }
  const repeats = ai.oppHist.length >= 3 &&
    ai.oppHist.slice(-3).every((m) => m === ai.oppHist[ai.oppHist.length - 1]);
  const oppFav = repeats ? ai.oppHist[ai.oppHist.length - 1] : null;

  // Incoming projectile defense (public projectile positions only).
  const incoming = sim.projectiles.filter((p) => p.owner !== me.side &&
    Math.abs(p.x - me.x) < 320 && Math.sign(p.vx) === Math.sign(me.x - p.x));
  if (incoming.length && me.state !== 'attack' && rng.next() < 0.45 + t.aggression * 0.25) {
    if (rng.next() < 0.35) { ai.intent = 'jump'; ai.intentFrames = 24; }
    else { ai.intent = 'block'; ai.intentFrames = 22; }
    return;
  }
  // Block a winding-up strike in range (defensive reaction, tier-scaled).
  if (oppAttacking && opp.moveFrame <= opp.move.startup && dist < 140 &&
      me.state !== 'attack' && rng.next() < 0.2 + t.punish * 0.35) {
    ai.intent = 'block'; ai.intentFrames = 20; return;
  }
  // Counter: opponent winding up a strike in range and we own a counter move.
  const counterMove = me.def.moves.find((m) => m.kind === 'counter');
  if (counterMove && oppAttacking && opp.moveFrame <= opp.move.startup && dist < 130 &&
      r < 0.35 + t.punish * 0.5) {
    ai.intent = counterMove.id === 'special1' ? 'special1' : 'special2';
    ai.intentFrames = 8; return;
  }
  // Punish: opponent's move is minus on block / whiffed in range.
  if (oppAttacking && inRange && opp.moveFrame > opp.move.startup + opp.move.active &&
      r < t.punish) {
    ai.intent = r < 0.5 ? 'heavy' : 'light'; ai.intentFrames = 6; return;
  }
  // Anti-air: opponent jumping in.
  if (oppAir && dist < 200 && r < 0.6 + t.aggression * 0.3) {
    ai.intent = (me.def.moves.some((m) => m.id === 'special2') && r < 0.5) ? 'special2' : 'jumpHeavy';
    ai.intentFrames = 8; return;
  }
  // Read: opponent repeats the same option 3+ times -> counter it.
  if (oppFav && r < t.read) {
    const favMove = moveOf(opp.def, oppFav);
    if (favMove && favMove.kind === 'grab') { ai.intent = 'jump'; ai.intentFrames = 20; return; }
    if (favMove && favMove.kind === 'projectile') { ai.intent = 'dash'; ai.intentFrames = 14; return; }
    ai.intent = 'block'; ai.intentFrames = 30; return;
  }
  // Burst out of a combo when meter is full.
  if (me.state === 'hitstun' && me.meter >= MAX_METER && r < t.burst) {
    ai.intent = 'burst'; ai.intentFrames = 2; return;
  }
  // Super when full meter and in range.
  if (me.meter >= MAX_METER && inRange && r < 0.35 + t.aggression * 0.3) {
    ai.intent = 'super'; ai.intentFrames = 4; return;
  }
  // Low HP: play safer / retreat sometimes.
  if (meLow && r < 0.3) { ai.intent = 'retreat'; ai.intentFrames = 30; return; }
  // Zoner: keep distance and throw projectiles.
  const isZoner = me.def.archetype === 'zoner' || me.def.archetype === 'setplay';
  if (isZoner && dist > 200 && r < 0.7) {
    ai.intent = r < 0.6 ? 'special1' : 'approach'; ai.intentFrames = 10; return;
  }
  if (isZoner && dist < 150 && r < 0.5) { ai.intent = 'retreat'; ai.intentFrames = 24; return; }
  // Grappler: walk in, command grab in range.
  if (me.def.archetype === 'grappler' && inRange && r < 0.6) {
    ai.intent = r < 0.6 ? 'special1' : 'throw'; ai.intentFrames = 6; return;
  }
  // Mix-ups in range: high / low / throw.
  if (inRange && r < t.aggression) {
    const roll = rng.next();
    if (roll < t.mixup * 0.4) ai.intent = 'throw';
    else if (roll < t.mixup * 0.7) ai.intent = 'crouchLight';
    else if (roll < 0.85) ai.intent = r < 0.5 ? 'light' : 'heavy';
    else ai.intent = r < 0.5 ? 'special1' : 'special2';
    ai.intentFrames = 6;
    return;
  }
  // Mid-range: approach, dash, or poke with a special.
  if (!inRange) {
    if (midRange && r < 0.25) { ai.intent = 'special1'; ai.intentFrames = 8; return; }
    if (dist > 300 && r < 0.3) { ai.intent = 'dash'; ai.intentFrames = 14; return; }
    ai.intent = 'approach'; ai.intentFrames = 20; return;
  }
  ai.intent = 'approach'; ai.intentFrames = 12;
}

// Produce this frame's virtual input for `me`. Called every frame; the AI
// only re-decides when its reaction timer expires (per-tier delay).
export function aiInput(sim, me, opp, ai, rng) {
  const inp = blankInput();
  const toward = opp.x > me.x ? 1 : -1;
  const dist = Math.abs(opp.x - me.x);

  // Execute a queued motion sequence (QCF / charge) frame by frame.
  if (ai.seq.length > 0) {
    const step = ai.seq[0];
    // Motion steps are stored facing-relative (forward = +1); convert to world.
    inp.x = (step.x || 0) * me.facing;
    inp.y = step.y || 0;
    if (step.special) inp.special = true;
    ai.seqFrames--;
    if (ai.seqFrames <= 0) {
      ai.seq.shift();
      ai.seqFrames = ai.seq.length ? ai.seq[0].frames : 0;
    }
    return inp;
  }

  ai.decideIn--;
  if (ai.decideIn <= 0) {
    aiDecide(sim, me, opp, ai, rng);
    ai.decideIn = ai.tier.reaction;
    ai.intentFrames = Math.max(ai.intentFrames, 1);
  }
  if (ai.intentFrames > 0) ai.intentFrames--;

  switch (ai.intent) {
    case 'approach': inp.x = toward; break;
    case 'retreat': inp.x = -toward; break;
    case 'block': inp.x = -toward; inp.block = true; break;
    case 'jump': inp.y = -1; inp.x = toward; break;
    case 'dash': inp.dashFwd = true; inp.x = toward; break;
    case 'roll': inp.dashBack = true; break;
    case 'light': inp.light = true; break;
    case 'heavy': inp.heavy = true; break;
    case 'crouchLight': inp.y = 1; inp.light = true; break;
    case 'crouchHeavy': inp.y = 1; inp.heavy = true; break;
    case 'jumpHeavy': inp.y = -1; inp.heavy = true; break;
    case 'throw': inp.throw = true; break;
    case 'special1':
      if (me.def.moves.find((m) => m.id === 'special1')) { aiMotionQCF(ai); ai.seqFrames = ai.seq[0].frames; }
      break;
    case 'special2':
      if (me.def.moves.find((m) => m.id === 'special2')) { aiCharge(ai); ai.seqFrames = ai.seq[0].frames; }
      break;
    case 'super': inp.super = true; inp.light = true; inp.heavy = true; break;
    case 'burst': inp.burst = true; inp.light = true; inp.heavy = true; break;
    default: inp.x = toward;
  }
  // EX special sometimes when meter allows and a special was chosen.
  if ((ai.intent === 'special1' || ai.intent === 'special2') && me.meter >= 25 && rng.next() < ai.tier.ex) {
    inp.ex = true;
  }
  return inp;
}

// ---------------------------------------------------------------------------
// Headless balance simulation (Node-safe, deterministic)
// ---------------------------------------------------------------------------
export function simulateMatch(fighterAId, fighterBId, seed = 1, aiTierA = 3, aiTierB = 3) {
  const defA = FIGHTER_MAP[fighterAId];
  const defB = FIGHTER_MAP[fighterBId];
  if (!defA || !defB) throw new Error(`simulateMatch: unknown fighter ${fighterAId} / ${fighterBId}`);
  const rng = makeRng(typeof seed === 'number' ? seed : String(seed));
  const aiA = makeAI(aiTierA), aiB = makeAI(aiTierB);
  const rounds = [];
  let totalFrames = 0;
  let damageA = 0, damageB = 0;
  const maxFrames = 60 * 99 * 3;
  for (let round = 1; round <= 3; round++) {
    const sim = createSim(defA, defB, { rng, round, timerSeconds: 99 });
    let guard = 0;
    while (!sim.over && guard < 60 * 99) {
      const inA = aiInput(sim, sim.a, sim.b, aiA, rng);
      const inB = aiInput(sim, sim.b, sim.a, aiB, rng);
      stepSim(sim, inA, inB, false);
      guard++;
    }
    damageA += sim.a.damageDealt; damageB += sim.b.damageDealt;
    totalFrames += guard;
    rounds.push({ winner: sim.winner === 0 ? fighterAId : (sim.winner === 1 ? fighterBId : 'draw'),
      frames: guard, kind: sim.winKind });
    const winsA = rounds.filter((r) => r.winner === fighterAId).length;
    const winsB = rounds.filter((r) => r.winner === fighterBId).length;
    if (winsA === 2 || winsB === 2) break;
    if (totalFrames > maxFrames) break;
  }
  const winsA = rounds.filter((r) => r.winner === fighterAId).length;
  const winsB = rounds.filter((r) => r.winner === fighterBId).length;
  return { winner: winsA > winsB ? fighterAId : (winsB > winsA ? fighterBId : 'draw'),
    rounds, frames: totalFrames, damageDealt: { [fighterAId]: damageA, [fighterBId]: damageB } };
}

// Full 8x8 matrix (used by tests/balance.js and by the balance report).
export function balanceMatrix(seed = 7, gamesPerMatchup = 3) {
  const ids = FIGHTERS.map((f) => f.id);
  const matrix = {};
  for (const a of ids) {
    matrix[a] = {};
    for (const b of ids) {
      if (a === b) { matrix[a][b] = 50; continue; }
      let wins = 0;
      for (let g = 0; g < gamesPerMatchup; g++) {
        const res = simulateMatch(a, b, `${seed}-${a}-${b}-${g}`, 3, 3);
        if (res.winner === a) wins++;
      }
      matrix[a][b] = Math.round((wins / gamesPerMatchup) * 100);
    }
  }
  return matrix;
}

// ---------------------------------------------------------------------------
// Live game (createGame factory)
// ---------------------------------------------------------------------------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function defaultHaloSave() {
  return {
    mastery: {}, costumes: {}, trials: {}, simpleMode: false,
    arcadeBest: 0, survivalBest: 0, arcadeClears: 0, wins: 0, losses: 0,
    unlockedCostumes: {}, // fighterId -> [costumeIdx...]
  };
}

export default function createGame() {
  const G = {
    id: 'halo', title: 'Iron Halo',
    // --- injected ---
    ctx: null, canvas: null, w: 960, h: 600, dpr: 1, opts: null, save: null,
    audio: null, input: null, rng: null, seed: 1, difficulty: 'normal',
    cb: {},
    // --- runtime ---
    particles: null, shake: null, tweens: [], reducedMotion: false,
    screen: 'title', // title | select | howto | fight | pause | trials | end
    paused: false, destroyed: false,
    mode: 'arcade', // arcade | versus | survival | training | trials
    menuIdx: 0, menuItems: [], clickRects: [],
    selFighter: 0, selFighter2: 1, selCostume: 0, selStage: 0, selMode: 0,
    selectSide: 0, // 0 = P1 picking, 1 = P2 picking (versus)
    simpleMode: false, showHitboxes: false, showFrameData: false, showInputs: false,
    dummyMode: 'idle', dummyRecording: [], dummyPlayback: [], dummyRec: false, dummyPlay: false,
    // --- match ---
    sim: null, aiA: null, aiB: null, aiTier: 3, aiTier2: 3,
    match: null, // {mode, ladder:[ids], ladderIdx, roundsToWin, p1Id, p2Id, stageIdx, boss}
    phase: 'intro', phaseFrame: 0, roundNum: 1, timerSec: ROUND_TIME,
    slowmo: 0, flash: 0, flashColor: '#fff', announce: '', announceSub: '',
    stats: { wins: 0, losses: 0, maxCombo: 0, roundsWon: 0, damageDealt: 0, kills: 0 },
    xpEarned: 0, shardsEarned: 0, score: 0, startTime: 0, endReason: '',
    trialIdx: 0, trialProgress: [], trialFighter: 0, trialMovesDone: [], trialLastFrame: 0,
    p1Tap: { fwd: -999, back: -999 }, p2Tap: { fwd: -999, back: -999 },
    touch: { light: false, heavy: false, special: false, block: false, throw: false,
      stickX: 0, stickY: 0, active: false },
    touchRects: {}, // button rects computed in render
    listeners: [], ambient: [], frame: 0, lastEvents: [],
    p1Keys: {}, // edge tracking for P2 (arrows/numpad) handled via input.keys
    _prevPad: [], _prevPad2: [],
  };

  // ---------- helpers ----------
  function sfx(name, opts) { try { if (G.audio) G.audio.sfx(name, opts); } catch (e) {} }
  function toast(msg) { try { if (G.cb.onToast) G.cb.onToast(msg); } catch (e) {} }
  function emit(evt, payload) { try { if (G.cb.onEvent) G.cb.onEvent(evt, payload); } catch (e) {} }
  function musicStart(id) { try { if (G.audio && G.audio.music) G.audio.music.start(id); } catch (e) {} }
  function musicStop() { try { if (G.audio && G.audio.music) G.audio.music.stop(); } catch (e) {} }
  function musicCross(id) { try { if (G.audio && G.audio.music) G.audio.music.crossfade(id); } catch (e) {} }
  function addXP(n) { G.xpEarned += n; try { if (G.cb.addXP) G.cb.addXP(n); } catch (e) {} }
  function addShards(n) { G.shardsEarned += n; try { if (G.cb.addShards) G.cb.addShards(n); } catch (e) {} }

  function tierForDifficulty() {
    return G.difficulty === 'easy' ? 2 : (G.difficulty === 'hard' ? 4 : 3);
  }
  function aiTierForLadder(idx, total) {
    // Arcade ladder ramps: early easy, rival mid, boss hard.
    if (G.match && G.match.boss) return 5;
    if (G.match && G.match.rival) return Math.min(5, tierForDifficulty() + 1);
    return clamp(Math.round(1 + (idx / Math.max(1, total - 1)) * 2 + (tierForDifficulty() - 3)), 1, 5);
  }
  function stageDef() { return STAGES[G.selStage % STAGES.length]; }
  function costumeOf(fighterId) {
    const unlocked = (G.save.unlockedCostumes && G.save.unlockedCostumes[fighterId]) || [0];
    const idx = G.selCostume || 0;
    const f = FIGHTER_MAP[fighterId];
    if (!f) return C('#888', '#222', '#fff', '#c98d5f');
    return f.costumes[unlocked.includes(idx) ? idx : 0] || f.costumes[0];
  }
  function unlockCostume(fighterId, idx) {
    G.save.unlockedCostumes = G.save.unlockedCostumes || {};
    const arr = G.save.unlockedCostumes[fighterId] || [0];
    if (!arr.includes(idx)) { arr.push(idx); G.save.unlockedCostumes[fighterId] = arr; toast(`${FIGHTER_MAP[fighterId].name}: alt color ${idx + 1} unlocked!`); }
  }
  function masteryAdd(fighterId, xp) {
    G.save.mastery = G.save.mastery || {};
    const m = G.save.mastery[fighterId] || { xp: 0, rank: 1 };
    m.xp += xp; m.rank = 1 + Math.floor(m.xp / 200);
    G.save.mastery[fighterId] = m;
  }

  // ---------- match setup ----------
  function buildLadder(p1Id) {
    const others = FIGHTERS.filter((f) => f.id !== p1Id).map((f) => f.id);
    const shuffled = G.rng.shuffle(others);
    const ladder = shuffled.slice(0, 7);
    const rivalId = FIGHTER_MAP[p1Id].rival;
    return { ladder, rivalId };
  }
  function startMatch(cfg) {
    // cfg: {mode, p1Id, p2Id|'AI', ladder, ladderIdx, rival, boss, stageIdx, aiTier}
    G.match = cfg;
    const p1 = FIGHTER_MAP[cfg.p1Id];
    const p2 = cfg.boss ? WARDEN : FIGHTER_MAP[cfg.p2Id];
    G.sim = createSim(p1, p2, { rng: G.rng });
    G.aiTier = cfg.aiTier || tierForDifficulty();
    G.aiA = null; // P1 is human unless versus-AI
    G.aiB = makeAI(cfg.boss ? 5 : G.aiTier);
    G.roundNum = 1; G.phase = 'intro'; G.phaseFrame = 0;
    G.announce = 'ROUND 1'; G.announceSub = `${p1.name}  vs  ${p2.name}`;
    G.selStage = cfg.stageIdx ?? G.rng.int(0, STAGES.length - 1);
    G.screen = 'fight'; G.paused = false;
    G.stats.damageDealt = G.stats.damageDealt || 0;
    musicStart(cfg.boss ? 'boss' : 'halo');
    try { if (G.audio && G.audio.music) G.audio.music.setIntensity(0.6); } catch (e) {}
    sfx('roundStart');
    buildAmbient();
  }
  function startRound() {
    const cfg = G.match;
    const p1 = FIGHTER_MAP[cfg.p1Id];
    const p2 = cfg.boss ? WARDEN : FIGHTER_MAP[cfg.p2Id];
    const winsA = G.sim ? G.sim.a.roundsWon : 0, winsB = G.sim ? G.sim.b.roundsWon : 0;
    G.sim = createSim(p1, p2, { rng: G.rng, round: G.roundNum });
    G.sim.a.roundsWon = winsA; G.sim.b.roundsWon = winsB;
    G.phase = 'intro'; G.phaseFrame = 0;
    G.announce = `ROUND ${G.roundNum}`;
    G.announceSub = '';
    sfx('roundStart');
  }
  function endMatch(won, reason) {
    G.endReason = reason || (won ? 'victory' : 'defeat');
    const s = G.stats;
    G.score = s.wins * 1000 + Math.round(s.damageDealt);
    const xp = 40 + s.wins * 60 + s.roundsWon * 15 + Math.round(s.maxCombo / 2);
    const shards = 5 + s.wins * 10 + (won ? 15 : 0);
    addXP(xp); addShards(shards);
    if (G.match) {
      const fid = G.match.p1Id;
      masteryAdd(fid, xp);
      if (won) { G.stats.wins++; unlockCostume(fid, G.rng.int(1, 2) <= 1 ? 1 : 2); }
      else G.stats.losses++;
    }
    try { if (G.cb.recordRun) G.cb.recordRun({ gameId: 'halo', score: G.score, seed: G.seed, mode: G.mode, won }); } catch (e) {}
    emit(won ? 'victory' : 'defeat', { game: 'halo', mode: G.mode, score: G.score });
    if (won) { sfx('victory'); } else { sfx('defeat'); }
    musicStop();
    G.screen = 'end';
    G.phase = 'matchEnd'; G.phaseFrame = 0;
    if (won && G.cb.onVictory) { try { G.cb.onVictory(G.getRunSummary()); } catch (e) {} }
    else if (!won && G.cb.onGameOver) { try { G.cb.onGameOver(G.getRunSummary()); } catch (e) {} }
  }
  function nextArcadeStep(wonRound) {
    // Called when a match (best-of-3) ends inside arcade/survival.
    const cfg = G.match;
    if (!cfg) return;
    if (G.mode === 'survival') {
      if (wonRound) {
        G.stats.wins++;
        const heal = Math.round(G.sim.a.maxHp * 0.35);
        const nextId = G.rng.pick(FIGHTERS.filter((f) => f.id !== cfg.p1Id)).id;
        const hpKept = G.sim.a.hp;
        startMatch({ mode: 'survival', p1Id: cfg.p1Id, p2Id: nextId, stageIdx: G.rng.int(0, 5),
          aiTier: clamp(2 + G.stats.wins, 1, 5) });
        G.sim.a.hp = Math.min(G.sim.a.maxHp, hpKept + heal);
        toast(`Survival win ${G.stats.wins} — +${heal} HP restored`);
        return;
      }
      endMatch(false, `Survival ended at ${G.stats.wins} wins`);
      return;
    }
    if (G.mode !== 'arcade') { endMatch(wonRound, wonRound ? 'match won' : 'match lost'); return; }
    if (!wonRound) { endMatch(false, 'Arcade ladder ended'); return; }
    G.stats.wins++;
    const total = cfg.ladder.length;
    if (cfg.boss) {
      G.save.arcadeClears = (G.save.arcadeClears || 0) + 1;
      G.save.arcadeBest = Math.max(G.save.arcadeBest || 0, G.stats.wins);
      endMatch(true, 'Arcade cleared — The Warden is defeated!');
      return;
    }
    if (cfg.ladderIdx < total - 1) {
      const nextIdx = cfg.ladderIdx + 1;
      startMatch({ mode: 'arcade', p1Id: cfg.p1Id, p2Id: cfg.ladder[nextIdx], ladder: cfg.ladder,
        ladderIdx: nextIdx, stageIdx: G.rng.int(0, 5), aiTier: aiTierForLadder(nextIdx, total) });
      toast(`Match ${nextIdx + 1} of ${total + 2} — ${FIGHTER_MAP[cfg.ladder[nextIdx]].name}`);
      return;
    }
    if (!cfg.rival) {
      startMatch({ mode: 'arcade', p1Id: cfg.p1Id, p2Id: cfg.rivalId, ladder: cfg.ladder,
        ladderIdx: total, rival: true, stageIdx: 5, aiTier: aiTierForLadder(total, total) });
      toast(`RIVAL MATCH — ${FIGHTER_MAP[cfg.rivalId].name} stands in your way!`);
      return;
    }
    // Rival beaten -> boss
    startMatch({ mode: 'arcade', p1Id: cfg.p1Id, p2Id: 'warden', ladder: cfg.ladder,
      ladderIdx: total + 1, boss: true, stageIdx: 5, aiTier: 5 });
    toast('FINAL BOSS — THE WARDEN');
  }

  // ---------- ambient stage life ----------
  function buildAmbient() {
    const st = stageDef();
    G.ambient = [];
    for (let i = 0; i < 40; i++) {
      G.ambient.push({ x: G.rng.range(0, G.w), y: G.rng.range(0, G.h), v: G.rng.range(20, 90),
        s: G.rng.range(1, 3), ph: G.rng.range(0, Math.PI * 2), kind: st.ambient });
    }
  }

  // ---------- input builders ----------
  function padState(idx) {
    try {
      if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
      const pads = navigator.getGamepads();
      return pads && pads[idx] ? pads[idx] : null;
    } catch (e) { return null; }
  }
  function padEdge(idx, btn, prevArr) {
    const p = padState(idx);
    const now = !!(p && p.buttons[btn] && p.buttons[btn].pressed);
    const was = !!prevArr[btn];
    return now && !was;
  }
  function padAxisVal(idx, axis) {
    const p = padState(idx);
    if (!p || p.axes[axis] === undefined) return 0;
    return Math.abs(p.axes[axis]) > 0.2 ? p.axes[axis] : 0;
  }
  function updatePadPrev(idx, arr) {
    const p = padState(idx);
    if (p) { for (let i = 0; i < p.buttons.length; i++) arr[i] = p.buttons[i].pressed; }
  }

  // Double-tap dash detection (forward/back) from held direction.
  function tapCheck(tap, dir, facing) {
    const now = G.frame;
    if (dir === 0) return false;
    const rel = dir * facing;
    if (rel === 1) {
      if (now - tap.fwd < 14) { tap.fwd = -999; return true; }
      tap.fwd = now;
    } else if (rel === -1) {
      if (now - tap.back < 14) { tap.back = -999; return 'back'; }
      tap.back = now;
    }
    return false;
  }

  function buildP1Input() {
    const inp = blankInput();
    const I = G.input;
    const keys = I ? I.keys : new Set();
    const binds = (I && I.bindings) || {};
    let x = 0, y = 0;
    if (keys.has(binds.left) || keys.has('KeyA')) x -= 1;
    if (keys.has(binds.right) || keys.has('KeyD')) x += 1;
    if (keys.has(binds.up) || keys.has('KeyW')) y -= 1;
    if (keys.has(binds.down) || keys.has('KeyS')) y += 1;
    if (I) { x += I.axisX() * 0; } // axisX would double-count arrows; use keys only for P1
    if (G.touch.active) { x += G.touch.stickX; y += G.touch.stickY; }
    const padX = padAxisVal(0, 0), padY = padAxisVal(0, 1);
    if (padX) x = padX; if (padY) y = padY;
    inp.x = x > 0.4 ? 1 : (x < -0.4 ? -1 : 0);
    inp.y = y > 0.4 ? 1 : (y < -0.4 ? -1 : 0);
    const l = (I && I.actionPressed('action1')) || padEdge(0, 0, G._prevPad) || G.touch.light;
    const h = (I && I.actionPressed('action2')) || padEdge(0, 2, G._prevPad) || G.touch.heavy;
    const sp = (I && I.actionPressed('action3')) || padEdge(0, 3, G._prevPad) || G.touch.special;
    const blk = (I && I.actionDown('action4')) || (padState(0) && padState(0).buttons[5] && padState(0).buttons[5].pressed) || G.touch.block;
    const thr = G.touch.throw;
    const lightDown = (I && I.actionDown('action1')) || (padState(0) && padState(0).buttons[0] && padState(0).buttons[0].pressed) || G.touch.light;
    const heavyDown = (I && I.actionDown('action2')) || (padState(0) && padState(0).buttons[2] && padState(0).buttons[2].pressed) || G.touch.heavy;
    inp.light = l; inp.heavy = h; inp.special = sp;
    inp.block = !!blk;
    inp.throw = thr || (l && h);
    inp.ex = sp && heavyDown;
    inp.super = sp && lightDown && heavyDown;
    inp.burst = l && h;
    inp.cancel = l && h;
    inp.qcf = false; inp.charge = false;
    // dash: double-tap forward/back (keyboard) or pad button 4
    const facing = G.sim ? G.sim.a.facing : 1;
    const dt = tapCheck(G.p1Tap, inp.x, facing);
    if (dt === true) inp.dashFwd = true;
    else if (dt === 'back') inp.dashBack = true;
    if (padEdge(0, 4, G._prevPad)) inp.dashFwd = true;
    updatePadPrev(0, G._prevPad);
    // consume touch edge flags (touch light/heavy/special are edge-like)
    G.touch.light = false; G.touch.heavy = false; G.touch.special = false; G.touch.throw = false;
    return inp;
  }

  function buildP2Input() {
    const inp = blankInput();
    const keys = G.input ? G.input.keys : new Set();
    let x = 0, y = 0;
    if (keys.has('ArrowLeft')) x -= 1;
    if (keys.has('ArrowRight')) x += 1;
    if (keys.has('ArrowUp')) y -= 1;
    if (keys.has('ArrowDown')) y += 1;
    const padX = padAxisVal(1, 0), padY = padAxisVal(1, 1);
    if (padX) x = padX; if (padY) y = padY;
    inp.x = x > 0.4 ? 1 : (x < -0.4 ? -1 : 0);
    inp.y = y > 0.4 ? 1 : (y < -0.4 ? -1 : 0);
    const l = keys.has('Numpad1') || padEdge(1, 0, G._prevPad2);
    const h = keys.has('Numpad2') || padEdge(1, 2, G._prevPad2);
    const sp = keys.has('Numpad3') || padEdge(1, 3, G._prevPad2);
    // edge detection for P2 keyboard: track previous frame set
    const lEdge = l && !G.p2Keys.l, hEdge = h && !G.p2Keys.h, spEdge = sp && !G.p2Keys.sp;
    G.p2Keys = { l, h, sp };
    inp.light = lEdge; inp.heavy = hEdge; inp.special = spEdge;
    inp.block = keys.has('Numpad0') || (padState(1) && padState(1).buttons[5] && padState(1).buttons[5].pressed);
    inp.throw = (lEdge && h) || (l && hEdge);
    inp.ex = spEdge && h;
    inp.super = spEdge && l && h;
    inp.burst = lEdge && h;
    inp.cancel = lEdge && h;
    const facing = G.sim ? G.sim.b.facing : -1;
    const dt = tapCheck(G.p2Tap, inp.x, facing);
    if (dt === true) inp.dashFwd = true;
    else if (dt === 'back') inp.dashBack = true;
    if (padEdge(1, 4, G._prevPad2)) inp.dashFwd = true;
    updatePadPrev(1, G._prevPad2);
    return inp;
  }

  // ---------- menu handling ----------
  function menuMove(dir) {
    const items = G.menuItems;
    if (!items.length) return;
    G.menuIdx = (G.menuIdx + dir + items.length) % items.length;
    sfx('uiHover');
  }
  function menuConfirm() {
    const item = G.menuItems[G.menuIdx];
    if (!item) return;
    sfx('uiClick');
    item.fn();
  }
  function setMenu(items, idx = 0) { G.menuItems = items; G.menuIdx = idx; G.clickRects = []; }

  // ---------- update ----------
  function handleEvents(events) {
    if (!events) return;
    for (const ev of events) {
      G.lastEvents.push(ev);
      const side = ev.side === 0 ? G.sim.a : G.sim.b;
      const gx = side ? side.x : 0;
      switch (ev.type) {
        case 'hit': {
          sfx(ev.heavy ? 'punch' : 'hit');
          G.shake.add(ev.heavy ? 0.35 : 0.15);
          const wx = 480 + gx * 0.55, wy = 430 - (ev.y || 90) * 0.55;
          G.particles.burst(wx, wy, { count: ev.heavy ? 18 : 10, color: ['#fde68a', '#f59e0b', '#fff'], speed: 200, life: 0.5, shape: 'spark' });
          G.particles.text(wx, wy - 20, `${ev.damage}`, { color: ev.heavy ? '#fbbf24' : '#fff', size: ev.heavy ? 22 : 16 });
          if (ev.side === 1) G.stats.damageDealt += ev.damage;
          if (ev.combo && ev.side === 1) G.stats.maxCombo = Math.max(G.stats.maxCombo, ev.combo);
          if (ev.side === 0 && ev.combo) { /* player being comboed */ }
          break;
        }
        case 'block': sfx('block'); G.particles.burst(480 + gx * 0.55, 380, { count: 6, color: '#38bdf8', speed: 120, life: 0.3, shape: 'spark' }); break;
        case 'counter': sfx('punch'); G.shake.add(0.5); G.flash = 0.25; G.flashColor = '#a78bfa';
          G.particles.text(480 + gx * 0.55, 300, 'COUNTER!', { color: '#c4b5fd', size: 26 }); break;
        case 'tech': sfx('block'); G.particles.text(480, 300, 'THROW TECH!', { color: '#38bdf8', size: 24 }); break;
        case 'burst': sfx('powerup'); G.flash = 0.3; G.flashColor = '#f472b6'; G.shake.add(0.5);
          G.particles.text(480, 280, 'HALO BURST!', { color: '#f472b6', size: 28 }); break;
        case 'cancel': sfx('dash'); G.particles.text(480 + gx * 0.55, 320, 'CANCEL', { color: '#a3e635', size: 18 }); break;
        case 'super': sfx('explode'); G.flash = 0.4; G.flashColor = '#fff'; G.shake.add(0.6);
          G.particles.text(480, 260, 'SUPER!', { color: '#fbbf24', size: 34 }); break;
        case 'projectile': sfx('shoot'); break;
        case 'jump': sfx('jump'); break;
        case 'dash': case 'airdash': sfx('dash'); break;
        case 'phase': sfx('bossWarn'); G.flash = 0.4; G.flashColor = '#f87171';
          G.particles.text(480, 260, 'THE WARDEN — PHASE 2', { color: '#f87171', size: 26 }); break;
        case 'roundEnd': break;
        default: break;
      }
    }
    if (G.lastEvents.length > 20) G.lastEvents.splice(0, G.lastEvents.length - 20);
  }

  function updateFight() {
    const sim = G.sim;
    if (!sim) return;
    G.phaseFrame++;
    // Trial move tracking (player moves only)
    if (G.mode === 'trials' && sim.a.lastMoveId && sim.a.lastMoveFrame !== G.trialLastFrame) {
      G.trialLastFrame = sim.a.lastMoveFrame;
      G.trialMovesDone.push({ id: sim.a.lastMoveId, frame: sim.frame });
      checkTrialProgress();
    }
    if (G.phase === 'intro') {
      if (G.phaseFrame === 1) sfx('countTick');
      if (G.phaseFrame === 55) { sfx('countTick'); G.announce = 'FIGHT!'; }
      if (G.phaseFrame >= 75) { G.phase = 'fight'; G.announce = ''; sfx('go'); }
      return;
    }
    if (G.phase === 'ko') {
      // KO slow-mo: step the sim every other frame, then advance.
      if (G.phaseFrame % 2 === 0) stepSim(sim, blankInput(), blankInput(), G.simpleMode);
      if (G.phaseFrame >= 70) {
        G.phase = 'roundEnd'; G.phaseFrame = 0;
        G.announce = sim.winner === 0 ? `${FIGHTER_MAP[G.match.p1Id].name} TAKES THE ROUND` : `${(G.match.boss ? WARDEN : FIGHTER_MAP[G.match.p2Id]).name} TAKES THE ROUND`;
      }
      return;
    }
    if (G.phase === 'roundEnd') {
      if (G.phaseFrame >= 90) {
        const aWins = sim.a.roundsWon, bWins = sim.b.roundsWon;
        if (aWins >= 2 || bWins >= 2) {
          const playerWon = aWins >= 2;
          G.stats.roundsWon += aWins;
          if (G.mode === 'training') { G.screen = 'fight'; startRound(); G.roundNum = 1; return; }
          if (G.mode === 'versus') { endMatch(playerWon, playerWon ? 'P1 wins the match' : 'P2 wins the match'); return; }
          nextArcadeStep(playerWon);
          return;
        }
        G.roundNum++;
        startRound();
      }
      return;
    }
    if (G.phase !== 'fight') return;
    // --- live fight ---
    let inA, inB;
    if (G.mode === 'training') {
      inA = buildP1Input();
      inB = trainingDummyInput();
    } else if (G.mode === 'versus') {
      inA = buildP1Input(); inB = buildP2Input();
    } else {
      inA = buildP1Input();
      inB = aiInput(sim, sim.b, sim.a, G.aiB, G.rng);
    }
    // Training: dummy recording
    if (G.mode === 'training' && G.dummyRec) {
      G.dummyRecording.push({ ...inB });
      if (G.dummyRecording.length > 900) { G.dummyRec = false; toast('Recording full (15s)'); }
    }
    const events = stepSim(sim, inA, inB, G.simpleMode);
    handleEvents(events);
    G.timerSec = Math.max(0, sim.timerFrames / 60);
    if (sim.over) {
      const playerWon = sim.winner === 0;
      sfx('ko'); G.shake.add(0.8); G.flash = 0.35; G.flashColor = '#fff';
      G.announce = sim.winKind === 'time' ? 'TIME UP!' : 'K.O.!';
      G.announceSub = '';
      G.phase = 'ko'; G.phaseFrame = 0; G.slowmo = 1;
      try { if (G.audio && G.audio.music) G.audio.music.setIntensity(0.9); } catch (e) {}
    }
    // music intensity follows health danger
    try {
      if (G.audio && G.audio.music) {
        const danger = 1 - Math.min(sim.a.hp / sim.a.maxHp, sim.b.hp / sim.b.maxHp);
        G.audio.music.setIntensity(0.5 + danger * 0.5);
      }
    } catch (e) {}
  }

  function trainingDummyInput() {
    if (G.dummyMode === 'record' && G.dummyRec) return buildP2Input();
    if (G.dummyMode === 'playback' && G.dummyPlayback.length) {
      const i = G.frame % G.dummyPlayback.length;
      return { ...G.dummyPlayback[i] };
    }
    const inp = blankInput();
    if (G.dummyMode === 'block') { inp.x = -1; inp.block = true; }
    if (G.dummyMode === 'jump') { if (G.frame % 120 < 10) inp.y = -1; }
    return inp;
  }

  function checkTrialProgress() {
    const trial = TRIAL_TEMPLATES[G.trialIdx];
    if (!trial) return;
    const done = G.trialMovesDone.map((m) => m.id);
    const seq = trial.seq;
    // subsequence match in order (within the recorded moves)
    let j = 0;
    for (const id of done) { if (id === seq[j]) j++; if (j === seq.length) break; }
    if (j === seq.length) {
      const fid = FIGHTERS[G.trialFighter].id;
      G.save.trials = G.save.trials || {};
      const key = `${fid}:${G.trialIdx}`;
      if (!G.save.trials[key]) {
        G.save.trials[key] = true;
        addShards(10); addXP(25);
        toast(`Trial complete: ${trial.name} (+10 shards)`);
        sfx('levelup');
        unlockCostume(fid, G.trialIdx % 2 === 0 ? 1 : 2);
      } else toast(`Trial complete: ${trial.name}`);
      G.trialMovesDone = [];
      G.trialIdx = Math.min(G.trialIdx + 1, TRIAL_TEMPLATES.length - 1);
      G.trialProgress = [];
    }
  }

  function updateMenus() {
    const I = G.input;
    if (!I) return;
    const up = I.pressed('ArrowUp') || I.pressed('KeyW') || I.actionPressed('up');
    const down = I.pressed('ArrowDown') || I.pressed('KeyS') || I.actionPressed('down');
    const left = I.pressed('ArrowLeft') || I.pressed('KeyA');
    const right = I.pressed('ArrowRight') || I.pressed('KeyD');
    const confirm = I.pressed('Enter') || I.actionPressed('action1') || I.pressed('NumpadEnter');
    const back = I.pressed('Escape') || I.actionPressed('action4');
    if (G.screen === 'title') {
      if (up) menuMove(-1);
      if (down) menuMove(1);
      if (confirm) menuConfirm();
      if (I.pressed('KeyH')) { G.screen = 'howto'; setMenu([{ label: 'Back', fn: () => { G.screen = 'title'; } }]); }
      return;
    }
    if (G.screen === 'howto') {
      if (confirm || back) { G.screen = 'title'; }
      return;
    }
    if (G.screen === 'select') {
      if (left) { G.selFighter = (G.selFighter + FIGHTERS.length - 1) % FIGHTERS.length; sfx('uiHover'); }
      if (right) { G.selFighter = (G.selFighter + 1) % FIGHTERS.length; sfx('uiHover'); }
      if (up) { G.selCostume = (G.selCostume + 1) % 3; sfx('uiHover'); }
      if (down) { G.selCostume = (G.selCostume + 2) % 3; sfx('uiHover'); }
      if (confirm) confirmFighterSelect();
      if (back) { G.screen = 'title'; }
      return;
    }
    if (G.screen === 'trials') {
      if (up) { G.trialIdx = (G.trialIdx + TRIAL_TEMPLATES.length - 1) % TRIAL_TEMPLATES.length; sfx('uiHover'); }
      if (down) { G.trialIdx = (G.trialIdx + 1) % TRIAL_TEMPLATES.length; sfx('uiHover'); }
      if (left) { G.trialFighter = (G.trialFighter + FIGHTERS.length - 1) % FIGHTERS.length; G.trialMovesDone = []; sfx('uiHover'); }
      if (right) { G.trialFighter = (G.trialFighter + 1) % FIGHTERS.length; G.trialMovesDone = []; sfx('uiHover'); }
      if (confirm) startTrial();
      if (back) { G.screen = 'title'; }
      return;
    }
    if (G.screen === 'end') {
      if (confirm || I.pressed('KeyR')) { backToTitle(); }
      if (back) backToTitle();
      return;
    }
  }

  function confirmFighterSelect() {
    const p1Id = FIGHTERS[G.selFighter].id;
    if (G.mode === 'versus') {
      if (G.selectSide === 0) { G.selectSide = 1; G.selFighter2 = (G.selFighter + 1) % FIGHTERS.length; toast('Player 2 — pick your fighter'); return; }
      const p2Id = FIGHTERS[G.selFighter2].id;
      G.selectSide = 0;
      startMatch({ mode: 'versus', p1Id, p2Id, stageIdx: G.rng.int(0, 5) });
      return;
    }
    if (G.mode === 'arcade') {
      const { ladder, rivalId } = buildLadder(p1Id);
      startMatch({ mode: 'arcade', p1Id, p2Id: ladder[0], ladder, ladderIdx: 0, rivalId,
        stageIdx: G.rng.int(0, 5), aiTier: aiTierForLadder(0, ladder.length) });
      return;
    }
    if (G.mode === 'survival') {
      const opp = G.rng.pick(FIGHTERS.filter((f) => f.id !== p1Id)).id;
      startMatch({ mode: 'survival', p1Id, p2Id: opp, stageIdx: G.rng.int(0, 5), aiTier: 2 });
      return;
    }
    if (G.mode === 'training') {
      const opp = FIGHTERS[(G.selFighter + 3) % FIGHTERS.length].id;
      startMatch({ mode: 'training', p1Id, p2Id: opp, stageIdx: 0, aiTier: 1 });
      toast('Training — H hitboxes, F frame data, D dummy mode, I input display, R record dummy');
      return;
    }
  }

  function startTrial() {
    const fid = FIGHTERS[G.trialFighter].id;
    G.mode = 'trials';
    G.trialMovesDone = []; G.trialLastFrame = -1;
    startMatch({ mode: 'trials', p1Id: fid, p2Id: 'ren', stageIdx: 0, aiTier: 1 });
    if (G.sim) { G.sim.b.hp = G.sim.b.maxHp; G.sim.a.meter = MAX_METER; }
    toast(`Trial ${G.trialIdx + 1}: ${TRIAL_TEMPLATES[G.trialIdx].name} — perform: ${TRIAL_TEMPLATES[G.trialIdx].seq.join(' > ')}`);
  }

  function backToTitle() {
    musicStop();
    G.screen = 'title'; G.sim = null; G.match = null; G.phase = 'intro';
    G.announce = ''; G.stats = { wins: 0, losses: 0, maxCombo: 0, roundsWon: 0, damageDealt: 0, kills: 0 };
    G.xpEarned = 0; G.shardsEarned = 0; G.score = 0;
    buildTitleMenu();
  }

  function buildTitleMenu() {
    setMenu([
      { label: 'Arcade Ladder', fn: () => { G.mode = 'arcade'; G.screen = 'select'; G.selectSide = 0; } },
      { label: 'Local Versus (2P)', fn: () => { G.mode = 'versus'; G.screen = 'select'; G.selectSide = 0; toast('P1 picks first, then P2 (Arrows + Numpad)'); } },
      { label: 'Survival', fn: () => { G.mode = 'survival'; G.screen = 'select'; G.selectSide = 0; } },
      { label: 'Training', fn: () => { G.mode = 'training'; G.screen = 'select'; G.selectSide = 0; } },
      { label: 'Combo Trials', fn: () => { G.mode = 'trials'; G.screen = 'trials'; G.trialIdx = 0; } },
      { label: `Simple Mode: ${G.simpleMode ? 'ON' : 'OFF'}`, fn: () => { G.simpleMode = !G.simpleMode; G.save.simpleMode = G.simpleMode; buildTitleMenu(); toast(`Simple Mode ${G.simpleMode ? 'ON — direction + special, no motion inputs' : 'OFF — motion inputs on'}`); } },
      { label: 'How to Play', fn: () => { G.screen = 'howto'; setMenu([{ label: 'Back', fn: () => { G.screen = 'title'; buildTitleMenu(); } }]); } },
    ]);
  }

  // ---------- rendering ----------
  const SX = 0.62; // world -> screen scale
  const FLOOR_Y = 480;
  const w2s = (x) => 480 + x * SX;
  const y2s = (y) => FLOOR_Y - y * SX;

  function drawStage(ctx, stageIdx, t) {
    const st = STAGES[stageIdx % STAGES.length];
    const grad = ctx.createLinearGradient(0, 0, 0, G.h);
    grad.addColorStop(0, st.sky[0]); grad.addColorStop(1, st.sky[1]);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, G.w, G.h);
    // far silhouette layer (parallax 0.2)
    ctx.save(); ctx.globalAlpha = 0.55; ctx.fillStyle = '#000';
    const off = (t * 4) % 120;
    if (st.id === 'dojo') {
      for (let i = 0; i < 5; i++) { const x = i * 220 - off; ctx.fillRect(x, 180, 160, 140); ctx.beginPath(); ctx.moveTo(x - 10, 180); ctx.lineTo(x + 80, 130); ctx.lineTo(x + 170, 180); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = st.accent; for (let i = 0; i < 6; i++) { ctx.globalAlpha = 0.7; ctx.beginPath(); ctx.arc(90 + i * 160, 150 + Math.sin(t + i) * 6, 14, 0, Math.PI * 2); ctx.fill(); }
    } else if (st.id === 'rooftop') {
      for (let i = 0; i < 8; i++) { const hgt = 120 + ((i * 53) % 140); ctx.fillRect(i * 130 - off, 320 - hgt, 90, hgt); }
      ctx.fillStyle = st.accent; for (let i = 0; i < 10; i++) { ctx.fillRect(20 + i * 96, 200 + ((i * 37) % 80), 4, 26); }
    } else if (st.id === 'foundry') {
      for (let i = 0; i < 5; i++) { ctx.fillRect(60 + i * 190, 140, 40, 220); ctx.beginPath(); ctx.moveTo(60 + i * 190 - 8, 140); ctx.lineTo(80 + i * 190, 90); ctx.lineTo(108 + i * 190, 140); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = '#fb923c'; for (let i = 0; i < 4; i++) { ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 2 + i); ctx.fillRect(120 + i * 220, 340, 60, 20); }
    } else if (st.id === 'bridge') {
      ctx.strokeStyle = '#000'; ctx.lineWidth = 4;
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(i * 180, 0); ctx.lineTo(480 + (i - 2) * 60, 360); ctx.stroke(); }
      ctx.fillStyle = '#000'; ctx.fillRect(0, 340, G.w, 30);
    } else if (st.id === 'junkyard') {
      for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(i * 170 - 20, 360); ctx.lineTo(i * 170 + 60, 200 + ((i * 47) % 60)); ctx.lineTo(i * 170 + 150, 360); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = st.accent; ctx.globalAlpha = 0.8; ctx.fillRect(200, 250, 30, 30); ctx.fillRect(640, 220, 24, 24);
    } else { // void
      ctx.strokeStyle = st.accent; ctx.globalAlpha = 0.6; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(480, 200, 200 + i * 70, 60 + i * 26, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.fillStyle = '#fff'; for (let i = 0; i < 40; i++) { ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.7 + i)); ctx.fillRect((i * 197) % G.w, (i * 89) % 300, 2, 2); }
    }
    ctx.restore();
    // floor
    ctx.fillStyle = st.floor; ctx.fillRect(0, FLOOR_Y, G.w, G.h - FLOOR_Y);
    ctx.fillStyle = st.accent; ctx.globalAlpha = 0.5; ctx.fillRect(0, FLOOR_Y, G.w, 2); ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(0, FLOOR_Y + 30, G.w, 4);
    // ambient life
    for (const a of G.ambient) {
      if (a.kind === 'rain') {
        ctx.strokeStyle = 'rgba(125,211,252,0.5)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x - 4, a.y + 14); ctx.stroke();
      } else if (a.kind === 'embers' || a.kind === 'sparks') {
        ctx.fillStyle = a.kind === 'embers' ? '#fb923c' : '#fde047';
        ctx.globalAlpha = 0.5 + 0.5 * Math.sin(t * 2 + a.ph);
        ctx.fillRect(a.x, a.y, a.s, a.s);
      } else if (a.kind === 'stars') {
        ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t + a.ph));
        ctx.fillRect(a.x, a.y, a.s, a.s);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.globalAlpha = 0.3;
        ctx.beginPath(); ctx.arc(a.x, a.y, a.s, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function limb(ctx, x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  // Procedural skeletal rig: limbs/torso/head with joints, posed by state.
  function drawFighter(ctx, f, pal, isP1) {
    const fx = w2s(f.x), feetY = y2s(f.y);
    const facing = f.facing;
    const t = G.frame / 60;
    const crouch = f.crouching || f.state === 'crouch';
    const ko = f.hp <= 0 || f.state === 'downed';
    ctx.save();
    if (ko) {
      // lying down
      ctx.translate(fx, feetY - 8);
      ctx.rotate(facing > 0 ? -0.12 : 0.12);
      limb(ctx, -30, 0, 30, 0, pal.secondary, 16);
      ctx.fillStyle = pal.skin; ctx.beginPath(); ctx.arc(38 * facing, -6, 11, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.primary; ctx.beginPath(); ctx.arc(38 * facing, -6, 11, 0, Math.PI); ctx.fill();
      ctx.restore();
      return;
    }
    const hipH = crouch ? 34 : 52;
    const hipX = fx, hipY = feetY - hipH;
    const lean = f.state === 'hitstun' ? -0.22 * facing : (f.state === 'blockstun' ? -0.08 * facing : (f.state === 'walk' ? 0.06 * facing : 0));
    const bob = f.state === 'walk' ? Math.sin(t * 10 + (isP1 ? 0 : 2)) * 3 : Math.sin(t * 2.2) * 1.5;
    const shoulderX = hipX + lean * 40, shoulderY = hipY - 34 + bob * 0.3;
    const headX = shoulderX + lean * 26, headY = shoulderY - 16;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(fx, FLOOR_Y + 4, 34, 6, 0, 0, Math.PI * 2); ctx.fill();
    // legs
    const step = f.state === 'walk' ? Math.sin(t * 10) * 12 : 0;
    const frontFootX = fx + facing * (10 + step), backFootX = fx - facing * (10 - step);
    const frontKneeX = (hipX + frontFootX) / 2 + facing * 4, backKneeX = (hipX + backFootX) / 2 - facing * 4;
    const kneeY = feetY - hipH * 0.55;
    limb(ctx, hipX, hipY, frontKneeX, kneeY, pal.secondary, 11);
    limb(ctx, frontKneeX, kneeY, frontFootX, feetY - 2, pal.secondary, 10);
    limb(ctx, hipX, hipY, backKneeX, kneeY, '#0f172a', 11);
    limb(ctx, backKneeX, kneeY, backFootX, feetY - 2, '#0f172a', 10);
    // torso
    limb(ctx, hipX, hipY, shoulderX, shoulderY, pal.primary, 18);
    ctx.fillStyle = pal.accent; ctx.fillRect(Math.min(hipX, shoulderX) - 3, hipY - 4, Math.abs(shoulderX - hipX) + 6, 5);
    // arms — posed by state
    let fHandX = shoulderX + facing * 16, fHandY = shoulderY + 16;
    let bHandX = shoulderX - facing * 10, bHandY = shoulderY + 18;
    if (f.state === 'attack' && f.move) {
      const mv2 = f.move;
      const prog = clamp(f.moveFrame / Math.max(1, mv2.startup), 0, 1);
      const ext = mv2.kind === 'counter' ? 10 : (20 + prog * (mv2.range * 0.35));
      const hY = mv2.height === 'high' ? shoulderY - 6 : (mv2.height === 'low' ? shoulderY + 22 : shoulderY + 8);
      fHandX = shoulderX + facing * ext; fHandY = hY;
      bHandX = shoulderX - facing * 14; bHandY = shoulderY + 20;
    } else if (f.blocking) {
      fHandX = shoulderX + facing * 20; fHandY = shoulderY + 6;
      bHandX = shoulderX + facing * 20; bHandY = shoulderY + 20;
    } else if (f.state === 'hitstun') {
      fHandX = shoulderX - facing * 18; fHandY = shoulderY - 8;
    } else if (f.y > 0) {
      fHandX = shoulderX + facing * 14; fHandY = shoulderY - 10;
      bHandX = shoulderX - facing * 16; bHandY = shoulderY - 6;
    }
    const fElbowX = (shoulderX + fHandX) / 2 + (f.state === 'attack' ? 0 : facing * 6);
    const fElbowY = (shoulderY + fHandY) / 2 + 6;
    const bElbowX = (shoulderX + bHandX) / 2 - facing * 4;
    const bElbowY = (shoulderY + bHandY) / 2 + 6;
    limb(ctx, shoulderX, shoulderY, bElbowX, bElbowY, pal.secondary, 8);
    limb(ctx, bElbowX, bElbowY, bHandX, bHandY, pal.skin, 8);
    limb(ctx, shoulderX, shoulderY, fElbowX, fElbowY, pal.primary, 9);
    limb(ctx, fElbowX, fElbowY, fHandX, fHandY, pal.skin, 9);
    // gloves / weapon accent
    ctx.fillStyle = pal.accent;
    ctx.beginPath(); ctx.arc(fHandX, fHandY, 6, 0, Math.PI * 2); ctx.fill();
    // head
    ctx.fillStyle = pal.skin; ctx.beginPath(); ctx.arc(headX, headY, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.primary; ctx.beginPath(); ctx.arc(headX, headY - 3, 11, 0, Math.PI); ctx.fill();
    // halo ring above head (the Iron Halo) — glows with meter
    const meterGlow = 0.35 + 0.65 * (f.meter / MAX_METER);
    ctx.save();
    ctx.globalAlpha = meterGlow;
    ctx.strokeStyle = f.meter >= MAX_METER ? '#fbbf24' : pal.accent;
    ctx.lineWidth = f.meter >= MAX_METER ? 4 : 2;
    ctx.beginPath(); ctx.ellipse(headX, headY - 16, 16, 5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    // counter stance shimmer
    if (f.state === 'attack' && f.move && f.move.kind === 'counter') {
      ctx.save(); ctx.globalAlpha = 0.35 + 0.2 * Math.sin(t * 8);
      ctx.strokeStyle = '#c4b5fd'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(fx, feetY - 55, 46, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    ctx.restore();
    // hitbox / hurtbox overlays (training)
    if (G.showHitboxes) {
      const hb = fighterHurtbox(f);
      ctx.save(); ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 1.5;
      ctx.strokeRect(w2s(hb.x + 23) - 23 * SX, y2s(hb.y + hb.h), hb.w * SX, hb.h * SX);
      if (f.state === 'attack' && f.move) {
        const mhb = moveHitbox(f, f.move);
        ctx.strokeStyle = '#ef4444';
        ctx.strokeRect(w2s(mhb.x), y2s(mhb.y + mhb.h), mhb.w * SX, mhb.h * SX);
      }
      ctx.restore();
    }
  }

  function drawProjectiles(ctx) {
    const sim = G.sim; if (!sim) return;
    for (const p of sim.projectiles) {
      const x = w2s(p.x), y = y2s(p.y);
      ctx.fillStyle = '#fca5a5';
      ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
    }
    for (const tr of sim.traps) {
      const x = w2s(tr.x), y = FLOOR_Y;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.moveTo(x, y - 18); ctx.lineTo(x + 10, y); ctx.lineTo(x - 10, y); ctx.closePath(); ctx.fill();
    }
  }

  function drawHUD(ctx) {
    const sim = G.sim; if (!sim) return;
    const p1 = FIGHTER_MAP[G.match.p1Id], p2 = G.match.boss ? WARDEN : FIGHTER_MAP[G.match.p2Id];
    ctx.textBaseline = 'middle';
    // health bars
    const barW = 380, barH = 18, y0 = 22;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(36, y0 - 4, barW + 8, barH + 8);
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(G.w - 44 - barW, y0 - 4, barW + 8, barH + 8);
    const hp1 = sim.a.hp / sim.a.maxHp, hp2 = sim.b.hp / sim.b.maxHp;
    const g1 = ctx.createLinearGradient(36, 0, 416, 0);
    g1.addColorStop(0, hp1 > 0.3 ? '#a3e635' : '#f87171'); g1.addColorStop(1, hp1 > 0.3 ? '#22d3ee' : '#ef4444');
    ctx.fillStyle = g1; ctx.fillRect(40, y0, barW * hp1, barH);
    ctx.fillStyle = hp2 > 0.3 ? '#a3e635' : '#f87171'; ctx.fillRect(G.w - 40 - barW * hp2, y0, barW * hp2, barH);
    // names + round pips
    ctx.font = '700 15px system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
    ctx.fillText(p1.name.toUpperCase(), 40, y0 + barH + 16);
    ctx.textAlign = 'right';
    ctx.fillText(p2.name.toUpperCase(), G.w - 40, y0 + barH + 16);
    ctx.textAlign = 'left';
    for (let i = 0; i < 2; i++) {
      ctx.fillStyle = i < sim.a.roundsWon ? '#fbbf24' : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(52 + i * 18, y0 + barH + 34, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = i < sim.b.roundsWon ? '#fbbf24' : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(G.w - 52 - i * 18, y0 + barH + 34, 6, 0, Math.PI * 2); ctx.fill();
    }
    // timer
    ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(480, 40, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 22px "Arial Black", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.fillText(String(Math.ceil(G.timerSec)), 480, 41);
    // Halo meters
    const mY = y0 + barH + 48;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(40, mY, 240, 10); ctx.fillRect(G.w - 280, mY, 240, 10);
    const mg = ctx.createLinearGradient(40, 0, 280, 0); mg.addColorStop(0, '#f472b6'); mg.addColorStop(1, '#fbbf24');
    ctx.fillStyle = mg; ctx.fillRect(40, mY, 240 * (sim.a.meter / MAX_METER), 10);
    ctx.fillStyle = mg; ctx.fillRect(G.w - 280 + 240 * (1 - sim.b.meter / MAX_METER), mY, 240 * (sim.b.meter / MAX_METER), 10);
    ctx.fillStyle = '#fbbf24'; ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('HALO', 40, mY + 20);
    ctx.textAlign = 'right'; ctx.fillText('HALO', G.w - 40, mY + 20); ctx.textAlign = 'left';
    // combo counters
    if (sim.a.combo >= 2) {
      ctx.fillStyle = '#f472b6'; ctx.font = '900 26px "Arial Black", system-ui, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(`${sim.a.combo} HITS`, 40, 150);
    }
    if (sim.b.combo >= 2) {
      ctx.fillStyle = '#f472b6'; ctx.font = '900 26px "Arial Black", system-ui, sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(`${sim.b.combo} HITS`, G.w - 40, 150); ctx.textAlign = 'left';
    }
    // phase / boss tag
    if (G.match.boss) {
      ctx.fillStyle = '#f87171'; ctx.font = '900 14px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(sim.b.phase === 2 ? 'THE WARDEN — PHASE 2' : 'THE WARDEN', 480, 92); ctx.textAlign = 'left';
    }
    // announcements
    if (G.announce) {
      ctx.save();
      ctx.globalAlpha = clamp(1.2 - G.phaseFrame / 90, 0, 1);
      ctx.fillStyle = '#fff'; ctx.font = '900 54px "Arial Black", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(G.announce, 480, 240);
      ctx.fillText(G.announce, 480, 240);
      if (G.announceSub) {
        ctx.font = '700 18px system-ui, sans-serif'; ctx.fillStyle = '#fbbf24';
        ctx.fillText(G.announceSub, 480, 280);
      }
      ctx.restore(); ctx.textAlign = 'left';
    }
    // training overlays
    if (G.mode === 'training') {
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(16, G.h - 96, 420, 80);
      ctx.fillStyle = '#fff'; ctx.font = '12px system-ui, sans-serif'; ctx.textAlign = 'left';
      const lines = [
        `Dummy: ${G.dummyMode}  |  Hitboxes [H] ${G.showHitboxes ? 'ON' : 'off'}  Frame data [F] ${G.showFrameData ? 'ON' : 'off'}  Inputs [I] ${G.showInputs ? 'ON' : 'off'}`,
        `P1: ${sim.a.state}${sim.a.move ? ' ' + sim.a.move.name + ' f' + sim.a.moveFrame : ''}  hp ${sim.a.hp}  meter ${Math.round(sim.a.meter)}`,
        `P2: ${sim.b.state}${sim.b.move ? ' ' + sim.b.move.name + ' f' + sim.b.moveFrame : ''}  hp ${sim.b.hp}  meter ${Math.round(sim.b.meter)}`,
        `D cycles dummy (idle/block/jump/record/playback)  •  R toggles record  •  Esc pause`,
      ];
      lines.forEach((l, i) => ctx.fillText(l, 26, G.h - 78 + i * 17));
      if (G.showFrameData && sim.a.move) {
        const m = sim.a.move;
        ctx.fillStyle = '#fbbf24'; ctx.font = '700 13px system-ui, sans-serif';
        ctx.fillText(`${m.name}: ${m.startup}/${m.active}/${m.recovery}  dmg ${m.damage}  range ${m.range}  ${m.type}`, 26, G.h - 110);
      }
      if (G.showInputs) {
        ctx.fillStyle = '#22d3ee'; ctx.font = '700 13px system-ui, sans-serif';
        const last = G.lastEvents.filter((e) => e.type === 'moveStart').slice(-4).map((e) => e.move).join(' ');
        ctx.fillText(`Recent inputs: ${last}`, 26, G.h - 126);
      }
    }
    // mode tag
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${G.mode.toUpperCase()}${G.mode === 'arcade' && G.match ? ' — MATCH ' + (G.match.ladderIdx + 1) : ''}   Simple: ${G.simpleMode ? 'ON' : 'OFF'}`, G.w - 16, G.h - 12);
    ctx.textAlign = 'left';
  }

  // ---------- menu rendering ----------
  function drawButton(ctx, x, y, w, h, label, selected, sub) {
    ctx.save();
    ctx.fillStyle = selected ? '#fbbf24' : 'rgba(15,23,42,0.85)';
    ctx.strokeStyle = selected ? '#fff' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = selected ? 3 : 1;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = selected ? '#111827' : '#fff';
    ctx.font = '700 17px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 - (sub ? 8 : 0));
    if (sub) { ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = selected ? '#444' : '#94a3b8'; ctx.fillText(sub, x + w / 2, y + h / 2 + 13); }
    ctx.restore();
    G.clickRects.push({ x, y, w, h, idx: G.menuItems.findIndex((m) => m.label === label) });
  }

  function renderTitle(ctx) {
    drawStage(ctx, 0, G.frame / 60);
    ctx.fillStyle = 'rgba(2,6,23,0.55)'; ctx.fillRect(0, 0, G.w, G.h);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fbbf24'; ctx.font = '900 64px "Arial Black", system-ui, sans-serif';
    ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 8;
    ctx.strokeText('IRON HALO', 480, 96); ctx.fillText('IRON HALO', 480, 96);
    ctx.fillStyle = '#fff'; ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText('A 2D fighting game — eight fighters, one Halo, zero mercy.', 480, 140);
    G.clickRects = [];
    const items = G.menuItems;
    items.forEach((it, i) => {
      drawButton(ctx, 330, 180 + i * 46, 300, 38, it.label, i === G.menuIdx);
    });
    ctx.fillStyle = '#94a3b8'; ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('Arrows / WASD to move • Enter to confirm • H for How to Play • Esc to pause', 480, 180 + items.length * 46 + 16);
    ctx.fillText(`Arcade clears: ${G.save.arcadeClears || 0}   •   Survival best: ${G.save.survivalBest || 0} wins   •   Difficulty: ${G.difficulty}`, 480, 180 + items.length * 46 + 36);
    ctx.textAlign = 'left';
  }

  function renderSelect(ctx) {
    drawStage(ctx, 3, G.frame / 60);
    ctx.fillStyle = 'rgba(2,6,23,0.6)'; ctx.fillRect(0, 0, G.w, G.h);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff'; ctx.font = '900 30px "Arial Black", system-ui, sans-serif';
    ctx.fillText(G.mode === 'versus' && G.selectSide === 1 ? 'PLAYER 2 — CHOOSE YOUR FIGHTER' : 'CHOOSE YOUR FIGHTER', 480, 44);
    ctx.font = '700 13px system-ui, sans-serif'; ctx.fillStyle = '#fbbf24';
    ctx.fillText('← → to pick • ↑ ↓ to change color • Enter to confirm • Esc back', 480, 72);
    const idx = G.mode === 'versus' && G.selectSide === 1 ? G.selFighter2 : G.selFighter;
    G.clickRects = [];
    FIGHTERS.forEach((f, i) => {
      const cx = 90 + (i % 4) * 210, cy = 110 + Math.floor(i / 4) * 150;
      const sel = i === idx;
      ctx.fillStyle = sel ? 'rgba(251,191,36,0.25)' : 'rgba(15,23,42,0.85)';
      ctx.strokeStyle = sel ? '#fbbf24' : 'rgba(255,255,255,0.25)'; ctx.lineWidth = sel ? 3 : 1;
      ctx.beginPath(); ctx.roundRect(cx, cy, 190, 130, 12); ctx.fill(); ctx.stroke();
      ctx.fillStyle = f.palette.primary; ctx.beginPath(); ctx.arc(cx + 95, cy + 42, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = f.palette.skin; ctx.beginPath(); ctx.arc(cx + 95, cy + 36, 12, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText(f.name, cx + 95, cy + 86);
      ctx.fillStyle = '#94a3b8'; ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(f.archetype.toUpperCase(), cx + 95, cy + 106);
      G.clickRects.push({ x: cx, y: cy, w: 190, h: 130, fighter: i });
    });
    // move list for selected fighter
    const f = FIGHTERS[idx];
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(15,23,42,0.9)'; ctx.beginPath(); ctx.roundRect(60, 420, 840, 160, 12); ctx.fill();
    ctx.strokeStyle = f.palette.primary; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 18px system-ui, sans-serif';
    ctx.fillText(`${f.name} — ${f.title}  •  Color ${G.selCostume + 1}/3`, 80, 444);
    ctx.fillStyle = '#cbd5e1'; ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(f.blurb, 80, 466);
    const cols = ['', ''];
    ctx.font = '12px system-ui, sans-serif';
    f.moves.forEach((m, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const x = 80 + col * 420, y = 490 + row * 18;
      if (y > 566) return;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(`${m.name} — ${m.input === 'special1' ? 'QCF + Special' : m.input === 'special2' ? 'Charge + Special' : m.input} • ${m.startup}/${m.active}/${m.recovery} • ${m.damage} dmg`, x, y);
    });
    ctx.textAlign = 'left';
  }

  function renderHowto(ctx) {
    ctx.fillStyle = '#0b1026'; ctx.fillRect(0, 0, G.w, G.h);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '900 30px "Arial Black", system-ui, sans-serif';
    ctx.fillText('HOW TO PLAY', 60, 50);
    const lines = [
      'P1: WASD move • J Light • K Heavy • L Special • Space Block • J+K Throw',
      'P2 (Versus): Arrows move • Numpad 1 Light • Numpad 2 Heavy • Numpad 3 Special • Numpad 0 Block',
      'Gamepad: stick move • A Light • X Heavy • Y Special • RB Block • LB dash',
      'Touch: on-screen stick + buttons (Light / Heavy / Special / Block / Throw).',
      '',
      'MOTION INPUTS — Special 1: ↓ ↘ → + Special (quarter-circle forward).',
      'Special 2: hold ← for 30 frames, then → + Special (charge).',
      'Double-tap → to dash, double-tap ← to roll (invulnerable). Air dash: double-tap → in air.',
      'Simple Mode (title menu): direction + Special, no motion inputs needed.',
      '',
      'HALO METER — builds as you deal and take damage.',
      '  EX move: Special + Heavy together (25%) — faster, +45% damage.',
      '  Super: Light + Heavy + Special together (100%) — huge cinematic attack.',
      '  Roman cancel: Light + Heavy during a move\'s recovery (50%) — cancel into anything.',
      '  Halo Burst: Light + Heavy while being hit (100%) — breaks the combo, but leaves you meterless.',
      '',
      'COMBAT — Light > Heavy > Special cancel chains. Throws beat blocking; blocking beats strikes;',
      'crouch-block beats lows but not overheads; stand-block beats overheads but not lows.',
      'Throw-tech: press Throw the same moment your opponent throws you.',
      'First to 2 rounds wins. Timer 99 seconds.',
    ];
    ctx.font = '14px system-ui, sans-serif'; ctx.fillStyle = '#cbd5e1';
    lines.forEach((l, i) => ctx.fillText(l, 60, 92 + i * 24));
    ctx.fillStyle = '#fbbf24'; ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText('Enter / Esc — back', 60, 92 + lines.length * 24 + 10);
  }

  function renderTrials(ctx) {
    ctx.fillStyle = '#0b1026'; ctx.fillRect(0, 0, G.w, G.h);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = '900 28px "Arial Black", system-ui, sans-serif';
    ctx.fillText('COMBO TRIALS', 60, 46);
    ctx.font = '700 14px system-ui, sans-serif'; ctx.fillStyle = '#fbbf24';
    ctx.fillText('← → change fighter • ↑ ↓ change trial • Enter to attempt • Esc back', 60, 76);
    const f = FIGHTERS[G.trialFighter];
    ctx.fillStyle = '#fff'; ctx.font = '900 20px system-ui, sans-serif';
    ctx.fillText(`${f.name} — ${f.title}`, 60, 110);
    G.clickRects = [];
    TRIAL_TEMPLATES.forEach((t, i) => {
      const done = !!(G.save.trials && G.save.trials[`${f.id}:${i}`]);
      const sel = i === G.trialIdx;
      ctx.fillStyle = sel ? 'rgba(251,191,36,0.25)' : 'rgba(15,23,42,0.85)';
      ctx.strokeStyle = sel ? '#fbbf24' : 'rgba(255,255,255,0.2)'; ctx.lineWidth = sel ? 2 : 1;
      ctx.beginPath(); ctx.roundRect(60, 130 + i * 40, 840, 32, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = done ? '#a3e635' : '#fff'; ctx.font = '700 15px system-ui, sans-serif';
      ctx.fillText(`${done ? '✓ ' : ''}${i + 1}. ${t.name}`, 74, 147 + i * 40);
      ctx.fillStyle = '#94a3b8'; ctx.font = '13px system-ui, sans-serif';
      ctx.fillText(t.seq.join('  >  '), 300, 147 + i * 40);
      ctx.fillStyle = '#fbbf24'; ctx.fillText(done ? 'DONE' : '+10 shards', 800, 147 + i * 40);
    });
  }

  function renderEnd(ctx) {
    drawStage(ctx, 5, G.frame / 60);
    ctx.fillStyle = 'rgba(2,6,23,0.7)'; ctx.fillRect(0, 0, G.w, G.h);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const won = G.endReason.includes('victory') || G.endReason.includes('cleared') || G.endReason.includes('wins the match') && G.stats.wins > 0;
    ctx.fillStyle = won ? '#a3e635' : '#f87171';
    ctx.font = '900 44px "Arial Black", system-ui, sans-serif';
    ctx.fillText(G.endReason.toUpperCase(), 480, 120);
    ctx.fillStyle = '#fff'; ctx.font = '700 18px system-ui, sans-serif';
    const s = G.stats;
    ctx.fillText(`Score: ${G.score}   •   Wins: ${s.wins}   •   Losses: ${s.losses}   •   Rounds won: ${s.roundsWon}`, 480, 180);
    ctx.fillText(`Max combo: ${s.maxCombo}   •   Damage dealt: ${Math.round(s.damageDealt)}   •   XP +${G.xpEarned}   •   Shards +${G.shardsEarned}`, 480, 210);
    ctx.fillStyle = '#94a3b8'; ctx.font = '14px system-ui, sans-serif';
    ctx.fillText(`Seed: ${G.seed}   •   Duration: ${Math.round((Date.now() - G.startTime) / 1000)}s`, 480, 240);
    ctx.fillStyle = '#fbbf24'; ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText('Enter / R — back to title', 480, 300);
    ctx.textAlign = 'left';
  }

  function renderTouchControls(ctx) {
    if (typeof window !== 'undefined' && !('ontouchstart' in window)) return;
    const btns = [
      ['light', 800, 520, 34, '#f59e0b', 'L'],
      ['heavy', 872, 492, 30, '#ef4444', 'H'],
      ['special', 872, 428, 28, '#a78bfa', 'S'],
      ['block', 736, 496, 28, '#38bdf8', 'B'],
      ['throw', 806, 448, 24, '#a3e635', 'T'],
    ];
    G.touchRects = {};
    for (const [name, x, y, r, color, label] of btns) {
      G.touchRects[name] = { x, y, r };
      ctx.save(); ctx.globalAlpha = 0.45;
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.9; ctx.fillStyle = '#fff'; ctx.font = '900 16px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x, y);
      ctx.restore();
    }
    // virtual stick
    const sx = 92, sy = 520;
    G.touchRects.stick = { x: sx, y: sy, r: 52 };
    ctx.save(); ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(sx, sy, 52, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 0.55; ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(sx + G.touch.stickX * 30, sy + G.touch.stickY * 30, 20, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function renderFight(ctx) {
    const t = G.frame / 60;
    ctx.save();
    if (G.shake) G.shake.apply(ctx);
    drawStage(ctx, G.selStage, t);
    const sim = G.sim;
    if (sim) {
      drawProjectiles(ctx);
      drawFighter(ctx, sim.b, costumeOf(G.match.boss ? 'warden' : G.match.p2Id), false);
      drawFighter(ctx, sim.a, costumeOf(G.match.p1Id), true);
      drawHUD(ctx);
    }
    G.particles.render();
    ctx.restore();
    // super flash
    if (G.flash > 0) {
      ctx.save(); ctx.globalAlpha = clamp(G.flash * 2, 0, 0.8);
      ctx.fillStyle = G.flashColor; ctx.fillRect(0, 0, G.w, G.h); ctx.restore();
    }
    renderTouchControls(ctx);
    if (G.paused) {
      ctx.fillStyle = 'rgba(2,6,23,0.75)'; ctx.fillRect(0, 0, G.w, G.h);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '900 40px "Arial Black", system-ui, sans-serif';
      ctx.fillText('PAUSED', 480, 260);
      ctx.font = '700 16px system-ui, sans-serif'; ctx.fillStyle = '#94a3b8';
      ctx.fillText('Esc / Enter — resume', 480, 310);
      ctx.textAlign = 'left';
    }
  }

  // ---------- pointer / touch listeners ----------
  function canvasPos(e) {
    const r = G.canvas.getBoundingClientRect();
    const cx = (e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0));
    const cy = (e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : 0));
    return { x: (cx - r.left) * (G.w / r.width), y: (cy - r.top) * (G.h / r.height) };
  }
  function hitMenu(p) {
    for (const rc of G.clickRects) {
      if (p.x >= rc.x && p.x <= rc.x + rc.w && p.y >= rc.y && p.y <= rc.y + rc.h) {
        if (rc.fighter !== undefined) {
          if (G.mode === 'versus' && G.selectSide === 1) G.selFighter2 = rc.fighter; else G.selFighter = rc.fighter;
          confirmFighterSelect();
          return true;
        }
        if (rc.idx !== undefined && rc.idx >= 0) { G.menuIdx = rc.idx; menuConfirm(); return true; }
      }
    }
    return false;
  }
  function pressTouchButton(p, down) {
    for (const [name, rc] of Object.entries(G.touchRects)) {
      if (name === 'stick') continue;
      if (Math.hypot(p.x - rc.x, p.y - rc.y) <= rc.r + 6) {
        if (name === 'block') G.touch.block = down;
        else if (down) G.touch[name] = true;
        return true;
      }
    }
    return false;
  }
  function onPointerDown(e) {
    const p = canvasPos(e);
    if (G.screen === 'fight' && !G.paused) {
      if (pressTouchButton(p, true)) return;
      const st = G.touchRects.stick;
      if (st && Math.hypot(p.x - st.x, p.y - st.y) <= st.r + 20) {
        G.touch.active = true; G.touch._stickId = 'mouse';
        G.touch._ox = st.x; G.touch._oy = st.y;
        G.touch.stickX = clamp((p.x - st.x) / 40, -1, 1);
        G.touch.stickY = clamp((p.y - st.y) / 40, -1, 1);
      }
      return;
    }
    hitMenu(p);
  }
  function onPointerMove(e) {
    if (!G.touch.active) return;
    const p = canvasPos(e);
    G.touch.stickX = clamp((p.x - G.touch._ox) / 40, -1, 1);
    G.touch.stickY = clamp((p.y - G.touch._oy) / 40, -1, 1);
  }
  function onPointerUp(e) {
    G.touch.block = false; G.touch.active = false; G.touch.stickX = 0; G.touch.stickY = 0;
  }
  function onTouchStart(e) {
    if (e.preventDefault) e.preventDefault();
    for (const t of e.changedTouches || []) {
      const p = canvasPos({ clientX: t.clientX, clientY: t.clientY });
      if (G.screen === 'fight' && !G.paused) {
        if (pressTouchButton(p, true)) continue;
        const st = G.touchRects.stick;
        if (st && Math.hypot(p.x - st.x, p.y - st.y) <= st.r + 20) {
          G.touch.active = true; G.touch._stickId = t.identifier;
          G.touch._ox = st.x; G.touch._oy = st.y;
        }
      } else hitMenu(p);
    }
  }
  function onTouchMove(e) {
    if (e.preventDefault) e.preventDefault();
    if (!G.touch.active) return;
    for (const t of e.changedTouches || []) {
      if (t.identifier !== G.touch._stickId) continue;
      const p = canvasPos({ clientX: t.clientX, clientY: t.clientY });
      G.touch.stickX = clamp((p.x - G.touch._ox) / 40, -1, 1);
      G.touch.stickY = clamp((p.y - G.touch._oy) / 40, -1, 1);
    }
  }
  function onTouchEnd(e) {
    for (const t of e.changedTouches || []) {
      if (t.identifier === G.touch._stickId) { G.touch.active = false; G.touch.stickX = 0; G.touch.stickY = 0; }
    }
    G.touch.block = false;
  }
  function addListener(el, type, fn, opts) {
    el.addEventListener(type, fn, opts);
    G.listeners.push([el, type, fn, opts]);
  }

  // ---------- public API ----------
  function doPause() {
    if (G.screen !== 'fight') return;
    G.paused = true;
    try { if (G.audio) G.audio.duckMusic(0.3); } catch (e) {}
    try { if (G.cb.onPause) G.cb.onPause(); } catch (e) {}
  }
  function doResume() {
    G.paused = false;
    try { if (G.audio) G.audio.duckMusic(1); } catch (e) {}
  }

  return {
    id: 'halo',
    title: 'Iron Halo',
    init(ctx, options) {
      G.ctx = ctx; G.opts = options || {};
      G.canvas = (options && options.canvas) || null;
      G.w = (options && options.width) || 960;
      G.h = (options && options.height) || 600;
      G.dpr = (options && options.dpr) || 1;
      G.seed = (options && options.seed) || 1;
      G.difficulty = (options && options.difficulty) || 'normal';
      G.audio = (options && options.audio) || null;
      G.input = (options && options.input) || null;
      G.cb = (options && options.callbacks) || {};
      G.rng = (options && options.rng) || makeRng(G.seed);
      const save = (options && options.save) || {};
      if (!save.games) save.games = {};
      if (!save.games.halo) save.games.halo = defaultHaloSave();
      G.save = save.games.halo;
      G.simpleMode = !!G.save.simpleMode;
      const settings = save.settings || {};
      G.reducedMotion = !!settings.reducedMotion;
      G.particles = createParticles(ctx, { reducedMotion: G.reducedMotion, max: 350 });
      G.shake = createShake({ enabled: !G.reducedMotion });
      G.startTime = Date.now();
      buildTitleMenu();
      buildAmbient();
      if (G.canvas) {
        addListener(G.canvas, 'touchstart', onTouchStart, { passive: false });
        addListener(G.canvas, 'touchmove', onTouchMove, { passive: false });
        addListener(G.canvas, 'touchend', onTouchEnd, { passive: false });
        addListener(G.canvas, 'touchcancel', onTouchEnd, { passive: false });
        addListener(G.canvas, 'mousedown', onPointerDown);
        addListener(G.canvas, 'mousemove', onPointerMove);
        addListener(G.canvas, 'mouseup', onPointerUp);
      }
      musicStart('halo');
    },
    update(dt) {
      if (G.destroyed) return;
      G.frame++;
      const step = dt || 1 / 60;
      for (let i = G.tweens.length - 1; i >= 0; i--) {
        G.tweens[i].update(step);
        if (G.tweens[i].done) G.tweens.splice(i, 1);
      }
      if (G.particles) G.particles.update(step);
      if (G.shake) G.shake.update(step);
      if (G.flash > 0) G.flash = Math.max(0, G.flash - step * 1.5);
      // ambient drift
      const st = stageDef();
      for (const a of G.ambient) {
        if (a.kind === 'rain') { a.y += a.v * 4 * step; a.x -= a.v * 0.4 * step; if (a.y > G.h) { a.y = -10; a.x = G.rng.range(0, G.w); } }
        else if (a.kind === 'embers' || a.kind === 'sparks') { a.y -= a.v * 0.5 * step; if (a.y < 0) a.y = G.h; }
        else { a.y += Math.sin(G.frame / 60 + a.ph) * 0.15; }
      }
      const I = G.input;
      if (G.paused) {
        // Paused: only Escape / Enter resumes (shell also calls resume()).
        if (G.screen === 'fight' && I && (I.pressed('Escape') || I.pressed('Enter'))) doResume();
        return;
      }
      if (G.screen === 'fight' && G.sim) {
        if (I && I.pressed('Escape')) { doPause(); return; }
        if (I && I.pressed('KeyH')) { G.showHitboxes = !G.showHitboxes; toast(`Hitboxes ${G.showHitboxes ? 'ON' : 'off'}`); }
        if (I && I.pressed('KeyF')) { G.showFrameData = !G.showFrameData; toast(`Frame data ${G.showFrameData ? 'ON' : 'off'}`); }
        if (I && I.pressed('KeyI')) { G.showInputs = !G.showInputs; }
        if (G.mode === 'training' && I && I.pressed('KeyD')) {
          const modes = ['idle', 'block', 'jump', 'record', 'playback'];
          const next = modes[(modes.indexOf(G.dummyMode) + 1) % modes.length];
          G.dummyMode = next;
          if (next === 'record') { G.dummyRecording = []; G.dummyRec = true; }
          else G.dummyRec = false;
          if (next === 'playback') { G.dummyPlayback = G.dummyRecording.slice(); toast(`Playing back ${G.dummyPlayback.length} recorded frames`); }
          toast(`Dummy: ${next}`);
        }
        if (G.mode === 'training' && I && I.pressed('KeyR')) {
          G.dummyRec = !G.dummyRec;
          if (G.dummyRec) { G.dummyRecording = []; G.dummyMode = 'record'; toast('Recording dummy…'); }
          else { G.dummyPlayback = G.dummyRecording.slice(); toast(`Recorded ${G.dummyPlayback.length} frames`); }
        }
        updateFight();
      } else {
        updateMenus();
      }
    },
    render() {
      const ctx = G.ctx;
      if (!ctx || G.destroyed) return;
      ctx.save();
      ctx.clearRect(0, 0, G.w, G.h);
      if (G.screen === 'title') renderTitle(ctx);
      else if (G.screen === 'select') renderSelect(ctx);
      else if (G.screen === 'howto') renderHowto(ctx);
      else if (G.screen === 'trials') renderTrials(ctx);
      else if (G.screen === 'end') renderEnd(ctx);
      else renderFight(ctx);
      ctx.restore();
    },
    pause() { doPause(); },
    resume() { doResume(); },
    destroy() {
      G.destroyed = true;
      musicStop();
      for (const [el, type, fn, opts] of G.listeners) {
        try { el.removeEventListener(type, fn, opts); } catch (e) {}
      }
      G.listeners.length = 0;
      if (G.particles) G.particles.clear();
    },
    getRunSummary() {
      const s = G.stats;
      const best = Math.max(G.save.arcadeBest || 0, G.save.survivalBest || 0, G.score);
      return {
        score: G.score || s.wins * 1000 + Math.round(s.damageDealt),
        best,
        xpEarned: G.xpEarned,
        shardsEarned: G.shardsEarned,
        stats: { wins: s.wins, losses: s.losses, maxCombo: s.maxCombo, roundsWon: s.roundsWon },
        seed: G.seed,
        durationSec: Math.round((Date.now() - G.startTime) / 1000),
      };
    },
    // exposed for headless tests / debugging (not part of the Game interface)
    _sim: () => G.sim,
    _state: () => G,
  };
}
