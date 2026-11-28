// Pure editorial tests: run with node --test scripts/test-editorial.cjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const e = require('../web/editorial.js');
const match = (id = 1, extra = {}) => ({ id, season: 2026, week: 12, competition: 'League',
  league: 'Premier League', league_idx: 0, home: 'North', away: 'South', home_team: 1, away_team: 2,
  home_goals: 4, away_goals: 0, shots: [19, 6], xg: [3.1, 0.4], ...extra });
const line = (extra = {}) => ({ id: 7, name: 'Example Player', source: 'world-player', started: true,
  minutes: 90, goals: 3, assists: 1, shots: 7, on_target: 4, xg: 2.1, rating: 9,
  passes: '40/50', dribbles: '5/8', tackles: 3, interceptions: 2, key_passes: 4,
  big_chances_created: 2, clean_sheet: false, ...extra });
const player = { id: 7, name: 'Example Player', club: 'North', nation: 'Exampleland', position: 'FWD', apps: 1, goals: 3, assists: 1,
  points: 9999, breakdown: [{ label: 'Narrative & recency', detail: 'journalist mood', points: 100 }] };
test('level aggregates do not invent shootouts or away-goals resolutions', () => {
  const old = { agg_home: 3, agg_away: 3, winner: 'North', leg2: { home_goals: 1, away_goals: 2 } };
  assert.match(e.cupResolution(old), /no shootout score or resolution method/);
  assert.match(e.cupResolution(old), /Neither penalties nor away goals can be verified/);
  assert.match(e.cupResolution({ ...old, resolution: 'model_tiebreak' }), /penalty kicks were not simulated/);
  assert.equal(e.cupResolution({ ...old, agg_home: 4 }), '');
  assert.equal(e.cupResolution({ agg_home: null, agg_away: null, winner: 'North' }), '');
  assert.equal(e.cupResolution({ ...old, winner: null }), '');
});
const roleEvidence = (extra = {}) => ({ progression_passes: 0, progression_carries: 0,
  pressure_passes_att: 0, pressure_passes_cmp: 0, take_on_challenges: 0, dribbled_past: 0,
  take_on_fouls: 0, aerial_contests: 0, aerial_won: 0, clearances: 0, blocks: 0,
  shots_faced: 0, goals_conceded: 0, model_goal_threat: 0, xa: 0, ...extra });
