// gamepage.js — mounts a game: canvas, loop, input, audio, side panel,
// pause, run summary, awards. destroy() tears everything down.
import { getGameMeta, loadGame } from '../engine/registry.js';
import { createLoop } from '../engine/loop.js';
import { createInput, DEFAULT_BINDINGS } from '../engine/input.js';
import { makeRng, todayStr } from '../engine/rng.js';
import { writeSave, writeSaveNow } from '../engine/save.js';
import { bus } from '../engine/bus.js';
import { addXP } from '../meta/profile.js';
import { earn } from '../meta/currency.js';
import { addSeasonXP } from '../meta/season.js';
import { recordRun, recordPlaytime, getLeaderboard } from '../meta/stats.js';
import { getQuests, updateQuests, trackDailyCounters } from '../meta/quests.js';
import { checkAchievements } from '../meta/achievements.js';
import { complete as completeDaily, getDailies } from '../meta/dailies.js';
import { weekKey } from '../meta/dailies.js';

const LOGICAL_W = 960;
const LOGICAL_H = 600;

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export async function mountGame(id, ctx, query = new URLSearchParams()) {
  const { save, audio, toasts, outlet } = ctx;
  const meta = getGameMeta(id);
  if (!meta) {
    outlet.innerHTML = '';
    outlet.appendChild(el(`<div class="page not-found"><h1>Unknown game</h1><p class="muted">No game with id “${esc(id)}”.</p><a class="btn btn-primary" href="#/">Back to games</a></div>`));
    return { destroy() {}, autoPause() {} };
  }

  outlet.innerHTML = '';
  const page = el(`<div class="page">
    <div class="game-title-row">
      <h1 style="color:${meta.color}">${esc(meta.title)}</h1>
      <span class="chip chip-genre">${esc(meta.genre)}</span>
      <span class="seed-chip">Seed: <code id="seed-label">…</code> <button class="btn btn-sm" type="button" id="copy-seed">Copy seed</button></span>
    </div>
    <div class="game-page">
      <div class="game-main">
        <div class="game-hud" role="status" aria-label="Game status">
          <span class="hud-item">Score <b id="hud-score">0</b></span>
          <span class="hud-item">Time <b id="hud-time">0:00</b></span>
          <span class="hud-item">Best <b id="hud-best">—</b></span>
          <span class="fps" id="hud-fps"></span>
        </div>
        <div class="canvas-wrap" id="canvas-wrap">
          <div class="loading-screen" id="loading"><div class="spinner" aria-hidden="true"></div><p>Loading ${esc(meta.title)}…</p></div>
        </div>
        <div class="touch-controls" role="group" aria-label="Touch controls">
          <button class="btn" type="button" data-touch="left">◀</button>
          <button class="btn" type="button" data-touch="up">▲</button>
          <button class="btn" type="button" data-touch="down">▼</button>
          <button class="btn" type="button" data-touch="right">▶</button>
          <button class="btn btn-primary" type="button" data-touch="action1">A</button>
          <button class="btn" type="button" data-touch="action2">B</button>
          <button class="btn" type="button" data-touch="action3">C</button>
        </div>
      </div>
      <aside class="side-panel" aria-label="Game panel">
        <section class="panel">
          <h2>Controls</h2>
          <div class="side-actions" style="margin-bottom:12px">
            <button class="btn btn-primary" type="button" id="btn-pause">⏸ Pause</button>
            <button class="btn" type="button" id="btn-restart">↻ Restart</button>
            <button class="btn" type="button" id="btn-fullscreen">⛶ Fullscreen</button>
            <a class="btn" href="#/">✕ Exit</a>
          </div>
          <ul class="controls-list" id="controls-list"></ul>
          <label class="field" style="margin-top:12px">Difficulty
            <span>Applies on next run.</span>
            <select id="difficulty" aria-label="Difficulty">
              <option value="easy">Easy</option>
              <option value="normal">Normal</option>
              <option value="hard">Hard</option>
            </select>
          </label>
        </section>
        <section class="panel">
          <h2>High Scores</h2>
          <div id="highscores"></div>
        </section>
        <section class="panel">
          <h2>Quests</h2>
          <ul class="quest-list" id="quest-list"></ul>
        </section>
        <section class="panel">
          <h2>Quick Settings</h2>
          <label class="field">Master volume <input type="range" id="qs-master" min="0" max="100" aria-label="Master volume"></label>
          <label class="field">Music volume <input type="range" id="qs-music" min="0" max="100" aria-label="Music volume"></label>
          <label class="field">SFX volume <input type="range" id="qs-sfx" min="0" max="100" aria-label="SFX volume"></label>
          <label class="check-row"><input type="checkbox" id="qs-shake"> Screen shake</label>
        </section>
      </aside>
    </div>
  </div>`);
  outlet.appendChild(page);

  const wrap = page.querySelector('#canvas-wrap');
  const hudScore = page.querySelector('#hud-score');
  const hudTime = page.querySelector('#hud-time');
  const hudBest = page.querySelector('#hud-best');
  const hudFps = page.querySelector('#hud-fps');
  const pauseBtn = page.querySelector('#btn-pause');

  // Controls list (from saved bindings).
  const binds = { ...DEFAULT_BINDINGS, ...(save.settings.bindings || {}) };
  const controlRows = [
    ['Move', `${binds.up} ${binds.down} ${binds.left} ${binds.right} / Arrows`],
    ['Action 1', binds.action1], ['Action 2', binds.action2],
    ['Action 3', binds.action3], ['Action 4', binds.action4],
    ['Pause', binds.pause], ['Confirm', binds.confirm],
  ];
  page.querySelector('#controls-list').innerHTML = controlRows
    .map(([k, v]) => `<li><span>${esc(k)}</span><span><kbd>${esc(v)}</kbd></span></li>`).join('');

  const diffSel = page.querySelector('#difficulty');
  diffSel.value = (save.games[id] && save.games[id].difficulty) || 'normal';
  diffSel.addEventListener('change', () => {
    save.games[id] = save.games[id] || {};
    save.games[id].difficulty = diffSel.value;
    writeSave(save);
    toasts.show({ title: 'Difficulty set', text: `Next run: ${diffSel.value}`, type: 'info' });
  });

  // Quick settings.
  function bindSlider(sel, key) {
    const input = page.querySelector(sel);
    input.value = String(Math.round((save.settings[key] ?? 0.8) * 100));
    input.addEventListener('input', () => {
      save.settings[key] = Number(input.value) / 100;
      audio.setVolume({ [key]: save.settings[key] });
      writeSave(save);
    });
  }
  bindSlider('#qs-master', 'master');
  bindSlider('#qs-music', 'music');
  bindSlider('#qs-sfx', 'sfx');
  const shakeBox = page.querySelector('#qs-shake');
  shakeBox.checked = save.settings.shake !== false;
  shakeBox.addEventListener('change', () => { save.settings.shake = shakeBox.checked; writeSave(save); });

  function renderHighScores() {
    const board = getLeaderboard(save, id);
    const best = (save.meta.stats.perGame[id] || {}).best;
    hudBest.textContent = best ? best.toLocaleString() : '—';
    page.querySelector('#highscores').innerHTML = board.length
      ? `<table class="lb-table"><tbody>${board.map((e, i) => `<tr><td>${i + 1}. ${esc(e.name)}</td><td>${e.score.toLocaleString()}</td></tr>`).join('')}</tbody></table>`
      : '<p class="small muted">No runs yet — be the first on the board.</p>';
  }
  function renderQuests() {
    const quests = getQuests(save, id);
    page.querySelector('#quest-list').innerHTML = quests.length
      ? quests.map((q) => `<li class="${q.done ? 'done' : ''}">${q.done ? '✓' : '○'} ${esc(q.name)} <span class="qp">${q.progress}/${q.target} · +${q.reward} ◆</span></li>`).join('')
      : '<li class="muted">No quests for this game.</li>';
  }
  renderHighScores();
  renderQuests();

  // Seed: URL query (?seed=) wins, 'daily' uses today's daily seed, else random.
  let seed = query.get('seed') || '';
  if (seed === 'daily') seed = String(getDailies(todayStr())[0].seed);
  if (!seed) seed = String(Math.floor(Math.random() * 1e9));
  page.querySelector('#seed-label').textContent = seed;
  page.querySelector('#copy-seed').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(seed);
      toasts.show({ title: 'Seed copied', text: seed, type: 'info' });
    } catch (e) {
      toasts.show({ title: 'Seed', text: seed, type: 'info' });
    }
  });

  // ---- load the game module ----
  // Primary path is the registry (loadGame). Fallback: registry.js resolves
  // its './games/<id>.js' entries relative to js/engine/, but the game
  // modules live in js/games/ — if that ever fails, import directly from
  // js/games/ (id is validated against the registry above, so no arbitrary
  // paths are possible). Engine files are NOT modified.
  let factory;
  try {
    factory = await loadGame(id);
  } catch (e) {
    try {
      const mod = await import(`../games/${id}.js`);
      if (typeof mod.default !== 'function') throw new Error(`Game ${id} has no default factory export`);
      factory = mod.default;
    } catch (e2) {
      factory = null;
    }
  }
  if (!factory) {
    page.querySelector('#loading').innerHTML =
      `<h2>${esc(meta.title)} isn't built yet</h2>
       <p>This game is still in development. The arcade shell is ready — the game module lands soon.</p>
       <a class="btn btn-primary" href="#/">Back to games</a>`;
    return { destroy() {}, autoPause() {} };
  }

  // ---- per-run state ----
  let game = null;
  let loop = null;
  let input = null;
  let canvas = null;
  let paused = false;
  let ended = false;
  let runStart = 0;
  let destroyed = false;
  let elapsedSec = 0;

  function removeOverlays() {
    wrap.querySelectorAll('.game-overlay').forEach((o) => o.remove());
  }

  function showOverlay(html) {
    removeOverlays();
    const o = el(`<div class="game-overlay" role="dialog" aria-label="Run summary">${html}</div>`);
    wrap.appendChild(o);
    return o;
  }

  function destroyRun() {
    if (loop) { try { loop.stop(); } catch (e) { /* ignore */ } loop = null; }
    if (game) { try { game.destroy(); } catch (e) { /* ignore */ } game = null; }
    if (input) { try { input.destroy(); } catch (e) { /* ignore */ } input = null; }
    // Remove the old canvas element — startRun() creates a fresh one, and
    // leaving the old one in the wrap stacks canvases (title + game-over +
    // new run) and hides the live run below the fold on phones.
    if (canvas) { canvas.remove(); canvas = null; }
    paused = false;
    pauseBtn.textContent = '⏸ Pause';
  }

  function startRun(runSeed) {
    destroyRun();
    removeOverlays();
    ended = false;
    seed = runSeed;
    page.querySelector('#seed-label').textContent = seed;
    hudScore.textContent = '0';
    hudTime.textContent = '0:00';

    canvas = document.createElement('canvas');
    canvas.id = 'game-canvas';
    canvas.setAttribute('aria-label', `${meta.title} game canvas`);
    canvas.width = LOGICAL_W; canvas.height = LOGICAL_H;
    const loading = page.querySelector('#loading');
    if (loading) loading.remove();
    wrap.appendChild(canvas);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    input = createInput({ canvas, bindings: save.settings.bindings || {} });
    game = factory();
    // HUD clock: prefer the game's own run clock (active play only) over the
    // shell's wall clock, which also counts title-screen time. Polled at
    // ~4 Hz; falls back to the wall clock when a game reports no duration.
    let hudSyncTick = 0;
    let gameTimeSec = null;
    loop = createLoop({
      canvas,
      update: (dt) => {
        if (game) { try { game.update(dt); } catch (e) { console.error('[game] update', e); } }
        elapsedSec += dt;
        hudSyncTick++;
        if (hudSyncTick % 15 === 0 && game && typeof game.getRunSummary === 'function') {
          try {
            const gs = game.getRunSummary();
            if (gs && Number.isFinite(gs.durationSec)) gameTimeSec = gs.durationSec;
          } catch (e) { /* keep previous value */ }
        }
        hudTime.textContent = fmtTime(gameTimeSec !== null ? gameTimeSec : elapsedSec);
        if (input) input.endFrame();
      },
      render: () => { if (game) { try { game.render(); } catch (e) { /* ignore */ } } },
      onFps: (fps) => { hudFps.textContent = `${fps} FPS`; },
    });
    const ctx2d = loop.resize(LOGICAL_W, LOGICAL_H, dpr);
    const rng = makeRng(seed);
    runStart = Date.now();
    elapsedSec = 0;
    gameTimeSec = null;

    const callbacks = {
      onEvent: (evt) => {
        bus.emit('gameEvent', { gameId: id, ...evt });
        if (evt && typeof evt.score === 'number') hudScore.textContent = evt.score.toLocaleString();
      },
      onGameOver: (summary) => endRun(summary || {}, false),
      onVictory: (summary) => endRun(summary || {}, true),
      onPause: () => { if (!paused) setPaused(true); },
      onToast: (t) => toasts.show(typeof t === 'string' ? { title: t } : t),
      addXP: (n) => {
        const res = addXP(save, n);
        bus.emit('xp', { delta: n, level: res.level, leveledUp: res.leveledUp });
        if (res.leveledUp) toasts.show({ title: `Level up! You are now level ${res.level}`, type: 'reward', icon: '🎉' });
        writeSave(save);
        return res;
      },
      addShards: (n, reason) => earn(save, n, reason || id),
      recordRun: (score, opts2) => recordRun(save, id, score, opts2),
    };

    try {
      game.init(ctx2d, {
        canvas,
        width: LOGICAL_W,
        height: LOGICAL_H,
        dpr,
        save,
        audio,
        input,
        rng,
        seed,
        difficulty: (save.games[id] && save.games[id].difficulty) || 'normal',
        callbacks,
      });
    } catch (e) {
      console.error('[game] init failed', e);
      showOverlay(`<h2>Couldn't start ${esc(meta.title)}</h2><p>${esc(e.message || String(e))}</p><div class="overlay-actions"><a class="btn btn-primary" href="#/">Back to games</a></div>`);
      return;
    }
    loop.start();
    try { audio.music.crossfade(id); } catch (e) { /* track may not exist */ }
    try { audio.music.setIntensity(0.4); } catch (e) { /* ignore */ }
  }

  function endRun(summary, victory) {
    if (ended) return;
    ended = true;
    const durationSec = summary.durationSec ?? elapsedSec;
    if (loop) loop.stop();
    try { audio.music.stop(); } catch (e) { /* ignore */ }
    try { audio.sfx(victory ? 'victory' : 'defeat'); } catch (e) { /* ignore */ }

    let runSummary = summary;
    if (game && typeof game.getRunSummary === 'function') {
      try {
        const gs = game.getRunSummary() || {};
        runSummary = { ...gs, ...summary };
      } catch (e) { /* keep summary */ }
    }
    const score = Math.round(runSummary.score || 0);
    const prevBest = (save.meta.stats.perGame[id] || {}).best || 0;
    const isPB = score > prevBest;

    // Awards.
    const xpEarned = Math.max(10, Math.round(runSummary.xpEarned ?? (score / 10 + (victory ? 50 : 0))));
    const shardsEarned = Math.max(5, Math.round(runSummary.shardsEarned ?? (score / 50 + (victory ? 25 : 0))));
    const xpRes = addXP(save, xpEarned);
    bus.emit('xp', { delta: xpEarned, level: xpRes.level, leveledUp: xpRes.leveledUp });
    earn(save, shardsEarned, `Run: ${meta.title}`);
    const season = addSeasonXP(save, xpEarned);
    trackDailyCounters(save, xpEarned);
    recordPlaytime(save, durationSec);
    const rec = recordRun(save, id, score, { durationSec, victory, seed, weekKey: weekKey() });
    const questsDone = updateQuests(save, { gameId: id, score, durationSec, victory, stats: runSummary.stats || {} });
    // Daily challenge auto-complete for runs we can verify from the summary.
    // (Drift top-3 and Beatfall 90%+ accuracy are verified by those games
    // via their own callbacks when they ship.)
    for (const d of getDailies()) {
      if (d.game !== id) continue;
      if (d.id === 'daily-serpent' && score >= 500) completeDaily(save, d.id);
      if (d.id === 'daily-wildcard') completeDaily(save, d.id);
    }
    const newAch = checkAchievements(save, bus);
    writeSaveNow(save);
    renderHighScores();
    renderQuests();

    if (xpRes.leveledUp) {
      audio.sfx('levelup');
      toasts.show({ title: `Level up! You are now level ${xpRes.level}`, type: 'reward', icon: '🎉' });
    }
    if (isPB) {
      audio.sfx('highscore');
      toasts.show({ title: 'New personal best!', text: `${meta.title}: ${score.toLocaleString()}`, type: 'reward', icon: '🏆' });
    }
    if (season.tiersGained > 0) {
      toasts.show({ title: `Season tier ${save.meta.seasonTier} reached!`, text: season.rewards.map((r) => (r.type === 'shards' ? `${r.amount} ◆` : r.name)).join(', '), type: 'reward', icon: '🌟' });
    }
    for (const q of questsDone) toasts.show({ title: 'Quest complete!', text: `${q.name} — +${q.reward} ◆`, type: 'reward', icon: '📜' });

    // Near-miss text.
    let nearMiss = '';
    if (!isPB && prevBest > 0) {
      const gap = prevBest - score;
      if (gap > 0 && gap <= Math.max(50, prevBest * 0.1)) nearMiss = `${gap.toLocaleString()} points from your best!`;
    }
    if (runSummary.ghostGapSec != null && runSummary.ghostGapSec > 0) {
      nearMiss = `${runSummary.ghostGapSec.toFixed(1)}s off your ghost!`;
    }

    const overlay = showOverlay(`<div class="run-summary">
      <h2>${victory ? '🏆 Victory!' : 'Run Over'}</h2>
      <div class="score-big">${score.toLocaleString()}</div>
      ${isPB ? '<p class="pb-note">★ New personal best! ★</p>' : ''}
      ${nearMiss ? `<p class="near-miss">${esc(nearMiss)}</p>` : ''}
      <dl>
        <dt>XP earned</dt><dd>+${xpEarned} XP</dd>
        <dt>Shards earned</dt><dd>+${shardsEarned} ◆</dd>
        <dt>Duration</dt><dd>${fmtTime(durationSec)}</dd>
        <dt>Best</dt><dd>${Math.max(prevBest, score).toLocaleString()}</dd>
        <dt>Level</dt><dd>${xpRes.level}${xpRes.leveledUp ? ' — level up!' : ''}</dd>
        <dt>Season tier</dt><dd>${save.meta.seasonTier} / 50</dd>
        <dt>Seed</dt><dd><code>${esc(seed)}</code></dd>
      </dl>
      <p class="xp-breakdown">XP breakdown: base ${Math.round(score / 10)} · ${victory ? 'victory bonus +50' : 'no victory bonus'} · play reward included.</p>
      <div class="overlay-actions">
        <button class="btn btn-primary" type="button" data-again="same">↻ Play again (same seed)</button>
        <button class="btn" type="button" data-again="new">🎲 New seed</button>
        <a class="btn" href="#/">Exit to menu</a>
      </div>
    </div>`);
    overlay.querySelectorAll('[data-again]').forEach((b) => b.addEventListener('click', () => {
      const nextSeed = b.dataset.again === 'same' ? seed : String(Math.floor(Math.random() * 1e9));
      try { audio.music.crossfade(id); } catch (e) { /* ignore */ }
      startRun(nextSeed);
    }));
    const firstBtn = overlay.querySelector('[data-again]');
    if (firstBtn) firstBtn.focus();
  }

  function setPaused(p) {
    if (ended || !game || !loop) return;
    paused = p;
    if (p) {
      try { game.pause(); } catch (e) { /* ignore */ }
      loop.setPaused(true);
      audio.duckMusic(0.25);
      pauseBtn.textContent = '▶ Resume';
      showOverlay(`<h2>Paused</h2><p>${esc(meta.title)} is waiting for you.</p>
        <div class="overlay-actions">
          <button class="btn btn-primary" type="button" data-resume>▶ Resume</button>
          <button class="btn" type="button" data-restart>↻ Restart</button>
          <a class="btn" href="#/">Exit to menu</a>
        </div>`);
      const resumeBtn = wrap.querySelector('[data-resume]');
      if (resumeBtn) resumeBtn.addEventListener('click', () => setPaused(false));
      const restartBtn = wrap.querySelector('[data-restart]');
      if (restartBtn) restartBtn.addEventListener('click', () => startRun(seed));
    } else {
      removeOverlays();
      try { game.resume(); } catch (e) { /* ignore */ }
      loop.setPaused(false);
      audio.duckMusic(1);
      pauseBtn.textContent = '⏸ Pause';
    }
  }

  function autoPause() {
    if (!ended && !paused && game) setPaused(true);
  }

  // ---- wiring ----
  pauseBtn.addEventListener('click', () => setPaused(!paused));
  page.querySelector('#btn-restart').addEventListener('click', () => startRun(seed));
  page.querySelector('#btn-fullscreen').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (wrap.requestFullscreen) wrap.requestFullscreen().catch(() => {});
  });

  function onKey(e) {
    if (e.code === 'Escape' || e.code === (save.settings.bindings || {}).pause) {
      if (!ended && game) { setPaused(!paused); e.preventDefault(); }
    }
  }
  function onVis() { if (document.hidden) autoPause(); }
  function onBlur() { autoPause(); }
  window.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('blur', onBlur);

  // Touch buttons: map to input.touchButton so games can read them.
  page.querySelectorAll('[data-touch]').forEach((b) => {
    const name = b.dataset.touch;
    const down = (e) => { e.preventDefault(); if (input) input.touchButton(name, true); b.classList.add('pressed'); };
    const up = (e) => { e.preventDefault(); if (input) input.touchButton(name, false); b.classList.remove('pressed'); };
    b.addEventListener('touchstart', down, { passive: false });
    b.addEventListener('touchend', up, { passive: false });
    b.addEventListener('mousedown', down);
    b.addEventListener('mouseup', up);
    b.addEventListener('mouseleave', up);
  });

  startRun(seed);

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      destroyRun();
      try { audio.music.stop(); } catch (e) { /* ignore */ }
      try { audio.duckMusic(1); } catch (e) { /* ignore */ }
    },
    autoPause,
  };
}
