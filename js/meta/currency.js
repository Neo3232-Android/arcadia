// currency.js — Shards (soft currency), shop inventory, buy/equip.
import { activeProfile } from '../engine/save.js';
import { bus } from '../engine/bus.js';
import { todayStr } from '../engine/rng.js';

// Category -> unlocks array key in save.meta.unlocks.
export const CATEGORY_KEY = {
  themes: 'themes', serpent: 'skins', ship: 'skins', paddle: 'skins',
  car: 'skins', fighter: 'costumes', note: 'noteSkins',
  trail: 'trails', frame: 'frames', music: 'musicPacks',
};

const C = (id, name, category, price, color, icon) => ({ id, name, category, price, color, icon });

export const SHOP_ITEMS = [
  // themes (4)
  C('theme-midnight', 'Midnight Neon', 'themes', 300, '#22d3ee', '🌌'),
  C('theme-sunset', 'Sunset Arcade', 'themes', 400, '#f472b6', '🌇'),
  C('theme-toxic', 'Toxic Lime', 'themes', 500, '#a3e635', '☣️'),
  C('theme-royal', 'Royal Violet', 'themes', 800, '#a78bfa', '👑'),
  // serpent skins (4)
  C('serpent-venom', 'Venom Coil', 'serpent', 150, '#a3e635', '🐍'),
  C('serpent-ember', 'Ember Coil', 'serpent', 250, '#fb7185', '🔥'),
  C('serpent-frost', 'Frost Coil', 'serpent', 250, '#22d3ee', '❄️'),
  C('serpent-gold', 'Golden Coil', 'serpent', 500, '#fbbf24', '✨'),
  // ship skins (4)
  C('ship-comet', 'Comet Interceptor', 'ship', 200, '#38bdf8', '🚀'),
  C('ship-phantom', 'Phantom Wing', 'ship', 350, '#a78bfa', '👻'),
  C('ship-solar', 'Solar Flare', 'ship', 350, '#fbbf24', '☀️'),
  C('ship-void', 'Void Reaper', 'ship', 600, '#f87171', '🌑'),
  // paddle skins (4)
  C('paddle-volt', 'Volt Paddle', 'paddle', 150, '#22d3ee', '⚡'),
  C('paddle-blaze', 'Blaze Paddle', 'paddle', 250, '#fb7185', '🔥'),
  C('paddle-royal', 'Royal Paddle', 'paddle', 400, '#a78bfa', '♛'),
  C('paddle-shadow', 'Shadow Paddle', 'paddle', 400, '#94a3b8', '🌒'),
  // car skins (4)
  C('car-turbo', 'Turbo Stripe', 'car', 200, '#fb7185', '🏎️'),
  C('car-neon', 'Neon Nights', 'car', 300, '#f472b6', '🌃'),
  C('car-chrome', 'Chrome Bullet', 'car', 450, '#e2e8f0', '💠'),
  C('car-apex', 'Apex Gold', 'car', 700, '#fbbf24', '🏆'),
  // fighter costumes (4)
  C('fighter-street', 'Street Legend', 'fighter', 400, '#f87171', '🥊'),
  C('fighter-cyber', 'Cyber Ronin', 'fighter', 500, '#22d3ee', '🤖'),
  C('fighter-ember', 'Ember Monk', 'fighter', 500, '#fb7185', '🧘'),
  C('fighter-halo', 'Halo Champion', 'fighter', 900, '#fbbf24', '😇'),
  // note skins (4)
  C('note-gem', 'Gem Notes', 'note', 200, '#a78bfa', '💎'),
  C('note-flame', 'Flame Notes', 'note', 250, '#fb7185', '🔥'),
  C('note-bubble', 'Bubble Notes', 'note', 250, '#22d3ee', '🫧'),
  C('note-star', 'Star Notes', 'note', 400, '#fbbf24', '⭐'),
  // particle trails (4)
  C('trail-spark', 'Spark Trail', 'trail', 150, '#fbbf24', '✦'),
  C('trail-comet', 'Comet Trail', 'trail', 250, '#22d3ee', '☄️'),
  C('trail-ember', 'Ember Trail', 'trail', 250, '#fb7185', '🔥'),
  C('trail-rainbow', 'Rainbow Trail', 'trail', 600, '#f472b6', '🌈'),
  // UI frames (4)
  C('frame-bronze', 'Bronze Frame', 'frame', 150, '#d97706', '🖼️'),
  C('frame-silver', 'Silver Frame', 'frame', 300, '#cbd5e1', '🖼️'),
  C('frame-gold', 'Gold Frame', 'frame', 500, '#fbbf24', '🖼️'),
  C('frame-neon', 'Neon Frame', 'frame', 650, '#22d3ee', '🖼️'),
  // music packs (4)
  C('music-synthwave', 'Synthwave Nights', 'music', 600, '#f472b6', '🎵'),
  C('music-chiptune', 'Chiptune Classics', 'music', 600, '#a3e635', '🎮'),
  C('music-lofi', 'Lo-Fi Arcade', 'music', 600, '#a78bfa', '🎧'),
  C('music-epic', 'Epic Boss Themes', 'music', 900, '#f87171', '🎺'),
];

export function getItem(id) {
  return SHOP_ITEMS.find((i) => i.id === id) || null;
}

export function balance(save) {
  return activeProfile(save).shards || 0;
}

function trackDailyShards(save, amount) {
  const st = save.meta.stats;
  st.shardsByDay = st.shardsByDay || {};
  const today = todayStr();
  st.shardsByDay[today] = (st.shardsByDay[today] || 0) + amount;
  st.shardsEarned = (st.shardsEarned || 0) + amount;
}

export function earn(save, amount, reason = 'play') {
  const p = activeProfile(save);
  const n = Math.max(0, Math.round(amount));
  p.shards = (p.shards || 0) + n;
  if (n > 0) {
    trackDailyShards(save, n);
    bus.emit('shards', { delta: n, reason, balance: p.shards });
  }
  return p.shards;
}

export function spend(save, amount) {
  const p = activeProfile(save);
  const n = Math.round(amount);
  if ((p.shards || 0) < n) return false;
  p.shards -= n;
  bus.emit('shards', { delta: -n, reason: 'purchase', balance: p.shards });
  return true;
}

export function isOwned(save, itemId) {
  const item = getItem(itemId);
  if (!item) return false;
  const key = CATEGORY_KEY[item.category];
  return (save.meta.unlocks[key] || []).includes(itemId);
}

export function ownedItems(save) {
  return SHOP_ITEMS.filter((i) => isOwned(save, i.id));
}

export function buy(save, itemId) {
  const item = getItem(itemId);
  if (!item) return { ok: false, error: 'Unknown item.' };
  if (isOwned(save, itemId)) return { ok: false, error: 'Already owned.' };
  if (!spend(save, item.price)) return { ok: false, error: 'Not enough Shards.' };
  const key = CATEGORY_KEY[item.category];
  save.meta.unlocks[key] = save.meta.unlocks[key] || [];
  save.meta.unlocks[key].push(itemId);
  save.meta.stats.shopBuys = (save.meta.stats.shopBuys || 0) + 1;
  bus.emit('purchase', { item });
  return { ok: true, item };
}

export function equip(save, itemId) {
  const item = getItem(itemId);
  if (!item) return false;
  if (!isOwned(save, itemId)) return false;
  save.meta.equipped = save.meta.equipped || {};
  save.meta.equipped[item.category] = itemId;
  return true;
}

export function equipped(save, category) {
  return (save.meta.equipped || {})[category] || null;
}
