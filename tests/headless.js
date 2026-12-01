// tests/headless.js — Node smoke tests for ARCADIA.
// Stubs canvas/audio/DOM globals, imports every game module, constructs it
// with stubbed options, runs 600 fixed update steps, exercises pause/resume/
// destroy, asserts no throw, and checks seed reproducibility of the pure
// generators. Also tests save round-trip, migration and corrupt recovery.
// Run: node tests/headless.js   (exit 0 = all pass)

// ---------------------------------------------------------------------------
// Global stubs (must be installed BEFORE any module import)
// ---------------------------------------------------------------------------
const listenerLog = { window: [], document: [], canvas: [] };

function makeStubCtx(canvas) {
  const gradient = { addColorStop() {} };
  const ctx = {
    canvas,
    fillStyle: '#000', strokeStyle: '#fff', font: '16px sans-serif',
    textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1,
    lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
    globalCompositeOperation: 'source-over',
    shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    setTransform() {}, resetTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    arc() {}, arcTo() {}, ellipse() {}, rect() {}, roundRect() {},
    quadraticCurveTo() {}, bezierCurveTo() {},
    fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, clearRect() {},
    fillText() {}, strokeText() {},
    measureText() { return { width: 10 }; },
    createLinearGradient() { return gradient; },
    createRadialGradient() { return gradient; },
    createPattern() { return {}; },
    clip() {}, setLineDash() {}, getLineDash() { return []; },
    drawImage() {}, putImageData() {},
    getImageData() { return { data: new Uint8ClampedArray(4), width: 1, height: 1 }; },
  };
  return ctx;
}

function makeStubCanvas(w = 960, h = 600) {
  const handlers = new Map();
  const canvas = {
    width: w, height: h,
    style: {},
    _handlers: handlers,
    getContext() { return makeStubCtx(canvas); },
    addEventListener(type, fn) {
      if (!handlers.has(type)) handlers.set(type, []);
      handlers.get(type).push(fn);
      listenerLog.canvas.push([canvas, type, fn]);
    },
    removeEventListener(type, fn) {
      const arr = handlers.get(type);
      if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); }
      const gi = listenerLog.canvas.findIndex((e) => e[0] === canvas && e[1] === type && e[2] === fn);
      if (gi >= 0) listenerLog.canvas.splice(gi, 1);
    },
    dispatch(type, evt = {}) {
      const arr = (handlers.get(type) || []).slice();
      for (const fn of arr) fn({ ...evt, preventDefault() {}, stopPropagation() {} });
    },
    listenerCount() {
      let n = 0;
      for (const arr of handlers.values()) n += arr.length;
      return n;
    },
    getBoundingClientRect() { return { left: 0, top: 0, width: w, height: h }; },
    setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {}, parentNode: null,
  };
  return canvas;
}

// Shared localStorage stub (so save round-trips actually persist).
const lsMap = new Map();
globalThis.localStorage = {
  getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
  setItem: (k, v) => { lsMap.set(k, String(v)); },
  removeItem: (k) => { lsMap.delete(k); },
};

globalThis.window = globalThis;
globalThis.addEventListener = (type, fn) => { listenerLog.window.push([type, fn]); };
globalThis.removeEventListener = (type, fn) => {
  const i = listenerLog.window.findIndex((e) => e[0] === type && e[1] === fn);
  if (i >= 0) listenerLog.window.splice(i, 1);
};
globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
// (Node 24 already provides a global navigator; engine code guards
// getGamepads existence, so no stub is needed here.)
globalThis.Image = class { constructor() { this.onload = null; } set src(v) { if (this.onload) this.onload(); } };
globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? makeStubCanvas() : {
    style: {}, setAttribute() {}, appendChild() {}, addEventListener() {},
    removeEventListener() {}, classList: { add() {}, remove() {}, toggle() {} },
    getContext: () => makeStubCtx(null),
  }),
  addEventListener: (type, fn) => { listenerLog.document.push([type, fn]); },
  removeEventListener: (type, fn) => {
    const i = listenerLog.document.findIndex((e) => e[0] === type && e[1] === fn);
    if (i >= 0) listenerLog.document.splice(i, 1);
  },
  body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } },
  documentElement: { classList: { add() {}, remove() {} } },
  querySelector: () => null,
  getElementById: () => null,
};

