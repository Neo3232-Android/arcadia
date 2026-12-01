// paddle.js — Paddle Circuit (game 4 of ARCADIA).
// A paddle-sport career game: two paddles, a ball, spin/angle physics.
// Modes: Quick Match (Rookie/Pro/Ace AI), Local 2-Player, CIRCUIT career
// (8-opponent bracket: quarter-final, semi-final, final, then a championship
// match against the machine boss VEX-9). Between career matches the player
// spends match winnings on paddle upgrades and skins. All procedural content
// (bracket seeding, AI error rolls, hazards) derives from options.rng, so a
// seed reproduces the same run. No trademarked names are used.
import { createParticles, createShake, tween, easings } from '../engine/particles.js';
import { makeRng, hashSeed } from '../engine/rng.js';

// ---------------------------------------------------------------------------
// Opponent roster — deterministic definitions.
// ---------------------------------------------------------------------------
const ROSTER = [
  { key: 'sniper', name: 'Vera Kross', personality: 'Sniper', color: '#22d3ee',
    reactionMs: 170, errorRate: 0.06, speed: 520,
    tell: 'Glows before a corner shot', blurb: 'Precise corner shots. Watch the glow.' },
  { key: 'defender', name: 'Otto Braun', personality: 'Defender', color: '#a3e635',
    reactionMs: 240, errorRate: 0.02, speed: 380,
    tell: 'Never rushes — waits at centre', blurb: 'Rarely misses. Outlast him.' },
  { key: 'trickster', name: 'Mina Fox', personality: 'Trickster', color: '#f472b6',
    reactionMs: 200, errorRate: 0.09, speed: 480,
    tell: 'Fakes a spin, then flips it', blurb: 'Fake-outs and sudden spin changes.' },
  { key: 'speedster', name: 'Jett Vale', personality: 'Speedster', color: '#fbbf24',
    reactionMs: 120, errorRate: 0.14, speed: 640,
    tell: 'Darts wildly — leaves gaps', blurb: 'Very fast paddle, wild errors.' },
  { key: 'wall', name: 'Bram Stone', personality: 'Wall', color: '#94a3b8',
    reactionMs: 260, errorRate: 0.015, speed: 360,
    tell: 'Returns everything, weak attack', blurb: 'A human wall. Weak attack, endless returns.' },
  { key: 'gambler', name: 'Lucky Reyes', personality: 'Gambler', color: '#a78bfa',
    reactionMs: 210, errorRate: 0.12, speed: 500,
    tell: 'Random power shots — watch the wind-up', blurb: 'Rolls the dice on huge power shots.' },
  { key: 'stunner', name: 'Ivy Thorn', personality: 'Stunner', color: '#fb7185',
    reactionMs: 190, errorRate: 0.07, speed: 460,
    tell: 'Heavy spin — the ball curves hard', blurb: 'Every return carries heavy spin.' },
  { key: 'phantom', name: 'Shade Null', personality: 'Phantom', color: '#67e8f9',
    reactionMs: 150, errorRate: 0.10, speed: 560,
    tell: 'Blinks (teleports) on cooldown', blurb: 'Teleports her paddle. Bait the blink.' },
];

const BOSS = { key: 'vex9', name: 'VEX-9', personality: 'Machine Boss', color: '#f87171',
  reactionMs: 110, errorRate: 0.05, speed: 620,
  tell: 'Phases: calm, then faster with spin shots',
  blurb: 'A machine champion. Two phases — it gets faster and spinnier.' };

// Deterministic opponent definition for testing / bracket seeding.
// tier: 0..7 selects a roster personality, 8 (or 'boss') selects VEX-9,
// a personality key string selects that personality, anything else picks
// from the roster by hashing the seed. Small stat jitter comes from the
// seeded RNG so the same (seed, tier) always returns the same opponent.
export function makeOpponent(seed, tier) {
  const rng = makeRng(hashSeed(String(seed) + ':' + String(tier)));
  let base;
  if (tier === 8 || tier === 'boss' || tier === 'vex9') base = BOSS;
  else if (typeof tier === 'string' && ROSTER.some((o) => o.key === tier)) {
    base = ROSTER.find((o) => o.key === tier);
  } else if (typeof tier === 'number') base = ROSTER[((tier % 8) + 8) % 8];
  else base = ROSTER[Math.floor(rng.next() * ROSTER.length)];
  const jitter = (v, amt) => Math.max(1, Math.round(v + rng.gaussian() * amt));
  return {
    key: base.key, name: base.name, personality: base.personality,
    color: base.color, tell: base.tell, blurb: base.blurb,
    reactionMs: jitter(base.reactionMs, 12),
    errorRate: Math.max(0.005, Math.min(0.3, base.errorRate + rng.gaussian() * 0.012)),
    speed: jitter(base.speed, 18),
    isBoss: base.key === 'vex9',
  };
}

const QUICK_TIERS = {
  easy: { label: 'Rookie', reactionMul: 1.7, errorMul: 2.4, speedMul: 0.72, name: 'Rookie Bot' },
  normal: { label: 'Pro', reactionMul: 1.0, errorMul: 1.0, speedMul: 1.0, name: 'Pro Bot' },
  hard: { label: 'Ace', reactionMul: 0.72, errorMul: 0.5, speedMul: 1.15, name: 'Ace Bot' },
};

const SKINS = [
  { key: 'standard', name: 'Standard', color: '#22d3ee', price: 0 },
  { key: 'ember', name: 'Ember', color: '#fb923c', price: 150 },
  { key: 'frost', name: 'Frost', color: '#7dd3fc', price: 150 },
  { key: 'volt', name: 'Volt', color: '#a3e635', price: 200 },
];

const UPGRADES = [
  { key: 'wide', name: 'Wide Paddle', desc: '+28 paddle height', price: 80 },
  { key: 'fast', name: 'Fast Paddle', desc: '+25% paddle speed', price: 80 },
  { key: 'spin', name: 'Spin Master', desc: '+60% spin on your hits', price: 100 },
  { key: 'serve', name: 'Power Serve', desc: 'Serves 35% faster', price: 60 },
  { key: 'shield', name: 'Shield', desc: 'One save per match', price: 90 },
  { key: 'slowmo', name: 'Slow-Mo', desc: '3 slow-mo uses per match', price: 110 },
];

const SET_TARGET = 7;   // first to 7, win by 2
const SET_CAP = 11;     // hard cap
const SETS_TO_WIN = 2;  // best of 3

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

