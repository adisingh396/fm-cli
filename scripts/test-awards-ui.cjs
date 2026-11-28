// Exercise the actual dashboard renderers, not copied HTML templates.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const editorial = require('../web/editorial.js');

function renderers(cupData = {}) {
  const app = { innerHTML: '' };
  const context = vm.createContext({ URLSearchParams, Intl, Map, Set, console, AbortSignal,
    fetch: async (url) => ({ ok: true, text: async () => JSON.stringify(
      url.includes('/api/seasons') ? { seasons: [] } : cupData) }),
    setInterval: () => 0,
    location: { search: '', origin: 'http://fixture.local' },
    localStorage: { getItem: () => null },
    window: { FMEditorial: editorial, addEventListener() {} },
    document: { getElementById: (id) => id === 'app' ? app : null },
  });
  const source = fs.readFileSync(path.join(__dirname, '../web/app.js'), 'utf8');
  const boundary = source.indexOf('\n  document.addEventListener(');
  assert.ok(boundary > 0);
  vm.runInContext(source.slice(0,boundary) + '\n globalThis.renderers = { awardSummary, awardScorecard, cupTieRow, renderCupDetail };\n})();',context);
  return { ...context.renderers, html: () => app.innerHTML };
}
const ui = renderers();

test('UCL entry audit exposes roster gaps before the collapsed rules', async () => {
  const cup = renderers({ missing_rated_squads: ['Slovan', 'Sabah'],
    qualification: 'Reference identities, provisional coverage', field_entries: [{
      name: '<Fixture>', association: 'Example', pot: 4,
      qualification_route: 'Provisional real-roster replacement', seed_basis: 'Not an official coefficient',
    }] });
  await cup.renderCupDetail(2026);
  const html = cup.html();
  assert.ok(html.indexOf('Provisional field') < html.indexOf('<details'));
  assert.match(html, /Slovan, Sabah/);
  assert.match(html, /not the exact 36-club/);
  assert.match(html, /<th>Entry route<\/th>/);
  assert.match(html, /Not an official coefficient/);
  assert.match(html, /&lt;Fixture&gt;/);
  assert.doesNotMatch(html, /<Fixture>/);
});

test('old UCL archives do not acquire invented entry evidence', async () => {
  const cup = renderers();
  await cup.renderCupDetail(2026);
  assert.match(cup.html(), /older archive did not record/);
  assert.doesNotMatch(cup.html(), /Provisional field|<th>Entry route<\/th>/);
});
const player = { name: 'Example Keeper', position: 'GK', apps: 48, goals: 0, assists: 1,
  points: 30, role_evidence: {}, breakdown: [{ label: 'Prevention', detail: '10 + 20', points: 30 }] };

test('award summary puts statistics and points in a real table', () => {
  const html = ui.awardSummary(player);
  assert.match(html, /<table>/);
  assert.match(html, /<th>Assessment points<\/th>/);
  assert.match(html, /<td class="numeric">48<\/td>/);
  assert.doesNotMatch(html, /<p[\s>]/);
});

test('award scorecard retains reconciled calculations without totals in prose', () => {
  const html = ui.awardScorecard(player,[player]);
  assert.match(html, /Published total · reconciled/);
  assert.match(html, /10 \+ 20/);
  assert.match(html, /not measured post-shot xG/);
  assert.doesNotMatch(html, /<p[^>]*>[^<]*30/);
  assert.match(html, /<summary>Points and calculation<\/summary>/);
});

test('actual bracket renderer no longer invents penalties for old level ties', () => {
  const html = ui.cupTieRow({ home_id: 1, away_id: 2, home: 'North', away: 'South',
    winner: 'North', agg_home: 3, agg_away: 3,
    leg1: { home_goals: 2, away_goals: 0 }, leg2: { home_goals: 3, away_goals: 1 } });
  assert.match(html, /Neither penalties nor away goals can be verified/);
  assert.doesNotMatch(html, /on penalties/);
});

test('new model tiebreak is explicit even for a drawn single-leg final', () => {
  const html = ui.cupTieRow({ home_id: 1, away_id: 2, home: 'North', away: 'South',
    winner: 'South', agg_home: 1, agg_away: 1, resolution: 'model_tiebreak',
    leg1: { home_goals: 1, away_goals: 1 }, leg2: null });
  assert.match(html, /penalty kicks were not simulated/);
  assert.match(html, /Single leg/);
  assert.doesNotMatch(html, /on penalties/);
});