// ---------------------------------------------------------------------------
// Stub audio / input (implement the engine API surface, do nothing)
// ---------------------------------------------------------------------------
function makeStubAudio() {
  let fakeTime = 0;
  const noopOsc = {
    frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} },
    start() {}, stop() {}, connect() {},
  };
  return {
    _advance(dt) { fakeTime += dt; },
    unlock() { return true; },
    get ready() { return false; },
    now() { return fakeTime; },
    setVolume() {}, duckMusic() {},
    sfx() {},
    music: {
      start() {}, stop() {}, crossfade() {}, setIntensity() {},
      getIntensity: () => 0.5, current: () => null, tracks: () => [],
    },
    analyser: () => null,
    synth: {
      osc: () => noopOsc, noise: () => {}, env: () => {},
      ctx: () => null, musicBus: () => null, sfxBus: () => null,
    },
    destroy() {},
  };
}

function makeStubInput() {
  const keys = new Set();
  const pressedSet = new Set();
  const state = { ax: 0, ay: 0 };
  return {
    keys,
    bindings: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD',
      action1: 'KeyJ', action2: 'KeyK', action3: 'KeyL', action4: 'Space',
      pause: 'Escape', confirm: 'Enter' },
    pressed: (code) => pressedSet.has(code),
    actionPressed: (a) => pressedSet.has({ action1: 'KeyJ', action2: 'KeyK', action3: 'KeyL', action4: 'Space', pause: 'Escape', confirm: 'Enter' }[a] || a),
    actionDown: (a) => keys.has({ action1: 'KeyJ', action2: 'KeyK', action3: 'KeyL', action4: 'Space' }[a] || a),
    axisX: () => state.ax,
    axisY: () => state.ay,
    stick: () => ({ x: state.ax, y: state.ay, active: false }),
    drawStick() {},
    touchButton() {}, touchDown: () => false, touchPressed: () => false,
    padButton: () => false, padPressed: () => false, padAxis: () => 0,
    padTrigger: () => 0, gamepadConnected: () => false,
    rebind() {},
    endFrame() { pressedSet.clear(); },
    destroy() { keys.clear(); pressedSet.clear(); },
    // test driver helpers
    _press(code) { pressedSet.add(code); keys.add(code); },
    _release(code) { keys.delete(code); },
    _hold(code) { keys.add(code); },
    _setAxis(x, y) { state.ax = x; state.ay = y; },
  };
}

// ---------------------------------------------------------------------------
// Test harness
// ---------------------------------------------------------------------------
let passed = 0;
let failed = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

const { GAMES, loadGame } = await import('../js/engine/registry.js');
const { makeRng, hashSeed, dailySeed, todayStr } = await import('../js/engine/rng.js');
const saveMod = await import('../js/engine/save.js');

// ---------------------------------------------------------------------------
// 1. Registry: all 10 games load and expose the SPEC §3 interface
// ---------------------------------------------------------------------------
console.log('\n== registry / interface ==');
for (const meta of GAMES) {
  let factory = null;
  try { factory = await loadGame(meta.id); } catch (e) { check(`loadGame(${meta.id})`, false, e.message); continue; }
  check(`loadGame(${meta.id})`, typeof factory === 'function');
  if (typeof factory !== 'function') continue;
  const g = factory();
  const methods = ['init', 'update', 'render', 'pause', 'resume', 'destroy', 'getRunSummary'];
  check(`${meta.id} interface`, methods.every((m) => typeof g[m] === 'function') && g.id === meta.id);
}

