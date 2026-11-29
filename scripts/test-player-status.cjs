// Exercise the actual player-page renderer with fixture API responses, without
// booting the dashboard or advancing a live simulation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const history = require('../web/player-history.js');

async function render({ retired = false, year = 2052, matches = [], player = {} } = {}) {
  const app = { innerHTML: '' };
  const context = vm.createContext({
    URLSearchParams, Intl, Map, Set, console,
    setInterval: () => 0,
    location: { search: '', origin: 'http://fixture.local' },
    localStorage: { getItem: () => null },
    window: { addEventListener() {}, FMPlayerHistory: { ...history,
      createPager: options => history.createPager({ ...options, cache: new Map() }) } },
    document: { getElementById: id => id === 'app' ? app : null },
    fixture: { retired, year, matches: matches.map((m, i) => ({ id: i + 1, week: i + 1, ...m })), player },
  });
  const source = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  const boundary = source.indexOf('\n  document.addEventListener(');
  assert.ok(boundary > 0, 'dashboard bootstrap boundary must exist');
  vm.runInContext(source.slice(0, boundary) + `
    state.overview = { world: { year: fixture.year, week: 10 } };
    api = async route => route.split('?')[0].endsWith('/matches') ? { matches: fixture.matches }
      : route === '/api/status' ? { seed: 17, started: 'fixture', engine_build: 'fixture', year: fixture.year, total_matches: 1000 } : {
      world_id: 7, name: 'Fixture Player', club: 'Fixture Club', nation: 'Fixtureland',
      position: 'FWD', age: 42, retired: fixture.retired, club_retire_age: 32,
      ovr: 88, pot: 88, overall_apps: 0, overall_goals: 0, overall_assists: 0,
      career: { scope: 'simulated career', apps: 400, goals: 200, assists: 50 },
      season_history: [
        { season: '2032-33', club: 'Fixture Club', loan: fixture.player.loanSeason === '2032-33', total: { apps: 3, goals: 2, assists: 1 }, competitions: {
          league: { apps: 2, goals: 2, assists: 0 }, international: { apps: 1, goals: 0, assists: 1 }
        } },
        { season: '2031-32', club: 'Previous Club', total: { apps: 4, goals: 1, assists: 2 }, competitions: {
          league: { apps: 2, goals: 0, assists: 1 }, ucl: { apps: 1, goals: 1, assists: 0 },
          world_cup: { apps: 1, goals: 0, assists: 1 }
        } }
      ],
      attrs: {}, passes: '0/0', dribbles: '0/0', ...fixture.player
    };
    globalThis.renderFixture = () => renderPlayer('wp:7');
  })();`, context);
  await context.renderFixture();
  return app.innerHTML;
}

const match = (season, home) => ({ season, home, away: 'Opponent', home_goals: 1,
  away_goals: 0, player_stats: { minutes: 90, goals: 1, assists: 0, rating: 8 } });

test('retired player with old matches is not described as a current regular starter', async () => {
  const html = await render({ retired: true,
    matches: Array.from({ length: 8 }, () => match(2042, 'Historical Fixture')) });
  assert.match(html, /Retired from club football at age 32/);
  assert.match(html, /No current-season match records: player retired/);
  assert.doesNotMatch(html, /Regular starter|Historical Fixture/);
  assert.match(html, /400 apps/);
});

test('active player recent list uses only the live season', async () => {
  const html = await render({ matches: [match(2042, 'Historical Fixture'), match(2052, 'Current Fixture')] });
  assert.match(html, /Current Fixture/);
  assert.doesNotMatch(html, /Historical Fixture|Retired from club football/);
  assert.match(html, /Latest current-season records \(up to 8\)<\/span><strong>1/);
});

test('recent count is explicitly capped at eight, not the season total', async () => {
  const html = await render({ matches: Array.from({ length: 12 }, (_, i) => match(2052, `Fixture ${i}`)) });
  assert.match(html, /Latest current-season records \(up to 8\)<\/span><strong>8/);
  assert.doesNotMatch(html, /Fixture 0<|Fixture 3</);
  assert.match(html, /Fixture 11/);
});

test('season history ends with career aggregate totals by competition', async () => {
  const html = await render();
  const row = html.match(/<tr class="career-total">[\s\S]*?<\/tr>/)?.[0];
  assert.ok(row, 'career aggregate row should be present');
  assert.match(row, /Career total/);
  assert.match(row, /7 apps · 3G · 3A/);
  assert.match(row, /4 apps · 2G · 1A/);
  assert.match(row, /1 apps · 1G · 0A/);
  assert.equal(html.indexOf(row) > html.indexOf('2031-32'), true, 'aggregate belongs after season rows');
});

test('headline OVR is attribute-derived and form level is labelled separately', async () => {
  const html = await render({ player: { ovr: 80, attribute_ovr: 80, current_ovr: 84 } });
  assert.match(html, /position-weighted attributes">OVR 80/);
  assert.match(html, /Form level 84/);
  assert.doesNotMatch(html, />OVR 84|>Card 80/);
});

test('no separate form badge when form level equals attribute overall', async () => {
  const html = await render({ player: { ovr: 80, attribute_ovr: 80, current_ovr: 80 } });
  assert.match(html, />OVR 80/);
  assert.doesNotMatch(html, /Form level/);
});

test('season history explicitly labels a loan spell', async () => {
  const html = await render({ player: { loanSeason: '2032-33' } });
  assert.match(html, /Fixture Club <span class="badge">Loan<\/span>/);
});

test('estimated attributes keep source identity distinct from modelled ability', async () => {
  const html = await render({ player: { profile: { attribute_provenance: {
    model: 'market-and-role-prior-v1', fotmob_id: 1234,
    limitations: 'Missing observations remain unavailable. <not a source rating>',
  } } } });
  assert.match(html, /Estimated engine attributes/);
  assert.match(html, /not published FotMob attributes/);
  assert.match(html, /market-and-role-prior-v1/);
  assert.match(html, /&lt;not a source rating&gt;/);
  assert.doesNotMatch(await render(), /Estimated engine attributes/);
});

test('profile offers cached ten-row history pages in a scrollable panel, including for retired players', async () => {
  const html = await render({ retired: true });
  assert.match(html, /<details class="card player-match-history" id="player-match-history">/);
  assert.match(html, /Recorded matches · latest 10, load more/);
  assert.match(html, /Club and country, across retained seasons/);
  assert.match(html, /class="player-history-scroll"/);
  assert.match(html, /Load 10 more/);
  assert.match(html, /id="player-history-season"/);
  assert.match(html, /id="player-history-competition"/);
  assert.doesNotMatch(html, /<details[^>]+id="player-match-history"[^>]*open/);
});

test('recent appearance links carry the player identity into the full match report', async () => {
  const html = await render({ matches: [{ ...match(2052, 'Current Fixture'), id: 77 }] });
  assert.match(html, /href="\/match\/77\?player=7" data-match="77" data-match-player="7"/);
});

test('source-only profiles do not offer a fictitious simulated match history', async () => {
  const html = await render({ player: { world_id: null, in_active_world: false } });
  assert.doesNotMatch(html, /id="player-match-history"/);
});
