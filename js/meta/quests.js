// quests.js — per-game quests (3 per game) + cross-game quests.
// Progress is tracked from run summaries; completion awards Shards.
import { GAMES } from '../engine/registry.js';
import { earn } from './currency.js';
import { bus } from '../engine/bus.js';
import { todayStr } from '../engine/rng.js';

const QUEST_REWARD = 75;

function q(id, game, name, desc, target, stat) {
  return { id, game, name, desc, target, stat, reward: QUEST_REWARD };
}

// stat: 'score' (best score in one run), 'runs' (cumulative runs),
// 'duration' (longest run seconds), 'wins' (cumulative victories).
const PER_GAME_QUESTS = {
  serpent: [
    q('serpent-score500', 'serpent', 'Snake Charmer', 'Score 500 in one run.', 500, 'score'),
    q('serpent-runs5', 'serpent', 'Regular Shedder', 'Play 5 Serpent runs.', 5, 'runs'),
    q('serpent-survive180', 'serpent', 'Marathon Coil', 'Survive 180 seconds in one run.', 180, 'duration'),
  ],
  paddle: [
    q('paddle-score300', 'paddle', 'Spin Doctor', 'Score 300 in one match.', 300, 'score'),
    q('paddle-wins3', 'paddle', 'Circuit Contender', 'Win 3 matches.', 3, 'wins'),
    q('paddle-runs5', 'paddle', 'Rally Regular', 'Play 5 Paddle runs.', 5, 'runs'),
  ],
  breaker: [
    q('breaker-score1000', 'breaker', 'Wall Breaker', 'Score 1,000 in one run.', 1000, 'score'),
    q('breaker-runs5', 'breaker', 'Brick Layer', 'Play 5 Breaker runs.', 5, 'runs'),
    q('breaker-survive240', 'breaker', 'Endurance Run', 'Survive 240 seconds in one run.', 240, 'duration'),
  ],
  gravity: [
    q('gravity-score500', 'gravity', 'Gravity Ace', 'Score 500 in one run.', 500, 'score'),
    q('gravity-wins3', 'gravity', 'Medal Hunter', 'Win 3 levels.', 3, 'wins'),
    q('gravity-runs5', 'gravity', 'Flip Flopper', 'Play 5 Gravity runs.', 5, 'runs'),
  ],
  beatfall: [
    q('beatfall-score5000', 'beatfall', 'Rhythm Rookie', 'Score 5,000 on one song.', 5000, 'score'),
    q('beatfall-wins3', 'beatfall', 'Full Combo', 'Full-combo 3 songs.', 3, 'wins'),
    q('beatfall-runs5', 'beatfall', 'Beat Regular', 'Play 5 Beatfall songs.', 5, 'runs'),
  ],
  drift: [
    q('drift-score1000', 'drift', 'Drift King', 'Score 1,000 in one race.', 1000, 'score'),
    q('drift-wins3', 'drift', 'Cup Winner', 'Win 3 races.', 3, 'wins'),
    q('drift-runs5', 'drift', 'Track Day', 'Play 5 Drift races.', 5, 'runs'),
  ],
  defender: [
    q('defender-score2000', 'defender', 'Ace Pilot', 'Score 2,000 in one run.', 2000, 'score'),
    q('defender-wins3', 'defender', 'Swarm Breaker', 'Clear 3 stages.', 3, 'wins'),
    q('defender-runs5', 'defender', 'Wingman', 'Play 5 Defender runs.', 5, 'runs'),
  ],
  halo: [
    q('halo-score1000', 'halo', 'Ring Fighter', 'Score 1,000 in one match.', 1000, 'score'),
    q('halo-wins3', 'halo', 'Champion', 'Win 3 matches.', 3, 'wins'),
    q('halo-runs5', 'halo', 'Sparring Partner', 'Play 5 Halo matches.', 5, 'runs'),
  ],
  lastlight: [
    q('lastlight-score1000', 'lastlight', 'Light Bearer', 'Score 1,000 in one run.', 1000, 'score'),
    q('lastlight-survive300', 'lastlight', 'Dawn Survivor', 'Survive 300 seconds in one run.', 300, 'duration'),
    q('lastlight-runs5', 'lastlight', 'Night Watch', 'Play 5 Last Light runs.', 5, 'runs'),
  ],
  citadel: [
    q('citadel-score2000', 'citadel', 'Siege Master', 'Score 2,000 in one defense.', 2000, 'score'),
    q('citadel-wins3', 'citadel', 'Wall Keeper', 'Win 3 sieges.', 3, 'wins'),
    q('citadel-runs5', 'citadel', 'Engineer', 'Play 5 Citadel defenses.', 5, 'runs'),
  ],
};

export const CROSS_GAME_QUESTS = [
  q('cross-3games', 'meta', 'Variety Hour', 'Play 3 different games in one day.', 3, 'gamesToday'),
  q('cross-5runs', 'meta', 'Daily Grind', 'Complete 5 runs in one day.', 5, 'runsToday'),
  q('cross-1000xp', 'meta', 'XP Rush', 'Earn 500 XP in one day.', 500, 'xpToday'),
];

export function allQuestDefs() {
  const defs = [];
  for (const g of GAMES) defs.push(...(PER_GAME_QUESTS[g.id] || []));
  defs.push(...CROSS_GAME_QUESTS);
  return defs;
}

function questState(save) {
  save.meta.quests = save.meta.quests || {};
  return save.meta.quests;
}

// Quests with live progress for display.
export function getQuests(save, gameId = null) {
  const state = questState(save);
  const defs = allQuestDefs().filter((d) => !gameId || d.game === gameId || d.game === 'meta');
  return defs.map((d) => {
    const s = state[d.id] || { progress: 0, done: false };
    return { ...d, progress: s.progress, done: !!s.done };
  });
}

// Update quest progress from a run summary.
// runSummary: { gameId, score, durationSec, victory, stats }
export function updateQuests(save, runSummary) {
  const state = questState(save);
  const completed = [];
  const { gameId, score = 0, durationSec = 0, victory = false } = runSummary;
  const st = save.meta.stats;

  for (const def of allQuestDefs()) {
    if (def.game !== gameId && def.game !== 'meta') continue;
    const s = state[def.id] || { progress: 0, done: false };
    if (s.done) continue;
    let value = s.progress;
    if (def.stat === 'score') value = Math.max(value, score);
    else if (def.stat === 'duration') value = Math.max(value, durationSec);
    else if (def.stat === 'runs' && def.game === gameId) value = value + 1;
    else if (def.stat === 'wins' && def.game === gameId && victory) value = value + 1;
    else if (def.stat === 'gamesToday') value = (st.gamesToday && st.gamesToday.games ? st.gamesToday.games.length : 0);
    else if (def.stat === 'runsToday') value = st.runsToday || 0;
    else if (def.stat === 'xpToday') value = st.xpToday || 0;
    s.progress = value;
    if (value >= def.target) {
      s.done = true;
      earn(save, def.reward, `Quest: ${def.name}`);
      bus.emit('quest', { quest: def });
      completed.push(def);
    }
    state[def.id] = s;
  }
  return completed;
}

// Track per-day run/xp counters used by cross-game quests.
export function trackDailyCounters(save, xpEarned) {
  const st = save.meta.stats;
  const today = todayStr();
  if (st.dailyCountersDate !== today) {
    st.dailyCountersDate = today;
    st.runsToday = 0;
    st.xpToday = 0;
  }
  st.runsToday = (st.runsToday || 0) + 1;
  st.xpToday = (st.xpToday || 0) + Math.max(0, Math.round(xpEarned));
  return st;
}
