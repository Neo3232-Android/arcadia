# ARCADIA — SPEC.md

A static, offline, single-page arcade portal with 10 original Canvas 2D games,
a shared progression meta-layer, and fully procedural Web Audio. No backend,
no build step, no external assets. Open `index.html` (or serve the folder
with any static server) and it works.

## 1. File tree

```
arcadia/
  index.html            # shell: header, router outlet, footer, audio unlock overlay
  SPEC.md               # this file
  PROGRESS.md           # living checklist
  README.md             # run instructions, controls, systems overview
  css/
    main.css            # design tokens, layout, pages, components, responsive
    games.css           # shared game chrome (canvas wrap, HUD, overlays, touch controls)
  js/
    main.js             # boot: router, shell wiring, save load, audio unlock
    engine/
      rng.js            # mulberry32 + helpers (seeded RNG everywhere)
      loop.js           # fixed-timestep rAF loop, DPR scaling, FPS meter
      input.js          # keyboard (+rebinding), touch, gamepad (sticks/triggers)
      audio.js          # AudioEngine: synths, SFX, music sequencer, clock helper
      particles.js      # pooled particles, floating texts, screen shake, tweens
      save.js           # versioned localStorage save, migrations, export/import/reset
      bus.js            # tiny event bus (achievements, quests, toasts)
      toast.js          # UI toasts (achievement unlocks, rewards)
      replay.js         # input/state recorder + ghost playback
      registry.js       # game registry: id, meta, factory, lazy load
    meta/
      profile.js        # slots, name, avatar, level 1-100, titles, banners
      currency.js       # Shards earn/spend, shop inventory, equip
      season.js         # 50-tier season track, XP, next-reward preview
      achievements.js   # 80+ achievements, rarity, unlock toasts
      dailies.js        # date-seeded daily/weekly challenges, streaks, Daily Run board
      stats.js          # playtime, runs, per-game charts, heatmap, leaderboards
      quests.js         # per-game quests + cross-game quests
    ui/
      router.js         # hash router: #/ , #/game/<id>, #/profile, #/shop, #/season,
                        #   #/achievements, #/stats, #/settings, 404
      shell.js          # header, nav, mini audio control, continue/random buttons
      pages.js          # landing, profile, shop, season, achievements, stats, settings
      gamepage.js       # game page: canvas, side panel, pause, run summary
      settings.js       # sliders, toggles, rebinding UI, latency calibration
    games/
      serpent.js        # 1. Neon Serpent (roguelite snake)
      breaker.js        # 2. Neon Breaker (roguelite brick breaker)
      defender.js       # 3. Star Defender (shoot-em-up)
      paddle.js         # 4. Paddle Circuit (paddle sport career)
      lastlight.js      # 5. Last Light (survivor roguelite)
      citadel.js        # 6. Citadel Siege (tower defense)
      gravity.js        # 7. Gravity Dash (precision platformer)
      drift.js          # 8. Apex Drift (top-down arcade racer)
      halo.js           # 9. Iron Halo (2D fighting game)
      beatfall.js       # 10. Beatfall (rhythm game)
  tests/
    headless.js         # node smoke tests: loads each game module, runs frames,
                        #   asserts no throw, checks save round-trip, chart validation
    balance.js          # AI-vs-AI fighter sim, racer lap spread, TD wave sim,
                        #   rhythm bot playability check
```

All game modules are ES modules imported lazily by `registry.js` only when the
player opens that game (keeps first load fast). No module may import another
game module. All shared code lives in `js/engine` or `js/meta`.

## 2. Design system

- Dark esports aesthetic, glassmorphism panels (translucent, blur, 1px neon rim).
- CSS variables in `css/main.css`: `--bg`, `--panel`, `--ink`, `--muted`,
  `--neon-cyan #22d3ee`, `--neon-pink #f472b6`, `--neon-lime #a3e635`,
  `--neon-amber #fbbf24`, `--neon-violet #a78bfa`, `--danger #f87171`,
  radius `--r: 14px`, spacing scale, shadows.