// ---------------------------------------------------------------------------
// 2. Per-game lifecycle: 600 fixed steps, pause/resume, summary, destroy
// ---------------------------------------------------------------------------
console.log('\n== lifecycle (600 steps each) ==');
for (const meta of GAMES) {
  const id = meta.id;
  const factory = await loadGame(id);
  const game = factory();
  const canvas = makeStubCanvas(960, 600);
  const ctx = canvas.getContext('2d');
  const audio = makeStubAudio();
  const input = makeStubInput();
  const save = saveMod.newSave();
  const seed = 12345;
  const cbCalls = [];
  const options = {
    canvas, width: 960, height: 600, dpr: 1, save, audio, input,
    rng: makeRng(seed), seed, difficulty: 'normal',
    callbacks: {
      onEvent: (e) => cbCalls.push(['onEvent', e]),
      onGameOver: (s) => cbCalls.push(['onGameOver', s && s.score]),
      onVictory: (s) => cbCalls.push(['onVictory', s && s.score]),
      onPause: () => cbCalls.push(['onPause']),
      onToast: (t) => cbCalls.push(['onToast', t]),
      addXP: (n) => cbCalls.push(['addXP', n]),
      addShards: (n) => cbCalls.push(['addShards', n]),
      recordRun: (r) => cbCalls.push(['recordRun', r && r.gameId]),
    },
  };
  const winBefore = listenerLog.window.length;
  const docBefore = listenerLog.document.length;
  let ok = true;
  let err = '';
  try {
    game.init(ctx, options);
    for (let f = 0; f < 600; f++) {
      audio._advance(1 / 60);
      // scripted driver: advance menus, then play
      if (f === 30 || f === 90 || f === 150 || f === 210 || f === 270) input._press('Enter');
      if (f === 60) canvas.dispatch('click', { clientX: 480, clientY: 300, button: 0 });
      if (f === 120) input._press('Space');
      if (f > 180) {
        input._setAxis(Math.sin(f / 40), Math.cos(f / 53));
        if (f % 60 < 30) input._hold('KeyJ'); else input._release('KeyJ');
        if (f % 90 < 20) input._hold('KeyK'); else input._release('KeyK');
      }
      if (f === 300) game.pause();
      if (f === 320) game.resume();
      game.update(1 / 60);
      game.render();
      input.endFrame();
    }
    game.pause();
    game.render();
    game.resume();
    const summary = game.getRunSummary();
    check(`${id} summary shape`,
      summary && typeof summary.score === 'number' && typeof summary.xpEarned === 'number'
      && typeof summary.shardsEarned === 'number' && summary.stats
      && typeof summary.seed !== 'undefined' && typeof summary.durationSec === 'number',
      JSON.stringify(summary || null).slice(0, 120));
    game.destroy();
    check(`${id} destroy removes listeners`,
      canvas.listenerCount() === 0
      && listenerLog.window.length === winBefore
      && listenerLog.document.length === docBefore,
      `canvas=${canvas.listenerCount()} window=${listenerLog.window.length - winBefore} doc=${listenerLog.document.length - docBefore}`);
  } catch (e) {
    ok = false; err = e.stack || e.message;
    check(`${id} 600 steps no-throw`, false, err.split('\n').slice(0, 3).join(' | '));
  }
  if (ok) check(`${id} 600 steps no-throw`, true);
}

// ---------------------------------------------------------------------------
// 3. Seed reproducibility (pure generators)
// ---------------------------------------------------------------------------
console.log('\n== seed reproducibility ==');
{
  const serpent = await import('../js/games/serpent.js');
  check('serpent generateLevel deterministic', eq(serpent.generateLevel(42, 3), serpent.generateLevel(42, 3)));
  check('serpent generateLevel seed-sensitive', !eq(serpent.generateLevel(42, 3), serpent.generateLevel(43, 3)));
  check('serpent PERKS >= 25', Array.isArray(serpent.PERKS) && serpent.PERKS.length >= 25);
  check('serpent perks valid', serpent.PERKS.every((p) => p.id && p.name && ['Common', 'Rare', 'Epic', 'Legendary'].includes(p.rarity) && typeof p.apply === 'function'));
}
{
  const breaker = await import('../js/games/breaker.js');
  check('breaker generateBoard deterministic', eq(breaker.generateBoard(7, 1, 'fight'), breaker.generateBoard(7, 1, 'fight')));
  check('breaker rollRelics deterministic', eq(breaker.rollRelics(7, 3), breaker.rollRelics(7, 3)));
  check('breaker RELICS >= 20', breaker.RELICS.length >= 20);
}
{
  const paddle = await import('../js/games/paddle.js');
  check('paddle makeOpponent deterministic', eq(paddle.makeOpponent(9, 2), paddle.makeOpponent(9, 2)));
}
{
  const gravity = await import('../js/games/gravity.js');
  check('gravity buildLevel deterministic', eq(gravity.buildLevel(11, 5), gravity.buildLevel(11, 5)));
  check('gravity medalFor deterministic', gravity.medalFor(45000, 0) === gravity.medalFor(45000, 0));
}
{
  const beatfall = await import('../js/games/beatfall.js');
  const s1 = beatfall.generateSong(42);
  const s2 = beatfall.generateSong(42);
  check('beatfall generateSong deterministic', eq(s1, s2));
  check('beatfall library 24 tracks', beatfall.getTrackLibrary().length === 24);
  const c1 = beatfall.generateChart(s1, 'hard');
  const c2 = beatfall.generateChart(s1, 'hard');
  check('beatfall generateChart deterministic', eq(c1, c2));
  let allOk = true;
  for (const t of beatfall.getTrackLibrary()) {
    for (const d of ['easy', 'normal', 'hard', 'expert']) {
      const ch = beatfall.generateChart(beatfall.generateSong(t.seed), d);
      if (!beatfall.validateChart(ch).ok) { allOk = false; console.log(`    invalid chart: ${t.id}/${d}`); }
    }
  }
  check('beatfall all 96 charts validate', allOk);
}
{
  const drift = await import('../js/games/drift.js');
  check('drift generateTrack deterministic', eq(drift.generateTrack(5), drift.generateTrack(5)));
  let ok = true;
  for (let s = 1; s <= 20; s++) { if (!drift.validateTrack(drift.generateTrack(s)).ok) ok = false; }
  check('drift validateTrack passes 20/20 seeds', ok);
}
{
  const defender = await import('../js/games/defender.js');
  check('defender buildStage deterministic', eq(defender.buildStage(3, 2), defender.buildStage(3, 2)));
}
{
  const halo = await import('../js/games/halo.js');
  check('halo FIGHTERS = 8', halo.FIGHTERS.length === 8);
  const m1 = halo.simulateMatch('kael', 'mira', 7, 3, 3);
  const m2 = halo.simulateMatch('kael', 'mira', 7, 3, 3);
  check('halo simulateMatch deterministic', eq(m1, m2));
}
{
  const lastlight = await import('../js/games/lastlight.js');
  check('lastlight buildRun deterministic', eq(lastlight.buildRun(8, 'wren', 1), lastlight.buildRun(8, 'wren', 1)));
}
{
  const citadel = await import('../js/games/citadel.js');
  check('citadel buildWaves deterministic', eq(citadel.buildWaves(4, 1, 10), citadel.buildWaves(4, 1, 10)));
  const waves = citadel.buildWaves(4, 1, 10);
  const noTowers = citadel.simulateWave([], waves[0]);
  check('citadel no-tower wave leaks', noTowers.leaked > 0 && !noTowers.cleared);
}

