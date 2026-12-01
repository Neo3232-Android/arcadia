// router.js — hash router for ARCADIA.
// Routes: #/ , #/game/<id>, #/profile, #/shop, #/season, #/achievements,
// #/stats, #/settings, #/404. Unknown routes -> #/404.
// initRouter(routes, opts): routes = { home, game(id, query), profile, shop,
// season, achievements, stats, settings, notFound }. Each handler may return
// a cleanup function; it is called before the next route renders.
// opts.onLeave() is called before every route change (used to destroy the
// active game page). Query strings (?seed=123) are parsed into URLSearchParams.
export function initRouter(routes, opts = {}) {
  let cleanup = null;
  let current = '';

  function parse() {
    const raw = (location.hash || '#/').slice(1);
    const [pathPart, queryPart] = raw.split('?');
    const segments = pathPart.split('/').filter(Boolean);
    return { segments, query: new URLSearchParams(queryPart || '') };
  }

  function render() {
    const { segments, query } = parse();
    const key = segments.join('/') || '/';
    if (key === current && segments[0] !== 'game') return;
    current = key;
    if (opts.onLeave) {
      try { opts.onLeave(); } catch (e) { console.error('[router] onLeave', e); }
    }
    if (cleanup) {
      try { cleanup(); } catch (e) { console.error('[router] cleanup', e); }
      cleanup = null;
    }
    let result;
    try {
      if (segments.length === 0) result = routes.home && routes.home(query);
      else if (segments[0] === 'game' && segments[1]) result = routes.game && routes.game(segments[1], query);
      else if (segments[0] === 'profile') result = routes.profile && routes.profile(query);
      else if (segments[0] === 'shop') result = routes.shop && routes.shop(query);
      else if (segments[0] === 'season') result = routes.season && routes.season(query);
      else if (segments[0] === 'achievements') result = routes.achievements && routes.achievements(query);
      else if (segments[0] === 'stats') result = routes.stats && routes.stats(query);
      else if (segments[0] === 'settings') result = routes.settings && routes.settings(query);
      else if (segments[0] === '404') result = routes.notFound && routes.notFound(query);
      else result = routes.notFound && routes.notFound(query);
    } catch (e) {
      console.error('[router] render failed', e);
      try { result = routes.notFound && routes.notFound(query); } catch (e2) { /* ignore */ }
    }
    if (typeof result === 'function') cleanup = result;
    else if (result && typeof result.then === 'function') {
      // Async handler (e.g. game page mount): cleanup is its resolved value.
      result.then((v) => { if (typeof v === 'function') cleanup = v; }).catch((e) => console.error('[router] async route', e));
    }
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', render);
  render();

  return {
    navigate(hash) { location.hash = hash; },
    refresh() { current = ''; render(); },
    destroy() { window.removeEventListener('hashchange', render); },
  };
}
