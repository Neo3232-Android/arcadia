// season.js — 50-tier season track, advanced by XP, rewards are cosmetics + Shards.
import { earn } from './currency.js';

export const SEASON_TIERS = 50;
export const SEASON_XP_PER_TIER = 250;

const SKIN_NAMES = [
  'Serpent: Aurora Coil', 'Ship: Starlight Wing', 'Paddle: Prism Paddle',
  'Car: Midnight Racer', 'Fighter: Neon Ronin', 'Trail: Aurora Trail',
  'Frame: Crystal Frame', 'Note: Aurora Notes', 'Serpent: Void Coil',
  'Ship: Eclipse Wing',
];
const TITLE_NAMES = [
  'Seasoned', 'Tier Hunter', 'Neon Runner', 'Arcade Veteran', 'Season Master',
];

function rewardForTier(tier) {
  if (tier % 10 === 0) return { tier, type: 'title', name: TITLE_NAMES[tier / 10 - 1] || `Season ${tier} Champion` };
  if (tier % 5 === 0) return { tier, type: 'skin', name: SKIN_NAMES[(tier / 5 - 1) % SKIN_NAMES.length] };
  if (tier % 3 === 0) return { tier, type: 'frame', name: `Season ${tier} Frame` };
  return { tier, type: 'shards', amount: 50 + tier * 10 };
}

export const SEASON_REWARDS = Array.from({ length: SEASON_TIERS }, (_, i) => rewardForTier(i + 1));

export function seasonProgress(save) {
  return {
    tier: save.meta.seasonTier || 0,
    xp: save.meta.seasonXP || 0,
    xpPerTier: SEASON_XP_PER_TIER,
    next: nextReward(save),
  };
}

export function nextReward(save) {
  const tier = save.meta.seasonTier || 0;
  if (tier >= SEASON_TIERS) return null;
  return SEASON_REWARDS[tier]; // index = next tier - 1
}

function grantReward(save, reward) {
  save.meta.seasonClaimed = save.meta.seasonClaimed || [];
  if (save.meta.seasonClaimed.includes(reward.tier)) return false;
  save.meta.seasonClaimed.push(reward.tier);
  if (reward.type === 'shards') {
    earn(save, reward.amount, `Season tier ${reward.tier}`);
  } else if (reward.type === 'skin') {
    save.meta.unlocks.skins = save.meta.unlocks.skins || [];
    save.meta.unlocks.skins.push(`season-t${reward.tier}`);
  } else if (reward.type === 'frame') {
    save.meta.unlocks.frames = save.meta.unlocks.frames || [];
    save.meta.unlocks.frames.push(`season-t${reward.tier}`);
  } else if (reward.type === 'title') {
    save.meta.unlocks.titles = save.meta.unlocks.titles || [];
    save.meta.unlocks.titles.push(reward.name);
  }
  return true;
}

// Add season XP; auto-grants rewards for each tier crossed.
// Returns { tiersGained, rewards }.
export function addSeasonXP(save, amount) {
  const rewards = [];
  let tiersGained = 0;
  save.meta.seasonXP = (save.meta.seasonXP || 0) + Math.max(0, Math.round(amount));
  while ((save.meta.seasonTier || 0) < SEASON_TIERS && save.meta.seasonXP >= SEASON_XP_PER_TIER) {
    save.meta.seasonXP -= SEASON_XP_PER_TIER;
    save.meta.seasonTier = (save.meta.seasonTier || 0) + 1;
    tiersGained++;
    const reward = SEASON_REWARDS[save.meta.seasonTier - 1];
    if (grantReward(save, reward)) rewards.push(reward);
  }
  return { tiersGained, rewards };
}

// Manual claim (for rewards earned but not yet granted, e.g. after migration).
export function claimReward(save, tier) {
  if (tier < 1 || tier > SEASON_TIERS) return null;
  if ((save.meta.seasonTier || 0) < tier) return null;
  const reward = SEASON_REWARDS[tier - 1];
  return grantReward(save, reward) ? reward : null;
}

export function rewardLabel(reward) {
  if (!reward) return 'Season complete!';
  if (reward.type === 'shards') return `${reward.amount} Shards`;
  return reward.name;
}
