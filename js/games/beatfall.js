// beatfall.js — Beatfall (ARCADEIA game 10): rhythm game.
// 4-lane note highway (+ unlockable 6-lane Hyper), tap + hold notes +
// chords, seeded procedural composer: the chart is derived from the same
// scheduled music events as the audio, so notes lock to the beat.
// Timing is AudioContext.currentTime + lookahead scheduling only — never
// setTimeout / frame counts for note timing. Node-importable: no top-level
// window/document access; all browser-only work happens inside functions.
import { createParticles, createShake, tween, easings } from '../engine/particles.js';
import { makeRng, hashSeed, dailySeed, todayStr } from '../engine/rng.js';
import { levelFor } from '../engine/save.js';

export const LIBRARY_SEED = 20261201;
export const LANE_COLORS = ['#22d3ee', '#a3e635', '#f472b6', '#fbbf24', '#a78bfa', '#34d399'];
export const JUDGE_WINDOWS = { perfect: 0.045, great: 0.09, good: 0.14 };
export const DIFFS = {
  easy:   { label: 'Easy',   density: 0.5,  chord: 0.04, hold: 0.25, base: 1.0, lifeDrain: 4 },
  normal: { label: 'Normal', density: 0.7,  chord: 0.09, hold: 0.4,  base: 2.0, lifeDrain: 6 },
  hard:   { label: 'Hard',   density: 0.88, chord: 0.16, hold: 0.55, base: 3.0, lifeDrain: 8 },
  expert: { label: 'Expert', density: 1.0,  chord: 0.24, hold: 0.65, base: 4.0, lifeDrain: 10 },
};
export const DIFF_ORDER = ['easy', 'normal', 'hard', 'expert'];
export const MOD_DEFS = [
  { id: 'scroll', label: 'Scroll speed', values: [0.5, 0.75, 1, 1.25, 1.5, 2], mult: 1 },
  { id: 'mirror', label: 'Mirror lanes', values: [false, true], mult: 1.05 },
  { id: 'random', label: 'Random lanes', values: [false, true], mult: 1.1 },
  { id: 'hidden', label: 'Hidden', values: [false, true], mult: 1.15 },
  { id: 'sudden', label: 'Sudden', values: [false, true], mult: 1.15 },
  { id: 'tempo', label: 'Tempo', values: ['half', 'normal', 'double'], mult: 1 },
  { id: 'noFail', label: 'No-fail', values: [false, true], mult: 0.7 },
];
export const GENRES = [
  { name: 'Neon Pop',     bpmMin: 100, bpmMax: 130, root: 60, scale: [0, 2, 4, 5, 7, 9, 11], wave: 'triangle', hat: 2, bassPat: [0, 4, 8, 12] },
  { name: 'Electro Drive', bpmMin: 128, bpmMax: 160, root: 57, scale: [0, 2, 3, 5, 7, 8, 10], wave: 'sawtooth', hat: 1, bassPat: [0, 3, 6, 8, 11, 14] },
  { name: 'Midnight Jazz', bpmMin: 90,  bpmMax: 120, root: 53, scale: [0, 2, 3, 5, 7, 9, 10], wave: 'sine',     hat: 2, bassPat: [0, 4, 10] },
  { name: 'Cosmic Funk',   bpmMin: 105, bpmMax: 135, root: 55, scale: [0, 2, 3, 5, 7, 8, 10], wave: 'square',   hat: 1, bassPat: [0, 3, 6, 10, 12] },
  { name: 'Storm Rock',    bpmMin: 140, bpmMax: 190, root: 52, scale: [0, 2, 3, 5, 7, 8, 10], wave: 'sawtooth', hat: 1, bassPat: [0, 4, 8, 10, 12] },
  { name: 'Dream Synth',   bpmMin: 90,  bpmMax: 115, root: 57, scale: [0, 2, 4, 5, 7, 9, 11], wave: 'sine',     hat: 4, bassPat: [0, 8] },
];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const TITLE_A = ['Neon', 'Midnight', 'Electric', 'Cosmic', 'Velvet', 'Turbo', 'Crystal', 'Solar', 'Lunar', 'Chrome', 'Pixel', 'Aurora'];
const TITLE_B = ['Highway', 'Heartbeat', 'Skyline', 'Mirage', 'Overdrive', 'Daydream', 'Thunder', 'Starlight', 'Cascade', 'Pulse', 'Horizon', 'Reverie'];
const TITLE_C = ['Run', 'Lights', 'Drive', 'Wave', 'City', 'Rain', 'Fire', 'Glow', 'Flight', 'Storm', 'Dream', 'Beat'];

function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }
function keyName(root) { return NOTE_NAMES[((root % 12) + 12) % 12] + (Math.floor(root / 12) - 1); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function normDiff(d) {
  const s = String(d || 'normal').toLowerCase();
  return DIFFS[s] ? s : 'normal';
}

// ---------------------------------------------------------------------------
// Pure procedural composer (deterministic per seed)
// ---------------------------------------------------------------------------
// generateSong(seed) -> { bpm, genre, key, events, durationSec, bars, root, seed }
// events: { time, lane, type:'tap'|'hold', dur, pitch, drum } sorted by time.
// Melodic events carry a pitch + lane; drum events have lane:-1, pitch:null.
export function generateSong(seed) {
  const seedNum = typeof seed === 'string' ? hashSeed(seed) : (seed >>> 0);
  const rng = makeRng(seedNum);
  const genre = GENRES[rng.int(0, GENRES.length - 1)];
  const bpm = rng.int(genre.bpmMin, genre.bpmMax);
  const root = genre.root + rng.pick([-2, 0, 0, 2, 5]);
  const scale = genre.scale;
  const barDur = 240 / bpm;
  const bars = clamp(Math.round(64 / barDur), 20, 32);
  const stepDur = 60 / bpm / 4;
  const totalSteps = bars * 16;
  const events = [];
  // Chord progression: 4 roots (scale degrees), one per bar, cycling.
  const prog = [0, 5, 3, 4].map((d) => (d + rng.int(0, 1)) % scale.length);
  // A short melodic motif (degrees) reused with variation so the song has shape.
  const motif = [];
  for (let i = 0; i < 8; i++) motif.push(rng.int(0, scale.length + 6));
  let lastLeadStep = -99;
  for (let s = 0; s < totalSteps; s++) {
    const t = s * stepDur;
    const bar = Math.floor(s / 16);
    const idx = s % 16;
    const chordDeg = prog[bar % 4];
    const chordRoot = scale[chordDeg % scale.length];
    // --- drums (audio-only events) ---
    if (idx % 4 === 0) events.push({ time: t, lane: -1, type: 'tap', dur: 0, pitch: null, drum: true, drumKind: 'kick' });
    if (idx === 4 || idx === 12) events.push({ time: t, lane: -1, type: 'tap', dur: 0, pitch: null, drum: true, drumKind: 'snare' });
    if (idx % genre.hat === 0) events.push({ time: t, lane: -1, type: 'tap', dur: 0, pitch: null, drum: true, drumKind: 'hat' });
    // --- bass on the genre pattern ---
    if (genre.bassPat.includes(idx)) {
      const deg = (chordRoot + (idx === 12 ? 4 : 0)) % scale.length;
      const pitch = root - 12 + scale[deg];
      events.push({ time: t, lane: ((pitch - root) % 4 + 4) % 4, type: 'tap', dur: stepDur * 1.8, pitch, drum: false });
    }
    // --- lead melody: 8th-note skeleton + occasional 16ths, motif-driven ---
    const on8th = idx % 2 === 0;
    const leadChance = on8th ? 0.62 : 0.14;
    const sinceLast = s - lastLeadStep;
    if (rng.next() < leadChance && sinceLast >= 1) {
      const degIdx = motif[Math.floor(s / 2) % motif.length] + (bar % 4 === 3 ? 1 : 0);
      const oct = degIdx >= scale.length ? 12 : 0;
      const pitch = root + 12 + scale[((degIdx % scale.length) + scale.length) % scale.length] + oct;
      const isHold = rng.chance(0.22) && sinceLast >= 2;
      const dur = isHold ? stepDur * rng.pick([4, 6, 8]) : stepDur * rng.pick([1, 1, 2]);
      events.push({ time: t, lane: ((pitch - root) % 4 + 4) % 4, type: isHold ? 'hold' : 'tap', dur, pitch, drum: false });
      lastLeadStep = s;
    }
  }
  events.sort((a, b) => a.time - b.time || (a.drum ? -1 : 1));
  return { bpm, genre: genre.name, key: keyName(root) + (scale === GENRES[0].scale ? '' : 'm'), events, durationSec: bars * barDur, bars, root, seed: seedNum };
}

// generateChart(song, difficulty, lanes=4) -> { notes, rating, difficulty, bpm, durationSec, lanes }
// Notes are the melodic events filtered by difficulty density, with chords
// added on downbeats and the ~90ms same-lane spacing rule enforced.
export function generateChart(song, difficulty, lanes = 4) {
  const diff = normDiff(difficulty);
  const cfg = DIFFS[diff];
  const rng = makeRng(hashSeed(String(song.seed ?? song.bpm) + ':' + diff + ':' + lanes));
  const stepDur = 60 / song.bpm / 4;
  const melodic = (song.events || []).filter((e) => !e.drum && e.pitch != null);
  const kept = [];
  for (const e of melodic) {
    const step = Math.round(e.time / stepDur);
    let keep = false;
    if (diff === 'easy') keep = step % 4 === 0 || (step % 2 === 0 && rng.next() < 0.35);
    else if (diff === 'normal') keep = step % 2 === 0 || rng.next() < 0.3;
    else if (diff === 'hard') keep = step % 2 === 0 || rng.next() < 0.65;
    else keep = true;
    if (!keep) continue;
    const isHold = e.type === 'hold' && e.dur >= stepDur * 3 && rng.next() < cfg.hold;
    kept.push({ time: e.time, lane: ((e.lane % lanes) + lanes) % lanes, type: isHold ? 'hold' : 'tap', dur: isHold ? Math.min(e.dur, 1.4) : 0, step });
  }
  // Chords on downbeats.
  const notes = kept.map((n) => ({ time: n.time, lane: n.lane, type: n.type, dur: n.dur }));
  const chordAdds = [];
  for (const n of kept) {
    if (n.step % 4 === 0 && rng.next() < cfg.chord) {
      const other = (n.lane + rng.pick([-1, 1]) + lanes) % lanes;
      const atTime = notes.filter((m) => Math.abs(m.time - n.time) < 0.03).length;
      if (atTime < 2 && !notes.some((m) => Math.abs(m.time - n.time) < 0.03 && m.lane === other)) {
        chordAdds.push({ time: n.time, lane: other, type: 'tap', dur: 0 });
      }
    }
  }
  notes.push(...chordAdds);
  notes.sort((a, b) => a.time - b.time || a.lane - b.lane);
  // Enforce ~90ms same-lane spacing: try an alternate free lane, else drop.
  const lastByLane = new Map();
  const finalNotes = [];
  for (const n of notes) {
    const last = lastByLane.get(n.lane);
    if (last !== undefined && n.time - last < 0.09) {
      let moved = false;
      for (let l = 0; l < lanes; l++) {
        const ll = lastByLane.get(l);
        if (ll === undefined || n.time - ll >= 0.09) {
          if (!finalNotes.some((m) => Math.abs(m.time - n.time) < 0.03 && m.lane === l)) {
            n.lane = l; moved = true; break;
          }
        }
      }
      if (!moved) continue;
    }
    // Hold must not overlap another hold in the same lane.
    if (n.type === 'hold') {
      const clash = finalNotes.some((m) => m.lane === n.lane && m.type === 'hold' && n.time < m.time + m.dur && m.time < n.time + n.dur);
      if (clash) { n.type = 'tap'; n.dur = 0; }
    }
    lastByLane.set(n.lane, n.time);
    finalNotes.push(n);
  }
  finalNotes.sort((a, b) => a.time - b.time || a.lane - b.lane);
  // Cap simultaneous notes at 2 (bass + lead can land on the same step):
  // within any 30ms group keep holds first, then lowest lanes, drop the rest.
  const capped = [];
  for (let i = 0; i < finalNotes.length;) {
    let j = i + 1;
    while (j < finalNotes.length && finalNotes[j].time - finalNotes[i].time < 0.03) j++;
    const group = finalNotes.slice(i, j).sort((a, b) => (b.type === 'hold') - (a.type === 'hold') || a.lane - b.lane);
    capped.push(...group.slice(0, 2));
    i = j;
  }
  capped.sort((a, b) => a.time - b.time || a.lane - b.lane);
  const final = capped;
  const dur = song.durationSec || 60;
  const nps = final.length / dur;
  const chords = final.filter((n, i) => i > 0 && Math.abs(n.time - final[i - 1].time) < 0.03).length;
  const holds = final.filter((n) => n.type === 'hold').length;
  const rating = Math.round(clamp((song.bpm / 190) * 1.5 + nps * 0.9 + (chords / Math.max(1, final.length)) * 2 + (holds / Math.max(1, final.length)) * 0.5 + cfg.base * 0.8, 1, 15) * 10) / 10;
  return { notes: final, rating, difficulty: diff, bpm: song.bpm, durationSec: dur, lanes };
}

// validateChart(chart) -> { ok, issues } — playability validation.
export function validateChart(chart) {
  const issues = [];
  const notes = (chart && chart.notes) || [];
  const lanes = chart.lanes || 4;
  if (!notes.length) issues.push('chart has no notes');
  for (let i = 1; i < notes.length; i++) {
    if (notes[i].time < notes[i - 1].time - 1e-9) issues.push(`notes out of order at index ${i}`);
  }
  const lastByLane = new Map();
  for (const n of notes) {
    if (!Number.isInteger(n.lane) || n.lane < 0 || n.lane >= lanes) issues.push(`note lane ${n.lane} out of range 0-${lanes - 1}`);
    const last = lastByLane.get(n.lane);
    if (last !== undefined && n.time - last < 0.09 - 1e-9) issues.push(`notes in lane ${n.lane} only ${Math.round((n.time - last) * 1000)}ms apart at ${n.time.toFixed(2)}s`);
    lastByLane.set(n.lane, n.time);
    if (n.type === 'hold' && !(n.dur > 0)) issues.push(`hold note at ${n.time.toFixed(2)}s has no duration`);
    if (n.type !== 'tap' && n.type !== 'hold') issues.push(`unknown note type '${n.type}' at ${n.time.toFixed(2)}s`);
  }
  // Simultaneous notes: group times within 30ms; >2 is not an allowed chord.
  const sorted = notes.slice().sort((a, b) => a.time - b.time);
  for (let i = 0; i < sorted.length;) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].time - sorted[i].time < 0.03) j++;
    if (j - i > 2) issues.push(`${j - i} simultaneous notes at ${sorted[i].time.toFixed(2)}s (max chord is 2)`);
    // Duplicate lane at the same instant.
    const lanesAt = new Set();
    for (let k = i; k < j; k++) {
      if (lanesAt.has(sorted[k].lane)) issues.push(`duplicate note in lane ${sorted[k].lane} at ${sorted[k].time.toFixed(2)}s`);
      lanesAt.add(sorted[k].lane);
    }
    i = j;
  }
  // Hold overlap within a lane.
  for (let l = 0; l < lanes; l++) {
    const holds = notes.filter((n) => n.lane === l && n.type === 'hold').sort((a, b) => a.time - b.time);
    for (let i = 1; i < holds.length; i++) {
      if (holds[i].time < holds[i - 1].time + holds[i - 1].dur - 1e-9) issues.push(`overlapping holds in lane ${l} at ${holds[i].time.toFixed(2)}s`);
    }
  }
  // Density limits: no chart should demand more than ~9 notes/sec sustained.
  const span = notes.length ? (notes[notes.length - 1].time - notes[0].time) : 0;
  if (span > 5 && notes.length / span > 9) issues.push(`density too high: ${(notes.length / span).toFixed(1)} notes/sec`);
  return { ok: issues.length === 0, issues };
}

