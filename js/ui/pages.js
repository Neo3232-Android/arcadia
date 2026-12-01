// pages.js — page renderers for ARCADIA (landing, profile, shop, season,
// achievements, stats, 404). Each renderer writes into ctx.outlet and
// returns a cleanup function (or undefined).
import { GAMES } from '../engine/registry.js';
import { writeSave, levelFor } from '../engine/save.js';
import { makeRng } from '../engine/rng.js';
import { bus } from '../engine/bus.js';
import {
  getProfile, profileLevel, titleForLevel, unlockedTitles, nextTitle,
  AVATAR_COUNT, drawAvatar, setAvatar, renameProfile, switchSlot, createSlot,
} from '../meta/profile.js';
import { SHOP_ITEMS, balance, isOwned, buy, equip, equipped } from '../meta/currency.js';
import { SEASON_REWARDS, seasonProgress, rewardLabel } from '../meta/season.js';
import { ACHIEVEMENTS, isUnlocked, unlockedCount } from '../meta/achievements.js';
import { getDailies, getWeekly, isDone, isWeeklyDone, complete, completeWeekly } from '../meta/dailies.js';
import { perGameChartData, heatmapData, totalPlaytimeMin, getLeaderboard } from '../meta/stats.js';

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function reducedMotion(save) {
  return save.settings.reducedMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ---------- landing ----------
export function renderLanding(ctx) {
  const { save, outlet } = ctx;
  const featured = featuredGameToday();
  const cleanups = [];
  const last = (save.meta.runHistory || [])[0];
  const lastGame = last ? GAMES.find((g) => g.id === last.gameId) : null;

  const page = el(`<div class="page">
    <section class="hero panel" aria-label="Welcome to ARCADIA">
      <canvas id="hero-canvas" aria-hidden="true"></canvas>
      <div class="hero-inner">
        <p class="hero-kicker">✦ 10 original games · free · offline · no ads</p>
        <h1>ARCADIA</h1>
        <p>Ten original arcade games. One profile. Shards, seasons, quests and achievements — all offline, all yours.</p>
        <div class="hero-actions">
          ${lastGame ? `<a class="btn btn-primary btn-lg" href="#/game/${lastGame.id}">▶ Continue: ${esc(lastGame.title)}</a>` : ''}
          <button class="btn btn-pink btn-lg" type="button" data-action="random">🎲 Random Game</button>
          <a class="btn btn-lg" href="#/season">Season Track</a>
        </div>
        <div class="hero-stats">
          <span><b>10</b>games</span>
          <span><b>81</b>achievements</span>
          <span><b>50</b>season tiers</span>
        </div>
      </div>
    </section>
    <div class="featured panel">
      <span class="tag">✦ Featured today</span>
      <strong>${esc(featured.title)}</strong>
      <span class="muted">${esc(featured.tagline)}</span>
      <a class="btn btn-sm btn-primary" href="#/game/${featured.id}">Play now</a>
    </div>
    <div class="filters" role="group" aria-label="Filter games">
      <label>Genre
        <select id="filter-genre" aria-label="Filter by genre">
          <option value="">All genres</option>
          ${[...new Set(GAMES.map((g) => g.genre))].map((g) => `<option value="${g}">${g}</option>`).join('')}
        </select>
      </label>
      <label>Session length
        <select id="filter-session" aria-label="Filter by session length">
          <option value="">Any length</option>
          <option value="short">Short (under 5 min)</option>
          <option value="medium">Medium (5–15 min)</option>
          <option value="long">Long (15+ min)</option>
        </select>
      </label>
    </div>
    <div class="game-grid" id="game-grid" role="list"></div>
    <div class="grid grid-2" style="margin-top:24px">
      <section class="panel" aria-label="Daily challenges">
        <h2>Daily Challenges</h2>
        <ul class="dailies-list" id="dailies-list"></ul>
        <p class="small muted" id="weekly-line"></p>
      </section>
      <section class="panel" aria-label="Your progress">
        <h2>Your Progress</h2>
        <div id="progress-summary"></div>
      </section>
    </div>
  </div>`);
  outlet.innerHTML = '';
  outlet.appendChild(page);

  // Hero starfield.
  const heroCanvas = page.querySelector('#hero-canvas');
  cleanups.push(startHero(heroCanvas, save));

  // Game cards.
  const grid = page.querySelector('#game-grid');
  function renderCards() {
    const genre = page.querySelector('#filter-genre').value;
    const session = page.querySelector('#filter-session').value;
    grid.innerHTML = '';
    for (const g of GAMES) {
      if (genre && g.genre !== genre) continue;
      if (session === 'short' && !g.session.startsWith('2') && !g.session.startsWith('3')) continue;
      if (session === 'medium' && !(g.session.includes('5') || g.session.includes('10') || g.session.includes('15'))) continue;
      if (session === 'long' && !g.session.includes('15') && !g.session.includes('20') && !g.session.includes('25')) continue;
      const pg = save.meta.stats.perGame[g.id] || {};
      const card = el(`<article class="panel game-card" role="listitem" style="--game-color:${g.color}">
        <canvas data-game="${g.id}" width="288" height="144" aria-hidden="true"></canvas>
        <div class="game-card-body">
          <h3 style="color:${g.color}">${esc(g.title)}</h3>
          <p class="tagline">${esc(g.tagline)}</p>
          <div class="meta-row">
            <span class="chip chip-genre">${esc(g.genre)}</span>
            <span class="chip">⏱ ${esc(g.session)}</span>
            ${pg.best ? `<span class="chip chip-best">Best ${pg.best.toLocaleString()}</span>` : ''}
            ${pg.runs ? `<span class="chip">${pg.runs} runs</span>` : ''}
          </div>
          <div class="card-actions">
            <a class="btn btn-primary" href="#/game/${g.id}">Play</a>
            <a class="btn" href="#/game/${g.id}?seed=daily">Daily seed</a>
          </div>
        </div>
      </article>`);
      grid.appendChild(card);
    }
    if (!grid.children.length) grid.innerHTML = '<p class="muted">No games match those filters.</p>';
    cleanups.push(startPreviews(grid, save));
  }
  page.querySelector('#filter-genre').addEventListener('change', renderCards);
  page.querySelector('#filter-session').addEventListener('change', renderCards);
  renderCards();

  page.querySelector('[data-action="random"]').addEventListener('click', () => {
    const g = GAMES[Math.floor(Math.random() * GAMES.length)];
    location.hash = `#/game/${g.id}`;
  });

  // Dailies panel.
  const dailiesEl = page.querySelector('#dailies-list');
  for (const d of getDailies()) {
    const done = isDone(save, d.id);
    const li = el(`<li>
      <span><strong>${esc(d.name)}</strong><br><span class="muted small">${esc(d.desc)} — ${d.reward} ◆</span></span>
      ${done ? '<span class="done">✓ Done</span>' : `<a class="btn btn-sm" href="${d.link}">Play</a>`}
    </li>`);
    dailiesEl.appendChild(li);
  }
  const weekly = getWeekly();
  const wkDone = isWeeklyDone(save, weekly.id);
  page.querySelector('#weekly-line').innerHTML =
    `<strong>Weekly:</strong> ${esc(weekly.desc)} — ${weekly.reward} ◆ ` +
    (wkDone ? '<span class="done">✓ Done</span>' : '');

  // Progress summary.
  const p = getProfile(save);
  const lvl = profileLevel(save);
  const prog = page.querySelector('#progress-summary');
  prog.innerHTML = `
    <p><strong>${esc(p.name)}</strong> — Level ${lvl.level} · ${esc(titleForLevel(lvl.level))}</p>
    <div class="progress" role="progressbar" aria-valuenow="${lvl.xpIntoLevel}" aria-valuemax="${lvl.xpForLevel}" aria-label="XP to next level">
      <span style="width:${Math.round((lvl.xpIntoLevel / lvl.xpForLevel) * 100)}%"></span>
    </div>
    <p class="small muted">${lvl.xpIntoLevel} / ${lvl.xpForLevel} XP to level ${lvl.level + 1}</p>
    <p>◆ <strong>${balance(save).toLocaleString()}</strong> Shards · 🔥 ${save.meta.streak || 0}-day streak · 🏆 ${unlockedCount(save)}/${ACHIEVEMENTS.length} achievements</p>
    <p class="small muted">Season tier ${save.meta.seasonTier || 0} / 50 · ${save.meta.stats.runs || 0} total runs · ${totalPlaytimeMin(save)} min played</p>`;

  return () => { for (const fn of cleanups) { try { fn(); } catch (e) { /* ignore */ } } };
}

function featuredGameToday() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const doy = Math.floor((now - start) / 86400000);
  return GAMES[doy % GAMES.length];
}

