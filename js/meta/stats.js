// stats.js — playtime, runs, per-game data, heatmap, leaderboards.
import { todayStr } from '../engine/rng.js';

export function recordPlaytime(save, seconds) {
  const st = save.meta.stats;
  const sec = Math.max(0, Math.round(seconds));
  st.playtimeSec = (st.playtimeSec || 0) + sec;
  if (sec >= 30) {
    const today = todayStr();
    st.heatmap[today] = (st.heatmap[today] || 0) + Math.round(sec / 60);
  }
}

// Coerce to a finite number — a game must never be able to store NaN
// (e.g. by passing an object) in the leaderboard or run history.
function cleanScore(score) {
  const n = Number(score);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export function addLeaderboard(save, modeKey, name, score) {
  const board = save.meta.leaderboards[modeKey] || [];
  board.push({ name, score: cleanScore(score), date: todayStr() });
  board.sort((a, b) => b.score - a.score);
  save.meta.leaderboards[modeKey] = board.slice(0, 10);
  return save.meta.leaderboards[modeKey];
}

export function getLeaderboard(save, modeKey) {
  return save.meta.leaderboards[modeKey] || [];
}

// Record a finished run. Returns the updated per-game record.
export function recordRun(save, gameId, score, opts = {}) {
  score = cleanScore(score);
  const { durationSec = 0, victory = false, seed = '' } = opts;
  const st = save.meta.stats;
  st.runs = (st.runs || 0) + 1;
  st.perGame[gameId] = st.perGame[gameId] || { runs: 0, best: 0, time: 0 };
  const pg = st.perGame[gameId];
  pg.runs += 1;
  pg.time = (pg.time || 0) + Math.round(durationSec);
  const isPB = score > (pg.best || 0);
  if (isPB) pg.best = score;
  // games played today (for "play all 10 in a day")
  st.gamesToday = st.gamesToday || {};
  const today = todayStr();
  if (st.gamesToday.date !== today) st.gamesToday = { date: today, games: [] };
  if (!st.gamesToday.games.includes(gameId)) st.gamesToday.games.push(gameId);
  // run history (newest first, cap 50)
  save.meta.runHistory.unshift({ gameId, score, seed, date: today, victory });
  if (save.meta.runHistory.length > 50) save.meta.runHistory.length = 50;
  // leaderboard per game
  addLeaderboard(save, gameId, 'You', score);
  // weekly run count
  st.weeklyRuns = st.weeklyRuns || {};
  const wk = opts.weekKey || '';
  if (wk) st.weeklyRuns[wk] = (st.weeklyRuns[wk] || 0) + 1;
  return { perGame: pg, isPB };
}

export function perGameChartData(save) {
  return Object.entries(save.meta.stats.perGame || {}).map(([gameId, v]) => ({
    gameId, runs: v.runs || 0, best: v.best || 0, time: v.time || 0,
  }));
}

// Last N days of heatmap as [{ date, minutes }].
export function heatmapData(save, days = 84) {
  const out = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = todayStr(d);
    out.push({ date: key, minutes: (save.meta.stats.heatmap || {})[key] || 0 });
  }
  return out;
}

export function totalPlaytimeMin(save) {
  return Math.round((save.meta.stats.playtimeSec || 0) / 60);
}
