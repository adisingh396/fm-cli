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
    transferLog: [], lastTransferHeadline: '',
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
    el.textContent = message;
    el.className = error ? 'error show' : 'show';
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.className = '', 3400);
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
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    if (!res.ok) throw new Error(json.error || json.raw || `HTTP ${res.status}`);
    return json;
  }

  function seasonDate(days) { const y = Number(state.overview?.world?.year || 2026); const d = new Date(y, 7, 1); d.setDate(d.getDate() + (days || 0)); return d; }
  function fmtDate(days) { return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(seasonDate(days)); }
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
    const week = w?.week ?? 0;
    if (week === state.lastNewsWeek) return;
    state.lastNewsWeek = week;
    if (week === 0) { addNews(`The ${state.overview?.world?.year ?? 2026} season is ready: leagues loaded and the Champions League drawn. Press Play or Step week.`); return; }
    const top = state.overview?.top_scorers?.[0];
    if (top) {
      const followed = (state.followedPlayers || []).includes(top.handle || top.id);
      addNews(`${followed ? 'Followed player ' : ''}${top.name} leads the golden race in ${top.league || 'the world'} with ${top.goals} goals.`);
    }
    (state.overview?.recent_matches || []).slice(0, 4).forEach((m) => addNews(`${m.home} ${m.home_goals}–${m.away_goals} ${m.away} · ${m.league}`));
    try {
      const recent = (state.overview?.recent_matches || []).filter((m) => (m.home_goals || 0) + (m.away_goals || 0) >= 3).slice(0, 8);
      for (const m of recent) {
        try {
          const d = await api(`/api/match/${m.id}`);
          const scorers = new Map();
          for (const e of d.events || []) if (e.type === 'goal') scorers.set(e.player, (scorers.get(e.player) || 0) + 1);
          for (const [name, goals] of scorers) {
            if (goals >= 3) addNews(`Hat-trick: ${name} scored ${goals} for ${m.home} vs ${m.away}.`);
            else if (goals === 2) addNews(`Brace: ${name} scored twice for ${m.home} vs ${m.away}.`);
          }
        } catch {}
      }
    } catch {}
    (state.leagues || []).slice(0, 3).forEach((l) => { if (l.leader && l.leader !== '—') addNews(`${l.name}: ${l.leader} lead the table.`); });
    // World transfer wire: any AI-vs-AI window lines that arrived since the
    // last tick become headlines (newest first; addNews dedupes by text).
    try {
      const data = await api('/api/transfers/log');
      const entries = data.log || [];
      if (entries.length && entries[0].text !== state.lastTransferHeadline) {
        state.lastTransferHeadline = entries[0].text;
        const fresh = entries.slice(0, 8);
        for (const e of fresh) addNews(`Transfer window ${e.year}: ${e.text}`);
      }
    } catch {}
  // The club paper is the source of record, so the wire echoes its lead
    // rather than inventing a parallel set of headlines.
    try {
      const paper = await api(`/api/newspaper?team=${state.managerTeam || 0}`);
      if (paper && !paper.error && paper.desks && paper.desks.length) {
        const lead = (paper.desks[0].stories || [])[0];
        if (lead && lead.headline) {
          const mood = (paper.mood || '').toLowerCase();
          addNews(`${paper.masthead}: ${lead.headline}${mood ? ` - ${mood}` : ''}`);
        }
      }
    } catch {}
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
    let html = `<div class="page-head">
      <div><span class="pill">${week ? 'Latest results' : 'Upcoming fixtures'}</span><h1 style="margin:10px 0 4px">${esc(fmtDate(week * 7))}</h1><p class="small" style="margin:0">${week ? `Round ${week} across all leagues.` : 'Round 1 is scheduled. Press Play or Step week.'}</p></div>
      <div class="date-nav"><button id="date-prev" aria-label="Previous week">‹</button><strong>${esc(fmtDate(week * 7))}</strong><button id="date-next" aria-label="Next week">›</button></div>
    </div>`;
    if (week === 0) {
      const fixtures = state.fixtures?.fixtures || [];
      const groups = groupedMatches(fixtures.map((f, i) => ({ ...f, id: `f${i}`, home_goals: null, away_goals: null })));
      for (const [, g] of groups.slice(0, 12)) {
        html += `<div class="league-group"><button class="league-group-head" data-league="${g.items[0].league_idx}"><span class="league-dot" style="background:hsl(${hue(g.name)} 55% 68%)">${esc(initials(g.name))}</span><strong>${esc(g.name)}</strong><span class="chev">›</span></button>${g.items.map(fixtureRow).join('')}</div>`;
      }
      if (!fixtures.length) html += `<div class="empty">No fixtures left this season.</div>`;
    } else {
      if (!state.homeMatches.length || state.homeMatchesWeek !== week) {
        try { const data = await api(`/api/matches?week=${week}`); state.homeMatches = data.matches || []; state.homeMatchesWeek = week; } catch { state.homeMatches = state.overview?.recent_matches || []; }
      }
      const groups = groupedMatches(state.homeMatches);
      for (const [, g] of groups) {
        html += `<div class="league-group"><button class="league-group-head" data-league="${g.items[0].league_idx}"><span class="league-dot" style="background:hsl(${hue(g.name)} 55% 68%)">${esc(initials(g.name))}</span><strong>${esc(g.name)}</strong><span class="chev">›</span></button>${g.items.map(matchRow).join('')}</div>`;
      }
      if (!state.homeMatches.length) html += `<div class="empty">No matches recorded for this week yet.</div>`;
    }
    $('app').innerHTML = html;
    $('date-prev')?.addEventListener('click', () => { state.homeWeek = Math.max(0, (state.homeWeek || w.week || 0) - 1); renderHome(); });
    $('date-next')?.addEventListener('click', () => { state.homeWeek = Math.min(w.total_rounds ?? 38, (state.homeWeek || w.week || 0) + 1); renderHome(); });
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
    const pens = t.leg2 && t.agg_home === t.agg_away && t.winner ? ' (on penalties)' : '';
    const big = t.agg_home != null ? `${t.agg_home} – ${t.agg_away}` : '—';
    const detail = t.leg1
      ? `${t.leg2 ? `1st leg ${t.leg1.home_goals}–${t.leg1.away_goals} · 2nd leg ${t.leg2.home_goals}–${t.leg2.away_goals}` : `Single leg`}${t.winner ? ` · <strong>${esc(t.winner)}</strong> advance${pens}` : ''}`
      : '';
    return `<div class="row" style="flex-wrap:wrap;justify-content:space-between">${detail ? `<div class="small" style="flex-basis:100%;text-align:center">${detail}</div>` : ''}<span><button class="linklike" data-team="${t.home_id}">${esc(t.home)}</button></span><strong class="numeric" style="font-size:18px">${big}</strong><span style="text-align:right"><button class="linklike" data-team="${t.away_id}">${esc(t.away)}</button></span></div>`;
  }

  async function renderCupDetail(season) {
    state.page = 'cup';
    state.uclYear = season || state.uclYear || state.overview?.world?.year;
    $('app').innerHTML = SPINNER;
    const seasons = await api('/api/seasons').catch(() => ({ seasons: [] }));
    const year = state.uclYear;
    const data = await api(`/api/league/${UCL_ID}${year ? `?season=${year}` : ''}`);
    state.cupData = data;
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
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">UEFA · Europe</div><h1 style="margin:8px 0 4px">UEFA Champions League</h1><p class="small" style="margin:0">${wlabel} · season ${year}</p></div><select id="ucl-season">${opts}</select></div>
    <div class="tabs">${tabs.map(([id, label]) => `<button data-cup-tab="${id}" class="${state.cupTab === id ? 'active' : ''}">${label}</button>`).join('')}</div>${body}`;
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
  async function renderInternationals(season) {
    state.page = 'internationals';
    state.intlSeason = season ?? state.intlSeason;
    $('app').innerHTML = SPINNER;
    const year = state.intlSeason ?? state.overview?.world?.year;
    const data = await api(`/api/league/${INTL_ID}${year ? `?season=${year}` : ''}`);
    state.intlData = data;
    let seasons = [{ y: state.overview?.world?.year, label: `${state.overview?.world?.year} (live)` }];
    seasons = seasons.concat((data.history || []).map((h) => ({ y: Number(h.year), label: `${h.year} ${h.kind || ''} — ${h.winner || ''}` })).reverse());
    const opts = seasons.filter((s, i, a) => a.findIndex((x) => x.y === s.y) === i).map((s) => `<option value="${s.y}" ${s.y === data.year ? 'selected' : ''}>${esc(s.label)}</option>`).join('');
    const groups = (data.groups || []).map((g) => `<div class="card cup-group-card"><h4 style="margin:0 0 8px">${esc(g.name)}</h4><div class="table-wrap cup-group-table"><table><thead><tr><th>#</th><th>Nation</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>${(g.teams || []).map((r, i) => `<tr class="${i < 2 ? 'advancing' : (i === 2 ? 'playoff' : '')}"><td class="numeric">${i + 1}</td><td><strong>${esc(r.name)}</strong></td><td class="numeric">${r.played}</td><td class="numeric">${r.won}</td><td class="numeric">${r.drawn}</td><td class="numeric">${r.lost}</td><td class="numeric">${r.gd > 0 ? '+' : ''}${r.gd}</td><td class="numeric"><strong>${r.pts}</strong></td></tr>`).join('')}</tbody></table></div></div>`).join('');
    const stages = (data.stages || []).filter((st) => !st.name.endsWith('Group Stage')).map((st) => `<div class="card"><h3>${esc(st.name)}</h3><div class="row-list">${(st.matches || []).map(matchRow).join('') || '<div class="empty">Nothing played yet.</div>'}</div></div>`).join('');
    const scorers = (data.top_scorers || []).map((p) => `<div class="row"><span><button class="linklike" data-player="wp:${p.id}">${esc(p.name)}</button><div class="small">${esc(p.nation)} · ${esc(p.club)}</div></span><span class="badge">${p.apps} apps · ${p.goals} G · ${p.assists} A</span></div>`).join('');
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">International football</div><h1 style="margin:8px 0 4px">${esc(data.kind || 'Internationals')} ${data.year}</h1><p class="small" style="margin:0">${data.winner ? `Champions: <strong>${esc(data.winner)}</strong>` : data.archived ? 'Tournament outcome unrecorded' : 'Tournament played after the club season ends'}</p></div><div class="toolbar"><select id="intl-season">${opts}</select></div></div>
    <div class="grid cols-2">
      <div class="card"><h3>Leading scorers · tournament only</h3><div class="row-list">${scorers || '<div class="empty">No internationals played yet.</div>'}</div></div>
      <div class="card"><h3>Past tournaments</h3><div class="row-list">${(data.history || []).slice().reverse().map((h) => `<button class="row" style="width:100%;text-align:left" data-intl-year="${h.year}"><span><strong>${esc(h.kind || '')} ${h.year}</strong><span class="small">Open full field, knockout and statistics</span></span><span class="badge">${esc(h.winner || '—')}</span></button>`).join('') || '<div class="empty">No completed tournaments yet.</div>'}</div></div>
    </div>
    ${groups ? `<div class="card" style="margin-bottom:14px"><h3>Tournament field — group stage</h3><div class="grid cols-3" style="gap:10px">${groups}</div></div>` : ''}
    ${stages || '<div class="empty">No international fixtures recorded for this season yet.</div>'}`;
    $('intl-season')?.addEventListener('change', (e) => navigate(`/internationals/${Number(e.target.value)}`));
    document.querySelectorAll('[data-intl-year]').forEach((b) => b.addEventListener('click', () => navigate(`/internationals/${Number(b.dataset.intlYear)}`)));
  }

  // Season review: champions, cups and the international tournament of a
  // completed season, served from the rollover archive.
  async function renderSeasonReview(year) {
    state.page = 'season';
    state.seasonReview = year;
    $('app').innerHTML = SPINNER;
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

  async function renderLeagueDetail(index = state.leagueIndex) {    if (index === UCL_ID) return renderCupDetail();
    if (index === INTL_ID) return renderInternationals();
    state.leagueIndex = index;
    state.page = 'league';
    $('app').innerHTML = SPINNER;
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
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">${esc(data.confederation || '')} · ${esc(data.league || '')}</div><h1 style="margin:8px 0 4px">${esc(data.league || 'League')}</h1><p class="small" style="margin:0">${data.week || 0} weeks played · ${esc(fmtDate((data.week || 0) * 7))}</p></div><div style="display:flex;gap:8px"><button id="follow-league">Follow</button><button id="sync-calendar" class="secondary">Sync to calendar</button></div></div>
    <div class="tabs">${tabs.map(([id, label]) => `<button data-league-tab="${id}" class="${state.leagueTab === id ? 'active' : ''}">${label}</button>`).join('')}</div>${body}`;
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
  function eventRows(m) {
    const rows = (m.events || []).map((e) => {
      let icon = '';
      let detail = `${esc(e.type)} · ${e.side === 'home' ? esc(m.match.home) : esc(m.match.away)}`;
      if (e.type === 'goal' || e.type === 'set piece' || e.type === 'penalty') icon = '⚽';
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
    const yFor = { GK: 86, DEF: 64, MID: 42, FWD: 20 };
    const byPos = new Map();
    for (const s of stats) { if (!byPos.has(s.position)) byPos.set(s.position, []); byPos.get(s.position).push(s); }
    return `<div class="pitch"><span class="circle"></span>${Object.entries(yFor).map(([pos, y]) => {
      const players = (byPos.get(pos) || []).sort((a, b) => a.rating - b.rating);
      const n = players.length;
      return players.map((s, i) => {
        const x = n <= 1 ? 50 : 16 + (i / (n - 1)) * 68;
        const icons = `${s.goals ? `<span class="icon goal" title="${s.goals} goal(s)">⚽${s.goals > 1 ? `×${s.goals}` : ''}</span>` : ''}${s.assists ? `<span class="icon assist" title="${s.assists} assist(s)">A${s.assists > 1 ? `×${s.assists}` : ''}</span>` : ''}${s.sent_off ? '<span class="icon red" title="Sent off">■</span>' : s.yellows ? `<span class="icon yellow" title="${s.yellows} yellow(s)">▮</span>` : ''}`;
        const limited = s.minutes < 90 ? `<div class="small sub-label">↔ ${s.minutes}'</div>` : '';
        return `<div class="pnode ${s.minutes < 90 ? 'limited' : ''}" style="left:${x}%;top:${y}%"><span class="rating" style="background:${s.rating >= 7.5 ? '#0d5c35' : s.rating >= 6.5 ? '#5a481b' : '#5c2525'}">${number(s.rating)}</span><span class="ball">${esc(initials(s.name))}</span>${icons}<span class="name">${esc(s.name)}</span>${limited}</div>`;
      }).join('');
    }).join('')}</div>`;
  }

  async function renderMatch(id = state.matchId) {
    state.matchId = id;
    state.page = 'match';
    $('app').innerHTML = SPINNER;
    const m = await api(`/api/match/${id}`);
    state.matchData = m;
    const mm = m.match;
    // Set-piece and penalty goals are goals too. The old filter only counted
    // EventKind::Goal, so a 3-1 could display a single scorer.
    const scorers = (side) => (m.events || [])
      .filter((x) => x.side === side && ['goal', 'set piece', 'penalty'].includes(x.type))
      .map((x) => `${x.player} ${x.minute}'${x.type === 'penalty' ? ' (pen)' : ''}`)
      .join('<br>');
    const tabs = [['facts','Facts'],['events','Events'],['lineup','Lineup'],['stats','Stats'],['table','Table']];
    let body = '';
    if (state.matchTab === 'facts') {
      body = `<div class="grid cols-2">
        <div class="card"><h3>Match facts</h3><div class="row-list">
          <div class="row"><span>Date</span><strong>${esc(fmtDate((mm.week || 1) * 7))}</strong></div>
          <div class="row"><span>Round</span><strong>${mm.round}</strong></div>
          <div class="row"><span>Expected goals</span><strong>${number(mm.xg?.[0])} – ${number(mm.xg?.[1])}</strong></div>
          <div class="row"><span>Shots</span><strong>${mm.shots?.join(' – ')}</strong></div>
          <div class="row"><span>Possession</span><strong>${mm.possession}% home</strong></div>
          <div class="row"><span>Corners</span><strong>${mm.corners?.join(' – ')}</strong></div>
        </div></div>
        <div class="card"><h3>Top stats</h3><div class="stat-bars">${statBar('Ball possession', mm.possession, 100 - mm.possession)}${statBar('Expected goals (xG)', mm.xg?.[0], mm.xg?.[1])}${statBar('Total shots', mm.shots?.[0], mm.shots?.[1])}${statBar('Corners', mm.corners?.[0], mm.corners?.[1])}</div></div>
      </div>`;
    } else if (state.matchTab === 'events') body = `<div class="card"><h2>Events</h2><div class="events">${eventRows(m)}</div></div>`;
    else if (state.matchTab === 'lineup') {
      const subs = (list) => (list || []).map((s) => `<div class="row"><span>${esc(s.name)}<div class="small">on ${s.on_minute ?? '?'}' · replaced ${esc(s.replaced || '—')}</div></span><span class="small">${s.minutes}' played · rating ${number(s.rating)}${s.goals ? ` · ${s.goals} goal(s)` : ''}${s.assists ? ` · ${s.assists} assist(s)` : ''}</span></div>`).join('') || '<div class="empty">No substitutions used.</div>';
      body = `<div class="grid cols-2"><div class="card"><h3>${esc(mm.home)}</h3>${pitchSide(m.home_lineup || [], true)}</div><div class="card"><h3>${esc(mm.away)}</h3>${pitchSide(m.away_lineup || [], false)}</div></div>
      <div class="grid cols-2" style="margin-top:14px"><div class="card"><h3>${esc(mm.home)} substitutions</h3>${subs(m.home_subs)}</div><div class="card"><h3>${esc(mm.away)} substitutions</h3>${subs(m.away_subs)}</div></div>`;
    }
    else if (state.matchTab === 'stats') {
      const rows = (stats) => (stats || []).map((s) => `<tr><td><strong>${esc(s.name)}</strong><div class="small">${esc(s.nation)} · ${esc(s.position)}</div></td><td class="numeric">${number(s.rating)}</td><td class="numeric">${s.minutes}</td><td class="numeric">${s.goals}</td><td class="numeric">${s.assists}</td><td class="numeric">${s.shots}</td><td class="numeric">${number(s.xg)}</td><td class="numeric">${s.key_passes}</td><td class="numeric">${esc(s.passes)}</td><td class="numeric">${esc(s.dribbles)}</td><td class="numeric">${s.tackles}</td><td class="numeric">${s.saves}</td></tr>`).join('');
      body = `<div class="grid cols-2"><div class="card"><h3>${esc(mm.home)} stat lines</h3><div class="table-wrap"><table><thead><tr><th>Player</th><th>Rtg</th><th>Min</th><th>G</th><th>A</th><th>Sh</th><th>xG</th><th>KP</th><th>Passes</th><th>Dribbles</th><th>Tkl</th><th>Saves</th></tr></thead><tbody>${rows(m.home_lineup)}</tbody></table></div></div><div class="card"><h3>${esc(mm.away)} stat lines</h3><div class="table-wrap"><table><thead><tr><th>Player</th><th>Rtg</th><th>Min</th><th>G</th><th>A</th><th>Sh</th><th>xG</th><th>KP</th><th>Passes</th><th>Dribbles</th><th>Tkl</th><th>Saves</th></tr></thead><tbody>${rows(m.away_lineup)}</tbody></table></div></div></div>`;
    } else {
      if (!state.matchLeagueData) { try { state.matchLeagueData = await api(`/api/league/${mm.league_idx}`); } catch { state.matchLeagueData = { table: [] }; } }
      body = leagueTable(state.matchLeagueData.table || []);
    }
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">${esc(mm.league)} · Round ${mm.round}</div><h1 style="margin:8px 0 4px">${esc(mm.home)} ${mm.home_goals}–${mm.away_goals} ${esc(mm.away)}</h1><p class="small" style="margin:0">${esc(fmtDate((mm.week || 1) * 7))} · Simulated stadium</p></div><button id="follow-match" class="secondary">Follow</button></div>
    <div class="card match-hero"><div class="score-line"><div class="team-name home">${esc(mm.home)} ${crest(mm.home, 34)}</div><div class="big-score">${mm.home_goals} - ${mm.away_goals}<div class="small" style="font-size:12px;font-weight:650">Full time</div></div><div class="team-name away">${crest(mm.away, 34)} ${esc(mm.away)}</div></div><div class="scorers"><div>${scorers('home') || 'No home goals'}</div><div class="away">${scorers('away') || 'No away goals'}</div></div></div>
    <div class="tabs">${tabs.map(([id, label]) => `<button data-match-tab="${id}" class="${state.matchTab === id ? 'active' : ''}">${label}</button>`).join('')}</div>${body}`;
    $('follow-match')?.addEventListener('click', () => toast('Match added to your followed list.'));
  }

  async function renderTeam(idx = state.teamIndex) {
    state.teamIndex = idx;
    state.page = 'team';
    $('app').innerHTML = SPINNER;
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

  async function renderBallon(year) {
    state.page = 'ballon';
    $('app').innerHTML = SPINNER;
    const seasons = await api('/api/seasons');
    const completed = (seasons.seasons || []).filter((s) => !s.current).map((s) => Number(s.year)).sort((a, b) => b - a);
    const y = year || completed[0];
    const data = y ? await api(`/api/awards/ballon?season=${y}`) : { ranking: [], best_xi: [] };
    const options = completed.map((x) => `<option value="${x}" ${x === y ? 'selected' : ''}>${x}-${String((x + 1) % 100).padStart(2, '0')}</option>`).join('');
    const ranking = (data.ranking || []).map((p) => `<tr><td class="numeric"><strong>${p.rank}</strong></td><td><button class="linklike" data-player="wp:${p.id}"><strong>${esc(p.name)}</strong></button><div class="small">${esc(p.nation)} · ${esc(p.club)} · ${esc(p.position)}</div></td><td class="numeric"><strong>${number(p.points)}</strong></td><td class="numeric">${p.apps}</td><td class="numeric">${p.goals}</td><td class="numeric">${p.assists}</td><td class="small">${(p.breakdown || []).filter((x) => Number(x.points) !== 0).map((x) => `${esc(x.label)} ${number(x.points)}`).join(' · ')}</td></tr>`).join('');
    const xi = (data.best_xi || []).map((p) => `<div class="row"><span><button class="linklike" data-player="wp:${p.id}">${esc(p.name)}</button><div class="small">${esc(p.position)} · ${esc(p.club)} · ${esc(p.nation)}</div></span><span class="badge">${number(p.points)} pts</span></div>`).join('');
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">Global awards</div><h1 style="margin:8px 0 4px">Ballon d'Or ${y || '—'}</h1><p class="small" style="margin:0">Full journalist ballot and Team of the Season.</p></div><select id="ballon-year">${options}</select></div>
    <div class="grid cols-2"><div class="card"><h3>World Best XI</h3><div class="row-list">${xi || '<div class="empty">No completed season yet.</div>'}</div></div><div class="card"><h3>Winner</h3>${data.ranking?.[0] ? `<h2>${esc(data.ranking[0].name)}</h2><p>${number(data.ranking[0].points)} points · ${data.ranking[0].goals} goals · ${data.ranking[0].assists} assists</p>` : '<div class="empty">No ballot yet.</div>'}</div></div>
    <div class="card" style="margin-top:14px"><h3>Top 30</h3><div class="table-wrap"><table><thead><tr><th>#</th><th>Player</th><th>Pts</th><th>Apps</th><th>G</th><th>A</th><th>Breakdown</th></tr></thead><tbody>${ranking || '<tr><td colspan="7">No ranking yet.</td></tr>'}</tbody></table></div></div>`;
    $('ballon-year')?.addEventListener('change', (e) => navigate(`/awards/ballon/${Number(e.target.value)}`));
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

  async function renderPlayer(handle = state.playerHandle) {
    state.playerHandle = handle;
    state.page = 'player';
    $('app').innerHTML = SPINNER;
    const p = await api(`/api/player/${encodeURIComponent(handle)}`);
    state.playerData = p;
    const live = p.live || p;
    const profile = p.profile || {};
    const career = live.career || {};
    const careerApps = career.apps || live.apps || 0;
    const careerGoals = career.goals || live.goals || 0;
    const careerAssists = career.assists || live.assists || 0;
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
    let playerMatches = [];
    if (p.world_id != null) {
      try { playerMatches = (await api(`/api/player/wp:${p.world_id}/matches`)).matches || []; } catch {}
    }
    const recent8 = playerMatches.slice(-8);
    const recentApps = recent8.length;
    const availability = recentApps >= 6 ? 'Regular starter / used heavily' : recentApps >= 3 ? 'Rotation option' : 'Limited recent involvement';
    const ban = Number(live.ban_games || 0);
    const banLine = ban > 0 ? `<div class="row"><span>Suspension</span><strong style="color:var(--red)">Banned — misses the next ${ban} match${ban > 1 ? 'es' : ''}</strong></div>` : '';
    const loanLine = live.on_loan ? `<div class="row"><span>Loan status</span><strong style="color:var(--red)">Out on loan${live.loaned_to ? ` at ${esc(live.loaned_to)}` : ''} — returns after the season</strong></div>` : '';
    const injuryWeeks = Number(live.injury_weeks || 0);
    const injuryLine = injuryWeeks > 0 ? `<div class="row"><span>Injury</span><strong style="color:var(--red)">Sidelined — out for ~${injuryWeeks} more week${injuryWeeks > 1 ? 's' : ''}</strong></div>` : '';
    const playerStatus = `<div class="card"><h3>Status & recent matches</h3><div class="row-list">${banLine}${loanLine}${injuryLine}<div class="row"><span>Availability</span><strong>${availability}</strong></div><div class="row"><span>Last 8 match records</span><strong>${recentApps}</strong></div><div class="row"><span>Current week</span><strong>${state.overview?.world?.week ?? 0}</strong></div></div>${recent8.length ? recent8.map((m) => `<div class="row"><span>${esc(m.home)} ${m.home_goals}–${m.away_goals} ${esc(m.away)}</span><span class="small">${m.player_stats?.minutes ?? ''}' · ${m.player_stats?.goals ?? 0}G · ${m.player_stats?.assists ?? 0}A · ${number(m.player_stats?.rating ?? 0)}</span></div>`).join('') : '<div class="empty">No recent match records yet.</div>'}</div>`;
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
    $('app').innerHTML = `<div class="page-head"><div><button class="back-btn" data-history-back>‹ Back</button><div class="pill" style="margin-top:10px">${esc(live.nation)} · ${esc(live.club)} · ${p.in_active_world === false ? 'Source-only' : 'Live world'}</div></div><button id="follow-player" class="secondary">Follow</button></div>
    <div class="card player-hero"><div class="player-head"><div class="avatar">${esc(initials(live.name))}</div><div><h2>${esc(live.name)}</h2><div class="small">${esc(live.club)} · ${esc(live.league || '')}</div><div style="margin-top:8px"><span class="badge green">OVR ${live.ovr}</span> <span class="badge">POT ${live.pot}</span> <span class="badge">${esc(live.position)}</span>${live.on_loan ? ` <span class="badge" style="background:var(--red);color:#fff">ON LOAN${live.loaned_to ? ` · ${esc(live.loaned_to)}` : ''}</span>` : ''}</div></div></div>
      <div class="hero-stats">
        <div class="stat"><span class="kpi-label">Age</span><strong>${live.age}</strong><span class="small">${esc(live.position)} · ${esc(live.nation)}</span></div>
        <div class="stat"><span class="kpi-label">Season · all competitions</span><strong>${allApps} apps · ${allGoals} G</strong><span class="small">${allAssists} assists · rating ${number(live.rating)}</span></div>
        <div class="stat"><span class="kpi-label">Career</span><strong>${fmt(careerApps)} apps</strong><span class="small">${fmt(careerGoals)} goals · ${fmt(careerAssists)} assists</span></div>
      </div></div>
    <div class="grid cols-2" style="margin-top:14px">
      <div class="card"><h3>Position</h3>${positionMarker(live.position)}<div class="row-list"><div class="row"><span>Primary</span><strong>${esc(live.position)}</strong></div><div class="row"><span>Age</span><strong>${live.age}</strong></div><div class="row"><span>Club</span><strong>${esc(live.club)}</strong></div></div></div>
      <div class="card"><h3>Player traits</h3>${radarSvg(live.attrs || {})}</div>
    </div>
    <div class="grid cols-2" style="margin-top:14px">
      <div class="card"><h3>Season microdata</h3><div class="row-list">
        <div class="row"><span>Shots</span><strong>${live.shots} (${live.sot} on target)</strong></div>
        <div class="row"><span>Big chances created</span><strong>${live.big_chances}</strong></div>
        <div class="row"><span>Passes</span><strong>${esc(live.passes)}</strong></div>
        <div class="row"><span>Dribbles</span><strong>${esc(live.dribbles)}</strong></div>
        <div class="row"><span>Tackles + interceptions</span><strong>${live.tackles + live.interceptions}</strong></div>
        <div class="row"><span>Saves / clean sheets</span><strong>${live.saves} / ${live.clean_sheets}</strong></div>
        <div class="row"><span>Fatigue / morale</span><strong>${live.fatigue} / ${live.morale}</strong></div>
      </div></div>
      <div class="card"><h3>Attributes</h3>${Object.entries(live.attrs || {}).map(([k, v]) => `<div class="attr-row"><span style="text-transform:capitalize">${esc(k.replaceAll('_',' '))}</span><span class="attr-bar"><i style="width:${Math.min(100, Number(v) * 1.01)}%"></i></span><strong>${v}</strong></div>`).join('')}</div>
    </div>
    ${playerStatus}
    <div class="card" style="margin-top:14px"><h3>Season-by-season career · all competitions</h3><div class="table-wrap"><table><thead><tr><th>Season</th><th>Club</th><th>Total</th><th>League</th><th>UCL</th><th>Europa</th><th>International</th></tr></thead><tbody>${(live.season_history || []).map((s) => { const c = s.competitions || {}; const cell = (x) => x ? `${x.apps} apps · ${x.goals}G · ${x.assists}A` : '—'; return `<tr><td><strong>${esc(s.season)}</strong></td><td>${esc(s.club || '—')}</td><td>${s.total.apps} apps · ${s.total.goals}G · ${s.total.assists}A</td><td>${cell(c.league)}</td><td>${cell(c.ucl)}</td><td>${cell(c.europa)}</td><td>${cell(c.international)}</td></tr>`; }).join('') || '<tr><td colspan="7">No completed match history yet.</td></tr>'}</tbody></table></div></div>
    <div class="grid cols-2" style="margin-top:14px">
      <div class="card"><h3>Competitions</h3><div class="row-list"><div class="row"><span><strong>All competitions</strong></span><strong>${allApps} apps · ${allGoals} G · ${allAssists} A</strong></div><div class="row"><span>Domestic league</span><strong>${live.apps} apps · ${live.goals} G · ${live.assists} A</strong></div><div class="row"><span>International</span><strong>${live.intl_apps ?? 0} apps · ${live.intl_goals ?? 0} G · ${live.intl_assists ?? 0} A</strong></div><div class="row"><span>Champions League</span><strong>${live.ucl_apps ?? 0} apps · ${live.ucl_goals ?? 0} G · ${live.ucl_assists ?? 0} A</strong></div><div class="row"><span>Europa League</span><strong>${live.el_apps ?? 0} apps · ${live.el_goals ?? 0} G · ${live.el_assists ?? 0} A</strong></div></div></div>
      ${honoursCard}
      <div class="card"><h3>Award history</h3><div class="row-list">${(h.award_history || []).slice().reverse().map((a) => `<div class="row"><span>${a.year} · ${esc(a.award)}${a.competition ? ` · ${esc(a.competition)}` : ''}</span><strong>${a.rank ? `#${a.rank} · ${number(a.points)} pts` : a.goals ? `${a.goals} G` : 'Won'}</strong></div>`).join('') || '<div class="empty">No archived individual awards yet.</div>'}</div></div>
      <div class="card"><h3>Career</h3><div class="row-list"><div class="row"><span>Apps</span><strong>${fmt(careerApps)}</strong></div><div class="row"><span>Goals</span><strong>${fmt(careerGoals)}</strong></div><div class="row"><span>Assists</span><strong>${fmt(careerAssists)}</strong></div><div class="row"><span>Key passes</span><strong>${fmt(live.career?.kp ?? 0)}</strong></div><div class="row"><span>Ballon d'Ors</span><strong>${live.career?.ballons ?? 0}</strong></div><div class="row"><span>Club path</span><strong style="max-width:65%;text-align:right">${esc((live.career?.path || []).join(' → ') || 'No move yet')}</strong></div></div></div>
      ${source}
    </div>`;
    $('follow-player')?.addEventListener('click', () => toast('Player added to your followed list.'));
  }

  async function renderTransfers() {
    state.page = 'transfers';
    $('app').innerHTML = SPINNER;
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
    state.page = 'newspaper';
    $('app').innerHTML = SPINNER;
    const teamId = state.managerTeam || 0;
    let d = null;
    try { d = await api(`/api/newspaper?team=${teamId}`); } catch { d = null; }
    if (!d || d.error) {
      $('app').innerHTML = `<div class="page-head"><div><h1 style="margin:0">Newspaper</h1><p class="small" style="margin:4px 0 0">Pick a club in Manager mode and its paper prints here.</p></div></div><div class="card"><div class="empty">${esc(d?.error || 'No edition available yet.')}</div></div>`;
      return;
    }
    const results = (d.results || []).map((r) => `<span class="pill">${r.home ? 'H' : 'A'} ${r.scored}-${r.conceded} v ${esc(r.opponent)}</span>`).join(' ');
    const desks = (d.desks || []).map((desk) => `<div class="card paper-desk"><h3>${esc(desk.label)}</h3>${(desk.stories || []).map((s) => `<div class="paper-story"><strong>${esc(s.headline)}</strong>${s.body ? `<p class="small">${esc(s.body)}</p>` : ''}</div>`).join('')}</div>`).join('');
    const standing = d.position ? ` · ${d.position}. in the table` : '';
    $('app').innerHTML = `<div class="paper-masthead"><h1>${esc(d.masthead)}</h1><p class="small">${esc(d.team)} · ${esc(d.league)} · Edition ${d.edition} · ${d.season}${standing}</p></div>
      <div class="paper-mood">${esc(d.mood)}</div>
      <div class="paper-results">${results || '<span class="small">No results yet this season.</span>'}</div>
      ${desks || '<div class="card"><div class="empty">Nothing to report yet - play a matchday.</div></div>'}`;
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
    switch (r.page) {
      case 'home': renderHome(); break;
      case 'leagues': renderLeagues(); break;
      case 'league': renderLeagueDetail(r.id); break;
      case 'cup': renderCupDetail(r.year); break;
      case 'internationals': renderInternationals(r.year); break;
      case 'season': renderSeasonReview(r.year); break;
      case 'fixtures': renderFixtures(); break;
      case 'matches': renderMatches(); break;
      case 'match': renderMatch(r.id); break;
      case 'team': renderTeam(r.id); break;
      case 'search': renderSearchResults(); break;
      case 'players': renderPlayers(); break;
      case 'transfers': renderTransfers(); break;
      case 'newspaper': renderNewspaper(); break;
      case 'player': renderPlayer(r.handle); break;
      case 'ballon': renderBallon(r.year); break;
      case 'calendar': renderCalendar(); break;
      case 'manager': renderManager(); break;
      default: renderHome();
    }
  }
  window.addEventListener('popstate', renderRoute);

  async function refreshAll() {
    const [overview, leagues, fixtures] = await Promise.all([api('/api/overview'), api('/api/leagues'), api('/api/fixtures')]);
    state.overview = overview;
    state.leagues = leagues.leagues || [];
    state.fixtures = fixtures;
    const w = overview.world || {};
    state.homeWeek = w.week || 0;
    state.homeMatches = [];
    state.homeMatchesWeek = -1;
    updateClock();
    setStatus(`Connected · API ${API}`, true);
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
    renderRoute();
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
      if (runToken !== state.auto.token) return;
      toast(`Simulated ${res.matches_played} matches — now week ${res.week}.`);
      await refreshAll();
      if (runToken !== state.auto.token) return;
      if (state.page === 'matches') loadMatches();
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
      if (state.auto.abort) { state.auto.abort.abort(); state.auto.abort = null; }
      state.auto.inFlight = false;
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
    if (match) { state.matchTab = 'facts'; state.matchLeagueData = null; navigate(`/match/${Number(match.dataset.match)}`); return; }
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
  }).catch((e) => { setStatus(`Could not connect — ${e.message}`, false); $('app').innerHTML = `<div class="alert"><strong>Simulation API is unreachable.</strong><p>The frontend is loaded, but the Rust backend did not answer at <code>${esc(API)}</code>. Start it with <code>cargo run --release -- serve</code>, check that the tunnel/process is still running, or enter a different endpoint in the left rail.</p><p><a href="${esc(API)}" target="_blank" rel="noreferrer">Open backend dashboard</a> · <a href="/api/health" target="_blank" rel="noreferrer">Health check</a></p><p>${esc(e.message)}</p></div>`; });
})();
