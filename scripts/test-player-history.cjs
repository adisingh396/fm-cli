const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPager, filteredMatches, worldKey } = require('../web/player-history.js');
const history = require('../web/player-history.js');
const runtime = { seed: 17, started: 'fixture', engine_build: 'fixture', year: 2027, week: 2, total_matches: 45 };
const match = (id, extra = {}) => ({ id, season: 2026, week: id, competition: 'League',
  home: 'Fixture Club', away: 'Opponent', home_goals: 1, away_goals: 0,
  player_stats: { id: 7, minutes: 90, goals: 1, assists: 0, shots: 3, rating: 8 }, ...extra });
const matches = n => Array.from({ length: n }, (_, i) => match(i + 1));

function nativePage(rows, query, playerId = 7) {
  const snapshot = Number(query.get('snapshot') ?? runtime.total_matches);
  const all = filteredMatches(rows.filter(m => m.id <= snapshot));
  const selected = filteredMatches(all, query.get('season'), query.get('competition'));
  const start = query.has('before') ? selected.findIndex(m => m.id === Number(query.get('before'))) + 1 : 0;
  const page = selected.slice(start, start + 10), hasMore = start + page.length < selected.length;
  return { pagination_version: 1, runtime, player_id: playerId, snapshot,
    matches: page, total: selected.length, has_more: hasMore, next_before: hasMore ? page.at(-1).id : null,
    seasons: [...new Set(all.map(m => m.season))], competitions: [...new Set(all.map(m => m.competition))] };
}
function pagerFixture({ rows = matches(45), cache = new Map(), fetchPage, ...extra } = {}) {
  const calls = [];
  const pager = createPager({ playerId: 7, runtime, cache,
    fetchPage: async query => { calls.push(query.toString()); return fetchPage ? fetchPage(query) : nativePage(rows, query); }, ...extra });
  return { pager, calls, cache };
}