- Font stack (system only, no external fonts):
  `--font-display: "Arial Black", "Segoe UI", system-ui, sans-serif` for
  headings/scores; `--font-body: system-ui, "Segoe UI", Roboto, sans-serif`.
- Every page: header with logo, nav (Games, Profile, Shop, Season,
  Achievements, Stats, Settings), Shards balance, level badge, mini audio
  control (play/pause + volume). Footer minimal.
- Responsive 360px–4K. Canvas scales to container width, DPR-aware.
- Reduced motion (`prefers-reduced-motion` + setting): disable shake, flashes,
  background animation. No flashing faster than 3 Hz by default.
- Keyboard-navigable menus, ARIA labels on interactive controls, visible focus.

## 3. The Game interface (STRICT — every game implements all of it)

```js
// js/games/<id>.js — default export is a factory:
export default function createGame() {
  return {
    id: 'serpent',                 // registry id, stable
    title: 'Neon Serpent',
    // init(ctx, options): options = { canvas, width, height, dpr, save,
    //   audio, input, rng, seed, difficulty, callbacks: { onEvent, onGameOver,
    //   onVictory, onPause, onToast, addXP, addShards, recordRun } }
    init(ctx, options) {},
    update(dt) {},                  // dt = fixed 1/60 seconds
    render() {},                   // draw current state to ctx
    pause() {}, resume() {},       // must suspend audio nodes + loop work
    destroy() {},                  // remove ALL listeners, stop ALL audio nodes
    getRunSummary() {},            // { score, best, xpEarned, shardsEarned,
                                   //   stats: {...}, seed, durationSec }
  };
}
```

Rules:
- Games NEVER touch `localStorage` directly — use `options.save` (the save
  API) and `options.callbacks` for XP/Shards/run recording.
- Games NEVER create their own `AudioContext` — use `options.audio`.
- Games NEVER add `window`/`document` listeners without removing them in
  `destroy()`. Keep a local `this._listeners` list.
- Games render at logical size `options.width x options.height` (the canvas
  backing store is scaled by DPR in `loop.js`); game code uses logical units.
- Fixed timestep: `update(dt)` is called with `dt = 1/60` exactly, possibly
  multiple times per frame; `render()` once per frame. No game logic in
  `render()`.
- Pause: `pause()` stops the loop's update calls; the game must also duck its
  music. Auto-pause on `visibilitychange` / window blur is handled by the
  shell, which calls `game.pause()`.
- Every game has: title screen, how-to-play, pause overlay, game-over and/or
  victory screen, restart, difficulty scaling, juice (particles, shake, hit
  flash, score pop-ups, easing). No placeholders.

## 4. Engine modules (API contracts)

### rng.js
```js
export function mulberry32(seed) -> function() // returns [0,1)
export function hashSeed(str) -> uint32         // string -> seed
export function makeRng(seed) -> { next(), int(min,max), pick(arr),
  shuffle(arr), range(min,max), chance(p), gaussian() }
export function dailySeed(dateStr) -> uint32    // YYYY-MM-DD -> seed (dailies)
```
All procedural content (levels, tracks, songs, perks, boards) derives from a
seed so a run/track/song is reproducible and shareable. Show the seed on the
run summary; allow entering a seed to replay it.

### loop.js
```js
export function createLoop({ canvas, update, render, onFps }) -> { start(),
  stop(), setPaused(bool), resize(w,h,dpr) }
```
Fixed timestep accumulator, `dt = 1/60`, max 5 steps/frame (spiral-of-death
guard), DPR-aware canvas sizing, FPS meter (exposed for the 60 FPS target).

