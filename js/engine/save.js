// save.js — Versioned localStorage save for ARCADIA.
// All access is try/catch-guarded; a corrupt save is backed up and replaced
// with a fresh one instead of crashing. Games never touch localStorage
// directly — they use the save object passed in options.
import { todayStr } from './rng.js';

export const SAVE_VERSION = 3;
export const SAVE_KEY = 'arcadia.save.v3';
const CORRUPT_KEY = 'arcadia.save.corrupt';

function memStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, v); },
    removeItem: (k) => { m.delete(k); },
  };
}

function storage() {
  try {
    if (typeof localStorage !== 'undefined') {
      const t = '__arcadia_test__';
      localStorage.setItem(t, '1');
      localStorage.removeItem(t);
      return localStorage;
    }
  } catch (e) { /* private mode / blocked */ }
  return memStore();
}

export function newSave() {
  return {
    version: SAVE_VERSION,
    slots: [
      { name: 'Player', avatar: 0, level: 1, xp: 0, shards: 0, createdAt: Date.now() },
      null, null,
    ],
    activeSlot: 0,
    settings: {
      master: 0.8, music: 0.7, sfx: 0.8, muted: false,
      shake: true, reducedMotion: false, colorblind: 'none',
      bindings: {}, touchLayout: 'default', gamepad: true,
      latencyMs: 0, visualOffsetMs: 0, rubberBand: true,
    },
    meta: {
      seasonTier: 0, seasonXP: 0,
      streak: 0, lastLogin: '',
      achievements: {},           // id -> timestamp
      mastery: {},                // gameId -> { rank, xp, challenges: {id: true} }
      unlocks: { skins: [], costumes: [], musicPacks: [], noteSkins: [],
        trails: [], frames: [], themes: [] },
      dailies: {},                // date -> { id: true }
      weekly: {},                 // weekKey -> { id: true }
      stats: { playtimeSec: 0, runs: 0, perGame: {}, heatmap: {} },
      leaderboards: {},           // modeKey -> [{ name, score, date }] (max 10)
      runHistory: [],             // [{ gameId, score, seed, date }] (max 50)
    },
    games: {},                    // gameId -> per-game save blob
  };
}

function migrate(save) {
  // v1 -> v2: add season track + dailies.
  if (save.version < 2) {
    save.meta = save.meta || {};
    save.meta.seasonTier = 0; save.meta.seasonXP = 0;
    save.meta.dailies = {}; save.meta.weekly = {};
    save.version = 2;
  }
  // v2 -> v3: add streak, heatmap, runHistory, leaderboards.
  if (save.version < 3) {
    save.meta.streak = 0; save.meta.lastLogin = '';
    save.meta.stats = save.meta.stats || { playtimeSec: 0, runs: 0, perGame: {}, heatmap: {} };
    save.meta.leaderboards = {}; save.meta.runHistory = [];
    save.version = 3;
  }
  return save;
}

function validate(save) {
  if (!save || typeof save !== 'object') return false;
  if (!Array.isArray(save.slots) || save.slots.length !== 3) return false;
  if (!save.settings || !save.meta || !save.games) return false;
  if (typeof save.version !== 'number') return false;
  return true;
}

export function loadSave() {
  const store = storage();
  let raw = null;
  try { raw = store.getItem(SAVE_KEY); } catch (e) { raw = null; }
  if (!raw) return newSave();
  try {
    const parsed = JSON.parse(raw);
    if (!validate(parsed)) throw new Error('invalid schema');
    return migrate(parsed);
  } catch (e) {
    // Back up the corrupt blob, start fresh, and let the UI toast about it.
    try { store.setItem(CORRUPT_KEY, raw); } catch (e2) { /* ignore */ }
    const fresh = newSave();
    fresh._corruptRecovered = true;
    return fresh;
  }
}

let writeTimer = null;
export function writeSave(save) {
  // Debounced write so per-frame XP updates don't hammer storage.
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    try { storage().setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ }
  }, 150);
}

export function writeSaveNow(save) {
  try { storage().setItem(SAVE_KEY, JSON.stringify(save)); return true; }
  catch (e) { return false; }
}

export function exportSave(save) {
  return JSON.stringify(save, null, 2);
}

export function importSave(json) {
  try {
    const parsed = JSON.parse(json);
    if (!validate(parsed)) return { ok: false, error: 'Not a valid ARCADIA save file.' };
    const migrated = migrate(parsed);
    writeSaveNow(migrated);
    return { ok: true, save: migrated };
  } catch (e) {
    return { ok: false, error: 'Could not parse that file.' };
  }
}

export function resetSave() {
  try { storage().removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  return newSave();
}

export function activeProfile(save) {
  return save.slots[save.activeSlot] || save.slots[0];
}

// XP curve: level n needs 100 + (n-1)*50 XP. Returns { level, xpIntoLevel, xpForLevel }.
export function levelFor(totalXp) {
  let level = 1, need = 100, remaining = totalXp;
  while (remaining >= need && level < 100) {
    remaining -= need; level++; need = 100 + (level - 1) * 50;
  }
  return { level: Math.min(level, 100), xpIntoLevel: remaining, xpForLevel: need };
}

// Daily login streak bookkeeping. Call once per boot.
export function touchLogin(save) {
  const today = todayStr();
  const meta = save.meta;
  if (meta.lastLogin === today) return { streak: meta.streak, isNewDay: false };
  const y = new Date(); y.setDate(y.getDate() - 1);
  const yesterday = todayStr(y);
  meta.streak = (meta.lastLogin === yesterday) ? meta.streak + 1 : 1;
  meta.lastLogin = today;
  return { streak: meta.streak, isNewDay: true };
}

export { todayStr };