export function gradeFor(accuracy) {
  if (accuracy >= 98) return 'S+';
  if (accuracy >= 95) return 'S';
  if (accuracy >= 92) return 'A';
  if (accuracy >= 85) return 'B';
  if (accuracy >= 75) return 'C';
  return 'D';
}

// ---------------------------------------------------------------------------
// 24-track library — deterministic from the fixed library seed.
// ---------------------------------------------------------------------------
const _libraryCache = { list: null, ratings: new Map() };
export function getTrackLibrary() {
  if (_libraryCache.list) return _libraryCache.list;
  const rng = makeRng(LIBRARY_SEED);
  const used = new Set();
  const list = [];
  for (let i = 0; i < 24; i++) {
    const genre = GENRES[i % GENRES.length];
    let title = '';
    for (let tries = 0; tries < 20; tries++) {
      title = `${rng.pick(TITLE_A)} ${rng.pick(TITLE_B)} ${rng.pick(TITLE_C)}`;
      if (!used.has(title)) { used.add(title); break; }
    }
    const seed = rng.int(1, 0x7fffffff);
    list.push({
      id: 'bf' + String(i + 1).padStart(2, '0'),
      title, genre: genre.name,
      bpm: rng.int(genre.bpmMin, genre.bpmMax),
      seed,
      unlockLevel: 1 + Math.min(11, Math.floor(i / 2)),
    });
  }
  _libraryCache.list = list;
  return list;
}
export function trackRatings(track) {
  if (_libraryCache.ratings.has(track.id)) return _libraryCache.ratings.get(track.id);
  const song = generateSong(track.seed);
  const out = {};
  for (const d of DIFF_ORDER) out[d] = generateChart(song, d).rating;
  _libraryCache.ratings.set(track.id, out);
  return out;
}
export function dailyTrack(dateStr) {
  const lib = getTrackLibrary();
  const d = dateStr || todayStr();
  return lib[dailySeed(d) % lib.length];
}

