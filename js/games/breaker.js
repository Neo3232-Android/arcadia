// breaker.js — Neon Breaker (game 2). Roguelite brick-breaker for ARCADIA.
// Original name; NOT "Breakout". Campaign: 3 acts, branching node map
// (fight / elite / shop / event / boss), 20+ relics, 5 ball types,
// handcrafted + procedural boards, 3 phased bosses, in-run shop currency
// ("cells"), meta unlocks, endless mode. All procedural content is seeded
// via options.rng / generateBoard / rollRelics so a seed reproduces a run.
import { makeRng, hashSeed } from '../engine/rng.js';
import { createParticles, createShake, tween, easings } from '../engine/particles.js';

// ---------------------------------------------------------------- constants
export const COLS = 10;
const BRICK_COLORS = {
  normal: '#22d3ee', multi: '#a78bfa', armored: '#94a3b8',
  explosive: '#f472b6', regen: '#a3e635',
};
const RARITY_COLOR = { common: '#e2e8f0', rare: '#22d3ee', epic: '#a78bfa', legendary: '#fbbf24' };

// 24 relics. `effect` is a key read by mods() / gameplay code below.
export const RELICS = [
  { id: 'wide', name: 'Wide Paddle', rarity: 'common', desc: 'Paddle +30% wider.', effect: 'wide' },
  { id: 'magnet', name: 'Magnet Paddle', rarity: 'rare', desc: 'Ball sticks to paddle; launch when ready.', effect: 'magnet' },
  { id: 'laser', name: 'Laser Paddle', rarity: 'rare', desc: 'Press J / Space to fire lasers.', effect: 'laser' },
  { id: 'multiball', name: 'Multi-Ball', rarity: 'rare', desc: 'Start each board with 2 balls.', effect: 'multiball' },
  { id: 'slowball', name: 'Slow Ball', rarity: 'common', desc: 'Ball 15% slower, easier to control.', effect: 'slowball' },
  { id: 'piercing', name: 'Piercing', rarity: 'epic', desc: 'Balls pass through bricks instead of bouncing.', effect: 'piercing' },
  { id: 'extralife', name: 'Extra Life', rarity: 'rare', desc: '+1 life right now.', effect: 'extralife' },
  { id: 'cellmagnet', name: 'Cell Magnet', rarity: 'common', desc: 'Cells and capsules drift toward the paddle.', effect: 'cellmagnet' },
  { id: 'bounty', name: 'Brick Bounty', rarity: 'common', desc: '+1 cell from every brick broken.', effect: 'bounty' },
  { id: 'combosurge', name: 'Combo Surge', rarity: 'rare', desc: 'Combo window longer, combo score +50%.', effect: 'combosurge' },
  { id: 'shield', name: 'Shield Wall', rarity: 'rare', desc: 'One fallen ball per board is saved.', effect: 'shield' },
  { id: 'overcharge', name: 'Overcharge', rarity: 'epic', desc: 'Balls deal +1 damage.', effect: 'overcharge' },
  { id: 'lucky', name: 'Lucky Bounce', rarity: 'common', desc: '10% chance a lost ball bounces back.', effect: 'lucky' },
  { id: 'heavy', name: 'Heavy Ball', rarity: 'rare', desc: 'Balls deal +1 damage but fly 10% slower.', effect: 'heavy' },
  { id: 'ghost', name: 'Ghost Ball', rarity: 'epic', desc: '25% chance a brick hit passes through.', effect: 'ghost' },
  { id: 'timewarp', name: 'Time Warp', rarity: 'epic', desc: 'Losing a ball briefly slows time.', effect: 'timewarp' },
  { id: 'mirror', name: 'Mirror Paddle', rarity: 'rare', desc: 'Echo paddle: +25% score.', effect: 'mirror' },
  { id: 'doublescore', name: 'Double Score', rarity: 'legendary', desc: 'All score x2.', effect: 'doublescore' },
  { id: 'thorns', name: 'Thorns', rarity: 'rare', desc: 'Losing a ball damages 3 random bricks.', effect: 'thorns' },
  { id: 'laststand', name: 'Last Stand', rarity: 'epic', desc: 'At 1 life: paddle +25% wider, ball +10% faster.', effect: 'laststand' },
  { id: 'fireball', name: 'Fire Core', rarity: 'epic', desc: 'Unlocks the fire ball. Burns through armor.', effect: 'unlockFire' },
  { id: 'iceball', name: 'Frost Core', rarity: 'epic', desc: 'Unlocks the ice ball. Freezes regenerating bricks.', effect: 'unlockIce' },
  { id: 'chainball', name: 'Storm Core', rarity: 'legendary', desc: 'Unlocks the chain-lightning ball.', effect: 'unlockChain' },
  { id: 'splitball', name: 'Split Core', rarity: 'legendary', desc: 'Unlocks the split ball. Splits on hit.', effect: 'unlockSplit' },
];
export const RELIC_IDS = RELICS.map((r) => r.id);
export function relicById(id) { return RELICS.find((r) => r.id === id) || null; }

export const BALL_TYPES = {
  standard: { name: 'Standard', color: '#ffffff', desc: 'Balanced ball.' },
  fire: { name: 'Fire', color: '#fb923c', desc: 'Burns through, cracks armor instantly.' },
  ice: { name: 'Ice', color: '#7dd3fc', desc: 'Freezes regenerating bricks.' },
  chain: { name: 'Chain Lightning', color: '#facc15', desc: 'Breaks arc lightning to nearby bricks.' },
  split: { name: 'Split', color: '#f472b6', desc: 'Chance to split into two balls on hit.' },
};

export const BOSSES = [
  { name: 'The Warden', act: 1, hp: 60, color: '#a78bfa', desc: 'Moving shield wall. Spawns fresh bricks.' },
  { name: 'The Stormcaller', act: 2, hp: 90, color: '#facc15', desc: 'Lightning strikes and a fast deflecting wall.' },
  { name: 'The Citadel Core', act: 3, hp: 130, color: '#f87171', desc: 'Rotating armor, minion bricks, bullet patterns.' },
];

// ~6 handcrafted layouts. Chars: . empty, 1 normal, 2 multi(2hp), 3 multi(3hp),
// A armored, X explosive, R regenerating. Rows are grid rows (y), cols are x.
export const LAYOUTS = [
  { name: 'Rainbow Rows', rows: [
    '1111111111', '2222222222', '1111111111', '3333333333', '1111111111' ] },
  { name: 'Diamond', rows: [
    '....11....', '...1111...', '..111111..', '.11111111.', '1111111111', '.11111111.', '..111111..' ] },
  { name: 'Fortress', rows: [
    'AAAAAAAAAA', 'A11111111A', 'A12222221A', 'A11111111A', '..........', 'XX......XX' ] },
  { name: 'Checker', rows: [
    '1.1.1.1.1.', '.2.2.2.2.2', '1.1.1.1.1.', '.3.3.3.3.3', 'X........X', '..........', '1111111111' ] },
  { name: 'Volcano', rows: [
    '....XX....', '...X11X...', '..111111..', '.12222221.', '1111111111', 'R........R' ] },
  { name: 'Twin Peaks', rows: [
    '11......11', '111....111', '1111..1111', '1111111111', '2222222222', 'A........A' ] },
];

const EVENTS = [
  { id: 'cache', title: 'Hidden Cache', text: 'A glowing cache hums behind a cracked panel.',
    a: { label: 'Pry it open', desc: '+30 cells, 25% chance of a shock (-1 life)' },
    b: { label: 'Leave it', desc: '+10 cells, safe' } },
  { id: 'trader', title: 'Wandering Trader', text: 'A trader offers a relic for cells — or a gamble.',
    a: { label: 'Buy a relic (25 cells)', desc: 'Gain a random relic' },
    b: { label: 'Gamble (10 cells)', desc: '50%: +60 cells. 50%: lose the 10' } },
  { id: 'shrine', title: 'Neon Shrine', text: 'The shrine pulses. It asks for cells, offers life.',
    a: { label: 'Offer 20 cells', desc: '+1 life' },
    b: { label: 'Take its charge', desc: '+25 cells, lose nothing' } },
  { id: 'storm', title: 'Ion Storm', text: 'Static crackles. Your paddle could be tuned — or fried.',
    a: { label: 'Ride the storm', desc: '50%: gain a relic. 50%: -1 life' },
    b: { label: 'Shelter', desc: 'Nothing happens' } },
  { id: 'mirror', title: 'Mirror Chamber', text: 'A mirror shows a stronger you. It wants a trade.',
    a: { label: 'Trade 15 cells', desc: '+1 life and +10 score x10' },
    b: { label: 'Walk away', desc: '+5 cells' } },
  { id: 'vault', title: 'The Vault', text: 'A vault door, half open. Something glitters inside.',
    a: { label: 'Grab and run', desc: '+50 cells, 30% chance -1 life' },
    b: { label: 'Open it slowly', desc: '+20 cells, safe' } },
];

