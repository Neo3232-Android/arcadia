// settings.js — settings page + logic: volumes, toggles, rebinding,
// latency calibration wizard, save export/import/reset.
import { writeSave, writeSaveNow, exportSave, importSave, resetSave } from '../engine/save.js';
import { DEFAULT_BINDINGS } from '../engine/input.js';

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function prettyCode(code) {
  return code.replace('Key', '').replace('Digit', '');
}

const ACTIONS = [
  ['up', 'Move up'], ['down', 'Move down'], ['left', 'Move left'], ['right', 'Move right'],
  ['action1', 'Action 1'], ['action2', 'Action 2'], ['action3', 'Action 3'], ['action4', 'Action 4'],
  ['pause', 'Pause'], ['confirm', 'Confirm'],
];

export function renderSettings(ctx) {
  const { save, audio, outlet, toasts } = ctx;
  const s = save.settings;
  const page = el(`<div class="page">
    <div class="page-head"><h1>Settings</h1><p>Audio, controls, accessibility and your save file.</p></div>
    <div class="grid grid-2">
      <section class="panel">
        <h2>Audio</h2>
        <div class="slider-row"><label for="set-master">Master</label><input type="range" id="set-master" min="0" max="100" aria-label="Master volume"><output id="out-master"></output></div>
        <div class="slider-row"><label for="set-music">Music</label><input type="range" id="set-music" min="0" max="100" aria-label="Music volume"><output id="out-music"></output></div>
        <div class="slider-row"><label for="set-sfx">Sound effects</label><input type="range" id="set-sfx" min="0" max="100" aria-label="SFX volume"><output id="out-sfx"></output></div>
        <label class="check-row"><input type="checkbox" id="set-muted"> Mute all audio</label>
        <h3 style="margin-top:24px">Rhythm latency calibration</h3>
        <p class="small muted">Tap the button in time with the beats. We measure your average offset and save it so Beatfall notes land on time.</p>
        <p class="small">Current offset: <strong id="latency-current">${s.latencyMs || 0} ms</strong> audio · <strong>${s.visualOffsetMs || 0} ms</strong> visual</p>
        <button class="btn btn-primary" type="button" id="cal-start">Start tap test</button>
        <button class="btn" type="button" id="cal-tap" disabled>Tap here</button>
        <p class="small" id="cal-status" aria-live="polite"></p>
      </section>
      <section class="panel">
        <h2>Gameplay &amp; Accessibility</h2>
        <label class="check-row"><input type="checkbox" id="set-shake"> Screen shake</label>
        <label class="check-row"><input type="checkbox" id="set-motion"> Reduced motion</label>
        <label class="check-row"><input type="checkbox" id="set-rubber"> Rubber-band AI (racing)</label>
        <label class="check-row"><input type="checkbox" id="set-gamepad"> Gamepad enabled</label>
        <label class="field">Colorblind palette
          <span>Adjusts neon colors for readability.</span>
          <select id="set-colorblind" aria-label="Colorblind palette">
            <option value="none">None</option>
            <option value="deuteranopia">Deuteranopia</option>
            <option value="protanopia">Protanopia</option>
            <option value="tritanopia">Tritanopia</option>
          </select>
        </label>
        <label class="field">Touch layout
          <span>Virtual controls on touch devices.</span>
          <select id="set-touch" aria-label="Touch layout">
            <option value="default">Default</option>
            <option value="compact">Compact</option>
            <option value="large">Large buttons</option>
          </select>
        </label>
      </section>
    </div>
    <section class="panel" style="margin-top:16px">
      <h2>Keyboard bindings</h2>
      <p class="small muted">Click a binding, then press a key. Escape cancels.</p>
      <div class="grid grid-2" id="bindings-list"></div>
    </section>
    <section class="panel" style="margin-top:16px">
      <h2>Save data</h2>
      <p class="small muted">Your progress lives in this browser's local storage. Export a backup before clearing browser data.</p>
      <div style="display:flex; gap:8px; flex-wrap:wrap">
        <button class="btn" type="button" id="save-export">⬇ Export save (JSON)</button>
        <button class="btn" type="button" id="save-import-btn">⬆ Import save</button>
        <input type="file" id="save-import" accept="application/json,.json" hidden aria-label="Choose save file to import">
        <button class="btn btn-danger" type="button" id="save-reset">Reset save</button>
      </div>
      <p class="small" id="save-status" aria-live="polite"></p>
    </section>
  </div>`);
  outlet.innerHTML = '';
  outlet.appendChild(page);

  function applyAudio() {
    audio.setVolume({ master: s.master, music: s.music, sfx: s.sfx, muted: s.muted });
    document.body.classList.toggle('reduced-motion', !!s.reducedMotion);
    document.body.classList.remove('colorblind-deuteranopia', 'colorblind-protanopia', 'colorblind-tritanopia');
    if (s.colorblind && s.colorblind !== 'none') document.body.classList.add(`colorblind-${s.colorblind}`);
  }

  // Sliders.
  const sliders = [['#set-master', '#out-master', 'master'], ['#set-music', '#out-music', 'music'], ['#set-sfx', '#out-sfx', 'sfx']];
  for (const [sel, outSel, key] of sliders) {
    const input = page.querySelector(sel);
    const out = page.querySelector(outSel);
    input.value = String(Math.round((s[key] ?? 0.8) * 100));
    out.textContent = input.value + '%';
    input.addEventListener('input', () => {
      s[key] = Number(input.value) / 100;
      out.textContent = input.value + '%';
      applyAudio();
      writeSave(save);
    });
  }
  const mutedBox = page.querySelector('#set-muted');
  mutedBox.checked = !!s.muted;
  mutedBox.addEventListener('change', () => { s.muted = mutedBox.checked; applyAudio(); writeSave(save); });

  // Toggles.
  const toggles = [['#set-shake', 'shake'], ['#set-motion', 'reducedMotion'], ['#set-rubber', 'rubberBand'], ['#set-gamepad', 'gamepad']];
  for (const [sel, key] of toggles) {
    const box = page.querySelector(sel);
    box.checked = s[key] !== false && !!s[key];
    if (key === 'shake') box.checked = s.shake !== false;
    box.addEventListener('change', () => { s[key] = box.checked; applyAudio(); writeSave(save); });
  }
  const cbSel = page.querySelector('#set-colorblind');
  cbSel.value = s.colorblind || 'none';
  cbSel.addEventListener('change', () => { s.colorblind = cbSel.value; applyAudio(); writeSave(save); });
  const touchSel = page.querySelector('#set-touch');
  touchSel.value = s.touchLayout || 'default';
  touchSel.addEventListener('change', () => { s.touchLayout = touchSel.value; writeSave(save); });

  // Rebinding.
  const bindList = page.querySelector('#bindings-list');
  const bindings = { ...DEFAULT_BINDINGS, ...(s.bindings || {}) };
  let capturing = null;
  function renderBindings() {
    bindList.innerHTML = '';
    for (const [action, label] of ACTIONS) {
      const row = el(`<div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <span>${esc(label)}</span>
        <button class="btn btn-sm" type="button" data-action="${action}" aria-label="Rebind ${esc(label)}">${capturing === action ? 'Press a key…' : esc(prettyCode(bindings[action] || ''))}</button>
      </div>`);
      row.querySelector('button').addEventListener('click', (e) => {
        capturing = action;
        renderBindings();
        e.currentTarget.focus();
        toasts.show({ title: `Press a key for ${label}`, text: 'Escape cancels', type: 'info' });
      });
      bindList.appendChild(row);
    }
  }
  function onKeyCapture(e) {
    if (!capturing) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') { capturing = null; renderBindings(); return; }
    bindings[capturing] = e.code;
    s.bindings = { ...bindings };
    writeSave(save);
    toasts.show({ title: 'Binding saved', text: `${capturing} → ${prettyCode(e.code)}`, type: 'info' });
    capturing = null;
    renderBindings();
  }
  window.addEventListener('keydown', onKeyCapture, true);
  renderBindings();

  // Latency calibration wizard.
  const calStart = page.querySelector('#cal-start');
  const calTap = page.querySelector('#cal-tap');
  const calStatus = page.querySelector('#cal-status');
  let calBeats = [];
  let calTaps = [];
  let calTimers = [];
  calStart.addEventListener('click', () => {
    calBeats = [];
    calTaps = [];
    calTap.disabled = false;
    calStatus.textContent = 'Listen for 8 beats, tap on each one…';
    const now = performance.now();
    for (let i = 0; i < 8; i++) {
      const t = now + 600 + i * 500;
      calBeats.push(t);
      calTimers.push(setTimeout(() => audio.sfx('countTick'), Math.max(0, t - performance.now())));
    }
    calTimers.push(setTimeout(finishCalibration, 600 + 8 * 500 + 400));
    calStart.disabled = true;
  });
  calTap.addEventListener('click', () => {
    if (!calBeats.length) return;
    calTaps.push(performance.now());
    audio.sfx('noteHit');
  });
  function finishCalibration() {
    calTap.disabled = true;
    calStart.disabled = false;
    const offsets = [];
    for (const tap of calTaps) {
      let best = null;
      for (const b of calBeats) {
        const d = tap - b;
        if (best === null || Math.abs(d) < Math.abs(best)) best = d;
      }
      if (best !== null && Math.abs(best) < 250) offsets.push(best);
    }
    if (offsets.length < 3) {
      calStatus.textContent = 'Not enough clean taps — try again, tapping exactly on each beat.';
      return;
    }
    const avg = Math.round(offsets.reduce((a, b) => a + b, 0) / offsets.length);
    s.latencyMs = avg;
    s.visualOffsetMs = avg;
    writeSave(save);
    page.querySelector('#latency-current').textContent = `${avg} ms`;
    calStatus.textContent = `Done — average offset ${avg} ms over ${offsets.length} taps. Saved for Beatfall.`;
    toasts.show({ title: 'Latency calibrated', text: `${avg} ms offset saved`, type: 'reward' });
  }

  // Save export/import/reset.
  const saveStatus = page.querySelector('#save-status');
  page.querySelector('#save-export').addEventListener('click', () => {
    const json = exportSave(save);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'arcadia-save.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    saveStatus.textContent = 'Save exported.';
  });
  const importInput = page.querySelector('#save-import');
  page.querySelector('#save-import-btn').addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    if (!file) return;
    const text = await file.text();
    const res = importSave(text);
    if (res.ok) {
      saveStatus.textContent = 'Save imported — reloading.';
      toasts.show({ title: 'Save imported', type: 'reward' });
      setTimeout(() => location.reload(), 600);
    } else {
      saveStatus.textContent = res.error;
      toasts.show({ title: 'Import failed', text: res.error, type: 'error' });
    }
    importInput.value = '';
  });
  const resetBtn = page.querySelector('#save-reset');
  resetBtn.addEventListener('click', () => {
    if (resetBtn.dataset.armed) {
      resetSave();
      saveStatus.textContent = 'Save reset — reloading.';
      setTimeout(() => location.reload(), 400);
    } else {
      resetBtn.dataset.armed = '1';
      resetBtn.textContent = 'Click again to confirm reset';
      setTimeout(() => { delete resetBtn.dataset.armed; resetBtn.textContent = 'Reset save'; }, 4000);
    }
  });

  return () => {
    window.removeEventListener('keydown', onKeyCapture, true);
    for (const t of calTimers) clearTimeout(t);
  };
}