test('initial page is the latest ten, with exactly one bounded request', async () => {
  const { pager, calls } = pagerFixture();
  assert.equal(calls.length, 0);
  const page = await pager.loadMore();
  assert.deepEqual(page.matches.map(m => m.id), [45, 44, 43, 42, 41, 40, 39, 38, 37, 36]);
  assert.equal(page.total, 45);
  assert.equal(page.complete, false);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^limit=10&snapshot=45$/);
});
test('each expansion appends only ten more, then stops at the last partial page', async () => {
  const { pager, calls } = pagerFixture();
  for (const count of [10, 20, 30, 40, 45]) assert.equal((await pager.loadMore()).matches.length, count);
  assert.equal(pager.snapshot().complete, true);
  await pager.loadMore();
  assert.equal(calls.length, 5);
  assert.equal(new Set(pager.snapshot().matches.map(m => m.id)).size, 45);
});
test('cached expansion and scroll survive revisiting a profile without report requests', async () => {
  const first = pagerFixture();
  await first.pager.loadMore(); await first.pager.loadMore();
  first.pager.rememberScroll(321, 70);
  const second = pagerFixture({ cache: first.cache });
  assert.equal(second.pager.snapshot().matches.length, 20);
  assert.equal(second.pager.snapshot().scrollTop, 321);
  assert.equal(second.pager.snapshot().scrollLeft, 70);
  assert.equal(second.calls.length, 0);
});
test('simultaneous expansions share a single in-flight page', async () => {
  const { pager, calls } = pagerFixture();
  await Promise.all([pager.loadMore(), pager.loadMore(), pager.loadMore()]);
  assert.equal(calls.length, 1);
  assert.equal(pager.snapshot().matches.length, 10);
});
test('a failed page preserves previous rows and retries the same cursor', async () => {
  let fail = true;
  const { pager, calls } = pagerFixture({ fetchPage: async query => {
    if (query.has('before') && fail) { fail = false; throw Error('temporary failure'); }
    return nativePage(matches(45), query);
  } });
  await pager.loadMore();
  await assert.rejects(pager.loadMore(), /temporary failure/);
  assert.equal(pager.snapshot().matches.length, 10);
  await pager.loadMore();
  assert.equal(pager.snapshot().matches.length, 20);
  assert.equal(calls[1], calls[2]);
});
test('filters query the whole retained player history, not only the loaded ten', async () => {
  const rows = matches(45).map(m => m.id < 20 ? match(m.id, { season: 2025, competition: 'Internationals' }) : m);
  const { pager, calls } = pagerFixture({ rows });
  await pager.loadMore();
  pager.select({ season: '2025', competition: 'Internationals' });
  const filtered = await pager.loadMore();
  assert.equal(filtered.total, 19);
  assert.equal(filtered.matches.length, 10);
  assert.ok(filtered.matches.every(m => m.season === 2025 && m.competition === 'Internationals'));
  assert.match(calls[1], /season=2025&competition=Internationals/);
  assert.equal(pager.select().matches.length, 10, 'returning to previous filters reuses the cached view');
});
test('an advance leaves older pages stable, and refreshing selects a new latest page', async () => {
  const { pager, calls } = pagerFixture({ rows: matches(46) });
  await pager.loadMore(); await pager.loadMore();
  assert.equal(pager.snapshot().matches[0].id, 45);
  pager.select({ runtime: { ...runtime, total_matches: 46, week: 3 } });
  const latest = await pager.loadMore();
  assert.equal(latest.matches.length, 10);
  assert.equal(latest.matches[0].id, 46);
  assert.equal(calls.length, 3);
  assert.equal(pager.select({ runtime }).matches.length, 20, 'old snapshots remain cached separately');
});
test('a reset or another player cannot reuse an old identity cache', async () => {
  const first = pagerFixture(); await first.pager.loadMore();
  const next = pagerFixture({ cache: first.cache, runtime: { ...runtime, seed: 99, started: 'new' } });
  assert.equal(next.pager.snapshot().loaded, false);
  const other = pagerFixture({ cache: first.cache, playerId: 8 });
  assert.equal(other.pager.snapshot().loaded, false);
  assert.notEqual(worldKey(runtime), worldKey({ ...runtime, started: 'new' }));
});
test('a response from a reset world is rejected before rows enter the cache', async () => {
  const { pager } = pagerFixture({ fetchPage: async q => ({ ...nativePage(matches(45), q), runtime: { ...runtime, seed: 99 } }) });
  await assert.rejects(pager.loadMore(), /live world changed/);
  assert.equal(pager.snapshot().matches.length, 0);
});
test('in-flight pages for an old filter cannot overwrite the newly selected view', async () => {
  let release;
  const { pager } = pagerFixture({ fetchPage: q => new Promise(resolve => { release = () => resolve(nativePage(matches(45), q)); }) });
  const pending = pager.loadMore();
  pager.select({ season: '2025' });
  release(); await pending;
  assert.equal(pager.snapshot().matches.length, 0);
  assert.equal(pager.select().matches.length, 10, 'the completed request is useful when revisiting the old filter');
});
test('legacy endpoints display at most ten at once and never scan the world', async () => {
  const { pager, calls } = pagerFixture({ fetchPage: async () => ({ matches: matches(20) }) });
  const first = await pager.loadMore();
  assert.equal(first.matches.length, 10); assert.equal(first.limited, true);
  const second = await pager.loadMore();
  assert.equal(second.matches.length, 20); assert.equal(second.complete, true);
  assert.equal(calls.length, 1);
});
test('oversized, wrong-player and non-progressing pages fail closed', async () => {
  for (const change of [p => ({ ...p, matches: matches(11) }), p => ({ ...p, player_id: 99 }),
    p => ({ ...p, next_before: 999 })]) {
    const { pager } = pagerFixture({ fetchPage: async q => change(nativePage(matches(45), q)) });
    await assert.rejects(pager.loadMore(), /Invalid match history page/);
    assert.equal(pager.snapshot().matches.length, 0);
  }
});