// ------------------------------------------------------- pure seeded helpers
export function generateBoard(seed, act = 1, nodeType = 'fight') {
  const rng = makeRng(hashSeed(String(seed) + '|' + act + '|' + nodeType));
  const elite = nodeType === 'elite';
  const boss = nodeType === 'boss';
  const bricks = [];
  const push = (x, y, type, hp) => bricks.push({ x, y, hp, maxHp: hp, type, armor: type === 'armored' ? 3 : 0, frozen: 0, regenT: 0 });
  if (boss) {
    // Boss boards are sparse: a few guard bricks around the boss arena.
    const rows = 3;
    for (let y = 0; y < rows; y++) for (let x = 0; x < COLS; x++) {
      if (rng.chance(0.45)) push(x, y, y === 0 ? 'armored' : 'normal', y === 0 ? 3 : 1);
    }
    return { rows, cols: COLS, bricks };
  }
  if (rng.chance(0.5)) {
    const layout = rng.pick(LAYOUTS);
    layout.rows.forEach((row, y) => {
      for (let x = 0; x < Math.min(COLS, row.length); x++) {
        const c = row[x];
        if (c === '1') push(x, y, 'normal', 1);
        else if (c === '2') push(x, y, 'multi', 2);
        else if (c === '3') push(x, y, 'multi', 3);
        else if (c === 'A') push(x, y, 'armored', 3);
        else if (c === 'X') push(x, y, 'explosive', 1);
        else if (c === 'R') push(x, y, 'regen', 2);
      }
    });
    // Elite boards harden a few bricks; later acts add a row of armor.
    if (elite) for (const b of bricks) if (rng.chance(0.2)) { b.type = 'regen'; b.hp = b.maxHp = 2; }
    if (act >= 2) for (let x = 0; x < COLS; x += 3) push(x, 0, 'armored', 3);
    return { rows: layout.rows.length, cols: COLS, bricks };
  }
  // Procedural board.
  const rows = Math.min(8, 4 + act + (elite ? 1 : 0) + rng.int(0, 1));
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < COLS; x++) {
      const density = 0.92 - y * 0.04 - (elite ? 0 : 0.05);
      if (!rng.chance(density)) continue;
      const roll = rng.next();
      let type = 'normal'; let hp = 1;
      if (elite && roll < 0.18) { type = 'regen'; hp = 2; }
      else if (roll < 0.12 + act * 0.03) { type = 'armored'; hp = 3; }
      else if (roll < 0.24) { type = 'explosive'; hp = 1; }
      else if (roll < 0.45) { type = 'multi'; hp = rng.int(2, 3); }
      push(x, y, type, hp);
    }
  }
  return { rows, cols: COLS, bricks };
}

