// achievements.js — 80+ achievements, rarity tiers, unlock toasts via bus.
import { GAMES } from '../engine/registry.js';
import { levelFor, activeProfile } from '../engine/save.js';
import { bus } from '../engine/bus.js';

const A = (id, game, name, desc, rarity, check) => ({ id, game, name, desc, rarity, check });

function perGameRuns(save, gameId) {
  return (save.meta.stats.perGame[gameId] || {}).runs || 0;
}
function perGameBest(save, gameId) {
  return (save.meta.stats.perGame[gameId] || {}).best || 0;
}
function level(save) {
  return levelFor(activeProfile(save).xp || 0).level;
}
function totalRuns(save) {
  return save.meta.stats.runs || 0;
}
function playtimeMin(save) {
  return Math.round((save.meta.stats.playtimeSec || 0) / 60);
}

// Per-game achievements: 4 per game x 10 games = 40.
const GAME_THRESHOLDS = {
  serpent: [100, 500, 2000], paddle: [100, 300, 1000], breaker: [500, 1000, 5000],
  gravity: [100, 500, 2000], beatfall: [1000, 5000, 20000], drift: [500, 1000, 5000],
  defender: [500, 2000, 10000], halo: [300, 1000, 5000], lastlight: [500, 1000, 5000],
  citadel: [500, 2000, 10000],
};
const GAME_ACH_NAMES = {
  serpent: ['First Bite', 'Coiled Up', 'Apex Serpent'],
  paddle: ['First Rally', 'Spin Master', 'Circuit Legend'],
  breaker: ['First Crack', 'Demolition', 'Citadel Crusher'],
  gravity: ['First Flip', 'Gravity Master', 'Time Lord'],
  beatfall: ['First Beat', 'Rhythm Ace', 'Beat God'],
  drift: ['First Drift', 'Turbo Star', 'Apex Champion'],
  defender: ['First Wave', 'Ace Pilot', 'Galaxy Guardian'],
  halo: ['First Bout', 'Ring King', 'Halo Immortal'],
  lastlight: ['First Dawn', 'Light Keeper', 'Last Survivor'],
  citadel: ['First Wall', 'Siege Breaker', 'Citadel Lord'],
};

const perGameAchievements = [];
for (const g of GAMES) {
  const [t1, t2, t3] = GAME_THRESHOLDS[g.id];
  const names = GAME_ACH_NAMES[g.id];
  perGameAchievements.push(
    A(`${g.id}-first`, g.id, names[0], `Play your first run of ${g.title}.`, 'Common',
      (s) => perGameRuns(s, g.id) >= 1),
    A(`${g.id}-score1`, g.id, names[1], `Score ${t1.toLocaleString()} in ${g.title}.`, 'Common',
      (s) => perGameBest(s, g.id) >= t1),
    A(`${g.id}-score2`, g.id, names[2], `Score ${t2.toLocaleString()} in ${g.title}.`, 'Rare',
      (s) => perGameBest(s, g.id) >= t2),
    A(`${g.id}-runs10`, g.id, `${g.title} Regular`, `Play 10 runs of ${g.title}.`, 'Epic',
      (s) => perGameRuns(s, g.id) >= 10),
  );
}