### input.js
```js
export function createInput({ canvas, bindings }) -> {
  keys: Set, pressed(code), axis(name), // keyboard
  touch: { stick: {x,y,active}, buttons: Set },
  gamepad: { connected, axes, buttons, pressed(i) },
  onAction(name, fn), rebind(action, code), destroy() }
```
Keyboard bindings are rebindable and persisted in save. Touch: virtual
joystick + contextual buttons rendered by each game (shared helper in
`input.js`: `drawStick`, `drawButtons`). Gamepad: standard mapping, analog
sticks, triggers; poll each frame.

### audio.js
```js
export function createAudio() -> {
  ctx, master, musicBus, sfxBus,
  unlock(), setVolume({master,music,sfx}), duckMusic(level),
  sfx(name, opts),          // named synth SFX (see SFX list)
  music: { start(trackId, opts), stop(), crossfade(trackId), setIntensity(0..1) },
  now() -> AudioContext.currentTime,   // clock helper for rhythm sync
  schedule(fn, time),       // lookahead scheduler helper
  analyser() -> AnalyserNode,
  destroy() }
```
Music: per-game looping tracks built from a small step sequencer (bass, lead,
arp, pad, drums) with chord progressions, scales, filters, sidechain-style
ducking. Distinct style/key/BPM per game (see §7). Menu theme + shop/profile
ambience. SFX are synthesized (osc/noise/filter envelopes) — no audio files.
Respect autoplay: audio starts only after a user gesture (unlock overlay).
Pause on tab hide; duck in pause menus; volumes persisted.

SFX names (all games share): `uiClick, uiHover, uiBack, coin, gem, powerup,
levelup, hit, hurt, explode, shoot, slash, jump, dash, pickup, wave,
bossWarn, victory, defeat, highscore, achievement, purchase, error, countTick,
go, engineStart, drift, boost, punch, block, ko, roundStart, noteHit,
noteMiss, comboLost`.

### particles.js
```js
export function createParticles(ctx) -> { spawn(opts), burst(x,y,opts),
  text(x,y,str,opts), update(dt), render(), clear() }
export function createShake() -> { add(mag), update(dt), apply(ctx) }
export function tween(obj, prop, to, dur, ease) // + easings: linear, inOut,
  // outBack, outBounce, outElastic, inQuad, outQuad
```
Object pooling for particles and floating texts. Cap counts on low-end
(reduced-motion / small screens reduce counts).

### save.js
```js
export const SAVE_VERSION = 3;
export function loadSave() -> saveObj   // try/catch, migrate, validate, fallback
export function writeSave(save)         // debounced, try/catch
export function exportSave() -> string  // JSON download
export function importSave(json) -> bool
export function resetSave()
export function newSave() -> saveObj
```
Save schema (v3):
```js
{ version: 3, slots: [ { name, avatar, level, xp, shards, createdAt } x3 ],
  activeSlot: 0,
  settings: { master, music, sfx, muted, shake, reducedMotion, colorblind,
    bindings: { <action>: <code> }, touchLayout, gamepad, latencyMs,
    visualOffsetMs, rubberBand },
  meta: { seasonTier, seasonXP, streak, lastLogin, achievements: {id: ts},
    mastery: { gameId: { rank, xp, challenges: {id: done} } },
    unlocks: { skins: [], costumes: [], musicPacks: [], noteSkins: [],
      trails: [], frames: [], themes: [] },
    dailies: { date: { id: done } }, weekly: { id: done },
    stats: { playtimeSec, runs, perGame: { gameId: { runs, best, time } },
      heatmap: { 'YYYY-MM-DD': minutes } },
    leaderboards: { <modeKey>: [ { name, score, date } x10 ] },
    runHistory: [ { gameId, score, seed, date } x50 ] },
  games: { serpent: {...per-game saves...}, breaker: {...}, ... } }
```
Migrations: v1→v2 (add season), v2→v3 (add dailies/weekly). Corrupt save:
catch parse errors, back up raw string to `arcadia.save.corrupt`, start fresh,
show a toast "Save was corrupted — started fresh (old data backed up)".

### bus.js / toast.js / replay.js
- `bus`: `on(evt, fn)`, `emit(evt, payload)`, `off`. Events:
  `achievement`, `quest`, `xp`, `shards`, `toast`, `runEnd`, `dailyDone`.
