// profile.js — profile slots, level, titles, procedural avatars.
import { activeProfile, levelFor } from '../engine/save.js';

export const LEVEL_TITLES = [
  { level: 1, title: 'Newcomer' },
  { level: 5, title: 'Rookie' },
  { level: 10, title: 'Rising Star' },
  { level: 25, title: 'Arcade Regular' },
  { level: 50, title: 'Neon Legend' },
  { level: 75, title: 'Hall of Famer' },
  { level: 100, title: 'Arcadia Immortal' },
];

export function getProfile(save) {
  return activeProfile(save);
}

export function profileLevel(save) {
  return levelFor(getProfile(save).xp || 0);
}

export function titleForLevel(level) {
  let best = LEVEL_TITLES[0];
  for (const t of LEVEL_TITLES) if (level >= t.level) best = t;
  return best.title;
}

export function unlockedTitles(level) {
  return LEVEL_TITLES.filter((t) => level >= t.level);
}

export function nextTitle(level) {
  return LEVEL_TITLES.find((t) => t.level > level) || null;
}

// Add XP to the active profile. Returns { leveledUp, level, prevLevel }.
export function addXP(save, amount) {
  const p = getProfile(save);
  const prev = levelFor(p.xp || 0).level;
  p.xp = (p.xp || 0) + Math.max(0, Math.round(amount));
  const level = levelFor(p.xp).level;
  return { leveledUp: level > prev, level, prevLevel: prev };
}

export function switchSlot(save, index) {
  if (index < 0 || index > 2 || !save.slots[index]) return false;
  save.activeSlot = index;
  return true;
}

export function createSlot(save, index, name) {
  if (index < 0 || index > 2 || save.slots[index]) return false;
  save.slots[index] = {
    name: (name || 'Player').slice(0, 20) || 'Player',
    avatar: index * 3, level: 1, xp: 0, shards: 0, createdAt: Date.now(),
  };
  return true;
}

export function renameProfile(save, name) {
  const p = getProfile(save);
  p.name = (name || 'Player').slice(0, 20) || 'Player';
}

export function setAvatar(save, index) {
  const p = getProfile(save);
  p.avatar = ((index % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT;
}

// ---- procedural avatars: 4 shapes x 3 palettes = 12 variants ----
export const AVATAR_COLORS = ['#22d3ee', '#f472b6', '#a3e635', '#fbbf24', '#a78bfa', '#fb7185', '#34d399', '#38bdf8'];
export const AVATAR_SHAPES = ['circle', 'triangle', 'square', 'diamond'];
export const AVATAR_COUNT = AVATAR_SHAPES.length * 3;

export function avatarParts(index) {
  const i = ((index % AVATAR_COUNT) + AVATAR_COUNT) % AVATAR_COUNT;
  return {
    shape: AVATAR_SHAPES[i % AVATAR_SHAPES.length],
    color: AVATAR_COLORS[i % AVATAR_COLORS.length],
    accent: AVATAR_COLORS[(i + 3) % AVATAR_COLORS.length],
    bg: AVATAR_COLORS[(i + 5) % AVATAR_COLORS.length],
  };
}

export function drawAvatar(canvas, index, size = 96) {
  if (!canvas) return;
  const dpr = 1;
  canvas.width = size * dpr; canvas.height = size * dpr;
  canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
  const ctx = canvas.getContext('2d');
  const { shape, color, accent, bg } = avatarParts(index);
  const s = size;
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = '#0c0e1d';
  ctx.fillRect(0, 0, s, s);
  // background dots
  ctx.fillStyle = bg; ctx.globalAlpha = 0.25;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(((index * 37 + i * 53) % 80) + 8, ((index * 19 + i * 41) % 80) + 8, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // main shape
  ctx.fillStyle = color;
  ctx.strokeStyle = accent; ctx.lineWidth = 3;
  const cx = s / 2, cy = s / 2, r = s * 0.3;
  ctx.beginPath();
  if (shape === 'circle') ctx.arc(cx, cy, r, 0, Math.PI * 2);
  else if (shape === 'triangle') { ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy + r * 0.8); ctx.lineTo(cx - r, cy + r * 0.8); ctx.closePath(); }
  else if (shape === 'square') ctx.rect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7);
  else { ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath(); }
  ctx.fill(); ctx.stroke();
  // eyes
  ctx.fillStyle = '#070812';
  ctx.beginPath(); ctx.arc(cx - r * 0.35, cy - r * 0.1, r * 0.14, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + r * 0.35, cy - r * 0.1, r * 0.14, 0, Math.PI * 2); ctx.fill();
  // smile
  ctx.strokeStyle = '#070812'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(cx, cy + r * 0.15, r * 0.4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
}