// Exercise the shipped DOM binder, including the reported stale-profile path.
function bindFixture({ statuses = [], rows = matches(45), fetchPage } = {}) {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const elements = new Map();
  for (const id of ['player-match-history', 'player-history-season', 'player-history-competition',
    'player-history-progress', 'player-history-results', 'player-history-retry', 'player-history-refresh']) {
    elements.set(id, { value: '', innerHTML: '', textContent: '', open: false, isConnected: true,
      scrollTop: 0, scrollLeft: 0, attributes: {}, setAttribute(k, v) { this.attributes[k] = v; },
      events: {}, addEventListener(event, listener) { this.events[event] = listener; } });
  }
  const calls = [], currentStatus = { ...runtime }, cache = new Map();
  let statusIndex = 0;
  const context = vm.createContext({ URLSearchParams, Intl, Map, Set, console,
    setInterval: () => 0, location: { search: '', origin: 'http://fixture.local' },
    localStorage: { getItem: () => null }, window: { FMPlayerHistory: { ...history,
      createPager: options => createPager({ ...options, cache }) }, addEventListener() {} },
    document: { getElementById: id => elements.get(id) || null },
    fixture: { runtime, fetch: async route => {
      calls.push(route);
      if (route === '/api/status') return { ...Object.assign(currentStatus, statuses[statusIndex++] || {}) };
      if (route.startsWith('/api/player/wp:7/matches?')) {
        const query = new URLSearchParams(route.split('?')[1]);
        return fetchPage ? fetchPage(query) : nativePage(rows, query);
      }
      throw Error(`Unexpected API request: ${route}`);
    } }
  });
  const source = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  const boundary = source.indexOf('\n  document.addEventListener(');
  assert.ok(boundary > 0);
  vm.runInContext(source.slice(0, boundary) + `
    state.page = 'player'; state.playerHandle = 'wp:7'; api = fixture.fetch;
    bindPlayerMatchHistory({ world_id: 7, club: 'Fixture Club' }, [], fixture.runtime, 'wp:7');
  })();`, context);
  return { calls, elements, open: () => { elements.get('player-match-history').open = true;
    return elements.get('player-match-history').events.toggle(); },
  more: () => elements.get('player-history-retry').events.click(),
  refresh: () => elements.get('player-history-refresh').events.click(),
  close: () => { elements.get('player-match-history').open = false; elements.get('player-match-history').events.toggle(); } };
}
test('binder is lazy and renders only ten linked reports on first expansion', async () => {
  const fixture = bindFixture();
  assert.deepEqual(fixture.calls, []);
  await fixture.open();
  assert.match(fixture.elements.get('player-history-progress').textContent, /10 of 45 retained appearances shown/);
  assert.equal((fixture.elements.get('player-history-results').innerHTML.match(/data-match="/g) || []).length, 10);
  assert.match(fixture.elements.get('player-history-results').innerHTML, /href="\/match\/45\?player=7"/);
  assert.equal(fixture.calls.length, 2, 'one status check and one page, no catalog or full reports');
});
test('advancing the same world refreshes a bounded first page instead of an empty reload warning', async () => {
  const fixture = bindFixture({ statuses: [{ week: 3, total_matches: 46 }], rows: matches(46) });
  await fixture.open();
  assert.doesNotMatch(fixture.elements.get('player-history-progress').textContent, /simulation advanced.*Reload/);
  assert.match(fixture.elements.get('player-history-results').innerHTML, /data-match="46"/);
  assert.ok(fixture.calls.some(route => route.includes('/matches?') && route.includes('limit=10')));
  assert.ok(!fixture.calls.includes('/api/matches'));
});
test('collapse and re-expand reuse loaded pages and keep the same scroll position', async () => {
  const fixture = bindFixture();
  await fixture.open(); await fixture.more();
  const results = fixture.elements.get('player-history-results');
  results.scrollTop = 220; results.events.scroll();
  fixture.close(); await fixture.open();
  assert.equal(results.scrollTop, 220);
  assert.equal((results.innerHTML.match(/data-match="/g) || []).length, 20);
  assert.equal(fixture.calls.filter(route => route.includes('/matches?')).length, 2);
});
test('a page failure keeps the existing rows visible and permits retry', async () => {
  let fail = true;
  const fixture = bindFixture({ fetchPage: q => {
    if (q.has('before') && fail) { fail = false; throw Error('temporary failure'); }
    return nativePage(matches(45), q);
  } });
  await fixture.open(); await fixture.more();
  assert.match(fixture.elements.get('player-history-progress').textContent, /temporary failure/);
  assert.match(fixture.elements.get('player-history-results').innerHTML, /data-match="45"/);
  await fixture.more();
  assert.match(fixture.elements.get('player-history-progress').textContent, /20 of 45/);
});
test('a genuine world reset cannot reuse the old profile player identity', async () => {
  const fixture = bindFixture({ statuses: [{ seed: 99, started: 'new-world' }] });
  await fixture.open();
  assert.match(fixture.elements.get('player-history-progress').textContent, /live world changed.*Reload/);
  assert.deepEqual(fixture.calls, ['/api/status']);
});