- `toast`: queue, max 3 visible, auto-dismiss, types (info, reward, achievement).
- `replay`: record input samples per fixed step (or state snapshots for
  ghosts); `start(seed)`, `record(step, input)`, `stop() -> data`,
  `play(data, applyFn)`; used for best-ghost in Gravity Dash / Apex Drift
  time trials and for seed replay.

## 5. Meta-layer design

- **Profile**: 3 slots. Name, avatar (procedural canvas avatar picker:
  shapes/colors), level 1–100 from XP (any game), titles + banners as level
  rewards (e.g. Lv5 "Rookie", Lv25 "Arcade Regular", Lv50 "Neon Legend").
- **Shards**: one soft currency. Earned from play (runs, dailies, season,
  achievements). Spent in Cosmetic Shop. No real money, no timers.
- **Shop**: themes, serpent/ship/paddle/car skins, fighter costumes, note
  skins, particle trails, UI frames, music packs. Buy → equip. Prices in
  Shards. Owned state persisted.
- **Season Track**: 50 tiers, advanced by XP. Each tier shows its reward;
  "next reward" preview always visible in header/sidebar. Rewards are
  cosmetics + Shard bundles.
- **Achievements**: 80+ across games + cross-game ("play all 10 games in a
  day", "earn 1000 Shards in a day", "win 3 different games in a row").
  Rarity tiers: Common, Rare, Epic, Legendary. Unlock toasts.
- **Dailies**: 3 seeded daily challenges (date-seeded, same for everyone):
  e.g. Serpent seed, Daily Race track, Daily Song. Weekly challenge.
  Login streak with escalating rewards. Daily Run local leaderboard.
- **Mastery**: per-game rank levels, challenge lists, milestone unlocks.
- **Run summary** (after every run/race/match/song): XP breakdown, progress
  bars toward next unlocks, personal-best comparison, near-miss messages
  ("42 points from your best!", "0.3s off your ghost!"), one-click Play again,
  seed code shown + "copy seed".
- **Stats dashboard**: playtime, runs, per-game charts (canvas bar/line),
  heatmap of play days, local top-10 leaderboards per mode.
- **Hook rules**: always show progress toward something; reward every
  session; sessions 2–15 min; variety via mutators/dailies. No dark patterns.

## 6. Site structure & routing

Hash router (`#/`, `#/game/<id>`, `#/profile`, `#/shop`, `#/season`,
`#/achievements`, `#/stats`, `#/settings`, `#/404`). Landing: animated hero
(canvas starfield/particles), 10 game cards with live animated previews
(small canvases running each game's attract mode), filters (genre, session
length), Continue, Random game, Daily challenges panel, featured-game rotation.
Game page: centered canvas + side panel (controls, high scores, current
quests), fullscreen button, quick settings. Loading screen with progress
(assets are code-generated, so this is fast — show module load progress).
Custom 404 page.

## 7. Per-game music styles (procedural, distinct)

| Game | Style | Key | BPM |
|---|---|---|---|
| Menu | synthwave pad | Am | 96 |
| Serpent | synthwave | Am | 112 |
| Breaker | chiptune | C | 140 |
| Defender | space electro | Dm | 128 |
| Paddle | funk electro | G | 116 |
| Last Light | dark ambient | Em | 90 |
| Citadel | orchestral-ish synth | Fm | 100 |
| Gravity | chiptune | C | 150 |
| Drift | drum-and-bass | Am | 174 |
| Halo | heavy breakbeat/industrial | Bm | 140 |
| Beatfall | per-song generated | varies | 90–190 |

Boss themes: tense electronic, +8–12 BPM, extra percussion layer. Intensity
layers (0..1) build with level/score/speed/danger. Crossfades on transitions.

## 8. Game-by-game systems (summary; full detail lives in each game's header comment)

1. **Neon Serpent** — roguelite snake. Score target per level → draft 1 of 3
   perks (25+ across rarities: Ghost Tail, Magnet, Bomb Apples, Dash, Shed
   Tail, Golden Apples, Time Dilation…). Mutators (moving walls, portals, ice,
   darkness). Rival-serpent AI boss every 5 levels. Combo chains. Meta:
   skins, starting perks, 3 difficulties + ascension modifiers.
2. **Neon Breaker** — roguelite brick breaker. Branching campaign map (3 acts;
   nodes: fight, elite, shop, event, boss). Handcrafted + procedural boards.
   Ball types (fire, ice, chain-lightning, split), 20+ relics, paddle
   power-ups (laser, magnet, wide, multi-ball), multi-hit/armored bricks,
   3 bosses with phases. In-run shop currency, meta unlocks, endless mode.
3. **Star Defender** — shoot-em-up. 4 ships (stats + abilities), hangar
   upgrade tree, swappable/combinable weapon modules (spread, beam, homing,
   drones). 5 stages, scripted waves, bullet patterns, parallax, mid-bosses,
   multi-phase stage bosses. Graze scoring, bomb, shield, lives, multiplier
   chain, difficulty modifiers for bonus credits.
4. **Paddle Circuit** — paddle sport career. Spin/angle physics. Quick Match
   (AI x3 difficulties), Local 2-player, CIRCUIT career (8-opponent ladder,
   distinct AI personalities + tells, arena hazards). Paddle upgrades/perks
   between matches, tournament bracket UI, final boss opponent. AI: reaction
   time + error models, beatable but not dumb.
5. **Last Light** — survivor roguelite. Auto-attack hero, swarming arena, XP
   gems, level-up draft (weapons + passives), weapon EVOLUTIONS (weapon +
   paired passive). 3 characters (unique starting weapons), 3 stages
   (distinct enemies/hazards), 15-min runs, timed elites, final boss.
   Hundreds of enemies: pooling + spatial hashing. Meta: permanent shop,
   unlockable characters/weapons, run history.
6. **Citadel Siege** — tower defense. 3 maps (one branching), 8 tower types x
   2 upgrade paths + capstone, enemy resistances, flyers, healers, bosses.
   Hero unit with active abilities, wave previews, speed controls, Campaign
   (10 waves/map), Endless. Tech tree with meta currency.
7. **Gravity Dash** — precision platformer. Coyote time, jump buffering,
   variable jump, dash, wall slide, gravity-flip. 30 handcrafted levels in
   3 worlds, checkpoints, hazards, collectibles, boss chases, bronze/silver/
   gold time medals, instant respawn. Personal-best ghost, speedrun timer,
   daily challenge level (modifier-based).
8. **Apex Drift** — top-down arcade racer. Arcade-sim hybrid: slip angle,
   per-surface grip (asphalt/dirt/ice/wet), weight transfer, soft collisions.
   Drift charges 3-level mini-turbo (colored spark tiers). Nitro, slipstream,
   boost pads, jumps, oil slicks. 12 spline tracks in 3 cups + seeded
   procedural generator with validity checker (no self-intersections, min
   corridor width). Weather (rain) changes grip mid-race. Garage: 6 cars,
   part upgrades, tuning sliders, livery editor. Modes: Grand Prix (3 cups x
   4 races), Time Trial + ghost, Drift Attack, Elimination, Daily Race.
   AI: 8 driver personalities, racing-line following + skill errors,
   overtaking/defending, optional rubber-banding toggle. HUD: minimap, lap/
   split times, position, speedometer, nitro bar. Touch + tilt steering.
   Audio: RPM engine, gear shifts, tire squeal, turbo whoosh, intensity-
   following music.
9. **Iron Halo** — 2D fighting game. Deterministic 60 Hz frame simulation:
   startup/active/recovery, hitboxes/hurtboxes, hitstun/blockstun, hitstop,
   pushback, input buffering (~6f), cancel windows, combo scaling, throws +
   tech, dodge/roll, block (stand/crouch), jump attacks, air dash. Controls:
   light, heavy, special, block, throw + directions. Motion inputs
   (quarter-circle, charge, double-tap) + Simple Mode toggle + touch
   controls. Halo meter: build from dealing/taking damage; spend on EX moves,
   cancels, supers, combo-breaker burst. 8 fighters (rushdown, zoner,
   grappler, trickster, all-rounder, glass cannon, counter-fighter, setplay),
   10+ moves each, procedural skeletal rigs in canvas, unique palettes + 2
   alt colors each. 6 stages with parallax + ambient life. Modes: Arcade
   ladder (8 matches + rival + multi-phase boss), local Versus (keyboard
   split + gamepads), Survival, Training (hitbox display, frame-data overlay,
   dummy record/playback, input display), Combo Trials (10/character).
   AI: 5 tiers, behavior trees, reads, mix-ups, anti-airs, punishing blocked
   moves, adapts to repeated habits; same inputs/frame data as player.
   Meta: mastery ranks, costume unlocks, move list, rival system. Balance:
   headless AI-vs-AI sim targeting 45–55% win rates.
10. **Beatfall** — rhythm game. 4-lane highway (+ unlockable 6-lane Hyper),
    tap + hold notes + chords. Seeded procedural composer: charts derived
    from the same scheduled music events as the audio, so notes lock to the
    beat. AudioContext.currentTime + lookahead scheduling. 24 original tracks
    across 6 genres (BPM 90–190), 3–4 chart difficulties with numeric
    ratings. Chart generator shapes density curves/patterns (streams, jumps,
    trills) + playability validation (no impossible hand movements).
    Judgments Perfect/Great/Good/Miss with timing windows, early/late
    indicators, combo, accuracy %, grades S+–D, life gauge, full-combo /
    all-perfect medals. Modifiers: scroll speed, mirror, random, hidden,
    sudden, half/double-time (correct audio tempo), no-fail; score
    multipliers. Latency calibration wizard (audio + visual offset, saved per
    device). Modes: Song Select (sort/filter/preview), Practice (section
    loop, speed), Daily Song (seeded), Set List (4-song marathon, shared
    life), unlock-gated Tour. Input: rebindable keyboard, full-width touch
    lanes, gamepad. Visuals: lane flashes, hit particles, beat-reactive
    background, AnalyserNode spectrum visualizer. Meta: songs unlock by
    account level/achievements, per-song bests, skill rating from top plays.

## 9. Testing & QA

- `node --check` on every JS file after every change (ES modules: use
  `node --input-type=module --check` via a wrapper or `.mjs` check script).
- `tests/headless.js`: loads each game module in Node with stubbed canvas/
  audio/DOM, runs N fixed steps, asserts no throw, exercises pause/resume/
  destroy, save round-trip, seed reproducibility (same seed → same level).
- `tests/balance.js`: fighter AI-vs-AI sim (win-rate matrix), racer AI lap
  spread, TD wave clear-rate sim, rhythm bot plays every chart (hittable +
  well-paced), roguelite perk draft sim (no dead drafts).
- Browser QA: serve locally (`python3 -m http.server`), open in cloud
  browser + device browser, screenshot every page/game at desktop (1440px)
  and mobile (390px), fix glitches. Console must be error-free.
- Final QA: fresh-save full meta loop (play → earn XP → unlock → buy →
  equip), corrupted-save recovery test.
- README.md with run instructions, controls per game, systems overview,
  features list.

## 10. Naming & originality

All names, characters, tracks and mechanics are original. Do NOT use:
Snake, Breakout, Pong, Space Invaders, Mario Kart, Street Fighter, Guitar
Hero, Vampire Survivors, or any other trademarked/copyrighted name. The
game titles above (Neon Serpent, Neon Breaker, Star Defender, Paddle
Circuit, Last Light, Citadel Siege, Gravity Dash, Apex Drift, Iron Halo,
Beatfall) are the approved original names.