// ---------------------------------------------------------------------------
// Game factory
// ---------------------------------------------------------------------------
export default function createGame() {
  const S = {
    ctx: null, opts: null, canvas: null, w: 960, h: 600, dpr: 1,
    save: null, blob: null, audio: null, input: null, rng: null,
    particles: null, shake: null, tweens: [],
    screen: 'select', prevScreen: 'select',
    library: [], selIndex: 0, sortMode: 'title', filterGenre: 'All', filterDiff: 'normal',
    scrollList: 0, // list scroll offset (rows)
    mods: { scroll: 1, mirror: false, random: false, hidden: false, sudden: false, tempo: 'normal', noFail: false },
    modRow: 0,
    showHowto: false,
    laneCount: 4, hyperUnlocked: false,
    track: null, song: null, chart: null, chartDiff: 'normal',
    notes: [], // runtime notes {time,lane,type,dur,hit,missed,holding,holdDone,judgment}
    songTime: 0, songStartTime: 0, pausedSongTime: 0, songDurationEff: 0,
    tempoFactor: 1, countdown: 0, countdownTick: -1,
    schedulerTimer: null, nextEventIdx: 0, preview: false, previewStart: 0,
    activeSources: [], analyserData: null,
    score: 0, combo: 0, maxCombo: 0, life: 100, accuracy: 100,
    counts: { perfect: 0, great: 0, good: 0, miss: 0 },
    judged: 0, accSum: 0, lastJudgment: null, lastJudgmentAt: 0, lastEarlyLate: '',
    laneFlash: [], laneDown: [], lanePressedEdge: [],
    beatPulse: 0, lastBeat: -1,
    practice: { enabled: false, loopStart: 0, loopEnd: 0, speed: 1 },
    queue: null, queueIndex: 0, queueKind: null, queueScore: 0, queueLife: 100,
    results: null, lastSummary: null, failed: false,
    xpEarned: 0, shardsEarned: 0, runStartMs: 0, durationSec: 0,
    clickables: [], listeners: [], destroyed: false, paused: false,
    toast: null, spectrumOn: true,
  };

  // ---- save helpers ----
  function ensureBlob() {
    const save = S.opts.save || {};
    save.settings = save.settings || {};
    save.meta = save.meta || {};
    save.games = save.games || {};
    if (!save.games.beatfall) save.games.beatfall = { bests: {}, songsCleared: 0, hyperUnlocked: false, plays: 0 };
    const b = save.games.beatfall;
    b.bests = b.bests || {}; b.songsCleared = b.songsCleared || 0; b.plays = b.plays || 0;
    S.save = save; S.blob = b;
    return b;
  }
  function accountLevel() {
    try {
      const slot = (S.save.slots && S.save.slots[S.save.activeSlot || 0]) || (S.save.slots && S.save.slots[0]) || {};
      return levelFor(slot.xp || 0).level;
    } catch (e) { return 1; }
  }
  function songsClearedCount() { return S.blob ? (S.blob.songsCleared || 0) : 0; }
  function checkHyperUnlock() {
    if (!S.blob) return;
    if (!S.blob.hyperUnlocked && (accountLevel() >= 10 || songsClearedCount() >= 5)) {
      S.blob.hyperUnlocked = true;
      S.hyperUnlocked = true;
      toast('Hyper 6-lane mode unlocked!');
      if (S.audio) S.audio.sfx('achievement');
    }
    S.hyperUnlocked = !!S.blob.hyperUnlocked;
  }
  function latencySec() { return ((S.save.settings && S.save.settings.latencyMs) || 0) / 1000; }
  function visualOffsetSec() { return ((S.save.settings && S.save.settings.visualOffsetMs) || 0) / 1000; }
  function reducedMotion() { return !!(S.save.settings && S.save.settings.reducedMotion); }
  function toast(msg) {
    S.toast = msg;
    if (S.opts.callbacks && typeof S.opts.callbacks.onToast === 'function') {
      try { S.opts.callbacks.onToast(msg); } catch (e) { /* ignore */ }
    }
  }
  function emit(evt, payload) {
    if (S.opts.callbacks && typeof S.opts.callbacks.onEvent === 'function') {
      try { S.opts.callbacks.onEvent(evt, payload); } catch (e) { /* ignore */ }
    }
  }
  function sfx(name) { try { if (S.audio) S.audio.sfx(name); } catch (e) { /* ignore */ } }

  // ---- audio helpers ----
  function audioNow() {
    try { return S.audio && typeof S.audio.now === 'function' ? S.audio.now() : 0; } catch (e) { return 0; }
  }
  function synth() {
    try {
      if (!S.audio || !S.audio.synth) return null;
      const ctx = S.audio.synth.ctx ? S.audio.synth.ctx() : null;
      if (!ctx) return null;
      return { ctx, osc: S.audio.synth.osc, noise: S.audio.synth.noise, musicBus: S.audio.synth.musicBus ? S.audio.synth.musicBus() : null };
    } catch (e) { return null; }
  }
  function tempoFactor() {
    if (S.mods.tempo === 'half') return 0.5;
    if (S.mods.tempo === 'double') return 2;
    return 1;
  }
  function effTime(t) { return t / S.tempoFactor; } // song-time (audio clock) of a chart time
  function modMultiplier() {
    let m = 1;
    if (S.mods.mirror) m *= 1.05;
    if (S.mods.random) m *= 1.1;
    if (S.mods.hidden) m *= 1.15;
    if (S.mods.sudden) m *= 1.15;
    if (S.mods.tempo === 'half') m *= 0.8;
    if (S.mods.tempo === 'double') m *= 1.25;
    if (S.mods.noFail) m *= 0.7;
    if (S.laneCount === 6) m *= 1.2;
    return Math.round(m * 100) / 100;
  }
  function stopScheduledSources() {
    for (const o of S.activeSources) { try { if (o && typeof o.stop === 'function') o.stop(); } catch (e) { /* ignore */ } }
    S.activeSources = [];
  }
  function stopScheduler() {
    if (S.schedulerTimer !== null) { try { clearInterval(S.schedulerTimer); } catch (e) { /* ignore */ } S.schedulerTimer = null; }
    stopScheduledSources();
  }
  function scheduleEvent(ev, at) {
    const sy = synth();
    if (!sy || !sy.ctx) return;
    const dest = sy.musicBus || undefined;
    try {
      if (ev.drum) {
        if (ev.drumKind === 'kick') {
          const o = sy.ctx.createOscillator(); const g = sy.ctx.createGain();
          o.type = 'sine'; o.frequency.setValueAtTime(150, at);
          o.frequency.exponentialRampToValueAtTime(42, at + 0.12);
          o.connect(g); g.connect(dest || sy.ctx.destination);
          g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.5, at + 0.004);
          g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
          o.start(at); o.stop(at + 0.22); S.activeSources.push(o);
        } else if (ev.drumKind === 'snare') {
          if (sy.noise) sy.noise(at, 0.12, 0.14, 'bandpass', 1800, dest);
        } else if (sy.noise) sy.noise(at, 0.03, 0.05, 'highpass', 7000, dest);
        return;
      }
      if (ev.pitch == null) return;
      const genre = GENRES.find((g) => g.name === (S.song && S.song.genre)) || GENRES[0];
      const dur = Math.max(0.08, ev.dur || 0.15);
      const o = sy.osc(genre.wave, midiToFreq(ev.pitch), at, dur, ev.type === 'hold' ? 0.16 : 0.13, dest, 2600);
      if (o) S.activeSources.push(o);
    } catch (e) { /* synth unavailable in this environment */ }
  }
  // Lookahead scheduler: schedules song events up to 0.18s ahead of the
  // audio clock. Runs on a plain interval; all timing is audio-clock based.
  function schedulerTick() {
    if (S.destroyed || !S.song) return;
    const sy = synth();
    const now = audioNow();
    if (!sy || !now) return; // headless / no audio: update() advances songTime instead
    if (S.preview) {
      if (now >= S.previewStart + 8) { stopPreview(); return; }
    }
    while (S.nextEventIdx < S.song.events.length) {
      const ev = S.song.events[S.nextEventIdx];
      const at = S.songStartTime + effTime(ev.time);
      if (at > now + 0.18) break;
      if (at >= now - 0.05) scheduleEvent(ev, Math.max(at, now));
      S.nextEventIdx++;
    }
    // Prune finished sources so the list stays short.
    if (S.activeSources.length > 64) S.activeSources.splice(0, S.activeSources.length - 64);
  }
  function startScheduler() {
    stopScheduler();
    if (synth() && audioNow()) {
      try { S.schedulerTimer = setInterval(schedulerTick, 25); } catch (e) { S.schedulerTimer = null; }
    }
  }
  function stopPreview() {
    if (!S.preview) return;
    S.preview = false;
    stopScheduler();
  }

  // ---- track / song setup ----
  function visibleTracks() {
    let list = S.library.slice();
    if (S.filterGenre !== 'All') list = list.filter((t) => t.genre === S.filterGenre);
    const lvl = accountLevel();
    list = list.map((t) => ({ ...t, locked: t.unlockLevel > lvl, ratings: trackRatings(t) }));
    if (S.sortMode === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
    else if (S.sortMode === 'bpm') list.sort((a, b) => a.bpm - b.bpm);
    else if (S.sortMode === 'rating') list.sort((a, b) => (b.ratings[S.filterDiff] || 0) - (a.ratings[S.filterDiff] || 0));
    return list;
  }
  function selectedTrack() {
    const vis = visibleTracks();
    if (!vis.length) return null;
    S.selIndex = clamp(S.selIndex, 0, vis.length - 1);
    return vis[S.selIndex];
  }
  function laneMap(lane) {
    // Mirror / random remapping applied at chart build time.
    let l = lane;
    if (S.mods.mirror) l = (S.laneCount - 1) - l;
    if (S.mods.random && S._randMap) l = S._randMap[l % S._randMap.length];
    return l;
  }
  function buildRunNotes() {
    const chart = S.chart;
    S.notes = chart.notes.map((n) => ({
      time: effTime(n.time), lane: laneMap(n.lane), type: n.type, dur: effTime(n.dur || 0),
      hit: false, missed: false, holding: false, holdDone: false, judgment: null, holdFrac: 0,
    }));
  }
  function startSong(track, diff, opts = {}) {
    const song = generateSong(track.seed);
    // Chart difficulty follows the selected chart difficulty, not game difficulty,
    // unless the caller forces one.
    const chartDiff = normDiff(diff || S.filterDiff || S.opts.difficulty || 'normal');
    S.track = track; S.song = song; S.chartDiff = chartDiff;
    S.chart = generateChart(song, chartDiff, 4);
    S.tempoFactor = tempoFactor();
    if (S.practice.enabled) S.tempoFactor = S.tempoFactor * (S.practice.speed || 1);
    if (S.mods.random) {
      const r = makeRng(hashSeed(String(track.seed) + ':shuffle'));
      S._randMap = r.shuffle([0, 1, 2, 3]);
      if (S.laneCount === 6) S._randMap = r.shuffle([0, 1, 2, 3, 4, 5]);
    } else S._randMap = null;
    // Hyper: spread 4 chart lanes across 6 highway lanes.
    if (S.laneCount === 6) {
      const spread = [0, 1, 3, 4];
      const origMap = laneMap;
      S._laneSpread = spread;
    } else S._laneSpread = null;
    buildRunNotes();
    if (S._laneSpread) {
      for (const n of S.notes) n.lane = S._laneSpread[n.lane % 4];
    }
    S.songDurationEff = effTime(song.durationSec);
    S.score = 0; S.combo = 0; S.maxCombo = 0; S.life = opts.keepLife ? S.life : 100;
    S.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    S.judged = 0; S.accSum = 0; S.accuracy = 100; S.lastJudgment = null; S.failed = false;
    S.laneFlash = new Array(S.laneCount).fill(0);
    S.laneDown = new Array(S.laneCount).fill(false);
    S.songTime = 0; S.nextEventIdx = 0;
    // Practice loop defaults: middle 8 bars.
    const barDur = 240 / song.bpm;
    S.practice.loopStart = effTime(barDur * 4);
    S.practice.loopEnd = effTime(barDur * 12);
    if (S.practice.enabled && S.practice.speed) S.tempoFactor = S.tempoFactor * 1; // speed handled below
    S.runStartMs = Date.now();
    S.countdown = 1.9; S.countdownTick = -1;
    S.screen = 'countdown';
    S.paused = false;
    stopPreview();
    if (S.audio && S.audio.duckMusic) { try { S.audio.duckMusic(1); } catch (e) { /* ignore */ } }
    sfx('countTick');
  }
  function beginAudio() {
    // Called when the countdown finishes: anchor the song to the audio clock.
    const now = audioNow();
    if (now && synth()) {
      S.songStartTime = now + 0.08;
      S.nextEventIdx = 0;
      startScheduler();
    } else {
      S.songStartTime = 0; // headless fallback: update() advances songTime by dt
    }
    S.screen = 'playing';
    sfx('go');
  }
  function startPreview(track) {
    stopPreview();
    if (!track) return;
    const song = generateSong(track.seed);
    S.song = song; S.preview = true;
    S.tempoFactor = 1;
    const now = audioNow();
    if (!now || !synth()) { S.preview = false; return; }
    S.previewStart = now + 0.05;
    S.songStartTime = S.previewStart;
    S.nextEventIdx = 0;
    startScheduler();
  }
  function skillRating() {
    const bests = S.blob ? S.blob.bests : {};
    const vals = [];
    for (const id of Object.keys(bests)) {
      const track = S.library.find((t) => t.id === id);
      if (!track) continue;
      const b = bests[id];
      const ratings = trackRatings(track);
      const r = ratings[b.diff || S.filterDiff] || ratings.normal || 0;
      vals.push(r * ((b.accuracy || 0) / 100));
    }
    vals.sort((a, b) => b - a);
    const top = vals.slice(0, 5);
    if (!top.length) return 0;
    return Math.round((top.reduce((a, b) => a + b, 0) / top.length) * 100) / 100;
  }

  // ---- input helpers (all guarded: headless stubs may omit methods) ----
  function inp() { return S.input || {}; }
  function pressedCode(code) { try { return !!(inp().pressed && inp().pressed(code)); } catch (e) { return false; } }
  function actionPressed(a) { try { return !!(inp().actionPressed && inp().actionPressed(a)); } catch (e) { return false; } }
  function actionDown(a) { try { return !!(inp().actionDown && inp().actionDown(a)); } catch (e) { return false; } }
  function laneCodes() {
    const b = (S.opts.save && S.opts.save.settings && S.opts.save.settings.bindings) || {};
    const a1 = b.action1 || 'KeyD', a2 = b.action2 || 'KeyF', a3 = b.action3 || 'KeyJ', a4 = b.action4 || 'KeyK';
    if (S.laneCount === 6) return [a1, a2, 'KeyG', 'KeyH', a3, a4];
    return [a1, a2, a3, a4];
  }
  function laneIsDown(lane) {
    if (S.laneDown[lane]) return true;
    const codes = laneCodes();
    if (pressedCode(codes[lane]) || (inp().keys && inp().keys.has && inp().keys.has(codes[lane]))) return true;
    const act = ['action1', 'action2', 'action3', 'action4'][lane];
    if (act && actionDown(act)) return true;
    try { if (inp().padButton && inp().padButton(lane)) return true; } catch (e) { /* ignore */ }
    try { if (inp().touchDown && inp().touchDown('lane' + lane)) return true; } catch (e) { /* ignore */ }
    return false;
  }
  function lanePressedEdge(lane) {
    const codes = laneCodes();
    if (pressedCode(codes[lane])) return true;
    const act = ['action1', 'action2', 'action3', 'action4'][lane];
    if (act && actionPressed(act)) return true;
    try { if (inp().padPressed && inp().padPressed(lane)) return true; } catch (e) { /* ignore */ }
    try { if (inp().touchPressed && inp().touchPressed('lane' + lane)) return true; } catch (e) { /* ignore */ }
    return false;
  }

  // ---- judgment / scoring ----
  function judgeFor(diffSec) {
    const a = Math.abs(diffSec);
    if (a <= JUDGE_WINDOWS.perfect) return 'perfect';
    if (a <= JUDGE_WINDOWS.great) return 'great';
    if (a <= JUDGE_WINDOWS.good) return 'good';
    return null;
  }
  function applyJudgment(j, earlyLate) {
    const mult = modMultiplier();
    const base = j === 'perfect' ? 1000 : j === 'great' ? 600 : j === 'good' ? 300 : 0;
    S.counts[j] = (S.counts[j] || 0) + 1;
    S.judged++;
    S.accSum += j === 'perfect' ? 1 : j === 'great' ? 0.75 : j === 'good' ? 0.4 : 0;
    S.accuracy = S.judged ? Math.round((S.accSum / S.judged) * 1000) / 10 : 100;
    if (j === 'miss') {
      if (S.combo >= 10) { sfx('comboLost'); }
      S.combo = 0;
      if (!S.mods.noFail) S.life = Math.max(0, S.life - DIFFS[S.chartDiff].lifeDrain);
      sfx('noteMiss');
    } else {
      S.combo++;
      S.maxCombo = Math.max(S.maxCombo, S.combo);
      const comboBonus = Math.min(S.combo, 100) * 2;
      S.score += Math.round((base + comboBonus) * mult);
      if (j === 'perfect') S.life = Math.min(100, S.life + 0.5);
      else if (j === 'great') S.life = Math.min(100, S.life + 0.25);
      sfx('noteHit');
    }
    S.lastJudgment = j; S.lastJudgmentAt = 0; S.lastEarlyLate = earlyLate || '';
    if (S.life <= 0 && !S.mods.noFail && !S.failed) { S.failed = true; finishSong(false); }
  }
  function hitLane(lane) {
    if (S.screen !== 'playing' || S.failed) return;
    S.laneFlash[lane] = 1;
    const now = S.songTime + latencySec();
    let best = null; let bestAbs = Infinity;
    for (const n of S.notes) {
      if (n.lane !== lane || n.hit || n.missed || n.holding) continue;
      const d = Math.abs(now - n.time);
      if (d < bestAbs) { bestAbs = d; best = n; }
    }
    if (!best || bestAbs > JUDGE_WINDOWS.good) {
      // Ghost tap: small feedback, no penalty.
      if (S.particles) S.particles.burst(laneX(lane), hitY(), { count: 3, color: '#64748b', speed: 60, life: 0.3, size: 2 });
      return;
    }
    const diff = now - best.time;
    const j = judgeFor(diff);
    const earlyLate = diff < -0.015 ? 'EARLY' : diff > 0.015 ? 'LATE' : '';
    best.hit = true; best.judgment = j;
    const x = laneX(lane), y = hitY();
    const col = LANE_COLORS[lane % LANE_COLORS.length];
    if (S.particles) {
      S.particles.burst(x, y, { count: j === 'perfect' ? 16 : 9, color: col, speed: 170, life: 0.55, size: 3 });
      if (j === 'perfect') S.particles.text(x, y - 34, 'PERFECT', { color: '#fbbf24', size: 18 });
      else if (j === 'great') S.particles.text(x, y - 34, 'GREAT', { color: '#22d3ee', size: 15 });
      else S.particles.text(x, y - 34, 'GOOD', { color: '#a3e635', size: 13 });
    }
    if (best.type === 'hold') {
      best.holding = true; best.holdStart = S.songTime; best.holdJudgment = j;
      // Count the judgment now; the hold tail adds a bonus on completion.
      applyJudgment(j, earlyLate);
    } else {
      applyJudgment(j, earlyLate);
    }
    if (!reducedMotion() && S.shake && j === 'perfect') S.shake.add(0.08);
  }
  function releaseLane(lane) {
    S.laneDown[lane] = false;
    try { if (inp().touchButton) inp().touchButton('lane' + lane, false); } catch (e) { /* ignore */ }
    // Early hold release handled in update (needs songTime + hold fraction).
  }
  function pressLane(lane) {
    S.laneDown[lane] = true;
    try { if (inp().touchButton) inp().touchButton('lane' + lane, true); } catch (e) { /* ignore */ }
    hitLane(lane);
  }

  // ---- geometry (layout relative to w/h; recomputed in render/update) ----
  function highwayGeom() {
    const lanes = S.laneCount;
    const laneW = Math.min(92, (S.w * 0.52) / lanes);
    const hw = laneW * lanes;
    const x0 = (S.w - hw) / 2;
    const top = S.h * 0.08, bottom = S.h * 0.86;
    return { laneW, hw, x0, top, bottom, hitY: S.h * 0.78 };
  }
  function laneX(lane) { const g = highwayGeom(); return g.x0 + g.laneW * (lane + 0.5); }
  function hitY() { return S.h * 0.78; }
  // Note Y for a note time: approachTime shrinks with scroll speed.
  function noteY(noteTime) {
    const g = highwayGeom();
    const approach = 1.7 / S.mods.scroll; // seconds of travel
    const dt = (noteTime - (S.songTime + visualOffsetSec())) / approach;
    return g.hitY - dt * (g.hitY - g.top);
  }
  function noteAlpha(noteTime) {
    if (S.mods.hidden) {
      const g = highwayGeom();
      const approach = 1.7 / S.mods.scroll;
      const k = (noteTime - S.songTime) / approach; // 1 = just spawned, 0 = at line
      if (k < 0.35) return clamp(k / 0.35, 0, 1);
    }
    if (S.mods.sudden) {
      const approach = 1.7 / S.mods.scroll;
      const k = (noteTime - S.songTime) / approach;
      if (k > 0.55) return 0;
      return clamp((0.55 - k) / 0.2, 0, 1);
    }
    return 1;
  }

  // ---- song flow ----
  function finishSong(cleared) {
    stopScheduler();
    S.durationSec = S.songTime;
    const total = S.counts.perfect + S.counts.great + S.counts.good + S.counts.miss;
    const acc = total ? Math.round((S.accSum / total) * 1000) / 10 : 0;
    S.accuracy = acc;
    const grade = cleared ? gradeFor(acc) : 'D';
    const fc = cleared && S.counts.miss === 0;
    const ap = cleared && total > 0 && S.counts.perfect === total;
    const bestKey = S.track ? S.track.id : 'unknown';
    const prevBest = S.blob.bests[bestKey];
    const isBest = !prevBest || S.score > prevBest.score;
    const result = {
      track: S.track, diff: S.chartDiff, score: S.score, grade, accuracy: acc,
      maxCombo: S.maxCombo, counts: { ...S.counts }, fc, ap, cleared,
      rating: S.chart ? S.chart.rating : 0, mult: modMultiplier(),
      prevBest: prevBest ? { ...prevBest } : null, isBest,
      queueKind: S.queueKind, queueIndex: S.queueIndex,
      queueTotal: S.queue ? S.queue.length : 1,
    };
    S.results = result;
    // Persist per-song best + meta (skip practice runs).
    if (cleared && !S.practice.enabled) {
      if (isBest) S.blob.bests[bestKey] = { score: S.score, grade, accuracy: acc, fc, ap, diff: S.chartDiff, date: Date.now() };
      S.blob.songsCleared = (S.blob.songsCleared || 0) + 1;
      S.blob.plays = (S.blob.plays || 0) + 1;
      checkHyperUnlock();
    }
    // XP / shards.
    const xp = cleared ? 15 + Math.round(acc / 5) + (fc ? 10 : 0) + (ap ? 15 : 0) : 5;
    const shards = cleared ? Math.min(20, Math.round(S.score / 8000)) + (fc ? 5 : 0) : 0;
    S.xpEarned = xp; S.shardsEarned = shards;
    if (S.opts.callbacks) {
      try { if (S.opts.callbacks.addXP) S.opts.callbacks.addXP(xp); } catch (e) { /* ignore */ }
      try { if (S.opts.callbacks.addShards) S.opts.callbacks.addShards(shards); } catch (e) { /* ignore */ }
      try { if (S.opts.callbacks.recordRun) S.opts.callbacks.recordRun({ gameId: 'beatfall', score: S.score, seed: S.track ? S.track.seed : S.opts.seed, date: Date.now(), grade, accuracy: acc }); } catch (e) { /* ignore */ }
    }
    S.lastSummary = {
      score: S.score, best: isBest ? S.score : (prevBest ? prevBest.score : S.score),
      xpEarned: xp, shardsEarned: shards,
      stats: { accuracy: acc, maxCombo: S.maxCombo, perfect: S.counts.perfect, great: S.counts.great, good: S.counts.good, miss: S.counts.miss, grade },
      seed: S.track ? S.track.seed : S.opts.seed, durationSec: Math.round(S.durationSec * 10) / 10,
    };
    if (isBest && cleared) { sfx('highscore'); emit('achievement', { id: 'beatfall-best', gameId: 'beatfall' }); }
    if (fc) emit('achievement', { id: 'beatfall-fc', gameId: 'beatfall' });
    if (ap) emit('achievement', { id: 'beatfall-ap', gameId: 'beatfall' });
    if (cleared) sfx('victory'); else sfx('defeat');
    // Set List / Tour: advance to the next song instead of the results screen.
    if (S.queue && S.queueIndex < S.queue.length - 1 && cleared) {
      S.queueScore += S.score;
      S.queueLife = S.life;
      S.queueIndex++;
      const next = S.queue[S.queueIndex];
      toast(`Song clear! Next: ${next.title}`);
      startSong(next, S.chartDiff, { keepLife: true });
      S.life = S.queueLife;
      S.screen = 'countdown'; S.countdown = 1.9; S.countdownTick = -1;
      return;
    }
    if (S.queue) { S.score = S.queueScore + S.score; S.lastSummary.score = S.score; }
    S.queue = null; S.queueKind = null;
    S.screen = 'results';
    if (S.opts.callbacks) {
      try {
        if (cleared && S.opts.callbacks.onVictory) S.opts.callbacks.onVictory(S.lastSummary);
        else if (!cleared && S.opts.callbacks.onGameOver) S.opts.callbacks.onGameOver(S.lastSummary);
      } catch (e) { /* ignore */ }
    }
    emit('runEnd', { gameId: 'beatfall', ...S.lastSummary });
  }
  function startSetList() {
    const lib = getTrackLibrary();
    const lvl = accountLevel();
    const pool = lib.filter((t) => t.unlockLevel <= lvl);
    const r = makeRng(hashSeed('setlist:' + todayStr()));
    const picks = r.shuffle(pool).slice(0, 4);
    if (picks.length < 4) { toast('Unlock more songs to play a Set List.'); sfx('error'); return; }
    S.queue = picks; S.queueIndex = 0; S.queueKind = 'setlist'; S.queueScore = 0; S.queueLife = 100;
    startSong(picks[0], S.filterDiff, {});
  }
  function startTour() {
    if (accountLevel() < 5) { toast('Tour unlocks at account level 5.'); sfx('error'); return; }
    const lib = getTrackLibrary();
    const lvl = accountLevel();
    const pool = lib.filter((t) => t.unlockLevel <= lvl);
    const picks = pool.slice(0, 5);
    if (!picks.length) { toast('No songs unlocked for the Tour yet.'); sfx('error'); return; }
    S.queue = picks; S.queueIndex = 0; S.queueKind = 'tour'; S.queueScore = 0; S.queueLife = 100;
    startSong(picks[0], S.filterDiff, {});
  }
  function startDaily() {
    const t = dailyTrack();
    if (t.unlockLevel > accountLevel()) { toast(`Today's song unlocks at level ${t.unlockLevel}. Playing anyway in Daily mode.`); }
    S.queue = null; S.queueKind = 'daily';
    startSong(t, S.filterDiff, {});
  }
  function restartSong() {
    if (!S.track) return;
    const keepQueue = S.queue;
    const qi = S.queueIndex, qk = S.queueKind;
    startSong(S.track, S.chartDiff, {});
    if (keepQueue) { S.queue = keepQueue; S.queueIndex = qi; S.queueKind = qk; }
  }

  // ---- pointer / touch lanes ----
  function canvasPos(e) {
    if (!S.canvas || typeof S.canvas.getBoundingClientRect !== 'function') return { x: 0, y: 0 };
    const r = S.canvas.getBoundingClientRect();
    const sx = S.w / (r.width || S.w), sy = S.h / (r.height || S.h);
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
  }
  function onPointerDown(e) {
    if (S.destroyed) return;
    const p = canvasPos(e);
    if (S.screen === 'playing' || S.screen === 'countdown') {
      const g = highwayGeom();
      if (p.x >= g.x0 - 10 && p.x <= g.x0 + g.hw + 10 && p.y >= g.top - 20) {
        const lane = clamp(Math.floor((p.x - g.x0) / g.laneW), 0, S.laneCount - 1);
        pressLane(lane);
        S._pointerLane = lane;
        return;
      }
    }
    // Menu clicks.
    for (const c of S.clickables) {
      if (p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h) {
        handleAction(c.action, c.data);
        return;
      }
    }
  }
  function onPointerUp(e) {
    if (S._pointerLane !== undefined && S._pointerLane !== null) {
      releaseLane(S._pointerLane);
      S._pointerLane = null;
    }
  }
  function onKeyDown(e) {
    // Lane keys are polled in update(); this handler only catches menu keys
    // that need an event (Escape is also polled, so this is a fallback).
    if (!e || S.destroyed) return;
    if (e.code === 'Escape' && (S.screen === 'playing' || S.screen === 'countdown')) {
      // handled in update via polling; ignore here to avoid double-pause.
    }
  }

  // ---- menu actions (pointer clicks + keyboard) ----
  function handleAction(action, data) {
    sfx('uiClick');
    if (action === 'play') {
      const t = selectedTrack();
      if (!t) return;
      if (t.locked) { toast(`Unlocks at account level ${t.unlockLevel}.`); sfx('error'); return; }
      S.queue = null; S.queueKind = null;
      startSong(t, S.filterDiff, {});
    } else if (action === 'selectTrack') {
      S.selIndex = data;
      const t = selectedTrack();
      if (t && !t.locked) startPreview(t);
    } else if (action === 'howto') { S.showHowto = true; }
    else if (action === 'closeHowto') { S.showHowto = false; }
    else if (action === 'mods') { S.screen = 'mods'; }
    else if (action === 'backMods') { S.screen = 'select'; }
    else if (action === 'daily') { startDaily(); }
    else if (action === 'setlist') { startSetList(); }
    else if (action === 'tour') { startTour(); }
    else if (action === 'practice') {
      S.practice.enabled = !S.practice.enabled;
      toast(S.practice.enabled ? 'Practice mode ON — section loop, no bests saved.' : 'Practice mode OFF.');
    } else if (action === 'hyper') {
      if (!S.hyperUnlocked) { toast('Hyper 6-lane unlocks at level 10 or after 5 songs cleared.'); sfx('error'); return; }
      S.laneCount = S.laneCount === 4 ? 6 : 4;
      toast(S.laneCount === 6 ? 'Hyper 6-lane ON.' : 'Hyper 6-lane OFF.');
    } else if (action === 'sort') {
      const modes = ['title', 'bpm', 'rating'];
      S.sortMode = modes[(modes.indexOf(S.sortMode) + 1) % modes.length];
    } else if (action === 'filterGenre') {
      const gs = ['All', ...GENRES.map((g) => g.name)];
      S.filterGenre = gs[(gs.indexOf(S.filterGenre) + 1) % gs.length];
      S.selIndex = 0;
    } else if (action === 'filterDiff') {
      S.filterDiff = DIFF_ORDER[(DIFF_ORDER.indexOf(S.filterDiff) + 1) % DIFF_ORDER.length];
    } else if (action === 'modCycle') {
      const def = MOD_DEFS[data];
      const cur = S.mods[def.id];
      const idx = def.values.indexOf(cur);
      S.mods[def.id] = def.values[(idx + 1) % def.values.length];
    } else if (action === 'resume') { resumeGame(); }
    else if (action === 'restart') { S.paused = false; restartSong(); }
    else if (action === 'quit') {
      stopScheduler(); S.queue = null; S.queueKind = null; S.paused = false;
      S.screen = 'select'; checkHyperUnlock();
    } else if (action === 'resultsAgain') { restartSong(); }
    else if (action === 'resultsSelect') { S.screen = 'select'; S.results = null; }
    else if (action === 'practiceSpeed') {
      const speeds = [0.5, 0.75, 1];
      const i = speeds.indexOf(S.practice.speed);
      S.practice.speed = speeds[(i + 1) % speeds.length];
    }
  }
  function resumeGame() {
    if (!S.paused) return;
    S.paused = false;
    if (S.screen === 'paused') {
      S.screen = S._resumeScreen || 'playing';
      const now = audioNow();
      if (now && synth() && S.song) {
        S.songStartTime = now - S.pausedSongTime;
        S.nextEventIdx = 0;
        while (S.nextEventIdx < S.song.events.length && effTime(S.song.events[S.nextEventIdx].time) < S.pausedSongTime - 0.05) S.nextEventIdx++;
        startScheduler();
      }
      if (S.audio && S.audio.duckMusic) { try { S.audio.duckMusic(1); } catch (e) { /* ignore */ } }
    }
  }
  function pauseGame() {
    if (S.screen !== 'playing' && S.screen !== 'countdown') return;
    S._resumeScreen = S.screen;
    S.pausedSongTime = S.songTime;
    S.paused = true;
    S.screen = 'paused';
    stopScheduler();
    if (S.audio && S.audio.duckMusic) { try { S.audio.duckMusic(0.25); } catch (e) { /* ignore */ } }
    if (S.opts.callbacks && typeof S.opts.callbacks.onPause === 'function') {
      try { S.opts.callbacks.onPause(); } catch (e) { /* ignore */ }
    }
  }

  // ---- update ----
  function update(dt) {
    if (S.destroyed) return;
    if (S.particles) S.particles.update(dt);
    if (S.shake) S.shake.update(dt);
    for (let i = S.tweens.length - 1; i >= 0; i--) {
      S.tweens[i].update(dt);
      if (S.tweens[i].done) S.tweens.splice(i, 1);
    }
    for (let i = 0; i < S.laneFlash.length; i++) S.laneFlash[i] = Math.max(0, (S.laneFlash[i] || 0) - dt * 3);
    S.lastJudgmentAt += dt;
    if (S._navCooldown > 0) S._navCooldown -= dt;

    if (S.screen === 'select' || S.screen === 'mods') {
      if (S.showHowto) {
        if ((pressedCode('Escape') || pressedCode('Enter') || actionPressed('confirm')) && S._navCooldown <= 0) { S.showHowto = false; S._navCooldown = 0.2; }
        return;
      }
      if (S.screen === 'select') {
        const vis = visibleTracks();
        if ((pressedCode('ArrowUp') || pressedCode('KeyW')) && S._navCooldown <= 0) { S.selIndex = (S.selIndex - 1 + vis.length) % Math.max(1, vis.length); S._navCooldown = 0.15; sfx('uiClick'); }
        else if ((pressedCode('ArrowDown') || pressedCode('KeyS')) && S._navCooldown <= 0) { S.selIndex = (S.selIndex + 1) % Math.max(1, vis.length); S._navCooldown = 0.15; sfx('uiClick'); }
        else if (pressedCode('Enter') && S._navCooldown <= 0) { S._navCooldown = 0.2; handleAction('play'); }
        else if (pressedCode('KeyH')) handleAction('howto');
        else if (pressedCode('KeyM')) handleAction('mods');
        else if (pressedCode('KeyD')) handleAction('daily');
        else if (pressedCode('KeyL')) handleAction('setlist');
        else if (pressedCode('KeyT')) handleAction('tour');
        else if (pressedCode('KeyP')) handleAction('practice');
        else if (pressedCode('KeyU')) handleAction('hyper');
        else if (pressedCode('KeyO')) handleAction('sort');
        else if (pressedCode('KeyG')) handleAction('filterGenre');
        else if (pressedCode('KeyV')) handleAction('filterDiff');
        // Keep the selected row visible.
        if (S.selIndex < S.scrollList) S.scrollList = S.selIndex;
        if (S.selIndex >= S.scrollList + 8) S.scrollList = S.selIndex - 7;
      } else { // mods screen
        if ((pressedCode('ArrowUp') || pressedCode('KeyW')) && S._navCooldown <= 0) { S.modRow = (S.modRow - 1 + MOD_DEFS.length) % MOD_DEFS.length; S._navCooldown = 0.15; }
        else if ((pressedCode('ArrowDown') || pressedCode('KeyS')) && S._navCooldown <= 0) { S.modRow = (S.modRow + 1) % MOD_DEFS.length; S._navCooldown = 0.15; }
        else if ((pressedCode('ArrowLeft') || pressedCode('ArrowRight') || pressedCode('Enter')) && S._navCooldown <= 0) { handleAction('modCycle', S.modRow); S._navCooldown = 0.18; }
        else if (pressedCode('Escape') || pressedCode('KeyM')) handleAction('backMods');
      }
      return;
    }

    if (S.screen === 'countdown') {
      const prev = Math.ceil(S.countdown);
      S.countdown -= dt;
      const cur = Math.ceil(S.countdown);
      if (cur !== prev && cur > 0) sfx('countTick');
      if (pressedCode('Escape') || actionPressed('pause')) pauseGame();
      if (S.countdown <= 0) beginAudio();
      return;
    }

    if (S.screen === 'paused') {
      if (pressedCode('Escape') || pressedCode('Enter') || actionPressed('pause')) resumeGame();
      else if (pressedCode('KeyR')) { S.paused = false; restartSong(); }
      else if (pressedCode('KeyQ')) handleAction('quit');
      return;
    }

    if (S.screen === 'results') {
      if ((pressedCode('Enter') || pressedCode('KeyR')) && S._navCooldown <= 0) { S._navCooldown = 0.3; handleAction('resultsAgain'); }
      else if (pressedCode('Escape') || pressedCode('KeyQ')) handleAction('resultsSelect');
      return;
    }

    if (S.screen !== 'playing') return;

    // --- song clock ---
    const hasAudio = !!(synth() && audioNow());
    if (hasAudio) {
      S.songTime = Math.max(0, audioNow() - S.songStartTime);
    } else {
      S.songTime += dt;
    }
    // Beat pulse (beat spacing in scaled song time).
    if (S.song) {
      const beatLen = (60 / S.song.bpm) / S.tempoFactor;
      const beat = Math.floor(S.songTime / beatLen);
      if (beat !== S.lastBeat) { S.lastBeat = beat; S.beatPulse = 1; }
      S.beatPulse = Math.max(0, S.beatPulse - dt * 2.2);
    }
    // Pause keys.
    if (pressedCode('Escape') || actionPressed('pause')) { pauseGame(); return; }
    // Lane edge presses (keyboard / gamepad / touch-button state).
    const nowMs = Date.now();
    for (let lane = 0; lane < S.laneCount; lane++) {
      if (lanePressedEdge(lane)) {
        if (!S._lastLanePress) S._lastLanePress = [];
        if (nowMs - (S._lastLanePress[lane] || 0) < 60) continue; // dedupe multi-step frames
        S._lastLanePress[lane] = nowMs;
        S.laneDown[lane] = true;
        hitLane(lane);
      }
      // Keyboard-held lanes for holds: track down state from keys.
      if (!laneIsDown(lane)) S.laneDown[lane] = false;
    }
    // Miss detection + hold handling.
    const now = S.songTime + latencySec();
    for (const n of S.notes) {
      if (n.holding) {
        const end = n.time + n.dur;
        const down = laneIsDown(n.lane);
        if (!down && S.songTime < end - 0.1) {
          // Early release.
          const frac = n.dur > 0 ? (S.songTime - n.holdStart) / n.dur : 1;
          n.holding = false; n.holdDone = true;
          if (frac < 0.5 && n.holdJudgment && n.holdJudgment !== 'miss') {
            const contrib = n.holdJudgment === 'perfect' ? 1 : n.holdJudgment === 'great' ? 0.75 : 0.4;
            S.counts[n.holdJudgment] = Math.max(0, (S.counts[n.holdJudgment] || 0) - 1);
            S.counts.miss++;
            S.accSum = Math.max(0, S.accSum - contrib);
            S.accuracy = S.judged ? Math.round((S.accSum / S.judged) * 1000) / 10 : 100;
            S.combo = 0;
            if (!S.mods.noFail) S.life = Math.max(0, S.life - DIFFS[S.chartDiff].lifeDrain);
            sfx('noteMiss');
            if (S.life <= 0 && !S.mods.noFail && !S.failed) { S.failed = true; finishSong(false); return; }
          } else if (S.particles) {
            S.score += Math.round(150 * modMultiplier());
            S.particles.text(laneX(n.lane), hitY() - 56, 'HOLD', { color: '#a3e635', size: 13 });
          }
        } else if (S.songTime >= end - 0.02) {
          n.holding = false; n.holdDone = true;
          S.score += Math.round(200 * modMultiplier());
          if (S.particles) S.particles.text(laneX(n.lane), hitY() - 56, 'HOLD +200', { color: '#fbbf24', size: 13 });
        }
        continue;
      }
      if (!n.hit && !n.missed && now - n.time > JUDGE_WINDOWS.good) {
        n.missed = true;
        applyJudgment('miss', '');
        if (S.failed) return;
      }
    }
    // Practice section loop.
    if (S.practice.enabled && S.songTime >= S.practice.loopEnd) {
      const start = S.practice.loopStart;
      for (const n of S.notes) {
        if (n.time >= start && n.time < S.practice.loopEnd) {
          n.hit = false; n.missed = false; n.holding = false; n.holdDone = false; n.judgment = null;
        }
      }
      if (hasAudio) {
        S.songStartTime = audioNow() - start;
        S.nextEventIdx = 0;
        while (S.nextEventIdx < S.song.events.length && effTime(S.song.events[S.nextEventIdx].time) < start - 0.05) S.nextEventIdx++;
        stopScheduledSources();
      } else S.songTime = start;
      S.songTime = start;
      toast('Practice loop — section replaying.');
    }
    // Song end.
    const lastNote = S.notes.length ? S.notes[S.notes.length - 1].time + (S.notes[S.notes.length - 1].dur || 0) : 0;
    if (!S.failed && S.songTime > S.songDurationEff + 0.6) finishSong(true);
    else if (!S.failed && S.notes.length && S.songTime > lastNote + 1.2 && S.notes.every((n) => n.hit || n.missed)) finishSong(true);
  }

  // ---- render helpers (presentation only; no game logic) ----
  function drawButton(label, x, y, w, h, action, data, opts = {}) {
    const ctx = S.ctx;
    const active = opts.active;
    ctx.save();
    ctx.fillStyle = active ? 'rgba(34,211,238,0.35)' : 'rgba(255,255,255,0.07)';
    ctx.strokeStyle = active ? '#22d3ee' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 9); ctx.fill(); ctx.stroke();
    ctx.fillStyle = opts.color || '#fff';
    ctx.font = `700 ${opts.size || 14}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    ctx.restore();
    S.clickables.push({ x, y, w, h, action, data });
  }
  function drawText(str, x, y, size, color, align = 'left', weight = 700, font = 'system-ui, sans-serif') {
    const ctx = S.ctx;
    ctx.save();
    ctx.fillStyle = color || '#fff';
    ctx.font = `${weight} ${size}px ${font}`;
    ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
    ctx.restore();
  }
  function spectrumBars() {
    try {
      const an = S.audio && S.audio.analyser ? S.audio.analyser() : null;
      if (!an) return null;
      if (!S.analyserData || S.analyserData.length !== an.frequencyBinCount) {
        S.analyserData = new Uint8Array(an.frequencyBinCount);
      }
      an.getByteFrequencyData(S.analyserData);
      return S.analyserData;
    } catch (e) { return null; }
  }

  function renderSelect() {
    const ctx = S.ctx;
    drawText('BEATFALL', S.w / 2, 44, 42, '#fff', 'center', 900, '"Arial Black", system-ui, sans-serif');
    drawText('Rhythm arcade — notes fall on the beat. Hit them on the line.', S.w / 2, 74, 13, '#94a3b8', 'center', 500);
    const vis = visibleTracks();
    const rows = vis.slice(S.scrollList, S.scrollList + 8);
    const listX = 40, listY = 100, rowH = 44, listW = 520;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.beginPath(); ctx.roundRect(listX - 8, listY - 8, listW + 16, 8 * rowH + 16, 12); ctx.fill();
    ctx.restore();
    rows.forEach((t, i) => {
      const idx = S.scrollList + i;
      const y = listY + i * rowH;
      const sel = idx === S.selIndex;
      ctx.save();
      if (sel) { ctx.fillStyle = 'rgba(34,211,238,0.18)'; ctx.beginPath(); ctx.roundRect(listX, y, listW, rowH - 4, 8); ctx.fill(); }
      ctx.fillStyle = t.locked ? '#64748b' : '#fff';
      ctx.font = '700 15px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(`${t.locked ? '🔒 ' : ''}${t.title}`, listX + 12, y + rowH / 2 - 6);
      ctx.fillStyle = '#94a3b8'; ctx.font = '500 12px system-ui, sans-serif';
      ctx.fillText(`${t.genre} · ${t.bpm} BPM · Lv${t.unlockLevel} · E ${t.ratings.easy} / N ${t.ratings.normal} / H ${t.ratings.hard} / X ${t.ratings.expert}`, listX + 12, y + rowH / 2 + 12);
      const best = S.blob.bests[t.id];
      if (best) { ctx.fillStyle = '#fbbf24'; ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(`${best.grade} ${best.score.toLocaleString()}${best.fc ? ' FC' : ''}${best.ap ? ' AP' : ''}`, listX + listW - 12, y + rowH / 2); }
      ctx.restore();
      S.clickables.push({ x: listX, y, w: listW, h: rowH - 4, action: 'selectTrack', data: idx });
    });
    // Detail panel.
    const t = selectedTrack();
    const px = 600, pw = S.w - px - 40;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.beginPath(); ctx.roundRect(px, listY - 8, pw, 240, 12); ctx.fill();
    ctx.restore();
    if (t) {
      drawText(t.title, px + 16, listY + 18, 20, '#fff', 'left', 900, '"Arial Black", system-ui, sans-serif');
      drawText(`${t.genre} · ${t.bpm} BPM · ${generateSong(t.seed).key}`, px + 16, listY + 46, 13, '#94a3b8');
      drawText(`Chart: ${DIFFS[S.filterDiff].label} (rating ${t.ratings[S.filterDiff]})`, px + 16, listY + 70, 13, '#22d3ee');
      const best = S.blob.bests[t.id];
      drawText(best ? `Best: ${best.score.toLocaleString()} · ${best.grade} · ${best.accuracy}%${best.fc ? ' · FULL COMBO' : ''}${best.ap ? ' · ALL PERFECT' : ''}` : 'No best yet — be the first.', px + 16, listY + 94, 13, best ? '#fbbf24' : '#94a3b8');
      drawText(`Skill rating (top 5): ${skillRating()}`, px + 16, listY + 118, 13, '#a78bfa');
      drawText(t.locked ? `Locked — account level ${t.unlockLevel} required.` : 'Unlocked.', px + 16, listY + 142, 13, t.locked ? '#f87171' : '#a3e635');
      drawText(`Modifiers ×${modMultiplier()}  ·  Lanes: ${S.laneCount}${S.laneCount === 6 ? ' (Hyper)' : ''}`, px + 16, listY + 166, 13, '#fff');
      drawText(`Practice: ${S.practice.enabled ? 'ON (loop ' + S.practice.speed + '×)' : 'OFF'}`, px + 16, listY + 190, 13, '#94a3b8');
    }
    // Buttons row.
    const by = 480;
    drawButton('▶ Play', 40, by, 120, 40, 'play', null, { color: '#0f172a', active: true });
    drawButton('Daily Song', 172, by, 130, 40, 'daily');
    drawButton('Set List (4)', 314, by, 130, 40, 'setlist');
    drawButton('Tour', 456, by, 90, 40, 'tour');
    drawButton('Modifiers', 558, by, 110, 40, 'mods');
    drawButton('How to play', 680, by, 120, 40, 'howto');
    drawButton('Practice: ' + (S.practice.enabled ? 'ON' : 'OFF'), 812, by, 108, 40, 'practice', null, { active: S.practice.enabled });
    drawButton(`Hyper ${S.laneCount === 6 ? 'ON' : 'OFF'}${S.hyperUnlocked ? '' : ' 🔒'}`, 40, by + 52, 130, 34, 'hyper', null, { active: S.laneCount === 6 });
    drawButton(`Sort: ${S.sortMode}`, 182, by + 52, 130, 34, 'sort');
    drawButton(`Genre: ${S.filterGenre}`, 324, by + 52, 170, 34, 'filterGenre');
    drawButton(`Chart: ${DIFFS[S.filterDiff].label}`, 506, by + 52, 130, 34, 'filterDiff');
    drawText('Keys: ↑/↓ select · Enter play · M modifiers · H how-to · D daily · L set list · T tour · P practice · U hyper · O sort · G genre · V chart', S.w / 2, by + 92, 12, '#64748b', 'center', 500);
    if (S.showHowto) renderHowto();
  }
  function renderHowto() {
    const ctx = S.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(2,6,23,0.88)'; ctx.fillRect(0, 0, S.w, S.h);
    const x = S.w / 2 - 300, y = 90, w = 600, h = 420;
    ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill(); ctx.stroke();
    ctx.restore();
    drawText('HOW TO PLAY', S.w / 2, y + 30, 22, '#fff', 'center', 900, '"Arial Black", system-ui, sans-serif');
    const lines = [
      'Notes fall down 4 lanes (6 in Hyper) toward the hit line.',
      'Keyboard: D F J K (rebindable: actions 1–4). Touch: tap a lane.',
      'Gamepad: buttons 1–4 (5–6 in Hyper). Hold notes: keep the lane held.',
      'Judgments: Perfect ±45ms · Great ±90ms · Good ±140ms · else Miss.',
      'Misses drain the life gauge; Perfects restore a little. No-fail disables it.',
      'Chords = two notes at once. Full Combo = no misses. All Perfect = all Perfect.',
      'Modifiers (M) change scroll, mirror, hidden/sudden, tempo and score ×.',
      'Practice loops one section at slower speed. Daily Song is the same for everyone.',
      'Latency: set in Settings — this game applies latencyMs + visualOffsetMs.',
      'Esc pauses (audio pauses cleanly and resumes from the same beat).',
    ];
    lines.forEach((ln, i) => drawText('•  ' + ln, x + 24, y + 66 + i * 30, 13, '#e2e8f0', 'left', 500));
    drawButton('Close', S.w / 2 - 60, y + h - 52, 120, 36, 'closeHowto');
  }
  function renderMods() {
    const ctx = S.ctx;
    drawText('MODIFIERS', S.w / 2, 50, 30, '#fff', 'center', 900, '"Arial Black", system-ui, sans-serif');
    drawText(`Score multiplier: ×${modMultiplier()}`, S.w / 2, 82, 15, '#fbbf24', 'center', 700);
    MOD_DEFS.forEach((def, i) => {
      const y = 120 + i * 52;
      const sel = i === S.modRow;
      ctx.save();
      if (sel) { ctx.fillStyle = 'rgba(34,211,238,0.15)'; ctx.beginPath(); ctx.roundRect(220, y, 520, 44, 10); ctx.fill(); }
      ctx.restore();
      let val = String(S.mods[def.id]);
      if (def.id === 'scroll') val = S.mods.scroll + '×';
      if (def.id === 'tempo') val = S.mods.tempo === 'normal' ? 'Normal' : S.mods.tempo === 'half' ? 'Half-time (0.5×)' : 'Double-time (2×)';
      drawText(def.label, 240, y + 22, 15, '#fff');
      drawText(val, 740, y + 22, 15, '#22d3ee', 'right');
      drawText(def.id === 'tempo' ? 'audio tempo changes with the chart' : `×${def.mult === 1 ? '1.00' : def.mult.toFixed(2)}`, 560, y + 22, 12, '#94a3b8', 'center');
      S.clickables.push({ x: 220, y, w: 520, h: 44, action: 'modCycle', data: i });
    });
    drawText('Practice speed', 240, 120 + MOD_DEFS.length * 52 + 10, 15, '#fff');
    drawText(S.practice.speed + '×', 740, 120 + MOD_DEFS.length * 52 + 10, 15, '#22d3ee', 'right');
    S.clickables.push({ x: 220, y: 120 + MOD_DEFS.length * 52 - 12, w: 520, h: 44, action: 'practiceSpeed' });
    drawButton('Back', S.w / 2 - 60, 540, 120, 40, 'backMods');
    drawText('↑/↓ choose · ←/→ or Enter change · Esc back', S.w / 2, 510, 12, '#64748b', 'center', 500);
  }
  function renderPlaying() {
    const ctx = S.ctx;
    const g = highwayGeom();
    // Highway.
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.beginPath(); ctx.roundRect(g.x0 - 6, g.top - 6, g.hw + 12, g.bottom - g.top + 12, 10); ctx.fill();
    ctx.restore();
    for (let lane = 0; lane < S.laneCount; lane++) {
      const x = g.x0 + lane * g.laneW;
      const col = LANE_COLORS[lane % LANE_COLORS.length];
      ctx.save();
      ctx.globalAlpha = 0.25 + (S.laneFlash[lane] || 0) * 0.55;
      ctx.fillStyle = col;
      ctx.fillRect(x + 2, g.top, g.laneW - 4, g.bottom - g.top);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.strokeRect(x + 1, g.top, g.laneW - 2, g.bottom - g.top);
      // Receptor.
      ctx.fillStyle = laneIsDown(lane) ? col : 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.roundRect(x + 4, g.hitY - 12, g.laneW - 8, 24, 6); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
      // Lane key label.
      drawText(laneCodes()[lane].replace('Key', ''), x + g.laneW / 2, g.bottom + 16, 12, '#94a3b8', 'center', 700);
    }
    // Notes.
    const approach = 1.7 / S.mods.scroll;
    for (const n of S.notes) {
      if (n.hit && !n.holding) continue;
      if (n.missed) continue;
      const y = noteY(n.time);
      const yEnd = n.type === 'hold' ? noteY(n.time + n.dur) : y;
      if (y < g.top - 80 && yEnd < g.top - 80) continue;
      if (y > g.bottom + 40) continue;
      const a = noteAlpha(n.time);
      if (a <= 0) continue;
      const x = g.x0 + n.lane * g.laneW;
      const col = LANE_COLORS[n.lane % LANE_COLORS.length];
      ctx.save(); ctx.globalAlpha = a;
      if (n.type === 'hold') {
        ctx.fillStyle = col; ctx.globalAlpha = a * 0.55;
        const topY = Math.min(y, yEnd);
        ctx.fillRect(x + g.laneW / 2 - 7, topY, 14, Math.max(10, Math.abs(y - yEnd)));
        ctx.globalAlpha = a;
      }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.roundRect(x + 5, y - 11, g.laneW - 10, 22, 6); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(x + 5, y - 2, g.laneW - 10, 3);
      ctx.restore();
    }
    // HUD.
    drawText(S.score.toLocaleString(), 24, 30, 30, '#fff', 'left', 900, '"Arial Black", system-ui, sans-serif');
    drawText(`×${modMultiplier()}`, 24, 58, 13, '#fbbf24');
    drawText(`${S.track ? S.track.title : ''} · ${DIFFS[S.chartDiff].label} ${S.chart ? S.chart.rating : ''}`, 24, 80, 13, '#94a3b8');
    drawText(`COMBO ${S.combo}`, S.w - 24, 30, 26, S.combo >= 50 ? '#fbbf24' : '#fff', 'right', 900, '"Arial Black", system-ui, sans-serif');
    drawText(`MAX ${S.maxCombo} · ACC ${S.accuracy}%`, S.w - 24, 58, 13, '#94a3b8', 'right');
    // Life gauge.
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.roundRect(S.w / 2 - 140, 22, 280, 14, 7); ctx.fill();
    ctx.fillStyle = S.life > 50 ? '#a3e635' : S.life > 25 ? '#fbbf24' : '#f87171';
    ctx.beginPath(); ctx.roundRect(S.w / 2 - 140, 22, 280 * (S.life / 100), 14, 7); ctx.fill();
    ctx.restore();
    drawText(S.mods.noFail ? 'NO-FAIL' : `LIFE ${Math.round(S.life)}`, S.w / 2, 48, 11, '#94a3b8', 'center');
    // Progress bar.
    const prog = S.songDurationEff ? clamp(S.songTime / S.songDurationEff, 0, 1) : 0;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(24, S.h - 18, S.w - 48, 6);
    ctx.fillStyle = '#22d3ee'; ctx.fillRect(24, S.h - 18, (S.w - 48) * prog, 6);
    ctx.restore();
    // Judgment popup.
    if (S.lastJudgment && S.lastJudgmentAt < 0.7) {
      const a = clamp(1 - S.lastJudgmentAt / 0.7, 0, 1);
      const col = S.lastJudgment === 'perfect' ? '#fbbf24' : S.lastJudgment === 'great' ? '#22d3ee' : S.lastJudgment === 'good' ? '#a3e635' : '#f87171';
      const scale = 1 + Math.max(0, 0.3 - S.lastJudgmentAt) * 1.2;
      ctx.save(); ctx.globalAlpha = a;
      ctx.font = `900 ${Math.round(26 * scale)}px "Arial Black", system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = col;
      ctx.fillText(S.lastJudgment.toUpperCase(), S.w / 2, S.h * 0.42);
      if (S.lastEarlyLate) { ctx.font = '700 13px system-ui, sans-serif'; ctx.fillStyle = '#94a3b8'; ctx.fillText(S.lastEarlyLate, S.w / 2, S.h * 0.42 + 26); }
      ctx.restore();
    }
    if (S.screen === 'countdown') {
      const n = Math.ceil(S.countdown);
      drawText(n > 0 ? String(n) : 'GO!', S.w / 2, S.h / 2, 64, '#fff', 'center', 900, '"Arial Black", system-ui, sans-serif');
      drawText(`${S.track ? S.track.title : ''} — ${DIFFS[S.chartDiff].label}`, S.w / 2, S.h / 2 + 52, 15, '#94a3b8', 'center');
    }
    if (S.practice.enabled) drawText(`PRACTICE ${S.practice.speed}× · loop ${Math.round(S.practice.loopStart)}s–${Math.round(S.practice.loopEnd)}s`, S.w / 2, S.h - 34, 12, '#a78bfa', 'center');
    if (S.queue) drawText(`${S.queueKind === 'tour' ? 'TOUR' : 'SET LIST'} ${S.queueIndex + 1}/${S.queue.length}`, S.w / 2, S.h - 52, 12, '#94a3b8', 'center');
    if (S.particles) S.particles.render();
  }
  function renderPaused() {
    renderPlaying();
    const ctx = S.ctx;
    ctx.save(); ctx.fillStyle = 'rgba(2,6,23,0.78)'; ctx.fillRect(0, 0, S.w, S.h); ctx.restore();
    drawText('PAUSED', S.w / 2, S.h / 2 - 70, 36, '#fff', 'center', 900, '"Arial Black", system-ui, sans-serif');
    drawText('Audio paused on the same beat — resume picks up where you left off.', S.w / 2, S.h / 2 - 34, 13, '#94a3b8', 'center', 500);
    drawButton('Resume', S.w / 2 - 190, S.h / 2, 120, 40, 'resume', null, { active: true });
    drawButton('Restart', S.w / 2 - 60, S.h / 2, 120, 40, 'restart');
    drawButton('Quit to Select', S.w / 2 + 70, S.h / 2, 130, 40, 'quit');
    drawText('Esc/Enter resume · R restart · Q quit', S.w / 2, S.h / 2 + 64, 12, '#64748b', 'center', 500);
  }
  function renderResults() {
    const r = S.results;
    if (!r) return;
    drawText(r.cleared ? 'SONG CLEAR!' : 'SONG FAILED', S.w / 2, 56, 36, r.cleared ? '#a3e635' : '#f87171', 'center', 900, '"Arial Black", system-ui, sans-serif');
    drawText(`${r.track ? r.track.title : ''} · ${DIFFS[r.diff].label} · rating ${r.rating} · ×${r.mult}`, S.w / 2, 92, 14, '#94a3b8', 'center', 500);
    drawText(r.grade, S.w / 2, 170, 84, '#fbbf24', 'center', 900, '"Arial Black", system-ui, sans-serif');
    drawText(`Accuracy ${r.accuracy}%   ·   Max combo ${r.maxCombo}`, S.w / 2, 226, 16, '#fff', 'center');
    drawText(`Perfect ${r.counts.perfect}   Great ${r.counts.great}   Good ${r.counts.good}   Miss ${r.counts.miss}`, S.w / 2, 254, 15, '#e2e8f0', 'center');
    drawText(`Score ${r.score.toLocaleString()}${r.isBest ? '  —  NEW BEST!' : r.prevBest ? `  (best ${r.prevBest.score.toLocaleString()})` : ''}`, S.w / 2, 284, 16, r.isBest ? '#fbbf24' : '#fff', 'center');
    drawText(`${r.fc ? '★ FULL COMBO  ' : ''}${r.ap ? '★ ALL PERFECT' : ''}`, S.w / 2, 312, 15, '#fbbf24', 'center');
    drawText(`+${S.xpEarned} XP  ·  +${S.shardsEarned} Shards  ·  Skill rating ${skillRating()}`, S.w / 2, 342, 14, '#a78bfa', 'center');
    if (S.toast) drawText(S.toast, S.w / 2, 372, 13, '#94a3b8', 'center', 500);
    drawButton('Play again', S.w / 2 - 190, 410, 130, 42, 'resultsAgain', null, { active: true });
    drawButton('Song Select', S.w / 2 - 40, 410, 130, 42, 'resultsSelect');
    drawButton('Modifiers', S.w / 2 + 110, 410, 120, 42, 'mods');
    drawText('Enter play again · Esc song select', S.w / 2, 474, 12, '#64748b', 'center', 500);
    if (S.particles) S.particles.render();
  }
  function render() {
    const ctx = S.ctx;
    if (!ctx) return;
    S.clickables = [];
    ctx.save();
    // Stub-canvas safety: headless tests may pass a minimal ctx without
    // roundRect / gradients. Polyfill them here (presentation only).
    try {
      if (typeof ctx.roundRect !== 'function') {
        ctx.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); };
      }
    } catch (e) { /* ignore */ }
    // Background: dark gradient + beat-reactive glow.
    let grad = null;
    try { grad = ctx.createLinearGradient(0, 0, 0, S.h); } catch (e) { grad = null; }
    if (grad && grad.addColorStop) {
      grad.addColorStop(0, '#0b1026'); grad.addColorStop(0.6, '#131033'); grad.addColorStop(1, '#0b1026');
      ctx.fillStyle = grad;
    } else ctx.fillStyle = '#0b1026';
    ctx.fillRect(0, 0, S.w, S.h);
    if (!reducedMotion() && S.beatPulse > 0) {
      ctx.save(); ctx.globalAlpha = S.beatPulse * 0.12;
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(S.w / 2, S.h * 0.45, 120 + (1 - S.beatPulse) * 160, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // Spectrum visualizer (bottom strip) when an analyser is available.
    const spec = spectrumBars();
    if (spec && S.screen !== 'playing') {
      ctx.save();
      const bars = 48, bw = S.w / bars;
      for (let i = 0; i < bars; i++) {
        const v = spec[Math.floor((i / bars) * spec.length)] / 255;
        const h = 6 + v * 46;
        ctx.fillStyle = `rgba(34,211,238,${0.25 + v * 0.6})`;
        ctx.fillRect(i * bw + 2, S.h - h, bw - 4, h);
      }
      ctx.restore();
    }
    if (S.shake) S.shake.apply(ctx);
    if (S.screen === 'select') renderSelect();
    else if (S.screen === 'mods') renderMods();
    else if (S.screen === 'countdown' || S.screen === 'playing') renderPlaying();
    else if (S.screen === 'paused') renderPaused();
    else if (S.screen === 'results') renderResults();
    ctx.restore();
    if (S.particles && (S.screen === 'select' || S.screen === 'mods')) S.particles.render();
  }

  // ---- lifecycle ----
  function init(ctx, options) {
    S.ctx = ctx; S.opts = options || {};
    S.canvas = S.opts.canvas || null;
    S.w = S.opts.width || 960; S.h = S.opts.height || 600; S.dpr = S.opts.dpr || 1;
    S.audio = S.opts.audio || null;
    S.input = S.opts.input || null;
    S.rng = S.opts.rng || makeRng(S.opts.seed || 'beatfall');
    S.library = getTrackLibrary();
    ensureBlob();
    checkHyperUnlock();
    S.particles = ctx ? createParticles(ctx, { max: 300, reducedMotion: reducedMotion() }) : null;
    S.shake = createShake({ enabled: !(S.save.settings && (S.save.settings.reducedMotion || !S.save.settings.shake)) });
    S.screen = 'select'; S.selIndex = 0; S.scrollList = 0;
    S.laneCount = 4;
    S._navCooldown = 0; S._lastLanePress = [];
    // Canvas pointer/touch lanes (full-width lanes) + menu clicks.
    if (S.canvas && typeof S.canvas.addEventListener === 'function') {
      const add = (type, fn, opts) => { S.canvas.addEventListener(type, fn, opts); S.listeners.push([S.canvas, type, fn, opts]); };
      add('pointerdown', onPointerDown);
      add('pointerup', onPointerUp);
      add('pointercancel', onPointerUp);
      add('mousedown', onPointerDown);
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      const kd = (e) => onKeyDown(e);
      window.addEventListener('keydown', kd);
      S.listeners.push([window, 'keydown', kd, undefined]);
    }
    // Tween a subtle intro pulse on the title screen.
    const pulse = { v: 0 };
    S.tweens.push(tween(pulse, 'v', 1, 0.8, 'outQuad'));
  }
  function pause() { pauseGame(); }
  function resume() { resumeGame(); }
  function destroy() {
    S.destroyed = true;
    stopScheduler();
    for (const [el, type, fn, opts] of S.listeners) {
      try { el.removeEventListener(type, fn, opts); } catch (e) { /* ignore */ }
    }
    S.listeners = [];
    if (S.particles) S.particles.clear();
    S.particles = null;
  }
  function getRunSummary() {
    if (S.lastSummary) return S.lastSummary;
    return {
      score: S.score, best: (S.blob && S.blob.bests && S.track && S.blob.bests[S.track.id]) ? S.blob.bests[S.track.id].score : S.score,
      xpEarned: S.xpEarned, shardsEarned: S.shardsEarned,
      stats: { accuracy: S.accuracy, maxCombo: S.maxCombo, perfect: S.counts.perfect, great: S.counts.great, good: S.counts.good, miss: S.counts.miss, grade: gradeFor(S.accuracy) },
      seed: S.track ? S.track.seed : S.opts.seed, durationSec: Math.round(S.songTime * 10) / 10,
    };
  }

  return {
    id: 'beatfall',
    title: 'Beatfall',
    init, update, render, pause, resume, destroy, getRunSummary,
  };
}