function startHero(canvas, save) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  // Backing store follows the hero's real box — the canvas is an absolute
  // background layer now, so its height is whatever the content needs
  // (no fixed 260px). Re-size on window resize; same seed, same sky.
  let w = 0, h = 0, stars = [];
  function size() {
    w = canvas.width = canvas.clientWidth || 800;
    h = canvas.height = canvas.clientHeight || 260;
    const rng = makeRng(1337);
    stars = Array.from({ length: 120 }, () => ({
      x: rng.range(0, w), y: rng.range(0, h), r: rng.range(0.6, 2.2),
      c: rng.pick(['#22d3ee', '#f472b6', '#a3e635', '#fbbf24', '#a78bfa', '#ffffff']),
      s: rng.range(0.2, 0.8), p: rng.range(0, Math.PI * 2),
    }));
  }
  size();
  window.addEventListener('resize', size);
  const unlisten = () => window.removeEventListener('resize', size);
  if (reducedMotion(save)) {
    drawStars(ctx, stars, 0, w, h);
    return unlisten;
  }
  let raf = 0; let t = 0;
  function frame() {
    t += 0.016;
    drawStars(ctx, stars, t, w, h);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return () => { cancelAnimationFrame(raf); unlisten(); };
}

function drawStars(ctx, stars, t, w, h) {
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0a0c1c'); g.addColorStop(1, '#141735');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  for (const s of stars) {
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * s.s + s.p));
    ctx.fillStyle = s.c;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// Lightweight animated previews — small canvases, NOT full games.
