(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FMPlayerHistory = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const order = (a, b) => Number(b.season) - Number(a.season) || Number(b.week) - Number(a.week) || Number(b.id) - Number(a.id);
  const filteredMatches = (matches, season = '', competition = '') => matches
    .filter(m => (!season || String(m.season) === String(season))
      && (!competition || (m.competition || m.league || '') === competition)).slice().sort(order);

  const PAGE_SIZE = 10;
  // Session memory survives profile navigation, but is bounded and keyed by
  // world identity, player, filters AND immutable ledger watermark.
  const views = new Map();
  const worldKey = runtime => JSON.stringify([runtime.seed, runtime.started, runtime.engine_build]);
  function createPager({ playerId, runtime, fetchPage, cache = views }) {
    if (!Number.isInteger(playerId)) throw new Error('No live-world player identity is available.');
    let current;
    const describe = view => ({ matches: view.matches.slice(), total: view.total,
      complete: view.complete, loaded: view.loaded, limited: view.limited,
      seasons: view.seasons.slice(), competitions: view.competitions.slice(),
      watermark: view.watermark, scrollTop: view.scrollTop, scrollLeft: view.scrollLeft });
    function select({ runtime: nextRuntime = runtime, season = '', competition = '' } = {}) {
      runtime = nextRuntime;
      const watermark = Number(runtime.total_matches ?? runtime.matches_played);
      const key = JSON.stringify([worldKey(runtime), playerId, season, competition,
        Number.isFinite(watermark) ? watermark : null]);
      current = cache.get(key);
      if (!current) {
        current = { runtime, season, competition, watermark: Number.isFinite(watermark) ? watermark : null,
          matches: [], total: null, complete: false, loaded: false, limited: false,
          seasons: [], competitions: [], next: null, scrollTop: 0, scrollLeft: 0 };
      }
      cache.delete(key); cache.set(key, current);
      while (cache.size > 128) cache.delete(cache.keys().next().value);
      return describe(current);
    }
    async function loadMore() {
      const view = current;
      if (view.complete) return describe(view);
      if (view.pending) return view.pending;
      view.pending = (async () => {
        if (view.legacyRows) {
          view.matches.push(...view.legacyRows.splice(0, PAGE_SIZE));
          view.complete = view.legacyRows.length === 0;
          return describe(view);
        }
        const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
        if (view.watermark != null) query.set('snapshot', String(view.watermark));
        if (view.next != null) query.set('before', String(view.next));
        if (view.season) query.set('season', view.season);
        if (view.competition) query.set('competition', view.competition);
        const page = await fetchPage(query);
        if (!page || !Array.isArray(page.matches)) throw new Error('Match history page is unavailable. Retry this page.');
        if (page.runtime && worldKey(page.runtime) !== worldKey(view.runtime)) {
          throw new Error('The live world changed. Reload this player profile before reading its matches.');
        }
        if (page.pagination_version === 1) {
          if (page.player_id !== playerId || page.matches.length > PAGE_SIZE
              || (view.watermark != null && page.snapshot !== view.watermark)
              || page.matches.some(m => !Number.isInteger(m.id) || !m.player_stats
                || m.player_stats.id !== playerId)
              || (page.has_more && (!page.matches.length || page.next_before !== page.matches.at(-1).id
                || page.next_before === view.next))) {
            throw new Error('Invalid match history page. Retry or refresh the latest matches.');
          }
          const known = new Set(view.matches.map(m => m.id));
          view.matches.push(...page.matches.filter(m => !known.has(m.id)));
          view.total = page.total;
          view.next = page.next_before;
          view.complete = !page.has_more;
          view.seasons = page.seasons || [];
          view.competitions = page.competitions || [];
        } else {
          // Compatibility with older live binaries: show their recent records
          // ten at a time, NEVER fall back to scanning every world report.
          const recent = [...new Map(page.matches.filter(m => Number.isInteger(m.id) && m.player_stats)
            .map(m => [m.id, m])).values()].sort(order);
          view.seasons = [...new Set(recent.map(m => m.season))];
          view.competitions = [...new Set(recent.map(m => m.competition || m.league || ''))].filter(Boolean);
          view.legacyRows = filteredMatches(recent, view.season, view.competition);
          view.total = view.legacyRows.length;
          view.matches.push(...view.legacyRows.splice(0, PAGE_SIZE));
          view.complete = view.legacyRows.length === 0;
          view.limited = true;
        }
        view.loaded = true;
        return describe(view);
      })();
      try { return await view.pending; }
      finally { view.pending = null; }
    }
    select();
    return { select, loadMore, snapshot: () => describe(current),
      rememberScroll: (top, left) => { current.scrollTop = top; current.scrollLeft = left; } };
  }
  return { createPager, filteredMatches, worldKey, PAGE_SIZE };
});
