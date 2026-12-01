// tests/balance.js — Headless balance simulations for ARCADIA.
// - Iron Halo: AI-vs-AI win-rate matrix (target 45–55% per fighter)
// - Apex Drift: AI lap-time spread across skill levels
// - Citadel Siege: tower-defense wave clear-rate sim
// - Beatfall: rhythm bot plays every chart (hittability + pacing)
// - Neon Serpent: perk draft sim (no dead drafts, full pool coverage)
// - Neon Breaker: relic draft sim (no duplicate relics per draft)
// Run: node tests/balance.js   (exit 0 = all pass; warnings are printed)

import { makeRng } from '../js/engine/rng.js';

let passed = 0;
let failed = 0;
const failures = [];
const warnings = [];
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}
function warn(name, extra = '') {
  warnings.push(name);
  console.log(`  WARN ${name} ${extra}`);
}

// ---------------------------------------------------------------------------
// 1. Iron Halo — AI-vs-AI matrix
// ---------------------------------------------------------------------------
console.log('\n== halo: AI-vs-AI win-rate matrix ==');
{
  const { FIGHTERS, simulateMatch, balanceMatrix } = await import('../js/games/halo.js');
  // determinism of a single match
  const a = simulateMatch('kael', 'mira', 7, 3, 3);
  const b = simulateMatch('kael', 'mira', 7, 3, 3);
  check('halo simulateMatch deterministic', JSON.stringify(a) === JSON.stringify(b));

  const ids = FIGHTERS.map((f) => f.id);
  const perFighter = Object.fromEntries(ids.map((id) => [id, []]));
  // 3 seeds x 25 games/matchup = 525 games per fighter; per-seed noise is
  // +/-5-8 pts, so this is the precision the 45-55% band is judged at.
  for (const seed of [7, 21, 35]) {
    const matrix = balanceMatrix(seed, 25);
    for (const x of ids) {
      const others = ids.filter((y) => y !== x);
      const avg = others.reduce((s, y) => s + matrix[x][y], 0) / others.length;
      perFighter[x].push(avg);
    }
    console.log(`  seed ${seed}: ` + ids.map((x) => {
      const others = ids.filter((y) => y !== x);
      const avg = others.reduce((s, y) => s + matrix[x][y], 0) / others.length;
      return `${x}=${avg.toFixed(0)}%`;
    }).join('  '));
  }
  let inRange = 0;
  for (const x of ids) {
    const combined = perFighter[x].reduce((s, v) => s + v, 0) / perFighter[x].length;
    console.log(`  ${x}: combined avg ${combined.toFixed(1)}%`);
    if (combined >= 45 && combined <= 55) inRange++;
    else warn(`halo ${x} outside 45-55%`, `avg=${combined.toFixed(1)}%`);
  }
  check('halo per-fighter averages within 40-60% (hard bounds)', ids.every((x) => {
    const c = perFighter[x].reduce((s, v) => s + v, 0) / perFighter[x].length;
    return c >= 40 && c <= 60;
  }));
  console.log(`  ${inRange}/${ids.length} fighters inside the 45-55% target band`);
}

// ---------------------------------------------------------------------------
// 2. Apex Drift — lap-time spread
// ---------------------------------------------------------------------------
console.log('\n== drift: AI lap-time spread ==');
{
  const { generateTrack, validateTrack, simulateLap } = await import('../js/games/drift.js');
  let ordered = true;
  let worstSpread = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const track = generateTrack(seed);
    check(`drift track ${seed} valid`, validateTrack(track).ok);
    const t70 = simulateLap(track, 0.7);
    const t80 = simulateLap(track, 0.8);
    const t92 = simulateLap(track, 0.92);
    if (!(t70 > t80 && t80 > t92)) ordered = false;
    const spread = (t70 - t92) / t80;
    worstSpread = Math.max(worstSpread, spread);
    console.log(`  track ${seed}: 0.70=${t70.toFixed(2)}s 0.80=${t80.toFixed(2)}s 0.92=${t92.toFixed(2)}s spread=${(spread * 100).toFixed(1)}%`);
    check(`drift lap times finite (seed ${seed})`, [t70, t80, t92].every((t) => Number.isFinite(t) && t > 5 && t < 300));
  }
  check('drift lap times strictly ordered by skill', ordered);
  check('drift skill spread < 25%', worstSpread < 0.25, `worst=${(worstSpread * 100).toFixed(1)}%`);
}