// ---------------------------------------------------------------------------
// 4. Save: round-trip, migration, corrupt recovery, export/import/reset
// ---------------------------------------------------------------------------
console.log('\n== save ==');
{
  lsMap.clear();
  const fresh = saveMod.loadSave();
  check('save fresh is v3', fresh.version === 3 && fresh.slots.length === 3 && fresh.meta && fresh.games);
  fresh.slots[0].name = 'Tester';
  fresh.meta.stats.runs = 7;
  saveMod.writeSaveNow(fresh);
  const reloaded = saveMod.loadSave();
  check('save round-trip', reloaded.slots[0].name === 'Tester' && reloaded.meta.stats.runs === 7);
  // v1 migration
  const v1 = { version: 1, slots: fresh.slots, activeSlot: 0,
    settings: fresh.settings, meta: { achievements: {} }, games: {} };
  lsMap.set(saveMod.SAVE_KEY, JSON.stringify(v1));
  const migrated = saveMod.loadSave();
  check('save v1 -> v3 migration', migrated.version === 3 && typeof migrated.meta.seasonTier === 'number'
    && typeof migrated.meta.streak === 'number' && Array.isArray(migrated.meta.runHistory));
  // corrupt recovery
  lsMap.set(saveMod.SAVE_KEY, 'this is not json{{{');
  const recovered = saveMod.loadSave();
  check('save corrupt recovery', recovered._corruptRecovered === true && recovered.version === 3);
  check('save corrupt backup stored', lsMap.get('arcadia.save.corrupt') === 'this is not json{{{');
  // export / import
  const exported = saveMod.exportSave(fresh);
  const imp = saveMod.importSave(exported);
  check('save export/import', imp.ok === true && imp.save.slots[0].name === 'Tester');
  const badImp = saveMod.importSave('nope');
  check('save import rejects garbage', badImp.ok === false);
  const reset = saveMod.resetSave();
  check('save reset', reset.version === 3 && reset.slots[0].name === 'Player');
  // level curve: L1 needs 100 XP; total to reach L100 = 252450 XP.
  check('save levelFor', saveMod.levelFor(0).level === 1 && saveMod.levelFor(100).level === 2
    && saveMod.levelFor(100000).level === 62 && saveMod.levelFor(252450).level === 100
    && saveMod.levelFor(999999).level === 100);
}

// ---------------------------------------------------------------------------
// 5. Engine modules import + RNG sanity
// ---------------------------------------------------------------------------
console.log('\n== engine ==');
{
  const r1 = makeRng(99);
  const r2 = makeRng(99);
  check('rng deterministic', r1.next() === r2.next() && r1.int(1, 10) === r2.int(1, 10));
  check('rng hashSeed stable', hashSeed('arcadia') === hashSeed('arcadia'));
  check('rng dailySeed stable', dailySeed('2026-12-01') === dailySeed('2026-12-01'));
  const { createParticles, createShake } = await import('../js/engine/particles.js');
  const p = createParticles(makeStubCtx(null));
  p.burst(10, 10, { count: 5 });
  p.text(10, 10, '99');
  p.update(1 / 60); p.render();
  check('particles smoke', true);
  const { bus } = await import('../js/engine/bus.js');
  let got = null;
  bus.on('test-evt', (x) => { got = x; });
  bus.emit('test-evt', 42);
  check('bus emit/on', got === 42);
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n==== headless: ${passed} passed, ${failed} failed ====`);
if (failed) { console.log('failures:', failures.join(', ')); process.exit(1); }
