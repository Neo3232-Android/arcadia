// bus.js — Tiny event bus for cross-cutting concerns (achievements, quests,
// toasts, run lifecycle). No dependencies; safe to use from any module.
export function createBus() {
  const map = new Map();
  return {
    on(evt, fn) {
      if (!map.has(evt)) map.set(evt, new Set());
      map.get(evt).add(fn);
      return () => map.get(evt).delete(fn);
    },
    off(evt, fn) {
      if (map.has(evt)) map.get(evt).delete(fn);
    },
    emit(evt, payload) {
      const set = map.get(evt);
      if (!set) return;
      for (const fn of [...set]) {
        try { fn(payload); } catch (e) { console.error('[bus]', evt, e); }
      }
    },
    clear() { map.clear(); },
  };
}

export const bus = createBus();
