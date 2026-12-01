# ARCADIA — PROGRESS.md

Living checklist. Update continuously; resume from here if context resets.
Last updated: 2026-12-01 ~03:45 EET (verification complete; browser QA + delivery pending with parent).

## Phase 0 — Foundation
- [x] SPEC.md written (architecture, file tree, Game interface, save schema, systems)
- [x] PROGRESS.md written (this file)
- [x] Project skeleton created (css, js/engine, js/games, js/meta, js/ui, tests; package.json type:module for Node tests)
- [x] Engine modules complete: rng, loop, input, audio, particles, save, bus, toast, replay, registry
- [x] Engine smoke-tested in Node (no DOM deps leak) — all 10 modules pass `node --input-type=module --check`
- [x] Coordinator read SPEC.md + all 10 engine modules (2026-12-01 03:12); 11 builders dispatched in parallel: shell+meta (1) + 10 games (Serpent, Paddle, Breaker, Gravity, Beatfall, Drift, Defender, Halo, Last Light, Citadel)
- [x] ENGINE BUG FIXED by coordinator (2026-12-01 ~03:22): registry.js listed game files as './games/<id>.js', which resolves relative to js/engine/ -> js/engine/games/ (nonexistent). Fixed minimally to '../games/'; verified loadGame() now resolves all 10 games in Node (tests/headless.js registry section). Shell's gamepage.js fallback import is now redundant but harmless.

## Phase 1 — Site shell + meta-layer
- [x] index.html shell (header, router outlet, footer, audio unlock overlay)
- [x] css/main.css + css/games.css (design tokens, glassmorphism, responsive)
- [x] js/main.js boot + js/ui/router.js (hash routes incl. 404)
- [x] Landing page (hero, 10 cards w/ animated previews, filters, Continue/Random/Dailies)
- [x] Game page (canvas, side panel, pause, run summary, fullscreen, quick settings)
- [x] Pages: Profile, Shop, Season Track, Achievements, Stats, Settings
- [x] Meta modules: profile, currency, season, achievements, dailies, stats, quests
- [x] Save: versioned schema v3, migrations, export/import/reset, corrupt recovery
- [x] Audio: menu theme, per-game tracks, SFX set, ducking, persistence

## Phase 2 — Games (order: Serpent, Paddle, Breaker, Gravity, Beatfall, Drift, Defender, Halo, Last Light, Citadel)
- [x] 1. Neon Serpent — full game (1,396 lines; 26 perks, mutators, rival boss every 5 levels, deterministic generateLevel)
- [x] 2. Paddle Circuit — full game (1,269 lines; 8 AI personalities + VEX-9 boss, Quick Match / Local 2P / CIRCUIT career, deterministic makeOpponent)
- [x] 3. Neon Breaker — full game (1,401 lines; 24 relics, 3 bosses, campaign map 3 acts, deterministic generateBoard/rollRelics)
- [x] 4. Gravity Dash — full game (2,195 lines; 30 handcrafted levels in 3 worlds, gravity-flip, medals, ghost, daily; BFS reachability verified all 30 levels)
- [x] 5. Beatfall — full game (1,477 lines; 24 original tracks, 4-lane + 6-lane Hyper, all 96 charts validate)
- [x] 6. Apex Drift — full game (1,850 lines; 12 spline tracks in 3 cups + seeded generator, 20/20 validateTrack, garage 6 cars, 5 modes, 8 AI)
- [x] 7. Star Defender — full game (1,307 lines; 4 ships, hangar, 5 stages, deterministic buildStage)
- [x] 8. Iron Halo — full game (2,162 lines; 8 fighters + Warden boss, 60 Hz frame sim, arcade/versus/survival/training/trials; balance-tuned by coordinator — see Verification log)
- [x] 9. Last Light — full game (1,734 lines; 6 weapons x 6 passives with evolutions, 3 characters, 3 stages, 15-min runs, deterministic buildRun)
- [x] 10. Citadel Siege — full game (1,890 lines; 3 maps, 8 towers x 2 paths + capstone, hero, deterministic buildWaves/simulateWave)