export function rollRelics(seed, count = 3) {
  const rng = makeRng(hashSeed(String(seed) + '|relics'));
  const shuffled = rng.shuffle(RELICS.map((r) => r.id));
  return shuffled.slice(0, Math.min(count, shuffled.length));
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function brickScore(type) {
  return { normal: 50, multi: 80, armored: 120, explosive: 100, regen: 110 }[type] || 50;
}

// ------------------------------------------------------------------- factory
export default function createGame() {
  let ctx = null, opt = null, canvas = null;
  let W = 960, H = 600;
  let particles = null, shake = null;
  let reducedMotion = false;
  let destroyed = false, pausedFlag = false, ended = false;
  let mouse = { x: 480, y: 300, clicked: false, active: false, down: false };
  let runRng = null;
  const tweens = [];

  // Per-game meta blob (options.save.games.breaker), defaulted in init.
  let blob = null;
  const S = {
    screen: 'title', prevScreen: 'title', mode: 'campaign',
    act: 1, layer: 0, endlessLevel: 1,
    score: 0, cells: 0, lives: 3, combo: 0, comboT: 0, bestCombo: 0,
    nodesCleared: 0, bricksBroken: 0, relicsTaken: 0, ballsLost: 0,
    runTime: 0, xpEarned: 0, shardsEarned: 0,
    map: [], currentNode: null, draft: [], draftFrom: null,
    shopStock: [], event: null, eventResult: '',
    relics: [], ballType: 'standard',
    paddle: { x: 480, w: 110, h: 14, y: 560, wideT: 0, laserT: 0, magnetT: 0, slowT: 0, stunT: 0, laserCd: 0 },
    balls: [], bricks: [], powerups: [], lasers: [], bullets: [], bolts: [],
    boss: null, boardRows: 0, boardCleared: false, boardT: 0,
    shieldUsed: false, slowmoT: 0, flashT: 0, flashColor: '#fff',
    sel: 0, mapSel: 0, msg: '', msgT: 0, warnT: 0,
    titleT: 0, ballSpeedBase: 420,
  };

  function sfx(name, o) { try { if (opt && opt.audio) opt.audio.sfx(name, o); } catch (e) {} }
  function toast(msg) { try { if (opt && opt.callbacks && opt.callbacks.onToast) opt.callbacks.onToast(msg); } catch (e) {} }
  function emit(evt, payload) { try { if (opt && opt.callbacks && opt.callbacks.onEvent) opt.callbacks.onEvent(evt, payload); } catch (e) {} }
  function saveBlob() { if (blob) { blob.best = Math.max(blob.best || 0, S.score); } }

  function mods() {
    const has = (id) => S.relics.includes(id);
    const m = {
      paddleW: 1, ballSpeed: 1, scoreMult: 1, cellMult: 1, dmg: 1,
      magnet: has('magnet'), laser: has('laser'), piercing: has('piercing'),
      shield: has('shield'), cellmagnet: has('cellmagnet'), lucky: has('lucky'),
      ghost: has('ghost'), thorns: has('thorns'), laststand: has('laststand'),
      multiball: has('multiball'), slowball: has('slowball'),
    };
    if (has('wide')) m.paddleW *= 1.3;
    if (has('slowball') || S.paddle.slowT > 0) m.ballSpeed *= 0.85;
    if (has('heavy')) { m.dmg += 1; m.ballSpeed *= 0.9; }
    if (has('overcharge')) m.dmg += 1;
    if (has('mirror')) m.scoreMult *= 1.25;
    if (has('doublescore')) m.scoreMult *= 2;
    if (has('combosurge')) m.scoreMult *= 1 + Math.min(1, S.combo * 0.05);
    if (has('bounty')) m.cellMult *= 1; // handled as +1 cell per brick
    if (m.laststand && S.lives <= 1) { m.paddleW *= 1.25; m.ballSpeed *= 1.1; }
    const diff = opt && opt.difficulty ? opt.difficulty : 'normal';
    if (diff === 'easy') m.ballSpeed *= 0.85;
    if (diff === 'hard') m.ballSpeed *= 1.12;
    return m;
  }

  function paddleWidth() {
    let w = 110 * mods().paddleW;
    if (S.paddle.wideT > 0) w *= 1.4;
    return clamp(w, 60, W * 0.45);
  }

  // ------------------------------------------------------------ map / boards
  function genMap(act) {
    const rng = runRng;
    const layers = 4; // 4 choice layers, then boss
    const map = [];
    for (let l = 0; l < layers; l++) {
      const n = l === 0 ? 2 : rng.int(2, 3);
      const nodes = [];
      for (let i = 0; i < n; i++) {
        let type = 'fight';
        if (l > 0) {
          const r = rng.next();
          if (r < 0.18) type = 'elite';
          else if (r < 0.36) type = 'shop';
          else if (r < 0.54) type = 'event';
        }
        nodes.push({
          id: `a${act}-l${l}-n${i}`, layer: l, idx: i, type,
          x: W * (0.22 + (n === 1 ? 0.28 : i * (0.56 / (n - 1)))),
          y: 150 + l * 88, cleared: false, done: false,
        });
      }
      map.push(nodes);
    }
    map.push([{ id: `a${act}-boss`, layer: layers, idx: 0, type: 'boss',
      x: W / 2, y: 150 + layers * 88, cleared: false, done: false }]);
    return map;
  }

  function availableNodes() {
    if (S.layer >= S.map.length) return [];
    return S.map[S.layer];
  }

  function loadBoard(node) {
    const seedStr = String(opt.seed) + '-a' + S.act + '-l' + S.layer + '-' + (node ? node.id : 'endless' + S.endlessLevel);
    const board = node && node.type === 'boss'
      ? generateBoard(seedStr, S.act, 'boss')
      : node ? generateBoard(seedStr, S.act, node.type)
      : generateBoard(seedStr, S.act, 'fight');
    const top = 96, areaW = Math.min(W - 120, 760), areaH = 250;
    const bw = areaW / COLS, bh = Math.min(24, areaH / Math.max(1, board.rows));
    const ox = (W - areaW) / 2;
    S.bricks = board.bricks.map((b) => ({
      gx: b.x, gy: b.y, x: ox + b.x * bw + 2, y: top + b.y * bh + 2,
      w: bw - 4, h: bh - 4, hp: b.hp, maxHp: b.maxHp, type: b.type,
      armor: b.armor || 0, frozen: 0, regenT: 0, flash: 0, dead: false,
    }));
    S.boardRows = board.rows;
    S.powerups = []; S.lasers = []; S.bullets = []; S.bolts = [];
    S.shieldUsed = false; S.boardCleared = false; S.boardT = 0; S.combo = 0; S.comboT = 0;
    const m = mods();
    S.paddle.w = paddleWidth();
    S.paddle.x = W / 2; S.paddle.y = H - 44;
    S.balls = [];
    const nBalls = m.multiball ? 2 : 1;
    for (let i = 0; i < nBalls; i++) spawnBall(i === 1 ? -0.4 : 0.35);
    if (node && node.type === 'boss') startBoss();
    else S.boss = null;
    S.screen = 'play';
    try { opt.audio.music.start('breaker'); opt.audio.music.setIntensity(0.4 + S.act * 0.15); } catch (e) {}
  }

  function spawnBall(angleOff = 0.3) {
    const m = mods();
    const speed = S.ballSpeedBase * m.ballSpeed * (1 + (S.act - 1) * 0.06 + (S.mode === 'endless' ? (S.endlessLevel - 1) * 0.03 : 0));
    const a = -Math.PI / 2 + angleOff;
    S.balls.push({
      x: S.paddle.x, y: S.paddle.y - 14, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      r: 8, speed, stuck: true, trail: [], pierceCd: 0, ghostCd: 0,
    });
  }

  function startBoss() {
    const def = BOSSES[S.act - 1];
    S.boss = {
      def, name: def.name, hp: def.hp, maxHp: def.hp, phase: 1,
      x: W / 2, y: 130, w: 220, h: 34, vx: 90 + S.act * 30,
      spawnT: 4, attackT: 3, bulletT: 2, flash: 0, rot: 0,
    };
    S.warnT = 2.2;
    sfx('bossWarn');
    try { opt.audio.music.crossfade('boss'); opt.audio.music.setIntensity(0.9); } catch (e) {}
    toast('BOSS — ' + def.name);
  }

  function bossPhaseCheck() {
    if (!S.boss) return;
    const frac = S.boss.hp / S.boss.maxHp;
    const phase = frac > 0.66 ? 1 : frac > 0.33 ? 2 : 3;
    if (phase !== S.boss.phase) {
      S.boss.phase = phase;
      S.boss.vx *= 1.35;
      sfx('bossWarn');
      particles.burst(S.boss.x, S.boss.y, { count: 30, color: ['#f87171', '#fbbf24', '#fff'], speed: 220 });
      shake.add(0.5);
      particles.text(W / 2, H / 2 - 40, S.boss.name + ' — PHASE ' + phase, { color: '#f87171', size: 26 });
    }
  }

  // ------------------------------------------------------------- relics/shop
  function applyRelic(id) {
    const r = relicById(id);
    if (!r) return;
    if (S.relics.includes(id) && !['extralife'].includes(id)) return;
    if (id === 'extralife') { S.lives += 1; }
    else S.relics.push(id);
    if (id === 'unlockFire') unlockBall('fire');
    if (id === 'unlockIce') unlockBall('ice');
    if (id === 'unlockChain') unlockBall('chain');
    if (id === 'unlockSplit') unlockBall('split');
    S.relicsTaken += 1;
    sfx('powerup');
    toast('Relic: ' + r.name);
  }
  function unlockBall(t) {
    if (!blob.unlockedBalls.includes(t)) blob.unlockedBalls.push(t);
    if (!S.relics.includes('unlock' + t[0].toUpperCase() + t.slice(1))) { /* meta only */ }
  }
  function offerDraft(from) {
    const seedStr = String(opt.seed) + '-draft-' + S.act + '-' + S.layer + '-' + S.nodesCleared;
    S.draft = rollRelics(seedStr, 3).filter((id) => !S.relics.includes(id) || id === 'extralife');
    while (S.draft.length < 3) {
      const extra = RELIC_IDS.find((id) => !S.draft.includes(id) && !S.relics.includes(id));
      if (!extra) break;
      S.draft.push(extra);
    }
    S.draftFrom = from;
    S.screen = 'relic';
    S.sel = 0;
    sfx('levelup');
  }
  function genShop() {
    const rng = makeRng(hashSeed(String(opt.seed) + '|shop|' + S.act + '|' + S.layer));
    const ids = rng.shuffle(RELIC_IDS).slice(0, 3);
    S.shopStock = ids.map((id) => {
      const r = relicById(id);
      const price = r.rarity === 'common' ? 20 : r.rarity === 'rare' ? 35 : r.rarity === 'epic' ? 55 : 80;
      return { kind: 'relic', id, name: r.name, desc: r.desc, rarity: r.rarity, price, sold: false };
    });
    S.shopStock.push({ kind: 'life', id: 'life', name: 'Extra Life', desc: '+1 life for the rest of the run.', rarity: 'rare', price: 40, sold: false });
    S.shopStock.push({ kind: 'ball', id: 'ball-fire', name: 'Fire Ball', desc: 'Unlock the fire ball type.', rarity: 'epic', price: 50, sold: false });
    S.screen = 'shop';
    S.sel = 0;
  }
  function genEvent() {
    const rng = makeRng(hashSeed(String(opt.seed) + '|event|' + S.act + '|' + S.layer));
    S.event = rng.pick(EVENTS);
    S.eventResult = '';
    S.screen = 'event';
    S.sel = 0;
  }
  function resolveEvent(choice) {
    const rng = makeRng(hashSeed(String(opt.seed) + '|event-res|' + S.act + '|' + S.layer + '|' + choice));
    const ev = S.event;
    let msg = '';
    const gainCells = (n) => { S.cells = Math.max(0, S.cells + n); };
    if (ev.id === 'cache') {
      if (choice === 'a') { gainCells(30); if (rng.chance(0.25)) { S.lives -= 1; msg = 'The cache shocked you! +30 cells, -1 life.'; } else msg = '+30 cells!'; }
      else { gainCells(10); msg = '+10 cells. Safe.'; }
    } else if (ev.id === 'trader') {
      if (choice === 'a') {
        if (S.cells >= 25) { gainCells(-25); const id = rng.pick(RELIC_IDS.filter((x) => !S.relics.includes(x))); applyRelic(id); msg = 'The trader hands you a relic.'; }
        else msg = 'Not enough cells — the trader shrugs.';
      } else if (S.cells >= 10) { gainCells(-10); if (rng.chance(0.5)) { gainCells(60); msg = 'Gamble paid off! +50 cells net.'; } else msg = 'Gamble lost. -10 cells.'; }
      else msg = 'Not enough cells to gamble.';
    } else if (ev.id === 'shrine') {
      if (choice === 'a') { if (S.cells >= 20) { gainCells(-20); S.lives += 1; msg = 'The shrine grants +1 life.'; } else msg = 'Not enough cells to offer.'; }
      else { gainCells(25); msg = '+25 cells.'; }
    } else if (ev.id === 'storm') {
      if (choice === 'a') { if (rng.chance(0.5)) { const id = rng.pick(RELIC_IDS.filter((x) => !S.relics.includes(x))); applyRelic(id); msg = 'The storm charges you with a relic!'; } else { S.lives -= 1; msg = 'The storm fries you. -1 life.'; } }
      else msg = 'You shelter. Nothing happens.';
    } else if (ev.id === 'mirror') {
      if (choice === 'a') { if (S.cells >= 15) { gainCells(-15); S.lives += 1; S.score += 100; msg = '+1 life, +100 score.'; } else msg = 'Not enough cells.'; }
      else { gainCells(5); msg = '+5 cells.'; }
    } else if (ev.id === 'vault') {
      if (choice === 'a') { gainCells(50); if (rng.chance(0.3)) { S.lives -= 1; msg = '+50 cells, but the vault bites: -1 life.'; } else msg = '+50 cells! Clean getaway.'; }
      else { gainCells(20); msg = '+20 cells.'; }
    }
    S.eventResult = msg;
    sfx(msg.includes('-1 life') ? 'hurt' : 'coin');
    if (S.lives <= 0) { endRun(false); return; }
    S.screen = 'eventDone';
  }

  // ------------------------------------------------------------ run control
  function startCampaign() {
    const diff = opt.difficulty || 'normal';
    S.mode = 'campaign'; S.act = 1; S.layer = 0; S.endlessLevel = 1;
    S.score = 0; S.cells = 10; S.lives = (diff === 'easy' ? 4 : diff === 'hard' ? 2 : 3) + (blob.extraLives || 0);
    S.combo = 0; S.nodesCleared = 0; S.bricksBroken = 0; S.relicsTaken = 0; S.ballsLost = 0;
    S.runTime = 0; ended = false;
    S.relics = (blob.startingRelics || []).slice();
    S.ballType = blob.unlockedBalls && blob.unlockedBalls.includes('fire') ? 'standard' : 'standard';
    S.map = genMap(1);
    S.screen = 'map'; S.sel = 0; S.mapSel = 0;
    try { opt.audio.music.start('breaker'); opt.audio.music.setIntensity(0.4); } catch (e) {}
    sfx('go');
  }
  function startEndless() {
    S.mode = 'endless'; S.act = 1; S.layer = 0; S.endlessLevel = 1;
    const diff = opt.difficulty || 'normal';
    S.score = 0; S.cells = 0; S.lives = (diff === 'easy' ? 4 : 3) + (blob.extraLives || 0);
    S.combo = 0; S.nodesCleared = 0; S.bricksBroken = 0; S.relicsTaken = 0; S.ballsLost = 0;
    S.runTime = 0; ended = false;
    S.relics = (blob.startingRelics || []).slice();
    S.ballType = 'standard';
    loadBoard(null);
    sfx('go');
  }
  function enterNode(node) {
    if (!node || node.done) return;
    S.currentNode = node;
    if (node.type === 'shop') { genShop(); return; }
    if (node.type === 'event') { genEvent(); return; }
    loadBoard(node);
  }
  function completeNode() {
    const node = S.currentNode;
    if (node) { node.done = true; node.cleared = true; }
    S.nodesCleared += 1;
    const bonus = node && node.type === 'elite' ? 40 : node && node.type === 'boss' ? 100 : 20;
    S.cells += bonus;
    S.score += bonus * 10;
    if (S.mode === 'endless') {
      S.endlessLevel += 1;
      S.score += 500;
      loadBoard(null);
      return;
    }
    if (node && node.type === 'boss') {
      // Act cleared.
      S.act += 1;
      saveBlob();
      if (S.act > 3) { endRun(true); return; }
      S.screen = 'actclear';
      sfx('victory');
      try { opt.audio.music.start('breaker'); } catch (e) {}
      return;
    }
    S.layer += 1;
    if (S.layer >= S.map.length - 1) { /* boss layer reached; map shows boss */ }
    offerDraft(node ? node.type : 'fight');
  }
  function afterDraft() {
    S.screen = 'map';
    S.mapSel = 0;
    if (S.layer >= S.map.length) { S.layer = S.map.length - 1; }
  }
  function endRun(won) {
    if (ended) return;
    ended = true;
    saveBlob();
    blob.runs = (blob.runs || 0) + 1;
    if (won) blob.wins = (blob.wins || 0) + 1;
    if (won && S.mode === 'campaign') blob.endlessUnlocked = true;
    if (S.mode === 'campaign' && S.act > 3) blob.endlessUnlocked = true;
    const isBest = S.score > (blob.best || 0);
    if (isBest) blob.best = S.score;
    if (S.score > (blob.bestAct || 0)) blob.bestAct = S.act;
    S.xpEarned = Math.floor(S.score / 50) + S.nodesCleared * 20 + (won ? 200 : 0);
    S.shardsEarned = Math.floor(S.score / 400) + S.nodesCleared * 5 + (won ? 50 : 0);
    // Awards + run recording are owned by the shell (gamepage endRun),
    // which reads getRunSummary() — the game must not award/record itself
    // or XP/Shards/runs get counted twice.
    try {
      if (won && opt.callbacks.onVictory) opt.callbacks.onVictory(getRunSummary());
      if (!won && opt.callbacks.onGameOver) opt.callbacks.onGameOver(getRunSummary());
    } catch (e) {}
    S.screen = won ? 'victory' : 'gameover';
    sfx(won ? 'victory' : 'defeat');
    if (isBest) sfx('highscore');
    try { opt.audio.music.stop(); } catch (e) {}
  }

  // ------------------------------------------------------------- board logic
  function damageBrick(b, dmg, ball, hx, hy) {
    if (!b || b.dead) return;
    const isFire = S.ballType === 'fire';
    if (b.type === 'armored' && b.armor > 0 && !isFire) {
      b.armor -= 1; b.flash = 0.2; sfx('hit');
      particles.text(b.x + b.w / 2, b.y + b.h / 2, 'ARMOR ' + b.armor, { color: '#94a3b8', size: 11 });
      if (b.armor <= 0) { b.type = 'multi'; }
      return;
    }
    b.hp -= dmg; b.flash = 0.25;
    if (b.hp > 0) { sfx('hit'); particles.burst(hx, hy, { count: 4, color: BRICK_COLORS[b.type] || '#fff', speed: 80 }); return; }
    breakBrick(b, hx, hy);
  }
  function breakBrick(b, hx, hy) {
    if (b.dead) return;
    b.dead = true;
    S.bricksBroken += 1;
    S.combo += 1; S.comboT = mods().combosurge ? 3.5 : 2.5; S.bestCombo = Math.max(S.bestCombo, S.combo);
    const m = mods();
    const pts = Math.round(brickScore(b.type) * m.scoreMult * (1 + Math.min(2, S.combo * 0.05)));
    S.score += pts;
    const cells = (1 + (S.relics.includes('bounty') ? 1 : 0)) * (S.currentNode && S.currentNode.type === 'elite' ? 2 : 1);
    S.cells += cells;
    particles.burst(hx, hy, { count: 14, color: [BRICK_COLORS[b.type] || '#fff', '#ffffff'], speed: 160, shape: 'rect' });
    particles.text(hx, hy, '+' + pts, { color: '#fbbf24', size: 14 });
    if (S.combo >= 5) particles.text(hx, hy - 18, 'COMBO x' + S.combo, { color: '#f472b6', size: 13 });
    sfx('hit');
    if (b.type === 'explosive') {
      shake.add(0.35); sfx('explode');
      particles.burst(hx, hy, { count: 22, color: ['#f472b6', '#fb923c', '#fff'], speed: 240 });
      for (const n of S.bricks) {
        if (!n.dead && Math.abs(n.gx - b.gx) <= 1 && Math.abs(n.gy - b.gy) <= 1) damageBrick(n, 1, null, n.x + n.w / 2, n.y + n.h / 2);
      }
    }
    if (S.ballType === 'chain') {
      // Arc to up to 2 nearest live bricks.
      const near = S.bricks.filter((n) => !n.dead && n !== b)
        .sort((p, q) => (Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))).slice(0, 2);
      for (const n of near) {
        particles.burst(n.x + n.w / 2, n.y + n.h / 2, { count: 8, color: '#facc15', speed: 140, shape: 'spark' });
        damageBrick(n, 1, null, n.x + n.w / 2, n.y + n.h / 2);
      }
    }
    // Power-up capsule drop (seeded via run rng).
    if (runRng.chance(b.type === 'explosive' ? 0.22 : 0.09)) {
      const kinds = ['laser', 'magnet', 'wide', 'multiball', 'slow'];
      S.powerups.push({ x: hx, y: hy, vy: 90, kind: runRng.pick(kinds), w: 26, h: 14 });
    }
    if (S.bricks.every((x) => x.dead) && !S.boss) {
      S.boardCleared = true;
      S.score += 250; sfx('levelup');
      particles.text(W / 2, H / 2, 'BOARD CLEAR +250', { color: '#a3e635', size: 22 });
    }
  }

  function loseBall(ball) {
    S.balls = S.balls.filter((x) => x !== ball);
    S.ballsLost += 1; S.combo = 0;
    const m = mods();
    if (m.lucky && runRng.chance(0.1)) {
      spawnBall(0.3); particles.text(W / 2, H - 120, 'LUCKY BOUNCE!', { color: '#a3e635', size: 18 }); sfx('powerup'); return;
    }
    if (S.balls.length > 0) return;
    if (m.shield && !S.shieldUsed) {
      S.shieldUsed = true; spawnBall(0.3);
      particles.text(W / 2, H - 120, 'SHIELD WALL SAVED YOU', { color: '#22d3ee', size: 18 }); sfx('powerup'); return;
    }
    if (m.thorns) {
      const live = S.bricks.filter((b) => !b.dead);
      for (let i = 0; i < Math.min(3, live.length); i++) {
        const b = live[runRng.int(0, live.length - 1)];
        damageBrick(b, 1, null, b.x + b.w / 2, b.y + b.h / 2);
      }
    }
    S.lives -= 1;
    sfx('hurt'); shake.add(0.5);
    if (m && S.relics.includes('timewarp')) S.slowmoT = 1.2;
    if (S.lives <= 0) { endRun(false); return; }
    spawnBall(0.3);
    particles.text(W / 2, H - 120, 'LIVES: ' + S.lives, { color: '#f87171', size: 18 });
  }

  function fireLasers() {
    if (S.paddle.laserCd > 0) return;
    if (!(mods().laser || S.paddle.laserT > 0)) return;
    S.paddle.laserCd = 0.35;
    const w = paddleWidth();
    S.lasers.push({ x: S.paddle.x - w / 3, y: S.paddle.y - 10, vy: -520 });
    S.lasers.push({ x: S.paddle.x + w / 3, y: S.paddle.y - 10, vy: -520 });
    sfx('shoot');
  }

  // -------------------------------------------------------------------- init
  function onMouseMove(e) {
    const r = canvas.getBoundingClientRect();
    mouse.x = ((e.clientX - r.left) / Math.max(1, r.width)) * W;
    mouse.y = ((e.clientY - r.top) / Math.max(1, r.height)) * H;
    mouse.active = true;
  }
  function onMouseDown(e) {
    onMouseMove(e);
    mouse.clicked = true; mouse.down = true;
    if (S.screen === 'play') {
      for (const b of S.balls) if (b.stuck) { b.stuck = false; sfx('go'); }
    }
  }
  function onMouseUp() { mouse.down = false; }
  function onTouchStart(e) {
    if (!e.changedTouches || !e.changedTouches[0]) return;
    const t = e.changedTouches[0];
    const r = canvas.getBoundingClientRect();
    mouse.x = ((t.clientX - r.left) / Math.max(1, r.width)) * W;
    mouse.y = ((t.clientY - r.top) / Math.max(1, r.height)) * H;
    mouse.active = true; mouse.clicked = true;
    if (S.screen === 'play') for (const b of S.balls) if (b.stuck) { b.stuck = false; sfx('go'); }
  }

  function init(c, options) {
    ctx = c; opt = options || {};
    canvas = opt.canvas || null;
    W = opt.width || 960; H = opt.height || 600;
    const save = opt.save || {};
    blob = (save.games && save.games.breaker) || {};
    if (!save.games) save.games = {};
    save.games.breaker = blob;
    blob.best = blob.best || 0; blob.bestAct = blob.bestAct || 0;
    blob.unlockedBalls = blob.unlockedBalls || ['standard'];
    blob.startingRelics = blob.startingRelics || [];
    blob.extraLives = blob.extraLives || 0;
    blob.endlessUnlocked = !!blob.endlessUnlocked;
    blob.runs = blob.runs || 0; blob.wins = blob.wins || 0;
    reducedMotion = !!(save.settings && save.settings.reducedMotion);
    particles = createParticles(ctx, { reducedMotion });
    shake = createShake({ enabled: !reducedMotion });
    runRng = opt.rng || makeRng(opt.seed != null ? opt.seed : hashSeed('breaker-' + Date.now()));
    S.ballType = blob.unlockedBalls.includes('standard') ? 'standard' : blob.unlockedBalls[0];
    S.paddle.y = H - 44; S.paddle.x = W / 2;
    S.screen = 'title'; S.titleT = 0;
    if (canvas) {
      canvas.addEventListener('mousemove', onMouseMove);
      canvas.addEventListener('mousedown', onMouseDown);
      canvas.addEventListener('mouseup', onMouseUp);
      canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    }
    try { opt.audio.music.start('breaker'); opt.audio.music.setIntensity(0.3); } catch (e) {}
  }

  function getRunSummary() {
    return {
      score: S.score, best: Math.max(blob ? blob.best || 0 : 0, S.score),
      xpEarned: S.xpEarned, shardsEarned: S.shardsEarned,
      stats: { act: S.act, nodesCleared: S.nodesCleared, bricksBroken: S.bricksBroken, relicsTaken: S.relicsTaken, lives: S.lives, bestCombo: S.bestCombo },
      seed: opt ? opt.seed : undefined, durationSec: Math.round(S.runTime),
    };
  }

  // ------------------------------------------------------------- buttons/UI
  function button(x, y, w, h, label, action, opts = {}) {
    return { x, y, w, h, label, action, disabled: !!opts.disabled, sub: opts.sub || '' };
  }
  // Pure layout helper (no game logic): button rects for the current screen.
  function getButtons() {
    const cx = W / 2;
    switch (S.screen) {
      case 'title': return [
        button(cx - 150, 300, 300, 48, 'CAMPAIGN', 'campaign'),
        button(cx - 150, 358, 300, 48, blob.endlessUnlocked ? 'ENDLESS MODE' : 'ENDLESS — BEAT ACT 3', 'endless', { disabled: !blob.endlessUnlocked }),
        button(cx - 150, 416, 300, 48, 'HOW TO PLAY', 'howto'),
        button(cx - 150, 474, 300, 40, 'BALL: ' + BALL_TYPES[S.ballType].name.toUpperCase() + '  (click to cycle)', 'cycleBall', { sub: 'Unlock more balls with relics' }),
      ];
      case 'howto': return [button(cx - 110, 500, 220, 46, 'BACK', 'backTitle')];
      case 'map': {
        const bs = availableNodes().map((n) => button(n.x - 34, n.y - 24, 68, 48, n.type.toUpperCase(), 'node:' + n.id));
        bs.push(button(16, 16, 90, 34, 'PAUSE', 'pause'));
        return bs;
      }
      case 'shop': return S.shopStock.map((it, i) => button(cx - 260, 170 + i * 62, 520, 52,
        (it.sold ? 'SOLD — ' : '') + it.name + '  •  ' + it.price + ' cells', 'buy:' + i, { disabled: it.sold || S.cells < it.price, sub: it.desc }))
        .concat([button(cx - 110, 520, 220, 46, 'LEAVE SHOP', 'leaveShop')]);
      case 'event': return [
        button(cx - 260, 330, 520, 52, 'A — ' + S.event.a.label, 'eventA', { sub: S.event.a.desc }),
        button(cx - 260, 392, 520, 52, 'B — ' + S.event.b.label, 'eventB', { sub: S.event.b.desc }),
      ];
      case 'eventDone': return [button(cx - 110, 430, 220, 46, 'CONTINUE', 'eventContinue')];
      case 'relic': return S.draft.map((id, i) => {
        const r = relicById(id);
        return button(cx - 260, 220 + i * 70, 520, 60, r.name + '  [' + r.rarity.toUpperCase() + ']', 'relic:' + id, { sub: r.desc });
      }).concat([button(cx - 110, 460, 220, 42, 'SKIP', 'relicSkip')]);
      case 'actclear': return [button(cx - 130, 380, 260, 50, 'ENTER ACT ' + S.act, 'nextAct')];
      case 'gameover': return [
        button(cx - 150, 400, 300, 48, 'RETRY RUN', 'retry'),
        button(cx - 150, 458, 300, 48, 'TITLE SCREEN', 'backTitle')];
      case 'victory': return [
        button(cx - 150, 400, 300, 48, 'PLAY AGAIN', 'retry'),
        button(cx - 150, 458, 300, 48, 'TITLE SCREEN', 'backTitle')];
      case 'paused': return [
        button(cx - 130, 260, 260, 48, 'RESUME', 'resume'),
        button(cx - 130, 318, 260, 48, 'RESTART RUN', 'retry'),
        button(cx - 130, 376, 260, 48, 'QUIT TO TITLE', 'backTitle')];
      default: return [button(W - 106, 16, 90, 34, 'PAUSE', 'pause')];
    }
  }
  function doAction(action) {
    if (!action) return;
    sfx('uiClick');
    if (action === 'campaign') { startCampaign(); return; }
    if (action === 'endless') { if (blob.endlessUnlocked) startEndless(); else sfx('error'); return; }
    if (action === 'howto') { S.prevScreen = 'title'; S.screen = 'howto'; return; }
    if (action === 'backTitle') { S.screen = 'title'; try { opt.audio.music.start('breaker'); } catch (e) {} return; }
    if (action === 'cycleBall') {
      const avail = Object.keys(BALL_TYPES).filter((t) => blob.unlockedBalls.includes(t));
      const i = avail.indexOf(S.ballType);
      S.ballType = avail[(i + 1) % avail.length] || 'standard';
      return;
    }
    if (action === 'pause') { pauseGame(); return; }
    if (action === 'resume') { resumeGame(); return; }
    if (action === 'retry') { if (S.mode === 'endless') startEndless(); else startCampaign(); return; }
    if (action.startsWith('node:')) {
      const id = action.slice(5);
      const node = availableNodes().find((n) => n.id === id);
      if (node) enterNode(node);
      return;
    }
    if (action.startsWith('buy:')) {
      const it = S.shopStock[Number(action.slice(4))];
      if (!it || it.sold || S.cells < it.price) { sfx('error'); return; }
      S.cells -= it.price; it.sold = true; sfx('coin');
      if (it.kind === 'relic') applyRelic(it.id);
      else if (it.kind === 'life') { S.lives += 1; toast('+1 life'); }
      else if (it.kind === 'ball') { unlockBall('fire'); toast('Fire ball unlocked'); }
      return;
    }
    if (action === 'leaveShop') {
      if (S.currentNode) { S.currentNode.done = true; S.currentNode.cleared = true; S.nodesCleared += 1; }
      S.layer += 1; S.screen = 'map'; S.mapSel = 0; return;
    }
    if (action === 'eventA') { resolveEvent('a'); return; }
    if (action === 'eventB') { resolveEvent('b'); return; }
    if (action === 'eventContinue') {
      if (S.currentNode) { S.currentNode.done = true; S.currentNode.cleared = true; S.nodesCleared += 1; }
      S.layer += 1; S.screen = 'map'; S.mapSel = 0; return;
    }
    if (action.startsWith('relic:')) { applyRelic(action.slice(6)); afterDraft(); return; }
    if (action === 'relicSkip') { afterDraft(); return; }
    if (action === 'nextAct') {
      S.map = genMap(S.act); S.layer = 0; S.screen = 'map'; S.mapSel = 0;
      try { opt.audio.music.start('breaker'); } catch (e) {}
      return;
    }
  }
  function pauseGame() {
    if (S.screen === 'paused') return;
    S.prevScreen = S.screen; S.screen = 'paused'; pausedFlag = true;
    try { opt.audio.duckMusic(0.3); if (opt.callbacks.onPause) opt.callbacks.onPause(true); } catch (e) {}
  }
  function resumeGame() {
    S.screen = S.prevScreen === 'paused' ? 'play' : S.prevScreen;
    pausedFlag = false;
    try { opt.audio.duckMusic(1); if (opt.callbacks.onPause) opt.callbacks.onPause(false); } catch (e) {}
  }

  function handleMenuInput() {
    const inp = opt.input;
    const btns = getButtons().filter((b) => !b.disabled);
    if (inp) {
      if (inp.pressed('ArrowDown') || inp.pressed('KeyS')) S.sel = (S.sel + 1) % Math.max(1, btns.length);
      if (inp.pressed('ArrowUp') || inp.pressed('KeyW')) S.sel = (S.sel - 1 + Math.max(1, btns.length)) % Math.max(1, btns.length);
      if (inp.pressed('Enter') || inp.actionPressed('confirm') || inp.padPressed(0)) {
        const b = btns[S.sel] || btns[0];
        if (b) doAction(b.action);
        return;
      }
      if (inp.pressed('Escape') || inp.actionPressed('pause') || inp.padPressed(9)) {
        if (S.screen === 'paused') resumeGame();
        else if (S.screen === 'play' || S.screen === 'map') pauseGame();
        else if (S.screen === 'howto') S.screen = 'title';
        return;
      }
      if (S.screen === 'map') {
        const nodes = availableNodes();
        if (inp.pressed('ArrowLeft') || inp.pressed('ArrowRight')) {
          S.mapSel = (S.mapSel + (inp.pressed('ArrowRight') ? 1 : -1) + nodes.length) % Math.max(1, nodes.length);
        }
      }
    }
    if (mouse.clicked) {
      mouse.clicked = false;
      const all = getButtons();
      for (const b of all) {
        if (!b.disabled && mouse.x >= b.x && mouse.x <= b.x + b.w && mouse.y >= b.y && mouse.y <= b.y + b.h) {
          // Map node buttons: select then enter on second click is too fiddly; enter directly.
          doAction(b.action); return;
        }
      }
      // Map screen: clicking a node circle also works via its button rect.
    }
  }

  // --------------------------------------------------------------- play tick
  function updatePlay(dt) {
    S.boardT += dt;
    if (S.slowmoT > 0) { S.slowmoT -= dt; dt *= 0.45; }
    if (S.warnT > 0) S.warnT -= dt;
    if (S.msgT > 0) S.msgT -= dt;
    if (S.comboT > 0) { S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; }
    const p = S.paddle;
    if (p.wideT > 0) p.wideT -= dt;
    if (p.laserT > 0) p.laserT -= dt;
    if (p.magnetT > 0) p.magnetT -= dt;
    if (p.slowT > 0) p.slowT -= dt;
    if (p.stunT > 0) p.stunT -= dt;
    if (p.laserCd > 0) p.laserCd -= dt;
    p.w = paddleWidth();

    const inp = opt.input;
    // Paddle movement: mouse (when recently moved) else keys / stick / gamepad.
    if (mouse.active && S.boardT > 0.1) {
      const target = clamp(mouse.x, p.w / 2 + 8, W - p.w / 2 - 8);
      p.x += (target - p.x) * Math.min(1, dt * 18);
    }
    if (inp) {
      const ax = inp.axisX();
      if (Math.abs(ax) > 0.05) { p.x += ax * 620 * dt; mouse.active = false; }
      if (inp.actionPressed('action1') || inp.pressed('Space') || inp.padPressed(0)) {
        for (const b of S.balls) if (b.stuck) { b.stuck = false; sfx('go'); }
        fireLasers();
      }
      if (inp.pressed('Digit1')) S.ballType = 'standard';
      if (inp.pressed('Digit2') && blob.unlockedBalls.includes('fire')) S.ballType = 'fire';
      if (inp.pressed('Digit3') && blob.unlockedBalls.includes('ice')) S.ballType = 'ice';
      if (inp.pressed('Digit4') && blob.unlockedBalls.includes('chain')) S.ballType = 'chain';
      if (inp.pressed('Digit5') && blob.unlockedBalls.includes('split')) S.ballType = 'split';
      if (inp.pressed('Escape') || inp.actionPressed('pause') || inp.padPressed(9)) pauseGame();
    }
    p.x = clamp(p.x, p.w / 2 + 8, W - p.w / 2 - 8);

    // Boss update.
    if (S.boss) updateBoss(dt);
    // Lasers.
    for (let i = S.lasers.length - 1; i >= 0; i--) {
      const L = S.lasers[i];
      L.y += L.vy * dt;
      if (L.y < 60) { S.lasers.splice(i, 1); continue; }
      let hitAny = false;
      for (const b of S.bricks) {
        if (!b.dead && L.x >= b.x && L.x <= b.x + b.w && L.y >= b.y && L.y <= b.y + b.h) {
          damageBrick(b, 1, null, L.x, L.y); hitAny = true; break;
        }
      }
      if (!hitAny && S.boss && L.x >= S.boss.x - S.boss.w / 2 && L.x <= S.boss.x + S.boss.w / 2 && L.y >= S.boss.y - S.boss.h / 2 && L.y <= S.boss.y + S.boss.h / 2) {
        damageBoss(1, L.x, L.y); hitAny = true;
      }
      if (hitAny) S.lasers.splice(i, 1);
    }
    // Falling power-up capsules.
    for (let i = S.powerups.length - 1; i >= 0; i--) {
      const pu = S.powerups[i];
      pu.vy += (mods().cellmagnet ? 40 : 0) * dt;
      pu.y += pu.vy * dt;
      if (mods().cellmagnet) pu.x += clamp(p.x - pu.x, -1, 1) * 140 * dt;
      if (pu.y > H + 20) { S.powerups.splice(i, 1); continue; }
      if (pu.y + pu.h / 2 >= p.y - p.h / 2 && pu.y <= p.y + p.h / 2 && Math.abs(pu.x - p.x) <= p.w / 2 + pu.w / 2) {
        applyPowerup(pu.kind); S.powerups.splice(i, 1);
      }
    }
    // Boss bullets / lightning bolts.
    for (let i = S.bullets.length - 1; i >= 0; i--) {
      const b = S.bullets[i];
      b.y += b.vy * dt; b.x += (b.vx || 0) * dt;
      if (b.y > H + 20) { S.bullets.splice(i, 1); continue; }
      if (b.y >= p.y - p.h / 2 && b.y <= p.y + p.h / 2 && Math.abs(b.x - p.x) <= p.w / 2) {
        S.bullets.splice(i, 1); p.stunT = 0.9; sfx('hurt'); shake.add(0.3);
        particles.text(p.x, p.y - 30, 'STUNNED', { color: '#f87171', size: 14 });
      }
    }
    for (let i = S.bolts.length - 1; i >= 0; i--) {
      const b = S.bolts[i];
      b.t -= dt;
      if (b.t <= 0) {
        // Strike lands.
        if (Math.abs(b.x - p.x) <= p.w / 2 + 10) { p.stunT = 1.1; sfx('hurt'); shake.add(0.4); particles.text(p.x, p.y - 30, 'ZAPPED!', { color: '#facc15', size: 15 }); }
        particles.burst(b.x, p.y, { count: 16, color: '#facc15', speed: 200, shape: 'spark' });
        S.bolts.splice(i, 1);
      }
    }
    // Regenerating bricks.
    for (const b of S.bricks) {
      if (b.dead || b.type !== 'regen') continue;
      if (b.frozen > 0) { b.frozen -= dt; continue; }
      if (b.hp < b.maxHp) { b.regenT += dt; if (b.regenT > 4) { b.regenT = 0; b.hp += 1; b.flash = 0.3; } }
      if (b.flash > 0) b.flash -= dt;
    }
    // Balls.
    for (const ball of [...S.balls]) updateBall(ball, dt);
    if (S.screen !== 'play') return; // ball loss may have ended the run
    if (S.boss && S.boss.hp <= 0) {
      S.boss = null; S.bricks.forEach((b) => { b.dead = true; });
      S.score += 1000; sfx('explode'); shake.add(0.8);
      particles.burst(W / 2, 140, { count: 60, color: ['#f87171', '#fbbf24', '#a78bfa', '#fff'], speed: 320 });
      completeNode();
      return;
    }
    if (S.boardCleared && !S.boss) {
      // Small delay so the player sees the clear text, then advance.
      if (S.boardT > 0 && S.bricks.every((b) => b.dead)) {
        S.boardCleared = false;
        completeNode();
      }
    }
  }

  function updateBall(ball, dt) {
    const p = S.paddle;
    if (ball.stuck) {
      ball.x = p.x; ball.y = p.y - 16;
      ball.trail.push({ x: ball.x, y: ball.y }); if (ball.trail.length > 8) ball.trail.shift();
      return;
    }
    if (p.stunT > 0) { /* paddle frozen; ball keeps flying */ }
    ball.x += ball.vx * dt; ball.y += ball.vy * dt;
    ball.trail.push({ x: ball.x, y: ball.y }); if (ball.trail.length > 10) ball.trail.shift();
    // Speed ramp + cap.
    const sp = Math.hypot(ball.vx, ball.vy);
    const target = ball.speed * (1 + Math.min(0.35, S.boardT * 0.004));
    if (sp > 0.01) { ball.vx = (ball.vx / sp) * target; ball.vy = (ball.vy / sp) * target; }
    // Walls.
    if (ball.x - ball.r < 8) { ball.x = 8 + ball.r; ball.vx = Math.abs(ball.vx); sfx('hit'); }
    if (ball.x + ball.r > W - 8) { ball.x = W - 8 - ball.r; ball.vx = -Math.abs(ball.vx); sfx('hit'); }
    if (ball.y - ball.r < 64) { ball.y = 64 + ball.r; ball.vy = Math.abs(ball.vy); sfx('hit'); }
    // Paddle.
    if (ball.vy > 0 && ball.y + ball.r >= p.y - p.h / 2 && ball.y - ball.r <= p.y + p.h / 2 && Math.abs(ball.x - p.x) <= p.w / 2 + ball.r) {
      const rel = clamp((ball.x - p.x) / (p.w / 2), -1, 1);
      const ang = rel * (Math.PI / 3);
      const speed = Math.hypot(ball.vx, ball.vy);
      ball.vx = Math.sin(ang) * speed;
      ball.vy = -Math.abs(Math.cos(ang) * speed);
      ball.y = p.y - p.h / 2 - ball.r;
      sfx('hit');
      particles.burst(ball.x, ball.y, { count: 5, color: '#22d3ee', speed: 90 });
      if (mods().magnet || p.magnetT > 0) { ball.stuck = true; ball.vx = 0; ball.vy = 0; }
      return;
    }
    // Boss collision (treat as a wide brick).
    if (S.boss) {
      const bs = S.boss;
      if (ball.x + ball.r >= bs.x - bs.w / 2 && ball.x - ball.r <= bs.x + bs.w / 2 &&
          ball.y + ball.r >= bs.y - bs.h / 2 && ball.y - ball.r <= bs.y + bs.h / 2) {
        damageBoss(1 + (mods().dmg - 1), ball.x, ball.y);
        ball.vy = Math.abs(ball.vy) + 20; ball.y = bs.y + bs.h / 2 + ball.r;
        sfx('hit');
      }
    }
    // Bricks.
    for (const b of S.bricks) {
      if (b.dead) continue;
      if (ball.x + ball.r < b.x || ball.x - ball.r > b.x + b.w || ball.y + ball.r < b.y || ball.y - ball.r > b.y + b.h) continue;
      const dmg = mods().dmg + (S.ballType === 'fire' ? 1 : 0);
      const ghostPass = (mods().ghost && runRng.chance(0.25)) || (mods().piercing && ball.pierceCd <= 0);
      if (S.ballType === 'ice') b.frozen = 3;
      damageBrick(b, dmg, ball, ball.x, ball.y);
      if (S.ballType === 'split' && S.balls.length < 5 && runRng.chance(0.25)) {
        const nb = { ...ball, vx: -ball.vx * 0.9, vy: ball.vy, stuck: false, trail: [] };
        S.balls.push(nb);
        particles.text(ball.x, ball.y - 16, 'SPLIT!', { color: '#f472b6', size: 13 });
      }
      if (ghostPass) { ball.pierceCd = 0.4; }
      else {
        // Bounce off the shallowest penetration axis.
        const overlapL = (ball.x + ball.r) - b.x, overlapR = (b.x + b.w) - (ball.x - ball.r);
        const overlapT = (ball.y + ball.r) - b.y, overlapB = (b.y + b.h) - (ball.y - ball.r);
        const minX = Math.min(overlapL, overlapR), minY = Math.min(overlapT, overlapB);
        if (minX < minY) ball.vx = overlapL < overlapR ? -Math.abs(ball.vx) : Math.abs(ball.vx);
        else ball.vy = overlapT < overlapB ? -Math.abs(ball.vy) : Math.abs(ball.vy);
      }
      break; // one brick per step
    }
    if (ball.pierceCd > 0) ball.pierceCd -= dt;
    if (ball.y - ball.r > H + 20) loseBall(ball);
  }

  function damageBoss(dmg, x, y) {
    if (!S.boss) return;
    S.boss.hp -= dmg; S.boss.flash = 0.2;
    S.score += 25;
    particles.burst(x, y, { count: 8, color: S.boss.def.color, speed: 140 });
    sfx('hit');
    bossPhaseCheck();
    try { opt.audio.music.setIntensity(0.6 + (1 - S.boss.hp / S.boss.maxHp) * 0.4); } catch (e) {}
  }

  function updateBoss(dt) {
    const bs = S.boss;
    bs.x += bs.vx * dt;
    if (bs.x - bs.w / 2 < 20) { bs.x = 20 + bs.w / 2; bs.vx = Math.abs(bs.vx); }
    if (bs.x + bs.w / 2 > W - 20) { bs.x = W - 20 - bs.w / 2; bs.vx = -Math.abs(bs.vx); }
    if (bs.flash > 0) bs.flash -= dt;
    bs.rot += dt * (bs.phase >= 2 ? 1.6 : 0.8);
    const def = bs.def;
    // Warden: spawn a row of guard bricks.
    if (def.act === 1) {
      bs.spawnT -= dt;
      if (bs.spawnT <= 0) {
        bs.spawnT = bs.phase === 1 ? 7 : 5;
        const live = S.bricks.filter((b) => !b.dead).length;
        if (live < 14) {
          for (let i = 0; i < 4; i++) {
            const gx = runRng.int(0, COLS - 1);
            const top = 96, bw = Math.min(W - 120, 760) / COLS, ox = (W - Math.min(W - 120, 760)) / 2;
            S.bricks.push({ gx, gy: 2, x: ox + gx * bw + 2, y: top + 2 * 22 + 2, w: bw - 4, h: 20, hp: 1, maxHp: 1, type: 'normal', armor: 0, frozen: 0, regenT: 0, flash: 0, dead: false });
          }
          particles.text(bs.x, bs.y + 30, 'THE WARDEN SUMMONS BRICKS', { color: '#a78bfa', size: 13 });
        }
      }
    }
    // Stormcaller: telegraphed lightning at the paddle.
    if (def.act === 2) {
      bs.attackT -= dt;
      if (bs.attackT <= 0) {
        bs.attackT = bs.phase === 1 ? 4.5 : 3;
        S.bolts.push({ x: S.paddle.x + runRng.range(-60, 60), t: 0.9 });
        sfx('bossWarn');
      }
    }
    // Citadel Core: bullet patterns + minion bricks.
    if (def.act === 3) {
      bs.bulletT -= dt;
      if (bs.bulletT <= 0) {
        bs.bulletT = bs.phase === 3 ? 0.9 : 1.4;
        const n = bs.phase === 1 ? 2 : 3;
        for (let i = 0; i < n; i++) {
          S.bullets.push({ x: bs.x + (i - (n - 1) / 2) * 60, y: bs.y + 20, vy: 200 + bs.phase * 30, vx: (i - (n - 1) / 2) * 40 });
        }
        sfx('shoot');
      }
      bs.spawnT -= dt;
      if (bs.spawnT <= 0) {
        bs.spawnT = 8;
        const top = 96, bw = Math.min(W - 120, 760) / COLS, ox = (W - Math.min(W - 120, 760)) / 2;
        const gx = runRng.int(0, COLS - 1);
        S.bricks.push({ gx, gy: 1, x: ox + gx * bw + 2, y: top + 24, w: bw - 4, h: 20, hp: 2, maxHp: 2, type: 'regen', armor: 0, frozen: 0, regenT: 0, flash: 0, dead: false });
      }
    }
  }

  function applyPowerup(kind) {
    const p = S.paddle;
    sfx('powerup');
    if (kind === 'laser') { p.laserT = 12; particles.text(p.x, p.y - 30, 'LASER!', { color: '#f87171', size: 15 }); }
    else if (kind === 'magnet') { p.magnetT = 12; particles.text(p.x, p.y - 30, 'MAGNET!', { color: '#22d3ee', size: 15 }); }
    else if (kind === 'wide') { p.wideT = 15; particles.text(p.x, p.y - 30, 'WIDE!', { color: '#a3e635', size: 15 }); }
    else if (kind === 'slow') { p.slowT = 12; particles.text(p.x, p.y - 30, 'SLOW BALL!', { color: '#7dd3fc', size: 15 }); }
    else if (kind === 'multiball') {
      const cur = S.balls[0];
      if (cur) S.balls.push({ ...cur, vx: -cur.vx, vy: cur.vy, stuck: false, trail: [] });
      particles.text(p.x, p.y - 30, 'MULTI-BALL!', { color: '#f472b6', size: 15 });
    }
    S.cells += 2;
  }

  // ------------------------------------------------------------------- update
  function update(dt) {
    if (destroyed || pausedFlag) return;
    S.runTime += dt;
    S.titleT += dt;
    for (let i = tweens.length - 1; i >= 0; i--) { tweens[i].update(dt); if (tweens[i].done) tweens.splice(i, 1); }
    particles.update(dt);
    shake.update(dt);
    if (S.flashT > 0) S.flashT -= dt;
    if (S.screen === 'play') { updatePlay(dt); return; }
    if (S.screen === 'paused') return;
    handleMenuInput();
  }
  function pause() { if (S.screen === 'play' || S.screen === 'map') pauseGame(); else { pausedFlag = true; try { opt.audio.duckMusic(0.3); } catch (e) {} } }
  function resume() { pausedFlag = false; try { opt.audio.duckMusic(1); } catch (e) {} if (S.screen === 'paused') resumeGame(); }
  function destroy() {
    destroyed = true;
    if (canvas) {
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('touchstart', onTouchStart);
    }
    try { opt.audio.music.stop(); } catch (e) {}
    if (particles) particles.clear();
    tweens.length = 0;
  }

  // ------------------------------------------------------------------- render
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function text(str, x, y, size, color, align = 'center', font = null) {
    ctx.font = `900 ${size}px ${font || 'Arial Black, system-ui, sans-serif'}`;
    ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.strokeText(str, x, y); ctx.fillStyle = color; ctx.fillText(str, x, y);
  }
  function drawButton(b, selected) {
    ctx.save();
    ctx.globalAlpha = b.disabled ? 0.45 : 1;
    rr(b.x, b.y, b.w, b.h, 10);
    ctx.fillStyle = selected ? 'rgba(34,211,238,0.28)' : 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#22d3ee' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = selected ? 2.5 : 1.5; ctx.stroke();
    ctx.font = `900 ${b.h > 50 ? 16 : 14}px Arial Black, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 - (b.sub ? 7 : 0));
    if (b.sub) {
      ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = '#cbd5e1';
      ctx.fillText(b.sub, b.x + b.w / 2, b.y + b.h / 2 + 14);
    }
    ctx.restore();
  }
  function drawButtons() {
    const btns = getButtons();
    const active = btns.filter((b) => !b.disabled);
    btns.forEach((b) => drawButton(b, active[S.sel] === b));
  }
  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1026'); g.addColorStop(0.6, '#12082b'); g.addColorStop(1, '#0a0a18');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.globalAlpha = 0.12; ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.restore();
    // Neon side walls.
    ctx.fillStyle = 'rgba(34,211,238,0.5)'; ctx.fillRect(0, 56, 6, H - 56); ctx.fillRect(W - 6, 56, 6, H - 56);
    ctx.fillStyle = 'rgba(34,211,238,0.25)'; ctx.fillRect(0, 56, W, 2);
  }
  function drawHUD() {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, W, 56);
    ctx.font = '900 20px Arial Black, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff'; ctx.fillText('SCORE ' + S.score, 16, 20);
    ctx.fillStyle = '#fbbf24'; ctx.fillText('CELLS ' + S.cells, 16, 42);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText(S.mode === 'endless' ? 'ENDLESS Lv' + S.endlessLevel : 'ACT ' + S.act + '  •  NODE ' + (S.layer + 1) + '/' + S.map.length, W / 2, 20);
    ctx.fillStyle = '#f472b6';
    ctx.fillText('BALL: ' + BALL_TYPES[S.ballType].name.toUpperCase(), W / 2, 42);
    ctx.textAlign = 'right'; ctx.fillStyle = '#f87171';
    ctx.fillText('♥'.repeat(Math.max(0, S.lives)) + '  LIVES ' + S.lives, W - 16, 20);
    ctx.fillStyle = '#a3e635';
    ctx.fillText(S.combo > 1 ? 'COMBO x' + S.combo : '', W - 16, 42);
    // Owned relic chips.
    ctx.textAlign = 'left';
    S.relics.slice(0, 10).forEach((id, i) => {
      const r = relicById(id); if (!r) return;
      const x = 16 + i * 26, y = H - 26;
      ctx.fillStyle = RARITY_COLOR[r.rarity] || '#fff';
      ctx.beginPath(); ctx.arc(x + 10, y, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b1026'; ctx.font = '900 11px Arial Black, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(r.name[0], x + 10, y + 1);
    });
    ctx.restore();
    if (S.boss) {
      const bw = Math.min(520, W - 120), bx = (W - bw) / 2, by = 62;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; rr(bx - 6, by - 6, bw + 12, 30, 8); ctx.fill();
      ctx.fillStyle = '#1e293b'; rr(bx, by, bw, 18, 6); ctx.fill();
      ctx.fillStyle = S.boss.def.color; rr(bx, by, bw * Math.max(0, S.boss.hp / S.boss.maxHp), 18, 6); ctx.fill();
      text(S.boss.name + '  •  PHASE ' + S.boss.phase + '  •  ' + Math.max(0, Math.ceil(S.boss.hp)) + ' HP', W / 2, by + 32, 12, '#fff');
    }
  }
  function drawPlay() {
    drawHUD();
    // Bricks.
    for (const b of S.bricks) {
      if (b.dead) continue;
      const base = BRICK_COLORS[b.type] || '#22d3ee';
      ctx.save();
      ctx.globalAlpha = b.frozen > 0 ? 0.75 : 1;
      rr(b.x, b.y, b.w, b.h, 4);
      ctx.fillStyle = b.flash > 0 ? '#ffffff' : base; ctx.fill();
      if (b.type === 'armored' && b.armor > 0) { ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.font = '900 11px Arial Black, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (b.maxHp > 1 || b.type === 'armored') ctx.fillText(String(b.hp), b.x + b.w / 2, b.y + b.h / 2 + 1);
      if (b.type === 'explosive') ctx.fillText('✹', b.x + b.w / 2, b.y + b.h / 2 + 1);
      if (b.type === 'regen') ctx.fillText('↻', b.x + b.w / 2, b.y + b.h / 2 + 1);
      ctx.restore();
    }
    // Boss.
    if (S.boss) {
      const bs = S.boss;
      ctx.save();
      ctx.translate(bs.x, bs.y); ctx.rotate(Math.sin(bs.rot) * 0.03);
      rr(-bs.w / 2, -bs.h / 2, bs.w, bs.h, 10);
      ctx.fillStyle = bs.flash > 0 ? '#fff' : bs.def.color; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#0b1026'; ctx.font = '900 15px Arial Black, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('◉ ' + bs.name.toUpperCase() + ' ◉', 0, 1);
      ctx.restore();
      if (S.warnT > 0) text('⚠ ' + bs.name.toUpperCase() + ' ⚠', W / 2, H / 2 - 60, 28, '#f87171');
    }
    // Lightning telegraphs.
    for (const b of S.bolts) {
      ctx.save(); ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(b.t * 20));
      ctx.strokeStyle = '#facc15'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(b.x, 64); ctx.lineTo(b.x + 8, H / 2); ctx.lineTo(b.x - 6, H - 60); ctx.stroke();
      ctx.restore();
    }
    // Boss bullets.
    for (const b of S.bullets) {
      ctx.fillStyle = '#f87171'; ctx.beginPath(); ctx.arc(b.x, b.y, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    // Power-ups.
    for (const pu of S.powerups) {
      ctx.save();
      rr(pu.x - pu.w / 2, pu.y - pu.h / 2, pu.w, pu.h, 7);
      ctx.fillStyle = '#fbbf24'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#0b1026'; ctx.font = '900 9px Arial Black, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(pu.kind.slice(0, 4).toUpperCase(), pu.x, pu.y + 1);
      ctx.restore();
    }
    // Lasers.
    ctx.fillStyle = '#f87171';
    for (const L of S.lasers) ctx.fillRect(L.x - 2, L.y - 12, 4, 12);
    // Paddle (+ mirror echo).
    const p = S.paddle;
    ctx.save();
    if (p.stunT > 0) ctx.globalAlpha = 0.5 + 0.3 * Math.sin(S.boardT * 30);
    const grad = ctx.createLinearGradient(p.x - p.w / 2, 0, p.x + p.w / 2, 0);
    grad.addColorStop(0, '#22d3ee'); grad.addColorStop(0.5, '#f472b6'); grad.addColorStop(1, '#22d3ee');
    rr(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h, 7); ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    if (S.relics.includes('mirror')) {
      ctx.globalAlpha = 0.25; rr(p.x - p.w / 2, 64, p.w, 6, 3); ctx.fillStyle = '#a78bfa'; ctx.fill();
    }
    ctx.restore();
    // Balls with trail.
    for (const ball of S.balls) {
      const col = BALL_TYPES[S.ballType].color;
      ctx.save();
      ball.trail.forEach((t, i) => {
        ctx.globalAlpha = (i / ball.trail.length) * 0.35;
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(t.x, t.y, ball.r * (i / ball.trail.length), 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      if (ball.stuck) text('CLICK / SPACE TO LAUNCH', Math.max(80, Math.min(W - 80, ball.x)), ball.y - 34, 12, '#fff');
      ctx.restore();
    }
    // Touch stick hint.
    if (opt.input) { try { opt.input.drawStick(ctx, 70, H - 70, 48); } catch (e) {} }
    drawButtons();
  }
  function drawMap() {
    text('ACT ' + S.act + ' — CHOOSE YOUR PATH', W / 2, 90, 24, '#fff');
    text('Score ' + S.score + '   •   Cells ' + S.cells + '   •   Lives ' + S.lives, W / 2, 118, 14, '#cbd5e1');
    const layers = S.map;
    ctx.save();
    ctx.strokeStyle = 'rgba(34,211,238,0.4)'; ctx.lineWidth = 2;
    for (let l = 0; l < layers.length - 1; l++) {
      for (const a of layers[l]) for (const b of layers[l + 1]) {
        ctx.beginPath(); ctx.moveTo(a.x, a.y + 20); ctx.lineTo(b.x, b.y - 20); ctx.stroke();
      }
    }
    ctx.restore();
    layers.forEach((nodes, l) => {
      nodes.forEach((n, i) => {
        const isCurrent = l === S.layer;
        const isSel = isCurrent && i === S.mapSel;
        const done = n.done;
        ctx.save();
        ctx.globalAlpha = !isCurrent && !done ? 0.35 : 1;
        ctx.beginPath(); ctx.arc(n.x, n.y, isSel ? 30 : 24, 0, Math.PI * 2);
        ctx.fillStyle = n.type === 'boss' ? '#f87171' : n.type === 'elite' ? '#a78bfa' : n.type === 'shop' ? '#fbbf24' : n.type === 'event' ? '#a3e635' : '#22d3ee';
        ctx.fill();
        ctx.strokeStyle = isSel ? '#fff' : 'rgba(255,255,255,0.5)'; ctx.lineWidth = isSel ? 3 : 1.5; ctx.stroke();
        ctx.fillStyle = '#0b1026'; ctx.font = '900 13px Arial Black, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(done ? '✓' : n.type === 'boss' ? '☠' : n.type[0].toUpperCase(), n.x, n.y + 1);
        ctx.restore();
        text(n.type.toUpperCase(), n.x, n.y + 38, 11, done ? '#64748b' : '#e2e8f0');
      });
    });
    const cur = availableNodes();
    if (cur.length) {
      const n = cur[S.mapSel] || cur[0];
      text('Next: ' + n.type.toUpperCase() + (n.type === 'boss' ? ' — ' + BOSSES[S.act - 1].name : n.type === 'elite' ? ' — harder board, double cells' : ''), W / 2, H - 70, 14, '#fbbf24');
      text('Click a glowing node, or use ← → + Enter', W / 2, H - 46, 12, '#94a3b8');
    }
    // Relic chips row.
    ctx.textAlign = 'left'; ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = '#cbd5e1';
    // Relic chips row: truncate with a "+N more" count so a long run (12+
    // relics) can't push the line off the right edge of the canvas.
    const relicNames = S.relics.map((id) => (relicById(id) || {}).name);
    let relicLine = 'Relics: ' + (relicNames.length ? relicNames.join(' • ') : 'none yet');
    if (relicNames.length && ctx.measureText(relicLine).width > W - 32) {
      const shown = [];
      for (const n of relicNames) {
        const rest = relicNames.length - shown.length - 1;
        const trial = 'Relics: ' + [...shown, n].join(' • ') + (rest ? '  •  … +' + rest + ' more' : '');
        if (ctx.measureText(trial).width > W - 32) break;
        shown.push(n);
      }
      relicLine = shown.length
        ? 'Relics: ' + shown.join(' • ') + '  •  … +' + (relicNames.length - shown.length) + ' more'
        : 'Relics: … +' + relicNames.length + ' more';
    }
    ctx.fillText(relicLine, 16, H - 16);
    drawButtons();
  }
  function render() {
    if (!ctx || destroyed) return;
    ctx.save();
    shake.apply(ctx);
    drawBackground();
    switch (S.screen) {
      case 'title': {
        const bob = Math.sin(S.titleT * 1.4) * 6;
        text('NEON', W / 2, 150 + bob, 64, '#22d3ee');
        text('BREAKER', W / 2, 214 + bob, 64, '#f472b6');
        text('A roguelite brick-breaker  •  3 acts  •  20+ relics  •  3 bosses', W / 2, 262, 15, '#cbd5e1');
        text('Best score: ' + (blob.best || 0) + '   •   Best act: ' + (blob.bestAct || 0) + '   •   Runs: ' + (blob.runs || 0), W / 2, 288, 13, '#94a3b8');
        drawButtons();
        break;
      }
      case 'howto': {
        text('HOW TO PLAY', W / 2, 80, 30, '#22d3ee');
        const lines = [
          'Move: mouse, ← → / A D, touch stick, or gamepad stick.',
          'Launch the ball: click, Space, or J. Catch falling capsules.',
          'Paddle hit position steers the ball. Break every brick to clear a board.',
          'Balls: 1–5 switch type (fire cracks armor, ice freezes regen,',
          'chain arcs lightning, split duplicates). Unlock balls with relics.',
          'Laser: press J when the Laser relic / capsule is active.',
          'Pick nodes on the map: fight, elite (double cells), shop, event, boss.',
          'Cells buy relics in shops. Losing all lives ends the run.',
          'Beat Act 3 to unlock Endless mode.',
        ];
        lines.forEach((ln, i) => text(ln, W / 2, 130 + i * 30, 14, '#e2e8f0'));
        drawButtons();
        break;
      }
      case 'map': drawMap(); break;
      case 'play': drawPlay(); break;
      case 'shop': {
        text('NEON SHOP — ACT ' + S.act, W / 2, 90, 28, '#fbbf24');
        text('Cells: ' + S.cells + '   •   Lives: ' + S.lives, W / 2, 122, 15, '#fff');
        text('Spend cells on relics and upgrades. Prices are fixed for this shop.', W / 2, 146, 13, '#94a3b8');
        drawButtons();
        break;
      }
      case 'event': {
        text(S.event.title.toUpperCase(), W / 2, 150, 28, '#a3e635');
        text(S.event.text, W / 2, 200, 15, '#e2e8f0');
        text('Choose carefully — some outcomes are risky.', W / 2, 240, 13, '#94a3b8');
        drawButtons();
        break;
      }
      case 'eventDone': {
        text('EVENT', W / 2, 150, 28, '#a3e635');
        text(S.eventResult || 'Nothing happened.', W / 2, 220, 16, '#fff');
        text('Cells: ' + S.cells + '   •   Lives: ' + S.lives, W / 2, 260, 14, '#cbd5e1');
        drawButtons();
        break;
      }
      case 'relic': {
        text('CHOOSE A RELIC', W / 2, 120, 28, '#a78bfa');
        text('Cleared: ' + (S.draftFrom || 'board') + '  •  Your relics: ' + S.relics.length, W / 2, 160, 14, '#cbd5e1');
        drawButtons();
        break;
      }
      case 'actclear': {
        text('ACT ' + (S.act - 1) + ' CLEAR!', W / 2, 200, 40, '#a3e635');
        text('Score ' + S.score + '  •  Cells ' + S.cells + '  •  Relics ' + S.relics.length, W / 2, 260, 16, '#fff');
        text('The next act is harder — bricks hit back harder.', W / 2, 300, 14, '#94a3b8');
        drawButtons();
        break;
      }
      case 'gameover': {
        text('GAME OVER', W / 2, 170, 44, '#f87171');
        text('Score ' + S.score + '  •  Best ' + Math.max(blob.best || 0, S.score), W / 2, 230, 18, '#fff');
        text('Reached Act ' + S.act + '  •  Nodes cleared ' + S.nodesCleared + '  •  Bricks broken ' + S.bricksBroken, W / 2, 262, 14, '#cbd5e1');
        text('XP +' + S.xpEarned + '   •   Shards +' + S.shardsEarned + '   •   Seed ' + String(opt.seed), W / 2, 300, 14, '#fbbf24');
        drawButtons();
        break;
      }
      case 'victory': {
        text('CAMPAIGN COMPLETE!', W / 2, 170, 40, '#a3e635');
        text('You broke the Citadel Core. Endless mode unlocked!', W / 2, 226, 16, '#fff');
        text('Score ' + S.score + '  •  Best ' + Math.max(blob.best || 0, S.score), W / 2, 262, 18, '#fbbf24');
        text('XP +' + S.xpEarned + '   •   Shards +' + S.shardsEarned + '   •   Seed ' + String(opt.seed), W / 2, 300, 14, '#fff');
        drawButtons();
        break;
      }
      case 'paused': {
        if (S.prevScreen === 'play') drawPlay();
        else if (S.prevScreen === 'map') drawMap();
        ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(0, 0, W, H);
        text('PAUSED', W / 2, 200, 40, '#fff');
        text('Music ducked. Take a breath.', W / 2, 240, 14, '#94a3b8');
        drawButtons();
        break;
      }
      default: drawButtons(); break;
    }
    particles.render();
    ctx.restore();
    if (S.flashT > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flashT * 0.4})`; ctx.fillRect(0, 0, W, H); }
  }

  return {
    id: 'breaker', title: 'Neon Breaker',
    init, update, render, pause, resume, destroy, getRunSummary,
  };
}
