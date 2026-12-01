# ARCADIA — Play. Earn. Unlock.

A static, offline arcade portal with **10 original browser games**, a shared
progression meta-layer, and fully procedural audio. No backend, no build step,
no external assets — all art is drawn in code and all music and sound effects
are synthesized live with the Web Audio API.

## Run it

Serve the folder with any static server, then open it in a browser:

```bash
python3 -m http.server 8901
# open http://localhost:8901/
```

Or open `index.html` directly (ES modules require a server in some browsers,
so the static server is the reliable route). Everything runs offline after
the first load. Progress is saved in `localStorage`.

## The 10 games

| Game | Genre | In short |
|---|---|---|
| Neon Serpent | Roguelite | Snake, evolved: level targets, draft 1 of 3 perks from 26, mutator levels, rival-serpent boss every 5 levels, combo scoring, skins, 3 difficulties + ascension. |
| Paddle Circuit | Arcade / career | Spin-and-angle paddle sport. Quick Match, local 2-player, and a CIRCUIT career ladder against 8 AI personalities with tells, arena hazards, upgrades, and a final boss. |
| Neon Breaker | Roguelite | Branching campaign map (3 acts: fight / elite / shop / event / boss), 4 ball types, 20+ relics, paddle power-ups, armored bricks, 3 phase bosses, endless mode. |
| Gravity Dash | Precision platformer | 30 handcrafted levels in 3 worlds. Coyote time, jump buffering, dash, wall slide, gravity-flip. Time medals, personal-best ghost, speedrun timer, daily challenge level. |
| Beatfall | Rhythm | 4-lane highway (+ unlockable 6-lane Hyper). 24 procedurally composed original tracks across 6 genres (BPM 90–190), 96 charts, judgments, modifiers, latency calibration, Daily Song, Set Lists, Tour. |
| Apex Drift | Arcade racer | Top-down racing with slip angle, per-surface grip, 3-level drift mini-turbo, nitro, slipstream, boost pads, jumps, oil slicks. 12 spline tracks in 3 cups + seeded procedural tracks, weather, garage (6 cars, upgrades, tuning, livery), Grand Prix / Time Trial / Drift Attack / Elimination / Daily Race, 8 AI driver personalities. |
| Star Defender | Shoot-em-up | 4 ships with distinct stats and abilities, hangar upgrade tree, combinable weapon modules, 5 stages with scripted waves and multi-phase bosses, graze scoring, bombs, shields, multiplier chains. |
| Iron Halo | 2D fighting | Deterministic 60 Hz frame simulation: startup/active/recovery, hitboxes, hitstun/blockstun, hitstop, buffering, cancels, throws, air dash. 8 fighters (10+ moves each), Halo meter (EX moves, cancels, supers, burst), Arcade / Versus / Survival / Training / Combo Trials, 5 AI tiers. |
| Last Light | Survivor roguelite | Auto-attacking hero vs the swarm. XP gems, level-up drafts, weapon EVOLUTIONS (weapon + paired passive), 3 characters, 3 stages, 15-minute runs, timed elites, final boss, permanent upgrade shop. |
| Citadel Siege | Tower defense | 3 maps (one branching), 8 tower types × 2 upgrade paths + capstone, enemy resistances, flyers, healers, bosses, hero unit with abilities, wave previews, speed controls, Campaign (10 waves/map), Endless, tech tree. |

## Controls (defaults; rebindable in Settings)

- **Move:** WASD / arrow keys, virtual joystick on touch, left gamepad stick.
- **Actions:** J / K / L / Space (context per game), Enter to confirm, Esc to pause.
- **Beatfall:** D F J K (4-lane), rebindable; full-width touch lanes; gamepad supported.
- **Iron Halo:** Light / Heavy / Special / Block / Throw + directions; motion inputs (quarter-circle, charge, double-tap) or Simple Mode; touch buttons on mobile.
- **Paddle Circuit:** P1 WASD, P2 arrows in local 2-player.
- **Apex Drift:** steering + throttle/brake; touch steering and optional tilt steering on mobile.