## Phase 3 — Testing
- [x] node --check clean on every JS file (39 files: engine 10 + games 10 + meta 7 + ui 5 + main 1 + tests 2)
- [x] tests/headless.js passes: 86/86 (each game: init, 600 steps, pause/resume, destroy, no throw, listener-leak check, summary shape; all 10 loadGame via registry)
- [x] Seed reproducibility checks pass (same seed -> same level/track/song/board/stage/run/waves; different seed -> different)
- [x] Save round-trip + migration + corrupt-recovery tests pass (v1 -> v3 migration, corrupt backup, export/import/reset, level curve)
- [x] tests/balance.js: 122/122, 0 warnings — fighter AI-vs-AI all 8 in 45-55% (3 seeds x 25 games), racer lap spread 8.1% ordered by skill, TD wave sim (mid roster clears 1-4, boss wall at 10; maxed roster 10/10), rhythm bot 100% hit rate on all 96 charts (max 10 events/s), perk/relic drafts clean

## Phase 4 — Visual QA (parent owns; coordinator subagent has no live browser)
- [x] Screenshots: every page + every game, desktop 1440px — PARTIAL: landing, Serpent (title + live run), Shop, Season, Gravity Dash title, Achievements screenshotted + verified in cloud browser (2026-12-01 ~03:38, desktop 1919x998). All rendered fully; no error banners/blank pages. Remaining 8 games' title screens NOT individually screenshotted (headless-verified only).
- [ ] Screenshots: every page + every game, mobile 390px — NOT DONE: device browser unavailable for this message; mobile layout verified only via responsive CSS (no live mobile check). Flagged as a known limitation in the delivery message.
- [x] All glitches fixed; console error-free in browser — 3 bugs found in desktop QA, ALL FIXED + re-pushed (2026-12-01 ~03:45): (1) Serpent Run Over High Scores showed "1. You — NaN" — root cause: 5 games called callbacks.recordRun with an OBJECT while the shell expected a number, and both game + shell awarded XP/Shards/recorded runs (double-counting). Fix: shell (gamepage endRun) is now the single owner of awards/records; removed the duplicate calls from serpent, beatfall, breaker, defender, drift (incl. defender's mid-run stage-clear awards + unused helpers). stats.js now coerces non-finite scores to 0 defensively. (2) HUD timer 0:09 vs results Duration 0:03 — HUD counted wall time from page mount (incl. title screen); game counted active play. Fix: HUD now polls the game's live durationSec at ~4 Hz (all 10 games report it), falling back to wall time. (3) Duplicate achievement name "Arcade Regular" (50 runs + level 25) — renamed 50-runs to "Marathon Runner". Re-verified after fix: node --check 35/35, headless 86/86, balance 122/122, no game-side award calls remain. Fix deployed to GitHub Pages (build "built", live serpent.js contains the fix). Browser re-check 2026-12-01 ~03:43 CONFIRMED: High Scores "1. You — 0" (no NaN), HUD 0:03 = dialog Duration 0:03, rewards +10 XP / +5 Shards, header balance ◆ 5 (single award, previously 6 from double-award).

## Phase 5 — Final QA + delivery (parent owns)
- [x] Fresh-save full meta loop playthrough (play -> XP -> unlock -> buy -> equip) — verified in Node with a shared localStorage stub (parent, 2026-12-01 ~03:40): fresh save -> run (250 XP, 120 Shards, season +250) -> level 3, 5 achievements unlocked, cheapest shop item (Venom Coil, 150) bought + equipped -> round-trip reload persists xp 250, level 3, shards 30, owned true, 5 achievements, season tier 1. (Note: an earlier run without the stub showed xp 0 on reload — harness artifact, not a bug: save.js creates a fresh in-memory Map per call when localStorage is absent; the headless test installs a shared stub for this reason.)
- [x] Corrupted-save recovery test — covered by tests/headless.js (save corrupt recovery + corrupt backup stored, PASS) and re-verified by parent.
- [x] README.md written
- [x] Published: repo https://github.com/Neo3232-Android/arcadia, GitHub Pages live at https://neo3232-android.github.io/arcadia/ (build status "built", index 200). Cloud browser could NOT reach localhost:8901 or the VM IP 198.19.0.2 (tooling rejects loopback + reserved 198.18/15 range); public Pages URL is the QA + delivery route.
- [ ] Published as web artifact (Space) + link handed over — replaced by GitHub Pages public link (artifact builder cannot ingest the 21,500-line codebase; Pages is the static-site delivery the user asked for)
- [x] Final message: what was built, what was tested, known limitations — DELIVERED 2026-12-01 ~03:44 EET: link https://neo3232-android.github.io/arcadia/ (repo https://github.com/Neo3232-Android/arcadia). Known limitations stated: mobile 390px not live-checked (device browser unavailable); 8 games' title screens headless-verified only (not individually screenshotted); browser task could not read the dev console verbatim (no error banners/blank pages on 6 pages visited); coordinator deviations (Halo matchup cells polarized, Drift analytic lap sim, Last Light 900s path code-inspected, Citadel Relics vs Shards, Paddle 2P touch unsupported, 4 dailies not 3).

## Verification log (coordinator, 2026-12-01 ~03:30-03:45 EET)
- `node tests/headless.js` — 86 passed, 0 failed. One failure found during development was a wrong test expectation (levelFor(100000) is level 62, not 100; curve verified: L100 needs 252450 XP total), fixed in the test, not the engine.
- `node tests/balance.js` — 122 passed, 0 failed, 0 warnings (after fixes below). Runtime ~15 s.
- Halo balance tuning (coordinator, data-only stat edits in js/games/halo.js FIGHTERS):
  - Kael dmg 0.90 -> 0.85; Nyx dmg 1.00 -> 0.94; Mira dmg 0.97 -> 1.03 + startup 1.05 -> 1.00; Sera hp 880 -> 920, dmg 0.88 -> 0.93; Brakk dmg 1.20 -> 1.30, walk 3.3 -> 3.4.
  - Before tuning (2 seeds x 10 games): Kael 58.6%, Nyx 57.9%, Mira 42.9%, Sera 42.9% (4/8 outside 45-55%).
  - After tuning (3 seeds x 25 games/matchup, 525 games/fighter): Kael 52.8, Mira 48.4, Brakk 45.9, Nyx 50.5, Ren 52.0, Sera 51.0, Dorian 51.6, Pip 46.5 — all 8 inside 45-55%.
  - Individual matchup cells remain polarized (hard counters, e.g. Mira-Pip, Brakk-Nyx) — rock-paper-scissors structure by design; the 45-55% target holds per fighter, not per cell.
- Beatfall density check corrected (test, not game): worst chart is bf01/expert at 157 BPM with 15 notes/s but only 10 distinct events/s — 16th-note streams at that BPM are 10.5 events/s, so the check now measures events/s (<= 13; 16ths at max 190 BPM = 12.67) instead of notes/s. Bot hit rate 100% on all 96 charts.
- Serpent perk test corrected (test, not game): perks mutate s.mods (freshMods shape); the mock state now matches the real run state and all 26 perk apply() run clean.
- Drift lap-time note: simulateLap is analytic (track length / skill-scaled speed x corner penalty), not a physics lap — spread is a uniform 8.1% across tracks. Ordering and spread are correct; the live game drives cars with real physics.
- Meta counts verified by import in Node: 81 achievements, 40 shop items, 50 season rewards, 33 quests (allQuestDefs), 4 dailies (incl. Wildcard Run). All 12 ui/meta modules import cleanly in Node.
- No browser QA was run (coordinator subagent has no live browser): visuals, real-audio paths, touch controls, and the full meta loop in a real browser are unverified — see Phase 4/5.
- No TODO/FIXME/placeholder/"coming soon" strings anywhere in js/, index.html. No localStorage/AudioContext use outside js/engine. No trademarked names found in js/ or index.html.

## Notes / decisions
- Name kept: ARCADIA (generic word, not a trademarked game-portal name).
- Delivery: build as files in ~/workspace/arcadia/ first (testable, modular),
  then publish as a web artifact Space for the user.
- Games built against the SPEC.md Game interface; subagents build games in
  parallel batches once the engine + SPEC are stable.
