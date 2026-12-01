// shell.js — header rendering: Shards + level badge, nav state, mini audio
// control, Continue / Random game helpers, featured-game rotation.
import { GAMES } from '../engine/registry.js';
import { activeProfile, levelFor } from '../engine/save.js';
import { balance } from '../meta/currency.js';
import { bus } from '../engine/bus.js';

export function featuredGame(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 0);
  const doy = Math.floor((date - start) / 86400000);
  return GAMES[doy % GAMES.length];
}

export function continueTarget(save) {
  const last = (save.meta.runHistory || [])[0];
  return last ? `#/game/${last.gameId}` : '#/';
}

export function continueLabel(save) {
  const last = (save.meta.runHistory || [])[0];
  if (!last) return 'Play a game';
  const g = GAMES.find((x) => x.id === last.gameId);
  return `Continue: ${g ? g.title : last.gameId}`;
}

export function randomGameUrl() {
  return `#/game/${GAMES[Math.floor(Math.random() * GAMES.length)].id}`;
}

export function refreshHeader(save) {
  const shardsEl = document.getElementById('shards-balance');
  if (shardsEl) shardsEl.textContent = `◆ ${balance(save).toLocaleString()}`;
  const badge = document.getElementById('level-badge');
  if (badge) {
    const { level } = levelFor(activeProfile(save).xp || 0);
    badge.textContent = `Lv ${level}`;
  }
}

export function setActiveNav() {
  const hash = location.hash || '#/';
  const map = {
    '#/': 'home', '#/profile': 'profile', '#/shop': 'shop', '#/season': 'season',
    '#/achievements': 'achievements', '#/stats': 'stats', '#/settings': 'settings',
  };
  let key = 'home';
  if (hash.startsWith('#/game')) key = 'home';
  else if (map[hash.split('?')[0]]) key = map[hash.split('?')[0]];
  document.querySelectorAll('.main-nav a').forEach((a) => {
    a.classList.toggle('active', a.dataset.nav === key);
  });
}

// Wire header controls once at boot. Returns a cleanup function.
export function renderShell(ctx) {
  const { save, audio, bus: b } = ctx;
  refreshHeader(save);
  setActiveNav();

  const toggle = document.getElementById('audio-toggle');
  const vol = document.getElementById('audio-volume');
  let musicPlaying = false;

  function syncToggle() {
    if (!toggle) return;
    toggle.textContent = musicPlaying ? '⏸' : '▶';
    toggle.setAttribute('aria-pressed', String(musicPlaying));
  }
  function onToggle() {
    if (!audio.ready) return;
    if (musicPlaying) { audio.music.stop(); musicPlaying = false; }
    else { audio.music.start('menu'); musicPlaying = true; }
    syncToggle();
  }
  function onVolume() {
    const v = Number(vol.value) / 100;
    save.settings.music = v;
    audio.setVolume({ music: v });
  }
  if (toggle) toggle.addEventListener('click', onToggle);
  if (vol) {
    vol.value = String(Math.round((save.settings.music ?? 0.7) * 100));
    vol.addEventListener('input', onVolume);
  }
  const offXp = b.on('xp', () => refreshHeader(save));
  const offShards = b.on('shards', () => refreshHeader(save));
  const onHash = () => setActiveNav();
  window.addEventListener('hashchange', onHash);
  syncToggle();

  return () => {
    if (toggle) toggle.removeEventListener('click', onToggle);
    if (vol) vol.removeEventListener('input', onVolume);
    offXp(); offShards();
    window.removeEventListener('hashchange', onHash);
  };
}

// Expose music state so main.js can sync the toggle after unlock.
export function setMusicPlaying(playing) {
  const toggle = document.getElementById('audio-toggle');
  if (!toggle) return;
  toggle.textContent = playing ? '⏸' : '▶';
  toggle.setAttribute('aria-pressed', String(playing));
}