test('extended role evidence is summed only from versioned reports in the selected season', () => {
  const s = line({ role_evidence_version: 1, role_evidence: roleEvidence({ blocks: 2, xa: .75 }) });
  const d = { match: match(), home_stats: [s], away_stats: [] };
  const r = e.aggregateNominees([player], [d, d, { ...d, match: match(2, { season: 2027 }) }], 2026).get(7);
  assert.equal(r.total.role_apps, 1);
  assert.equal(r.total.role.blocks, 2);
  assert.equal(r.total.role.xa, .75);
});
test('midfield progression can lead the profile without a goal or assist', () => {
  const s = line({ goals: 0, assists: 0, key_passes: 1, big_chances_created: 0,
    role_evidence_version: 1, role_evidence: roleEvidence({ progression_passes: 12, progression_carries: 5,
      pressure_passes_att: 24, pressure_passes_cmp: 20, xa: .4 }) });
  const r = e.aggregateNominees([player], [{ match: match(), home_stats: [s], away_stats: [] }], 2026).get(7);
  const profile = e.domainProfile({ ...player, position: 'MID' }, r);
  assert.equal(profile.facets[0].key, 'progression');
  assert.match(profile.paragraphs[0], /phase transitions, not measured/);
  assert.ok(profile.facets[0].facts.some(([k, v]) => k === 'Phase-progressing passes / 90' && v === '12.00'));
  assert.doesNotMatch(profile.paragraphs.join(' '), /elite|maestro|press-resistant/);
});
test('defensive profile distinguishes set-piece aerials, challenge success and clearance overlap', () => {
  const s = line({ goals: 0, assists: 0, role_evidence_version: 1,
    role_evidence: roleEvidence({ take_on_challenges: 10, dribbled_past: 1, take_on_fouls: 2,
      aerial_contests: 8, aerial_won: 6, clearances: 6, blocks: 2 }) });
  const r = e.aggregateNominees([player], [{ match: match(), home_stats: [s], away_stats: [] }], 2026).get(7);
  const profile = e.domainProfile({ ...player, position: 'DEF' }, r);
  const duels = profile.facets.find(f => f.key === 'duels');
  assert.ok(duels.facts.some(([k, v]) => k === 'Take-ons stopped without a foul' && v === '70.0%'));
  assert.match(profile.paragraphs.join(' '), /subset of those wins/);
  assert.match(profile.paragraphs.join(' '), /does not require a league title/);
});
test('keeper quality uses model prevention, not just saves, and never claims measured xGOT', () => {
  const s = line({ goals: 0, assists: 0, saves: 8, role_evidence_version: 1,
    role_evidence: roleEvidence({ shots_faced: 10, goals_conceded: 2, model_goal_threat: 3.25 }) });
  const r = e.aggregateNominees([player], [{ match: match(), home_stats: [s], away_stats: [] }], 2026).get(7);
  const profile = e.domainProfile({ ...player, position: 'GK' }, r);
  assert.ok(profile.facets[0].facts.some(([k, v]) => k === 'Model goals prevented' && v === '1.25'));
  assert.match(profile.paragraphs[0], /not FotMob or Opta post-shot xG/);
  assert.match(profile.paragraphs[0], /Conceding less/);
  assert.equal(profile.evidenceMatch, '/match/1');
});
test('partial or malformed extended reports do not become a complete season claim', () => {
  for (const bad of [{}, { role_evidence_version: 1, role_evidence: { xa: 4 } },
    { role_evidence_version: 1, role_evidence: roleEvidence({ xa: NaN }) }]) {
    const rows = [line({ role_evidence_version: 1, role_evidence: roleEvidence({ model_goal_threat: 3 }) }), line(bad)];
    const r = e.aggregateNominees([player], rows.map((s, i) => ({ match: match(i + 1), home_stats: [s], away_stats: [] })), 2026).get(7);
    assert.equal(r.total.role_apps, 1);
    const profile = e.domainProfile({ ...player, position: 'GK' }, r);
    assert.equal(profile.facets[0].label, 'Shot-stopping workload');
    assert.match(profile.paragraphs[0], /cannot be verified/);
  }
});
test('award component audit includes deductions and rejects missing or invalid points', () => {
  const p = { points: 12.5, breakdown: [{ label: 'Output', points: 20.25 }, { label: 'Prestige', points: -7.75 }] };
  assert.equal(e.pointsAudit(p).total, 12.5);
  assert.equal(e.pointsAudit(p).reconciled, true);
  assert.equal(e.pointsAudit({ ...p, points: 15 }).reconciled, false);
  assert.equal(e.pointsAudit({ points: 0 }).available, false);
  for (const points of [null, undefined, '', 'invalid', Infinity]) {
    const audit = e.pointsAudit({ points: 0, breakdown: [{ label: 'Missing', points }] });
    assert.equal(audit.reconciled, false);
    assert.equal(audit.total, null);
  }
});
test('award comparison explains actual component differences only for reconciled totals', () => {
  const winner = { name: 'Winner', rank: 1, points: 100, breakdown: [{ label: 'Club', points: 70 }, { label: 'World Cup', points: 30 }] };
  const rival = { name: 'Rival', rank: 2, points: 90, breakdown: [{ label: 'Club', points: 40 }, { label: 'World Cup', points: 60 }, { label: 'Prestige', points: -10 }] };
  const comparison = e.awardComparison(rival, [winner, rival]);
  assert.equal(comparison.rival, 'Winner');
  assert.equal(comparison.margin, -10);
  assert.equal(comparison.differences.reduce((sum, x) => sum + x.difference, 0), -10);
  assert.equal(e.awardComparison({ ...rival, points: 900 }, [winner, rival]), null);
});
test('aggregates selected season, ignores duplicate match IDs and later seasons', () => {
  const d = { match: match(), home_stats: [line()], away_stats: [] };
  const r = e.aggregateNominees([player], [d, d, { ...d, match: match(2, { season: 2027 }) }], 2026).get(7);
  assert.equal(r.total.apps, 1); assert.equal(r.total.passes_cmp, 40); assert.equal(r.total.dribbles_att, 8);
  assert.equal(r.total.xg, 2.1); assert.equal(r.total.interceptions, 2);
});
test('numbers stay in reconciled tables while prose describes the season', () => {
  const r = e.aggregateNominees([player], [{ match: match(), home_stats: [line()], away_stats: [] }], 2026).get(7);
  const profile = e.seasonProfile(player, r, { year: 2026, leagues: [] }, { total: { apps: 1, goals: 3, assists: 1, minutes: 90 } });
  assert.ok(profile.verified);
  const text = profile.paragraphs.join(' ');
  assert.match(text, /Example Player.*2026-27/);
  assert.doesNotMatch(text, /40 of 50|expected goals|tackles|per 90|points|9999|journalist mood/i);
  assert.equal(profile.competitions[0].xg, '2.10');
  assert.ok(profile.stats.some(([label, value]) => label.startsWith('Passes') && value.startsWith('40 / 50')));
  assert.equal(profile.moments[0].headline, 'North 4-0 South');
});
test('missing reports are unavailable, never substituted with live season stats', () => {
  const r = e.aggregateNominees([player], [], 2026).get(7);
  assert.match(e.seasonReview(player, r, { year: 2026 }, null).join(' '), /unavailable/);
});
test('goalkeeper and scorer moments describe different recorded contributions', () => {
  const r = e.aggregateNominees([player], [{ match: match(), home_stats: [line({ saves: 8 })], away_stats: [] }], 2026).get(7);
  const h = { total: { apps: 1, goals: 3, assists: 1, minutes: 90 } };
  assert.match(e.seasonProfile(player, r, { year: 2026 }, h).moments[0].text, /scored 3 goals/);
  const keeper = e.aggregateNominees([player], [{ match: match(), home_stats: [line({ goals: 0, assists: 0, saves: 8, clean_sheet: true })], away_stats: [] }], 2026).get(7);
  assert.match(e.seasonProfile({ ...player, position: 'GK' }, keeper, { year: 2026 }, { total: { apps: 1, goals: 0, assists: 0, minutes: 90 } }).moments[0].text, /8 saves and kept a clean sheet/);
});
test('unplayed tables never publish a default Arsenal lead', () => {
  const stories = e.buildStories({ year: 2027, leagues: [{ id: 0, confederation: 'UEFA' }],
    tables: [{ name: 'Premier League', league_idx: 0, table: [{ name: 'Arsenal', table: { played: 0, pts: 0 } }] }] });
  assert.deepEqual(stories, []);
});
test('stories use recorded results and filter by region, club, competition, desk and query', () => {
  const stories = e.buildStories({ year: 2026, matches: [match()], leagues: [{ id: 0, confederation: 'UEFA' }] });
  assert.equal(stories.length, 1); assert.match(stories[0].body, /North 4-0 South/); assert.equal(stories[0].href, '/match/1');
  assert.equal(e.filterStories(stories, { region: 'outside' }).length, 0);
  assert.equal(e.filterStories(stories, { club: 'South', league: 'Premier League', category: 'Big results', query: 'north' }).length, 1);
  assert.equal(e.filterStories(stories, { category: 'Transfers' }).length, 0);
});
test('world front page interleaves 20% outside Europe when news is available', () => {
  const stories = Array.from({ length: 70 }, (_, i) => ({ id: String(i), score: 100 - i, week: 1, region: i < 40 ? 'europe' : 'outside' }));
  const front = e.curate(stories);
  assert.equal(front.length, 25); assert.equal(front.filter(s => s.region === 'outside').length, 5);
  assert.equal(front[4].region, 'outside'); assert.equal(front[9].region, 'outside');
  assert.equal(e.curate(stories.filter(s => s.region === 'europe')).length, 25);
});
test('outside-Europe routine table leaders are excluded, trophies are retained', () => {
  const t = { id: 4, name: 'River', played: 20, won: 10, drawn: 4, lost: 6, gf: 40, ga: 20, pts: 34 };
  const input = { year: 2026, leagues: [{ id: 10, confederation: 'CONMEBOL' }], tables: [{ name: 'Liga', league_idx: 10, table: [t] }] };
  assert.equal(e.buildStories(input).length, 0);
  input.tables[0].champion = { name: 'River' };
  assert.equal(e.buildStories(input)[0].category, 'Trophies');
});
test('hat-tricks and historic injury estimates have a source and anonymous players are excluded', () => {
  const stories = e.buildStories({ year: 2026, leagues: [{ id: 0, confederation: 'UEFA' }], details: [
    { match: match(), home_stats: [line({ injury_days: 35 }), line({ id: 1000000, source: 'guest-player' })], away_stats: [] }
  ] });
  assert.equal(stories.length, 2); assert.ok(stories.every(s => s.href === '/match/1'));
  assert.match(stories[1].body, /not a statement of current fitness/);
});
test('a hat-trick lead retains the goals when its key event is an assist', () => {
  const m = match();
  const events = [
    { type: 'goal', side: 'home', player: 'Partner', assist: player.name, minute: 13 },
    ...[30, 50, 70].map(minute => ({ type: 'goal', side: 'home', player: player.name, minute })),
  ];
  const stories = e.buildStories({ year: 2026, week: 12, matches: [m],
    leagues: [{ id: 0, confederation: 'UEFA' }],
    details: [{ match: m, events, home_stats: [line({ position: 'FWD' }),
      line({ id: 8, name: 'Partner', goals: 1, assists: 0, position: 'FWD' })], away_stats: [] }] });
  const article = stories.find(s => /hat-trick/.test(s.headline));
  assert.ok(article);
  assert.match(article.standfirst, /scores 3 goals/);
  assert.match(article.paragraphs[0], /scored 3 goals and set up Partner/);
});
test('trophy claims require both archived winner and recorded competition appearance', () => {
  const r = e.aggregateNominees([player], [{ match: match(), home_stats: [line()], away_stats: [] }], 2026).get(7);
  const a = { year: 2026, leagues: [{ name: 'Premier League', champion: { name: 'North' } }], international: { kind: 'World Cup', winner: 'Exampleland' } };
  const profile = e.seasonProfile(player, r, a, { total: { apps: 1, goals: 3, assists: 1, minutes: 90 } });
  assert.ok(profile.teamHonours.includes("North's Premier League title")); assert.ok(!profile.teamHonours.some(t => t.includes('World Cup')));
});
test('drawn finals use the archived winner without inventing a shootout score', () => {
  const ucl = match(5, { competition: 'UEFA Champions League', league: 'UEFA Champions League', stage: 'Final', home_goals: 1, away_goals: 1 });
  const wc = match(6, { competition: 'Internationals', league: 'Internationals', stage: 'World Cup · Final', home_goals: 0, away_goals: 0 });
  const stories = e.buildStories({ year: 2026, matches: [ucl, wc], archive: { ucl: { final: { winner: { name: 'South' } } }, international: { winner: 'North', kind: 'World Cup' } } });
  assert.equal(stories.length, 2); assert.match(stories[0].headline, /South crowned/); assert.match(stories[1].headline, /North crowned/);
  assert.match(stories[0].body, /shootout score is not available/);
});
test('a mismatched historical total suppresses detail even when reports are present', () => {
  const r = e.aggregateNominees([player], [{ match: match(), home_stats: [line()], away_stats: [] }], 2026).get(7);
  const text = e.seasonReview(player, r, { year: 2026 }, { total: { apps: 1, goals: 4, assists: 1, minutes: 90 } }).join(' ');
  assert.match(text, /could not be reconciled/); assert.doesNotMatch(text, /40 of 50/);
});
test('all-competition honours do not give a league title to a European-only appearance', () => {
  const r = e.aggregateNominees([player], [{ match: match(1, { competition: 'UEFA Champions League' }), home_stats: [line()], away_stats: [] }], 2026).get(7);
  const text = e.seasonReview(player, r, { year: 2026, leagues: [{ name: 'Premier League', champion: { name: 'North' } }] }, { total: { apps: 1, goals: 3, assists: 1, minutes: 90 } }).join(' ');
  assert.doesNotMatch(text, /Premier League title/);
});
test('season stories never import a result from a different edition', () => {
  assert.equal(e.buildStories({ year: 2027, matches: [match()], details: [{ match: match(), home_stats: [line()], away_stats: [] }] }).length, 0);
});
test('recent filter uses the latest recorded week, and empty evidence stays empty', () => {
  assert.deepEqual(e.curate([]), []);
  const stories = [1, 8, 10].map(week => ({ week, region: 'europe', headline: 'News', body: '', clubs: [] }));
  assert.deepEqual(e.filterStories(stories, { recent: true }).map(s => s.week), [8, 10]);
});

