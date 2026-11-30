const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture() {
  let html = '<section>Recorded match remains visible</section>';
  const writes = [];
  const classes = new Set();
  const app = { get innerHTML() { return html; }, set innerHTML(value) { writes.push(value); html = value; },
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) } };
  const matchWeek = {
    options: [{ value: '' }, ...Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1) }))],
    selected: '',
    get value() { return this.selected; },
    set value(value) { this.selected = this.options.some(option => option.value === value) ? value : ''; },
    appendChild(option) { this.options.push(option); },
  };
  const matchResults = { innerHTML: 'Load a week to inspect match detail.' };
  const elements = new Map([['app', app], ['match-week', matchWeek], ['match-results', matchResults]]);
  const context = vm.createContext({ URLSearchParams, Intl, Map, Set, console, AbortSignal, AbortController, classes,
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {},
    location: { pathname: '/match/2', search: '', origin: 'http://fixture.local' },
    localStorage: { getItem: () => null }, window: { addEventListener() {} },
    document: { getElementById: id => elements.get(id) || null, querySelectorAll: () => [], createElement: () => ({}) },
  });
  const source = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  const boundary = source.indexOf('\n  document.addEventListener(');
  vm.runInContext(source.slice(0, boundary) + `
    state.overview = {world:{year:2026,week:10,matches_played:100}};
    state.page = 'match';
    globalThis.ui = { state, setPlaying, simulate, refreshAll, refreshVisiblePage, beginAppLoad,
      request: (...args) => api(...args), replaceApi: fn => { api = fn; }, classes };
  })();`, context);
  return { ui: context.ui, context, app, writes, matchWeek, matchResults };
}

test('refresh loading indicator does not replace the completed page', () => {
  const f = fixture();
  f.ui.beginAppLoad();
  assert.match(f.app.innerHTML, /Recorded match remains visible/);
  assert.equal(f.writes.some(x => x.includes('Loading live world')), false);
  assert.equal(f.ui.classes.has('is-loading'), true);
});

test('pausing does not abort or unlock an accepted simulation request', () => {
  const f = fixture();
  let aborted = false;
  f.ui.state.auto.inFlight = true;
  f.ui.state.auto.abort = { abort() { aborted = true; } };
  f.ui.setPlaying(false);
  assert.equal(aborted, false);
  assert.equal(f.ui.state.auto.inFlight, true);
});

test('HTML fallback with HTTP 200 is a failed API read, never an empty world', async () => {
  const f = fixture();
  f.context.fetch = async () => ({ok:true, status:200, text:async () => '<html>Fallback dashboard</html>'});
  await assert.rejects(f.ui.request('/api/overview'), /JSON|response/i);
});

test('a malformed overview never replaces last known world state', async () => {
  const f = fixture();
  f.ui.replaceApi(async () => ({}));
  await assert.rejects(f.ui.refreshAll(), /world|snapshot|response/i);
  assert.equal(f.ui.state.overview.world.week, 10);
  assert.equal(f.ui.state.overview.world.matches_played, 100);
});

test('match page refresh targets only the new current week when All weeks was selected', async () => {
  const f = fixture();
  f.ui.state.page = 'matches';
  f.ui.state.overview = { world: { year: 2026, week: 17, league_round: 12, total_rounds: 38 } };
  f.matchWeek.value = '';
  const requested = [];
  f.ui.replaceApi(async route => {
    requested.push(route);
    return route === '/api/matches?week=17' ? { matches: [] } : {};
  });

  await f.ui.refreshVisiblePage();

  assert.equal(f.matchWeek.value, '17');
  assert.equal(f.matchWeek.options.at(-1).textContent, 'Week 17');
  assert.deepEqual(requested, ['/api/matches?week=17']);
  assert.match(f.matchResults.innerHTML, /No matches match/);
});
