// main.js — ARCADIA boot: save load, audio, toasts, router, shell, unlock overlay.
import { loadSave, writeSave, writeSaveNow, touchLogin } from './engine/save.js';
import { createAudio } from './engine/audio.js';
import { createToasts } from './engine/toast.js';
import { bus } from './engine/bus.js';
import { initRouter } from './ui/router.js';
import { renderShell, setMusicPlaying } from './ui/shell.js';
import { renderLanding, renderProfile, renderShop, renderSeason, renderAchievements, renderStats, renderNotFound } from './ui/pages.js';
import { mountGame } from './ui/gamepage.js';
import { renderSettings } from './ui/settings.js';
import { checkAchievements } from './meta/achievements.js';
import { streakReward } from './meta/dailies.js';
import { earn } from './meta/currency.js';

const save = loadSave();
const audio = createAudio();
const toasts = createToasts(document.getElementById('toasts'));
const outlet = document.getElementById('outlet');

let currentGame = null;
let pageCleanup = null;
let audioUnlocked = false;

const ctx = {
  save,
  audio,
  toasts,
  bus,
  outlet,
  navigate: (hash) => { location.hash = hash; },
};

function applySettings() {
  audio.setVolume({
    master: save.settings.master ?? 0.8,
    music: save.settings.music ?? 0.7,
    sfx: save.settings.sfx ?? 0.8,
    muted: !!save.settings.muted,
  });
  document.body.classList.toggle('reduced-motion', !!save.settings.reducedMotion);
  document.body.classList.remove('colorblind-deuteranopia', 'colorblind-protanopia', 'colorblind-tritanopia');
  if (save.settings.colorblind && save.settings.colorblind !== 'none') {
    document.body.classList.add(`colorblind-${save.settings.colorblind}`);
  }
}

applySettings();

// Corrupt-save recovery notice.
if (save._corruptRecovered) {
  delete save._corruptRecovered;
  toasts.show({
    title: 'Save was corrupted — started fresh',
    text: 'Old data backed up in this browser.',
    type: 'error',
    ms: 7000,
  });
  writeSaveNow(save);
}

// Daily login streak.
const login = touchLogin(save);
if (login.isNewDay) {
  if (login.streak > 1) {
    const reward = streakReward(login.streak);
    earn(save, reward, `Login streak day ${login.streak}`);
    toasts.show({
      title: `🔥 ${login.streak}-day streak!`,
      text: `+${reward} Shards for coming back.`,
      type: 'reward',
    });
  } else {
    toasts.show({ title: 'Welcome back to ARCADIA', text: 'Day 1 of your streak.', type: 'info' });
  }
  writeSave(save);
}

// Bus -> toast wiring (achievements, quests, dailies).
bus.on('achievement', ({ achievement }) => {
  if (!achievement) return;
  audio.sfx('achievement');
  toasts.show({
    title: `🏆 Achievement: ${achievement.name}`,
    text: `${achievement.desc} · ${achievement.rarity}`,
    type: 'achievement',
    ms: 6000,
  });
});
bus.on('quest', ({ quest }) => {
  if (!quest) return;
  toasts.show({ title: 'Quest complete!', text: `${quest.name} — +${quest.reward} ◆`, type: 'reward', icon: '📜' });
});
bus.on('dailyDone', ({ id, reward }) => {
  toasts.show({ title: 'Daily challenge complete!', text: `+${reward} Shards`, type: 'reward', icon: '📅' });
});
bus.on('toast', (t) => { if (t) toasts.show(t); });

// Scan achievements once at boot (catches anything earned last session).
checkAchievements(save, bus);
writeSave(save);

// Shell (header, nav, mini audio).
renderShell(ctx);

// Audio unlock overlay: first gesture unlocks audio + starts menu music.
const overlay = document.getElementById('audio-unlock');
const unlockBtn = document.getElementById('unlock-audio');
const mutedBtn = document.getElementById('unlock-muted');
function unlock(startMusic) {
  if (audioUnlocked) return;
  audioUnlocked = true;
  audio.unlock();
  if (overlay) overlay.hidden = true;
  if (startMusic) {
    try { audio.music.start('menu'); } catch (e) { /* ignore */ }
    setMusicPlaying(true);
  }
}
if (unlockBtn) unlockBtn.addEventListener('click', () => unlock(true));
if (mutedBtn) {
  mutedBtn.addEventListener('click', () => {
    save.settings.muted = true;
    audio.setVolume({ muted: true });
    writeSave(save);
    unlock(false);
  });
}

// Router.
initRouter(
  {
    home: () => { pageCleanup = renderLanding(ctx); return pageCleanup; },
    game: (id, query) => {
      const p = mountGame(id, ctx, query);
      p.then((page) => { currentGame = page; });
      return () => { if (currentGame) { currentGame.destroy(); currentGame = null; } };
    },
    profile: () => renderProfile(ctx),
    shop: () => renderShop(ctx),
    season: () => renderSeason(ctx),
    achievements: () => renderAchievements(ctx),
    stats: () => renderStats(ctx),
    settings: () => renderSettings(ctx),
    notFound: () => renderNotFound(ctx),
  },
  {
    onLeave() {
      if (currentGame) {
        try { currentGame.destroy(); } catch (e) { /* ignore */ }
        currentGame = null;
      }
      if (pageCleanup) {
        try { pageCleanup(); } catch (e) { /* ignore */ }
        pageCleanup = null;
      }
    },
  },
);

// Auto-pause the active game when the tab hides or the window blurs.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && currentGame) currentGame.autoPause();
});
window.addEventListener('blur', () => {
  if (currentGame) currentGame.autoPause();
});