function profileFor(details, p = player, archive = { year: 2026 }) {
  const record = e.aggregateNominees([p], details, 2026).get(p.id);
  return e.seasonProfile(p, record, archive, { total: record.total });
}
test('role profiles explain creation and defending from the recorded domain stats', () => {
  const d = { match: match(), home_stats: [line({ goals: 0, assists: 1, key_passes: 6, big_chances_created: 3, tackles: 4, interceptions: 7, clean_sheet: true })], away_stats: [] };
  const creator = profileFor([d], { ...player, position: 'MID' });
  assert.equal(creator.domain.facets[0].key, 'creation');
  assert.match(creator.domain.paragraphs.join(' '), /final assist total does not capture every good opening/);
  const defender = profileFor([d], { ...player, position: 'DEF' });
  assert.equal(defender.domain.facets[0].key, 'defending');
  assert.match(defender.domain.paragraphs.join(' '), /Interceptions were the larger part/);
  assert.match(defender.domain.paragraphs.join(' '), /Aerial duels, blocks and defensive errors are not available/);
  assert.equal(defender.domain.evidenceMatch, '/match/1');
});
test('structured transfer stories retain identity, fees, move kind and publication week', () => {
  const deal = { id: 1, year: 2026, week: 12, player_id: 7, player: 'Example Player', from: 'North', to: 'South', kind: 'loan', fee_m: 2, agent_fee_m: null, reason: 'Development loan' };
  const input = { year: 2026, week: 12, transferEvents: [deal], transfers: [{ year: 2026, text: 'Example Player to South (2m)' }] };
  const stories = e.buildStories(input);
  assert.equal(stories.length, 1);
  assert.equal(stories[0].subjectId, 7);
  assert.match(stories[0].body, /joins on loan/);
  assert.match(stories[0].body, /loan fee is 2m/);
  assert.equal(e.buildStories({ ...input, week: 13 }).length, 0);
  const returned = e.buildStories({ ...input, transferEvents: [{ ...deal, kind: 'loan_return', fee_m: null }] });
  assert.match(returned[0].body, /No separate cash fee is recorded/);
  assert.doesNotMatch(returned[0].body, /fee is 0m/);
});
test('inside-track signals do not become confirmed deals or appear in a different week', () => {
  const signal = { id: 'request-7', year: 2026, week: 12, player_id: 7, player: 'Example Player', club: 'North', kind: 'transfer_request', evidence: 'Active transfer request', source: 'Simulation state' };
  const stories = e.buildStories({ year: 2026, week: 12, insights: [signal] });
  assert.equal(stories[0].category, 'Inside track');
  assert.match(stories[0].body, /not a completed transfer/);
  assert.match(stories[0].body, /no buying club or agreed fee/);
  assert.equal(e.buildStories({ year: 2026, week: 11, insights: [signal] }).length, 0);
  assert.equal(e.buildStories({ year: 2027, week: 12, insights: [signal] }).length, 0);
});
test('a late knockout assist is identified from the complete goal sequence', () => {
  const m = match(20, { competition: 'UEFA Champions League', stage: 'Semi-final', home_goals: 2, away_goals: 1 });
  const p = profileFor([{ match: m, home_stats: [line({ goals: 0, assists: 1 })], away_stats: [], events: [
    { side: 'away', type: 'goal', player: 'Opponent', minute: 32 },
    { side: 'home', type: 'goal', player: 'Teammate', minute: 70 },
    { side: 'home', type: 'goal', player: 'Winning scorer', assist: player.name, minute: 97 }
  ] }]);
  assert.match(p.moments[0].text, /set up Winning scorer.*winner in the 97th minute/);
  assert.match(p.moments[0].text, /North advanced/);
});
test('a second-leg aggregate winner takes priority over an ordinary match winner', () => {
  const first = match(21, { competition: 'UEFA Champions League', stage: 'Quarter-final · 1st leg', home_goals: 1, away_goals: 2 });
  const second = match(22, { week: 13, competition: 'UEFA Champions League', stage: 'Quarter-final · 2nd leg', home: 'South', away: 'North', home_goals: 0, away_goals: 2 });
  const p = profileFor([{ match: first, home_stats: [], away_stats: [] }, { match: second, home_stats: [], away_stats: [line({ goals: 2, assists: 0 })], events: [
    { side: 'away', type: 'goal', player: player.name, minute: 61 },
    { side: 'away', type: 'goal', player: player.name, minute: 90 }
  ] }]);
  assert.match(p.moments[0].text, /settled the tie on aggregate in the 90th minute/);
  assert.match(p.moments[0].text, /3-2 aggregate/);
});
test('a big friendly never displaces a knockout contribution', () => {
  const ko = { match: match(30, { competition: 'UEFA Champions League', stage: 'Round of 16', home_goals: 1, away_goals: 0 }), home_stats: [line({ goals: 0, assists: 1 })], away_stats: [] };
  const friendly = { match: match(31, { competition: 'Internationals', stage: 'Friendly', home_goals: 9, away_goals: 0 }), home_stats: [line({ goals: 9, assists: 0 })], away_stats: [] };
  assert.equal(profileFor([friendly, ko]).moments[0].id, 30);
});
test('actual round of 16 exit overrides an inflated ballot stage label', () => {
  const p = { ...player, nation: 'North', breakdown: [{ label: 'International run', detail: 'tournament semi-final' }] };
  const d = { match: match(40, { competition: 'Internationals', stage: 'World Cup · Round of 16', home_goals: 1, away_goals: 2 }), home_stats: [line({ goals: 1, assists: 0 })], away_stats: [] };
  const profile = profileFor([d], p, { year: 2026, international: { kind: 'World Cup', winner: 'South' } });
  assert.match(profile.paragraphs.join(' '), /round of 16, where South ended it/);
  assert.doesNotMatch(profile.paragraphs.join(' '), /semi-final/);
});
test('a contribution in a losing tie is not presented as qualification', () => {
  const first = match(50, { competition: 'UEFA Champions League', stage: 'Quarter-final · 1st leg', home_goals: 1, away_goals: 3 });
  const second = match(51, { week: 13, competition: 'UEFA Champions League', stage: 'Quarter-final · 2nd leg', home_goals: 1, away_goals: 1 });
  const p = profileFor([{ match: first, home_stats: [line({ goals: 1, assists: 0 })], away_stats: [] }, { match: second, home_stats: [], away_stats: [] }]);
  assert.match(p.moments[0].text, /South advanced/); assert.match(p.moments[0].text, /could not prevent elimination/);
});
test('incomplete events do not fabricate timing or a winning-assist claim', () => {
  const p = profileFor([{ match: match(60, { stage: 'Final', competition: 'UEFA Champions League', home_goals: 2, away_goals: 0 }), home_stats: [line({ goals: 1, assists: 0 })], away_stats: [], events: [
    { side: 'home', type: 'goal', player: player.name, minute: 88 }
  ] }]);
  assert.doesNotMatch(p.moments[0].text, /88|proved the winner/);
});
test('a unique tournament-only scoring lead is recognised, all-international totals are not', () => {
  const d = { match: match(70, { competition: 'Internationals', stage: 'World Cup · Final' }), home_stats: [line()], away_stats: [] };
  const archive = { year: 2026, world_cup: { scope: 'tournament_only', scorers: [{ id: 7, scoring_lead_share: 1 }] } };
  assert.ok(profileFor([d], player, archive).individualHonours.some(x => x.includes('Golden Boot')));
  delete archive.world_cup;
  archive.international = { top_scorers: [{ id: 7, goals: 100 }] };
  assert.ok(!profileFor([d], player, archive).individualHonours.some(x => x.includes('Golden Boot')));
});