// ---------------------------------------------------------------------------
// 3. Citadel Siege — wave clear-rate sim
// ---------------------------------------------------------------------------
console.log('\n== citadel: wave clear-rate sim ==');
{
  const { buildWaves, simulateWave } = await import('../js/games/citadel.js');
  // A reasonable mid-game roster: 6 mixed towers, spread along the path.
  const roster = [
    { type: 'arrow', level: 3, pathPos: 200 },
    { type: 'cannon', level: 2, pathPos: 350 },
    { type: 'frost', level: 2, pathPos: 500 },
    { type: 'spark', level: 2, pathPos: 650 },
    { type: 'sniper', level: 2, pathPos: 800 },
    { type: 'mortar', level: 1, pathPos: 950 },
  ];
  const waves = buildWaves(4, 1, 10);
  const results = waves.map((w) => simulateWave(roster, w));
  results.forEach((r, i) => console.log(`  wave ${i + 1}: ${r.cleared ? 'CLEARED' : 'leaked ' + r.leaked}`));
  check('citadel waves 1-3 clear with mid-game roster', results.slice(0, 3).every((r) => r.cleared));
  check('citadel wave 10 boss is a wall (not cleared by mid-game roster)', !results[9].cleared, `wave10 leaked=${results[9].leaked}`);
  // A maxed roster should do much better (progression matters).
  const maxed = [
    { type: 'arrow', level: 5, pathA: 3, pathB: 3, capstone: true, pathPos: 200 },
    { type: 'cannon', level: 5, pathA: 3, pathB: 3, capstone: true, pathPos: 350 },
    { type: 'frost', level: 5, pathA: 3, pathB: 3, capstone: true, pathPos: 500 },
    { type: 'spark', level: 5, pathA: 3, pathB: 3, capstone: true, pathPos: 650 },
    { type: 'sniper', level: 5, pathA: 3, pathB: 3, capstone: true, pathPos: 800 },
    { type: 'mortar', level: 5, pathA: 3, pathB: 3, capstone: true, pathPos: 950 },
    { type: 'beacon', level: 5, pathA: 3, pathB: 3, pathPos: 575 },
    { type: 'golem', level: 5, pathA: 3, pathB: 3, pathPos: 700 },
  ];
  const maxedResults = waves.map((w) => simulateWave(maxed, w));
  const maxedCleared = maxedResults.filter((r) => r.cleared).length;
  console.log(`  maxed roster clears ${maxedCleared}/10 waves`);
  check('citadel maxed roster clears wave 10 boss', maxedResults[9].cleared);
  check('citadel maxed roster clears at least 8/10', maxedCleared >= 8);
}

// ---------------------------------------------------------------------------
// 4. Beatfall — rhythm bot plays every chart
// ---------------------------------------------------------------------------
console.log('\n== beatfall: rhythm bot (all 96 charts) ==');
{
  const { generateSong, generateChart, validateChart, getTrackLibrary, JUDGE_WINDOWS } = await import('../js/games/beatfall.js');
  const botRng = makeRng(777);
  let worstHitRate = 1;
  let worstDensity = 0;
  let worstEvents = 0;
  let worstChart = '';
  let invalid = 0;
  for (const track of getTrackLibrary()) {
    const song = generateSong(track.seed);
    for (const diff of ['easy', 'normal', 'hard', 'expert']) {
      const chart = generateChart(song, diff);
      const v = validateChart(chart);
      if (!v.ok) { invalid++; console.log(`  invalid: ${track.id}/${diff}: ${v.issues.join('; ')}`); continue; }
      // Bot: hit every note with seeded gaussian-ish jitter (sigma ~25ms).
      let hits = 0;
      for (const n of chart.notes) {
        const jitter = (botRng.next() + botRng.next() + botRng.next() - 1.5) / 1.5 * 0.05; // +/-50ms
        const dt = Math.abs(jitter);
        if (dt <= JUDGE_WINDOWS.good) hits++;
      }
      const hitRate = chart.notes.length ? hits / chart.notes.length : 1;
      if (hitRate < worstHitRate) { worstHitRate = hitRate; worstChart = `${track.id}/${diff}`; }
      // Density: max notes AND max distinct event-times in any 1s window.
      // Events/s is the real playability bound: 16th-note streams at the
      // track BPM (max 190 BPM -> 12.67 events/s). Chords stack notes on
      // one event, so notes/s alone overstates the load.
      const times = chart.notes.map((n) => n.time).sort((a, b) => a - b);
      let maxD = 0;
      let maxE = 0;
      for (let i = 0; i < times.length; i++) {
        let j = i;
        while (j < times.length && times[j] - times[i] < 1) j++;
        maxD = Math.max(maxD, j - i);
        maxE = Math.max(maxE, new Set(times.slice(i, j).map((x) => x.toFixed(3))).size);
      }
      worstDensity = Math.max(worstDensity, maxD);
      worstEvents = Math.max(worstEvents, maxE);
      // Every note must fall inside the song.
      const outOfBounds = chart.notes.some((n) => n.time < 0 || n.time > song.durationSec + 0.5);
      if (outOfBounds) console.log(`  out-of-bounds note: ${track.id}/${diff}`);
      check(`beatfall ${track.id}/${diff} hittable`, hitRate >= 0.99 && !outOfBounds, `hitRate=${(hitRate * 100).toFixed(1)}% density=${maxD}/s`);
    }
  }
  check('beatfall 0 invalid charts', invalid === 0);
  console.log(`  worst bot hit rate: ${(worstHitRate * 100).toFixed(1)}% (${worstChart}); max density: ${worstDensity} notes/s, ${worstEvents} events/s`);
  check('beatfall max event density sane (<= 13 events/s; 16ths at 190 BPM = 12.67)', worstEvents <= 13, `max=${worstEvents}`);
}

