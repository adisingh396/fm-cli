(() => {
  'use strict';

  const SPINNER = '<div class="empty">Loading live world…</div>';
  const DEFAULT_API = 'http://127.0.0.1:8080';
  const UCL_ID = 1000000;
  const INTL_ID = 1000001;

  function storedApi() {
    const saved = localStorage.getItem('fm-web-api-base');
    if (saved && !['http://127.0.0.1:8080', 'http://localhost:8080'].includes(saved.trim())) return saved.trim().replace(/\/$/, '');
    return WINDOW_API_BASE();
  }
  function WINDOW_API_BASE() {
    const q = new URLSearchParams(location.search).get('api');
    if (q) return q.replace(/\/$/, '');
    const cfg = window.FM_API_BASE;
    if (cfg) return cfg.replace(/\/$/, '');
    return location.origin && location.origin !== 'null' ? location.origin : DEFAULT_API;
  }
  let API = storedApi();
  let refreshRequest = 0;
  let playerRequest = 0;
  const refreshPromises = new Map();
  let homeRefreshRequest = 0;
  let state = {
    overview: null, leagues: [], fixtures: null, players: { players: [], total: 0 },
    page: 'home', mode: localStorage.getItem('fm-mode') || 'simulate',
    leagueIndex: 0, leagueTab: 'table', leagueData: null,
    cupTab: 'table', cupData: null,
    matchId: 0, matchTab: 'facts', matchData: null, matchLeagueData: null,
    playerHandle: '', playerData: null,
    playerQuery: '', sort: 'goals', scope: 'all', matchQuery: '', search: null, followedPlayers: JSON.parse(localStorage.getItem('fm-followed-players') || '[]'), followedLeagues: JSON.parse(localStorage.getItem('fm-followed-leagues') || '[]'),
    homeWeek: 0, homeMatches: [], homeFixtures: [],
    managerTeam: Number(localStorage.getItem('fm-manager-team') || 0), manager: null, managerClubs: [],
    clockDays: 0, lastNewsWeek: -1, news: [], newsIndex: 0,
    transferLog: [], lastTransferHeadline: '', refreshPlayerHistory: null,
    auto: { running: false, inFlight: false, timer: null, speed: 'week', dayOffset: 0, token: 0 } 
  };

  const $ = (id) => document.getElementById(id);
  const fmt = (n) => new Intl.NumberFormat().format(n ?? 0);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const number = (value) => Number(value ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const money = (v) => { const n = Number(v || 0); if (n >= 1000000) return `$${(n / 1000000).toFixed(1).replace(/\.0$/, '')}m`; if (n >= 1000) return `$${Math.round(n / 1000)}k`; return `$${n}`; };
  const hash = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h; };
  const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
  const hue = (name) => hash(name) % 360;
  const crest = (name, size = 26) => `<span class="crest" style="width:${size}px;height:${size}px;background:hsl(${hue(name)} 52% 68%)">${esc(initials(name))}</span>`;
  const ratingClass = (r) => r >= 7.5 ? 'green' : r >= 6.5 ? 'gold' : 'red';

  function setStatus(text, ok = true) {
    const el = $('api-status');
    if (!el) return;
    el.textContent = text;
    el.style.color = ok ? 'var(--green)' : 'var(--red)';
  }
  function toast(message, error = false) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.className = error ? 'error show' : 'show';
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.className = '', 3400);
  }
  function beginAppLoad() {
    const app = $('app');
    if (!app) return;
    app.classList?.add('is-loading');
    // Keep the last complete page visible during a refresh. Only the first
    // boot, when there is no useful content to preserve, gets a placeholder.
    if (!app.innerHTML.trim()) app.innerHTML = SPINNER;
  }
  function finishAppLoad() {
    $('app')?.classList?.remove('is-loading');
  }
  async function api(path, options = {}) {
    const timeoutSignal = AbortSignal.timeout(options.timeout || 180000);
    const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
    const res = await fetch(`${API}${path}`, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal,
    });
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch {
      throw new Error(`API returned a non-JSON response for ${path}`);
    }
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      throw new Error(`API returned an invalid response for ${path}`);
    }
    if (!res.ok || json.error) throw new Error(json.error || json.raw || `HTTP ${res.status}`);
    return json;
  }

  function seasonDate(days, year = state.overview?.world?.year || 2026) { const d = new Date(Number(year), 7, 1); d.setDate(d.getDate() + (days || 0)); return d; }
  function fmtDate(days, year) { return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(seasonDate(days, year)); }
  function clockTime(days) { const hour = 9 + ((days * 37 + state.auto.dayOffset * 11) % 7); return `${String(hour).padStart(2, '0')}:00`; }
  function updateClock() {
    const w = state.overview?.world || {};
    const week = w.week ?? 0, round = w.league_round ?? week, total = w.total_rounds ?? 38;
    state.clockDays = Math.max(state.clockDays || 0, week * 7);
    const d = seasonDate(state.clockDays);
    const setText = (id, text) => { const el = $(id); if (el) el.textContent = text; };
    setText('sim-year', String(w.year ?? d.getFullYear()));
    setText('sim-date', fmtDate(state.clockDays));
    setText('sim-week', `${round} / ${total}`);
    setText('sim-clock', clockTime(state.clockDays));
    setText('world-week', `Week ${week}`);
    setText('world-meta', `${fmtDate(state.clockDays)} · ${fmt(w.matches_played ?? 0)} matches played`);
  }
  function addNews(text) {
    if (!text || state.news.some((n) => n.text === text)) return;
    state.news.unshift({ date: fmtDate(state.clockDays), text });
    state.news = state.news.slice(0, 24);
    state.newsIndex = 0;
    renderNewsRail();
  }
  function renderNewsRail() {
    const list = $('news-list');
    if (!list) return;
    const nd = $('news-date');
    if (nd) nd.textContent = fmtDate(state.clockDays);
    if (!state.news.length) {
      list.innerHTML = '<div class="news-item"><div class="news-thumb">FM</div><div><strong>Opening weekend pending</strong><span>Simulate a round to populate the wire.</span></div></div>';
      return;
    }
    list.innerHTML = state.news.slice(0, 5).map((n) => `<div class="news-item"><div class="news-thumb" style="background:hsl(${hue(n.text)} 38% 28%)">${esc(initials(n.text.match(/^[A-Z][a-z]+/)?.[0] || 'FM'))}</div><div><strong>${esc(n.text)}</strong><span>${esc(n.date)} · FM wire</span></div></div>`).join('');
  }
  async function appendNews(w) {
    const marker = `${w?.year}:${w?.week}:${w?.matches_played}`;
    if (marker === state.lastNewsWeek) return;
    state.lastNewsWeek = marker;
    try {
      const seasons = await api('/api/seasons');
      const previous = (seasons.seasons || []).filter(s => !s.current).sort((a, b) => b.year - a.year)[0];
      const archive = w?.week === 0 && previous ? await api(`/api/seasons/${previous.year}`) : null;
      const year = archive?.year || w?.year;
      const matchData = await api(`/api/matches?season=${year}`);
      const matches = matchData.matches || [];
      const week = Math.max(0, ...matches.map(m => m.week));
      const weekly = matches.filter(m => m.week === week).sort((a, b) => a.id - b.id);
      const read = await editorial.readReports(weekly, { cache: reportCache(`${editorialKey(await api('/api/status'), year)}|paper-week:${week}`),
        fetchPage: offset => api(`/api/editorial/reports?season=${year}&week=${week}&offset=${offset}&limit=64`, { timeout: 20000 }),
        fetchOne: m => api(`/api/match/${m.id}`, { timeout: 15000 }), concurrency: 2 });
      if (state.lastNewsWeek !== marker) return;
      const stories = window.FMEditorial.buildStories({ matches, leagues: state.leagues,
        tables: archive?.leagues || [], archive, year, week, details: read.reports });
      // Keep the same editorial policy as the newspaper, with no default club.
      state.news = [];
      state.news = window.FMEditorial.selectEdition(stories, 5).map(s => ({ date: `Week ${week} · ${editorial.seasonName(year)}`, text: s.headline }));
      renderNewsRail();
    } catch { /* The wire can retry next refresh; do not invent headlines. */ }
  }
  setInterval(() => { if (state.news.length) { state.newsIndex = (state.newsIndex + 1) % state.news.length; renderNewsRail(); } }, 4200);

  function renderRails() {
    const tl = $('top-leagues');
    if (tl) {
      const picked = state.leagues.slice(0, 9);
      tl.innerHTML = picked.map((l) => `<button data-league="${l.id}"><span class="league-dot" style="background:hsl(${hue(l.name)} 55% 68%)">${esc(initials(l.name))}</span><span>${esc(l.name)}</span></button>`).join('');
    }
    updateClock();
    renderNewsRail();
  }

  function groupedMatches(matches) {
    const map = new Map();
    for (const m of matches || []) {
      if (!map.has(m.league_idx)) map.set(m.league_idx, { name: m.league, items: [] });
      map.get(m.league_idx).items.push(m);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }
  // National-team sides have no club page: render their names as plain text.
  function sideName(id, name) {
    return id == null || id >= 1000000 ? esc(name) : `<button class="linklike" data-team="${id}">${esc(name)}</button>`;
  }
  function matchRow(m) {
    return `<div class="match-row" data-match="${m.id}" role="button" tabindex="0" aria-label="${esc(m.home)} ${m.home_goals} to ${m.away_goals} ${esc(m.away)}">
      <span class="status">FT</span>
      <span class="home">${sideName(m.home_team, m.home)}${crest(m.home)}</span>
      <span class="score">${m.home_goals} - ${m.away_goals}</span>
      <span class="away">${crest(m.away)}${sideName(m.away_team, m.away)}</span>
    </div>`;
  }
  function fixtureRow(f) {
    return `<div class="match-row" style="cursor:default">
      <span class="status">vs</span>
      <span class="home"><span>${esc(f.home)}</span>${crest(f.home)}</span>
      <span class="score">–</span>
      <span class="away">${crest(f.away)}<span>${esc(f.away)}</span></span>
    </div>`;
  }

  async function renderHome() {
    const w = state.overview?.world || {};
    const week = state.homeWeek || w.week || 0;
    let results = '';
    if (week === 0) {
      const fixtures = state.fixtures?.fixtures || [];
      const groups = groupedMatches(fixtures.map((f, i) => ({ ...f, id: `f${i}`, home_goals: null, away_goals: null })));
      for (const [, g] of groups.slice(0, 12)) {
        results += `<div class="league-group"><button class="league-group-head" data-league="${g.items[0].league_idx}"><span class="league-dot" style="background:hsl(${hue(g.name)} 55% 68%)">${esc(initials(g.name))}</span><strong>${esc(g.name)}</strong><span class="chev">›</span></button>${g.items.map(fixtureRow).join('')}</div>`;
      }
      if (!fixtures.length) results += `<div class="empty">No fixtures left this season.</div>`;
    } else {
      if (!state.homeMatches.length || state.homeMatchesWeek !== week) {
        try { const data = await api(`/api/matches?week=${week}`); state.homeMatches = data.matches || []; state.homeMatchesWeek = week; } catch { state.homeMatches = state.overview?.recent_matches || []; }
      }
      const groups = groupedMatches(state.homeMatches);
      for (const [, g] of groups) {
        results += `<div class="league-group"><button class="league-group-head" data-league="${g.items[0].league_idx}"><span class="league-dot" style="background:hsl(${hue(g.name)} 55% 68%)">${esc(initials(g.name))}</span><strong>${esc(g.name)}</strong><span class="chev">›</span></button>${g.items.map(matchRow).join('')}</div>`;
      }
      if (!state.homeMatches.length) results += `<div class="empty">No matches recorded for this week yet.</div>`;
    }
    $('app').innerHTML = `<div class="page-head">
      <div><span id="home-results-label" class="pill">${week ? 'Latest results' : 'Upcoming fixtures'}</span><h1 id="home-results-date" style="margin:10px 0 4px">${esc(fmtDate(week * 7))}</h1><p id="home-results-round" class="small" style="margin:0">${week ? `Round ${week} across all leagues.` : 'Round 1 is scheduled. Press Play or Step week.'}</p></div>
      <div class="date-nav"><button id="date-prev" aria-label="Previous week">‹</button><strong id="home-results-date-nav">${esc(fmtDate(week * 7))}</strong><button id="date-next" aria-label="Next week">›</button></div>
    </div><div id="home-results">${results}</div>`;
    $('date-prev')?.addEventListener('click', () => { state.homeWeek = Math.max(0, (state.homeWeek || w.week || 0) - 1); renderHome(); });
    $('date-next')?.addEventListener('click', () => { state.homeWeek = Math.min(w.total_rounds ?? 38, (state.homeWeek || w.week || 0) + 1); renderHome(); });
  }

  async function refreshHomeResults() {
    const w = state.overview?.world || {};
    const week = w.week || 0;
    const request = ++homeRefreshRequest;
    let matches = [];
    try {
      if (week) {
        const data = await api(`/api/matches?week=${week}`);
        if (!Array.isArray(data.matches)) throw new Error('API returned no match list for this week');
        matches = data.matches;
      }
      if (request !== homeRefreshRequest || state.page !== 'home'
          || Number(state.overview?.world?.week || 0) !== week) return;
      const target = $('home-results');
      if (!target) return;
      state.homeWeek = week;
      state.homeMatches = matches;
      state.homeMatchesWeek = week;
      const dates = [$('home-results-date'), $('home-results-date-nav')];
      for (const date of dates) if (date) date.textContent = fmtDate(week * 7);
      const label = $('home-results-label');
      if (label) label.textContent = week ? 'Latest results' : 'Upcoming fixtures';
      const round = $('home-results-round');
      if (round) round.textContent = week ? `Round ${week} across all leagues.` : 'Round 1 is scheduled. Press Play or Step week.';
      if (!week) {
        const fixtures = state.fixtures?.fixtures || [];
        const groups = groupedMatches(fixtures.map((f, i) => ({ ...f, id: `f${i}`, home_goals: null, away_goals: null })));
        target.innerHTML = groups.slice(0, 12).map(([, g]) => `<div class="league-group"><button class="league-group-head" data-league="${g.items[0].league_idx}"><span class="league-dot" style="background:hsl(${hue(g.name)} 55% 68%)">${esc(initials(g.name))}</span><strong>${esc(g.name)}</strong><span class="chev">›</span></button>${g.items.map(fixtureRow).join('')}</div>`).join('') || '<div class="empty">No fixtures left this season.</div>';
      } else {
        const groups = groupedMatches(state.homeMatches);
        target.innerHTML = groups.map(([, g]) => `<div class="league-group"><button class="league-group-head" data-league="${g.items[0].league_idx}"><span class="league-dot" style="background:hsl(${hue(g.name)} 55% 68%)">${esc(initials(g.name))}</span><strong>${esc(g.name)}</strong><span class="chev">›</span></button>${g.items.map(matchRow).join('')}</div>`).join('') || '<div class="empty">No matches recorded for this week yet.</div>';
      }
    } catch (error) {
      toast(`Results could not be refreshed: ${error.message}`, true);
    }
  }

  function renderLeagues() {
    $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Leagues</h1><p class="small" style="margin:4px 0 0">Open any competition to see the live table, fixtures, matches and player stats.</p></div><span class="pill">${state.leagues.length} competitions</span></div>
    <div class="grid cols-4"><button class="card league-card" data-league="${UCL_ID}"><div class="pill">UEFA</div><h3 style="margin-top:10px">UEFA Champions League</h3><p>36 clubs · 8 league-phase matchdays<br>Play-off + two-legged knockouts</p></button><button class="card league-card" data-league="${INTL_ID}"><div class="pill">FIFA · Confeds</div><h3 style="margin-top:10px">Internationals</h3><p>World Cup · Euros · continental cups<br>Friendly windows in every break</p></button>${state.leagues.map((l) => `<button class="card league-card" data-league="${l.id}"><div class="pill">${esc(l.confederation || '')}</div><h3 style="margin-top:10px">${esc(l.name)}</h3><p>${l.teams} clubs · ${l.rounds} rounds<br>Leader: <strong>${esc(l.leader || '—')}</strong></p></button>`).join('')}</div>`;
  }

  function cupLeagueTable(table) {
    if (!table?.length) return '<div class="empty">The league phase starts in the autumn.</div>';
    return `<div class="table-wrap cup-group-table"><table><thead><tr><th>#</th><th>Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th><th>Status</th></tr></thead><tbody>
      ${table.map((r) => `<tr class="${r.status === 'Direct to Round of 16' ? 'advancing' : ''}"><td class="numeric">${r.position}</td><td class="club-cell"><button class="linklike" data-team="${r.id}"><strong>${esc(r.name)}</strong></button></td><td class="numeric">${r.played}</td><td class="numeric">${r.won}</td><td class="numeric">${r.drawn}</td><td class="numeric">${r.lost}</td><td class="numeric">${r.gd > 0 ? '+' : ''}${r.gd}</td><td class="numeric"><strong>${r.pts}</strong></td><td class="small">${esc(r.status)}</td></tr>`).join('')}
    </tbody></table></div>`;
  }

  // Knockout round explainer, so the bracket reads like the real format.
  function cupRoundNote(stage) {
    if (stage === 'Knockout Play-off') return 'Two legs · 9th–24th from the league phase · the 8 winners join the top 8 in the Round of 16';
    if (stage === 'Round of 16') return 'Two legs · top 8 of the league phase + the 8 play-off winners';
    if (stage === 'Final') return 'Single leg, neutral venue';
    return 'Two legs · aggregate decides the tie';
  }
  function cupTieRow(t) {
    // Aggregate is the headline; the legs live in the detail line.
    const resolution = editorial.cupResolution(t);
    const big = t.agg_home != null ? `${t.agg_home} – ${t.agg_away}` : '—';
    const detail = t.leg1
      ? `${t.leg2 ? `1st leg ${t.leg1.home_goals}–${t.leg1.away_goals} · 2nd leg ${t.leg2.home_goals}–${t.leg2.away_goals}` : `Single leg`}${t.winner ? ` · <strong>${esc(t.winner)}</strong> advance` : ''}${resolution ? `<br>${esc(resolution)}` : ''}`
      : '';
    return `<div class="row" style="flex-wrap:wrap;justify-content:space-between">${detail ? `<div class="small" style="flex-basis:100%;text-align:center">${detail}</div>` : ''}<span><button class="linklike" data-team="${t.home_id}">${esc(t.home)}</button></span><strong class="numeric" style="font-size:18px">${big}</strong><span style="text-align:right"><button class="linklike" data-team="${t.away_id}">${esc(t.away)}</button></span></div>`;
  }

  async function renderCupDetail(season, targeted = false) {
    state.page = 'cup';
    state.uclYear = season || state.uclYear || state.overview?.world?.year;
    beginAppLoad();
    const seasons = await api('/api/seasons').catch(() => ({ seasons: [] }));
    const year = state.uclYear;
    const data = await api(`/api/league/${UCL_ID}${year ? `?season=${year}` : ''}`);
    state.cupData = data;
    const estimatedSquads = (data.field_entries || []).filter(e => e.estimated_attribute_players > 0);
    const tabs = [['table', 'League Phase'], ['knockout', 'Knockout'], ['scoring', 'Scoring'], ['matches', 'Matches']];
    let body = '';
    if (state.cupTab === 'groups') state.cupTab = 'table';
    if (state.cupTab === 'table') {
      body = `<div class="card"><h3>League phase</h3><p class="small" style="margin-top:0">${esc(data.format || '')}</p>${cupLeagueTable(data.table)}</div>`;
    } else if (state.cupTab === 'knockout') {
      body = (data.knockout || []).map((round) => `<div class="card"><h3>${esc(round.stage)}</h3><p class="small" style="margin:0 0 8px">${cupRoundNote(round.stage)}</p><div class="row-list">${(round.teams || []).length ? round.teams.map(cupTieRow).join('') : '<div class="empty">Winners of the previous round will fill this stage.</div>'}</div></div>`).join('');
    } else if (state.cupTab === 'scoring') {
      body = `<div class="card"><h3>Champions League scorers</h3>${(data.scorers || []).map((p) => `<div class="row"><span><button class="linklike" data-player="${esc(p.handle || p.id)}">${esc(p.name)}</button><div class="small">${esc(p.club)} · ${esc(p.nation)}</div></span><span class="badge">${p.ucl_goals} G · ${p.ucl_assists} A</span></div>`).join('') || '<div class="empty">No Champions League goals yet.</div>'}</div>`;
    } else {
      body = `<div class="card">${(data.recent || []).length ? data.recent.map(matchRow).join('') : '<div class="empty">No Champions League matches played yet.</div>'}</div>`;
    }
    const opts = (seasons.seasons || []).slice().reverse().map((s) => `<option value="${s.year}" ${Number(s.year) === Number(year) ? 'selected' : ''}>${esc(s.season)}${s.current ? ' (live)' : ''}${s.ucl_winner ? ` · ${esc(s.ucl_winner)}` : ''}</option>`).join('');
    const wlabel = data.week ? `${data.week} weeks played` : 'season archive';
    const content = `<div class="tabs">${tabs.map(([id, label]) => `<button data-cup-tab="${id}" class="${state.cupTab === id ? 'active' : ''}">${label}</button>`).join('')}</div>${body}`;
    if (targeted && $('ucl-live-content')) {
      $('ucl-live-content').innerHTML = content;
      const meta = $('ucl-live-meta');
      if (meta) meta.textContent = `${wlabel} · season ${year}`;
      return;
    }
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">UEFA · Europe</div><h1 style="margin:8px 0 4px">UEFA Champions League</h1><p id="ucl-live-meta" class="small" style="margin:0">${wlabel} · season ${year}</p></div><select id="ucl-season">${opts}</select></div>
    ${data.missing_rated_squads?.length ? `<div class="card"><strong>Provisional field: missing rated squads</strong><p>${esc(data.missing_rated_squads.join(', '))} lack rated source squads. The entry audit below identifies every provisional substitute. This is not the exact 36-club reference field.</p></div>` : ''}
    ${estimatedSquads.length ? `<section class="card"><strong>Real identities · estimated engine attributes</strong><p>${estimatedSquads.map(e => `${esc(e.name)} (${e.estimated_attribute_players} players)`).join(', ')}. FotMob supplies identities and observations, not the full engine attribute set. Estimates are labelled on the player cards; these are not substitute clubs.</p></section>` : ''}
    <details class="card"><summary>Simulation rules and entry audit</summary>${['qualification', 'draw_rules', 'tiebreak_rules'].filter(k => data[k]).map(k => `<p class="small">${esc(data[k])}</p>`).join('') || '<p class="small">This older archive did not record the draw or tiebreak rules. A level score alone does not prove a penalty shootout.</p>'}${data.field_entries?.length ? `<div class="table-wrap"><table><thead><tr><th>Club</th><th>Pot</th><th>Entry route</th><th>Seeding evidence</th></tr></thead><tbody>${data.field_entries.map(e => `<tr><td>${esc(e.name)}<div class="small">${esc(e.association)}</div></td><td>${esc(e.pot)}</td><td>${esc(e.qualification_route)}</td><td>${esc(e.seed_basis)}</td></tr>`).join('')}</tbody></table></div>` : ''}</details><div id="ucl-live-content">${content}</div>`;
    $('ucl-season')?.addEventListener('change', (e) => navigate(`/ucl/${Number(e.target.value)}`));
  }

  function leagueTable(table) {
    if (!table?.length) return '<div class="empty">No table rows yet.</div>';
    return `<div class="table-wrap"><table><thead><tr><th>#</th><th>Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th></tr></thead><tbody>
      ${table.map((r) => `<tr><td class="numeric">${r.position}</td><td><span style="display:flex;gap:8px;align-items:center">${crest(r.name, 22)}<strong>${esc(r.name)}</strong></span><div class="small">${esc(r.nation)}</div></td><td class="numeric">${r.table.played}</td><td class="numeric">${r.table.won}</td><td class="numeric">${r.table.drawn}</td><td class="numeric">${r.table.lost}</td><td class="numeric">${r.table.gf}</td><td class="numeric">${r.table.ga}</td><td class="numeric">${r.table.gd}</td><td class="numeric"><strong>${r.table.pts}</strong></td></tr>`).join('')}
    </tbody></table></div>`;
  }

  // International football: the current or selected season's tournament and
  // friendly windows, with the history of past tournaments.
  async function renderInternationals(season, targeted = false) {
    state.page = 'internationals';
    state.intlSeason = season ?? state.intlSeason;
    beginAppLoad();
    const year = state.intlSeason ?? state.overview?.world?.year;
    const data = await api(`/api/league/${INTL_ID}${year ? `?season=${year}` : ''}`);
    state.intlData = data;
    let seasons = [{ y: state.overview?.world?.year, label: `${state.overview?.world?.year} (live)` }];
    seasons = seasons.concat((data.history || []).map((h) => ({ y: Number(h.year), label: `${h.year} ${h.kind || ''} — ${h.winner || ''}` })).reverse());
    const opts = seasons.filter((s, i, a) => a.findIndex((x) => x.y === s.y) === i).map((s) => `<option value="${s.y}" ${s.y === data.year ? 'selected' : ''}>${esc(s.label)}</option>`).join('');
    const groups = (data.groups || []).map((g) => `<div class="card cup-group-card"><h4 style="margin:0 0 8px">${esc(g.name)}</h4><div class="table-wrap cup-group-table"><table><thead><tr><th>#</th><th>Nation</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>${(g.teams || []).map((r, i) => `<tr class="${i < 2 ? 'advancing' : (i === 2 ? 'playoff' : '')}"><td class="numeric">${i + 1}</td><td><strong>${esc(r.name)}</strong></td><td class="numeric">${r.played}</td><td class="numeric">${r.won}</td><td class="numeric">${r.drawn}</td><td class="numeric">${r.lost}</td><td class="numeric">${r.gd > 0 ? '+' : ''}${r.gd}</td><td class="numeric"><strong>${r.pts}</strong></td></tr>`).join('')}</tbody></table></div></div>`).join('');
    const stages = (data.stages || []).filter((st) => !st.name.endsWith('Group Stage')).map((st) => `<div class="card"><h3>${esc(st.name)}</h3><div class="row-list">${(st.matches || []).map(matchRow).join('') || '<div class="empty">Nothing played yet.</div>'}</div></div>`).join('');
    const scorers = (data.top_scorers || []).map((p) => `<div class="row"><span><button class="linklike" data-player="wp:${p.id}">${esc(p.name)}</button><div class="small">${esc(p.nation)} · ${esc(p.club)}</div></span><span class="badge">${p.apps} apps · ${p.goals} G · ${p.assists} A</span></div>`).join('');
    const winnerText = data.winner ? `Champions: ${data.winner}` : data.archived ? 'Tournament outcome unrecorded' : 'Tournament played after the club season ends';
    const content = `<div class="grid cols-2">
      <div class="card"><h3>Leading scorers · tournament only</h3><div class="row-list">${scorers || '<div class="empty">No internationals played yet.</div>'}</div></div>
      <div class="card"><h3>Past tournaments</h3><div class="row-list">${(data.history || []).slice().reverse().map((h) => `<button class="row" style="width:100%;text-align:left" data-intl-year="${h.year}"><span><strong>${esc(h.kind || '')} ${h.year}</strong><span class="small">Open full field, knockout and statistics</span></span><span class="badge">${esc(h.winner || '—')}</span></button>`).join('') || '<div class="empty">No completed tournaments yet.</div>'}</div></div>
    </div>
    ${groups ? `<div class="card" style="margin-bottom:14px"><h3>Tournament field — group stage</h3><div class="grid cols-3" style="gap:10px">${groups}</div></div>` : ''}
    ${stages || '<div class="empty">No international fixtures recorded for this season yet.</div>'}`;
    if (targeted && $('intl-live-content')) {
      $('intl-live-content').innerHTML = content;
      const title = $('intl-live-title'); if (title) title.textContent = `${data.kind || 'Internationals'} ${data.year}`;
      const winner = $('intl-live-winner'); if (winner) winner.textContent = winnerText;
      return;
    }
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">International football</div><h1 id="intl-live-title" style="margin:8px 0 4px">${esc(data.kind || 'Internationals')} ${data.year}</h1><p id="intl-live-winner" class="small" style="margin:0">${esc(winnerText)}</p></div><div class="toolbar"><select id="intl-season">${opts}</select></div></div><div id="intl-live-content">${content}</div>`;
    $('intl-season')?.addEventListener('change', (e) => navigate(`/internationals/${Number(e.target.value)}`));
    document.querySelectorAll('[data-intl-year]').forEach((b) => b.addEventListener('click', () => navigate(`/internationals/${Number(b.dataset.intlYear)}`)));
  }

  // Season review: champions, cups and the international tournament of a
  // completed season, served from the rollover archive.
  async function renderSeasonReview(year) {
    state.page = 'season';
    state.seasonReview = year;
    beginAppLoad();
    const data = await api(`/api/seasons/${year}`);
    if (data.error) { $('app').innerHTML = `<div class="empty">No archive for ${esc(String(year))}.</div>`; return; }
    const champions = (data.leagues || []).map((l) => `<div class="card"><h3>${esc(l.name)}</h3><div class="row-list">
      <div class="row"><span>Champion</span><strong>${esc(l.champion?.name || '—')}</strong></div>
      <div class="row"><span>Top scorer</span><strong style="text-align:right">${esc(l.top_scorer?.name || '—')} · ${l.top_scorer?.goals ?? 0} G</strong></div>
    </div></div>`).join('');
    const ucl = data.ucl || {};
    const intl = data.international || {};
    const intlScorers = (intl.top_scorers || []).map((p) => `<div class="row"><span><button class="linklike" data-player="wp:${p.id}">${esc(p.name)}</button><div class="small">${esc(p.nation)} · ${esc(p.club)}</div></span><span class="badge">${p.apps} apps · ${p.goals} G · ${p.assists} A</span></div>`).join('');
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">Season review</div><h1 style="margin:8px 0 4px">Season ${esc(data.season || String(year))}</h1><p class="small" style="margin:0">Champions, cups and the international summer.</p></div></div>
    <div class="grid cols-2">
      <div class="card"><h3>UEFA Champions League</h3><div class="row-list">
        <div class="row"><span>Winner</span><strong>${esc(ucl.final?.winner?.name || '—')}</strong></div>
        <div class="row"><span>Runner-up</span><strong>${esc(ucl.final?.runner_up?.name || '—')}</strong></div>
        <div class="row"><span>Final score</span><strong>${ucl.final?.score ? `${ucl.final.score[0]} – ${ucl.final.score[1]}` : '—'}</strong></div>
        <div class="row"><span>Top scorer</span><strong style="text-align:right">${esc(ucl.top_scorer?.name || '—')} · ${ucl.top_scorer?.goals ?? 0} G</strong></div>
      </div></div>
      <div class="card"><h3>${esc(intl.kind || 'Internationals')}</h3><div class="row-list">
        <div class="row"><span>Champions</span><strong>${esc(intl.winner || '—')}</strong></div>
        ${intlScorers ? `<div class="row" style="display:block"><span class="small">Leading men</span><div class="row-list" style="margin-top:6px">${intlScorers}</div></div>` : ''}
      </div></div>
    </div>
    <div class="grid cols-3">${champions}</div>`;
  }

  async function renderLeagueDetail(index = state.leagueIndex, targeted = false) {    if (index === UCL_ID) return renderCupDetail(undefined, targeted);
    if (index === INTL_ID) return renderInternationals(undefined, targeted);
    state.leagueIndex = index;
    state.page = 'league';
    beginAppLoad();
    const data = await api(`/api/league/${index}`);
    state.leagueData = data;
    const fixtures = (state.fixtures?.fixtures || []).filter((f) => f.league_idx === index);
    const tabs = [['table','Table'],['fixtures','Fixtures'],['matches','Matches'],['players','Player stats'],['stats','Team stats']];
    let body = '';
    if (state.leagueTab === 'table') body = leagueTable(data.table || []);
    else if (state.leagueTab === 'fixtures') body = fixtures.length ? fixtures.map(fixtureRow).join('') : '<div class="empty">No fixtures remain for this league.</div>';
    else if (state.leagueTab === 'matches') {
      try { const md = await api(`/api/matches?league=${index}`); body = (md.matches || []).length ? md.matches.map(matchRow).join('') : '<div class="empty">No played matches yet.</div>'; } catch { body = '<div class="empty">Match history unavailable.</div>'; }
    } else if (state.leagueTab === 'players') {
      body = `<div class="grid cols-3">
        <div class="card"><h3>Top rated</h3>${(await api(`/api/players?scope=world&sort=rating&league=${encodeURIComponent(data.league || '')}&limit=5`).catch(() => ({players:[]}))).players.map((p) => `<div class="row"><span><button class="linklike" data-player="${esc(p.handle || p.id)}">${esc(p.name)}</button><div class="small">${esc(p.club)}</div></span><span class="badge green">${number(p.rating)}</span></div>`).join('') || '<p>No rated players yet.</p>'}</div>
        <div class="card"><h3>Top scorers</h3>${(data.scorers || []).slice(0,5).map((p) => `<div class="row"><span><button class="linklike" data-player="${esc(p.handle || p.id)}">${esc(p.name)}</button><div class="small">${esc(p.club)}</div></span><span class="badge">${p.goals}</span></div>`).join('') || '<p>No scorers yet.</p>'}</div>
        <div class="card"><h3>Most assists</h3>${(await api(`/api/players?scope=world&sort=assists&league=${encodeURIComponent(data.league || '')}&limit=5`).catch(() => ({players:[]}))).players.map((p) => `<div class="row"><span><button class="linklike" data-player="${esc(p.handle || p.id)}">${esc(p.name)}</button><div class="small">${esc(p.club)}</div></span><span class="badge">${p.assists}</span></div>`).join('') || '<p>No assists yet.</p>'}</div>
      </div>`;
    } else {
      let agg = new Map();
      try {
        const md = await api(`/api/matches?league=${index}`);
        for (const m of md.matches || []) {
          const add = (team, gf, ga, xgF, xgA, shots, poss, corners) => {
            const cur = agg.get(team) || { team, p: 0, gf: 0, ga: 0, xgf: 0, xga: 0, shots: 0, poss: 0, corners: 0, clean: 0 };
            cur.p += 1; cur.gf += gf; cur.ga += ga; cur.xgf += xgF; cur.xga += xgA; cur.shots += shots; cur.poss += poss; cur.corners += corners; if (ga === 0) cur.clean += 1;
            agg.set(team, cur);
          };
          add(m.home, m.home_goals, m.away_goals, m.xg?.[0] || 0, m.xg?.[1] || 0, m.shots?.[0] || 0, m.possession || 0, m.corners?.[0] || 0);
          add(m.away, m.away_goals, m.home_goals, m.xg?.[1] || 0, m.xg?.[0] || 0, m.shots?.[1] || 0, 100 - (m.possession || 0), m.corners?.[1] || 0);
        }
      } catch {}
      const teams = [...agg.values()].filter((t) => t.p > 0).map((t) => ({ ...t, gpm: t.gf / t.p, cpm: t.ga / t.p, xg: t.xgf / t.p, xgd: (t.xgf - t.xga) / t.p, poss: t.poss / t.p, shots: t.shots / t.p }));
      const top3 = (arr, key, format = number) => arr.slice().sort((a, b) => b[key] - a[key]).slice(0, 3).map((t, i) => `<div class="row"><span>${i + 1}. ${esc(t.team)}</span><span class="badge">${format(t[key])}</span></div>`).join('') || '<p>No data yet.</p>';
      body = teams.length ? `<div class="grid cols-3">
        <div class="card"><h3>Goals per match</h3>${top3(teams, 'gpm', (v) => number(v))}</div>
        <div class="card"><h3>Goals conceded / match</h3>${top3(teams, 'cpm', (v) => number(v))}</div>
        <div class="card"><h3>Clean sheets</h3>${top3(teams, 'clean', (v) => v)}</div>
        <div class="card"><h3>Average possession</h3>${top3(teams, 'poss', (v) => `${number(v)}%`)}</div>
        <div class="card"><h3>Expected goals (xG)</h3>${top3(teams, 'xg', (v) => number(v))}</div>
        <div class="card"><h3>xG difference</h3>${top3(teams, 'xgd', (v) => number(v))}</div>
        <div class="card"><h3>Shots per match</h3>${top3(teams, 'shots', (v) => number(v))}</div>
      </div>` : '<div class="empty">No team aggregate data yet.</div>';
    }
    if (state.leagueTab === 'stats') {
      const scoring = FMEditorial.leagueScoringSummary(data), ref = scoring.reference;
      body = `<section class="card scoring-reference"><h3>League scoring · simulation and reference</h3><div class="grid cols-3"><div><span class="small">Current domestic league</span><h2>${scoring.observed == null ? 'Not played yet' : number(scoring.observed, 2)}</h2><p class="small">${scoring.matches} matches · goals per match · cups excluded</p></div><div><span class="small">Saved FotMob ${esc(ref?.reference_season || '')}</span><h2>${ref ? number(ref.reference_goals_per_match, 2) : 'No measured reference'}</h2><p class="small">${ref ? `${ref.reference_matches} final-table matches · goals per match` : 'Neutral opportunity rate; no reference invented.'}</p></div><div><span class="small">Difference from reference</span><h2>${scoring.difference == null ? '—' : `${scoring.difference >= 0 ? '+' : ''}${number(scoring.difference * 100, 1)}%`}</h2><p class="small">A partial season is not a completed-season calibration verdict.</p></div></div>${ref ? `<details><summary>How this reference is used</summary><p>Possession opportunities run at ${number(ref.possession_rate, 3)}× the neutral rate, derived offline from twelve seasons across six seeds. Player attributes, tactics, shots and finishing still decide results; no match or season score is forced.</p><p class="small">Reference file: ${esc(ref.source_file)} · frozen baseline ${number(ref.baseline_goals_per_match, 3)} goals/match from ${ref.baseline_matches} matches.</p></details>` : ''}</section>${body}`;
    }
    if (targeted && $('league-live-content')) {
      $('league-live-content').innerHTML = body;
      const meta = $('league-live-meta');
      if (meta) meta.textContent = `${data.week || 0} weeks played · ${fmtDate((data.week || 0) * 7)}`;
      return;
    }
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">${esc(data.confederation || '')} · ${esc(data.league || '')}</div><h1 style="margin:8px 0 4px">${esc(data.league || 'League')}</h1><p id="league-live-meta" class="small" style="margin:0">${data.week || 0} weeks played · ${esc(fmtDate((data.week || 0) * 7))}</p></div><div style="display:flex;gap:8px"><button id="follow-league">Follow</button><button id="sync-calendar" class="secondary">Sync to calendar</button></div></div>
    <div class="tabs">${tabs.map(([id, label]) => `<button data-league-tab="${id}" class="${state.leagueTab === id ? 'active' : ''}">${label}</button>`).join('')}</div><div id="league-live-content">${body}</div>`;
    $('follow-league')?.addEventListener('click', () => toast('League added to your followed list.'));
    $('sync-calendar')?.addEventListener('click', () => toast('Calendar sync prepared for this league.'));
  }

  function renderFixtures() {
    const fixtures = state.fixtures?.fixtures || [];
    $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Fixtures</h1><p class="small" style="margin:4px 0 0">Next round-robin slate across all leagues.</p></div><span class="pill">Week ${state.fixtures?.week ?? (state.overview?.world?.week ?? 0) + 1}</span></div>
    <div class="card"><div class="toolbar"><input id="fixture-league-filter" aria-label="Filter fixtures by league" placeholder="Filter league"/><button id="load-fixtures">Apply</button></div>
    ${fixtures.length ? fixtures.map(fixtureRow).join('') : '<div class="empty">No fixtures left this season.</div>'}</div>`;
    $('load-fixtures')?.addEventListener('click', () => {
      const q = $('fixture-league-filter').value.toLowerCase();
      document.querySelectorAll('.match-row').forEach((el) => { el.style.display = !q || el.textContent.toLowerCase().includes(q) ? 'grid' : 'none'; });
    });
  }

  function renderMatches() {
    $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Match centre</h1><p class="small" style="margin:4px 0 0">Every played result, with deep post-match microdata.</p></div></div>
    <div class="card"><div class="toolbar">
      <select id="match-week" aria-label="Match week"><option value="">All weeks</option>${Array.from({ length: Math.max(1, state.overview?.world?.week || 1) }, (_, i) => `<option value="${i + 1}" ${i + 1 === (state.overview?.world?.week || 0) ? 'selected' : ''}>Week ${i + 1}</option>`).join('')}</select>
      <input id="match-q" aria-label="Search matches" placeholder="Search club or competition…"/>
      <button id="load-matches">Load matches</button>
      <button id="load-current-week" class="secondary">Show current week</button>
    </div><div id="match-results">${state.matchesList?.length ? state.matchesList.map(matchRow).join('') : '<div class="empty">Load a week to inspect match detail.</div>'}</div></div>`;
    $('load-matches')?.addEventListener('click', loadMatches);
    $('load-current-week')?.addEventListener('click', () => { $('match-week').value = String(state.overview?.world?.week || ''); loadMatches(); });
  }

  async function loadMatches() {
    const week = $('match-week')?.value || '';
    const q = ($('match-q')?.value || '').toLowerCase();
    const path = week ? `/api/matches?week=${encodeURIComponent(week)}` : '/api/matches';
    const data = await api(path);
    state.matchesList = (data.matches || []).filter((m) => !q || `${m.home} ${m.away} ${m.league}`.toLowerCase().includes(q));
    const el = $('match-results');
    if (el) el.innerHTML = state.matchesList.length ? state.matchesList.map(matchRow).join('') : '<div class="empty">No matches match.</div>';
  }

  function statBar(label, a, b, aLabel = '', bLabel = '') {
    const total = Math.max(0.0001, a + b);
    return `<div class="stat-bar"><div class="nums"><span>${aLabel || number(a)}</span><span>${label}</span><span>${bLabel || number(b)}</span></div><div class="bar-track"><i style="width:${(a / total) * 100}%"></i><i style="width:${(b / total) * 100}%"></i></div></div>`;
  }
  function matchStatBars(m) {
    const pair = (label, values) => values ? statBar(label, values[0], values[1]) : '';
    const passing = m.passes_attempted && m.passes_completed
      ? statBar('Accurate passes', ...m.passes_completed, ...m.passes_completed.map((n, i) =>
        `${n} (${Math.round(100 * n / Math.max(1, m.passes_attempted[i]))}%)`)) : '';
    return statBar('Ball possession', m.possession, 100 - m.possession)
      + pair('Expected goals (xG)', m.xg) + pair('Total shots', m.shots)
      + pair('Shots on target', m.on_target) + passing + pair('Corners', m.corners)
      + pair('Tackles', m.tackles) + pair('Interceptions', m.interceptions)
      + pair('Keeper saves', m.saves) + pair('Fouls committed', m.fouls)
      + pair('Yellow cards', m.yellows) + pair('Red cards', m.reds);
  }
  function eventRows(m) {
    const rows = (m.events || []).map((e) => {
      let icon = '';
      let detail = `${esc(e.type)} · ${e.side === 'home' ? esc(m.match.home) : esc(m.match.away)}`;
      if (e.type === 'goal' || e.type === 'set piece' || e.type === 'penalty') icon = '⚽';
      else if (e.type === 'penalty missed') icon = '❌';
      else if (e.type === 'yellow card') icon = '🟨';
      else if (e.type === 'red card') icon = '🟥';
      else if (e.type === 'injury') icon = '🚑';
      else if (e.type === 'substitution off') { icon = '↔'; detail = `off for ${esc(e.assist || '')} · ${e.side === 'home' ? esc(m.match.home) : esc(m.match.away)}`; }
      else if (e.type === 'substitution on') { icon = '↔'; detail = `on for ${esc(e.assist || '')} · ${e.side === 'home' ? esc(m.match.home) : esc(m.match.away)}`; }
      const isGoal = e.type === 'goal' || e.type === 'set piece' || e.type === 'penalty';
      const playerLine = isGoal && e.assist
        ? `<strong>${esc(e.player)} <span class="small">assist ${esc(e.assist)}</span></strong>`
        : `<strong>${esc(e.player)}</strong>`;
      return `<div class="event"><span class="minute">${icon} ${e.minute}'</span><span>${playerLine}<span>${detail}</span></span></div>`;
    });
    return rows.join('') || '<div class="empty">No goal/event notes recorded.</div>';
  }
  function pitchSide(stats, homeSide) {
    void homeSide;
    const byPos = new Map();
    for (const s of stats) { if (!byPos.has(s.position)) byPos.set(s.position, []); byPos.get(s.position).push(s); }
    // These are listed positions, not archived tactical slots. Keep source order
    // and give crowded groups additional rows instead of overlapping markers.
    const positions = ['FWD', 'MID', 'DEF', 'GK', ...[...byPos.keys()].filter(pos => !['FWD', 'MID', 'DEF', 'GK'].includes(pos))];
    return `<div class="pitch"><span class="circle" aria-hidden="true"></span>${positions.map(pos => {
      const players = byPos.get(pos) || [];
      const columns = Math.ceil(players.length / Math.max(1, Math.ceil(players.length / 4)));
      const rows = [];
      for (let offset = 0; offset < players.length; offset += columns) {
        const row = players.slice(offset, offset + columns);
        rows.push(`<div class="pitch-line" data-position="${esc(pos)}" data-columns="${row.length}" style="--line-columns:${row.length}">${row.map(s => {
        const icons = `${s.goals ? `<span class="icon goal" title="${s.goals} goal(s)">⚽${s.goals > 1 ? `×${s.goals}` : ''}</span>` : ''}${s.assists ? `<span class="icon assist" title="${s.assists} assist(s)">A${s.assists > 1 ? `×${s.assists}` : ''}</span>` : ''}${s.sent_off ? '<span class="icon red" title="Sent off">■</span>' : s.yellows ? `<span class="icon yellow" title="${s.yellows} yellow(s)">▮</span>` : ''}`;
        const minutes = `<div class="small sub-label">${s.minutes < 90 ? '↔ ' : ''}${esc(s.minutes)}'</div>`;
        return `<div class="pnode ${s.minutes < 90 ? 'limited' : ''}"><span class="player-marker"><span class="ball">${esc(initials(s.name))}</span><span class="rating" style="background:${s.rating >= 7.5 ? '#0d5c35' : s.rating >= 6.5 ? '#5a481b' : '#5c2525'}">${number(s.rating)}</span></span><span class="name" title="${esc(s.name)}">${esc(s.name)}</span><span class="player-badges">${icons}</span>${minutes}</div>`;
        }).join('')}</div>`);
      }
      return rows.join('');
    }).join('')}</div>`;
  }

  function playerMatchPanel(report, playerId) {
    if (playerId == null || !/^\d+$/.test(String(playerId))) return '';
    const mm = report.match;
    const home = (report.home_stats || report.home_lineup || []).find(s => String(s.id) === String(playerId));
    const away = (report.away_stats || report.away_lineup || []).find(s => String(s.id) === String(playerId));
    const s = home || away;
    if (!s) return '<section class="card" id="player-match-stats"><h2>Player match stats</h2><p>This player has no recorded stat line in this match.</p></section>';
    const metrics = [['Rating', s.rating], ['Minutes', s.minutes], ['Goals', s.goals], ['Assists', s.assists],
      ['Shots', s.shots], ['On target', s.on_target], ['Expected goals', s.xg], ['Key passes', s.key_passes],
      ['Passes completed / attempted', s.passes], ['Dribbles completed / attempted', s.dribbles],
      ['Tackles', s.tackles], ['Interceptions', s.interceptions],
      ['Defensive duels won', s.role_evidence?.duels_won ?? s.duels_won ?? 0], ['Saves', s.saves],
      ['Fouls', s.fouls], ['Yellow cards', s.yellows]];
    return `<section class="card player-match-focus" id="player-match-stats"><h2>${esc(s.name)} · match stats</h2><p class="small">${esc(home ? mm.home : mm.away)} · ${s.started === true ? 'Starter' : s.started === false ? 'Substitute' : 'Starting status unavailable'}${s.sent_off ? ' · Sent off' : ''}</p><dl class="player-match-metrics">${metrics.map(([label, value]) => `<div><dt>${label}</dt><dd>${value == null ? '—' : typeof value === 'number' ? number(value) : esc(value)}</dd></div>`).join('')}</dl><button class="secondary" data-player="wp:${esc(playerId)}">Back to player profile</button></section>`;
  }

  async function renderMatch(id = state.matchId) {
    state.matchId = id;
    state.page = 'match';
    beginAppLoad();
    let m;
    try {
      m = await api(`/api/match/${id}`);
    } catch (error) {
      const app = $('app');
      const hasCurrentMatch = Number(state.matchData?.match?.id) === Number(id);
      if (app && (!hasCurrentMatch || !app.innerHTML.trim() || app.innerHTML.includes(SPINNER))) {
        app.innerHTML = `<div class="card"><h2>Match unavailable</h2><p>${esc(error.message)}</p><p class="small">This result may belong to a previous world. Open Matches to choose a current result.</p><button data-page="matches">Open matches</button></div>`;
      } else toast(`Match view kept; refresh failed: ${error.message}`, true);
      return;
    }
    state.matchData = m;
    const mm = m.match;
    const focusPlayer = new URLSearchParams(location.search).get('player');
    const focusPanel = playerMatchPanel(m, focusPlayer);
    // Older API processes already retain both legs, but do not join them in
    // match detail. Read the recorded first leg; never infer it from penalties.
    if (!mm.tie && mm.stage?.endsWith(' · 2nd leg')) {
      try {
        const { matches = [] } = await api(`/api/matches?season=${mm.season}&league=${mm.league_idx}`);
        const first = matches.find(x => x.season === mm.season && x.competition === mm.competition
          && x.home_team === mm.away_team && x.away_team === mm.home_team && x.id < mm.id
          && x.stage === mm.stage.replace(/ · 2nd leg$/, ' · 1st leg'));
        if (first) mm.tie = { leg: 2, first_leg: first,
          aggregate: [first.away_goals + mm.home_goals, first.home_goals + mm.away_goals] };
      } catch { /* Keep missing aggregate explicit; the match itself is readable. */ }
    }
    const resolution = mm.shootout
      ? `${mm.extra_time ? 'After extra time · ' : ''}${mm.shootout.home > mm.shootout.away ? mm.home : mm.away} won ${Math.max(mm.shootout.home, mm.shootout.away)}–${Math.min(mm.shootout.home, mm.shootout.away)} on penalties`
      : mm.extra_time ? 'After extra time' : 'Full time';
    const tieSummary = mm.tie?.aggregate
      ? `<div class="match-tie"><strong>Aggregate · ${esc(mm.home)} ${mm.tie.aggregate.map(esc).join('–')} ${esc(mm.away)}</strong>${mm.tie.first_leg ? `<span>First leg · ${esc(mm.tie.first_leg.home)} ${esc(mm.tie.first_leg.home_goals)}–${esc(mm.tie.first_leg.away_goals)} ${esc(mm.tie.first_leg.away)}</span>` : ''}</div>`
      : mm.stage?.endsWith(' · 2nd leg') ? '<p class="small">Second leg · first-leg aggregate unavailable.</p>' : '';
    const matchDate = fmtDate((mm.week || 1) * 7, mm.season);
    const shootoutPanel = mm.shootout ? `<section class="card"><h3>Penalty shootout · ${esc(mm.shootout.home)}–${esc(mm.shootout.away)}</h3><p class="small">Separate from the match score, player goals, shots and xG.</p><div class="row-list">${(mm.shootout.kicks || []).map((k, i) => `<div class="row"><span>${i + 1}. ${esc(k.taker)} <span class="small">(${esc(k.side === 'home' ? mm.home : mm.away)})</span></span><strong>${k.scored ? 'Scored' : 'Missed / saved'}</strong></div>`).join('')}</div></section>` : '';
    // Set-piece and penalty goals are goals too. The old filter only counted
    // EventKind::Goal, so a 3-1 could display a single scorer.
    const scorers = (side) => (m.events || [])
      .filter((x) => x.side === side && ['goal', 'set piece', 'penalty'].includes(x.type))
      .map((x) => `${esc(x.player)} ${x.minute}'${x.period === 'extra_time' ? ' ET' : ''}${x.type === 'penalty' ? ' (pen)' : ''}`)
      .join('<br>');
    const tabs = [['facts','Facts'],['events','Events'],['lineup','Lineup'],['stats','Stats'],['table','Table']];
    let body = '';
    if (state.matchTab === 'facts') {
      body = `<div class="grid cols-2">
        <div class="card"><h3>Match facts</h3><div class="row-list">
          <div class="row"><span>Date</span><strong>${esc(matchDate)}</strong></div>
          <div class="row"><span>Round</span><strong>${mm.round}</strong></div>
          <div class="row"><span>Duration</span><strong>${mm.duration ?? 90} minutes</strong></div>
          <div class="row"><span>Expected goals</span><strong>${number(mm.xg?.[0])} – ${number(mm.xg?.[1])}</strong></div>
          <div class="row"><span>Shots</span><strong>${mm.shots?.join(' – ')}</strong></div>
          <div class="row"><span>Possession</span><strong>${mm.possession}% home</strong></div>
          <div class="row"><span>Corners</span><strong>${mm.corners?.join(' – ')}</strong></div>
        </div></div>
        <div class="card"><h3>Top stats</h3><div class="stat-bars">${matchStatBars(mm)}</div></div>
      </div>`;
    } else if (state.matchTab === 'events') body = `<div class="card"><h2>Events</h2><div class="events">${eventRows(m)}</div></div>${shootoutPanel}`;
    else if (state.matchTab === 'lineup') {
      const subs = (list) => (list || []).map((s) => `<div class="row"><span>${esc(s.name)}<div class="small">on ${s.on_minute ?? '?'}' · replaced ${esc(s.replaced || '—')}</div></span><span class="small">${s.minutes}' played · rating ${number(s.rating)}${s.goals ? ` · ${s.goals} goal(s)` : ''}${s.assists ? ` · ${s.assists} assist(s)` : ''}</span></div>`).join('') || '<div class="empty">No substitutions used.</div>';
      body = `<p class="small">Grouped by listed position; tactical formation was not recorded.</p><div class="match-lineups"><div class="card lineup-card"><h3>${esc(mm.home)}</h3>${pitchSide(m.home_lineup || [], true)}</div><div class="card lineup-card"><h3>${esc(mm.away)}</h3>${pitchSide(m.away_lineup || [], false)}</div></div>
      <div class="grid cols-2" style="margin-top:14px"><div class="card"><h3>${esc(mm.home)} substitutions</h3>${subs(m.home_subs)}</div><div class="card"><h3>${esc(mm.away)} substitutions</h3>${subs(m.away_subs)}</div></div>`;
    }
    else if (state.matchTab === 'stats') {
      const rows = (stats) => (stats || []).map((s) => `<tr${focusPlayer != null && String(s.id) === focusPlayer ? ' class="selected-player-stat"' : ''}><td><strong>${esc(s.name)}</strong><div class="small">${esc(s.nation)} · ${esc(s.position)}${s.started === false ? ' · substitute' : ''}</div></td><td class="numeric">${number(s.rating)}</td><td class="numeric">${s.minutes}</td><td class="numeric">${s.goals}</td><td class="numeric">${s.assists}</td><td class="numeric">${s.shots}</td><td class="numeric">${number(s.xg)}</td><td class="numeric">${s.key_passes}</td><td class="numeric">${esc(s.passes)}</td><td class="numeric">${esc(s.dribbles)}</td><td class="numeric">${s.tackles}</td><td class="numeric">${s.duels_won ?? s.role_evidence?.duels_won ?? 0}</td><td class="numeric">${s.saves}</td></tr>`).join('');
      body = `<div class="grid cols-2"><div class="card"><h3>${esc(mm.home)} stat lines</h3><div class="table-wrap"><table><thead><tr><th>Player</th><th>Rtg</th><th>Min</th><th>G</th><th>A</th><th>Sh</th><th>xG</th><th>KP</th><th>Passes</th><th>Dribbles</th><th>Tkl</th><th>Def. duels won</th><th>Saves</th></tr></thead><tbody>${rows(m.home_stats || m.home_lineup)}</tbody></table></div></div><div class="card"><h3>${esc(mm.away)} stat lines</h3><div class="table-wrap"><table><thead><tr><th>Player</th><th>Rtg</th><th>Min</th><th>G</th><th>A</th><th>Sh</th><th>xG</th><th>KP</th><th>Passes</th><th>Dribbles</th><th>Tkl</th><th>Def. duels won</th><th>Saves</th></tr></thead><tbody>${rows(m.away_stats || m.away_lineup)}</tbody></table></div></div></div>`;
    } else {
      if (!state.matchLeagueData) { try { state.matchLeagueData = await api(`/api/league/${mm.league_idx}`); } catch { state.matchLeagueData = { table: [] }; } }
      body = leagueTable(state.matchLeagueData.table || []);
    }
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">${esc(mm.league)} · ${mm.stage ? esc(mm.stage) : `Round ${mm.round}`}</div><h1 style="margin:8px 0 4px">${esc(mm.home)} ${mm.home_goals}–${mm.away_goals} ${esc(mm.away)}</h1><p class="small" style="margin:0">${esc(matchDate)} · Simulated stadium</p></div><button id="follow-match" class="secondary">Follow</button></div>
    <div class="card match-hero"><div class="score-line"><div class="team-name home">${esc(mm.home)} ${crest(mm.home, 34)}</div><div class="big-score">${mm.tie?.leg === 2 || mm.stage?.endsWith(' · 2nd leg') ? '<div class="small">This leg</div>' : ''}${mm.home_goals} - ${mm.away_goals}<div class="small" style="font-size:12px;font-weight:650">${esc(resolution)}</div></div><div class="team-name away">${crest(mm.away, 34)} ${esc(mm.away)}</div></div>${tieSummary}<div class="scorers"><div>${scorers('home') || 'No home goals'}</div><div class="away">${scorers('away') || 'No away goals'}</div></div></div>
    ${focusPanel}<div class="tabs">${tabs.map(([id, label]) => `<button data-match-tab="${id}" class="${state.matchTab === id ? 'active' : ''}">${label}</button>`).join('')}</div>${body}`;
    $('follow-match')?.addEventListener('click', () => toast('Match added to your followed list.'));
    if (focusPanel) $('player-match-stats')?.scrollIntoView({ block: 'start' });
  }

  async function renderTeam(idx = state.teamIndex) {
    state.teamIndex = idx;
    state.page = 'team';
    beginAppLoad();
    const [recentData, managerData] = await Promise.all([
      api(`/api/team/${idx}/recent`),
      api(`/api/manager/team?team=${idx}`).catch(() => null),
    ]);
    const t = recentData.team || managerData?.team || {};
    const recent = recentData.recent || [];
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">${esc(t.league || '')} · ${esc(t.nation || '')}</div><h1 style="margin:8px 0 4px">${esc(t.name || 'Team')}</h1><p class="small" style="margin:0">Rank ${managerData?.rank ?? '—'} · Strength ${number(t.strength ?? 0)} · ${t.squad ?? ''} players</p></div></div>
    <div class="grid cols-3">
      <div class="card"><h3>Recent form</h3>${recent.length ? recent.slice(-5).map((m) => `<div class="row"><span><span class="badge ${m.result === 'W' ? 'green' : m.result === 'L' ? 'red' : ''}">${m.result}</span> ${esc(m.is_home ? m.home : m.away)} ${m.is_home ? `${m.home_goals}-${m.away_goals}` : `${m.away_goals}-${m.home_goals}`} ${esc(m.is_home ? m.away : m.home)}</span><span class="small">Week ${m.week}</span></div>`).join('') : '<div class="empty">No matches yet.</div>'}</div>
      <div class="card"><h3>Latest results</h3>${recent.length ? recent.map(matchRow).join('') : '<div class="empty">No results yet.</div>'}</div>
      <div class="card"><h3>Academy & depth</h3><div class="row-list"><div class="row"><span>Academy level</span><strong>${t.academy ?? '—'} / 5</strong></div><div class="row"><span>Registered first team</span><strong>${t.registered ?? 0}</strong></div><div class="row"><span>Reserves</span><strong>${t.reserves ?? 0}</strong></div><div class="row"><span>U21 players</span><strong>${t.youth_players ?? 0}</strong></div></div></div>
    </div>
    <div class="grid cols-2" style="margin-top:14px">
      <div class="card"><h3>Mini table</h3>${managerData?.mini_table ? leagueTable(managerData.mini_table.map((r, i) => ({ ...r, position: i + 1 }))) : '<div class="empty">Table unavailable.</div>'}</div>
      <div class="card"><h3>Next fixtures</h3>${(managerData?.next_fixtures || []).map((f) => `<div class="row"><span>${esc(f.home)} vs ${esc(f.away)}</span><span class="pill">Week ${f.week}</span></div>`).join('') || '<div class="empty">No fixtures remain.</div>'}</div>
    </div>
    <div class="grid cols-2" style="margin-top:14px"><div class="card"><h3>First team</h3>${(managerData?.players || []).slice(0, 18).map((p) => `<div class="row"><span><button class="linklike" data-player="${esc(handleOf(p))}">${esc(p.name)}</button><div class="small">${esc(p.position)} · age ${p.age}</div></span><strong>OVR ${p.ovr} · ${p.apps} apps · ${p.goals} G</strong></div>`).join('') || '<div class="empty">Squad unavailable.</div>'}</div><div class="card"><h3>Reserves & academy</h3>${(managerData?.players || []).slice(18).map((p) => `<div class="row"><span><button class="linklike" data-player="${esc(handleOf(p))}">${esc(p.name)}</button><div class="small">${esc(p.position)} · age ${p.age}${p.age <= 21 ? ' · academy age' : ''}</div></span><strong>OVR ${p.ovr} · POT ${p.pot}</strong></div>`).join('') || '<div class="empty">No reserves currently registered.</div>'}</div></div>`;
  }

  function renderSearchResults() {
    const s = state.search || { q: '', teams: [], players: [] };
    $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Search: ${esc(s.q)}</h1><p class="small" style="margin:4px 0 0">Teams and players matching your query.</p></div></div>
    <div class="card"><h2>Teams</h2>${s.teams.length ? s.teams.map((t) => `<div class="row"><span><button class="linklike" data-team="${t.id}">${esc(t.name)}</button><div class="small">${esc(t.league)} · ${esc(t.nation)}</div></span><strong>${t.table?.pts ?? ''} pts</strong></div>`).join('') : '<div class="empty">No team matches.</div>'}</div>
    <div class="card" style="margin-top:14px"><h2>Players</h2><div class="player-grid">${s.players.map(playerCard).join('') || '<div class="empty">No player matches.</div>'}</div></div>`;
  }

  async function runSearch(q) {
    const query = String(q || '').trim();
    state.playerQuery = query;
    const [clubs, players] = await Promise.all([
      api('/api/manager/clubs').then((d) => (d.clubs || []).filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))).catch(() => []),
      api(`/api/players?scope=all&q=${encodeURIComponent(query)}&sort=name&limit=50`).catch(() => ({ players: [] })),
    ]);
    state.search = { q: query, teams: clubs.slice(0, 20), players: players.players || [] };
    navigate('/search');
  }

  function playerCard(p) {
    const handle = handleOf(p);
    const label = p.source === 'database-player' ? 'Source database' : p.source === 'live-database' ? 'Live + source profile' : 'Generated world player';
    return `<button class="player-tile card" data-player="${handle}">
      <span class="pill">${label}</span>
      <strong style="margin-top:9px">${esc(p.name)}</strong>
      <span>${esc(p.club)} · ${esc(p.nation)}</span>
      <span style="margin-top:9px"><span class="badge">OVR ${p.ovr}</span> <span class="badge">G ${p.goals} · A ${p.assists}</span></span>
      <span style="margin-top:8px">Rating ${number(p.rating)} · POT ${p.pot} · Age ${p.age}${p.database_id ? ` · ID ${p.database_id}` : ''}${p.in_active_world === false ? ' · source-only' : ''}</span>
      <span>${esc(p.league || '')}</span>
    </button>`;
  }
  function handleOf(p) { return p?.handle || (p?.world_id != null ? `wp:${p.world_id}` : p?.id); }

  function renderPlayers() {
    $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Player laboratory</h1><p class="small" style="margin:4px 0 0">Search every source-database prospect plus every generated world player.</p></div><span class="pill">${fmt(state.players.total || 0)} results</span></div>
    <div class="card" style="margin-bottom:14px"><div class="row"><span><strong>Ballon d'Or archive & World Best XI</strong><div class="small">Every completed season: full top 30, vote points and scoring breakdown.</div></span><button id="open-ballon">Open awards panel</button></div></div>
    <div class="card"><div class="toolbar">
      <input id="player-q" aria-label="Search players" placeholder="Search name, nation, club, league or ID…" value="${esc(state.playerQuery)}"/>
      <select id="player-scope" aria-label="Player scope"><option value="all" ${state.scope === 'all' ? 'selected' : ''}>All players</option><option value="database" ${state.scope === 'database' ? 'selected' : ''}>Full database</option><option value="world" ${state.scope === 'world' ? 'selected' : ''}>Live world only</option></select>
      <select id="player-sort" aria-label="Player sort"><option value="goals" ${state.sort === 'goals' ? 'selected' : ''}>Goals</option><option value="assists" ${state.sort === 'assists' ? 'selected' : ''}>Assists</option><option value="rating" ${state.sort === 'rating' ? 'selected' : ''}>Average rating</option><option value="ovr" ${state.sort === 'ovr' ? 'selected' : ''}>Overall</option><option value="future" ${state.sort === 'future' ? 'selected' : ''}>Potential</option><option value="created" ${state.sort === 'created' ? 'selected' : ''}>Chances created</option><option value="kp" ${state.sort === 'kp' ? 'selected' : ''}>Key passes</option><option value="apps" ${state.sort === 'apps' ? 'selected' : ''}>Appearances</option><option value="name" ${state.sort === 'name' ? 'selected' : ''}>Name</option></select>
      <button id="load-players">Search players</button>
    </div><div class="player-grid">${(state.players.players || []).map(playerCard).join('') || '<div class="empty">No players match.</div>'}</div></div>`;
    $('load-players')?.addEventListener('click', loadPlayers);
    $('player-q')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') loadPlayers(); });
    $('player-sort')?.addEventListener('change', loadPlayers);
    $('player-scope')?.addEventListener('change', loadPlayers);
    $('open-ballon')?.addEventListener('click', () => navigate('/awards/ballon'));
  }

  const editorial = window.FMEditorial;
  let editorialRequest = 0;
  let awardEditionCache = null;
  let newspaperEditionCache = null;
  const newspaperFilters = { region: '', league: '', category: '', club: '', player: '', query: '', week: null };
  if (location.pathname === '/newspaper') {
    const query = new URLSearchParams(location.search);
    for (const key of ['region', 'league', 'category', 'club', 'player', 'query']) newspaperFilters[key] = query.get(key) || '';
    if (query.has('season') && Number.isFinite(Number(query.get('season')))) newspaperFilters.year = Number(query.get('season'));
    if (query.has('week') && Number.isFinite(Number(query.get('week')))) newspaperFilters.week = Number(query.get('week'));
  }
  const reportCaches = new Map();
  function reportCache(key) {
    if (!reportCaches.has(key)) { if (reportCaches.size >= 3) reportCaches.delete(reportCaches.keys().next().value); reportCaches.set(key, new Map()); }
    return reportCaches.get(key);
  }
  function loadEditorialReports(matches, key, request, page, progress, week = null) {
    return editorial.readReports(matches.slice().sort((a, b) => a.id - b.id), { cache: reportCache(key),
      active: () => request === editorialRequest && state.page === page,
      fetchPage: offset => api(`/api/editorial/reports?season=${matches[0]?.season}&offset=${offset}&limit=64${week == null ? '' : `&week=${week}`}`, { timeout: 20000 }),
      fetchOne: m => api(`/api/match/${m.id}`, { timeout: 15000 }), progress });
  }
  async function pooled(items, work, concurrency = 10) {
    const results = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await work(items[i], i);
      }
    }));
    return results;
  }
  function editorialKey(runtime, year) {
    return `${API}|${runtime.seed}|${runtime.started}|${runtime.engine_build}|${year}|${runtime.total_matches}|${runtime.week}`;
  }
  function awardSummary(p) {
    return `<div class="table-wrap nominee-summary"><table><thead><tr><th>Apps</th><th>Goals</th><th>Assists</th><th>Assessment points</th></tr></thead><tbody><tr>${[p.apps, p.goals, p.assists, p.points].map(v => `<td class="numeric">${number(v)}</td>`).join('')}</tr></tbody></table></div>`;
  }
  function awardScorecard(p, ranking) {
    const audit = editorial.pointsAudit(p), comparison = editorial.awardComparison(p, ranking);
    if (!audit.available) return '<p class="small">This server did not archive a scoring breakdown for this selection. No calculation has been invented.</p>';
    if (audit.total === null) return '<p class="small">The archived scoring breakdown contains missing or invalid values. A component total and comparison cannot be verified.</p>';
    const roleNote = !p.role_evidence ? '' : p.position === 'GK'
      ? 'Goalkeeper prevention is a conditional simulation-model estimate, not measured post-shot xG. Save workload alone earns no quality bonus.'
      : p.position === 'DEF' ? 'Defensive interventions, observed contest success and distribution are scored without a league-title prerequisite. Aerial evidence covers set pieces only; clearances overlap aerial wins.'
      : p.position === 'MID' ? 'Midfield progression, contested passing and retention can support the case without goals or assists. Progression means a successful simulated phase transition, not measured distance.' : '';
    return `<details class="award-calculation"><summary>Points and calculation</summary><p class="small">Simulation assessment points, not a count of real journalist votes. Every positive or negative component is included. Display values are rounded; reconciliation uses full precision.</p>${roleNote ? `<p class="small">${esc(roleNote)}</p>` : ''}<div class="table-wrap"><table><thead><tr><th>Factor</th><th>Calculation / evidence</th><th>Points</th></tr></thead><tbody>${audit.parts.map(x => `<tr><th scope="row">${esc(x.label)}</th><td>${esc(x.detail)}</td><td class="numeric">${number(x.points)}</td></tr>`).join('')}</tbody><tfoot><tr><th colspan="2">Sum of components</th><td class="numeric">${number(audit.total)}</td></tr><tr><th colspan="2">Published total · ${audit.reconciled ? 'reconciled' : 'MISMATCH'}</th><td class="numeric">${number(p.points)}</td></tr></tfoot></table></div>${comparison ? `<h4>${comparison.margin >= 0 ? 'Why ahead of' : 'Why behind'} ${esc(comparison.rival)}</h4><p>Largest factor differences below; full factor table above.</p><table><caption>Overall assessment margin: ${number(Math.abs(comparison.margin))} points ${comparison.margin >= 0 ? 'ahead' : 'behind'}</caption><thead><tr><th>Factor</th><th>${esc(p.name)}</th><th>${esc(comparison.rival)}</th><th>Difference</th></tr></thead><tbody>${comparison.differences.slice(0, 8).map(x => `<tr><th>${esc(x.label)}</th><td>${number(x.own)}</td><td>${number(x.rival)}</td><td>${x.difference >= 0 ? '+' : ''}${number(x.difference)}</td></tr>`).join('')}</tbody></table>` : ''}</details>`;
  }
  async function renderBallon(year) {
    const request = ++editorialRequest;
    state.page = 'ballon';
    beginAppLoad();
    const seasons = await api('/api/seasons');
    const completed = (seasons.seasons || []).filter((s) => !s.current).map((s) => Number(s.year)).sort((a, b) => b - a);
    const y = year || completed[0];
    const data = y ? await api(`/api/awards/ballon?season=${y}`) : { ranking: [], best_xi: [] };
    const options = completed.map((x) => `<option value="${x}" ${x === y ? 'selected' : ''}>${x}-${String((x + 1) % 100).padStart(2, '0')}</option>`).join('');
    if (request !== editorialRequest || state.page !== 'ballon') return;
    const ranking = (data.ranking || []).slice(0, 30).map((p) => `<article class="nominee-season ${p.rank <= 3 ? 'nominee-podium' : ''}" data-nominee="${p.id}"><header><span class="nominee-rank">${p.rank}</span><div><h3><button class="linklike" data-player="wp:${p.id}">${esc(p.name)}</button></h3><span class="small">${esc(p.club)} · ${esc(p.nation)} · ${esc(p.position)}</span></div></header>${awardSummary(p)}${awardScorecard(p, data.ranking)}<details ${p.rank <= 3 ? 'open' : ''}><summary>Read the season in full</summary><div class="nominee-prose" id="nominee-review-${p.id}"><p class="small">Reading this season's match reports…</p></div></details></article>`).join('');
    const xi = (data.best_xi || []).map((p) => `<article class="best-xi-player" data-xi="${p.id}"><h3><button class="linklike" data-player="wp:${p.id}">${esc(p.name)}</button></h3><p class="small">${esc(p.position)} · ${esc(p.club)} · ${esc(p.nation)}</p>${p.selection ? `<table><tbody><tr><th>Position rank / available places</th><td>${p.selection.position_rank} / ${p.selection.slots}</td></tr><tr><th>Eligible at this position</th><td>${p.selection.eligible_at_position}</td></tr><tr><th>Assessment points</th><td>${number(p.points)}</td></tr>${p.selection.first_excluded ? `<tr><th>First excluded</th><td>${esc(p.selection.first_excluded.name)}</td></tr><tr><th>Assessment margin</th><td>${number(p.points - p.selection.first_excluded.points)}</td></tr>` : ''}</tbody></table>` : '<p>Selected from the position group using this archive’s Ballon model score. The older server did not retain the positional cutoff.</p>'}<details><summary>Why selected · role, season and calculation</summary>${awardScorecard(p.breakdown ? p : data.ranking.find(x => x.id === p.id) || p, data.ranking)}<div class="nominee-prose" id="xi-review-${p.id}">Reading the selected season…</div></details></article>`).join('');
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">Global awards</div><h1 style="margin:8px 0 4px">Ballon d'Or ${y || '—'}</h1><p class="small" style="margin:0">The top 30, their seasons and the World Best XI.</p></div><select id="ballon-year">${options}</select></div>
    <div class="card"><h3>Winner</h3>${data.ranking?.[0] ? `<h2>${esc(data.ranking[0].name)}</h2>${awardSummary(data.ranking[0])}` : '<div class="empty">No ballot yet.</div>'}<p class="small">This is the published ballot from the server serving this world. Old completed archives are not silently rescored by the browser.</p></div><section class="card" style="margin-top:14px"><details class="award-best-xi"><summary>World Best XI · 4-3-3 · why each player is here</summary><p class="small">One goalkeeper, four defenders, three midfielders and three forwards. Selection uses the highest model score within each position, not a separate hidden vote. This is a broad positional XI, not a full-back/centre-back tactical selection.</p><div class="xi-grid">${xi || '<div class="empty">No completed season yet.</div>'}</div></details></section>
    <section class="card nominee-edition" style="margin-top:14px"><h2>The top 30: their seasons</h2><p class="small" id="award-review-status" role="status">Club and country · ${esc(y ? editorial.seasonName(y) : 'No completed season')} · Match-report analysis</p><div class="nominee-list">${ranking || '<div class="empty">No ranking yet.</div>'}</div></section>`;
    $('ballon-year')?.addEventListener('change', (e) => navigate(`/awards/ballon/${Number(e.target.value)}`));
    if (!data.ranking?.length) return;
    try {
      const runtime = await api('/api/status'), key = editorialKey(runtime, y);
      if (awardEditionCache?.key !== key) {
        const [archive, matchData] = await Promise.all([api(`/api/seasons/${y}`), api(`/api/matches?season=${y}`)]);
        const candidates = [...new Map([...data.ranking.slice(0, 30), ...(data.best_xi || [])].map(p => [p.id, p])).values()];
        const read = await loadEditorialReports(matchData.matches || [], key, request, 'ballon', p => {
          if (request === editorialRequest && state.page === 'ballon') $('award-review-status').textContent = `Reading match reports: ${p.done} / ${p.total}${p.failed ? ` · ${p.failed} failed requests` : ''}`;
        });
        if (read.missing.length) throw new Error(`${read.missing.length} reports unavailable. ${read.reports.length} successful reports are saved; Retry resumes the missing reports.`);
        const ids = new Set(candidates.map(p => p.id));
        const details = read.reports.map(d => ({ ...d, home_stats: d.home_stats.filter(s => ids.has(s.id)), away_stats: d.away_stats.filter(s => ids.has(s.id)) }));
        let checked = 0;
        const histories = await pooled(candidates, async p => {
          const profile = await api(`/api/player/wp:${p.id}`);
          if (request === editorialRequest && state.page === 'ballon') $('award-review-status').textContent = `${details.length} reports read · Reconciling player histories: ${++checked} / ${candidates.length}`;
          return [p.id, (profile.season_history || []).find(s => Number(s.year) === Number(y))];
        }, 3);
        const after = await api('/api/status');
        if (editorialKey(after, y) !== key) throw new Error('The world advanced while reading. Reopen this edition to refresh it.');
        awardEditionCache = { key, archive, candidates, records: editorial.aggregateNominees(candidates, details, y), histories: new Map(histories), count: details.length };
      }
      if (request !== editorialRequest || state.page !== 'ballon') return;
      const edition = awardEditionCache;
      for (const p of edition.candidates) {
        const profile = editorial.seasonProfile(p, edition.records.get(p.id), edition.archive, edition.histories.get(p.id));
        const prose = profile.paragraphs.map(text => `<p>${esc(text)}</p>`).join('');
        const honours = profile.teamHonours.length || profile.individualHonours.length
          ? `<div class="award-honours">${profile.teamHonours.length ? `<h4>Team honours</h4><p>${profile.teamHonours.map(esc).join(' · ')}</p>` : ''}${profile.individualHonours.length ? `<h4>Individual recognition</h4><p>${profile.individualHonours.map(esc).join(' · ')}</p>` : ''}</div>` : '';
        const moments = profile.moments.length ? `<section class="award-moments"><h4>Matches that shaped the season</h4>${profile.moments.map(m => `<article><div class="small">${esc(m.competition)} · ${esc(m.stage)}</div><h5><a href="${esc(m.href)}">${esc(m.headline)}</a></h5><p>${esc(m.text)}</p><a class="small" href="${esc(m.href)}">Read the match report ↗</a></article>`).join('')}</section>` : '';
        const stats = profile.verified ? `<section class="award-statistics"><h4>Season record</h4><div class="table-wrap"><table><caption>${esc(editorial.seasonName(y))} · Club and country</caption><thead><tr><th>Competition</th><th>Apps</th><th>Minutes</th><th>G</th><th>A</th><th>xG</th><th>Rating</th></tr></thead><tbody>${profile.competitions.map(s => `<tr><th scope="row">${esc(s.name)}</th>${['apps', 'minutes', 'goals', 'assists', 'xg', 'rating'].map(k => `<td class="numeric">${esc(s[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div><details class="award-full-stats"><summary>Full statistical record</summary><table><tbody>${profile.stats.map(([label, value]) => `<tr><th scope="row">${esc(label)}</th><td class="numeric">${esc(value)}</td></tr>`).join('')}</tbody></table></details></section>` : '';
        const domain = profile.domain ? `<section class="award-domain"><h4>What the recorded performance shows</h4>${profile.domain.facets.map(f => `<h5>${esc(f.label)}</h5><table><tbody>${f.facts.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`).join('')}${profile.domain.evidenceMatch ? `<a href="${esc(profile.domain.evidenceMatch)}">Read the role-specific example ↗</a>` : ''}</section>` : '';
        for (const id of [`nominee-review-${p.id}`, `xi-review-${p.id}`]) if ($(id)) $(id).innerHTML = `<div class="award-season-story">${prose}</div>${domain}${honours}${moments}${stats}`;
      }
      $('award-review-status').textContent = `${editorial.seasonName(y)} · All ${edition.count.toLocaleString()} retained match reports checked · Club and country`;
    } catch (e) {
      if (request !== editorialRequest || state.page !== 'ballon') return;
      $('award-review-status').textContent = `Detailed season analysis unavailable: ${e.message}`;
      document.querySelectorAll('.nominee-prose').forEach(el => { el.textContent = 'Detailed analysis is paused. Successful reports are retained; use Retry below to resume. No statistics from another season have been used.'; });
      $('award-review-status').insertAdjacentHTML('afterend', '<button id="award-retry">Retry missing reports</button>');
      $('award-retry').addEventListener('click', () => renderBallon(y));
    }
  }
  async function loadPlayers() {
    state.playerQuery = $('player-q')?.value || '';
    state.sort = $('player-sort')?.value || 'goals';
    state.scope = $('player-scope')?.value || 'all';
    const qs = new URLSearchParams({ q: state.playerQuery, sort: state.sort, scope: state.scope, limit: '250' });
    state.players = await api(`/api/players?${qs}`);
    renderPlayers();
  }

  function radarSvg(attrs) {
    const keys = ['pace','shooting','passing','dribbling','tackling','stamina'];
    const labels = ['Pace','Shooting','Passing','Dribbling','Defending','Engine'];
    const vals = keys.map((k) => Math.max(1, Math.min(100, Number(attrs?.[k] || 1))));
    const cx = 130, cy = 120, r = 78;
    const pt = (i, v) => { const a = (-90 + i * 60) * Math.PI / 180; const rr = r * v / 100; return `${cx + Math.cos(a) * rr},${cy + Math.sin(a) * rr}`; };
    const grid = [25, 50, 75, 100].map((s) => `<polygon points="${vals.map((_, i) => pt(i, s)).join(' ')}" fill="none" stroke="#34343a"/>`).join('');
    const labelsHtml = vals.map((v, i) => { const a = (-90 + i * 60) * Math.PI / 180; const x = cx + Math.cos(a) * (r + 24), y = cy + Math.sin(a) * (r + 16); return `<text x="${x}" y="${y}" fill="#b8b8bd" font-size="11" text-anchor="middle">${labels[i]} ${v}</text>`; }).join('');
    return `<svg class="radar" viewBox="0 0 260 240">${grid}<polygon points="${vals.map((v, i) => pt(i, v)).join(' ')}" fill="rgba(255,90,120,.35)" stroke="#ff5a78" stroke-width="2"/>${labelsHtml}</svg>`;
  }
  function positionMarker(pos) {
    const map = { GK: [50, 88], DEF: [50, 64], MID: [50, 44], FWD: [50, 22] };
    const [x, y] = map[pos] || map.MID;
    return `<div class="mini-pitch"><div class="marker" style="left:${x}%;top:${y}%"><i>${esc(pos || 'MID')}</i><span class="small">${esc(pos || '')}</span></div></div>`;
  }

  function playerMatchLink(m, playerId, label) {
    const text = label || `${m.home} ${m.home_goals}–${m.away_goals} ${m.away}`;
    return Number.isInteger(m.id) && playerId != null
      ? `<a class="player-match-link" href="/match/${m.id}?player=${encodeURIComponent(playerId)}" data-match="${m.id}" data-match-player="${esc(playerId)}">${esc(text)}</a>`
      : esc(text);
  }

  function playerHistoryTable(matches, playerId) {
    const stat = value => value == null ? '—' : number(value);
    return `<table class="player-history-table"><thead><tr><th>Match / report</th><th>Date / season</th><th>Competition</th><th>Min</th><th>G</th><th>A</th><th>Shots</th><th>Rating</th></tr></thead><tbody>${matches.map(m => {
      const s = m.player_stats || {};
      return `<tr><td>${playerMatchLink(m, playerId)}<div class="small">Open match & player stats</div></td><td>${Number.isFinite(Number(m.season)) && m.week != null ? esc(fmtDate(m.week * 7, m.season)) : 'Date unavailable'}<div class="small">${esc(m.season)}–${String(Number(m.season) + 1).slice(-2)}</div></td><td>${esc(m.competition || m.league || 'Unavailable')}<div class="small">${esc(m.stage || m.league || '')}</div></td><td>${stat(s.minutes)}</td><td>${stat(s.goals)}</td><td>${stat(s.assists)}</td><td>${stat(s.shots)}</td><td><span class="badge ${s.rating == null ? '' : ratingClass(s.rating)}">${stat(s.rating)}</span></td></tr>`;
    }).join('') || '<tr><td colspan="8">No retained appearances match these filters.</td></tr>'}</tbody></table>`;
  }

  function makePlayerHistoryPager(p, runtime) {
    return window.FMPlayerHistory.createPager({ playerId: p.world_id, runtime,
      fetchPage: query => api(`/api/player/wp:${p.world_id}/matches?${query}`, { timeout: 15000 }) });
  }

  function bindPlayerMatchHistory(p, initialMatches, profileRuntime, handle, pager) {
    const details = $('player-match-history');
    if (!details || p.world_id == null) return;
    pager = pager || makePlayerHistoryPager(p, profileRuntime);
    let runtime = profileRuntime, snapshot = pager.snapshot();
    let loading = false, generation = 0, error = '', reset = false;
    const filters = { season: '', competition: '' };
    const draw = () => {
      if (state.page !== 'player' || state.playerHandle !== handle || !details.isConnected) return;
      for (const [key, values, label] of [
        ['season', [...new Set([...snapshot.seasons, ...((p.live || p).season_history || []).map(s => s.year), filters.season].filter(Boolean))].sort((a, b) => b - a), 'All seasons'],
        ['competition', [...new Set([...snapshot.competitions, filters.competition].filter(Boolean))].sort(), 'All competitions']
      ]) {
        const select = $(`player-history-${key}`);
        select.innerHTML = `<option value="">${label}</option>${values.map(v => `<option value="${esc(v)}">${esc(key === 'season' ? `${v}–${String(Number(v) + 1).slice(-2)}` : v)}</option>`).join('')}`;
        select.value = filters[key];
      }
      const count = snapshot.matches.length;
      const limitNote = snapshot.limited ? ' This running server exposes only recent records. Older pages require the updated API; no full-world scan is performed.' : '';
      $('player-history-progress').textContent = error || (loading
        ? `${count ? `${count} appearances kept. ` : ''}Loading up to 10 matches…`
        : `${count}${snapshot.total != null ? ` of ${snapshot.total}` : ''} retained appearances shown, newest first.${snapshot.complete && !snapshot.limited ? ' All matches for these filters loaded.' : ''}${limitNote}`);
      const results = $('player-history-results');
      results.innerHTML = count || snapshot.loaded ? playerHistoryTable(snapshot.matches, p.world_id)
        : `<p class="small">${loading ? 'Loading the latest matches…' : 'Expand or retry to load the latest 10 matches.'}</p>`;
      results.scrollTop = snapshot.scrollTop; results.scrollLeft = snapshot.scrollLeft;
      results.setAttribute('aria-busy', String(loading));
      $('player-history-retry').disabled = loading || reset || snapshot.complete;
      $('player-history-retry').textContent = error ? 'Retry 10 matches' : snapshot.complete ? 'No more matches' : 'Load 10 more';
      $('player-history-refresh').disabled = loading || reset;
    };
    const load = async (mode = 'more') => {
      if ((!details.open && mode !== 'latest') || reset || (loading && mode === 'more')) return;
      const previousScroll = mode === 'latest' ? [snapshot.scrollTop, snapshot.scrollLeft] : null;
      loading = true; error = ''; const token = ++generation;
      const active = () => token === generation && (details.open || mode === 'latest')
        && details.isConnected && state.page === 'player' && state.playerHandle === handle;
      draw();
      try {
        if (mode === 'latest') {
          const latest = await api('/api/status');
          if (!active()) return;
          if (window.FMPlayerHistory.worldKey(latest) !== window.FMPlayerHistory.worldKey(profileRuntime)) {
            throw new Error('The live world changed. Reload this player profile before reading its matches.');
          }
          runtime = latest;
        }
        if (mode !== 'more') snapshot = pager.select({ runtime, ...filters });
        const result = mode !== 'more' && snapshot.loaded ? snapshot : await pager.loadMore();
        if (active() && result.limited) {
          const after = await api('/api/status');
          if (window.FMPlayerHistory.worldKey(after) !== window.FMPlayerHistory.worldKey(runtime)) {
            throw new Error('The live world changed. Reload this player profile before reading its matches.');
          }
        }
        if (active()) {
          snapshot = result;
          if (previousScroll) {
            [snapshot.scrollTop, snapshot.scrollLeft] = previousScroll;
            pager.rememberScroll(...previousScroll);
          }
        }
      } catch (e) { if (active()) {
        error = e.message;
        if (/live world changed/.test(error)) { reset = true; snapshot.matches = []; snapshot.loaded = false; }
      } }
      finally { if (token === generation) { loading = false; draw(); } }
    };
    details.addEventListener('toggle', () => {
      if (details.open) return load('latest');
      else { generation++; loading = false; }
    });
    state.refreshPlayerHistory = async () => {
      await load('latest');
      return pager.snapshot();
    };
    $('player-history-retry').addEventListener('click', () => load('more'));
    $('player-history-refresh').addEventListener('click', () => load('latest'));
    for (const key of ['season', 'competition']) $(`player-history-${key}`).addEventListener('change', () => {
      filters[key] = $(`player-history-${key}`).value;
      return load('filters');
    });
    $('player-history-results').addEventListener('scroll', () => {
      const results = $('player-history-results');
      pager.rememberScroll(results.scrollTop, results.scrollLeft);
      snapshot.scrollTop = results.scrollTop; snapshot.scrollLeft = results.scrollLeft;
    });
  }

  async function renderPlayer(handle = state.playerHandle, options = {}) {
    const request = ++playerRequest;
    if (!options.target) {
      state.playerHandle = handle;
      state.page = 'player';
      beginAppLoad();
    }
    const [p, profileRuntime] = await Promise.all([api(`/api/player/${encodeURIComponent(handle)}`), api('/api/status')]);
    if (request !== playerRequest || state.page !== 'player' || state.playerHandle !== handle) return;
    const live = p.live || p;
    if (typeof live.name !== 'string') throw new Error('API returned an incomplete player profile');
    const profile = p.profile || {};
    const attributeProvenance = live.attribute_provenance || profile.attribute_provenance;
    const career = live.career || {};
    // Older running API binaries returned a zero-filled `career` object with
    // no scope marker. Do not let those zeros mask live season totals or imply
    // a real career total; the current API marks computed career data by scope.
    const careerHistoryAvailable = typeof career.scope === 'string' && career.scope.length > 0;
    const careerApps = careerHistoryAvailable ? (career.apps ?? 0) : null;
    const careerGoals = careerHistoryAvailable ? (career.goals ?? 0) : null;
    const careerAssists = careerHistoryAvailable ? (career.assists ?? 0) : null;
    const seasonHistory = Array.isArray(live.season_history) ? live.season_history : [];
    const seasonHistoryComps = ['league', 'ucl', 'europa', 'international', 'world_cup'];
    const careerSeasonAggregate = seasonHistory.reduce((sum, season) => {
      const total = season.total || {};
      sum.total.apps += Number(total.apps || 0);
      sum.total.goals += Number(total.goals || 0);
      sum.total.assists += Number(total.assists || 0);
      for (const comp of seasonHistoryComps) {
        const stats = season.competitions?.[comp] || {};
        sum[comp].apps += Number(stats.apps || 0);
        sum[comp].goals += Number(stats.goals || 0);
        sum[comp].assists += Number(stats.assists || 0);
      }
      return sum;
    }, { total: { apps: 0, goals: 0, assists: 0 }, ...Object.fromEntries(seasonHistoryComps.map(comp => [comp, { apps: 0, goals: 0, assists: 0 }])) });
    const careerSeasonCell = stats => stats.apps ? `${stats.apps} apps · ${stats.goals}G · ${stats.assists}A` : '—';
    const h = live.honours || {};
    const trophies = [];
    if (h.season_trophies?.league) trophies.push(`League title${h.league ? ` (${h.league})` : ''}`);
    if (h.season_trophies?.champions_league) trophies.push('Champions League');
    if (h.season_trophies?.europa_league) trophies.push('Europa League');
    if (h.season_trophies?.international) trophies.push('International trophy');
    const raceRow = (label, rank, goals, leader) => `<div class="row"><span>${label}</span><strong>${rank ? `#${rank} · ${goals} G (leader ${leader})` : 'Not on the board'}</strong></div>`;
    const trophiesWon = p.trophy_history || [];
    const trophyCabinet = `<div class="card"><h3>Trophy cabinet</h3><div class="row-list">${trophiesWon.length ? trophiesWon.map((t) => `<div class="row"><span>${t.season || t.year} · ${esc(t.trophy)}</span><strong>${esc(t.club || '')}</strong></div>`).join('') : '<div class="empty">No major honours won yet.</div>'}</div></div>`;
    const honoursCard = `<div class="card"><h3>Individual accolades & honours</h3><div class="row-list">
      <div class="row"><span>Ballon d'Or</span><strong>${h.ballons || 0}${h.ballons === 1 ? ' win' : ' wins'}</strong></div>
      ${raceRow(`${esc(h.league || 'League')} Golden Boot`, h.league_top_scorer_rank, h.league_top_scorer_goals, h.league_leader_goals)}
      ${raceRow('Champions League top scorer', h.ucl_top_scorer_rank, h.ucl_top_scorer_goals, h.ucl_leader_goals)}
      <div class="row"><span>Club league position</span><strong>${h.league_position ? `#${h.league_position}${h.league ? ` in ${esc(h.league)}` : ''}` : '—'}</strong></div>
      <div class="row"><span>Champions League run</span><strong>${esc(h.ucl_stage || 'Not involved')}</strong></div>
      <div class="row"><span>Europa League run</span><strong>${esc(h.europa_stage || 'Not involved')}</strong></div>
      <div class="row"><span>International run</span><strong>${esc(h.international_stage || 'Not involved')}</strong></div>
      <div class="row"><span>Season trophies</span><strong style="text-align:right">${trophies.length ? esc(trophies.join(' · ')) : 'None yet'}</strong></div>
    </div></div>
    ${trophyCabinet}`;
    const allApps = live.overall_apps ?? (Number(live.apps || 0) + Number(live.ucl_apps || 0) + Number(live.el_apps || 0) + Number(live.intl_apps || 0));
    const allGoals = live.overall_goals ?? (Number(live.goals || 0) + Number(live.ucl_goals || 0) + Number(live.el_goals || 0) + Number(live.intl_goals || 0));
    const allAssists = live.overall_assists ?? (Number(live.assists || 0) + Number(live.ucl_assists || 0) + Number(live.el_assists || 0) + Number(live.intl_assists || 0));
    const careerHero = careerHistoryAvailable
      ? `<strong>${fmt(careerApps)} apps</strong><span class="small">${fmt(careerGoals)} goals · ${fmt(careerAssists)} assists</span>`
      : '<strong>Unavailable</strong><span class="small">Career totals are missing from this server response</span>';
    const careerCard = careerHistoryAvailable
      ? `<div class="card"><h3>Career</h3><div class="row-list"><div class="row"><span>Apps</span><strong>${fmt(careerApps)}</strong></div><div class="row"><span>Goals</span><strong>${fmt(careerGoals)}</strong></div><div class="row"><span>Assists</span><strong>${fmt(careerAssists)}</strong></div><div class="row"><span>Key passes</span><strong>${fmt(live.career?.kp ?? 0)}</strong></div><div class="row"><span>Ballon d'Ors</span><strong>${live.career?.ballons ?? 0}</strong></div><div class="row"><span>Club path</span><strong style="max-width:65%;text-align:right">${esc((live.career?.path || []).join(' → ') || 'No move yet')}</strong></div></div></div>`
      : '<div class="card"><h3>Career</h3><p class="small">Career totals are unavailable from this server version. Current-season simulated stats remain available above.</p></div>';
    let playerMatches = [], historyPager;
    if (p.world_id != null) {
      if (options.historySnapshot) {
        playerMatches = options.historySnapshot.matches || [];
      } else if (!options.skipHistory) {
        historyPager = makePlayerHistoryPager(p, profileRuntime);
        try {
          const cached = historyPager.snapshot();
          playerMatches = (cached.loaded ? cached : await historyPager.loadMore()).matches;
        } catch {}
      }
    }
    // The API retains the full career ledger. A retired player can therefore
    // still have recent-looking matches from his final season; those must not
    // be presented as current availability after the world has rolled on.
    const currentYear = state.overview?.world?.year;
    const currentSeasonMatches = currentYear == null
      ? playerMatches
      : playerMatches.filter((m) => Number(m.season) === Number(currentYear));
    const recent8 = currentSeasonMatches.slice(0, 8);
    const recentApps = recent8.length;
    const retired = live.retired === true;
    const availability = retired
      ? `Retired from club football${live.club_retire_age ? ` at age ${live.club_retire_age}` : ''}`
      : recentApps >= 6 ? 'Regular starter / used heavily' : recentApps >= 3 ? 'Rotation option' : 'Limited recent involvement';
    const ban = Number(live.ban_games || 0);
    const banLine = ban > 0 ? `<div class="row"><span>Suspension</span><strong style="color:var(--red)">Banned — misses the next ${ban} match${ban > 1 ? 'es' : ''}</strong></div>` : '';
    const loanLine = live.on_loan ? `<div class="row"><span>Loan status</span><strong style="color:var(--red)">Out on loan${live.loaned_to ? ` at ${esc(live.loaned_to)}` : ''} — returns after the season</strong></div>` : '';
    const injuryWeeks = Number(live.injury_weeks || 0);
    const injuryLine = injuryWeeks > 0 ? `<div class="row"><span>Injury</span><strong style="color:var(--red)">Sidelined — out for ~${injuryWeeks} more week${injuryWeeks > 1 ? 's' : ''}</strong></div>` : '';
    const retirementLine = retired ? `<div class="row"><span>Club retirement</span><strong style="color:var(--red)">Retired${live.club_retire_age ? ` at age ${live.club_retire_age}` : ''}. Career records remain available below.</strong></div>` : '';
    const playerStatus = `<div class="card"><h3>Status & recent matches</h3><div class="row-list">${retirementLine}${banLine}${loanLine}${injuryLine}<div class="row"><span>Availability</span><strong>${availability}</strong></div><div class="row"><span>Latest current-season records (up to 8)</span><strong>${recentApps}</strong></div><div class="row"><span>Current week</span><strong>${state.overview?.world?.week ?? 0}</strong></div></div>${recent8.length ? recent8.map((m) => `<div class="row"><span>${playerMatchLink(m, p.world_id)}</span><span class="small">${m.player_stats?.minutes ?? ''}' · ${m.player_stats?.goals ?? 0}G · ${m.player_stats?.assists ?? 0}A · ${number(m.player_stats?.rating ?? 0)}</span></div>`).join('') : `<div class="empty">${retired ? 'No current-season match records: player retired.' : 'No current-season match records yet.'}</div>`}</div>`;
    const matchHistory = p.world_id == null ? '' : `<details class="card player-match-history" id="player-match-history"><summary>Recorded matches · latest 10, load more</summary><p class="small">Club and country, across retained seasons. Load 10 more at a time in this scrollable panel. Loaded pages are cached for this browser session; select a match to open its report and this player’s stat line.</p><div class="toolbar"><label>Season<select id="player-history-season"><option value="">All seasons</option></select></label><label>Competition<select id="player-history-competition"><option value="">All competitions</option></select></label><button id="player-history-refresh" class="secondary">Refresh latest</button></div><p id="player-history-progress" role="status">Expand to show the latest 10 matches.</p><p class="small">Scroll down for loaded matches, or across for all statistics.</p><div id="player-history-results" class="player-history-scroll" role="region" aria-label="Player match history" tabindex="0"></div><button id="player-history-retry" class="secondary">Load 10 more</button></details>`;
    const source = p.profile ? `<div class="card"><h3>Source database dossier</h3><div class="row-list">
      <div class="row"><span>Database ID</span><strong>${profile.database_id ?? p.database_id ?? '—'}</strong></div>
      <div class="row"><span>Source club / league</span><strong style="text-align:right">${esc(profile.source_club || 'Unattached')}<br><span class="small">${esc(profile.source_league || 'No league listed')}</span></strong></div>
      <div class="row"><span>Original rating / potential</span><strong>${profile.overall ?? '—'} / ${profile.potential ?? '—'} (card ${profile.seen_ovr ?? '—'})</strong></div>
      <div class="row"><span>Market value</span><strong>${money(live.market_value ?? profile.value ?? 0)}</strong></div>
      <div class="row"><span>Wage / contract</span><strong>${money(live.wage_weekly ?? profile.wage ?? 0)}/wk · ${live.contract_years ?? profile.contract_years ?? 0} yrs</strong></div>
      <div class="row"><span>Foot / weak foot / skill</span><strong>${esc(profile.foot || '—')} · ${profile.weak_foot ?? '—'} · ${profile.skill_moves ?? '—'}</strong></div>
      <div class="row"><span>Personality</span><strong>${esc(profile.personality || '—')}</strong></div>
      <div class="row"><span>Height / traits</span><strong style="text-align:right">${profile.height_cm ? `${profile.height_cm} cm` : 'Unknown'}<br><span class="small">${esc(Array.isArray(profile.traits) ? profile.traits.join(', ') : 'None listed')}</span></strong></div>
    </div></div>` : '<div class="card"><h3>Source database dossier</h3><p>No original CSV dossier — this profile was generated inside the simulation world.</p></div>';
    const attributeOverall = live.attribute_ovr ?? live.ovr;
    const listedPosition = profile.listed_position || live.listed_position || live.position;
    const formLevel = live.current_ovr != null && Number(live.current_ovr) !== Number(attributeOverall)
      ? ` <span class="badge" title="Temporary level including sustained form and morale; does not rewrite attributes">Form level ${live.current_ovr}</span>` : '';
    if (request !== playerRequest || state.page !== 'player' || state.playerHandle !== handle) return;
    const appTarget = options.target || $('app');
    appTarget.innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">${esc(live.nation)} · ${esc(live.club)} · ${p.in_active_world === false ? 'Source-only' : 'Live world'}</div></div><button id="follow-player" class="secondary">Follow</button></div>
      <div class="card player-hero"><div class="player-head"><div class="avatar">${esc(initials(live.name))}</div><div><h2>${esc(live.name)}</h2><div class="small">${esc(live.club)} · ${esc(live.league || '')}</div><div style="margin-top:8px"><span class="badge green" title="Overall calculated from position-weighted attributes">OVR ${attributeOverall}</span>${formLevel} <span class="badge">POT ${live.pot}</span> <span class="badge" title="Listed position from the player database; the simulation groups wide attackers in the forward line">${esc(listedPosition)}</span>${live.on_loan ? ` <span class="badge" style="background:var(--red);color:#fff">ON LOAN${live.loaned_to ? ` · ${esc(live.loaned_to)}` : ''}</span>` : ''}</div></div></div>
      <div class="hero-stats">
         <div class="stat"><span class="kpi-label">Age</span><strong>${live.age}</strong><span class="small">${esc(listedPosition)} · ${esc(live.nation)}</span></div>
         <div class="stat"><span class="kpi-label">Simulated season · club + country</span><strong>${allApps} apps · ${allGoals} G</strong><span class="small">${allAssists} assists · rating ${number(live.rating)}</span></div>
         <div class="stat"><span class="kpi-label">${careerHistoryAvailable ? 'Simulated career' : 'Career history'}</span>${careerHero}</div>
      </div></div>
    ${attributeProvenance ? `<section class="card"><h3>Estimated engine attributes</h3><p>Identity and observations are sourced from FotMob. These starting attributes are model estimates, not published FotMob attributes.</p><p class="small">${esc(attributeProvenance.limitations)} Model: ${esc(attributeProvenance.model)} · FotMob player ${esc(attributeProvenance.fotmob_id)}</p></section>` : ''}
    <div class="grid cols-2" style="margin-top:14px">
       <div class="card"><h3>Position</h3>${positionMarker(live.position)}<div class="row-list"><div class="row"><span>Listed position</span><strong>${esc(listedPosition)}</strong></div><div class="row"><span>Simulation line</span><strong>${esc(live.position)}</strong></div><div class="row"><span>Age</span><strong>${live.age}</strong></div><div class="row"><span>Club</span><strong>${esc(live.club)}</strong></div></div></div>
      <div class="card"><h3>Player traits</h3>${radarSvg(live.attrs || {})}</div>
    </div>
    <div class="grid cols-2" style="margin-top:14px">
      <div class="card"><h3>Season microdata</h3><div class="row-list">
        <div class="row"><span>Shots</span><strong>${live.shots} (${live.sot} on target)</strong></div>
        <div class="row"><span>Big chances created</span><strong>${live.big_chances}</strong></div>
        <div class="row"><span>Passes</span><strong>${esc(live.passes)}</strong></div>
        <div class="row"><span>Dribbles</span><strong>${esc(live.dribbles)}</strong></div>
        <div class="row"><span>Tackles + interceptions</span><strong>${live.tackles + live.interceptions}</strong></div>
        <div class="row"><span>Defensive duels won</span><strong>${live.duels_won ?? 0}</strong></div>
        <div class="row"><span>Saves / clean sheets</span><strong>${live.saves} / ${live.clean_sheets}</strong></div>
        <div class="row"><span>Fatigue / morale</span><strong>${live.fatigue} / ${live.morale}</strong></div>
      </div></div>
      <div class="card"><h3>Attributes</h3>${Object.entries(live.attrs || {}).map(([k, v]) => `<div class="attr-row"><span style="text-transform:capitalize">${esc(k.replaceAll('_',' '))}</span><span class="attr-bar"><i style="width:${Math.min(100, Number(v) * 1.01)}%"></i></span><strong>${v}</strong></div>`).join('')}</div>
    </div>
    ${playerStatus}
    ${matchHistory}
      <div class="card" style="margin-top:14px"><h3>Season-by-season career · all competitions</h3><div class="table-wrap"><table><thead><tr><th>Season</th><th>Club</th><th>Total</th><th>League</th><th>UCL</th><th>Europa</th><th>International</th><th>World Cup</th></tr></thead><tbody>${seasonHistory.map((s) => { const c = s.competitions || {}; const cell = (x) => x ? `${x.apps} apps · ${x.goals}G · ${x.assists}A` : '—'; return `<tr><td><strong>${esc(s.season)}</strong></td><td>${esc(s.club || '—')}${s.loan ? ' <span class="badge">Loan</span>' : ''}</td><td>${s.total.apps} apps · ${s.total.goals}G · ${s.total.assists}A</td><td>${cell(c.league)}</td><td>${cell(c.ucl)}</td><td>${cell(c.europa)}</td><td>${cell(c.international)}</td><td>${cell(c.world_cup)}</td></tr>`; }).join('') || '<tr><td colspan="8">No completed match history yet.</td></tr>'}<tr class="career-total"><th scope="row">Career total</th><td>All retained seasons</td><td><strong>${careerSeasonCell(careerSeasonAggregate.total)}</strong></td><td>${careerSeasonCell(careerSeasonAggregate.league)}</td><td>${careerSeasonCell(careerSeasonAggregate.ucl)}</td><td>${careerSeasonCell(careerSeasonAggregate.europa)}</td><td>${careerSeasonCell(careerSeasonAggregate.international)}</td><td>${careerSeasonCell(careerSeasonAggregate.world_cup)}</td></tr></tbody></table></div></div>
    <div class="grid cols-2" style="margin-top:14px">
      <div class="card"><h3>Competitions</h3><div class="row-list"><div class="row"><span><strong>All competitions</strong></span><strong>${allApps} apps · ${allGoals} G · ${allAssists} A</strong></div><div class="row"><span>Domestic league</span><strong>${live.apps} apps · ${live.goals} G · ${live.assists} A</strong></div><div class="row"><span>International</span><strong>${live.intl_apps ?? 0} apps · ${live.intl_goals ?? 0} G · ${live.intl_assists ?? 0} A</strong></div><div class="row"><span>Champions League</span><strong>${live.ucl_apps ?? 0} apps · ${live.ucl_goals ?? 0} G · ${live.ucl_assists ?? 0} A</strong></div><div class="row"><span>Europa League</span><strong>${live.el_apps ?? 0} apps · ${live.el_goals ?? 0} G · ${live.el_assists ?? 0} A</strong></div></div></div>
      ${honoursCard}
      <div class="card"><h3>Award history</h3><div class="row-list">${(h.award_history || []).slice().reverse().map((a) => `<div class="row"><span>${a.year} · ${esc(a.award)}${a.competition ? ` · ${esc(a.competition)}` : ''}</span><strong>${a.rank ? `#${a.rank} · ${number(a.points)} pts` : a.goals ? `${a.goals} G` : 'Won'}</strong></div>`).join('') || '<div class="empty">No archived individual awards yet.</div>'}</div></div>
       ${careerCard}
      ${source}
    </div>`;
    if (!options.target) {
      state.playerData = p;
      $('follow-player')?.addEventListener('click', () => toast('Player added to your followed list.'));
      state.refreshPlayerHistory = null;
      bindPlayerMatchHistory(p, playerMatches, profileRuntime, handle, historyPager);
    }
    return p;
  }

  async function renderTransfers() {
    state.page = 'transfers';
    beginAppLoad();
    const data = await api('/api/transfers/log');
    if (Array.isArray(data.events)) {
      const insightData = await api('/api/transfers/insights').catch(() => ({ signals: [] }));
      if (state.page !== 'transfers') return;
      const events = data.events, years = [...new Set(events.map(t => t.year))].sort((a, b) => b - a);
      const opts = values => [...new Set(values)].sort().map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
      $('app').innerHTML = `<div class="page-head"><div><h1>Transfer ledger & inside track</h1><p>Every recorded transaction, not just the biggest headlines. Follow a player through permanent moves, loans and returns.</p></div><span class="pill">${events.length} transactions</span></div><section class="card"><div class="toolbar"><label>Season<select id="deal-year"><option value="">All seasons</option>${years.map(y => `<option>${y}</option>`).join('')}</select></label><label>Move<select id="deal-kind"><option value="">All types</option>${opts(events.map(t => t.kind))}</select></label><label>Team<select id="deal-team"><option value="">All teams</option>${opts(events.flatMap(t => [t.from, t.to]))}</select></label><label>Search player<input id="deal-search" type="search" placeholder="Player name"></label></div><p id="deal-count" role="status"></p><div id="deal-totals" class="small"></div><div class="table-wrap"><table><thead><tr><th>When</th><th>Player</th><th>From → To</th><th>Type</th><th>Fee</th><th>Agent</th><th>Recorded reason</th></tr></thead><tbody id="deal-rows"></tbody></table></div><p class="small">${esc(data.fee_basis)}. A loan return is not another purchase. Unknown fees are shown as unavailable, not zero. Transactions are ordered by their ledger ID within the simulated week; no exact date is invented.</p></section><section class="card" style="margin-top:14px"><h2>Inside track · live simulation signals</h2><p>${esc(insightData.disclaimer || 'No live signal feed is available from this server.')}</p><div class="toolbar"><input id="inside-search" type="search" placeholder="Filter player or club"></div><p id="inside-count"></p><div id="inside-rows"></div></section>`;
      const draw = () => {
        const q = $('deal-search').value.toLowerCase(), team = $('deal-team').value, year = $('deal-year').value, kind = $('deal-kind').value;
        const filtered = events.filter(t => (!year || t.year === Number(year)) && (!kind || t.kind === kind) && (!team || [t.from, t.to].includes(team)) && (!q || t.player.toLowerCase().includes(q)));
        $('deal-count').textContent = `${filtered.length} matching transactions`;
        const totals = FMEditorial.transferSummary(filtered), c = totals.counts;
        $('deal-totals').textContent = `${totals.moves} moves excluding returns: ${c.paid} paid permanent · ${c.free} free permanent · ${c.loan} loans · ${c.exchange} exchange legs · ${c.unknown} unknown fee. ${c.loan_return} loan returns shown separately. Recorded fees: ${number(totals.fees)}m · Agent fees: ${number(totals.agents)}m · Recorded signing bonuses: ${number(totals.signingBonuses)}m${totals.missingBonuses ? ` (${totals.missingBonuses} bonus records unavailable)` : ''} · ${totals.missingFees} transactions without a separate recorded fee. Totals cover all filtered rows, including those beyond the 250-row display limit. Monetary totals use 2026 simulation money; signing bonuses are separate from club fees.`;
        $('deal-rows').innerHTML = filtered.slice(0, 250).map(t => `<tr><td>${t.year} · ${t.week ? `W${t.week}` : 'Summer'}<br><small>#${t.id}</small></td><td><button class="linklike" data-player="wp:${t.player_id}">${esc(t.player)}</button></td><td>${esc(t.from)} → ${esc(t.to)}</td><td>${esc(t.kind.replaceAll('_', ' '))}</td><td>${t.fee_m == null ? 'Unavailable' : `${number(t.fee_m)}m`}</td><td>${t.agent_fee_m == null ? 'Unavailable' : `${number(t.agent_fee_m)}m`}</td><td>${esc(t.reason)}<div class="small">Signing bonus: ${t.signing_bonus_m == null ? 'not retained' : `${number(t.signing_bonus_m)}m`}</div></td></tr>`).join('') || '<tr><td colspan="7">No recorded transactions match.</td></tr>';
        if (filtered.length > 250) $('deal-count').textContent += ' · newest 250 shown; narrow the filters for older entries';
      };
      for (const key of ['year', 'kind', 'team']) $(`deal-${key}`).addEventListener('change', draw);
      $('deal-search').addEventListener('input', draw);
      const drawInside = () => {
        const q = $('inside-search').value.toLowerCase(), signals = (insightData.signals || []).filter(t => `${t.player} ${t.club}`.toLowerCase().includes(q));
        $('inside-count').textContent = `${signals.length} current signals · first 40 shown · filter to find a player`;
        $('inside-rows').innerHTML = signals.slice(0, 40).map(t => `<article class="inside-signal"><h3><button class="linklike" data-player="wp:${t.player_id}">${esc(t.player)}</button> · ${esc(t.club)}</h3><p>${esc(t.evidence)}</p><p class="small">${esc(t.status)} · ${esc(t.source)} · ${t.year}, week ${t.week}. No destination inferred.</p></article>`).join('') || '<p>No current recorded signals.</p>';
      };
      $('inside-search').addEventListener('input', drawInside); draw(); drawInside(); return;
    }
    let entries = [];
    try {
      const data = await api('/api/transfers/log');
      entries = data.log || [];
      state.transferLog = entries;
      state.lastTransferHeadline = entries[0]?.text || state.lastTransferHeadline;
    } catch {}
    const w = state.overview?.world || {};
    const byYear = new Map();
    for (const e of entries) {
      if (!byYear.has(e.year)) byYear.set(e.year, []);
      byYear.get(e.year).push(e.text);
    }
    const years = [...byYear.keys()].sort((a, b) => b - a);
    const body = years.length
      ? years.map((y) => `<div class="card" style="margin-top:14px"><h3>Summer ${y} window</h3><div class="row-list">${byYear.get(y).slice().reverse().map((t) => `<div class="row"><span style="max-width:80%">${esc(t)}</span></div>`).join('')}</div></div>`).join('')
      : `<div class="card" style="margin-top:14px"><h3>Transfer wire</h3><div class="empty">No AI transfer windows recorded yet — complete a season and the summer window's deals will appear here.</div></div>`;
    $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Transfer centre</h1><p class="small" style="margin:4px 0 0">Every AI-vs-AI deal from the world's transfer windows: star moves, breakout clauses, wonderkid climbs and loans.</p></div><span class="pill">Week ${w.week ?? 0} · ${entries.length} deals logged</span></div>${body}`;
  }

  async function renderNewspaper() {
    const request = ++editorialRequest;
    state.page = 'newspaper';
    $('app').innerHTML = '<div class="card"><h1>The Football Chronicle</h1><p id="paper-loading" role="status">Opening the weekly edition…</p></div>';
    try {
      const [runtime, seasonsData] = await Promise.all([api('/api/status'), api('/api/seasons')]);
      const years = (seasonsData.seasons || []).map(s => Number(s.year)).sort((a, b) => b - a);
      // After rollover show the season that actually has news, not empty tables.
      const y = newspaperFilters.year || (runtime.week === 0 && years.some(v => v < runtime.year) ? Math.max(...years.filter(v => v < runtime.year)) : runtime.year);
      const baseKey = editorialKey(runtime, y);
      const matchData = await api(`/api/matches?season=${y}`);
      const matches = (matchData.matches || []).filter(m => Number(m.season) === Number(y));
      const weeks = [...new Set([0, ...matches.map(m => m.week)])].sort((a, b) => a - b);
      const week = newspaperFilters.week != null && weeks.includes(newspaperFilters.week) ? newspaperFilters.week : weeks.at(-1);
      newspaperFilters.week = week;
      const key = `${baseKey}|paper-week:${week}`;
      if (newspaperEditionCache?.key !== key) {
        const [leagueData, transfers, archive, insightData] = await Promise.all([
          api('/api/leagues'), api('/api/transfers/log'),
          Number(y) < runtime.year ? api(`/api/seasons/${y}`) : Promise.resolve(null),
          Number(y) === runtime.year && week === runtime.week ? api('/api/transfers/insights').catch(() => ({ signals: [] })) : Promise.resolve({ signals: [] })
        ]);
        // A live weekly table is reconstructed from this season's match ledger
        // inside buildStories. Fetching the full detail endpoint for every one
        // of 80+ leagues here duplicates large tables/scorer payloads and can
        // overwhelm the browser while the match reports are loading.
        const tables = archive?.leagues || (leagueData.leagues || []).map(l => ({ league_idx: l.id, name: l.name, table: [] }));
        const read = await loadEditorialReports(matches.filter(m => m.week === week), key, request, 'newspaper', p => {
          if (request === editorialRequest && state.page === 'newspaper') $('paper-loading').textContent = `Week ${week}: reading ${p.done} / ${p.total} match reports${p.failed ? ` · ${p.failed} failed requests` : ''}…`;
        }, week);
        const after = await api('/api/status');
        if (editorialKey(after, y) !== baseKey) throw new Error('The world advanced while reading. Refresh this edition.');
        newspaperEditionCache = { key, year: y, years, week, weeks, sample: read.reports.length, missing: read.missing.length,
          stories: editorial.buildStories({ matches, leagues: leagueData.leagues, tables, archive, transfers: transfers.log, transferEvents: transfers.events, insights: insightData.signals, year: y, week, details: read.reports }) };
      }
      if (request !== editorialRequest || state.page !== 'newspaper') return;
      drawNewspaper(newspaperEditionCache);
    } catch (e) {
      if (request === editorialRequest && state.page === 'newspaper') $('app').innerHTML = `<div class="card"><h1>Edition unavailable</h1><p>${esc(e.message)}</p><button id="paper-retry">Retry</button></div>`;
      $('paper-retry')?.addEventListener('click', renderNewspaper);
    }
  }
  function drawNewspaper(edition) {
    const stories = edition.stories;
    const options = (values, selected, label) => `<option value="">${label}</option>` + [...new Set(values)].sort().map(v => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const sections = ['', 'Knockouts', 'Players', 'Late drama', 'Form', 'Title races', 'Trophies', 'Upsets', 'Injuries', 'Transfers', 'Inside track', 'Awards'];
    const wi = edition.weeks.indexOf(edition.week);
    $('app').innerHTML = `<section class="newspaper-edition"><div class="paper-edition-line"><span>THE WEEK IN FOOTBALL</span><span>${editorial.seasonName(edition.year)} · ${edition.week ? `Week ${edition.week}` : 'Summer window'}</span><span>SIMULATED WORLD · WEEKLY EDITION</span></div><div class="paper-masthead"><h1>The Football Chronicle</h1><p>European football & the world game</p></div>
      <div class="paper-week-nav"><button id="paper-prev" ${wi <= 0 ? 'disabled' : ''}>← Previous issue</button><label>Season<select id="paper-year">${edition.years.map(y => `<option value="${y}" ${y === Number(edition.year) ? 'selected' : ''}>${editorial.seasonName(y)}</option>`).join('')}</select></label><label>Weekly issue<select id="paper-week">${edition.weeks.map(w => `<option value="${w}" ${w === edition.week ? 'selected' : ''}>${w ? `Week ${w}` : 'Summer window'}</option>`).join('')}</select></label><button id="paper-next" ${wi >= edition.weeks.length - 1 ? 'disabled' : ''}>Next issue →</button></div>
      <nav class="paper-sections" aria-label="Newspaper sections">${sections.map(c => `<button data-paper-section="${esc(c)}" aria-pressed="${newspaperFilters.category === c}">${esc(c || 'Front page')}</button>`).join('')}</nav>
      <div class="paper-filters"><label>Coverage<select id="paper-region"><option value="">All regions</option>${[['europe', 'Europe'], ['outside', 'Outside Europe'], ['global', 'International football']].map(([value, label]) => `<option value="${value}" ${newspaperFilters.region === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label>Competition<select id="paper-league"></select></label>
      <label>Team / nation<select id="paper-club"></select></label>
      <label>Player<select id="paper-player"></select></label>
      <label>Search<input id="paper-query" type="search" value="${esc(newspaperFilters.query)}" placeholder="Player, club or headline"></label>
      <button id="paper-clear" class="secondary">Reset filters</button><button id="paper-refresh" class="secondary">${edition.missing ? 'Retry missing reports' : 'Refresh issue'}</button></div>
      <div id="paper-active-filters"></div><p id="paper-count" role="status"></p><div id="paper-stories" class="paper-columns"></div>
      <footer class="paper-editor-note">This issue draws on ${edition.sample} match reports from week ${edition.week}.${edition.missing ? ` ${edition.missing} reports unavailable; coverage is incomplete. Retry resumes the missing reports.` : ' All retained reports for this week checked.'} Earlier results supply context, not recycled headlines. A small editorial selection, with space for major news outside Europe. No invented quotes or photographs.</footer></section><dialog id="paper-reader" class="paper-reader"></dialog>`;
    const draw = () => {
      const query = new URLSearchParams(location.search);
      query.set('season', edition.year); query.set('week', edition.week);
      for (const key of ['region', 'league', 'category', 'club', 'player', 'query']) {
        if (newspaperFilters[key]) query.set(key, newspaperFilters[key]); else query.delete(key);
      }
      history.replaceState(null, '', `${location.pathname}?${query}`);
    for (const field of ['league', 'club', 'player']) {
        const available = editorial.filterStories(stories, { ...newspaperFilters, [field]: '' });
        const values = available.flatMap(s => field === 'league' ? [s.league] : field === 'club' ? s.clubs : s.players || []);
        $(`paper-${field}`).innerHTML = options(values, newspaperFilters[field], `All ${field === 'league' ? 'competitions' : field === 'club' ? 'teams' : 'players'}`);
        if (newspaperFilters[field] && !values.includes(newspaperFilters[field])) $(`paper-${field}`).insertAdjacentHTML('beforeend', `<option selected value="${esc(newspaperFilters[field])}">${esc(newspaperFilters[field])} (no matches)</option>`);
      }
      const filtered = editorial.filterStories(stories, newspaperFilters), selected = editorial.selectEdition(filtered, 10);
      const active = ['category', 'region', 'league', 'club', 'player', 'query'].filter(k => newspaperFilters[k]);
      $('paper-active-filters').innerHTML = active.map(k => `<button data-paper-clear="${k}" aria-label="Remove ${k} filter">${esc(newspaperFilters[k])} ×</button>`).join('');
      document.querySelectorAll('[data-paper-section]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.paperSection === newspaperFilters.category)));
      $('paper-count').textContent = `Week ${edition.week} · ${selected.length} selected stories${active.length ? ' in this section' : ''} · ${filtered.length} candidates reviewed`;
      $('paper-stories').innerHTML = selected.map((s, i) => `<article class="paper-article ${i === 0 ? 'paper-lead' : i < 3 ? 'paper-secondary' : 'paper-brief'}" data-story-region="${s.region}"><div class="paper-byline">${esc(s.angle || s.category)} · ${esc(s.league)}</div><h2><button data-paper-story="${esc(s.id)}">${esc(s.headline)}</button></h2>${s.standfirst ? `<p class="paper-standfirst">${esc(s.standfirst)}</p>` : ''}${i === 0 && s.subject ? `<div class="paper-subject">${crest(s.team || s.clubs[0], 48)}<span><strong>${esc(s.subject)}</strong><small>${esc(s.team || s.clubs.join(' · '))}</small></span><span class="paper-issue-stamp">WEEK<br><b>${edition.week}</b></span></div>` : ''}<p>${esc((s.paragraphs || [s.body])[0])}</p>${i === 0 && s.paragraphs?.[1] ? `<p>${esc(s.paragraphs[1])}</p>` : ''}<button class="paper-read" data-paper-story="${esc(s.id)}">Read the story →</button></article>`).join('') || '<div class="empty">No major story in this weekly issue matches these filters. Remove a filter or choose another week.</div>';
    };
    for (const key of ['region', 'league', 'club', 'player']) $(`paper-${key}`).addEventListener('change', e => {
      newspaperFilters[key] = e.target.value;
      if (key === 'region') Object.assign(newspaperFilters, { league: '', club: '', player: '' });
      if (key === 'league') Object.assign(newspaperFilters, { club: '', player: '' });
      if (key === 'club') newspaperFilters.player = '';
      draw();
    });
    $('paper-query').addEventListener('input', e => { newspaperFilters.query = e.target.value; draw(); });
    $('paper-year').addEventListener('change', e => { Object.assign(newspaperFilters, { year: Number(e.target.value), week: null, region: '', league: '', category: '', club: '', player: '', query: '' }); renderNewspaper(); });
    const changeWeek = w => { Object.assign(newspaperFilters, { week: w, region: '', league: '', category: '', club: '', player: '', query: '' }); renderNewspaper(); };
    $('paper-week').addEventListener('change', e => changeWeek(Number(e.target.value)));
    $('paper-prev').addEventListener('click', () => changeWeek(edition.weeks[wi - 1]));
    $('paper-next').addEventListener('click', () => changeWeek(edition.weeks[wi + 1]));
    $('paper-clear').addEventListener('click', () => { Object.assign(newspaperFilters, { region: '', league: '', category: '', club: '', player: '', query: '' }); drawNewspaper(edition); });
    $('paper-refresh').addEventListener('click', () => { newspaperEditionCache = null; renderNewspaper(); });
    document.querySelector('.newspaper-edition').addEventListener('click', event => {
      const section = event.target.closest('[data-paper-section]'), clear = event.target.closest('[data-paper-clear]');
      if (section) { newspaperFilters.category = section.dataset.paperSection; draw(); }
      if (clear) { newspaperFilters[clear.dataset.paperClear] = ''; if (clear.dataset.paperClear === 'query') $('paper-query').value = ''; draw(); }
      const link = event.target.closest('[data-paper-story]');
      if (!link) return;
      const s = stories.find(s => s.id === link.dataset.paperStory), reader = $('paper-reader');
      reader.innerHTML = `<form method="dialog"><button aria-label="Close article">Close ×</button></form><div class="paper-byline">Week ${edition.week} · ${esc(s.category)} · ${esc(s.league)}</div><h2>${esc(s.headline)}</h2>${s.standfirst ? `<p class="paper-standfirst">${esc(s.standfirst)}</p>` : ''}<div class="paper-article-body">${(s.paragraphs || [s.body]).map(p => `<p>${esc(p)}</p>`).join('')}</div>${s.facts?.length ? `<table><caption>The match file</caption><tbody>${s.facts.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''}<p class="paper-source"><a href="${esc(s.href)}">${esc(s.source)} ↗</a>${s.subjectId != null ? ` · <button data-player="wp:${s.subjectId}">Player profile</button>` : ''}</p>`;
      reader.showModal();
    });
    draw();
  }

  function renderCalendar() {
    const w = state.overview?.world || {};
    $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Season calendar</h1><p class="small" style="margin:4px 0 0">${fmtDate(state.clockDays)} · ${w.remaining_rounds ?? 0} domestic rounds remain.</p></div><span class="pill">Week ${w.week ?? 0} / ${w.total_rounds ?? 38}</span></div>
    <div class="grid cols-3">
      <div class="card"><h3>Current spoke</h3><p style="font-size:30px;line-height:1;margin:0 0 8px">Week ${w.week ?? 0}</p><p>${fmtDate(state.clockDays)} · ${w.remaining_rounds ?? 0} domestic rounds remain across the world’s main leagues.</p></div>
      <div class="card"><h3>World Cup</h3><p>Qualification is shaped by the integrated federation pools. India must still earn it over decades.</p></div>
      <div class="card"><h3>Continentals</h3><p>Euros, Copa América, AFCON, Gold Cup and AFC Asian Cup rotate through the calendar.</p></div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Advance the calendar</h2><p>Use Play/Pause with Per day, Per week or Per month, or step manually. Every round updates tables, player motives, fatigue, morale and the news wire.</p><div class="toolbar"><button id="calendar-sim">Step week</button><button id="calendar-sim5" class="secondary">Step 5</button><button id="calendar-play" class="ghost">${state.auto.running ? '⏸ Pause' : '▶ Play'}</button></div></div>`;
    $('calendar-sim')?.addEventListener('click', () => simulate(1));
    $('calendar-sim5')?.addEventListener('click', () => simulate(5));
    $('calendar-play')?.addEventListener('click', () => setPlaying(!state.auto.running));
  }

  async function renderManager() {
    state.page = 'manager';
    if (!state.managerClubs.length) {
      try { const data = await api('/api/manager/clubs'); state.managerClubs = data.clubs || []; } catch { state.managerClubs = []; }
    }
    const teamId = state.managerTeam || 0;
    try { state.manager = await api(`/api/manager/team?team=${teamId}`); } catch { state.manager = null; }
    try { state.scouting = await api('/api/scouting'); } catch { state.scouting = null; }
    try {
      if (!state.nations) state.nations = (await api('/api/nations')).nations || [];
      state.managerNation = state.managerNation || state.nations?.[0]?.name || 'England';
      state.nationTeam = await api(`/api/nations/team?nation=${encodeURIComponent(state.managerNation)}`);
    } catch { state.nationTeam = null; }
    const m = state.manager;
    if (!m || m.error) { $('app').innerHTML = `<div class="empty">Manager mode needs a backend with manager endpoints. ${esc(m?.error || '')}</div>`; return; }
    const t = m.team;
    const options = state.managerClubs.map((c) => `<option value="${c.id}" ${c.id === teamId ? 'selected' : ''}>${esc(c.name)} — ${esc(c.league)}</option>`).join('');
    const squadRows = (m.players || []).map((p) => {
      const mo = p.motives || {};
      const motive = (label, v) => `<div class="motive"><span>${label}</span><span class="attr-bar"><i style="width:${Math.round(Number(v || 0) * 100)}%"></i></span><strong>${Math.round(Number(v || 0) * 100)}</strong></div>`;
      const posSelect = `<select class="pos-select" data-manager-retrain data-player="${p.world_id}" aria-label="Retrain position">${['GK', 'DEF', 'MID', 'FWD'].map((x) => `<option value="${x}" ${x === p.position ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
      const banTag = Number(p.ban_games || 0) > 0 ? ` · <strong style="color:var(--red)">banned ${p.ban_games}</strong>` : '';
      return `<tr><td><strong>${esc(p.name)}</strong><div class="small">${esc(p.nation || '')} · age ${p.age}${banTag}</div></td><td>${posSelect}</td><td class="numeric">${p.ovr} / ${p.pot}</td><td class="numeric">${p.apps} / ${p.goals} / ${p.assists}</td><td class="numeric">${number(p.rating)}</td><td><span class="status-dot ${mo.unhappy ? 'bad' : 'ok'}"></span>${p.morale}<div class="small">${mo.unhappy ? 'unhappy' : 'content'}${mo.requested ? ' · requested out' : ''}</div></td><td class="numeric">${p.fatigue}</td><td style="white-space:normal;min-width:190px">${motive('Ambition', mo.ambition)}${motive('Loyalty', mo.loyalty)}${motive('Greed', mo.greed)}${motive('Pro', mo.professionalism)}</td><td><div class="action-cell"><button data-manager-player-action="boost" data-player="${p.world_id}">Boost</button><button data-manager-player-action="promise" data-player="${p.world_id}">Promise</button><button data-manager-player-action="warn" data-player="${p.world_id}" class="secondary">Warn</button><button data-manager-player-action="train" data-player="${p.world_id}" class="ghost">Train</button></div></td></tr>`;
    }).join('');
    const scoutCards = ((state.scouting && state.scouting.assignments) || []).slice().reverse().map((a) => {
      const list = (a.shortlist || []).map((h) => `<div class="row"><span><button class="linklike" data-player="${h.world_handle ? esc(h.world_handle) : `db:${h.db_id}`}">${esc(h.name)}</button><div class="small">${esc(h.position)} · age ${h.age} · ${esc(h.nation)} · ${esc(h.club)}</div></span><span><span class="badge">POT ${esc(h.potential_band)}</span>${h.world_handle ? `<button class="secondary" data-negotiate-player="${String(h.world_handle).replace('wp:','')}">Negotiate</button>` : '<span class="small">not in active world</span>'}</span></div>`).join('');
      return `<div class="card"><h3>Brief #${a.id} · ${esc(a.brief.position)} · ${esc(a.brief.nation)}${a.brief.max_age ? ` · u${a.brief.max_age}` : ''}</h3><p class="small" style="margin:0 0 8px">${a.matured ? `Report matured (from week ${a.due_week})` : `Scouting… report matures in week ${a.due_week}`}</p><div class="row-list">${a.matured ? (list || '<div class="empty">No prospects matched this brief.</div>') : '<div class="empty">The scout is still travelling.</div>'}</div></div>`;
    }).join('');
    const nationOptions = (state.nations || []).map((n) => `<option value="${esc(n.name)}" ${n.name === state.managerNation ? 'selected' : ''}>${esc(n.name)} · ${n.players} players</option>`).join('');
    const nationalRows = (state.nationTeam?.players || []).map((p) => `<div class="row"><span><button class="linklike" data-player="${esc(handleOf(p))}">${esc(p.name)}</button><div class="small">${esc(p.club)} · OVR ${p.ovr} · age ${p.age}</div></span><select data-national-pos data-player-id="${p.world_id}">${['GK','DEF','MID','FWD'].map((x) => `<option value="${x}" ${x === p.national_position ? 'selected' : ''}>${x}</option>`).join('')}</select></div>`).join('');
    $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Manager mode</h1><p class="small" style="margin:4px 0 0">Pick a club, run the squad: retrain positions, manage men, scout the world, then simulate.</p></div><span class="pill">${esc(t.league)} · Rank ${m.rank ?? '—'}</span></div>
    <div class="card manager-head"><div><h2 style="margin:0 0 6px">${esc(t.name)}</h2><div class="small">${esc(t.nation)} · rep ${t.reputation} · strength ${number(t.strength)} · shape ${m.shape?.def}-${m.shape?.mid}-${m.shape?.fwd}</div><div class="small">Budget ${money(m.finance?.budget ?? 0)} · Cash ${money(m.finance?.cash ?? 0)} · Wealth ${m.finance?.wealth ?? '—'}</div></div><div class="toolbar" style="margin:0"><select id="manager-club" aria-label="Select club">${options}</select></div></div>
    <div class="toolbar">
      <button data-manager-action="team_talk">Team talk</button>
      <button data-manager-action="rest" class="secondary">Rest squad</button>
      <select id="manager-shape" aria-label="Formation shape"><option value="4-4-2">4-4-2</option><option value="4-3-3">4-3-3</option><option value="4-2-3-1">4-2-3-1</option><option value="3-5-2">3-5-2</option><option value="3-4-3">3-4-3</option><option value="5-4-1">5-4-1</option></select><button id="apply-shape" class="ghost">Apply shape</button>
      <button id="manager-sim" class="secondary">Step week</button>
    </div>
    <div class="grid cols-2">
      <div class="card"><h3>Mini table</h3>${leagueTable((m.mini_table || []).map((r, i) => ({ ...r, position: (m.rank ? Math.max(1, m.rank - 3) + i : i + 1) })))}</div>
      <div class="card"><h3>Next fixtures</h3>${(m.next_fixtures || []).map((f) => `<div class="row"><span>${esc(f.home)} vs ${esc(f.away)}</span><span class="pill">Week ${f.week}</span></div>`).join('') || '<div class="empty">No fixtures remain.</div>'}</div>
    </div>
    <div class="card" style="margin-top:14px"><h2>Scouting network</h2><div class="toolbar"><select id="scout-pos"><option value="">Any position</option><option value="GK">GK</option><option value="DEF">DEF</option><option value="MID">MID</option><option value="FWD">FWD</option></select><input id="scout-nation" placeholder="Nation (blank = worldwide)"/><input id="scout-age" type="number" min="15" max="40" placeholder="Max age"/><input id="scout-pot" type="number" min="0" max="99" placeholder="Min potential"/><button id="scout-start">Send scout (2 weeks)</button></div><div class="grid cols-2" style="margin-top:12px">${scoutCards || '<div class="empty">No scouting briefs yet — send one above.</div>'}</div></div>
    <div class="card" style="margin-top:14px"><h2>Transfer market</h2><div class="toolbar"><input id="market-q" placeholder="Search player, nation or club"/><button id="market-search">Search market</button></div><div id="market-results" class="row-list"><div class="empty">Search the live market, then negotiate a transfer, loan or player exchange.</div></div></div>
    <div class="card" style="margin-top:14px"><h2>National-team management</h2><div class="toolbar"><select id="manager-nation">${nationOptions}</select><span class="small">These positions apply only on international duty; club roles stay untouched.</span></div><div class="grid cols-2" style="margin-top:10px">${nationalRows || '<div class="empty">No eligible national squad loaded.</div>'}</div></div>
    <div class="card" style="margin-top:14px"><h2>Squad & motives</h2><div class="squad-table-wrap"><table class="squad-table"><thead><tr><th>Player</th><th>Pos</th><th>OVR/POT</th><th>Apps/G/A</th><th>Rtg</th><th>Morale</th><th>Fatigue</th><th>Motives</th><th>Actions</th></tr></thead><tbody>${squadRows}</tbody></table></div></div>`;
    $('manager-club')?.addEventListener('change', async (e) => { state.managerTeam = Number(e.target.value); localStorage.setItem('fm-manager-team', String(state.managerTeam)); await renderManager(); });
    $('apply-shape')?.addEventListener('click', async () => { const v = $('manager-shape').value.split('-').map(Number); await managerAction('shape', null, { def: v[0], mid: v[1], fwd: v[2] }); });
    $('manager-sim')?.addEventListener('click', () => simulate(1));
    $('scout-start')?.addEventListener('click', async () => {
      try {
        const body = {
          position: $('scout-pos')?.value || '',
          nation: $('scout-nation')?.value || '',
          max_age: Number($('scout-age')?.value || 0),
          min_potential: Number($('scout-pot')?.value || 0),
        };
        const res = await api('/api/scouting/start', { method: 'POST', body });
        if (res.error) { toast(res.error, true); return; }
        toast(`Scout dispatched — report matures in week ${res.due_week}.`);
        await renderManager();
      } catch (e) { toast(e.message, true); }
    });
    document.querySelectorAll('[data-manager-retrain]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        await managerAction('retrain_position', Number(sel.dataset.player), { position: sel.value });
      });
    });
    $('market-search')?.addEventListener('click', loadTransferMarket);
    document.querySelectorAll('[data-negotiate-player]').forEach((b) => b.addEventListener('click', () => negotiatePlayer(Number(b.dataset.negotiatePlayer))));
    $('manager-nation')?.addEventListener('change', async (e) => { state.managerNation = e.target.value; await renderManager(); });
    document.querySelectorAll('[data-national-pos]').forEach((sel) => sel.addEventListener('change', async () => {
      try {
        const res = await api('/api/nations/action', { method: 'POST', body: { nation: state.managerNation, player: Number(sel.dataset.playerId), position: sel.value } });
        if (res.error) { toast(res.error, true); return; }
        toast(`National role changed to ${sel.value}.`);
      } catch (e) { toast(e.message, true); }
    }));
  }

  async function loadTransferMarket() {
    const q = $('market-q')?.value || '';
    const data = await api(`/api/transfers/market?buyer=${state.managerTeam}&q=${encodeURIComponent(q)}`);
    const el = $('market-results');
    if (!el) return;
    el.innerHTML = (data.players || []).map((p) => `<div class="row"><span><strong>${esc(p.name)}</strong><div class="small">${esc(p.position)} · ${p.age} · ${esc(p.nation)} · ${esc(p.club)} · OVR ${p.ovr}/POT ${p.pot}</div></span><span><span class="badge">€${p.asking_m}m · €${p.wage_k}k/wk</span> <button data-market-offer="${p.id}">Negotiate</button> <button class="secondary" data-market-loan="${p.id}">Loan</button></span></div>`).join('') || '<div class="empty">No available players matched.</div>';
    el.querySelectorAll('[data-market-offer]').forEach((b) => b.addEventListener('click', () => negotiatePlayer(Number(b.dataset.marketOffer))));
    el.querySelectorAll('[data-market-loan]').forEach((b) => b.addEventListener('click', () => negotiatePlayer(Number(b.dataset.marketLoan), 'loan')));
  }

  async function negotiatePlayer(player, kind = 'transfer') {
    const fee = Number(prompt(kind === 'loan' ? 'Loan fee (€m):' : 'Opening transfer fee (€m):', kind === 'loan' ? '2' : '40'));
    if (!Number.isFinite(fee)) return;
    let wage = 1, exchange = null;
    if (kind === 'transfer') {
      wage = Number(prompt('Weekly wage offer (€k/wk):', '80'));
      if (!Number.isFinite(wage)) return;
      const ex = prompt('Optional player-exchange world ID (blank for none):', '');
      exchange = ex ? Number(ex) : null;
    }
    const res = await api('/api/transfers/offer', { method: 'POST', body: { buyer: state.managerTeam, player, kind, fee_m: fee, wage_k: wage, exchange } });
    if (res.error) { toast(res.error, true); return; }
    if (res.status === 'countered') {
      const accept = confirm(`${res.message}. Accept the counter?`);
      if (accept) {
        const done = await api('/api/transfers/respond', { method: 'POST', body: { negotiation_id: res.negotiation_id, decision: 'accept' } });
        if (done.error) { toast(done.error, true); return; }
        toast(done.message || 'Transfer completed.');
      } else {
        await api('/api/transfers/respond', { method: 'POST', body: { negotiation_id: res.negotiation_id, decision: 'reject' } });
        toast('Negotiation ended.');
      }
    } else toast(res.message || 'Deal completed.');
    await renderManager();
  }

  async function managerAction(action, playerId, extra = {}) {
    try {
      const res = await api('/api/manager/action', { method: 'POST', body: { team: state.managerTeam, action, player: playerId, ...extra } });
      if (res.error) { toast(res.error, true); return; }
      state.manager = res;
      toast(`${action} applied.`);
      renderManager();
    } catch (e) { toast(e.message, true); }
  }

  function setMode(mode) {
    state.mode = mode;
    localStorage.setItem('fm-mode', mode);
    $('mode-sim')?.classList.toggle('active', mode === 'simulate');
    $('mode-manager')?.classList.toggle('active', mode === 'manager');
    navigate(mode === 'manager' ? '/manager' : '/');
  }

  // ── URL routing: every view is an addressable path ────────────────────
  // / · /matches · /fixtures · /calendar · /leagues · /players · /manager
  // /league/<id> · /ucl · /internationals[/<year>] · /season/<year>
  // /match/<id> · /team/<id> · /player/<wp|db>/<id>
  function playerPath(handle) {
    const h = String(handle || '');
    const m = h.match(/^(wp|world|db):(.+)$/i);
    if (m) return `/player/${m[1].toLowerCase()}/${encodeURIComponent(m[2])}`;
    return `/player/wp/${encodeURIComponent(h)}`;
  }
  function leaguePath(id) {
    if (Number(id) === UCL_ID) return '/ucl';
    if (Number(id) === INTL_ID) return '/internationals';
    return `/league/${id}`;
  }
  function navigate(path) {
    try { history.pushState({ p: path }, '', path); } catch {}
    renderRoute();
  }
  function routeFromUrl() {
    const parts = decodeURIComponent(location.pathname).replace(/\/+$/, '').split('/').filter(Boolean);
    if (!parts.length) return { page: 'home' };
    const [a, b, c] = parts;
    switch (a) {
      case 'matches': case 'fixtures': case 'calendar': case 'leagues':
      case 'players': case 'manager': case 'search': case 'transfers':
      case 'newspaper':
        return { page: a };
      case 'league': return { page: 'league', id: Number(b) || 0 };
      case 'ucl': return { page: 'cup', year: b ? Number(b) : undefined };
      case 'internationals': return { page: 'internationals', year: b ? Number(b) : undefined };
      case 'season': return { page: 'season', year: Number(b) || 0 };
      case 'match': return { page: 'match', id: Number(b) || 0 };
      case 'team': return { page: 'team', id: Number(b) || 0 };
      case 'player': return { page: 'player', handle: `${b}:${c}` };
      case 'awards': return b === 'ballon' ? { page: 'ballon', year: c ? Number(c) : undefined } : { page: 'home' };
      default: return { page: 'home' };
    }
  }
  function renderRoute() {
    const r = routeFromUrl();
    state.page = r.page;
    if (r.page === 'league') state.leagueIndex = r.id;
    if (r.page === 'match') state.matchId = r.id;
    if (r.page === 'team') state.teamIndex = r.id;
    if (r.page === 'player') state.playerHandle = r.handle;
    if (r.page === 'season') state.seasonReview = r.year;
    document.querySelectorAll('[data-page]').forEach((btn) => btn.classList.toggle('active', btn.dataset.page === r.page));
    let pending;
    switch (r.page) {
      case 'home': pending = renderHome(); break;
      case 'leagues': pending = renderLeagues(); break;
      case 'league': pending = renderLeagueDetail(r.id); break;
      case 'cup': pending = renderCupDetail(r.year); break;
      case 'internationals': pending = renderInternationals(r.year); break;
      case 'season': pending = renderSeasonReview(r.year); break;
      case 'fixtures': pending = renderFixtures(); break;
      case 'matches': pending = renderMatches(); break;
      case 'match': pending = renderMatch(r.id); break;
      case 'team': pending = renderTeam(r.id); break;
      case 'search': pending = renderSearchResults(); break;
      case 'players': pending = renderPlayers(); break;
      case 'transfers': pending = renderTransfers(); break;
      case 'newspaper': pending = renderNewspaper(); break;
      case 'player': pending = renderPlayer(r.handle); break;
      case 'ballon': pending = renderBallon(r.year); break;
      case 'calendar': pending = renderCalendar(); break;
      case 'manager': pending = renderManager(); break;
      default: pending = renderHome();
    }
    Promise.resolve(pending).catch((error) => toast(error.message || 'Page update failed', true)).finally(finishAppLoad);
  }

  async function refreshPlayerPage() {
    const handle = state.playerHandle;
    const refreshHistory = state.refreshPlayerHistory;
    // Reuse the renderer off-screen, but patch only changed data panels. The
    // history panel and follow/back controls must retain their DOM and bindings.
    const target = document.createElement('div');
    const historySnapshot = refreshHistory ? await refreshHistory() : undefined;
    if (state.page !== 'player' || state.playerHandle !== handle) return;
    const p = await renderPlayer(handle, { target, skipHistory: true, historySnapshot });
    if (!p || state.page !== 'player' || state.playerHandle !== handle) return;
    const app = $('app');
    const patch = (current, updated) => {
      if (!current || !updated || current.innerHTML === updated.innerHTML) return;
      const scroll = [...current.querySelectorAll('.table-wrap')].map(el => [el.scrollTop, el.scrollLeft]);
      current.innerHTML = updated.innerHTML;
      current.querySelectorAll('.table-wrap').forEach((el, i) => {
        if (scroll[i]) [el.scrollTop, el.scrollLeft] = scroll[i];
      });
    };
    const panels = root => new Map([...root.querySelectorAll('.card')]
      .map(card => [card.querySelector(':scope > h3')?.textContent, card])
      .filter(([heading]) => heading));
    const currentPanels = panels(app);
    for (const [heading, updated] of panels(target)) {
      patch(currentPanels.get(heading), updated);
    }
    patch(app.querySelector('.player-hero'), target.querySelector('.player-hero'));
    patch(app.querySelector('.page-head .pill'), target.querySelector('.page-head .pill'));
    state.playerData = p;
  }

  async function refreshVisiblePage() {
    try {
      switch (state.page) {
        case 'home':
          await refreshHomeResults();
          break;
        case 'league':
          await renderLeagueDetail(state.leagueIndex, true);
          break;
        case 'cup':
          await renderCupDetail(state.uclYear, true);
          break;
        case 'internationals':
          await renderInternationals(state.intlSeason, true);
          break;
        case 'player':
          await refreshPlayerPage();
          break;
        case 'match':
          // A match report is an immutable historical record. Advancing the
          // world must not replace the selected match with a different one.
          break;
        case 'matches': {
          const week = $('match-week');
          // The match page's default blank value means “all weeks.” After an
          // advance, move it to the new live week rather than refetching and
          // rebuilding the entire season's match ledger on every tick.
          if (week) {
            const currentWeek = Number(state.overview?.world?.week || 0);
            const lastOption = Math.max(0, ...Array.from(week.options, option => Number(option.value) || 0));
            for (let value = lastOption + 1; value <= currentWeek; value++) {
              const option = document.createElement('option');
              option.value = String(value);
              option.textContent = `Week ${value}`;
              week.appendChild(option);
            }
            week.value = currentWeek ? String(currentWeek) : '';
          }
          await loadMatches();
          break;
        }
        default:
          // Pages without a focused live updater are reloaded only after the
          // new snapshot has arrived; beginAppLoad preserves their current DOM
          // while their API reads are pending.
          renderRoute();
          break;
      }
    } catch (error) {
      toast(`Live view update failed: ${error.message}`, true);
    } finally {
      finishAppLoad();
    }
  }
  window.addEventListener('popstate', renderRoute);

  function refreshAll(options = {}) {
    const key = options.renderPage === false ? 'quiet' : 'render';
    if (refreshPromises.has(key)) return refreshPromises.get(key);
    const pending = refreshAllSnapshot(options);
    const tracked = pending.finally(() => {
      if (refreshPromises.get(key) === tracked) refreshPromises.delete(key);
    });
    refreshPromises.set(key, tracked);
    return tracked;
  }

  async function refreshAllSnapshot({ renderPage = true } = {}) {
    const request = ++refreshRequest;
    const [overview, leagues, fixtures, runtime] = await Promise.all([
      api('/api/overview'), api('/api/leagues'), api('/api/fixtures'), api('/api/status')
    ]);
    if (!overview?.world || !Array.isArray(leagues?.leagues) || !Array.isArray(fixtures?.fixtures)
        || !Number.isFinite(Number(runtime?.year))) {
      throw new Error('API returned an incomplete world snapshot');
    }
    if (request !== refreshRequest) return false;
    state.overview = overview;
    state.leagues = leagues.leagues || [];
    state.fixtures = fixtures;
    const w = overview.world || {};
    state.homeWeek = w.week || 0;
    state.homeMatches = [];
    state.homeMatchesWeek = -1;
    updateClock();
    const build = runtime.engine_build ? `Engine ${runtime.engine_build}` : 'Legacy engine (build ID unavailable)';
    setStatus(`Simulated results · ${build} · API ${API}`, Boolean(runtime.engine_build));
    $('api-status')?.setAttribute('title', `Player profiles come from the source database. Match results are simulated, not a FotMob live feed. World seed: ${runtime.seed ?? 'unknown'}`);
    appendNews(w);
    renderRails();
    // Season review dropdown: completed seasons from the archive + the live one.
    try {
      const seasons = await api('/api/seasons');
      const sel = $('season-select');
      if (sel) {
        sel.innerHTML = '<option value="">Season review…</option>' + (seasons.seasons || []).slice().reverse().map((s) => `<option value="${s.year}">${esc(s.season || String(s.year))}${s.ucl_winner ? ` · UCL ${esc(s.ucl_winner)}` : ''}${s.international?.winner ? ` · ${esc(s.international.kind)} ${esc(s.international.winner)}` : ''}${s.current ? ' (in play)' : ''}</option>`).join('');
      }
    } catch {}
    if (renderPage) renderRoute();
    else await refreshVisiblePage();
    return true;
  }

  async function simulate(weeks = 1, token) {
    if (state.auto.inFlight) return;
    state.auto.inFlight = true;
    const sw = $('simulate-week');
    if (sw) sw.disabled = true;
    const runToken = token ?? state.auto.token;
    state.auto.abort = new AbortController();
    try {
      const res = await api('/api/simulate/week', { method: 'POST', body: { weeks }, timeout: 300000, signal: state.auto.abort.signal });
      toast(`Simulated ${res.matches_played} matches — now week ${res.week}.`);
      await refreshAll({ renderPage: false });
      if (runToken !== state.auto.token) return;
    } catch (e) {
      if (e?.name === 'AbortError' || runToken !== state.auto.token) return;
      toast(e.message, true);
    } finally {
      state.auto.inFlight = false;
      state.auto.abort = null;
      if (sw) sw.disabled = false;
    }
  }
  function setPlaying(running) {
    if (!running) {
      state.auto.token += 1;
      // The request may already be inside the Rust backend's mutex. Aborting
      // only the browser side leaves the backend advanced while the page keeps
      // stale counters, which looks like a reset. Let the accepted request
      // finish; inFlight prevents a second write meanwhile.
    }
    state.auto.running = running;
    const pp = $('play-pause');
    if (pp) { pp.textContent = running ? '⏸ Pause' : '▶ Play'; pp.setAttribute('aria-pressed', String(running)); }
    if (state.auto.timer) { clearInterval(state.auto.timer); state.auto.timer = null; }
    if (!running) return;
    const token = ++state.auto.token;
    state.auto.timer = setInterval(() => {
      if (!state.auto.running || token !== state.auto.token || state.auto.inFlight) return;
      const speed = state.auto.speed || 'week';
      const w = state.overview?.world || {};
      // A season can have cup/international calendar slots after the last
      // domestic round. Never stop Play merely because league rounds hit 0;
      // the backend decides whether this tick is UCL, an international
      // window, the World Cup, or the next season.
      if (speed === 'day') {
        state.auto.dayOffset += 1;
        if (state.auto.dayOffset % 7 === 0) { state.clockDays = (w.week + 1) * 7; simulate(1, token); }
        else { state.clockDays += 1; updateClock(); }
      } else if (speed === 'month') {
        const before = seasonDate(state.clockDays);
        let weeks = 1;
        while (weeks < 5 && seasonDate(state.clockDays + weeks * 7).getMonth() === before.getMonth()) weeks += 1;
        simulate(weeks, token);
      } else simulate(1, token);
    }, 850);
  }

  async function resetWorld() {
    if (!confirm('Reset to a fresh 2026 world? Unsaved weekly progress will be replaced.')) return;
    try {
      setPlaying(false);
      await api('/api/world/reset', { method: 'POST', body: { seed: Date.now() }, timeout: 300000 });
      state.clockDays = 0; state.auto.dayOffset = 0; state.lastNewsWeek = -1; state.news = []; state.newsIndex = 0; renderNewsRail();
      toast('Fresh world built.');
      await refreshAll();
    } catch (e) { toast(e.message, true); }
  }

  document.addEventListener('click', async (e) => {
    const histBack = e.target.closest('[data-history-back]');
    if (histBack) {
      if (window.history.length > 1) history.back();
      else navigate('/matches');
      return;
    }
    const teamBtn = e.target.closest('[data-team]');
    if (teamBtn) { navigate(`/team/${Number(teamBtn.dataset.team)}`); return; }
    const pageBtn = e.target.closest('[data-page]');
    if (pageBtn) { navigate(`/${pageBtn.dataset.page}`); return; }
    const league = e.target.closest('[data-league]');
    if (league) { navigate(leaguePath(Number(league.dataset.league))); return; }
    const match = e.target.closest('[data-match]');
    if (match) {
      if (match.tagName === 'A' && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return;
      e.preventDefault(); state.matchTab = 'facts'; state.matchLeagueData = null;
      const playerQuery = match.dataset.matchPlayer != null ? `?player=${encodeURIComponent(match.dataset.matchPlayer)}` : '';
      navigate(`/match/${Number(match.dataset.match)}${playerQuery}`); return;
    }
    // Manager controls carry a player id too; consume them before generic
    // player-profile links so Boost/Promise/Warn and position selects do not
    // navigate away to the player dossier.
    const mact = e.target.closest('[data-manager-action]');
    if (mact) { managerAction(mact.dataset.managerAction, null); return; }
    const mpact = e.target.closest('[data-manager-player-action]');
    if (mpact) { managerAction(mpact.dataset.managerPlayerAction, Number(mpact.dataset.player)); return; }
    if (e.target.closest('[data-manager-retrain]')) return;
    const player = e.target.closest('[data-player]');
    if (player) { navigate(playerPath(player.dataset.player)); return; }
    const mtab = e.target.closest('[data-match-tab]');
    if (mtab) { state.matchTab = mtab.dataset.matchTab; renderMatch(state.matchId); return; }
    const ltab = e.target.closest('[data-league-tab]');
    if (ltab) { state.leagueTab = ltab.dataset.leagueTab; renderLeagueDetail(state.leagueIndex); return; }
    const ctab = e.target.closest('[data-cup-tab]');
    if (ctab) { state.cupTab = ctab.dataset.cupTab; renderCupDetail(state.uclYear); return; }
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.id === 'mode-sim') setMode('simulate');
    if (btn.id === 'mode-manager') setMode('manager');
    if (btn.id === 'play-pause') setPlaying(!state.auto.running);
    if (btn.id === 'simulate-week') simulate(1);
    if (btn.id === 'simulate-five') simulate(5);
    if (btn.id === 'reset-world') resetWorld();
    if (btn.id === 'all-leagues') navigate('/leagues');
    if (btn.id === 'refresh') { try { await refreshAll(); if (state.page === 'players') await loadPlayers(); toast('Dashboard refreshed.'); } catch (err) { toast(err.message, true); } }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'auto-speed') state.auto.speed = e.target.value;
    if (e.target.id === 'player-sort') loadPlayers();
    if (e.target.id === 'player-scope') loadPlayers();
    if (e.target.id === 'season-select' && e.target.value) {
      const y = Number(e.target.value);
      e.target.value = '';
      navigate(`/season/${y}`);
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('global-search')?.focus(); }
    if (e.key === 'Enter' && e.target.id === 'global-search') { state.playerQuery = e.target.value; setMode('simulate'); navigate('/players'); loadPlayers(); }
    if (e.key === 'Enter' && e.target.id === 'player-q') loadPlayers();
  });
  $('save-api')?.addEventListener('click', () => {
    const v = $('api-base').value.trim().replace(/\/$/, '');
    if (v) { API = v; localStorage.setItem('fm-web-api-base', v); toast(`API endpoint set to ${v}`); refreshAll().catch((e) => toast(e.message, true)); }
  });

  $('api-base').value = API;
  $('mode-sim')?.classList.toggle('active', state.mode !== 'manager');
  $('mode-manager')?.classList.toggle('active', state.mode === 'manager');
  updateClock();
  renderNewsRail();
  renderRoute();
  api('/api/health').then(async () => {
    await refreshAll();
    // Only the player laboratory needs its own fetch; booting straight into
    // it made the app open on Players while the Home tab stayed highlighted.
    if (state.page === 'players') await loadPlayers();
  }).catch((e) => {
    setStatus(`Could not connect — ${e.message}`, false);
    // An intermittent poll/refresh failure must never replace a rendered
    // world with the startup error panel. Show that panel only before the
    // first successful world snapshot exists.
    if (!state.overview) $('app').innerHTML = `<div class="alert"><strong>Simulation API is unreachable.</strong><p>The frontend is loaded, but the Rust backend did not answer at <code>${esc(API)}</code>. Start it with <code>cargo run --release -- serve</code>, check that the tunnel/process is still running, or enter a different endpoint in the left rail.</p><p><a href="${esc(API)}" target="_blank" rel="noreferrer">Open backend dashboard</a> · <a href="/api/health" target="_blank" rel="noreferrer">Health check</a></p><p>${esc(e.message)}</p></div>`;
  });
})();
