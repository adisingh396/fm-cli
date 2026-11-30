// Exercise the shipped match renderer without advancing a running simulation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const player = (name, position, rating = 7) => ({ name, position, rating,
  minutes: 90, goals: 0, assists: 0, yellows: 0, started: true });
const lineup = [player('Goalkeeper', 'GK'),
  ...['Álex Valle', 'Marc-Oliver Kempf'].map(n => player(n, 'DEF')),
  ...['Máximo Perrone', 'Martin Baturina', 'Maxence Caqueret', 'Nico Paz', 'Lucas Da Cunha', 'Luis Milla']
    .map((n, i) => ({ ...player(n, 'MID', [8.1, 6.2, 7.4, 6.8, 7.9, 7.1][i]), minutes: i < 3 ? 60 + i : 120,
      goals: i === 5 ? 2 : 0, assists: i > 3 ? 1 : 0, yellows: i === 5 ? 1 : 0 })),
  player('Morata', 'FWD'), player('Tasos Douvikas', 'FWD')];

async function render({ tab = 'lineup', match = {}, stats = lineup, matches = [], events = [], failHistory = false, search = '', homeStats = stats, awayStats = stats } = {}) {
  const app = { innerHTML: '' };
  const context = vm.createContext({ URLSearchParams, Intl, Map, Set, console, setInterval: () => 0,
    location: { search, origin: 'http://fixture.local' },
    localStorage: { getItem: () => null }, window: { addEventListener() {} },
    document: { getElementById: id => id === 'app' ? app : null },
    fixture: { tab, match, stats, matches, events, failHistory, homeStats, awayStats } });
  const source = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  const boundary = source.indexOf('\n  document.addEventListener(');
  assert.ok(boundary > 0, 'dashboard bootstrap boundary must exist');
  vm.runInContext(source.slice(0, boundary) + `
    state.overview = { world: { year: 2030, week: 10 } };
    state.matchTab = fixture.tab;
    api = async route => {
      if (route.startsWith('/api/matches?')) {
        if (fixture.failHistory) throw new Error('Archive unavailable');
        return { matches: fixture.matches };
      }
      return { match: { id: 2, season: 2026, week: 30, round: 101,
      league: 'UEFA Champions League', home: 'Real Betis', away: 'Como',
      home_goals: 4, away_goals: 2, duration: 120, extra_time: true,
      regulation_score: [4, 2], xg: [2, 1], shots: [12, 8], corners: [4, 3],
      possession: 55, ...fixture.match }, home_lineup: fixture.stats,
      away_lineup: fixture.stats, home_stats: fixture.homeStats, away_stats: fixture.awayStats, events: fixture.events };
    };
    globalThis.renderFixture = () => renderMatch(2);
  })();`, context);
  await context.renderFixture();
  return app.innerHTML;
}