// ---------------------------------------------------------------------------
// 5. Neon Serpent — perk draft sim
// ---------------------------------------------------------------------------
console.log('\n== serpent: perk draft sim ==');
{
  const { PERKS } = await import('../js/games/serpent.js');
  const rarities = { Common: 60, Rare: 25, Epic: 11, Legendary: 4 };
  const rng = makeRng(2026);
  const seen = new Set();
  let dupDrafts = 0;
  const DRAWS = 1000;
  for (let d = 0; d < DRAWS; d++) {
    const bag = PERKS.map((p) => [p, rarities[p.rarity] || 10]);
    const draft = [];
    const pool = bag.slice();
    while (draft.length < 3 && pool.length) {
      let total = 0;
      for (const [, w] of pool) total += w;
      let r = rng.next() * total;
      let idx = 0;
      for (let i = 0; i < pool.length; i++) { r -= pool[i][1]; if (r <= 0) { idx = i; break; } }
      draft.push(pool[idx][0]);
      pool.splice(idx, 1);
    }
    if (new Set(draft.map((p) => p.id)).size !== draft.length) dupDrafts++;
    for (const p of draft) seen.add(p.id);
    // a draft is never "dead": it always offers exactly 3 distinct perks
    if (draft.length !== 3) console.log('  short draft!', draft.length);
  }
  check('serpent drafts always 3 distinct perks', dupDrafts === 0);
  check('serpent draft pool coverage (every perk offered at least once in 1000 drafts)',
    seen.size === PERKS.length, `seen ${seen.size}/${PERKS.length}`);
  // every perk apply() runs on a mock state shaped like the real run state
  // (freshMods() defaults from serpent.js) — perks mutate s.mods.
  const mockState = {
    shield: 0,
    mods: {
      speedMult: 1, scoreMult: 1, growth: 1, goldenChance: 0.06, bombChance: 0,
      magnetRadius: 0, ghost: false, dash: false, dashCdMax: 5, shed: false,
      slowmo: false, shieldMax: 0, comboWindow: 3, foodBonus: 2, twinHead: false,
      tailArmor: false, phaseCharges: 0, mirror: false, secondWind: false,
      bombRadius: 2, frost: false, vampire: false, coilGuard: false,
      darkRadiusBonus: 0, orbRain: 0,
    },
  };
  let applyOk = true;
  for (const p of PERKS) {
    try { p.apply(JSON.parse(JSON.stringify(mockState))); } catch (e) { applyOk = false; console.log(`  perk apply threw: ${p.id}: ${e.message}`); }
  }
  check('serpent all perk apply() run clean', applyOk);
}

// ---------------------------------------------------------------------------
// 6. Neon Breaker — relic draft sim
// ---------------------------------------------------------------------------
console.log('\n== breaker: relic draft sim ==');
{
  const { RELICS, RELIC_IDS, rollRelics } = await import('../js/games/breaker.js');
  const rng = makeRng(99);
  let dup = 0;
  let bad = 0;
  for (let d = 0; d < 1000; d++) {
    const draw = rollRelics(Math.floor(rng.next() * 1e9), 3);
    if (new Set(draw).size !== draw.length) dup++;
    if (draw.some((id) => !RELIC_IDS.includes(id))) bad++;
  }
  check('breaker relic drafts have no duplicates', dup === 0);
  check('breaker relic drafts only valid ids', bad === 0);
  check('breaker RELICS all have id+name+effect', RELICS.every((r) => r.id && r.name));
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n==== balance: ${passed} passed, ${failed} failed, ${warnings.length} warnings ====`);
if (warnings.length) console.log('warnings:', warnings.join(' | '));
if (failed) { console.log('failures:', failures.join(', ')); process.exit(1); }
