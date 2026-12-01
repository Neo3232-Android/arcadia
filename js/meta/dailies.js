// dailies.js — date-seeded daily + weekly challenges, streak rewards, Daily Run board.
import { dailySeed, makeRng, todayStr, hashSeed } from '../engine/rng.js';
import { GAMES } from '../engine/registry.js';
import { earn } from './currency.js';
import { bus } from '../engine/bus.js';

export const STREAK_REWARDS = [50, 75, 100, 150, 200, 250, 300];

export function streakReward(day) {
  const d = Math.max(1, Math.min(day, 7));
  return STREAK_REWARDS[d - 1];
}

export function getDailies(dateStr = todayStr()) {
  const rng = makeRng(dailySeed(dateStr));
  const serpentSeed = String(rng.int(10000, 999999));
  const driftTrack = rng.int(1, 12);
  const beatfallSong = rng.int(1, 24);
  const game = GAMES[rng.int(0, GAMES.length - 1)];
  return [
    { id: 'daily-serpent', game: 'serpent', name: 'Daily Serpent Run', desc: `Score 500+ on seed ${serpentSeed}.`, seed: serpentSeed, reward: 100, link: `#/game/serpent?seed=${serpentSeed}` },
    { id: 'daily-drift', game: 'drift', name: 'Daily Race', desc: `Finish track #${driftTrack} in the top 3.`, seed: String(driftTrack), reward: 100, link: '#/game/drift?seed=' + driftTrack },
    { id: 'daily-beatfall', game: 'beatfall', name: 'Daily Song', desc: `Clear song #${beatfallSong} with 90%+ accuracy.`, seed: String(beatfallSong), reward: 100, link: '#/game/beatfall?seed=' + beatfallSong },
    { id: 'daily-wildcard', game: game.id, name: 'Wildcard Run', desc: `Play a run of ${game.title} today.`, seed: String(rng.int(10000, 999999)), reward: 75, link: `#/game/${game.id}` },
  ];
}

export function weekKey(dateStr = todayStr()) {
  const d = new Date(dateStr + 'T12:00:00');
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - day);
  return todayStr(d);
}

export function getWeekly(dateStr = todayStr()) {
  const rng = makeRng(hashSeed('arcadia-weekly-' + weekKey(dateStr)));
  const target = [5, 8, 10][rng.int(0, 2)];
  return {
    id: 'weekly-runs', name: 'Weekly Grind',
    desc: `Complete ${target} runs this week across any games.`,
    target, reward: 300, week: weekKey(dateStr),
  };
}

export function isDone(save, id, dateStr = todayStr()) {
  const day = save.meta.dailies[dateStr] || {};
  return !!day[id];
}

export function isWeeklyDone(save, id, dateStr = todayStr()) {
  const wk = save.meta.weekly[weekKey(dateStr)] || {};
  return !!wk[id];
}

// Mark a daily complete and award its Shards. Returns false if already done.
export function complete(save, id, dateStr = todayStr()) {
  if (isDone(save, id, dateStr)) return false;
  const daily = getDailies(dateStr).find((d) => d.id === id);
  if (!daily) return false;
  save.meta.dailies[dateStr] = save.meta.dailies[dateStr] || {};
  save.meta.dailies[dateStr][id] = true;
  earn(save, daily.reward, `Daily: ${daily.name}`);
  bus.emit('dailyDone', { id, reward: daily.reward });
  return true;
}

export function completeWeekly(save, id, dateStr = todayStr()) {
  const wk = weekKey(dateStr);
  if (isWeeklyDone(save, id, dateStr)) return false;
  const weekly = getWeekly(dateStr);
  if (weekly.id !== id) return false;
  save.meta.weekly[wk] = save.meta.weekly[wk] || {};
  save.meta.weekly[wk][id] = true;
  earn(save, weekly.reward, `Weekly: ${weekly.name}`);
  bus.emit('dailyDone', { id, reward: weekly.reward });
  return true;
}

export function dailyLeaderboardKey(dateStr = todayStr()) {
  return 'daily-' + dateStr;
}