if (process.argv.includes('--serve-fixture')) {
  const http = require('node:http');
  http.createServer(async (req, res) => {
    if (req.url === '/styles.css') {
      res.setHeader('Content-Type', 'text/css');
      return res.end(fs.readFileSync(path.join(__dirname, '../web/styles.css')));
    }
    const html = await render({ match: { shootout: { home: 4, away: 3, kicks: [] },
      tie: { leg: 2, aggregate: [5, 5], first_leg: { id: 1, home: 'Como', away: 'Real Betis', home_goals: 3, away_goals: 1 } } } });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><title>Match UI regression fixture</title></head><body><main style="max-width:1400px;margin:auto;padding:16px">${html}</main></body></html>`);
  }).listen(8130, '127.0.0.1', () => console.log('Read-only match fixture: http://127.0.0.1:8130'));
} else {
  test('six listed midfielders get two readable rows, not one crowded row', async () => {
    const html = await render();
    assert.match(html, /class="pitch-line"[^>]*data-position="MID"[^>]*--line-columns:3/);
    assert.equal((html.match(/class="pnode(?: |")/g) || []).length, lineup.length * 2);
    assert.ok(html.indexOf('Máximo Perrone') < html.indexOf('Luis Milla'), 'preserve lineup order, not rating order');
  });
  test('goals, assists and cards share a wrapping badge strip outside the name', async () => {
    const html = await render();
    assert.match(html, /class="player-badges"/);
    assert.match(html, /title="Luis Milla"/);
    assert.match(html, /Grouped by listed position/);
  });
  test('second-leg score, aggregate and shootout are explicitly separate', async () => {
    const html = await render({ tab: 'facts', match: { shootout: { home: 4, away: 3, kicks: [] },
      tie: { leg: 2, aggregate: [5, 5], first_leg: { id: 1, home: 'Como', away: 'Real Betis', home_goals: 3, away_goals: 1 } } } });
    assert.match(html, /Aggregate[^<]*5–5/);
    assert.match(html, /First leg[^<]*Como 3–1 Real Betis/);
    assert.match(html, /Real Betis won 4–3 on penalties/);
    assert.match(html, /This leg/);
  });
  test('missed in-play penalties are visible without being rendered as goals', async () => {
    const html = await render({ tab: 'events', events: [
      { minute: 98, type: 'penalty missed', side: 'home', player: 'Dean Huijsen' }
    ] });
    assert.match(html, /❌ 98'/);
    assert.match(html, /Dean Huijsen/);
    assert.match(html, /penalty missed · Real Betis/);
    assert.doesNotMatch(html, /<strong>Dean Huijsen <span class="small">assist/);
  });
  test('archived match date uses its recorded season, not the live season', async () => {
    const html = await render({ tab: 'facts' });
    assert.match(html, /2027 · Simulated stadium/);
    assert.doesNotMatch(html, /2031 · Simulated stadium/);
  });
  test('single-leg final does not invent an aggregate', async () => {
    const html = await render({ match: { stage: 'Final', home_goals: 1, away_goals: 1,
      shootout: { home: 3, away: 4, kicks: [] } } });
    assert.doesNotMatch(html, /Aggregate|First leg/);
    assert.match(html, /Como won 4–3 on penalties/);
  });
  test('existing API records reconstruct the correct first leg without another season or stage', async () => {
    const first = { id: 1, season: 2026, competition: 'UEFA Champions League',
      home_team: 47, away_team: 24, stage: 'Knockout Play-off · 1st leg',
      home: 'Como', away: 'Real Betis', home_goals: 3, away_goals: 1 };
    const html = await render({ match: { home_team: 24, away_team: 47,
      league_idx: 1000000, competition: first.competition, stage: 'Knockout Play-off · 2nd leg',
      shootout: { home: 4, away: 3, kicks: [] } }, matches: [
        { ...first, season: 2025, home_goals: 9 },
        { ...first, stage: 'Semi-final · 1st leg', home_goals: 8 },
        { ...first, competition: 'Other Cup', home_goals: 7 }, first] });
    assert.match(html, /Aggregate[^<]*5–5/);
    assert.match(html, /First leg[^<]*Como 3–1 Real Betis/);
  });
  test('missing first-leg data stays explicit and does not break match rendering', async () => {
    const html = await render({ match: { stage: 'Knockout Play-off · 2nd leg' }, failHistory: true });
    assert.match(html, /first-leg aggregate unavailable/);
    assert.doesNotMatch(html, /Aggregate ·/);
    assert.match(html, /Real Betis 4–2 Como/);
  });
  test('unknown positions remain visible and empty lineups do not create phantom players', async () => {
    assert.match(await render({ stats: [player('Guest Player', 'Guest')] }), /Guest Player/);
    assert.doesNotMatch(await render({ stats: [] }), /class="pnode/);
  });
  test('profile deep link shows the exact player stat line, including a substitute', async () => {
    const html = await render({ tab: 'facts', search: '?player=7', homeStats: [], awayStats: [
      { ...player('Selected Substitute', 'MID'), id: 7, started: false, minutes: 24, goals: 1, assists: 2, shots: 3, xg: .42, passes: '12/15' },
      { ...player('Different Player', 'MID'), id: 8, goals: 9 }
    ] });
    assert.match(html, /Selected Substitute · match stats/);
    assert.match(html, /Como · Substitute/);
    assert.match(html, /<dt>Expected goals<\/dt><dd>0.42<\/dd>/);
    assert.match(html, /<dt>Passes completed \/ attempted<\/dt><dd>12\/15<\/dd>/);
    assert.match(html, /<dt>On target<\/dt><dd>—<\/dd>/);
    assert.match(html, /data-player="wp:7"/);
  });
  test('full stat table highlights the player selected from their profile', async () => {
    const html = await render({ tab: 'stats', search: '?player=7', awayStats: [],
      homeStats: [{ ...player('Selected Player', 'MID'), id: 7 }, { ...player('Other Player', 'MID'), id: 8 }] });
    assert.equal((html.match(/class="selected-player-stat"/g) || []).length, 1);
    assert.match(html, /class="selected-player-stat"><td><strong>Selected Player/);
  });
  test('an absent selected player is explicitly unavailable, never given another player stats', async () => {
    const html = await render({ search: '?player=9999' });
    assert.match(html, /no recorded stat line in this match/);
    assert.doesNotMatch(html, /<dl class="player-match-metrics">/);
  });
}
