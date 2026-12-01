// registry.js — Game registry: metadata + lazy loading.
// Games are ES modules imported only when opened (fast first load).
// Each entry: id, title, genre, session (minutes), tagline, color, module path.
export const GAMES = [
  { id: 'serpent', title: 'Neon Serpent', genre: 'roguelite', session: '5–15 min',
    tagline: 'Eat, evolve, survive the neon maze.', color: '#a3e635',
    file: '../games/serpent.js' },
  { id: 'paddle', title: 'Paddle Circuit', genre: 'arcade', session: '3–10 min',
    tagline: 'Spin, smash, climb the circuit ladder.', color: '#22d3ee',
    file: '../games/paddle.js' },
  { id: 'breaker', title: 'Neon Breaker', genre: 'roguelite', session: '10–20 min',
    tagline: 'Break the citadel, one relic at a time.', color: '#f472b6',
    file: '../games/breaker.js' },
  { id: 'gravity', title: 'Gravity Dash', genre: 'platformer', session: '2–10 min',
    tagline: 'Flip gravity. Beat the clock. Don\'t blink.', color: '#fbbf24',
    file: '../games/gravity.js' },
  { id: 'beatfall', title: 'Beatfall', genre: 'rhythm', session: '2–5 min',
    tagline: 'Ride the beat. Don\'t drop a note.', color: '#a78bfa',
    file: '../games/beatfall.js' },
  { id: 'drift', title: 'Apex Drift', genre: 'racing', session: '3–12 min',
    tagline: 'Drift hard. Turbo harder. Win the cup.', color: '#fb7185',
    file: '../games/drift.js' },
  { id: 'defender', title: 'Star Defender', genre: 'arcade', session: '5–15 min',
    tagline: 'Hold the line against the swarm.', color: '#38bdf8',
    file: '../games/defender.js' },
  { id: 'halo', title: 'Iron Halo', genre: 'fighting', session: '3–15 min',
    tagline: 'Eight fighters. One halo. No mercy.', color: '#f87171',
    file: '../games/halo.js' },
  { id: 'lastlight', title: 'Last Light', genre: 'roguelite', session: '10–15 min',
    tagline: 'One light against the endless horde.', color: '#fde68a',
    file: '../games/lastlight.js' },
  { id: 'citadel', title: 'Citadel Siege', genre: 'strategy', session: '10–25 min',
    tagline: 'Build. Hold. Break the siege.', color: '#34d399',
    file: '../games/citadel.js' },
];

const cache = new Map();

export function getGameMeta(id) {
  return GAMES.find((g) => g.id === id) || null;
}

export async function loadGame(id) {
  if (cache.has(id)) return cache.get(id);
  const meta = getGameMeta(id);
  if (!meta) throw new Error('Unknown game: ' + id);
  const mod = await import(meta.file);
  const factory = mod.default;
  if (typeof factory !== 'function') throw new Error(`Game ${id} has no default factory export`);
  cache.set(id, factory);
  return factory;
}