test('weekly articles name the late creator and finisher, not just the score', () => {
  const m = match(80, { home_goals: 1, away_goals: 0 });
  const stories = e.buildStories({ year: 2026, week: 12, matches: [m], leagues: [{ id: 0, confederation: 'UEFA' }], details: [{
    match: m, home_stats: [line({ goals: 0, assists: 1 }), line({ id: 8, name: 'The Finisher', goals: 1, assists: 0 })], away_stats: [],
    events: [{ type: 'goal', side: 'home', minute: 91, player: 'The Finisher', assist: player.name }]
  }] });
  assert.equal(stories.length, 1);
  assert.match(stories[0].headline, /91st minute/);
  assert.match(stories[0].body, /Example Player/);
  assert.match(stories[0].body, /The Finisher/);
  assert.ok(stories[0].paragraphs.length >= 2);
  assert.equal(e.filterStories(stories, { player: 'Example Player' }).length, 1);
});
test('weekly reading excludes later results and future championship knowledge', () => {
  const m = match(90, { home_goals: 3, away_goals: 0 });
  const future = match(91, { week: 13, home_goals: 0, away_goals: 5 });
  const stories = e.buildStories({ year: 2026, week: 12, matches: [m, future], leagues: [{ id: 0, confederation: 'UEFA' }],
    tables: [{ league_idx: 0, name: 'Premier League', champion: { name: 'South' }, table: [{ name: 'South', played: 38, pts: 99 }] }],
    details: [{ match: m, home_stats: [line({ assists: 0 })], away_stats: [] }, { match: future, home_stats: [], away_stats: [line({ name: 'Future Hero', goals: 5 })] }] });
  assert.ok(stories.length);
  assert.ok(stories.every(s => s.week === 12));
  assert.doesNotMatch(JSON.stringify(stories), /Future Hero|take the Premier League title/);
});
test('a first leg article never imports the future aggregate winner', () => {
  const first = match(92, { competition: 'UEFA Champions League', stage: 'Semi-final · 1st leg', home_goals: 1, away_goals: 0 });
  const second = match(93, { week: 13, competition: 'UEFA Champions League', stage: 'Semi-final · 2nd leg', home_goals: 0, away_goals: 4 });
  const stories = e.buildStories({ year: 2026, week: 12, matches: [first, second], archive: { ucl: { detail: { knockout: [{ stage: 'Semi-final', teams: [{ home: 'North', away: 'South', winner: 'South', agg_home: 1, agg_away: 4 }] }] } } },
    details: [{ match: first, home_stats: [line({ goals: 1, assists: 0 })], away_stats: [] }] });
  assert.doesNotMatch(stories[0].body, /South advanced|elimination|4-1|1-4/);
});
test('keeper and injury scenarios have evidence-specific writing without a diagnosis', () => {
  const m = match(94, { home_goals: 0, away_goals: 0 });
  const stories = e.buildStories({ year: 2026, week: 12, matches: [m], details: [{ match: m,
    home_stats: [line({ name: 'The Keeper', position: 'GK', goals: 0, assists: 0, saves: 9, clean_sheet: true, injury_days: 30 })], away_stats: [],
    events: [{ type: 'injury', side: 'home', player: 'The Keeper', minute: 81 }] }] });
  assert.ok(stories.some(s => /shuts the door/.test(s.headline)));
  const injury = stories.find(s => s.category === 'Injuries');
  assert.match(injury.body, /81st minute/);
  assert.doesNotMatch(injury.body, /knee|ACL|coach said|will return/);
});
test('editor chooses a small varied issue and never repeats a fixture or protagonist', () => {
  const stories = Array.from({ length: 40 }, (_, i) => ({ id: String(i), matchId: Math.floor(i / 2), subject: `Person ${Math.floor(i / 3)}`,
    region: i < 30 ? 'europe' : 'outside', score: 200 - i, week: 1, category: ['Players', 'Knockouts', 'Injuries', 'Upsets'][i % 4], clubs: [`Team ${i}`] }));
  const selected = e.selectEdition(stories, 10);
  assert.equal(selected.length, 10);
  assert.equal(new Set(selected.map(s => s.matchId)).size, 10);
  assert.equal(new Set(selected.map(s => s.subject)).size, 10);
  assert.equal(selected.filter(s => s.region === 'outside').length, 2);
  assert.ok(new Set(selected.map(s => s.category)).size >= 3);
  assert.equal(selected[0].score, 200);
});
test('transient report errors retry and progress reaches the exact final count', async () => {
  const matches = [match(1), match(2), match(3)], calls = new Map(), progress = [];
  const result = await e.readReports(matches, { pause: async () => {}, progress: p => progress.push(p), fetchOne: async m => {
    calls.set(m.id, (calls.get(m.id) || 0) + 1);
    if (m.id === 2 && calls.get(2) === 1) throw new Error('Temporary failure');
    return { match: m, home_stats: [], away_stats: [] };
  } });
  assert.equal(result.missing.length, 0); assert.equal(calls.get(2), 2);
  assert.equal(progress.at(-1).done, 3);
});
test('permanent failure preserves successes and Retry fetches only missing reports', async () => {
  const matches = [match(1), match(2), match(3)], cache = new Map();
  const first = await e.readReports(matches, { cache, attempts: 1, fetchOne: async m => {
    if (m.id === 2) throw new Error('Unavailable'); return { match: m, home_stats: [], away_stats: [] };
  } });
  assert.equal(first.missing.length, 1); assert.equal(cache.size, 2);
  const called = [];
  const second = await e.readReports(matches, { cache, fetchOne: async m => { called.push(m.id); return { match: m, home_stats: [], away_stats: [] }; } });
  assert.deepEqual(called, [2]); assert.equal(second.reports.length, 3);
});
test('compact pages and legacy route fallback both reject cross-season data', async () => {
  const matches = [match(1), match(2)]; let singleCalls = 0;
  const compact = await e.readReports(matches, { fetchPage: async () => ({ total: 2, reports: matches.map(m => ({ match: m, home_stats: [], away_stats: [] })) }),
    fetchOne: async () => { singleCalls++; } });
  assert.equal(compact.reports.length, 2); assert.equal(singleCalls, 0);
  const legacy = await e.readReports(matches, { attempts: 1, fetchPage: async () => ({ raw: 'old server HTML' }),
    fetchOne: async m => ({ match: { ...m, season: m.id === 2 ? 2027 : 2026 }, home_stats: [], away_stats: [] }) });
  assert.equal(legacy.reports.length, 1); assert.equal(legacy.missing[0].id, 2);
});