function startPreviews(grid, save) {
  const canvases = [...grid.querySelectorAll('canvas[data-game]')];
  if (!canvases.length) return () => {};
  const states = canvases.map((cv) => ({ cv, ctx: cv.getContext('2d'), id: cv.dataset.game, t: Math.random() * 10 }));
  if (reducedMotion(save)) {
    for (const s of states) drawPreview(s, 0);
    return () => {};
  }
  let raf = 0;
  function frame() {
    for (const s of states) { s.t += 0.016; drawPreview(s, s.t); }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

function drawPreview(s, t) {
  const { ctx, cv, id } = s;
  const w = cv.width, h = cv.height;
  const meta = GAMES.find((g) => g.id === id);
  const color = meta ? meta.color : '#22d3ee';
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0a0c1c'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = color;
  const cx = w / 2, cy = h / 2;
  switch (id) {
    case 'serpent': {
      for (let i = 0; i < 8; i++) {
        const x = cx + Math.sin(t * 2 - i * 0.5) * 70;
        const y = cy + Math.cos(t * 1.3 - i * 0.5) * 26;
        ctx.globalAlpha = 1 - i * 0.09;
        ctx.beginPath(); ctx.arc(x, y, 9 - i * 0.7, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.arc(cx + 80, cy - 20, 6, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'breaker': {
      ctx.globalAlpha = 0.9;
      for (let r = 0; r < 2; r++) for (let c = 0; c < 7; c++) {
        ctx.fillRect(24 + c * 36, 16 + r * 14, 30, 10);
      }
      ctx.globalAlpha = 1;
      const bx = cx + Math.sin(t * 2.4) * 90;
      const by = 60 + Math.abs(Math.sin(t * 2.4)) * 40;
      ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(bx - 32, h - 16, 64, 8);
      break;
    }
    case 'defender': {
      ctx.beginPath(); ctx.moveTo(cx, h - 30); ctx.lineTo(cx - 14, h - 8); ctx.lineTo(cx + 14, h - 8); ctx.closePath(); ctx.fill();
      for (let i = 0; i < 3; i++) {
        const by = ((t * 120 + i * 40) % 90);
        ctx.fillRect(cx - 2, h - 40 - by, 4, 12);
      }
      ctx.fillStyle = '#f87171';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(40 + i * 70 + Math.sin(t + i) * 8, 26, 8, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'paddle': {
      ctx.fillRect(16, cy - 26 + Math.sin(t * 3) * 20, 8, 52);
      ctx.fillRect(w - 24, cy - 26 + Math.cos(t * 2.6) * 20, 8, 52);
      const bx = cx + Math.sin(t * 3.2) * (w / 2 - 40);
      const by = cy + Math.cos(t * 2.2) * 30;
      ctx.beginPath(); ctx.arc(bx, by, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, h); ctx.stroke(); ctx.setLineDash([]);
      break;
    }
    case 'gravity': {
      const flip = Math.sin(t * 1.4) > 0;
      const y = flip ? 30 : h - 46;
      ctx.fillRect(cx - 12, y, 24, 16);
      ctx.fillStyle = '#fbbf24';
      for (let i = 0; i < 3; i++) ctx.fillRect(40 + i * 90, h - 24, 40, 8);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(cx + 60, 30 + Math.sin(t * 2) * 6, 6, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'beatfall': {
      for (let lane = 0; lane < 4; lane++) {
        const x = 60 + lane * 56;
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.strokeRect(x, 8, 44, h - 16);
        const ny = ((t * 90 + lane * 47) % (h + 20)) - 10;
        ctx.fillRect(x + 4, ny, 36, 12);
      }
      break;
    }
    case 'drift': {
      ctx.strokeStyle = color; ctx.lineWidth = 10; ctx.globalAlpha = 0.5;
      ctx.beginPath(); ctx.ellipse(cx, cy, 110, 38, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1; ctx.lineWidth = 1;
      const a = t * 1.2;
      const px = cx + Math.cos(a) * 110, py = cy + Math.sin(a) * 38;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'halo': {
      ctx.fillStyle = '#38bdf8'; ctx.fillRect(cx - 70, cy - 10, 26, 44);
      ctx.fillStyle = '#f87171'; ctx.fillRect(cx + 44, cy - 10, 26, 44);
      const punch = Math.max(0, Math.sin(t * 3)) * 14;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.arc(cx + punch, cy, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#22d3ee'; ctx.fillRect(cx - 110, 14, 90, 8);
      ctx.fillStyle = '#f87171'; ctx.fillRect(cx + 20, 14, 90, 8);
      break;
    }
    case 'lastlight': {
      ctx.fillStyle = '#fde68a';
      ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f87171';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + t * 0.4;
        const r = 34 + Math.sin(t * 2 + i) * 8;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 5, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    case 'citadel': {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.stroke(); ctx.lineWidth = 1;
      ctx.fillStyle = color;
      ctx.fillRect(cx - 12, cy - 34, 24, 24);
      for (let i = 0; i < 3; i++) {
        const ex = ((t * 40 + i * 80) % (w + 20)) - 10;
        ctx.fillStyle = '#f87171';
        ctx.beginPath(); ctx.arc(ex, cy, 7, 0, Math.PI * 2); ctx.fill();
      }
      break;
    }
    default: {
      ctx.beginPath(); ctx.arc(cx + Math.sin(t) * 40, cy, 14, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// ---------- profile ----------
export function renderProfile(ctx) {
  const { save, outlet, toasts } = ctx;
  const page = el(`<div class="page">
    <div class="page-head"><h1>Profile</h1><p>Three slots, one arcade legend.</p></div>
    <div class="grid grid-2">
      <section class="panel">
        <h2>Active Profile</h2>
        <div id="profile-main"></div>
        <label class="field">Display name
          <span>Shown on leaderboards and run summaries.</span>
          <input type="text" id="profile-name" maxlength="20" aria-label="Display name">
        </label>
        <button class="btn btn-primary" type="button" id="save-name">Save name</button>
        <h3 style="margin-top:24px">Avatar</h3>
        <div class="avatar-row" id="avatar-row" role="group" aria-label="Choose avatar"></div>
      </section>
      <section class="panel">
        <h2>Level &amp; Titles</h2>
        <div id="level-block"></div>
        <h3 style="margin-top:24px">Profile Slots</h3>
        <div id="slots-block"></div>
      </section>
    </div>
  </div>`);
  outlet.innerHTML = '';
  outlet.appendChild(page);

  function renderMain() {
    const p = getProfile(save);
    const lvl = profileLevel(save);
    const nxt = nextTitle(lvl.level);
    page.querySelector('#profile-main').innerHTML = `
      <p><strong>${esc(p.name)}</strong> · Level ${lvl.level} — ${esc(titleForLevel(lvl.level))}</p>
      <div class="progress" role="progressbar" aria-valuenow="${lvl.xpIntoLevel}" aria-valuemax="${lvl.xpForLevel}" aria-label="XP to next level">
        <span style="width:${Math.round((lvl.xpIntoLevel / lvl.xpForLevel) * 100)}%"></span>
      </div>
      <p class="small muted">${lvl.xpIntoLevel} / ${lvl.xpForLevel} XP to level ${Math.min(lvl.level + 1, 100)}${nxt ? ` · next title “${esc(nxt.title)}” at Lv ${nxt.level}` : ' · max level!'}</p>
      <p>◆ <strong>${balance(save).toLocaleString()}</strong> Shards · 🔥 ${save.meta.streak || 0}-day streak · ${save.meta.stats.runs || 0} runs</p>`;
    page.querySelector('#profile-name').value = p.name;
    page.querySelector('#level-block').innerHTML = `
      <p class="small">Unlocked titles:</p>
      <p>${unlockedTitles(lvl.level).map((t) => `<span class="chip">Lv ${t.level} · ${esc(t.title)}</span>`).join(' ')}</p>
      <p class="small muted">Titles unlock automatically as you level up — every game earns XP.</p>`;
    const slotsEl = page.querySelector('#slots-block');
    slotsEl.innerHTML = '';
    save.slots.forEach((slot, i) => {
      const div = el(`<div class="panel slot-card ${i === save.activeSlot ? 'active' : ''}">
        ${slot ? `<strong>${esc(slot.name)}</strong><br><span class="small muted">Lv ${levelFor(slot.xp || 0).level} · ◆ ${(slot.shards || 0).toLocaleString()}</span>` : '<strong>Empty slot</strong><br><span class="small muted">Create a new profile.</span>'}
        <div style="margin-top:8px; display:flex; gap:8px;">
          ${slot ? (i === save.activeSlot ? '<span class="chip chip-best">Active</span>' : `<button class="btn btn-sm" type="button" data-slot="${i}">Switch</button>`) : `<button class="btn btn-sm" type="button" data-create="${i}">Create</button>`}
        </div>
      </div>`);
      slotsEl.appendChild(div);
    });
    slotsEl.querySelectorAll('[data-slot]').forEach((b) => b.addEventListener('click', () => {
      if (switchSlot(save, Number(b.dataset.slot))) { writeSave(save); renderMain(); toasts.show({ title: 'Profile switched', text: getProfile(save).name, type: 'info' }); }
    }));
    slotsEl.querySelectorAll('[data-create]').forEach((b) => b.addEventListener('click', () => {
      if (createSlot(save, Number(b.dataset.create), 'Player ' + (Number(b.dataset.create) + 1))) {
        writeSave(save); renderMain(); toasts.show({ title: 'Profile created', type: 'reward' });
      }
    }));
  }

  const avatarRow = page.querySelector('#avatar-row');
  for (let i = 0; i < AVATAR_COUNT; i++) {
    const b = el(`<button class="avatar-pick ${getProfile(save).avatar === i ? 'selected' : ''}" type="button" aria-label="Avatar ${i + 1}"></button>`);
    const cv = document.createElement('canvas');
    drawAvatar(cv, i, 64);
    b.appendChild(cv);
    b.addEventListener('click', () => {
      setAvatar(save, i);
      writeSave(save);
      avatarRow.querySelectorAll('.avatar-pick').forEach((x) => x.classList.remove('selected'));
      b.classList.add('selected');
      toasts.show({ title: 'Avatar updated', type: 'info' });
    });
    avatarRow.appendChild(b);
  }

  page.querySelector('#save-name').addEventListener('click', () => {
    renameProfile(save, page.querySelector('#profile-name').value);
    writeSave(save);
    renderMain();
    toasts.show({ title: 'Name saved', text: getProfile(save).name, type: 'info' });
  });
  renderMain();
  return undefined;
}

// ---------- shop ----------
export function renderShop(ctx) {
  const { save, outlet, toasts, audio } = ctx;
  const page = el(`<div class="page">
    <div class="page-head"><h1>Cosmetic Shop</h1><p>Shards only — no real money, ever.</p><span class="shards" id="shop-balance">◆ ${balance(save).toLocaleString()}</span></div>
    <div class="filters" role="group" aria-label="Filter shop">
      <label>Category
        <select id="shop-filter" aria-label="Filter by category">
          <option value="">All categories</option>
          ${[...new Set(SHOP_ITEMS.map((i) => i.category))].map((c) => `<option value="${c}">${c}</option>`).join('')}
        </select>
      </label>
    </div>
    <div class="shop-grid" id="shop-grid"></div>
  </div>`);
  outlet.innerHTML = '';
  outlet.appendChild(page);
  const grid = page.querySelector('#shop-grid');

  function renderItems() {
    const cat = page.querySelector('#shop-filter').value;
    grid.innerHTML = '';
    for (const item of SHOP_ITEMS) {
      if (cat && item.category !== cat) continue;
      const owned = isOwned(save, item.id);
      const isEquipped = equipped(save, item.category) === item.id;
      const card = el(`<article class="panel shop-item">
        <div class="swatch" style="background:${item.color}22; border:1px solid ${item.color}66" aria-hidden="true">${item.icon}</div>
        <h3>${esc(item.name)}</h3>
        <span class="chip">${esc(item.category)}</span>
        <span class="price">◆ ${item.price.toLocaleString()}</span>
        <button class="btn ${owned ? '' : 'btn-primary'}" type="button" data-item="${item.id}">
          ${isEquipped ? '✓ Equipped' : owned ? 'Equip' : 'Buy'}
        </button>
      </article>`);
      card.querySelector('button').addEventListener('click', (e) => {
        const id = e.currentTarget.dataset.item;
        if (isOwned(save, id)) {
          if (equip(save, id)) { writeSave(save); renderItems(); toasts.show({ title: 'Equipped', text: getItemName(id), type: 'info' }); }
        } else {
          const res = buy(save, id);
          if (res.ok) {
            audio.sfx('purchase');
            writeSave(save);
            page.querySelector('#shop-balance').textContent = `◆ ${balance(save).toLocaleString()}`;
            renderItems();
            toasts.show({ title: 'Purchased!', text: res.item.name, type: 'reward', icon: '🛍️' });
            bus.emit('shopBuy', { item: res.item });
          } else {
            audio.sfx('error');
            toasts.show({ title: 'Could not buy', text: res.error, type: 'error' });
          }
        }
      });
      grid.appendChild(card);
    }
    if (!grid.children.length) grid.innerHTML = '<p class="muted">Nothing in this category.</p>';
  }
  function getItemName(id) {
    const it = SHOP_ITEMS.find((i) => i.id === id);
    return it ? it.name : id;
  }
  page.querySelector('#shop-filter').addEventListener('change', renderItems);
  renderItems();
  return undefined;
}

// ---------- season ----------
export function renderSeason(ctx) {
  const { save, outlet } = ctx;
  const prog = seasonProgress(save);
  const page = el(`<div class="page">
    <div class="page-head"><h1>Season Track</h1><p>50 tiers. Earn XP in any game to advance.</p></div>
    <section class="panel" aria-label="Season progress">
      <p><strong>Tier ${prog.tier} / 50</strong> · ${prog.xp} / ${prog.xpPerTier} XP to next tier</p>
      <div class="progress" role="progressbar" aria-valuenow="${prog.xp}" aria-valuemax="${prog.xpPerTier}" aria-label="Season XP">
        <span style="width:${Math.round((prog.xp / prog.xpPerTier) * 100)}%"></span>
      </div>
      <p class="small muted">Next reward: <strong>${prog.next ? esc(rewardLabel(prog.next)) : 'Season complete!'}</strong></p>
    </section>
    <div class="tier-grid" style="margin-top:16px" id="tier-grid"></div>
  </div>`);
  outlet.innerHTML = '';
  outlet.appendChild(page);
  const grid = page.querySelector('#tier-grid');
  for (const r of SEASON_REWARDS) {
    const unlocked = r.tier <= prog.tier;
    const isNext = r.tier === prog.tier + 1;
    const div = el(`<div class="panel tier ${unlocked ? 'unlocked' : ''} ${isNext ? 'next' : ''}">
      <div class="tier-num">Tier ${r.tier}</div>
      <div>${unlocked ? '✓' : isNext ? '→' : '🔒'}</div>
      <div class="small">${esc(rewardLabel(r))}</div>
    </div>`);
    grid.appendChild(div);
  }
  return undefined;
}

// ---------- achievements ----------
export function renderAchievements(ctx) {
  const { save, outlet } = ctx;
  const page = el(`<div class="page">
    <div class="page-head"><h1>Achievements</h1><p>${unlockedCount(save)} / ${ACHIEVEMENTS.length} unlocked</p></div>
    <div class="filters" role="group" aria-label="Filter achievements">
      <label>Rarity
        <select id="ach-rarity" aria-label="Filter by rarity">
          <option value="">All rarities</option>
          <option>Common</option><option>Rare</option><option>Epic</option><option>Legendary</option>
        </select>
      </label>
      <label>Game
        <select id="ach-game" aria-label="Filter by game">
          <option value="">All games</option>
          <option value="meta">Meta</option>
          ${GAMES.map((g) => `<option value="${g.id}">${esc(g.title)}</option>`).join('')}
        </select>
      </label>
      <label class="check-row"><input type="checkbox" id="ach-hide-unlocked"> Hide unlocked</label>
    </div>
    <div class="ach-grid" id="ach-grid"></div>
  </div>`);
  outlet.innerHTML = '';
  outlet.appendChild(page);
  const grid = page.querySelector('#ach-grid');
  function renderList() {
    const rarity = page.querySelector('#ach-rarity').value;
    const game = page.querySelector('#ach-game').value;
    const hide = page.querySelector('#ach-hide-unlocked').checked;
    grid.innerHTML = '';
    for (const a of ACHIEVEMENTS) {
      const unlocked = isUnlocked(save, a.id);
      if (rarity && a.rarity !== rarity) continue;
      if (game && a.game !== game) continue;
      if (hide && unlocked) continue;
      const div = el(`<div class="panel ach ${unlocked ? '' : 'locked'}">
        <span aria-hidden="true" style="font-size:1.5rem">${unlocked ? '🏆' : '🔒'}</span>
        <div>
          <h3>${esc(a.name)}</h3>
          <p>${esc(a.desc)}</p>
          <span class="rarity rarity-${a.rarity}">${a.rarity}</span>
          ${a.game !== 'meta' ? ` <span class="chip">${esc(a.game)}</span>` : ''}
          ${unlocked ? ` <span class="small muted">· ${new Date(save.meta.achievements[a.id]).toLocaleDateString()}</span>` : ''}
        </div>
      </div>`);
      grid.appendChild(div);
    }
    if (!grid.children.length) grid.innerHTML = '<p class="muted">No achievements match.</p>';
  }
  page.querySelector('#ach-rarity').addEventListener('change', renderList);
  page.querySelector('#ach-game').addEventListener('change', renderList);
  page.querySelector('#ach-hide-unlocked').addEventListener('change', renderList);
  renderList();
  return undefined;
}

// ---------- stats ----------
export function renderStats(ctx) {
  const { save, outlet } = ctx;
  const st = save.meta.stats;
  const page = el(`<div class="page">
    <div class="page-head"><h1>Stats</h1><p>Your arcade career in numbers.</p></div>
    <div class="stat-tiles">
      <div class="panel stat-tile"><div class="num">${(st.runs || 0).toLocaleString()}</div><div class="lbl">Total runs</div></div>
      <div class="panel stat-tile"><div class="num">${totalPlaytimeMin(save).toLocaleString()}</div><div class="lbl">Minutes played</div></div>
      <div class="panel stat-tile"><div class="num">${save.meta.streak || 0}</div><div class="lbl">Day streak</div></div>
      <div class="panel stat-tile"><div class="num">${unlockedCount(save)}</div><div class="lbl">Achievements</div></div>
    </div>
    <div class="grid grid-2">
      <section class="panel">
        <h2>Runs per game</h2>
        <canvas id="chart-runs" width="520" height="260" role="img" aria-label="Bar chart of runs per game"></canvas>
      </section>
      <section class="panel">
        <h2>Best scores</h2>
        <canvas id="chart-best" width="520" height="260" role="img" aria-label="Bar chart of best scores per game"></canvas>
      </section>
    </div>
    <section class="panel" style="margin-top:16px">
      <h2>Play heatmap — last 12 weeks</h2>
      <div class="heatmap" id="heatmap" role="img" aria-label="Heatmap of play days"></div>
      <p class="small muted">Darker = more minutes played that day.</p>
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>Leaderboards</h2>
      <div class="grid grid-2" id="leaderboards"></div>
    </section>
  </div>`);
  outlet.innerHTML = '';
  outlet.appendChild(page);

  drawBarChart(page.querySelector('#chart-runs'), perGameChartData(save), 'runs', '#22d3ee');
  drawBarChart(page.querySelector('#chart-best'), perGameChartData(save), 'best', '#fbbf24');

  const heat = page.querySelector('#heatmap');
  for (const d of heatmapData(save, 84)) {
    const lvl = d.minutes === 0 ? 0 : d.minutes < 15 ? 1 : d.minutes < 45 ? 2 : d.minutes < 120 ? 3 : 4;
    const cell = document.createElement('div');
    cell.className = 'day';
    cell.dataset.lvl = String(lvl);
    cell.title = `${d.date}: ${d.minutes} min`;
    heat.appendChild(cell);
  }

  const lbWrap = page.querySelector('#leaderboards');
  const keys = Object.keys(save.meta.leaderboards || {});
  if (!keys.length) lbWrap.innerHTML = '<p class="muted">No leaderboard entries yet — finish a run to get on the board.</p>';
  for (const key of keys) {
    const board = getLeaderboard(save, key);
    const game = GAMES.find((g) => g.id === key);
    const div = el(`<div>
      <h3>${game ? esc(game.title) : esc(key)}</h3>
      <table class="lb-table"><tbody>
        ${board.map((e, i) => `<tr><td>${i + 1}. ${esc(e.name)}</td><td>${e.score.toLocaleString()}</td></tr>`).join('')}
      </tbody></table>
    </div>`);
    lbWrap.appendChild(div);
  }
  return undefined;
}

function drawBarChart(canvas, data, field, color) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!data.length) {
    ctx.fillStyle = '#9aa0c3'; ctx.font = '14px system-ui';
    ctx.fillText('No data yet — play a game!', 16, h / 2);
    return;
  }
  const max = Math.max(...data.map((d) => d[field]), 1);
  const bw = Math.min(44, (w - 20) / data.length - 8);
  data.forEach((d, i) => {
    const bh = Math.max(2, ((d[field] / max) * (h - 60)));
    const x = 14 + i * ((w - 28) / data.length) + ((w - 28) / data.length - bw) / 2;
    ctx.fillStyle = color;
    ctx.fillRect(x, h - 34 - bh, bw, bh);
    ctx.fillStyle = '#9aa0c3'; ctx.font = '11px system-ui';
    const game = GAMES.find((g) => g.id === d.gameId);
    ctx.fillText(game ? game.title.slice(0, 10) : d.gameId, x, h - 18);
    ctx.fillStyle = '#eef0ff'; ctx.font = 'bold 11px system-ui';
    ctx.fillText(String(d[field].toLocaleString()), x, h - 40 - bh);
  });
}

// ---------- 404 ----------
export function renderNotFound(ctx) {
  const { outlet } = ctx;
  outlet.innerHTML = '';
  const page = el(`<div class="page not-found">
    <h1>404 — LOST IN THE ARCADE</h1>
    <p class="muted">That cabinet doesn't exist. Maybe it ate your token.</p>
    <a class="btn btn-primary btn-lg" href="#/">Back to the arcade floor</a>
  </div>`);
  outlet.appendChild(page);
  return undefined;
}