## The meta-layer

- **Profile:** 3 save slots, name, avatar, account level 1–100 from XP earned in any game, with titles and banners as level rewards.
- **Shards:** one soft currency earned from play, spent in the Cosmetic Shop (themes, skins, fighter costumes, note skins, particle trails, UI frames, music packs). No real money, no timers.
- **Season Track:** 50 tiers advanced by XP, with a "next reward" preview always visible.
- **Achievements:** 81 across games and cross-game (e.g. play all 10 games in a day), with rarity tiers and unlock toasts.
- **Dailies:** 3 seeded daily challenges (same for everyone, every day) + a weekly challenge, login streak with escalating rewards, and a local Daily Run leaderboard.
- **Mastery:** per-game rank levels, challenge lists, milestone unlocks.
- **Run summary:** after every run/race/match/song — XP breakdown, progress bars toward next unlocks, personal-best comparison, near-miss messages, seed code, one-click Play Again.
- **Stats dashboard:** playtime, runs, per-game charts, heatmap of play days, local top-10 leaderboards per mode.
- **Seeds:** every run, track, and song shows a seed code; enter a seed to replay the same one.

## Save system

Versioned schema (v3) in `localStorage`, with migrations, Export/Import Save
(JSON file), and Reset Save in Settings. A corrupted save is backed up and
replaced with a fresh one instead of crashing.

## Audio

Procedural music via Web Audio: a unique looping track per game (synthwave,
chiptune, dark ambient, drum-and-bass, heavy breakbeat, and more), a menu
theme, boss themes, and dynamic intensity layers that build with danger,
speed, or score. Full synthesized SFX set. Volumes and mute persist; audio
pauses on tab hide and ducks in pause menus. Beatfall's music is its
procedural song library, scheduled off `AudioContext.currentTime` with
lookahead for tight timing.

## Tech

- Static site: HTML, CSS, vanilla JavaScript (ES modules). No build step.
- Canvas 2D gameplay, DOM/CSS UI. DevicePixelRatio-aware, fixed-timestep
  loop (60 Hz), object pooling.
- Seeded RNG (mulberry32) for all procedural content — runs, tracks, and
  songs are reproducible and shareable.
- Structure: `js/engine` (loop, RNG, save, audio, input, particles, bus,
  toast, replay, registry), `js/games` (one module per game, all implementing
  the same Game interface), `js/meta` (profile, currency, season,
  achievements, dailies, stats, quests), `js/ui` (router, shell, pages,
  game page, settings), `css`, `tests`.

## Tests

```bash
npm test   # node tests/headless.js && node tests/balance.js
```

- `tests/headless.js` (86 checks): every game constructed via the registry,
  600 fixed steps with scripted input, pause/resume, run-summary shape,
  destroy with listener-leak check, seed reproducibility, save round-trip,
  migration, corrupt recovery, export/import/reset.
- `tests/balance.js` (122 checks): Iron Halo AI-vs-AI win-rate matrix (all 8
  fighters 45–55%), Apex Drift lap-time spread, Citadel Siege wave sim,
  Beatfall rhythm bot (100% hit rate on all 96 charts), Serpent/Breaker
  draft sims.

## Accessibility

Keyboard-navigable menus, ARIA labels, `prefers-reduced-motion` support,
screen-shake toggle, colorblind palettes, reduced flashing (nothing faster
than 3 Hz by default), auto-pause on blur.

## Known limitations

- Halo matchup cells stay polarized by design (hard counters); the 45–55%
  balance target holds per fighter, not per matchup cell.
- Drift's `simulateLap` used for AI balance checks is analytic, not a
  physics lap; the live game drives with real physics.
- Last Light's full 900-second victory path was verified by code inspection,
  not a completed headless simulation.
- Citadel's tech tree uses per-game Relics, not global Shards.
- Paddle Circuit local 2-player on touch is unsupported (P2 needs keyboard
  or gamepad).