test('a two-goal turnaround is written only with a complete goal sequence', () => {
  const m = match(100, { home_goals: 3, away_goals: 2 });
  const events = [
    { type: 'goal', side: 'away', player: 'Opponent', minute: 10 },
    { type: 'goal', side: 'away', player: 'Opponent', minute: 20 },
    ...[40, 60, 75].map(minute => ({ type: 'goal', side: 'home', player: player.name, minute }))
  ];
  const input = { year: 2026, week: 12, matches: [m], details: [{ match: m, home_stats: [line({ assists: 0 })], away_stats: [], events }] };
  assert.match(e.buildStories(input)[0].headline, /2-goal deficit into victory/);
  input.details[0].events.pop();
  assert.doesNotMatch(e.buildStories(input)[0].headline, /deficit|turnaround/);
});
test('a current-week slump uses five prior-or-current results without inventing fan unrest', () => {
  const matches = [8, 9, 10, 11, 12].map((week, i) => match(110 + i, { week, home_goals: 0, away_goals: 1 }));
  const stories = e.buildStories({ year: 2026, week: 12, matches, leagues: [{ id: 0, confederation: 'UEFA' }] });
  const slump = stories.find(s => s.category === 'Form');
  assert.match(slump.headline, /North go five league games without a win/);
  assert.match(slump.body, /5 defeats/);
  assert.doesNotMatch(slump.body, /fans|angry|sack|boo/);
});
test('summer signings stay in the summer issue, not every weekly paper', () => {
  const input = { year: 2026, transfers: [{ year: 2026, text: 'Example Player -> North (61m)' }],
    leagues: [{ id: 0, confederation: 'UEFA' }], tables: [{ league_idx: 0, name: 'Premier League', table: [{ name: 'North', played: 0 }] }] };
  const stories = e.buildStories({ ...input, week: 0 });
  assert.equal(stories.length, 1); assert.match(stories[0].headline, /North sign Example Player for 61m/);
  assert.equal(e.filterStories(stories, { player: 'Example Player' }).length, 1);
  assert.equal(e.buildStories({ ...input, week: 12 }).length, 0);
});
test('superseding a report read stops scheduling additional work', async () => {
  let active = true, calls = 0;
  await assert.rejects(e.readReports([match(1), match(2), match(3)], {
    concurrency: 1, active: () => active, fetchOne: async m => { calls++; active = false; return { match: m, home_stats: [], away_stats: [] }; }
  }), /superseded/);
  assert.equal(calls, 1);
});
test('role profiles cite their actual domain stats and state limits', () => {
  const record = e.aggregateNominees([player], [{ match: match(), home_stats: [line({ position: 'MID' })], away_stats: [] }], 2026).get(7);
  const mid = e.domainProfile({ ...player, position: 'MID' }, record);
  assert.ok(mid.paragraphs.some(s => /playmaking|passing|carrying|ball-winning/.test(s)));
  assert.ok(mid.facets.every(f => Array.isArray(f.facts) && f.facts.length));
  assert.ok(mid.paragraphs.some(s => /not record|not measure/.test(s)));
  const keeper = e.domainProfile({ ...player, position: 'GK' }, record);
  assert.match(keeper.paragraphs[0], /Post-shot xG/);
  const def = e.domainProfile({ ...player, position: 'DEF' }, record);
  assert.match(def.paragraphs.join(' '), /Aerial duels, blocks and defensive errors are not available/);
  const striker = e.domainProfile({ ...player, position: 'FWD' }, record);
  assert.ok(striker.facets.some(f => f.key === 'finishing'));
});
test('points ledger reconciles and comparison exposes component contributions', () => {
  const a = { name: 'A', rank: 1, points: 100, breakdown: [{ label: 'Goals', points: 75, detail: '15 × 5' }, { label: 'Titles', points: 25, detail: '1 × 25' }] };
  const b = { name: 'B', rank: 2, points: 92, breakdown: [{ label: 'Goals', points: 60 }, { label: 'Titles', points: 32 }] };
  assert.equal(e.pointsAudit(a).reconciled, true);
  assert.equal(e.pointsAudit(a).total, 100);
  const comparison = e.awardComparison(a, [a, b]);
  assert.equal(comparison.margin, 8);
  assert.equal(comparison.differences.find(x => x.label === 'Goals').difference, 15);
  assert.equal(comparison.differences.find(x => x.label === 'Titles').difference, -7);
  assert.equal(e.pointsAudit({ points: 8, breakdown: [{ points: 7 }] }).reconciled, false);
});