export default function createGame() {
  // ---- closure state -------------------------------------------------------
  let ctx = null, canvas = null, opts = null;
  let W = 960, H = 600, dpr = 1;
  let rng = makeRng(1);
  let audio = null, input = null, cb = {}, save = null, blob = null;
  let particles = null, shake = null;
  let reducedMotion = false;
  let destroyed = false;
  const startTime = Date.now();

  const S = {
    screen: 'title', // title | howto | quick | bracket | shop | match | matchEnd | champion
    paused: false,
    menuIndex: 0,
    mode: 'quick', // quick | 2p | career
    difficulty: 'normal',
    opponent: null,       // current AI definition (null in 2P)
    isBoss: false,
    bossPhase: 1,
    // match state
    phase: 'serve',       // serve | countdown | rally | point | setEnd
    phaseT: 0,
    countdown: 3,
    sets: [0, 0], points: [0, 0],
    server: 0,            // 0 = P1 serves, 1 = P2/AI serves
    ball: { x: 480, y: 300, vx: 0, vy: 0, spin: 0, speed: 0 },
    trail: [],
    p1: { y: 300, h: 96, speed: 520, vy: 0, flash: 0 },
    p2: { y: 300, h: 96, speed: 480, vy: 0, flash: 0 },
    rallyHits: 0, rally: 0, maxRally: 0, rallies: 0,
    matchTime: 0, serveDir: 1,
    shieldUsed: false, slowMoUses: 0, slowMoT: 0,
    // AI state
    aiTargetY: 300, aiReactT: 0, aiErr: 0, aiTeleportCd: 6, aiGlow: 0, aiWindup: 0,
    // hazards
    hazards: { bumpers: [], wind: false, windT: 0, windDir: 1, windOn: false, shrink: false },
    courtInset: 0, courtInsetTarget: 0,
    // career
    career: null, // { round: 0..3, bracket: [oppDefs x7], results: {}, coins, upgrades, skin }
    coins: 0,
    upgrades: { wide: false, fast: false, spin: false, serve: false, shield: false, slowmo: false },
    skin: 'standard',
    shopIndex: 0,
    lastResult: null, // { won, p1Sets, p2Sets, points, reason }
    // run totals
    pointsWon: 0, matchesWon: 0, matchesPlayed: 0,
    xpEarned: 0, shardsEarned: 0,
    banner: '', bannerT: 0,
    buttons: [],
    attract: { ball: { x: 480, y: 300, vx: 320, vy: 140 }, p1y: 300, p2y: 300 },
    tweenList: [],
  };

  // ---- safe wrappers -------------------------------------------------------
  function sfx(name, o) { try { if (audio && audio.sfx) audio.sfx(name, o); } catch (e) {} }
  function musicStart(id) { try { if (audio && audio.music) audio.music.start(id); } catch (e) {} }
  function musicCross(id) { try { if (audio && audio.music) audio.music.crossfade(id); } catch (e) {} }
  function musicStop() { try { if (audio && audio.music) audio.music.stop(); } catch (e) {} }
  function musicIntensity(v) { try { if (audio && audio.music) audio.music.setIntensity(v); } catch (e) {} }
  function duck(v) { try { if (audio && audio.duckMusic) audio.duckMusic(v); } catch (e) {} }
  function toast(msg) { try { if (cb.onToast) cb.onToast(msg); } catch (e) {} }
  function emit(type, payload) { try { if (cb.onEvent) cb.onEvent({ type, ...(payload || {}) }); } catch (e) {} }
  function pressed(code) { try { return !!(input && input.pressed && input.pressed(code)); } catch (e) { return false; } }
  function actionPressed(a) { try { return !!(input && input.actionPressed && input.actionPressed(a)); } catch (e) { return false; } }
  function keyDown(code) { try { return !!(input && input.keys && input.keys.has(code)); } catch (e) { return false; } }
  function padAxis(i) { try { return (input && input.padAxis) ? input.padAxis(i) : 0; } catch (e) { return 0; } }
  function stickY() { try { const s = input && input.stick ? input.stick() : null; return s && s.active ? s.y : 0; } catch (e) { return 0; } }

  function skinColor() {
    const sk = SKINS.find((s) => s.key === S.skin);
    return sk ? sk.color : '#22d3ee';
  }
  function paddleHeight() { return 96 + (S.upgrades.wide ? 28 : 0); }
  function paddleSpeed() { return 520 * (S.upgrades.fast ? 1.25 : 1); }

  function defaultBlob() {
    return { bestScore: 0, matchesWon: 0, matchesPlayed: 0, champion: false,
      career: null, upgrades: {}, skins: ['standard'], skin: 'standard' };
  }
  function persist() {
    if (!blob) return;
    blob.bestScore = Math.max(blob.bestScore || 0, S.pointsWon);
    blob.matchesWon = S.matchesWon;
    blob.matchesPlayed = S.matchesPlayed;
    blob.upgrades = { ...S.upgrades };
    blob.skin = S.skin;
    blob.skins = SKINS.filter((s) => s.key === 'standard' || (S.career && S.career.skinsOwned && S.career.skinsOwned.includes(s.key)) || (blob.skins || []).includes(s.key)).map((s) => s.key);
    if (S.career) blob.career = { round: S.career.round, coins: S.coins, bracket: S.career.bracket, results: S.career.results, skinsOwned: S.career.skinsOwned || [] };
    else if (blob.champion) blob.career = null;
  }

  // ---- layout --------------------------------------------------------------
  function court() {
    return { top: 78 + S.courtInset, bottom: H - 26 - S.courtInset, left: 30, right: W - 30 };
  }
  function paddleX(side) { return side === 0 ? 46 : W - 46 - 14; }

  // ---- career / bracket ----------------------------------------------------
  function buildBracket() {
    // 7 bracket opponents drawn from the 8 personalities (seeded shuffle),
    // plus VEX-9 waiting as the championship boss. Player path: QF -> SF ->
    // F -> Boss. The other half of the bracket is simulated with the same rng.
    const order = rng.shuffle(ROSTER.map((o) => o.key));
    const bracket = order.slice(0, 7).map((key, i) => makeOpponent(rng.int(1, 1e9), key));
    const results = {};
    // Simulate the matches the player is not in, round by round.
    // Bracket slots: [P, A, B, C, D, E, F, G]; QF pairs (P,A) (B,C) (D,E) (F,G).
    const sim = (a, b) => (rng.next() < 0.5 ? a : b);
    const qfWinners = [null, sim(bracket[1], bracket[2]), sim(bracket[3], bracket[4]), sim(bracket[5], bracket[6])];
    const sfWinners = [null, sim(qfWinners[1], qfWinners[2]), sim(qfWinners[3], null) ];
    results.qf = qfWinners; results.sf = sfWinners;
    return { round: 0, bracket, results, skinsOwned: ['standard'] };
  }
  function careerOpponentForRound(round) {
    // round 0 QF: bracket[0]; 1 SF: winner of the other QF in player's half
    // (simulated); 2 F: winner of the other semi; 3: VEX-9.
    if (!S.career) return null;
    if (round === 3) return makeOpponent((opts && opts.seed) || 1, 'boss');
    if (round === 0) return S.career.bracket[0];
    if (round === 1) return S.career.results.qf[1];
    if (round === 2) {
      // Final opponent: winner of the semi the player is not in.
      const other = S.career.results.sf[1];
      return other || S.career.bracket[3];
    }
    return S.career.bracket[0];
  }
  function roundLabel(round) {
    return ['Quarter-Final', 'Semi-Final', 'Final', 'Championship — VEX-9'][round] || 'Match';
  }
  function hazardsForRound(round, isBoss) {
    if (isBoss) return { bumpers: 2, wind: true, shrink: true };
    if (round === 0) return { bumpers: 0, wind: false, shrink: false };
    if (round === 1) return { bumpers: 1, wind: false, shrink: false };
    return { bumpers: 1, wind: true, shrink: false };
  }

  // ---- match setup ---------------------------------------------------------
  function applyOpponentToP2(opp) {
    let mul = 1;
    if (S.mode === 'quick') {
      const t = QUICK_TIERS[S.difficulty] || QUICK_TIERS.normal;
      S.p2.speed = opp.speed * t.speedMul;
      S.aiBase = { reactionMs: opp.reactionMs * t.reactionMul, errorRate: clamp(opp.errorRate * t.errorMul, 0.005, 0.35), speed: S.p2.speed };
    } else {
      S.p2.speed = opp.speed;
      S.aiBase = { reactionMs: opp.reactionMs, errorRate: opp.errorRate, speed: opp.speed };
    }
    S.p2.h = 96;
  }

  function newMatch(opponent, mode) {
    S.mode = mode;
    S.opponent = opponent || null;
    S.isBoss = !!(opponent && opponent.isBoss);
    S.bossPhase = 1;
    S.sets = [0, 0]; S.points = [0, 0];
    S.server = rng.chance(0.5) ? 0 : 1;
    S.rallyHits = 0; S.rally = 0; S.maxRally = 0; S.rallies = 0;
    S.matchTime = 0; S.courtInset = 0;
    S.shieldUsed = false;
    S.slowMoUses = S.upgrades.slowmo ? 3 : 0;
    S.slowMoT = 0;
    S.p1.h = paddleHeight(); S.p1.speed = paddleSpeed(); S.p1.y = H / 2; S.p1.vy = 0;
    S.p2.y = H / 2; S.p2.vy = 0;
    S.aiTargetY = H / 2; S.aiReactT = 0; S.aiErr = 0; S.aiTeleportCd = 6; S.aiGlow = 0; S.aiWindup = 0;
    const hz = hazardsForRound(S.mode === 'career' ? (S.career ? S.career.round : 0) : 0, S.isBoss);
    S.hazards = { bumpers: [], wind: hz.wind, windT: 0, windDir: 1, windOn: false, shrink: hz.shrink };
    for (let i = 0; i < hz.bumpers; i++) {
      S.hazards.bumpers.push({ x: W * (0.38 + 0.24 * i), y: H / 2, r: 22, phase: rng.range(0, Math.PI * 2), speed: rng.range(0.9, 1.4) });
    }
    S.courtInsetTarget = 0;
    if (opponent) applyOpponentToP2(opponent);
    S.screen = 'match';
    S.phase = 'countdown'; S.phaseT = 0; S.countdown = 3;
    S.paused = false;
    S.banner = S.isBoss ? 'VEX-9 — CHAMPIONSHIP' : (opponent ? opponent.name + ' — ' + opponent.personality : 'LOCAL 2-PLAYER');
    S.bannerT = 2.2;
    if (S.isBoss) { musicStart('boss'); sfx('bossWarn'); }
    else musicStart('paddle');
    musicIntensity(0.45);
    sfx('roundStart');
    emit('matchStart', { mode, opponent: opponent ? opponent.name : '2P' });
  }

  function resetBallForServe() {
    const c = court();
    S.ball.x = W / 2; S.ball.y = (c.top + c.bottom) / 2;
    S.ball.spin = 0;
    const dir = S.server === 0 ? 1 : -1; // serve travels toward the receiver
    const base = 430 * (S.upgrades.serve && S.server === 0 ? 1.35 : 1);
    const ang = rng.range(-0.45, 0.45);
    S.ball.vx = Math.cos(ang) * base * dir;
    S.ball.vy = Math.sin(ang) * base;
    S.ball.speed = base;
    S.rallyHits = 0; S.rally = 0;
    S.trail.length = 0;
    S.phase = 'rally';
  }

  function startCountdown() {
    S.phase = 'countdown'; S.phaseT = 0; S.countdown = 3;
    sfx('countTick');
  }

  // ---- scoring -------------------------------------------------------------
  function pointWon(winner) {
    S.points[winner]++;
    if (winner === 0) S.pointsWon++;
    S.rallies++;
    S.maxRally = Math.max(S.maxRally, S.rally);
    const c = court();
    const px = winner === 0 ? W * 0.3 : W * 0.7;
    particles.text(px, c.top + 60, '+' + 1, { color: winner === 0 ? '#a3e635' : '#f87171', size: 26 });
    particles.burst(winner === 0 ? 60 : W - 60, S.ball.y, { count: 14, color: winner === 0 ? '#a3e635' : '#f87171', speed: 160 });
    if (winner === 0) sfx('pickup'); else sfx('hurt');
    shake.add(0.12);
    emit('point', { winner, points: S.points.slice(), sets: S.sets.slice() });
    const target = SET_TARGET;
    const p = S.points;
    const setWonBy = (p[0] >= target && p[0] - p[1] >= 2) || p[0] >= SET_CAP ? 0
      : (p[1] >= target && p[1] - p[0] >= 2) || p[1] >= SET_CAP ? 1 : -1;
    if (setWonBy >= 0) {
      S.sets[setWonBy]++;
      S.phase = 'setEnd'; S.phaseT = 0;
      particles.text(W / 2, H / 2 - 40, (setWonBy === 0 ? 'YOU TAKE' : (S.mode === '2p' ? 'P2 TAKES' : S.opponent.name.toUpperCase() + ' TAKES')) + ' THE SET', { color: '#fbbf24', size: 26 });
      sfx(setWonBy === 0 ? 'levelup' : 'defeat');
      // Boss phase 2: triggered when anyone takes the first set.
      if (S.isBoss && S.bossPhase === 1 && (S.sets[0] + S.sets[1]) >= 1) enterBossPhase2();
      if (S.sets[setWonBy] >= SETS_TO_WIN) { endMatch(setWonBy === 0); return; }
      S.points = [0, 0];
      S.server = setWonBy === 0 ? 1 : 0; // loser of the set serves next
    } else {
      S.server = winner === 0 ? 1 : 0; // loser of the point serves
      S.phase = 'point'; S.phaseT = 0;
    }
  }

  function enterBossPhase2() {
    S.bossPhase = 2;
    S.aiBase.reactionMs *= 0.7;
    S.aiBase.speed *= 1.25;
    S.p2.speed = S.aiBase.speed;
    S.courtInsetTarget = 56;
    S.banner = 'VEX-9 — PHASE 2: OVERDRIVE';
    S.bannerT = 2.5;
    sfx('bossWarn');
    shake.add(0.4);
    particles.burst(W / 2, H / 2, { count: 30, color: '#f87171', speed: 260 });
    emit('bossPhase', { phase: 2 });
  }

  function endMatch(playerWon) {
    S.matchesPlayed++;
    if (playerWon) S.matchesWon++;
    const xp = playerWon ? 60 : 20;
    const shards = playerWon ? 25 : 5;
    let coins = 0;
    if (S.mode === 'career') {
      coins = playerWon ? 120 : 40;
      S.coins += coins;
      if (playerWon && S.career) S.career.round++;
    }
    S.xpEarned += xp; S.shardsEarned += shards;
    try { if (cb.addXP) cb.addXP(xp); } catch (e) {}
    try { if (cb.addShards) cb.addShards(shards); } catch (e) {}
    try { if (cb.recordRun) cb.recordRun({ gameId: 'paddle', score: S.pointsWon, seed: opts ? opts.seed : 0, won: playerWon, mode: S.mode }); } catch (e) {}
    persist();
    S.lastResult = { won: playerWon, sets: S.sets.slice(), points: S.points.slice(),
      coins, xp, shards, rallies: S.rallies, maxRally: S.maxRally,
      opponent: S.opponent ? S.opponent.name : 'Player 2', mode: S.mode };
    if (S.mode === 'career' && playerWon && S.career && S.career.round >= 4) {
      // Champion: beat VEX-9.
      blob.champion = true;
      S.xpEarned += 100; S.shardsEarned += 100;
      try { if (cb.addXP) cb.addXP(100); } catch (e) {}
      try { if (cb.addShards) cb.addShards(100); } catch (e) {}
      persist();
      S.screen = 'champion';
      musicStop(); sfx('victory'); sfx('highscore');
      emit('victory', { game: 'paddle', champion: true });
      try { if (cb.onVictory) cb.onVictory(getRunSummary()); } catch (e) {}
    } else {
      S.screen = 'matchEnd';
      musicStop();
      if (playerWon) { sfx('victory'); emit('matchWon', { mode: S.mode }); }
      else { sfx('defeat'); emit('matchLost', { mode: S.mode }); }
      try { if (cb.onGameOver) cb.onGameOver(getRunSummary()); } catch (e) {}
    }
    S.phase = 'serve';
  }

  // ---- physics -------------------------------------------------------------
  function paddleHit(side) {
    const p = side === 0 ? S.p1 : S.p2;
    const b = S.ball;
    const offset = clamp((b.y - p.y) / (p.h / 2), -1, 1);
    const maxAng = 1.05; // ~60 degrees
    const ang = offset * maxAng;
    const dir = side === 0 ? 1 : -1;
    S.rallyHits++;
    S.rally = S.rallyHits;
    const speed = Math.min(980, 430 + S.rallyHits * 14);
    b.speed = speed;
    b.vx = Math.cos(ang) * speed * dir;
    b.vy = Math.sin(ang) * speed;
    // Spin: paddle motion + hit offset. P2/AI personalities modify it.
    let spin = offset * 0.55 + clamp(p.vy / 600, -0.6, 0.6) * 0.6;
    if (side === 0 && S.upgrades.spin) spin *= 1.6;
    if (side === 1 && S.opponent) {
      const per = S.opponent.personality;
      if (per === 'Stunner') spin += (spin >= 0 ? 0.45 : -0.45);
      if (per === 'Trickster' && rng.chance(0.4)) spin = -spin;
      if (per === 'Gambler' && rng.chance(0.25)) { b.speed = Math.min(1050, b.speed * 1.35); b.vx *= 1.35; b.vy *= 1.35; S.aiWindup = 0.4; }
      if (per === 'Sniper') { // aim at the far corner from the player's paddle
        const targetCorner = S.p1.y < H / 2 ? 1 : -1;
        b.vy = Math.abs(b.vy) * targetCorner * 1.1;
        S.aiGlow = 0.5;
      }
      if (per === 'Wall') { b.speed *= 0.82; b.vx *= 0.82; b.vy *= 0.7; }
      if (S.isBoss && S.bossPhase === 2) spin *= 1.5;
    }
    b.spin = clamp(spin, -1, 1);
    p.flash = 0.18;
    const hard = speed > 720;
    particles.burst(b.x, b.y, { count: hard ? 18 : 8, color: side === 0 ? skinColor() : (S.opponent ? S.opponent.color : '#f472b6'), speed: hard ? 220 : 120, shape: 'spark' });
    if (hard) { shake.add(0.3); sfx('explode'); particles.text(b.x, b.y - 24, 'SMASH!', { color: '#fbbf24', size: 18 }); }
    else sfx('hit');
    musicIntensity(clamp(0.45 + speed / 1400, 0, 1));
  }

  function updateBall(dt) {
    const b = S.ball;
    const c = court();
    // Spin curves the ball; wind pushes it when gusts are on.
    b.vy += b.spin * 170 * dt;
    if (S.hazards.wind && S.hazards.windOn) b.vx += S.hazards.windDir * 70 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    // Top / bottom walls.
    if (b.y - 9 < c.top) { b.y = c.top + 9; b.vy = Math.abs(b.vy); sfx('hit'); particles.burst(b.x, c.top, { count: 5, color: '#94a3b8', speed: 80 }); }
    if (b.y + 9 > c.bottom) { b.y = c.bottom - 9; b.vy = -Math.abs(b.vy); sfx('hit'); particles.burst(b.x, c.bottom, { count: 5, color: '#94a3b8', speed: 80 }); }
    // Bumpers.
    for (const bp of S.hazards.bumpers) {
      const dx = b.x - bp.x, dy = b.y - bp.y;
      const d = Math.hypot(dx, dy);
      if (d < bp.r + 9 && d > 0.01) {
        const nx = dx / d, ny = dy / d;
        const dot = b.vx * nx + b.vy * ny;
        if (dot < 0) { b.vx -= 2 * dot * nx; b.vy -= 2 * dot * ny; }
        b.x = bp.x + nx * (bp.r + 9); b.y = bp.y + ny * (bp.r + 9);
        sfx('shoot'); particles.burst(bp.x, bp.y, { count: 10, color: '#fbbf24', speed: 140 });
        shake.add(0.08);
      }
    }
    // Paddle collisions.
    const p1x = paddleX(0), p2x = paddleX(1);
    if (b.vx < 0 && b.x - 9 <= p1x + 14 && b.x > p1x - 10 && Math.abs(b.y - S.p1.y) <= S.p1.h / 2 + 9) {
      b.x = p1x + 14 + 9; paddleHit(0);
    } else if (b.vx > 0 && b.x + 9 >= p2x && b.x < p2x + 24 && Math.abs(b.y - S.p2.y) <= S.p2.h / 2 + 9) {
      b.x = p2x - 9; paddleHit(1);
    }
    // Out of bounds = point.
    if (b.x < -24) {
      if (S.upgrades.shield && !S.shieldUsed) {
        S.shieldUsed = true;
        b.x = 24; b.vx = Math.abs(b.vx) * 0.9; b.vy = rng.range(-160, 160);
        particles.text(120, H / 2, 'SHIELD SAVE!', { color: '#22d3ee', size: 24 });
        particles.burst(40, b.y, { count: 22, color: '#22d3ee', speed: 200 });
        sfx('powerup'); shake.add(0.2);
      } else pointWon(1);
    } else if (b.x > W + 24) pointWon(0);
    // Trail.
    S.trail.push({ x: b.x, y: b.y });
    if (S.trail.length > 18) S.trail.shift();
  }

  function movePaddle(p, dir, dt) {
    const c = court();
    const prevY = p.y;
    p.y += dir * p.speed * dt;
    p.y = clamp(p.y, c.top + p.h / 2, c.bottom - p.h / 2);
    p.vy = (p.y - prevY) / Math.max(dt, 1e-4);
  }

  function updatePlayer(dt) {
    // P1: W/S (bindings up/down), virtual stick, gamepad left stick.
    // In 2P mode the arrow keys belong to P2, so P1 uses W/S only.
    let dir = 0;
    if (keyDown('KeyW')) dir -= 1;
    if (keyDown('KeyS')) dir += 1;
    if (S.mode !== '2p') {
      if (keyDown('ArrowUp')) dir -= 1;
      if (keyDown('ArrowDown')) dir += 1;
    }
    dir += stickY();
    dir += padAxis(1);
    // Also honour the shared axis helper for gamepad/keyboard in 1P modes.
    if (S.mode !== '2p') {
      try { if (input && input.axisY) { const a = input.axisY(); if (a !== 0 && dir === 0) dir = a; } } catch (e) {}
    }
    dir = clamp(dir, -1, 1);
    movePaddle(S.p1, dir, dt);
    S.p1.flash = Math.max(0, S.p1.flash - dt);
  }

  function updateP2(dt) {
    if (S.mode === '2p') {
      let dir = 0;
      if (keyDown('ArrowUp')) dir -= 1;
      if (keyDown('ArrowDown')) dir += 1;
      // P2 gamepad: second stick is not exposed by the shared input API,
      // so P2 on gamepad uses the same pad's right stick via padAxis(3).
      dir += padAxis(3);
      dir = clamp(dir, -1, 1);
      movePaddle(S.p2, dir, dt);
      S.p2.flash = Math.max(0, S.p2.flash - dt);
      return;
    }
    updateAI(dt);
  }

  function updateAI(dt) {
    const b = S.ball;
    const base = S.aiBase || { reactionMs: 200, errorRate: 0.08, speed: 480 };
    const p = S.p2;
    S.aiReactT += dt * 1000;
    S.aiGlow = Math.max(0, S.aiGlow - dt);
    S.aiWindup = Math.max(0, S.aiWindup - dt);
    // Reaction delay: only re-aim every reactionMs.
    if (S.aiReactT >= base.reactionMs) {
      S.aiReactT = 0;
      // Predict where the ball crosses the AI paddle line.
      let target = b.y;
      if (b.vx > 0) {
        const t = (paddleX(1) - b.x) / Math.max(60, b.vx);
        target = b.y + b.vy * t + b.spin * 90 * t * t;
      } else {
        target = H / 2 + (S.opponent && S.opponent.personality === 'Defender' ? 0 : rng.gaussian() * 40);
      }
      // Error grows with ball speed and spin.
      const speedFactor = 1 + clamp(b.speed / 900, 0, 1) * 1.4;
      const spinFactor = 1 + Math.abs(b.spin) * 1.2;
      const err = base.errorRate * speedFactor * spinFactor;
      S.aiErr = rng.gaussian() * err * (court().bottom - court().top) * 0.55;
      // Occasional big mistime.
      if (rng.chance(err * 0.35)) S.aiErr += (rng.chance(0.5) ? 1 : -1) * rng.range(60, 130);
      S.aiTargetY = target + S.aiErr;
      // Sniper telegraph: glow shortly before its own hit.
      if (S.opponent && S.opponent.personality === 'Sniper' && b.vx < 0 && Math.abs(b.x - paddleX(1)) < 420) S.aiGlow = 0.45;
    }
    // Phantom teleport on cooldown when the ball is far from the paddle.
    if (S.opponent && S.opponent.personality === 'Phantom') {
      S.aiTeleportCd -= dt;
      if (S.aiTeleportCd <= 0 && Math.abs(b.y - p.y) > 140) {
        particles.burst(p.x || paddleX(1), p.y, { count: 16, color: '#67e8f9', speed: 160 });
        p.y = clamp(b.y + rng.gaussian() * 30, court().top + p.h / 2, court().bottom - p.h / 2);
        particles.burst(paddleX(1), p.y, { count: 16, color: '#67e8f9', speed: 160 });
        sfx('dash');
        S.aiTeleportCd = rng.range(5, 7);
        S.aiTargetY = p.y;
      }
    }
    const diff = S.aiTargetY - p.y;
    const dir = Math.abs(diff) < 4 ? 0 : Math.sign(diff);
    const step = Math.min(Math.abs(diff), base.speed * dt);
    const prevY = p.y;
    p.y = clamp(p.y + dir * step, court().top + p.h / 2, court().bottom - p.h / 2);
    p.vy = (p.y - prevY) / Math.max(dt, 1e-4);
    p.flash = Math.max(0, p.flash - dt);
  }

  // ---- match update --------------------------------------------------------
  function updateMatch(dt) {
    S.matchTime += dt;
    S.bannerT = Math.max(0, S.bannerT - dt);
    // Hazards animate.
    const c = court();
    for (const bp of S.hazards.bumpers) {
      bp.phase += dt * bp.speed;
      bp.y = (c.top + c.bottom) / 2 + Math.sin(bp.phase) * ((c.bottom - c.top) / 2 - 50);
    }
    if (S.hazards.wind) {
      S.hazards.windT += dt;
      if (S.hazards.windT > 4) { S.hazards.windT = 0; S.hazards.windOn = !S.hazards.windOn; S.hazards.windDir *= -1; }
    }
    if (S.courtInsetTarget > S.courtInset) S.courtInset = Math.min(S.courtInsetTarget, S.courtInset + dt * 30);
    // Slow-mo.
    if (S.slowMoT > 0) {
      S.slowMoT -= dt;
      dt *= 0.35;
    }
    if (S.phase === 'countdown') {
      S.phaseT += dt;
      const n = 3 - Math.floor(S.phaseT / 0.6);
      if (n !== S.countdown && n >= 0) { S.countdown = n; if (n > 0) sfx('countTick'); }
      if (S.phaseT >= 1.8) { S.countdown = 0; sfx('go'); resetBallForServe(); }
      return;
    }
    if (S.phase === 'point') {
      S.phaseT += dt;
      updatePlayer(dt); updateP2(dt);
      if (S.phaseT > 1.1) startCountdown();
      return;
    }
    if (S.phase === 'setEnd') {
      S.phaseT += dt;
      updatePlayer(dt); updateP2(dt);
      if (S.phaseT > 1.6) startCountdown();
      return;
    }
    // Rally.
    updatePlayer(dt);
    updateP2(dt);
    updateBall(dt);
    // Slow-mo trigger (P1 only, needs the perk).
    if ((actionPressed('action2') || pressed('ShiftLeft')) && S.upgrades.slowmo && S.slowMoUses > 0 && S.slowMoT <= 0) {
      S.slowMoUses--; S.slowMoT = 1.4;
      sfx('dash'); particles.text(W / 2, H / 2 - 60, 'SLOW-MO', { color: '#22d3ee', size: 22 });
    }
    // Serve key (only matters right after countdown; ball is live anyway).
    if (S.phase === 'rally' && S.ball.speed === 0) resetBallForServe();
  }

  function updateAttract(dt) {
    const a = S.attract;
    const c = court();
    a.ball.x += a.ball.vx * dt;
    a.ball.y += a.ball.vy * dt;
    if (a.ball.y < c.top + 9 || a.ball.y > c.bottom - 9) a.ball.vy *= -1;
    if (a.ball.x < 70 || a.ball.x > W - 70) a.ball.vx *= -1;
    a.p1y = clamp(a.ball.y + Math.sin(Date.now() / 700) * 20, c.top + 48, c.bottom - 48);
    a.p2y = clamp(a.ball.y, c.top + 48, c.bottom - 48);
  }

  // ---- menus ---------------------------------------------------------------
  function titleItems() {
    const items = [
      { label: 'Quick Match', action: () => { S.screen = 'quick'; S.menuIndex = 1; sfx('uiClick'); } },
      { label: 'Local 2-Player', action: () => { start2P(); } },
      { label: 'Circuit Career', action: () => { openCareer(); } },
      { label: 'How to Play', action: () => { S.screen = 'howto'; S.menuIndex = 0; sfx('uiClick'); } },
    ];
    if (S.career && S.career.round < 4) items[2].label = 'Circuit Career — Continue (' + roundLabel(S.career.round) + ')';
    return items;
  }
  function quickItems() {
    return [
      { label: 'Rookie — easy', action: () => startQuick('easy') },
      { label: 'Pro — normal', action: () => startQuick('normal') },
      { label: 'Ace — hard', action: () => startQuick('hard') },
      { label: 'Back', action: () => { S.screen = 'title'; S.menuIndex = 0; sfx('uiClick'); } },
    ];
  }
  function startQuick(diff) {
    S.difficulty = diff;
    const tierIdx = diff === 'easy' ? 4 : diff === 'hard' ? 3 : 0; // Wall / Speedster / Sniper flavour
    const opp = makeOpponent((opts && opts.seed) || 1, tierIdx);
    const t = QUICK_TIERS[diff];
    opp.name = t.name + ' · ' + opp.name;
    sfx('uiClick');
    newMatch(opp, 'quick');
  }
  function start2P() {
    sfx('uiClick');
    S.difficulty = 'normal';
    newMatch(null, '2p');
  }
  function openCareer() {
    sfx('uiClick');
    if (!S.career) {
      S.career = buildBracket();
      S.coins = 0;
      S.upgrades = { wide: false, fast: false, spin: false, serve: false, shield: false, slowmo: false };
      persist();
    }
    S.screen = 'bracket';
    S.menuIndex = 0;
  }
  function startCareerMatch() {
    const opp = careerOpponentForRound(S.career.round);
    sfx('uiClick');
    newMatch(opp, 'career');
  }
  function shopItems() {
    const items = UPGRADES.map((u) => ({
      label: u.name + ' — ' + u.desc + ' · ' + u.price + 'c' + (S.upgrades[u.key] ? ' (OWNED)' : ''),
      action: () => buyUpgrade(u),
    }));
    for (const sk of SKINS) {
      if (sk.key === 'standard') continue;
      const owned = (S.career && S.career.skinsOwned && S.career.skinsOwned.includes(sk.key));
      items.push({
        label: 'Skin: ' + sk.name + ' · ' + sk.price + 'c' + (owned ? ' (OWNED — click to equip)' : ''),
        action: () => buySkin(sk),
      });
    }
    items.push({ label: 'Back to Bracket', action: () => { S.screen = 'bracket'; sfx('uiClick'); } });
    return items;
  }
  function buyUpgrade(u) {
    if (S.upgrades[u.key]) { sfx('error'); toast('Already owned: ' + u.name); return; }
    if (S.coins < u.price) { sfx('error'); toast('Not enough coins (' + S.coins + 'c)'); return; }
    S.coins -= u.price;
    S.upgrades[u.key] = true;
    persist();
    sfx('purchase'); sfx('powerup');
    toast(u.name + ' equipped!');
    emit('upgradeBought', { key: u.key });
  }
  function buySkin(sk) {
    if (!S.career) return;
    S.career.skinsOwned = S.career.skinsOwned || ['standard'];
    if (S.career.skinsOwned.includes(sk.key)) {
      S.skin = sk.key; persist(); sfx('uiClick'); toast(sk.name + ' skin equipped');
      return;
    }
    if (S.coins < sk.price) { sfx('error'); toast('Not enough coins (' + S.coins + 'c)'); return; }
    S.coins -= sk.price;
    S.career.skinsOwned.push(sk.key);
    S.skin = sk.key;
    persist();
    sfx('purchase'); toast(sk.name + ' skin unlocked!');
  }

  function menuNavigate(items) {
    if (pressed('ArrowUp') || pressed('KeyW')) { S.menuIndex = (S.menuIndex - 1 + items.length) % items.length; sfx('uiClick'); }
    if (pressed('ArrowDown') || pressed('KeyS')) { S.menuIndex = (S.menuIndex + 1) % items.length; sfx('uiClick'); }
    if (pressed('Enter') || pressed('Space') || actionPressed('action1')) {
      const it = items[S.menuIndex];
      if (it) it.action();
    }
    if (pressed('Escape')) {
      if (S.screen === 'howto' || S.screen === 'quick') { S.screen = 'title'; S.menuIndex = 0; }
      else if (S.screen === 'shop' || S.screen === 'bracket') { S.screen = 'title'; S.menuIndex = 0; }
    }
  }

  function handleMatchEndKeys() {
    if (pressed('Enter') || pressed('Space')) {
      if (S.lastResult && S.lastResult.mode === 'career' && S.lastResult.won && S.career && S.career.round < 4) { S.screen = 'bracket'; }
      else if (S.lastResult && S.lastResult.mode === 'career' && !S.lastResult.won) { S.screen = 'title'; S.menuIndex = 0; }
      else { S.screen = 'title'; S.menuIndex = 0; }
      sfx('uiClick');
    }
    if (pressed('KeyR')) {
      const r = S.lastResult;
      if (r && r.mode === 'quick') startQuick(S.difficulty);
      else if (r && r.mode === '2p') start2P();
      else if (r && r.mode === 'career' && S.career) startCareerMatch();
    }
    if (pressed('Escape')) { S.screen = 'title'; S.menuIndex = 0; }
  }

  // ---- click handling ------------------------------------------------------
  function onCanvasClick(e) {
    if (!canvas || !S.buttons.length) return;
    let rect = null;
    try { rect = canvas.getBoundingClientRect(); } catch (err) { return; }
    if (!rect || !rect.width) return;
    const x = (e.clientX - rect.left) * (W / rect.width);
    const y = (e.clientY - rect.top) * (H / rect.height);
    for (const b of S.buttons) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        sfx('uiClick');
        b.action();
        return;
      }
    }
  }

  // ---- public API ----------------------------------------------------------
  function getRunSummary() {
    return {
      score: S.pointsWon,
      best: Math.max(blob ? blob.bestScore || 0 : 0, S.pointsWon),
      xpEarned: S.xpEarned,
      shardsEarned: S.shardsEarned,
      stats: { matchesWon: S.matchesWon, matchesPlayed: S.matchesPlayed, rallies: S.rallies, maxRally: S.maxRally },
      seed: opts ? opts.seed : 0,
      durationSec: Math.round((Date.now() - startTime) / 1000),
    };
  }

  const api = {
    id: 'paddle',
    title: 'Paddle Circuit',
    init(_ctx, options) {
      ctx = _ctx; opts = options || {};
      canvas = opts.canvas || null;
      W = opts.width || 960; H = opts.height || 600; dpr = opts.dpr || 1;
      rng = opts.rng || makeRng(opts.seed || 1);
      audio = opts.audio || null;
      input = opts.input || null;
      cb = (opts.callbacks) || {};
      save = opts.save || {};
      reducedMotion = !!(save.settings && save.settings.reducedMotion);
      blob = (save.games && save.games.paddle) ? save.games.paddle : defaultBlob();
      if (save.games) save.games.paddle = blob;
      S.difficulty = opts.difficulty || 'normal';
      // Restore career state.
      if (blob.career) {
        S.career = blob.career;
        S.career.skinsOwned = S.career.skinsOwned || ['standard'];
        S.coins = blob.career.coins || 0;
      }
      S.upgrades = { ...(blob.upgrades || {}) };
      for (const k of Object.keys(S.upgrades)) if (typeof S.upgrades[k] !== 'boolean') S.upgrades[k] = false;
      S.upgrades = { wide: false, fast: false, spin: false, serve: false, shield: false, slowmo: false, ...S.upgrades };
      S.skin = blob.skin || 'standard';
      S.matchesWon = blob.matchesWon || 0;
      S.matchesPlayed = blob.matchesPlayed || 0;
      particles = createParticles(ctx, { reducedMotion });
      shake = createShake({ enabled: !reducedMotion });
      if (canvas && typeof canvas.addEventListener === 'function') {
        canvas.addEventListener('click', onCanvasClick);
      }
      musicStart('paddle');
      musicIntensity(0.3);
    },
    update(dt) {
      if (destroyed || !ctx) return;
      dt = Math.min(dt || 1 / 60, 1 / 20);
      particles.update(dt);
      shake.update(dt);
      for (let i = S.tweenList.length - 1; i >= 0; i--) {
        S.tweenList[i].update(dt);
        if (S.tweenList[i].done) S.tweenList.splice(i, 1);
      }
      if (S.paused) return;
      if (S.screen === 'title') { updateAttract(dt); menuNavigate(titleItems()); return; }
      if (S.screen === 'howto') { if (pressed('Enter') || pressed('Space') || pressed('Escape')) { S.screen = 'title'; sfx('uiClick'); } return; }
      if (S.screen === 'quick') { menuNavigate(quickItems()); return; }
      if (S.screen === 'bracket') { menuNavigate(bracketButtons()); return; }
      if (S.screen === 'shop') { menuNavigate(shopItems()); return; }
      if (S.screen === 'matchEnd') { handleMatchEndKeys(); return; }
      if (S.screen === 'champion') {
        if (pressed('Enter') || pressed('Space') || pressed('Escape')) { S.screen = 'title'; S.menuIndex = 0; S.career = null; persist(); sfx('uiClick'); }
        return;
      }
      if (S.screen === 'match') {
        if (pressed('Escape') || actionPressed('pause')) {
          S.paused = true; duck(0.25);
          try { if (cb.onPause) cb.onPause(true); } catch (e) {}
          sfx('uiClick');
          return;
        }
        updateMatch(dt);
      }
    },
    render() {
      if (destroyed || !ctx) return;
      S.buttons = [];
      ctx.save();
      drawBackground();
      shake.apply(ctx);
      if (S.screen === 'match') drawMatch();
      else if (S.screen === 'title') { drawCourtScene(); drawAttract(); drawTitle(); }
      else if (S.screen === 'howto') { drawCourtScene(); drawHowTo(); }
      else if (S.screen === 'quick') { drawCourtScene(); drawQuick(); }
      else if (S.screen === 'bracket') { drawCourtScene(); drawBracket(); }
      else if (S.screen === 'shop') { drawCourtScene(); drawShop(); }
      else if (S.screen === 'matchEnd') { drawCourtScene(); drawMatchEnd(); }
      else if (S.screen === 'champion') { drawCourtScene(); drawChampion(); }
      if (S.paused && S.screen === 'match') drawPause();
      particles.render();
      ctx.restore();
    },
    pause() {
      if (S.screen === 'match' && !S.paused) { S.paused = true; duck(0.25); }
    },
    resume() {
      S.paused = false; duck(1);
    },
    destroy() {
      destroyed = true;
      musicStop();
      if (particles) particles.clear();
      if (canvas && typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener('click', onCanvasClick);
      }
      S.tweenList.length = 0;
      S.buttons = [];
    },
    getRunSummary,
  };

  // Bracket-screen menu actions (defined after api so update() can use them;
  // function declarations hoist, so this is safe).
  function bracketButtons() {
    const items = [];
    if (S.career && S.career.round < 4) {
      items.push({ label: 'Play ' + roundLabel(S.career.round), action: () => startCareerMatch() });
      items.push({ label: 'Upgrades & Skins (' + S.coins + 'c)', action: () => { S.screen = 'shop'; S.menuIndex = 0; sfx('uiClick'); } });
    } else {
      items.push({ label: 'Start New Circuit', action: () => { S.career = null; openCareer(); } });
    }
    items.push({ label: 'Back to Title', action: () => { S.screen = 'title'; S.menuIndex = 0; sfx('uiClick'); } });
    return items;
  }

  // ---- drawing -------------------------------------------------------------
  // Rounded-rect path helper (falls back to rect() on stub/old contexts).
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
  }
  function drawBackground() {
    try {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#0b1026'); g.addColorStop(0.55, '#101736'); g.addColorStop(1, '#0a0f24');
      ctx.fillStyle = g;
    } catch (e) { ctx.fillStyle = '#0b1026'; }
    ctx.fillRect(0, 0, W, H);
    // Subtle animated glow dots (static when reduced motion).
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#22d3ee';
    for (let i = 0; i < 24; i++) {
      const x = ((i * 173) % W);
      const y = ((i * 97) % H);
      ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function drawCourtScene() {
    const c = court();
    ctx.strokeStyle = 'rgba(34,211,238,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(30, c.top, W - 60, c.bottom - c.top);
    ctx.setLineDash([10, 10]);
    ctx.beginPath(); ctx.moveTo(W / 2, c.top); ctx.lineTo(W / 2, c.bottom); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(W / 2, (c.top + c.bottom) / 2, 52, 0, Math.PI * 2); ctx.stroke();
    // Bumpers / wind shown on menu screens only when a career round is active.
    drawHazards();
  }
  function drawHazards() {
    for (const bp of S.hazards.bumpers) {
      ctx.save();
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#92400e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(bp.x, bp.y, bp.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#0b1026';
      ctx.font = '900 16px "Arial Black", system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', bp.x, bp.y);
      ctx.restore();
    }
    if (S.hazards.wind && S.screen === 'match') {
      ctx.save();
      ctx.globalAlpha = S.hazards.windOn ? 0.8 : 0.25;
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
      ctx.textAlign = 'center';
      const arrow = S.hazards.windDir > 0 ? 'WIND >>>' : '<<< WIND';
      ctx.fillText(S.hazards.windOn ? arrow + ' GUST' : 'wind calm', W / 2, 66);
      ctx.restore();
    }
  }
  function drawPaddle(x, y, h, color, flash) {
    ctx.save();
    if (flash > 0) { ctx.shadowColor = color; ctx.shadowBlur = 18; }
    ctx.fillStyle = color;
    const r = 7;
    rr(x, y - h / 2, 14, h, r);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(x + 3, y - h / 2 + 6, 3, h - 12);
    ctx.restore();
  }
  function drawBall(x, y) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#22d3ee'; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath(); ctx.arc(x - 3, y - 3, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawAttract() {
    const a = S.attract;
    const c = court();
    ctx.save();
    ctx.globalAlpha = 0.5;
    drawPaddle(46, a.p1y, 96, '#22d3ee', 0);
    drawPaddle(W - 60, a.p2y, 96, '#f472b6', 0);
    drawBall(a.ball.x, a.ball.y);
    ctx.restore();
    void c;
  }
  function panel(x, y, w, h, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 0.92 : alpha;
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = 'rgba(34,211,238,0.5)';
    ctx.lineWidth = 1.5;
    rr(x, y, w, h, 14); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  function text(str, x, y, size, color, align, weight) {
    ctx.save();
    ctx.font = (weight || 900) + ' ' + size + 'px "Arial Black", system-ui, sans-serif';
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = color || '#e2e8f0';
    ctx.fillText(str, x, y);
    ctx.restore();
  }
  function button(x, y, w, h, label, selected, action, color) {
    S.buttons.push({ x, y, w, h, action });
    ctx.save();
    ctx.fillStyle = selected ? (color || '#22d3ee') : 'rgba(148,163,184,0.18)';
    ctx.strokeStyle = selected ? '#ffffff' : 'rgba(148,163,184,0.5)';
    ctx.lineWidth = selected ? 2 : 1;
    rr(x, y, w, h, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = selected ? '#0b1026' : '#e2e8f0';
    ctx.font = '900 16px "Arial Black", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  }
  function menuList(items, x, y, w, rowH) {
    items.forEach((it, i) => {
      button(x, y + i * (rowH + 8), w, rowH, it.label, i === S.menuIndex, it.action);
    });
  }

  function drawTitle() {
    ctx.save();
    ctx.fillStyle = 'rgba(5,8,20,0.55)';
    ctx.fillRect(0, 0, W, H);
    text('PADDLE CIRCUIT', W / 2, 108, 54, '#22d3ee');
    text('A paddle-sport career · spin · angles · smashes', W / 2, 152, 16, '#94a3b8', 'center', 400);
    const items = titleItems();
    menuList(items, W / 2 - 220, 196, 440, 46);
    const best = 'Best score: ' + Math.max(blob ? blob.bestScore || 0 : 0, S.pointsWon) +
      '   ·   Matches won: ' + S.matchesWon +
      (blob && blob.champion ? '   ·   🏆 CIRCUIT CHAMPION' : '');
    text(best, W / 2, 196 + items.length * 56 + 22, 15, '#fbbf24', 'center', 400);
    text('W/S or stick to move · K for slow-mo (with perk) · Esc pauses · Seed: ' + ((opts && opts.seed) || 0), W / 2, H - 28, 13, '#64748b', 'center', 400);
    ctx.restore();
  }
  function drawHowTo() {
    panel(W / 2 - 330, 90, 660, 430);
    text('HOW TO PLAY', W / 2, 122, 28, '#22d3ee');
    const lines = [
      'Move your paddle up / down: W + S, arrow keys,',
      'virtual stick, or gamepad left stick.',
      '',
      'The ball bounces off at an angle based on where',
      'it hits your paddle. Moving while you hit adds spin',
      '— spin curves the ball in flight.',
      '',
      'First to 7 points takes a set (win by 2, cap 11).',
      'First to 2 sets takes the match.',
      '',
      '2-Player: P2 uses Arrow Up / Down.',
      'Slow-Mo (perk): press K or Left Shift.',
      'Shield (perk): saves you once per match.',
      '',
      'Career: win the bracket, then beat VEX-9.',
      'Spend coins between matches on upgrades.',
    ];
    ctx.save();
    ctx.font = '400 16px system-ui, sans-serif';
    ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 158 + i * 24));
    ctx.restore();
    button(W / 2 - 110, 468, 220, 42, 'Back', true, () => { S.screen = 'title'; sfx('uiClick'); });
  }
  function drawQuick() {
    panel(W / 2 - 300, 110, 600, 330);
    text('QUICK MATCH', W / 2, 146, 28, '#22d3ee');
    text('One match, best of 3 sets, first to 7 per set.', W / 2, 180, 15, '#94a3b8', 'center', 400);
    menuList(quickItems(), W / 2 - 220, 206, 440, 44);
  }
  function drawBracket() {
    panel(40, 84, W - 80, 490);
    text('CIRCUIT — TOURNAMENT BRACKET', W / 2, 116, 24, '#22d3ee');
    const round = S.career ? S.career.round : 0;
    const cols = [
      { label: 'QUARTER-FINAL', x: 90 },
      { label: 'SEMI-FINAL', x: 360 },
      { label: 'FINAL', x: 600 },
      { label: 'CHAMPIONSHIP', x: 800 },
    ];
    ctx.save();
    ctx.font = '900 13px "Arial Black", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.fillStyle = '#94a3b8';
    cols.forEach((c) => ctx.fillText(c.label, c.x + 40, 146));
    ctx.restore();
    const opp = (r) => (r === 3 ? BOSS : careerOpponentForRound(r));
    const rows = [0, 1, 2, 3];
    rows.forEach((r) => {
      const y = 190 + r * 72;
      const o = opp(r);
      const done = round > r;
      const current = round === r;
      ctx.save();
      ctx.fillStyle = current ? 'rgba(34,211,238,0.25)' : done ? 'rgba(163,230,53,0.15)' : 'rgba(148,163,184,0.10)';
      ctx.strokeStyle = current ? '#22d3ee' : 'rgba(148,163,184,0.4)';
      rr(70, y, 260, 56, 10); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#e2e8f0'; ctx.font = '900 15px "Arial Black", system-ui, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText((done ? '✓ ' : current ? '▶ ' : '') + o.name, 84, y + 20);
      ctx.fillStyle = '#94a3b8'; ctx.font = '400 12px system-ui, sans-serif';
      ctx.fillText(o.personality + ' — ' + o.tell, 84, y + 42);
      ctx.restore();
      // Connector line to the next stage.
      if (r < 3) {
        ctx.save(); ctx.strokeStyle = 'rgba(148,163,184,0.5)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(330, y + 28); ctx.lineTo(360, y + 28); ctx.stroke(); ctx.restore();
      }
    });
    text('Coins: ' + S.coins + 'c   ·   Round: ' + roundLabel(round), W / 2, 496, 15, '#fbbf24', 'center', 400);
    // Horizontal buttons at the foot of the panel (vertical list would overflow).
    const bItems = bracketButtons();
    const bw = 260, gap = 20;
    const totalW = bItems.length * bw + (bItems.length - 1) * gap;
    bItems.forEach((it, i) => {
      button(W / 2 - totalW / 2 + i * (bw + gap), 516, bw, 42, it.label, i === S.menuIndex, it.action);
    });
  }
  function drawShop() {
    panel(60, 84, W - 120, 500);
    text('BETWEEN MATCHES — UPGRADES', W / 2, 116, 24, '#22d3ee');
    text('Coins: ' + S.coins + 'c — winnings from your matches', W / 2, 146, 15, '#fbbf24', 'center', 400);
    menuList(shopItems(), W / 2 - 300, 166, 600, 32);
  }
  function drawMatch() {
    drawCourtScene();
    drawHazards();
    // Ball trail.
    ctx.save();
    S.trail.forEach((t, i) => {
      ctx.globalAlpha = (i / S.trail.length) * 0.45;
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(t.x, t.y, 9 * (i / S.trail.length) + 2, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
    // Paddles.
    const glow1 = S.p1.flash > 0;
    drawPaddle(paddleX(0), S.p1.y, S.p1.h, skinColor(), glow1);
    const p2color = S.opponent ? S.opponent.color : '#f472b6';
    drawPaddle(paddleX(1), S.p2.y, S.p2.h, p2color, S.p2.flash > 0);
    // Sniper telegraph glow on the AI paddle.
    if (S.aiGlow > 0 && S.opponent && S.opponent.personality === 'Sniper') {
      ctx.save();
      ctx.globalAlpha = clamp(S.aiGlow * 1.6, 0, 0.9);
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 3;
      rr(paddleX(1) - 6, S.p2.y - S.p2.h / 2 - 6, 26, S.p2.h + 12, 10); ctx.stroke();
      ctx.restore();
    }
    if (S.phase === 'rally' || S.phase === 'point' || S.phase === 'setEnd') drawBall(S.ball.x, S.ball.y);
    // Countdown.
    if (S.phase === 'countdown') {
      text(S.countdown > 0 ? String(S.countdown) : 'GO!', W / 2, H / 2, 72, '#fbbf24');
    }
    if (S.phase === 'setEnd') {
      text('SET ' + (S.sets[0] + S.sets[1]) + ' OVER', W / 2, H / 2, 34, '#fbbf24');
    }
    drawHUD();
    if (S.bannerT > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(S.bannerT, 0, 1);
      text(S.banner, W / 2, H / 2 - 110, 22, '#fbbf24');
      ctx.restore();
    }
    // Touch controls: stick + slow-mo button.
    try { if (input && input.drawStick) input.drawStick(ctx, 90, H - 90, 48); } catch (e) {}
    if (S.upgrades.slowmo && S.slowMoUses > 0) {
      button(W - 150, H - 84, 120, 44, 'SLOW-MO ×' + S.slowMoUses, false, () => {
        if (S.slowMoUses > 0 && S.slowMoT <= 0) { S.slowMoUses--; S.slowMoT = 1.4; sfx('dash'); }
      });
    }
    button(W - 52, 8, 44, 30, 'II', false, () => { S.paused = true; duck(0.25); });
  }
  function drawHUD() {
    const c = court();
    void c;
    ctx.save();
    ctx.fillStyle = 'rgba(5,8,20,0.72)';
    ctx.fillRect(0, 0, W, 58);
    ctx.fillStyle = 'rgba(34,211,238,0.35)';
    ctx.fillRect(0, 58, W, 1);
    const p1name = 'YOU';
    const p2name = S.mode === '2p' ? 'PLAYER 2' : (S.opponent ? S.opponent.name.toUpperCase() : 'CPU');
    text(p1name, 90, 22, 18, skinColor(), 'left');
    text(S.points[0] + '  ·  sets ' + S.sets[0], 90, 44, 14, '#e2e8f0', 'left', 400);
    text(p2name, W - 90, 22, 18, S.opponent ? S.opponent.color : '#f472b6', 'right');
    text(S.points[1] + '  ·  sets ' + S.sets[1], W - 90, 44, 14, '#e2e8f0', 'right', 400);
    text(S.points[0] + ' — ' + S.points[1], W / 2, 26, 30, '#ffffff');
    const mins = Math.floor(S.matchTime / 60);
    const secs = Math.floor(S.matchTime % 60);
    const speedKmh = Math.round((S.ball.speed || 0) * 0.12);
    let sub = 'rally ' + S.rallyHits + ' hits · ball ' + speedKmh + ' km/h · ' + mins + ':' + String(secs).padStart(2, '0');
    if (S.mode === 'career') sub += ' · ' + roundLabel(S.career.round) + ' · ' + S.coins + 'c';
    if (S.isBoss) sub += ' · PHASE ' + S.bossPhase;
    text(sub, W / 2, 48, 12, '#94a3b8', 'center', 400);
    if (S.opponent) {
      text('Tell: ' + S.opponent.tell, W / 2, 68, 12, '#fbbf24', 'center', 400);
    }
    if (S.upgrades.shield && !S.shieldUsed) text('🛡 SHIELD READY', 90, 68, 12, '#22d3ee', 'left', 400);
    if (S.slowMoT > 0) text('SLOW-MO', W / 2, H - 40, 20, '#22d3ee');
    ctx.restore();
  }
  function drawPause() {
    ctx.save();
    ctx.fillStyle = 'rgba(5,8,20,0.7)';
    ctx.fillRect(0, 0, W, H);
    panel(W / 2 - 220, H / 2 - 130, 440, 260);
    text('PAUSED', W / 2, H / 2 - 96, 32, '#22d3ee');
    text('Score ' + S.points[0] + ' — ' + S.points[1] + ' · Sets ' + S.sets[0] + ' — ' + S.sets[1], W / 2, H / 2 - 52, 15, '#e2e8f0', 'center', 400);
    button(W / 2 - 110, H / 2 - 20, 220, 44, 'Resume', true, () => { S.paused = false; duck(1); sfx('uiClick'); });
    button(W / 2 - 110, H / 2 + 36, 220, 44, 'Quit to Title', false, () => { S.paused = false; duck(1); musicStop(); S.screen = 'title'; sfx('uiClick'); });
    ctx.restore();
  }
  function drawMatchEnd() {
    const r = S.lastResult || { won: false, sets: [0, 0], coins: 0, xp: 0, shards: 0, rallies: 0, maxRally: 0, opponent: '', mode: 'quick' };
    panel(W / 2 - 300, 96, 600, 400);
    text(r.won ? 'VICTORY!' : 'DEFEAT', W / 2, 134, 36, r.won ? '#a3e635' : '#f87171');
    text('vs ' + r.opponent + '  ·  Sets ' + r.sets[0] + ' — ' + r.sets[1], W / 2, 172, 16, '#e2e8f0', 'center', 400);
    const lines = [
      'Rallies played: ' + r.rallies,
      'Longest rally: ' + r.maxRally + ' hits',
      'Points won this run: ' + S.pointsWon,
      'XP earned: +' + r.xp + '   ·   Shards: +' + r.shards,
    ];
    if (r.mode === 'career') lines.push('Coins won: +' + r.coins + 'c  (total ' + S.coins + 'c)');
    if (r.mode === 'career' && r.won && S.career && S.career.round < 4) lines.push('Next: ' + roundLabel(S.career.round));
    if (r.mode === 'career' && !r.won) lines.push('The run ends here — your upgrades are kept.');
    ctx.save();
    ctx.font = '400 16px system-ui, sans-serif'; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 212 + i * 28));
    ctx.restore();
    const nextLabel = r.mode === 'career' && r.won && S.career && S.career.round < 4 ? 'Continue — Bracket' : 'Back to Title';
    button(W / 2 - 220, 430, 210, 44, nextLabel, true, () => {
      if (r.mode === 'career' && r.won && S.career && S.career.round < 4) S.screen = 'bracket';
      else S.screen = 'title';
      sfx('uiClick');
    });
    button(W / 2 + 10, 430, 210, 44, 'Rematch (R)', false, () => {
      if (r.mode === 'quick') startQuick(S.difficulty);
      else if (r.mode === '2p') start2P();
      else if (r.mode === 'career' && S.career) startCareerMatch();
    });
    text('Enter: continue · R: rematch · Esc: title', W / 2, 492 - 8, 13, '#64748b', 'center', 400);
  }
  function drawChampion() {
    panel(W / 2 - 320, 96, 640, 400);
    text('🏆 CIRCUIT CHAMPION 🏆', W / 2, 140, 32, '#fbbf24');
    text('You beat VEX-9 and took the Paddle Circuit crown.', W / 2, 182, 16, '#e2e8f0', 'center', 400);
    const lines = [
      'Matches won: ' + S.matchesWon,
      'Points won: ' + S.pointsWon,
      'Longest rally: ' + S.maxRally + ' hits',
      'Champion bonus: +100 XP · +100 Shards',
      'Your career progress and upgrades are saved.',
    ];
    ctx.save();
    ctx.font = '400 17px system-ui, sans-serif'; ctx.fillStyle = '#e2e8f0'; ctx.textAlign = 'center';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, 226 + i * 30));
    ctx.restore();
    button(W / 2 - 110, 420, 220, 44, 'Back to Title', true, () => { S.screen = 'title'; S.menuIndex = 0; S.career = null; persist(); sfx('uiClick'); });
  }

  return api;
}