// Cross-game + meta achievements.
const META_ACHIEVEMENTS = [
  A('meta-first-run', 'meta', 'Welcome to ARCADIA', 'Finish your first run.', 'Common', (s) => totalRuns(s) >= 1),
  A('meta-10-runs', 'meta', 'Getting Warmed Up', 'Finish 10 runs.', 'Common', (s) => totalRuns(s) >= 10),
  A('meta-50-runs', 'meta', 'Marathon Runner', 'Finish 50 runs.', 'Rare', (s) => totalRuns(s) >= 50),
  A('meta-100-runs', 'meta', 'Century Club', 'Finish 100 runs.', 'Epic', (s) => totalRuns(s) >= 100),
  A('meta-250-runs', 'meta', 'Arcade Addict', 'Finish 250 runs.', 'Legendary', (s) => totalRuns(s) >= 250),
  A('meta-level-10', 'meta', 'Rising Star', 'Reach level 10.', 'Rare', (s) => level(s) >= 10),
  A('meta-level-25', 'meta', 'Arcade Regular', 'Reach level 25.', 'Epic', (s) => level(s) >= 25),
  A('meta-level-50', 'meta', 'Neon Legend', 'Reach level 50.', 'Legendary', (s) => level(s) >= 50),
  A('meta-level-75', 'meta', 'Hall of Famer', 'Reach level 75.', 'Legendary', (s) => level(s) >= 75),
  A('meta-season-10', 'meta', 'Season Starter', 'Reach season tier 10.', 'Rare', (s) => (s.meta.seasonTier || 0) >= 10),
  A('meta-season-25', 'meta', 'Season Grinder', 'Reach season tier 25.', 'Epic', (s) => (s.meta.seasonTier || 0) >= 25),
  A('meta-season-50', 'meta', 'Season Master', 'Reach season tier 50.', 'Legendary', (s) => (s.meta.seasonTier || 0) >= 50),
  A('meta-streak-3', 'meta', 'Three in a Row', 'Log in 3 days in a row.', 'Common', (s) => (s.meta.streak || 0) >= 3),
  A('meta-streak-7', 'meta', 'Weekly Warrior', 'Log in 7 days in a row.', 'Epic', (s) => (s.meta.streak || 0) >= 7),
  A('meta-all10-day', 'meta', 'Full Tour', 'Play all 10 games in one day.', 'Legendary',
    (s) => (s.meta.stats.gamesToday && s.meta.stats.gamesToday.games ? s.meta.stats.gamesToday.games.length : 0) >= 10),
  A('meta-1000-shards-day', 'meta', 'Shard Hoarder', 'Earn 1,000 Shards in one day.', 'Epic',
    (s) => {
      const today = new Date();
      const p = (n) => String(n).padStart(2, '0');
      const key = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
      return ((s.meta.stats.shardsByDay || {})[key] || 0) >= 1000;
    }),
  A('meta-win3-row', 'meta', 'Hat Trick', 'Win 3 different games in a row.', 'Epic',
    (s) => {
      const h = s.meta.runHistory || [];
      const wins = h.filter((r) => r.victory).slice(0, 3);
      return wins.length === 3 && new Set(wins.map((r) => r.gameId)).size === 3;
    }),
  A('meta-shop-first', 'meta', 'First Purchase', 'Buy your first shop item.', 'Common', (s) => (s.meta.stats.shopBuys || 0) >= 1),
  A('meta-shop-5', 'meta', 'Big Spender', 'Buy 5 shop items.', 'Rare', (s) => (s.meta.stats.shopBuys || 0) >= 5),
  A('meta-shop-15', 'meta', 'Collector', 'Buy 15 shop items.', 'Epic', (s) => (s.meta.stats.shopBuys || 0) >= 15),
  A('meta-daily-first', 'meta', 'Daily Grinder', 'Complete your first daily challenge.', 'Common',
    (s) => Object.values(s.meta.dailies || {}).some((d) => Object.keys(d).length > 0)),
  A('meta-daily-7', 'meta', 'Daily Devotee', 'Complete 7 daily challenges.', 'Rare',
    (s) => Object.values(s.meta.dailies || {}).reduce((n, d) => n + Object.keys(d).length, 0) >= 7),
  A('meta-weekly-first', 'meta', 'Weekly Warrior II', 'Complete a weekly challenge.', 'Rare',
    (s) => Object.values(s.meta.weekly || {}).some((d) => Object.keys(d).length > 0)),
  A('meta-quest-first', 'meta', 'Quest Accepted', 'Complete your first quest.', 'Common',
    (s) => Object.values(s.meta.quests || {}).some((q) => q.done)),
  A('meta-quest-10', 'meta', 'Quest Master', 'Complete 10 quests.', 'Epic',
    (s) => Object.values(s.meta.quests || {}).filter((q) => q.done).length >= 10),
  A('meta-playtime-1h', 'meta', 'One Hour In', 'Play for 60 minutes total.', 'Common', (s) => playtimeMin(s) >= 60),
  A('meta-playtime-10h', 'meta', 'Ten Hour Club', 'Play for 10 hours total.', 'Epic', (s) => playtimeMin(s) >= 600),
  A('meta-playtime-50h', 'meta', 'Arcade Resident', 'Play for 50 hours total.', 'Legendary', (s) => playtimeMin(s) >= 3000),
  A('meta-mastery', 'meta', 'Jack of All Trades', 'Play every game at least 3 times.', 'Rare',
    (s) => GAMES.every((g) => perGameRuns(s, g.id) >= 3)),
  A('meta-completionist', 'meta', 'Completionist', 'Play every game at least 10 times.', 'Legendary',
    (s) => GAMES.every((g) => perGameRuns(s, g.id) >= 10)),
  A('meta-first-pb', 'meta', 'Personal Best', 'Beat a personal best.', 'Common',
    (s) => Object.values(s.meta.stats.perGame || {}).some((p) => (p.best || 0) > 0)),
  A('meta-avatar', 'meta', 'New Look', 'Change your avatar.', 'Common',
    (s) => (activeProfile(s).avatar || 0) !== 0),
  A('meta-slot2', 'meta', 'Second Life', 'Create a second profile slot.', 'Rare',
    (s) => !!s.slots[1]),
  A('meta-leaderboard', 'meta', 'On the Board', 'Appear on any leaderboard.', 'Common',
    (s) => Object.values(s.meta.leaderboards || {}).some((b) => b.length > 0)),
  A('meta-season-xp', 'meta', 'Seasoned Player', 'Earn 5,000 season XP in total.', 'Rare',
    (s) => ((s.meta.seasonTier || 0) * 250 + (s.meta.seasonXP || 0)) >= 5000),
  A('meta-first-win', 'meta', 'First Victory', 'Win a game for the first time.', 'Common',
    (s) => (s.meta.runHistory || []).some((r) => r.victory)),
  A('meta-shards-1000-total', 'meta', 'Shard Earner', 'Earn 1,000 Shards in total.', 'Rare',
    (s) => (s.meta.stats.shardsEarned || 0) >= 1000),
  A('meta-rich', 'meta', 'Shard Millionaire', 'Hold 5,000 Shards at once.', 'Epic',
    (s) => (activeProfile(s).shards || 0) >= 5000),
  A('meta-ach-10', 'meta', 'Achievement Hunter', 'Unlock 10 achievements.', 'Rare',
    (s) => Object.keys(s.meta.achievements || {}).length >= 10),
  A('meta-ach-25', 'meta', 'Trophy Case', 'Unlock 25 achievements.', 'Epic',
    (s) => Object.keys(s.meta.achievements || {}).length >= 25),
  A('meta-ach-50', 'meta', 'Hall of Fame', 'Unlock 50 achievements.', 'Legendary',
    (s) => Object.keys(s.meta.achievements || {}).length >= 50),
];

export const ACHIEVEMENTS = [...perGameAchievements, ...META_ACHIEVEMENTS];

export function getAchievement(id) {
  return ACHIEVEMENTS.find((a) => a.id === id) || null;
}

export function isUnlocked(save, id) {
  return !!save.meta.achievements[id];
}

export function unlockedCount(save) {
  return Object.keys(save.meta.achievements || {}).length;
}

// Scan unlockable achievements; unlock any whose check passes.
// Emits bus 'achievement' and returns the newly unlocked list.
export function checkAchievements(save, eventBus = bus) {
  const unlocked = [];
  for (const ach of ACHIEVEMENTS) {
    if (save.meta.achievements[ach.id]) continue;
    let ok = false;
    try { ok = !!ach.check(save); } catch (e) { ok = false; }
    if (ok) {
      save.meta.achievements[ach.id] = Date.now();
      unlocked.push(ach);
      eventBus.emit('achievement', { achievement: ach });
    }
  }
  return unlocked;
}

// Event-driven unlock helper (for checks that don't fit a save scan).
export function unlockAchievement(save, id, eventBus = bus) {
  if (save.meta.achievements[id]) return false;
  const ach = getAchievement(id);
  if (!ach) return false;
  save.meta.achievements[id] = Date.now();
  eventBus.emit('achievement', { achievement: ach });
  return true;
}
