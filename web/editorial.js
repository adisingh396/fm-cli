/* Evidence-based season writing and newspaper selection. No simulation changes. */
(function (root) {
  'use strict';
  const n = (v, digits = 0) => Number(v).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const count = (v, noun, plural = `${noun}s`) => `${n(v)} ${Number(v) === 1 ? noun : plural}`;
  const seasonName = y => `${y}-${String((Number(y) + 1) % 100).padStart(2, '0')}`;
  const competition = m => m.competition === 'Internationals'
    ? (m.stage?.startsWith('World Cup') ? 'World Cup' : 'Other internationals')
    : m.competition === 'League' ? 'Domestic league' : m.competition;
  const fields = ['minutes', 'goals', 'assists', 'shots', 'on_target', 'penalties', 'xg', 'key_passes',
    'big_chances_created', 'big_chances_missed', 'tackles', 'interceptions', 'fouls', 'yellows', 'saves', 'injury_days'];
  const roleFields = ['progression_passes', 'progression_carries', 'pressure_passes_att', 'pressure_passes_cmp',
    'take_on_challenges', 'dribbled_past', 'take_on_fouls', 'aerial_contests', 'aerial_won', 'clearances',
    'blocks', 'shots_faced', 'goals_conceded', 'model_goal_threat', 'xa'];
  function emptyStats() {
    return { ...Object.fromEntries(['apps', 'starts', 'rating_sum', 'passes_cmp', 'passes_att', 'dribbles_cmp',
      'dribbles_att', 'reds', 'clean_sheets', 'role_apps', ...fields].map(k => [k, 0])),
      role: Object.fromEntries(roleFields.map(k => [k, 0])) };
  }
  function addLine(t, s) {
    t.apps++; t.starts += Number(Boolean(s.started)); t.rating_sum += Number(s.rating || 0);
    for (const k of fields) t[k] += Number(s[k] || 0);
    for (const k of ['passes', 'dribbles']) {
      const [completed, attempted] = String(s[k] || '0/0').split('/').map(Number);
      t[`${k}_cmp`] += completed; t[`${k}_att`] += attempted;
    }
    t.reds += Number(Boolean(s.sent_off)); t.clean_sheets += Number(Boolean(s.clean_sheet));
    if (s.role_evidence_version === 1 && roleFields.every(k => typeof s.role_evidence?.[k] === 'number' && Number.isFinite(s.role_evidence[k]))) {
      t.role_apps++;
      for (const k of roleFields) t.role[k] += s.role_evidence[k];
    }
  }
  function aggregateNominees(ranking, details, year) {
    const records = new Map(ranking.map(p => [p.id, { total: emptyStats(), competitions: {}, matches: [], clubs: new Set() }]));
    const seen = new Set();
    const peers = new Map();
    const seasonMatches = [];
    for (const d of details) {
      const m = d.match;
      if (!m || Number(m.season) !== Number(year) || seen.has(m.id)) continue;
      seen.add(m.id);
      seasonMatches.push(m);
      for (const side of ['home', 'away']) for (const s of d[`${side}_stats`] || []) {
        if (s.source !== 'guest-player') {
          const peer = peers.get(s.id) || { id: s.id, position: s.position, total: emptyStats() };
          addLine(peer.total, s); peers.set(s.id, peer);
        }
        const r = records.get(s.id);
        if (!r || s.source === 'guest-player') continue;
        const c = competition(m);
        addLine(r.total, s); addLine(r.competitions[c] ||= emptyStats(), s);
        if (m.competition !== 'Internationals') r.clubs.add(m[side]);
        r.matches.push({ ...m, line: s, side, events: d.events || [] });
      }
    }
    for (const record of records.values()) { record.seasonMatches = seasonMatches; record.peers = peers; }
    return records;
  }
  function honours(p, record, archive) {
    const result = [];
    for (const l of archive?.leagues || []) {
      if (record.matches.some(m => m.competition === 'League' && m[m.side] === l.champion?.name)) result.push(`${l.champion.name}'s ${l.name} title`);
    }
    const winner = archive?.ucl?.final?.winner?.name;
    if (winner && record.matches.some(m => m.competition === 'UEFA Champions League' && m[m.side] === winner)) result.push(`${winner}'s Champions League triumph`);
    if (archive?.international?.winner === p.nation && record.matches.some(m => m.competition === 'Internationals' && m.stage?.startsWith(archive.international.kind))) {
      result.push(`${p.nation}'s ${archive.international.kind} triumph`);
    }
    return result;
  }
  const ordinal = value => `${value}${value % 100 >= 11 && value % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[value % 10] || 'th')}`;
  function phase(stage = '') {
    if (/semi[- ]final/i.test(stage)) return { key: 'semi', label: 'semi-finals', weight: 6 };
    if (/quarter[- ]final/i.test(stage)) return { key: 'quarter', label: 'quarter-finals', weight: 5 };
    if (/round of 16/i.test(stage)) return { key: 'r16', label: 'round of 16', weight: 4 };
    if (/round of 32/i.test(stage)) return { key: 'r32', label: 'round of 32', weight: 3 };
    if (/third[- ]place/i.test(stage)) return { key: 'third', label: 'third-place play-off', weight: 6.1 };
    if (/(?:^|[·: ]+)final$/i.test(stage)) return { key: 'final', label: 'final', weight: 7 };
    if (/knockout play[- ]off/i.test(stage)) return { key: 'playoff', label: 'knockout play-off', weight: 2 };
    return null;
  }
  const teamSide = (m, team) => m.home === team ? 'home' : m.away === team ? 'away' : null;
  const ownScore = (m, side) => Number(m[`${side}_goals`]);
  const otherSide = side => side === 'home' ? 'away' : 'home';
  const goalEvent = e => ['goal', 'set piece', 'penalty'].includes(e.type);
  function cupResolution(t) {
    if (t?.resolution === 'penalties' && Number.isFinite(t.shootout?.home) && Number.isFinite(t.shootout?.away)) {
      return `After extra time; penalties ${t.shootout.home}–${t.shootout.away}. Shootout kicks are excluded from match goals and xG.`;
    }
    if (t?.resolution === 'extra_time') return 'Decided after two fifteen-minute extra-time periods.';
    if (!t?.winner || !Number.isFinite(t.agg_home) || !Number.isFinite(t.agg_away) || t.agg_home !== t.agg_away) return '';
    if (t.resolution === 'model_tiebreak') return 'Level score resolved by a strength-weighted model tiebreak. Extra time and penalty kicks were not simulated; no shootout score exists.';
    return 'Level score; the archive records the advancing club but no shootout score or resolution method. Neither penalties nor away goals can be verified.';
  }
  function tieContext(m, team, archive, allMatches) {
    const ph = phase(m.stage);
    if (!ph) return null;
    const opponent = m[otherSide(teamSide(m, team))];
    const twoLegged = /[12](?:st|nd) leg|first leg|second leg/i.test(m.stage || '');
    const knownLegs = allMatches.filter(x => x.competition === m.competition && phase(x.stage)?.key === ph.key
      && [x.home, x.away].includes(team) && [x.home, x.away].includes(opponent));
    const official = m.competition === 'UEFA Champions League' && (!twoLegged || knownLegs.length === 2)
      ? (archive.ucl?.detail?.knockout || []).filter(r => phase(r.stage)?.key === ph.key)
        .flatMap(r => r.teams || []).find(t => [t.home, t.away].includes(team) && [t.home, t.away].includes(opponent)) : null;
    const legs = allMatches.filter(x => x.competition === m.competition && phase(x.stage)?.key === ph.key
      && [x.home, x.away].includes(team) && [x.home, x.away].includes(opponent));
    let winner = official?.winner || null, gf = null, ga = null;
    if (official && Number.isFinite(official.agg_home) && Number.isFinite(official.agg_away)) {
      gf = official.home === team ? official.agg_home : official.agg_away;
      ga = official.home === team ? official.agg_away : official.agg_home;
    } else if (!twoLegged || legs.length === 2) {
      gf = legs.reduce((sum, x) => sum + ownScore(x, teamSide(x, team)), 0);
      ga = legs.reduce((sum, x) => sum + ownScore(x, otherSide(teamSide(x, team))), 0);
    }
    if (!winner && ph.key === 'final') {
      if (m.competition === 'UEFA Champions League') winner = archive.ucl?.final?.winner?.name;
      else if (m.competition === 'Internationals' && m.stage?.startsWith(archive.international?.kind || '\0')) winner = archive.international?.winner;
      if (winner && ![team, opponent].includes(winner)) winner = null;
    }
    if (!winner && gf !== null && gf !== ga && (!twoLegged || legs.length === 2)) winner = gf > ga ? team : opponent;
    if (!winner && !twoLegged && ph.key !== 'final' && ph.key !== 'third') {
      const advanced = [team, opponent].filter(name => allMatches.some(x => x.competition === m.competition
        && (m.competition !== 'Internationals' || x.stage?.split('·')[0].trim() === m.stage?.split('·')[0].trim())
        && phase(x.stage)?.key !== 'third' && (phase(x.stage)?.weight || 0) > ph.weight && teamSide(x, name)));
      if (advanced.length === 1) winner = advanced[0];
    }
    return { phase: ph, opponent, winner, gf, ga, twoLegged, legs, resolution: official ? cupResolution(official) : '' };
  }
  function clutchEvent(m, p, tie) {
    const goals = (m.events || []).filter(goalEvent).slice().sort((a, b) => a.minute - b.minute);
    // Timing claims require a complete goal sequence, not a partial ticker.
    if (goals.filter(e => e.side === 'home').length !== m.home_goals || goals.filter(e => e.side === 'away').length !== m.away_goals) return null;
    const scorerCount = goals.filter(e => e.side === m.side && e.player === p.name).length;
    const assistCount = goals.filter(e => e.side === m.side && e.assist === p.name).length;
    const finalOwn = ownScore(m, m.side), finalOpp = ownScore(m, otherSide(m.side));
    const secondLeg = tie?.twoLegged && /2nd leg|second leg/i.test(m.stage || '') && tie.legs.length === 2;
    const previous = secondLeg ? tie.legs.find(x => x.id !== m.id) : null;
    const carryOwn = previous ? ownScore(previous, teamSide(previous, m[m.side])) : 0;
    const carryOpp = previous ? ownScore(previous, otherSide(teamSide(previous, m[m.side]))) : 0;
    const score = { home: 0, away: 0 }, candidates = [];
    for (const [i, event] of goals.entries()) {
      const beforeOwn = score[m.side], beforeOpp = score[otherSide(m.side)];
      score[event.side]++;
      if (event.side !== m.side) continue;
      const scored = event.player === p.name && scorerCount === m.line.goals;
      const assisted = event.assist === p.name && assistCount === m.line.assists;
      if (!scored && !assisted) continue;
      const winner = finalOwn > finalOpp && score[m.side] === finalOpp + 1;
      const equaliser = beforeOwn < beforeOpp && score[m.side] === beforeOpp;
      const late = event.minute >= 80;
      const lastEqualiser = equaliser && i === goals.length - 1 && finalOwn === finalOpp;
      const aggregateWinner = Boolean(secondLeg && tie.winner === m[m.side] && tie.gf > tie.ga && score[m.side] + carryOwn === tie.ga + 1);
      const aggregateEqualiser = Boolean(secondLeg && beforeOwn + carryOwn < beforeOpp + carryOpp && score[m.side] + carryOwn === beforeOpp + carryOpp);
      candidates.push({ ...event, scored, assisted, winner, equaliser, late, lastEqualiser, aggregateWinner, aggregateEqualiser,
        priority: (aggregateWinner ? 100 : aggregateEqualiser ? 55 : winner ? 50 : lastEqualiser ? 40 : equaliser ? 15 : 0) + (late ? 25 : 0) });
    }
    return candidates.sort((a, b) => b.priority - a.priority || b.minute - a.minute)[0] || null;
  }
  function impactMoment(p, m, archive, allMatches) {
    const ph = phase(m.stage), s = m.line, team = m[m.side];
    const opponent = m[otherSide(m.side)], gf = ownScore(m, m.side), ga = ownScore(m, otherSide(m.side));
    const tie = tieContext(m, team, archive, allMatches);
    const event = clutchEvent(m, p, tie);
    let action;
    if (event) {
      const goal = event.aggregateWinner ? 'the goal that settled the tie on aggregate' : event.aggregateEqualiser ? 'an equaliser on aggregate' : event.winner ? 'the goal that proved the winner' : event.lastEqualiser ? 'the equaliser that rescued a draw'
        : event.equaliser ? 'an equaliser' : 'a goal';
      action = event.scored ? s.goals > 1 ? `${p.name} scored ${count(s.goals, 'goal')}, including ${goal} in the ${ordinal(event.minute)} minute` : `${p.name} scored ${goal} in the ${ordinal(event.minute)} minute`
        : `${p.name}${s.goals ? ` scored ${count(s.goals, 'goal')} and` : ''} set up ${event.player} for ${goal} in the ${ordinal(event.minute)} minute${s.assists > 1 ? `, one of ${count(s.assists, 'assist')} in the match` : ''}`;
    } else if (s.goals || s.assists) {
      const contributions = [s.goals ? `scored ${count(s.goals, 'goal')}` : '', s.assists ? `supplied ${count(s.assists, 'assist')}` : ''].filter(Boolean);
      action = `${p.name} ${contributions.join(' and ')}`;
    } else if (p.position === 'GK' && s.saves) action = `${p.name} made ${count(s.saves, 'save')}${s.clean_sheet ? ' and kept a clean sheet' : ''}`;
    else if (p.position === 'DEF' && s.clean_sheet) action = `${p.name} helped keep a clean sheet`;
    else return null;
    let text = `${action} as ${team} ${gf > ga ? 'beat' : gf === ga ? 'drew with' : 'lost to'} ${opponent} ${gf}-${ga}.`;
    if (tie?.winner) {
      if (ph.key === 'final') text += ` ${tie.winner} won the ${m.competition === 'Internationals' ? m.stage.split('·')[0].trim() : m.competition.replace(/^UEFA /, '')} title${gf === ga ? ' after the drawn final' : ''}.`;
      else if (tie.twoLegged) text += ` ${tie.winner} advanced from the tie${tie.gf !== null ? ` after a ${tie.gf}-${tie.ga} aggregate score from ${team}'s perspective` : ''}${tie.gf === tie.ga ? '; the archive resolves the level aggregate without a recorded shootout score' : ''}.`;
      else if (ph.key === 'third') text += ` ${tie.winner} won the third-place play-off.`;
      else text += ` ${tie.winner} advanced to the next round.`;
      if (tie.winner !== team && ph.key !== 'third') text += ` ${p.name}'s contribution could not prevent elimination.`;
      if (tie.resolution) text += ` ${tie.resolution}`;
    }
    return { id: m.id, href: `/match/${m.id}`, team, international: m.competition === 'Internationals', competition: competition(m), stage: m.stage || 'League fixture', text,
      headline: `${team} ${gf}-${ga} ${opponent}`, knockout: Boolean(ph),
      priority: (ph ? ph.weight * 100 - (ph.key === 'third' ? 150 : 0) : m.competition === 'Internationals' ? -100 : 0) + (event?.priority || 0) + s.goals * 4 + s.assists * 3,
      roundKey: `${m.competition}|${ph?.key}|${team}|${opponent}` };
  }
  function campaignRuns(p, record, archive) {
    const all = record.seasonMatches || record.matches, runs = [];
    const clubs = [...new Set(record.matches.filter(m => m.competition === 'UEFA Champions League').map(m => m[m.side]))];
    const scopes = clubs.map(team => ({ team, comp: 'Champions League', matches: all.filter(m => m.competition === 'UEFA Champions League' && teamSide(m, team)), own: record.matches.filter(m => m.competition === 'UEFA Champions League' && m[m.side] === team) }));
    const kind = archive.international?.kind;
    if (kind && record.matches.some(m => m.competition === 'Internationals' && m.stage?.startsWith(kind))) scopes.push({
      team: p.nation, comp: kind,
      matches: all.filter(m => m.competition === 'Internationals' && m.stage?.startsWith(kind) && teamSide(m, p.nation)),
      own: record.matches.filter(m => m.competition === 'Internationals' && m.stage?.startsWith(kind))
    });
    for (const scope of scopes) {
      const last = scope.matches.slice().sort((a, b) => (phase(b.stage)?.weight || 0) - (phase(a.stage)?.weight || 0) || b.week - a.week || b.id - a.id)[0];
      if (!last) continue;
      const ph = phase(last.stage), tie = tieContext(last, scope.team, archive, all);
      const won = ph?.key === 'final' && tie?.winner === scope.team;
      const deepest = ph?.key === 'third' ? 'semi-finals' : ph?.label || (scope.comp === 'Champions League' ? 'league phase' : 'group stage');
      const ko = scope.own.filter(m => phase(m.stage));
      const goals = ko.reduce((a, m) => a + m.line.goals, 0), assists = ko.reduce((a, m) => a + m.line.assists, 0);
      const exit = ph?.key !== 'third' && tie?.winner && tie.winner !== scope.team ? tie.opponent : null;
      let text = won ? `${scope.team} won the ${scope.comp}.` : `${scope.team}'s ${scope.comp} run reached the ${deepest}${exit ? `, where ${exit} ended it` : ''}.`;
      if (ph?.key === 'third' && tie?.winner) text += ` They ${tie.winner === scope.team ? 'won' : 'lost'} the third-place play-off against ${tie.opponent}.`;
      if (goals || assists) text += ` In the knockout rounds, ${p.name} contributed ${[goals ? count(goals, 'goal') : '', assists ? count(assists, 'assist') : ''].filter(Boolean).join(' and ')}.`;
      else if (ko.length && ['GK', 'DEF'].includes(p.position)) {
        const clean = ko.filter(m => m.line.clean_sheet).length;
        text += clean ? ` ${p.name} recorded ${count(clean, 'clean-sheet appearance')} in those knockout rounds.` : ` ${p.name} appeared in the knockout campaign.`;
      } else if (ko.length) text += ` ${p.name} appeared in the knockouts without a recorded goal or assist.`;
      else if (ph) text += ` ${p.name}'s recorded appearances in this competition came before the knockout rounds.`;
      const finalAppearance = scope.own.find(m => phase(m.stage)?.key === 'final');
      if (won && finalAppearance && !finalAppearance.line.goals && !finalAppearance.line.assists && p.position !== 'GK' && p.position !== 'DEF') text += ` The final brought a team honour, though ${p.name} had no goal or assist in that match.`;
      runs.push({ ...scope, deepest, won, text, priority: (scope.comp === 'World Cup' ? 125 : 110) + (ph?.weight || 1) * 10 + (won ? 100 : 0) });
    }
    return runs.sort((a, b) => b.priority - a.priority);
  }
  function individualHonours(p, record, archive) {
    const titles = [];
    if (archive.awards?.ballon_dor?.[0]?.id === p.id) titles.push("Ballon d'Or winner");
    if (archive.awards?.best_xi?.some(x => x.id === p.id)) titles.push('World Best XI selection');
    for (const l of archive.leagues || []) {
      const own = record.matches.filter(m => m.competition === 'League' && Number(m.league_idx) === Number(l.league_idx));
      const goals = own.reduce((sum, m) => sum + m.line.goals, 0);
      if (own.length && l.top_scorer?.id === p.id) titles.push(`${l.name} leading scorer`);
      else if (own.length && goals > 0 && goals === l.top_scorer?.goals) titles.push(`${l.name} joint-leading goal tally`);
    }
    const ucl = record.competitions['UEFA Champions League'];
    if (ucl?.goals > 0 && ucl.goals === archive.ucl?.top_scorer?.goals) titles.push(archive.ucl.top_scorer.id === p.id ? 'Champions League leading scorer' : 'Champions League joint-leading goal tally');
    if (record.competitions['World Cup']?.goals > 0 && archive.world_cup?.scope === 'tournament_only') {
      const wc = archive.world_cup.scorers?.find(x => x.id === p.id);
      if (wc?.scoring_lead_share === 1) titles.push('World Cup Golden Boot (outright scoring leader)');
      else if (wc?.scoring_lead_share > 0) titles.push('World Cup joint-leading goal tally');
    }
    // The international archive combines friendlies and the summer tournament;
    // it is not evidence of a World Cup Golden Boot or Golden Ball.
    return titles;
  }
  function seasonProfile(p, record, archive, history) {
    const t = record?.total;
    const verified = Boolean(t?.apps && t.minutes > 0 && history && ['apps', 'goals', 'assists', 'minutes'].every(k => t[k] === history.total[k]));
    if (!verified) return { verified: false, paragraphs: [`${p.name}'s full season could not be reconciled with the retained match reports. Detailed analysis is unavailable; statistics from another season have not been substituted.`], moments: [], teamHonours: [], individualHonours: [], competitions: [], stats: [] };
    const runs = campaignRuns(p, record, archive), teamHonours = honours(p, record, archive), personal = individualHonours(p, record, archive);
    const all = record.seasonMatches || record.matches;
    const ranked = record.matches.map(m => impactMoment(p, m, archive, all)).filter(Boolean).sort((a, b) => b.priority - a.priority || b.id - a.id);
    const moments = [], used = new Set();
    // Prefer different ties, then ensure both club and country are represented
    // when there is a substantive knockout contribution in each.
    for (const moment of ranked) if (!used.has(moment.roundKey)) { moments.push(moment); used.add(moment.roundKey); if (moments.length === 3) break; }
    const intl = ranked.find(m => m.international && m.knockout), club = ranked.find(m => !m.international && m.knockout);
    for (const required of [intl, club]) if (required && !moments.some(m => m.id === required.id)) {
      const replace = moments.findLastIndex(m => required.international ? !m.international : m.international);
      if (replace >= 0) moments[replace] = required;
    }
    moments.sort((a, b) => b.priority - a.priority);
    const primary = runs[0], paragraphs = [];
    if (primary?.won) paragraphs.push(`${p.name}'s ${seasonName(archive.year)} season brought a ${primary.comp} title with ${primary.team}. ${primary.text.replace(`${primary.team} won the ${primary.comp}.`, '').trim()}`.trim());
    else if (primary) paragraphs.push(`${p.name}'s ${seasonName(archive.year)} story was shaped by ${primary.team}'s pursuit of the ${primary.comp}. ${primary.text}`);
    else paragraphs.push(`${p.name}'s ${seasonName(archive.year)} season was built in domestic football with ${[...record.clubs].join(' and ')}. The retained reports do not show a major international or Champions League knockout campaign to attach to this season.`);
    for (const run of runs.slice(1)) paragraphs.push(run.text);
    const wcEvidence = p.world_cup_impact;
    if (wcEvidence?.expected_nation_rank > 8 && runs.some(r => r.comp === 'World Cup' && ['quarter-finals', 'semi-finals', 'final'].includes(r.deepest))) {
      paragraphs.push(`${p.nation} entered the World Cup ${ordinal(wcEvidence.expected_nation_rank)} in the simulated field's pre-tournament squad-strength order. Reaching the ${runs.find(r => r.comp === 'World Cup').deepest} took them beyond that starting position; ${p.name}'s knockout contributions are recorded below.`);
    }
    for (const l of archive.leagues || []) {
      for (const row of l.table || []) {
        const own = record.matches.filter(m => m.competition === 'League' && m[m.side] === row.name && Number(m.league_idx) === Number(l.league_idx));
        if (!own.length) continue;
        const goals = own.reduce((a, m) => a + m.line.goals, 0), assists = own.reduce((a, m) => a + m.line.assists, 0);
        const finish = l.champion?.name === row.name ? `won ${l.name}` : row.position ? `finished ${ordinal(row.position)} in ${l.name}` : `completed their ${l.name} campaign`;
        const role = assists > goals ? 'The final pass was a larger part of the contribution than finishing' : p.position === 'GK' ? `${p.name}'s domestic work is recorded in the saves and clean-sheet totals below` : p.position === 'DEF' ? `${p.name}'s domestic defensive record sits alongside the tournament appearances` : goals > 0 ? 'The league goals gave the season a foundation beyond the knockout nights' : 'The league appearances supplied the continuity between tournament matches';
        paragraphs.push(`${row.name} ${finish}. ${role}${goals + assists > 0 && row.gf ? `: ${p.name} scored or supplied the last pass for ${goals + assists} of the team's ${row.gf} league goals` : ''}.`);
      }
    }
    const domain = domainProfile(p, record);
    paragraphs.splice(1, 0, ...domain.paragraphs);
    if (personal.length) paragraphs.push(`${p.name}'s individual recognition included ${personal.join('; ')}.`);
    const order = ['Domestic league', 'UEFA Champions League', 'Europa League', 'World Cup', 'Other internationals'];
    const competitions = Object.entries(record.competitions).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)).map(([name, s]) => ({ name, apps: n(s.apps), minutes: n(s.minutes), goals: n(s.goals), assists: n(s.assists), xg: n(s.xg, 2), rating: n(s.rating_sum / s.apps, 2) }));
    competitions.unshift({ name: 'All competitions', apps: n(t.apps), minutes: n(t.minutes), goals: n(t.goals), assists: n(t.assists), xg: n(t.xg, 2), rating: n(t.rating_sum / t.apps, 2) });
    const ratio = (a, b) => b ? `${n(a / b * 100, 1)}%` : 'N/A';
    const stats = [
      ['Appearances / starts', `${n(t.apps)} / ${n(t.starts)}`], ['Minutes', n(t.minutes)], ['Goals / assists', `${n(t.goals)} / ${n(t.assists)}`],
      ['Goals / assists per 90', `${n(t.goals * 90 / t.minutes, 2)} / ${n(t.assists * 90 / t.minutes, 2)}`], ['Average rating', n(t.rating_sum / t.apps, 2)],
      ['xG / goals minus xG', `${n(t.xg, 2)} / ${n(t.goals - t.xg, 2)}`], ['Shots / on target', `${n(t.shots)} / ${n(t.on_target)}`],
      ['Shot conversion / on-target rate', `${ratio(t.goals, t.shots)} / ${ratio(t.on_target, t.shots)}`], ['Penalty attempts / big chances missed', `${n(t.penalties)} / ${n(t.big_chances_missed)}`],
      ['Key passes / big chances created', `${n(t.key_passes)} / ${n(t.big_chances_created)}`], ['Passes completed / attempted', `${n(t.passes_cmp)} / ${n(t.passes_att)} (${ratio(t.passes_cmp, t.passes_att)})`],
      ['Dribbles completed / attempted', `${n(t.dribbles_cmp)} / ${n(t.dribbles_att)} (${ratio(t.dribbles_cmp, t.dribbles_att)})`], ['Tackles / interceptions', `${n(t.tackles)} / ${n(t.interceptions)}`],
      ['Saves / clean-sheet appearances', `${n(t.saves)} / ${n(t.clean_sheets)}`], ['Fouls / yellows / dismissals', `${n(t.fouls)} / ${n(t.yellows)} / ${n(t.reds)}`], ['Injury-event day estimates (not days missed)', n(t.injury_days)]
    ];
    stats.push(['Extended role-stat coverage (match reports)', `${n(t.role_apps)} / ${n(t.apps)}`]);
    if (t.role_apps === t.apps && t.apps > 0) {
      const r = t.role;
      stats.push(['Phase-progressing passes / carries (not distance-defined)', `${n(r.progression_passes)} / ${n(r.progression_carries)}`],
        ['Contested passes completed / attempted', `${n(r.pressure_passes_cmp)} / ${n(r.pressure_passes_att)} (${ratio(r.pressure_passes_cmp, r.pressure_passes_att)})`],
        ['Expected assists (sum of supplied shot xG)', n(r.xa, 2)],
        ['Take-on challenges / beaten / fouls', `${n(r.take_on_challenges)} / ${n(r.dribbled_past)} / ${n(r.take_on_fouls)}`],
        ['Set-piece aerial wins / contests', `${n(r.aerial_won)} / ${n(r.aerial_contests)} (${ratio(r.aerial_won, r.aerial_contests)})`],
        ['Set-piece clearances (subset of aerial wins) / blocks', `${n(r.clearances)} / ${n(r.blocks)}`]);
      if (p.position === 'GK') stats.push(['Shots faced / conceded', `${n(r.shots_faced)} / ${n(r.goals_conceded)}`],
        ['Save percentage', ratio(t.saves, r.shots_faced)], ['Conditional goal threat (simulation model, not xGOT)', n(r.model_goal_threat, 2)],
        ['Model goals prevented (threat minus conceded)', n(r.model_goal_threat - r.goals_conceded, 2)]);
    }
    return { verified, paragraphs, moments, domain, teamHonours, individualHonours: personal, competitions, stats };
  }
  function domainProfile(p, record) {
    const t = record.total, per90 = v => t.minutes ? v * 90 / t.minutes : 0;
    const r = t.role, extended = t.apps > 0 && t.role_apps === t.apps;
    const passRate = t.passes_att ? t.passes_cmp / t.passes_att : null;
    const dribbleRate = t.dribbles_att ? t.dribbles_cmp / t.dribbles_att : null;
    const facets = [
      { key: 'creation', score: per90(t.key_passes) / 2 + per90(t.big_chances_created) * 2 + per90(t.assists), label: 'Chance creation',
        text: `${p.name}'s playmaking shows up before the goal as well as in the assist column. The key-pass record measures shots created for team-mates; the big-chance tally identifies the clearer openings. ${t.assists < t.big_chances_created ? 'More big chances than assists were recorded, so the final assist total does not capture every good opening supplied.' : 'Assists show which of those moves ended in a team-mate scoring.'}`,
        facts: [['Key passes / 90', n(per90(t.key_passes), 2)], ['Big chances created / 90', n(per90(t.big_chances_created), 2)], ['Assists / 90', n(per90(t.assists), 2)]] },
      { key: 'circulation', score: per90(t.passes_cmp) / 55 * (passRate || 0), label: 'Passing and circulation',
        text: `${p.name} was involved in circulating possession, with ${passRate !== null && passRate >= .85 ? 'a high completion rate alongside the passing volume' : 'the volume and completion rate telling different parts of that story'}. Completed passes show repeat involvement in build-up; they do not by themselves establish line-breaking passes or press resistance.`,
        facts: [['Completed passes / 90', n(per90(t.passes_cmp), 1)], ['Pass completion', passRate === null ? 'Unavailable' : `${n(passRate * 100, 1)}%`]] },
      { key: 'carrying', score: per90(t.dribbles_cmp) / 2, label: 'Taking opponents on',
        text: `${p.name}'s successful take-ons provided a different route through opponents.${dribbleRate !== null && dribbleRate < .5 ? ' Fewer than half the attempts succeeded, so that willingness to take defenders on also brought failed duels.' : ' The success rate and the attempts below distinguish productive carrying from simply trying it often.'} Progressive carrying distance is not recorded.`,
        facts: [['Successful dribbles / 90', n(per90(t.dribbles_cmp), 2)], ['Dribble success', dribbleRate === null ? 'Unavailable' : `${n(dribbleRate * 100, 1)}%`]] },
      { key: 'defending', score: per90(t.tackles + t.interceptions) / 5, label: 'Ball-winning',
        text: `${p.name}'s defensive contribution combined ${t.interceptions > t.tackles ? 'reading passing lanes with direct challenges' : 'direct challenges with interceptions in passing lanes'}. ${t.interceptions > t.tackles ? 'Interceptions were the larger part of the recorded ball-winning work.' : 'Tackles were the larger part of the recorded ball-winning work.'} These are action counts, not a tackle-success rate or proof of one-on-one dominance.`,
        facts: [['Tackles / 90', n(per90(t.tackles), 2)], ['Interceptions / 90', n(per90(t.interceptions), 2)], ['Fouls / 90', n(per90(t.fouls), 2)]] },
      { key: 'finishing', score: per90(t.goals) / .7, label: 'Shot selection and finishing',
        text: `${p.name}'s finishing ${t.goals > t.xg + 2 ? 'returned more goals than the model expected from the chances' : t.goals < t.xg - 2 ? 'left a gap between the chances received and the goals scored' : 'finished close to the model’s expected return'}. ${t.xg > 0 && t.goals < t.xg - 2 ? 'The chance supply was stronger than the final conversion; that is a limitation in this season’s case, not evidence of clinical finishing.' : 'Goals relative to xG describe execution, while xG per shot describes the quality of the attempts.'}`,
        facts: [['Goals / xG', t.xg > 0 ? n(t.goals / t.xg, 2) : 'Unavailable'], ['Goals minus xG', n(t.goals - t.xg, 2)], ['xG / shot', t.shots ? n(t.xg / t.shots, 3) : 'Unavailable'], ['Shots on target', t.shots ? `${n(t.on_target / t.shots * 100, 1)}%` : 'Unavailable']] }
    ];
    if (extended) {
      facets.push({ key: 'progression', score: per90(r.progression_passes) / 5 + per90(r.progression_carries) / 2,
        label: 'Moving possession through phases',
        text: `${p.name}'s progression case comes from successful passes and carries that moved the attack into its next simulated phase. ${r.progression_carries > r.progression_passes ? 'Carrying was the more frequent route forward.' : 'Passing was the more frequent route forward.'} Contested-pass completion adds evidence about keeping a move alive against opposition pressure. These are phase transitions, not measured progressive-pass distance or a real-world press-resistance tracking metric.`,
        facts: [['Phase-progressing passes / 90', n(per90(r.progression_passes), 2)], ['Phase-progressing carries / 90', n(per90(r.progression_carries), 2)],
          ['Contested passes completed / attempted', `${n(r.pressure_passes_cmp)} / ${n(r.pressure_passes_att)}`],
          ['Contested-pass completion', r.pressure_passes_att ? `${n(100 * r.pressure_passes_cmp / r.pressure_passes_att, 1)}%` : 'No attempts']] });
      facets.push({ key: 'duels', score: per90(t.tackles + t.interceptions + r.blocks) / 5,
        label: 'Defensive contests and interventions',
        text: `${p.name}'s defensive case includes the take-ons faced, the occasions beaten and the fouls committed in those contests. ${r.take_on_challenges ? 'Successful stops are assessed against actual challenges, so avoiding duels does not earn a perfect record.' : 'No take-on challenges were recorded; no one-on-one dominance is inferred.'} Blocks add evidence of stopping shots. Set-piece aerial wins describe the deliveries this engine resolves, not all open-play aerial duels. Clearances are a subset of those wins.`,
        facts: [['Take-ons faced / beaten / fouls', `${n(r.take_on_challenges)} / ${n(r.dribbled_past)} / ${n(r.take_on_fouls)}`],
          ['Take-ons stopped without a foul', r.take_on_challenges ? `${n(100 * Math.max(0, r.take_on_challenges - r.dribbled_past - r.take_on_fouls) / r.take_on_challenges, 1)}%` : 'No challenges'],
          ['Set-piece aerial wins / contests', `${n(r.aerial_won)} / ${n(r.aerial_contests)}`],
          ['Set-piece clearances / blocks', `${n(r.clearances)} / ${n(r.blocks)}`]] });
      facets.find(f => f.key === 'creation').facts.push(['Expected assists (supplied shot xG)', n(r.xa, 2)]);
    }
    let chosen;
    if (p.position === 'GK') {
      chosen = [extended ? { key: 'keeping', label: 'Shot-stopping quality and workload',
        text: `${p.name}'s goalkeeper case separates shot-stopping from workload. ${r.model_goal_threat > r.goals_conceded ? 'Conceding less than the modelled threat strengthens the season’s case.' : r.model_goal_threat < r.goals_conceded ? 'Conceding more than the modelled threat limits the case, even if the save count is high.' : 'The modelled threat and goals conceded were level; no above-expectation claim follows.'} The estimate uses conditional scoring threat against a reference keeper. It is a simulation estimate, not FotMob or Opta post-shot xG: shot placement is not measured. Clean sheets remain a shared defensive outcome.`,
        facts: [['Saves / shots faced', `${n(t.saves)} / ${n(r.shots_faced)}`], ['Save percentage', r.shots_faced ? `${n(100 * t.saves / r.shots_faced, 1)}%` : 'No shots faced'],
          ['Conditional model threat / conceded', `${n(r.model_goal_threat, 2)} / ${n(r.goals_conceded)}`], ['Model goals prevented', n(r.model_goal_threat - r.goals_conceded, 2)],
          ['Clean-sheet appearances', `${t.clean_sheets} / ${t.apps}`]] }
        : { key: 'keeping', label: 'Shot-stopping workload', text: `${p.name}'s goalkeeper case rests on saves and clean-sheet appearances rather than attacking output. The saves show the workload faced, while clean sheets describe the shared defensive outcome. Post-shot xG is not measured. Extended shot-threat evidence is unavailable for some or all of this archive, so a goals-prevented claim cannot be verified.`,
          facts: [['Saves / 90', n(per90(t.saves), 2)], ['Clean-sheet appearances', `${t.clean_sheets} / ${t.apps}`]] }, facets.find(x => x.key === 'circulation')];
    } else if (p.position === 'DEF') {
      chosen = [facets.find(x => x.key === 'defending'), ...(extended ? [facets.find(x => x.key === 'duels')] : []), ...facets.filter(x => ['circulation', 'progression', 'creation', 'carrying'].includes(x.key)).sort((a, b) => b.score - a.score).slice(0, 1)];
    } else if (p.position === 'MID') {
      chosen = facets.filter(x => x.key !== 'finishing').sort((a, b) => b.score - a.score).slice(0, 2);
    } else chosen = [facets.find(x => x.key === 'finishing'), ...facets.filter(x => ['creation', 'carrying'].includes(x.key)).sort((a, b) => b.score - a.score).slice(0, 1)];
    const impact = m => p.position === 'GK' && extended ? m.line.role_evidence.model_goal_threat - m.line.role_evidence.goals_conceded
      : p.position === 'GK' ? m.line.saves : p.position === 'DEF' ? m.line.tackles + m.line.interceptions + (extended ? m.line.role_evidence.blocks : 0)
      : m.line.key_passes + (extended ? m.line.role_evidence.progression_passes * .2 + m.line.role_evidence.progression_carries * .5 : 0);
    const proof = record.matches.filter(m => impact(m) >= (p.position === 'GK' && extended ? .8 : p.position === 'GK' || p.position === 'DEF' ? 5 : 3))
      .sort((a, b) => impact(b) - impact(a) || b.id - a.id)[0];
    const paragraphs = chosen.map(x => x.text);
    if (p.position === 'DEF') paragraphs.push(`${p.name}'s clean-sheet record describes a team outcome while on the pitch, not an individual shutout award.${t.reds ? ' Dismissals in the record count against reliability.' : ''} ${extended ? 'The contest and intervention evidence above does not require a league title to count. Defensive errors and open-play aerial contests are not measured.' : 'Aerial duels, blocks and defensive errors are not available across the complete archive, so no strength in those areas is assumed.'}`);
    if (proof) paragraphs.push(`${proof[proof.side]} against ${proof[otherSide(proof.side)]} provides a match-level example: ${p.name} ${p.position === 'GK' ? `made ${count(proof.line.saves, 'save')}` : p.position === 'DEF' ? `recorded ${count(proof.line.tackles, 'tackle')} and ${count(proof.line.interceptions, 'interception')}` : `created ${count(proof.line.key_passes, 'shot')} for team-mates`}. The match finished ${proof.home_goals}-${proof.away_goals}.`);
    return { paragraphs, facets: chosen.map(({ key, label, facts }) => ({ key, label, facts })), evidenceMatch: proof ? `/match/${proof.id}` : null };
  }
  function pointsAudit(p) {
    const parts = Array.isArray(p.breakdown) ? p.breakdown : [];
    const numeric = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
    const valid = parts.length > 0 && parts.every(x => numeric(x.points));
    const total = valid ? parts.reduce((sum, x) => sum + Number(x.points), 0) : null;
    return { available: parts.length > 0, total, published: Number(p.points), reconciled: valid && numeric(p.points) && Math.abs(total - Number(p.points)) < .02, parts };
  }
  function awardComparison(p, ranking) {
    const rival = p.rank === 1 ? ranking[1] : ranking[0];
    if (!rival || !pointsAudit(p).reconciled || !pointsAudit(rival).reconciled) return null;
    const labels = new Set([...(p.breakdown || []).map(x => x.label), ...(rival.breakdown || []).map(x => x.label)]);
    const differences = [...labels].map(label => ({ label, own: Number(p.breakdown.find(x => x.label === label)?.points || 0), rival: Number(rival.breakdown.find(x => x.label === label)?.points || 0) }))
      .map(x => ({ ...x, difference: x.own - x.rival })).filter(x => Math.abs(x.difference) > .01).sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference));
    return { rival: rival.name, margin: Number(p.points) - Number(rival.points), differences };
  }
  function seasonReview(p, record, archive, history) { return seasonProfile(p, record, archive, history).paragraphs; }

  // Cache successful pages immediately, including when a later page fails.
  // Retry reads only missing reports; no Promise.all rejection abandons workers.
  async function readReports(matches, { cache = new Map(), fetchOne, fetchPage, active = () => true,
    progress = () => {}, concurrency = 4, attempts = 3, pause = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
    const ids = new Set(matches.map(m => m.id)), year = Number(matches[0]?.season);
    const valid = d => d?.match && ids.has(d.match.id) && Number(d.match.season) === year
      && Array.isArray(d.home_stats) && Array.isArray(d.away_stats);
    const failures = [];
    const reportProgress = () => progress({ done: matches.filter(m => cache.has(m.id)).length, total: matches.length, failed: failures.length });
    const check = () => { if (!active()) throw new Error('Edition request superseded'); };
    const retry = async work => {
      let last;
      for (let i = 0; i < attempts; i++) {
        check();
        try { return await work(); } catch (e) { last = e; if (!active()) throw e; if (i + 1 < attempts) await pause(200 * 2 ** i); }
      }
      throw last;
    };
    reportProgress();
    let paged = Boolean(fetchPage);
    if (paged && matches.some(m => !cache.has(m.id))) {
      // Old servers do not expose the compact route. Fall back once, not once
      // per page, and still share the successful report cache.
      try {
        const first = await retry(() => fetchPage(0));
        if (!Array.isArray(first.reports)) paged = false;
        else if (first.total !== matches.length || first.reports.some(d => !valid(d))) throw new Error('Archive page does not match the selected season');
        else for (const d of first.reports) cache.set(d.match.id, d);
      } catch (e) { if (!active()) throw e; paged = false; }
    }
    const jobs = paged ? Array.from({ length: Math.ceil(matches.length / 64) }, (_, i) => i * 64) : matches.filter(m => !cache.has(m.id));
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
      while (next < jobs.length) {
        check();
        const job = jobs[next++];
        if (paged && matches.slice(job, job + 64).every(m => cache.has(m.id))) continue;
        try {
          if (paged) {
            const page = await retry(async () => {
              const p = await fetchPage(job);
              if (p.total !== matches.length || !Array.isArray(p.reports) || p.reports.length !== Math.min(64, matches.length - job) || p.reports.some(d => !valid(d))) throw new Error('Incomplete archive page');
              return p;
            });
            for (const d of page.reports) cache.set(d.match.id, d);
          } else {
            const d = await retry(async () => { const d = await fetchOne(job); if (!valid(d) || d.match.id !== job.id) throw new Error(`Invalid report ${job.id}`); return d; });
            cache.set(d.match.id, d);
          }
        } catch (e) { if (!active()) throw e; failures.push({ id: paged ? `page ${job}` : job.id, message: e.message }); }
        reportProgress();
      }
    }));
    check(); reportProgress();
    return { reports: matches.map(m => cache.get(m.id)).filter(Boolean), missing: matches.filter(m => !cache.has(m.id)), failures };
  }

  function matchPublication(m, d, matches, archive = {}) {
    const comp = m.competition === 'Internationals' ? m.stage?.split('·')[0].trim() || 'Internationals'
      : m.competition === 'League' ? m.league : m.competition;
    const ph = phase(m.stage);
    const people = ['home', 'away'].flatMap(side => (d[`${side}_stats`] || [])
      .filter(s => s.source !== 'guest-player').map(s => ({ ...s, side })));
    const goals = (d.events || []).filter(goalEvent).slice().sort((a, b) => a.minute - b.minute);
    const sequenceComplete = goals.filter(e => e.side === 'home').length === m.home_goals && goals.filter(e => e.side === 'away').length === m.away_goals;
    const moments = people.map(p => {
      const game = { ...m, side: p.side, line: p, events: d.events || [] };
      const tie = tieContext(m, m[p.side], archive, matches);
      const event = clutchEvent(game, p, tie);
      const won = ownScore(m, p.side) > ownScore(m, otherSide(p.side));
      const impact = p.goals * 8 + p.assists * 5 + (event?.winner ? 18 : 0) + (event?.lastEqualiser ? 12 : 0)
        + (event?.aggregateWinner ? 35 : 0) + (event?.late ? 12 : 0)
        + (p.position === 'GK' && p.clean_sheet ? p.saves * 4 : 0);
      return { p, game, tie, event, won, impact };
    }).sort((a, b) => b.impact - a.impact || a.p.id - b.p.id);
    const lead = moments[0];
    if (!lead) return null;
    const { p, game, tie, event, won } = lead;
    const team = m[p.side], opponent = m[otherSide(p.side)];
    const keeper = p.position === 'GK' && p.clean_sheet && p.saves >= 7;
    const late = event?.late && (event.winner || event.lastEqualiser || event.aggregateWinner);
    const scoring = { home: 0, away: 0 };
    let deficit = 0;
    if (sequenceComplete) for (const g of goals) { scoring[g.side]++; deficit = Math.max(deficit, scoring[otherSide(p.side)] - scoring[p.side]); }
    const comeback = won && deficit >= 2;
    const dismissal = people.find(x => x.sent_off);
    const creator = p.assists >= 2;
    if (!(ph && ph.key !== 'third' && lead.impact >= 8) && p.goals < 3 && !late && !keeper && !comeback && !creator && !dismissal) return null;
    const knockoutWinner = tie?.winner === team;
    let headline, angle;
    if (comeback) { headline = `${p.name} helps ${team} turn a ${deficit}-goal deficit into victory`; angle = 'The comeback'; }
    else if (event?.aggregateWinner) { headline = `${p.name} breaks ${opponent}'s resistance and sends ${team} through`; angle = 'The deciding moment'; }
    else if (late && event.winner) { headline = `${p.name} leaves it late: ${opponent} beaten in the ${ordinal(event.minute)} minute`; angle = 'Late drama'; }
    else if (late && event.lastEqualiser) { headline = `${p.name} denies ${opponent} at the last`; angle = 'Rescue act'; }
    else if (keeper) { headline = `${p.name} shuts the door on ${opponent}`; angle = 'Between the posts'; }
    else if (ph?.key === 'final' && knockoutWinner) { headline = `${team}'s trophy, ${p.name}'s night`; angle = 'The final'; }
    else if (p.goals >= 3) { headline = `${p.name}'s ${p.goals === 3 ? 'hat-trick' : `${p.goals}-goal haul`}${won ? ` tears through ${opponent}` : ` cannot deliver victory for ${team}`}`; angle = won ? 'The match-winner' : 'In vain'; }
    else if (creator) { headline = `${p.name} pulls the strings against ${opponent}`; angle = 'The creator'; }
    else if (knockoutWinner) { headline = event?.assisted ? `${p.name} supplies the pass, ${team} go through` : `${p.name} helps end ${opponent}'s ${comp} run`; angle = 'Knockout nights'; }
    else if (tie?.winner && tie.winner !== team) { headline = `${p.name}'s contribution cannot save ${team}`; angle = 'The exit'; }
    else { headline = `${p.name} gives ${team} ${won ? 'the edge' : 'a foothold'} against ${opponent}`; angle = ph ? 'The first instalment' : 'Match of the week'; }
    const moment = impactMoment(p, game, archive, matches);
    if (!moment) return null;
    const paragraphs = [moment.text];
    if (comeback) paragraphs.unshift(`${team} were ${deficit} goals behind. By full time they had beaten ${opponent}, with ${p.name} contributing ${[p.goals ? count(p.goals, 'goal') : '', p.assists ? count(p.assists, 'assist') : ''].filter(Boolean).join(' and ')} to the turnaround.`);
    const partner = event && people.find(x => x.side === p.side && x.name === (event.scored ? event.assist : event.player));
    if (partner) paragraphs.push(event.scored
      ? `${partner.name} supplied the final pass for that goal, linking up with ${p.name} to ${event.lastEqualiser ? 'bring the scores level' : event.winner ? 'put the winning goal on the board' : 'finish the move'}.`
      : `${event.player} finished the move. The scorer gets the goal; ${p.name}'s pass created the opening that changed the result.`);
    const relevant = detailsForPlayerContext(p, m, matches);
    if (relevant) paragraphs.push(relevant);
    if (dismissal) paragraphs.push(`${dismissal.name} was sent off for ${m[dismissal.side]}. The dismissal is recorded in the match ledger; the report does not establish that it caused the result.`);
    if (keeper) paragraphs.push(`${opponent} finished without a goal${m.shots ? ` despite ${count(m.shots[p.side === 'home' ? 1 : 0], 'shot')}` : ''}. ${p.name}'s ${count(p.saves, 'save')} kept the clean sheet intact${knockoutWinner && !['final', 'third'].includes(ph?.key) ? ' on the night that secured qualification' : ''}.`);
    if (tie?.twoLegged && /1st leg|first leg/i.test(m.stage || '')) paragraphs.push('This was the first leg. The qualification outcome above describes the completed tie, rather than claiming it was settled on this night.');
    const stage = ph ? `The ${comp} ${ph.label}` : comp;
    const subheading = keeper ? `${count(p.saves, 'save')} and a clean sheet for ${p.name}.`
      : p.goals >= 3 ? `${p.name} scores ${count(p.goals, 'goal')}${won ? ` in ${team}'s win` : ' without a victory to show for it'}.`
      : event?.assisted ? `${p.name}'s pass finds ${event.player}${event.minute ? ` in the ${ordinal(event.minute)} minute` : ''}.`
      : event?.lastEqualiser ? `${p.name}'s ${ordinal(event.minute)}-minute goal earns ${team} a draw.`
      : comeback ? `${team} recover from ${deficit} goals behind.`
      : ph?.key === 'final' && knockoutWinner ? `${team} lift the ${comp} trophy.`
      : knockoutWinner && ph?.key !== 'third' ? `${team} advance at ${opponent}'s expense.`
      : ph?.key === 'third' ? 'The bronze-medal match is settled.' : `${p.name} contributes ${[p.goals ? count(p.goals, 'goal') : '', p.assists ? count(p.assists, 'assist') : ''].filter(Boolean).join(' and ')}.`;
    return { headline, angle, team, standfirst: `${stage}. ${team} ${ownScore(m, p.side)}-${ownScore(m, otherSide(p.side))} ${opponent}. ${subheading}`,
      paragraphs, body: paragraphs.join(' '), players: [p.name, ...(partner ? [partner.name] : [])], subject: p.name,
      subjectId: p.id, matchId: m.id, competition: comp, facts: [
        ['Result', `${m.home} ${m.home_goals}-${m.away_goals} ${m.away}`], ['Stage', m.stage || 'League fixture'],
        [p.name, `${p.goals} G · ${p.assists} A${keeper ? ` · ${p.saves} saves` : ''}`],
        ...(event ? [['Key moment', `${event.minute}′ · ${event.scored ? 'Goal' : 'Assist'}`]] : [])
      ], category: keeper ? 'Players' : ph ? 'Knockouts' : late ? 'Late drama' : 'Players',
      priority: (ph?.weight || 0) * 7 + (late ? 20 : 0) + (comeback ? 25 : 0) + (p.goals >= 3 ? 16 : 0) + (keeper ? 18 : 0) };
  }
  // Match summaries establish form BEFORE the event, not from a future table.
  function detailsForPlayerContext(p, m, matches) {
    if (m.competition !== 'League') return null;
    const team = m[p.side];
    const previous = matches.filter(x => x.competition === 'League' && x.league_idx === m.league_idx && teamSide(x, team)
      && (x.week < m.week || x.week === m.week && x.id < m.id)).sort((a, b) => b.week - a.week || b.id - a.id).slice(0, 5);
    if (previous.length < 3) return null;
    const defeats = previous.filter(x => ownScore(x, teamSide(x, team)) < ownScore(x, otherSide(teamSide(x, team)))).length;
    const wins = previous.filter(x => ownScore(x, teamSide(x, team)) > ownScore(x, otherSide(teamSide(x, team)))).length;
    const won = ownScore(m, p.side) > ownScore(m, otherSide(p.side));
    if (defeats >= 3) return `${team} came into the match with ${count(defeats, 'defeat')} in their previous ${previous.length} league games. ${won ? `${p.name}'s contribution came when a change of direction was needed.` : 'Another result without a win leaves that poor sequence unresolved.'}`;
    if (wins >= 4) return `${team} had won ${wins} of their previous ${previous.length} league games. ${won ? `${p.name} helped keep that momentum going.` : `${opponentName(m, team)} interrupted that run of form.`}`;
    return null;
  }
  const opponentName = (m, team) => m[otherSide(teamSide(m, team))];

  function buildStories({ matches = [], leagues = [], tables = [], archive, transfers = [], transferEvents = [], insights = [], year, details = [], week = null }) {
    matches = matches.filter(m => Number(m.season) === Number(year));
    const seasonMatches = matches;
    if (week != null) matches = matches.filter(m => m.week <= Number(week));
    const metadata = new Map(leagues.map(l => [l.id, l]));
    const clubRegions = new Map();
    for (const l of tables) for (const t of l.table || []) clubRegions.set(t.name, metadata.get(l.league_idx)?.confederation === 'UEFA' ? 'europe' : 'outside');
    const region = m => m.competition === 'Internationals' ? 'global' : m.competition === 'UEFA Champions League' ? 'europe'
      : metadata.get(m.league_idx)?.confederation === 'UEFA' ? 'europe' : 'outside';
    const focus = m => m.competition === 'UEFA Champions League' || (m.competition === 'League' && m.league_idx >= 0 && m.league_idx < 5);
    const stories = [], latest = Math.max(0, ...matches.map(m => m.week));
    const put = s => stories.push({ year: Number(year), week: latest, clubs: [], players: [], ...s });
    // Each result gets one story. Ordinary results remain in the match centre.
    for (const m of matches) {
      const a = m.home_goals, b = m.away_goals, margin = Math.abs(a - b), final = /^(?:World Cup\s*(?:[·:]\s*)?)?Final$/i.test(m.stage || '');
      const goals = a + b;
      if (!final && margin < 4 && goals < 6) continue;
      const archivedWinner = final && m.competition === 'UEFA Champions League' ? archive?.ucl?.final?.winner?.name
        : final && m.stage?.startsWith('World Cup') && archive?.international?.kind === 'World Cup' ? archive.international.winner : null;
      const winner = archivedWinner || (a > b ? m.home : b > a ? m.away : null);
      put({ id: `match-${m.id}`, category: final ? 'Trophies' : 'Big results', region: region(m), league: m.league,
        clubs: [m.home, m.away], matchId: m.id, week: m.week, score: (final ? 100 : 30 + margin * 4 + goals) + (focus(m) ? 25 : 0),
        headline: final ? winner ? a === b ? `${winner} crowned after a ${a}-${b} final` : `${winner} win the final, ${a}-${b}` : `${m.home} and ${m.away} finish the final level at ${a}-${b}`
          : margin >= 4 ? `${winner} score ${Math.max(a, b)} against ${a > b ? m.away : m.home}` : `${goals} goals as ${m.home} meet ${m.away}`,
        body: `${m.home} ${a}-${b} ${m.away}. ${m.stage ? `${m.stage}, ` : ''}${m.league}, week ${m.week}. The sides produced ${m.shots?.[0] ?? 'unavailable'} and ${m.shots?.[1] ?? 'unavailable'} shots, with ${m.xg ? `${n(m.xg[0], 2)}-${n(m.xg[1], 2)} xG` : 'xG unavailable'}.${a === b && archivedWinner ? ` The season archive records ${archivedWinner} as the winner; a shootout score is not available in the match ledger.` : ''}`,
        href: `/match/${m.id}`, source: archivedWinner ? 'Match report and season archive' : 'Match report' });
    }
    // Derive upsets from the table BEFORE each match, never from end-of-season ranks.
    const running = new Map();
    for (const m of matches.filter(m => m.competition === 'League').sort((a, b) => a.week - b.week || a.id - b.id)) {
      const table = running.get(m.league_idx) || new Map(); running.set(m.league_idx, table);
      for (const id of [m.home_team, m.away_team]) if (!table.has(id)) table.set(id, { id, played: 0, pts: 0, gf: 0, ga: 0 });
      const ranked = [...table.values()].sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.id - b.id);
      const home = table.get(m.home_team), away = table.get(m.away_team), a = m.home_goals, b = m.away_goals;
      if (a !== b && home.played >= 8 && away.played >= 8) {
        const win = a > b ? home : away, lose = a > b ? away : home;
        const wr = ranked.indexOf(win) + 1, lr = ranked.indexOf(lose) + 1;
        if (lr <= 4 && wr - lr >= 8 && !stories.some(s => s.id === `match-${m.id}`)) put({
          id: `match-${m.id}`, category: 'Upsets', region: region(m), league: m.league, clubs: [m.home, m.away], matchId: m.id, week: m.week,
          score: 65 + (focus(m) ? 25 : 0), headline: `${a > b ? m.home : m.away} upset a top-four side`,
          body: `${m.home} ${a}-${b} ${m.away}. The winners entered this fixture ${wr}th in ${m.league}; their opponents were ${lr}${lr === 1 ? 'st' : lr === 2 ? 'nd' : lr === 3 ? 'rd' : 'th'}. Both had played at least eight league games.`, href: `/match/${m.id}`, source: 'Result and pre-match table' });
      }
      home.played++; away.played++; home.gf += a; home.ga += b; away.gf += b; away.ga += a;
      home.pts += a > b ? 3 : a === b ? 1 : 0; away.pts += b > a ? 3 : a === b ? 1 : 0;
    }
    const weeklyTables = week == null ? tables : tables.map(l => {
      const played = matches.filter(m => m.competition === 'League' && Number(m.league_idx) === Number(l.league_idx));
      const rows = new Map();
      for (const m of played) for (const side of ['home', 'away']) {
        const name = m[side], gf = ownScore(m, side), ga = ownScore(m, otherSide(side));
        const row = rows.get(name) || { name, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, pts: 0 };
        row.played++; row.gf += gf; row.ga += ga; row.won += Number(gf > ga); row.drawn += Number(gf === ga); row.lost += Number(gf < ga); row.pts += gf > ga ? 3 : gf === ga ? 1 : 0; rows.set(name, row);
      }
      const finalWeek = Math.max(-1, ...seasonMatches.filter(m => m.competition === 'League' && Number(m.league_idx) === Number(l.league_idx)).map(m => m.week));
      return { ...l, champion: Number(week) === finalWeek ? l.champion : null, top_scorer: Number(week) === finalWeek ? l.top_scorer : null,
        table: [...rows.values()].sort((a, b) => b.pts - a.pts || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf) };
    });
    for (const l of weeklyTables) {
      const table = (l.table || []).filter(t => (t.played ?? t.table?.played ?? 0) > 0).map(t => ({ ...t, ...(t.table || {}) }));
      if (!table.length) continue;
      const first = table[0], second = table[1], meta = metadata.get(l.league_idx), european = meta?.confederation === 'UEFA';
      const gap = second ? first.pts - second.pts : null;
      // Outside Europe gets trophies/exceptional campaigns, not routine table fillers.
      if (!european && !l.champion && first.won / first.played < 0.8) continue;
      const fixtures = matches.filter(m => m.competition === 'League' && Number(m.league_idx) === Number(l.league_idx));
      const tableWeek = Math.max(0, ...fixtures.map(m => m.week));
      const before = fixtures.filter(m => m.week < tableWeek), oldPoints = new Map();
      for (const m of before) for (const side of ['home', 'away']) oldPoints.set(m[side], (oldPoints.get(m[side]) || 0) + (ownScore(m, side) > ownScore(m, otherSide(side)) ? 3 : ownScore(m, side) === ownScore(m, otherSide(side)) ? 1 : 0));
      const previousLead = [...oldPoints].sort((a, b) => b[1] - a[1])[0];
      const changed = previousLead && previousLead[0] !== first.name && previousLead[1] > (oldPoints.get(first.name) || 0) && first.pts > (table.find(t => t.name === previousLead[0])?.pts ?? 0);
      if (week != null && !l.champion && !changed && !(second && gap <= 3 && first.played >= 8)) continue;
      put({ id: `table-${l.league_idx}`, week: tableWeek, category: l.champion ? 'Trophies' : 'Title races', region: european ? 'europe' : 'outside', league: l.name,
        clubs: [first.name, ...(second ? [second.name] : [])], score: (l.champion ? 90 : 55) + (l.league_idx < 5 ? 30 : 0),
        headline: l.champion ? `${first.name} take the ${l.name} title` : changed ? `${first.name} move ahead of ${previousLead[0]} in ${l.name}` : `${first.name} and ${second.name}: ${gap === 0 ? 'nothing between them on points' : `just ${count(gap, 'point')} in it`}`,
        body: `${first.name} ${l.champion ? 'finished with' : 'have'} ${count(first.won, 'win')}, ${count(first.drawn, 'draw')} and ${count(first.lost, 'defeat')} from ${first.played} matches, scoring ${first.gf} and conceding ${first.ga}.${second ? ` ${second.name} ${l.champion ? 'finished' : 'are'} ${gap} league points behind.` : ''}${l.top_scorer ? ` ${l.top_scorer.name} led the scoring chart with ${count(l.top_scorer.goals, 'goal')}.` : ''}`,
        href: archive ? `/season/${year}` : `/league/${l.league_idx}`, source: l.champion ? 'Archived final table' : 'Live league table' });
    }
    const reportMap = new Map(details.filter(d => Number(d.match?.season) === Number(year) && (week == null || d.match.week === Number(week))).map(d => [d.match.id, d]));
    for (const d of reportMap.values()) {
      const m = d.match;
      if (!m || Number(m.season) !== Number(year)) continue;
      const article = matchPublication(m, d, matches, archive || {});
      if (article) {
        const generic = stories.findIndex(s => s.id === `match-${m.id}`);
        if (generic >= 0) stories.splice(generic, 1);
        put({ id: `feature-${m.id}`, region: region(m), league: article.competition, clubs: [m.home, m.away], week: m.week,
          score: 75 + article.priority + (focus(m) ? 25 : 0), href: `/match/${m.id}`, source: 'Match events, player ledger and competition bracket', ...article });
      }
      for (const side of ['home', 'away']) for (const s of d[`${side}_stats`] || []) {
        if (s.source === 'guest-player') continue;
        if (s.goals >= 3 && !article) put({ id: `hat-${m.id}-${s.id}`, category: 'Players', region: region(m), league: m.league, clubs: [m[side]], week: m.week,
          score: 75 + s.goals * 3 + (focus(m) ? 25 : 0), headline: `${s.name} scores ${s.goals} for ${m[side]}`,
          body: `${m.home} ${m.home_goals}-${m.away_goals} ${m.away}. ${s.name} scored ${s.goals}, supplied ${count(s.assists, 'assist')} and took ${count(s.shots, 'shot')} in ${s.minutes} minutes, with ${n(s.xg, 2)} xG and a match rating of ${n(s.rating, 2)}.`, href: `/match/${m.id}`, source: 'Player match ledger' });
        if (s.injury_days >= 21) {
          const event = (d.events || []).find(e => e.type === 'injury' && e.player === s.name);
          const productive = s.goals > 0 || s.assists > 0;
          const paragraphs = [`${s.name}'s match for ${m[side]} ended with an injury${event ? ` in the ${ordinal(event.minute)} minute` : ''}. The initial estimate was ${s.injury_days} days out.`,
            `${m.home} ${m.home_goals}-${m.away_goals} ${m.away}.${productive ? ` Before the injury, ${s.name} had ${[s.goals ? `scored ${count(s.goals, 'goal')}` : '', s.assists ? `provided ${count(s.assists, 'assist')}` : ''].filter(Boolean).join(' and ')}.` : ` ${s.name} played ${s.minutes} minutes.`}`,
            'This was the estimate at the time, not a statement of current fitness. The report does not identify a medical diagnosis or a return date.'];
          put({ id: `injury-${m.id}-${s.id}`, matchId: m.id, category: 'Injuries', region: region(m), league: m.competition === 'Internationals' ? m.stage.split('·')[0].trim() : m.league, clubs: [m.home, m.away], players: [s.name], subject: s.name, subjectId: s.id, week: m.week,
            score: 75 + Math.min(s.injury_days, 60) / 3 + (focus(m) ? 25 : 0), headline: `${s.name} injured${productive ? ' after making his mark' : ` against ${m[otherSide(side)]}`}`,
            standfirst: `${m[side]} face an absence after a ${s.injury_days}-day initial injury estimate.`, paragraphs, body: paragraphs.join(' '),
            facts: [['Player', s.name], ['Initial estimate', `${s.injury_days} days`], ['Result', `${m.home} ${m.home_goals}-${m.away_goals} ${m.away}`]],
            href: `/match/${m.id}`, source: 'Recorded injury event and player ledger' });
        }
      }
    }
    // Tournament arcs have a protagonist, a route and an ending. No inferred
    // quotations, historic records or crowd reactions are attached to them.
    if (archive?.world_cup?.scope === 'tournament_only') for (const scorer of archive.world_cup.scorers || []) {
      const games = matches.filter(m => m.competition === 'Internationals' && m.stage?.startsWith('World Cup') && teamSide(m, scorer.nation));
      const last = games.slice().sort((a, b) => (phase(b.stage)?.weight || 0) - (phase(a.stage)?.weight || 0) || b.id - a.id)[0];
      if (!last || phase(last.stage)?.key !== 'final' || scorer.scoring_lead_share !== 1) continue;
      const champion = archive.international?.winner === scorer.nation;
      const evidence = archive.awards?.ballon_dor?.find(p => p.id === scorer.id)?.world_cup_impact;
      const own = [...reportMap.values()].filter(d => games.some(m => m.id === d.match.id)).flatMap(d => ['home', 'away'].flatMap(side => (d[`${side}_stats`] || []).filter(s => s.id === scorer.id).map(s => ({ ...d.match, side, line: s, events: d.events || [] }))));
      const best = own.map(m => impactMoment({ ...scorer, position: 'FWD' }, m, archive, matches)).filter(Boolean).sort((a, b) => b.priority - a.priority)[0];
      const route = games.filter(m => phase(m.stage) && !['final', 'third'].includes(phase(m.stage).key)).sort((a, b) => a.week - b.week || a.id - b.id).map(m => opponentName(m, scorer.nation));
      const paragraphs = [`${scorer.name} finished as the World Cup's outright leading scorer with ${count(scorer.goals, 'goal')}. ${champion ? `${scorer.nation} also took the trophy.` : `${scorer.nation} reached the final, but ${opponentName(last, scorer.nation)} won it ${last.home_goals}-${last.away_goals}.`}`,
        ...(evidence?.expected_nation_rank > 8 ? [`${scorer.nation} entered ${ordinal(evidence.expected_nation_rank)} in the tournament's squad-strength order. A place in the final took them far beyond that starting position.`] : []),
        ...(best ? [best.text] : []), ...(route.length ? [`${scorer.nation} came through knockout ties against ${route.join(', ')} before facing ${opponentName(last, scorer.nation)} in the final.`] : [])];
      put({ id: `wc-arc-${scorer.id}`, category: 'Players', region: 'global', league: 'World Cup', clubs: [scorer.nation], players: [scorer.name], subject: scorer.name, subjectId: scorer.id,
        score: 190, week: last.week, headline: champion ? `${scorer.name} takes the goals and the glory` : `${scorer.name}'s goals take ${scorer.nation} to the brink`,
        angle: 'The tournament story', standfirst: `${scorer.goals} goals. A World Cup final.${champion ? ' A champion to go with the scoring crown.' : ' A scoring crown, but no trophy.'}`,
        paragraphs, body: paragraphs.join(' '), facts: [['Tournament', 'World Cup only'], ['Appearances', scorer.apps], ['Goals', scorer.goals], ['Assists', scorer.assists]], href: `/match/${last.id}`, source: 'Tournament scoring archive and knockout reports' });
    }
    // Give result-led reports their named protagonist when a ledger is present.
    for (const story of stories.filter(s => s.matchId != null && !s.paragraphs)) {
      const d = reportMap.get(story.matchId), m = d?.match;
      if (!m || m.home_goals === m.away_goals) continue;
      const side = m.home_goals > m.away_goals ? 'home' : 'away';
      const p = (d[`${side}_stats`] || []).filter(s => s.source !== 'guest-player' && s.goals + s.assists > 0).sort((a, b) => b.goals * 2 + b.assists - (a.goals * 2 + a.assists))[0];
      if (!p) continue;
      const opponent = m[otherSide(side)], action = [p.goals ? `scored ${count(p.goals, 'goal')}` : '', p.assists ? `supplied ${count(p.assists, 'assist')}` : ''].filter(Boolean).join(' and ');
      const context = story.body;
      Object.assign(story, { subject: p.name, subjectId: p.id, team: m[side], players: [p.name],
        headline: story.category === 'Upsets' ? `${p.name} helps ${m[side]} topple ${opponent}` : `${p.name} leads ${m[side]}'s ${Math.max(m.home_goals, m.away_goals)}-goal victory over ${opponent}`,
        standfirst: story.category === 'Upsets' ? `${m[side]} overturn the pre-match table order.` : `${m[side]} put ${opponent} under pressure with a decisive attacking display.`,
        paragraphs: [`${p.name} ${action} as ${m[side]} beat ${opponent} ${ownScore(m, side)}-${ownScore(m, otherSide(side))}.`, context], body: `${p.name} ${action}. ${context}` });
    }
    // A winless sequence is news in its own right, even without a goal feast.
    if (week != null) for (const m of matches.filter(m => m.week === Number(week) && focus(m) && m.competition === 'League')) {
      for (const side of ['home', 'away']) {
        const team = m[side], recent = matches.filter(x => x.competition === 'League' && x.league_idx === m.league_idx && teamSide(x, team) && (x.week < m.week || x.week === m.week && x.id <= m.id)).sort((a, b) => b.week - a.week || b.id - a.id).slice(0, 5);
        if (recent.length < 5 || recent.some(x => ownScore(x, teamSide(x, team)) > ownScore(x, otherSide(teamSide(x, team))))) continue;
        if (stories.some(s => s.id === `slump-${team}`)) continue;
        const losses = recent.filter(x => ownScore(x, teamSide(x, team)) < ownScore(x, otherSide(teamSide(x, team)))).length;
        if (losses < 3) continue;
        const d = reportMap.get(m.id), p = (d?.[`${side}_stats`] || []).filter(p => p.source !== 'guest-player').sort((a, b) => b.goals + b.assists - a.goals - a.assists)[0];
        const paragraphs = [`${team}'s wait for a league win has stretched to five games after ${ownScore(m, side) < ownScore(m, otherSide(side)) ? 'defeat to' : 'a draw with'} ${m[otherSide(side)]}. The sequence contains ${count(losses, 'defeat')}.`,
          `The latest result was ${m.home} ${m.home_goals}-${m.away_goals} ${m.away}.${p?.goals ? ` ${p.name} scored ${count(p.goals, 'goal')}, but could not end the winless run.` : ''}`];
        put({ id: `slump-${team}`, matchId: m.id, week: m.week, category: 'Form', region: region(m), league: m.league, clubs: [team, m[otherSide(side)]], players: p?.goals ? [p.name] : [], score: 105,
          headline: `${team} go five league games without a win`, angle: 'A season under strain', paragraphs, body: paragraphs.join(' '), href: `/match/${m.id}`, source: 'Five consecutive league results' });
      }
    }
    if (archive?.awards?.ballon_dor?.length && (week == null || Number(week) === Math.max(0, ...seasonMatches.map(m => m.week)))) {
      const p = archive.awards.ballon_dor[0];
      const rival = archive.awards.ballon_dor[1], titles = (archive.leagues || []).filter(l => l.champion?.name === p.club).map(l => l.name);
      const paragraphs = [`${p.name} has won the Ballon d'Or for ${seasonName(year)}${rival ? `, ahead of ${rival.name}` : ''}. The ${p.club} player finishes at the head of the season's 30-player shortlist.`,
        `${p.name}'s club-and-country record ended at ${count(p.goals, 'goal')} and ${count(p.assists, 'assist')}.${titles.length ? ` ${p.club} also won ${titles.join(' and ')}.` : ''}`,
        ...(p.world_cup_impact?.stage && p.world_cup_impact.apps ? [`For ${p.nation}, the summer ended as a ${p.world_cup_impact.stage.toLowerCase()}. The tournament return was ${count(p.world_cup_impact.goals, 'goal')} and ${count(p.world_cup_impact.assists, 'assist')}.`] : [])];
      put({ id: `award-${year}`, category: 'Awards', region: clubRegions.get(p.club) || 'global', league: 'Global awards', clubs: [p.club], players: [p.name, ...(rival ? [rival.name] : [])], subject: p.name, subjectId: p.id, score: 170,
        headline: `${p.name} wins the Ballon d'Or${rival ? ` ahead of ${rival.name}` : ''}`, standfirst: `The individual award crowns ${p.name}'s ${seasonName(year)} season.`, paragraphs, body: paragraphs.join(' '), href: `/awards/ballon/${year}`, source: 'Archived awards and completed season record' });
    }
    for (const t of transferEvents.filter(t => Number(t.year) === Number(year))) {
      const destinationRegion = clubRegions.get(t.to), originRegion = clubRegions.get(t.from);
      const fee = t.fee_m;
      const name = t.player, move = t.kind === 'loan' ? 'joins on loan' : t.kind === 'loan_return' ? 'returns from loan' : t.kind === 'loan_to_buy' ? 'makes the loan permanent' : t.kind === 'exchange' ? 'moves in a player exchange' : 'signs';
      const paragraphs = [`${name} ${move}: ${t.from} → ${t.to}.${fee != null ? ` The recorded ${t.kind === 'loan' ? 'loan ' : ''}fee is ${fee}m.` : 'No separate cash fee is recorded for this transaction.'}`,
        `The transaction record gives the reason: ${t.reason}. This is the simulation's recorded decision, not an agent's quote.`,
        ...(t.agent_fee_m != null ? [`Agent fees were ${t.agent_fee_m}m, separate from the transfer fee.`] : [])];
      put({ id: `deal-${t.id}`, category: 'Transfers', region: destinationRegion || originRegion || 'global', league: 'Transfer market', clubs: [t.from, t.to], players: [name], subject: name, subjectId: t.player_id, team: t.to, week: t.week,
        score: 65 + Math.min(fee || 0, 120) / 3 + (t.kind === 'loan_to_buy' ? 10 : 0),
        headline: `${name} ${move} at ${t.to}${fee ? ` for ${fee}m` : ''}`, standfirst: `${t.from} → ${t.to} · ${t.kind.replaceAll('_', ' ')}`,
        paragraphs, body: paragraphs.join(' '), facts: [['Player', name], ['From', t.from], ['To', t.to], ['Move', t.kind], ['Fee', fee == null ? 'Not recorded' : `${fee}m`]], href: '/transfers', source: t.source || 'Simulation transaction ledger' });
    }
    for (const t of insights.filter(t => Number(t.year) === Number(year) && (week == null || t.week === Number(week)))) {
      const paragraphs = [t.evidence, t.kind === 'transfer_request' ? `${t.player} is still registered with ${t.club}. A request is not a completed transfer, and no buying club or agreed fee is established by it.` : `${t.player}'s contract at ${t.club} has ${t.contract_years} recorded years remaining. This creates a contract decision, not evidence that an exit has been agreed.`,
        'Inside track: simulation-state analysis. This is not an anonymous-source claim or an invented interview.'];
      put({ id: `inside-${t.id}`, category: 'Inside track', region: clubRegions.get(t.club) || 'global', league: 'Transfer market', clubs: [t.club], players: [t.player], subject: t.player, subjectId: t.player_id, week: t.week,
        score: t.kind === 'transfer_request' ? 95 : 70, headline: t.kind === 'transfer_request' ? `${t.player} asks to leave ${t.club}` : `${t.club} face a contract decision over ${t.player}`,
        standfirst: 'Live simulation signal · no confirmed destination', paragraphs, body: paragraphs.join(' '), href: `/player/wp:${t.player_id}`, source: t.source });
    }
    for (const [i, t] of transfers.entries()) {
      if (transferEvents.some(e => Number(e.year) === Number(t.year))) continue;
      if (Number(t.year) !== Number(year)) continue;
      const clubs = [...clubRegions.keys()].filter(c => t.text.includes(`to ${c} (`) || t.text.includes(`-> ${c} (`) || t.text.includes(`by ${c} to `));
      const destination = clubs.find(c => t.text.includes(`to ${c} (`) || t.text.includes(`-> ${c} (`));
      if (!destination) continue; // Do not guess the geography of unstructured logs.
      const fee = Number(t.text.match(/\((\d+)m(?:,|\))/)?.[1] || 0);
      if (fee < 40 && clubRegions.get(destination) === 'outside') continue;
      const name = t.text.split(/ -> | to /)[0].replace(/\s*\([^)]*\)$/, '').trim();
      const loan = /\(loan\)/i.test(t.text), prospect = /prospect/.test(t.text);
      const paragraphs = [`${name} has joined ${destination}${loan ? ' on loan' : fee ? ` in a ${fee}m deal` : ''}. The move is confirmed in the simulated summer ${year} transfer log.`,
        loan ? 'The recorded move is a loan, not a permanent sale. No loan duration or option to buy is included in this entry.' : prospect ? 'The transfer is logged as a prospect signing. A first-team role has not been announced in the retained record.' : fee ? `The ${fee}m fee is the figure recorded by the simulation. The entry does not include a wage agreement or a promised place in the starting lineup.` : 'The entry does not record a cash fee. No wage or contract details have been inferred.'];
      put({ id: `transfer-${year}-${i}`, category: 'Transfers', region: clubRegions.get(destination), league: 'Transfer market', clubs, score: 65 + Math.min(fee, 100) / 5,
        players: [name], subject: name, team: destination, headline: `${destination} ${loan ? 'bring in' : 'sign'} ${name}${loan ? ' on loan' : fee ? ` for ${fee}m` : ''}`,
        standfirst: loan ? `A temporary move for ${name}.` : `${name}'s next chapter is at ${destination}.`, paragraphs, body: paragraphs.join(' '), href: '/transfers', source: 'Transfer log', week: 0 });
    }
    return week == null ? stories : stories.filter(s => Number(s.week) === Number(week));
  }
  function filterStories(stories, f = {}) {
    const newest = Math.max(0, ...stories.map(s => s.week));
    const q = (f.query || '').toLowerCase().trim();
    return stories.filter(s => (f.week == null || Number(s.week) === Number(f.week)) && (!f.region || s.region === f.region) && (!f.league || s.league === f.league)
      && (!f.category || s.category === f.category) && (!f.club || s.clubs.includes(f.club))
      && (!f.player || s.players?.includes(f.player))
      && (!f.recent || s.week >= newest - 3) && (!q || `${s.headline} ${s.body} ${s.league} ${(s.players || []).join(' ')}`.toLowerCase().includes(q)));
  }
  function selectEdition(stories, limit = 9) {
    const sorted = stories.slice().sort((a, b) => b.score - a.score || b.week - a.week || a.id.localeCompare(b.id));
    const picked = [], fixtures = new Set(), subjects = new Set(), categories = new Map(), clubs = new Map();
    const choose = (outside, strict) => sorted.find(s => !picked.includes(s) && (outside == null || (s.region === 'outside') === outside)
      && !(s.matchId != null && fixtures.has(s.matchId)) && !(s.subject && subjects.has(s.subject))
      && (!strict || (categories.get(s.category) || 0) < 2 && s.clubs.every(c => (clubs.get(c) || 0) < 3)));
    while (picked.length < limit) {
      const outside = picked.filter(s => s.region === 'outside').length;
      const wantOutside = (picked.length + 1) % 5 === 0 && outside < Math.floor(limit / 5);
      const s = choose(wantOutside, true) || choose(wantOutside, false) || choose(null, true);
      if (!s) break;
      picked.push(s); if (s.matchId != null) fixtures.add(s.matchId); if (s.subject) subjects.add(s.subject);
      categories.set(s.category, (categories.get(s.category) || 0) + 1);
      s.clubs.forEach(c => clubs.set(c, (clubs.get(c) || 0) + 1));
    }
    return picked;
  }
  function curate(stories, limit = 25) {
    const sorted = stories.slice().sort((a, b) => b.score - a.score || b.week - a.week || a.id.localeCompare(b.id));
    const outside = sorted.filter(s => s.region === 'outside');
    const main = sorted.filter(s => s.region !== 'outside');
    // Up to one major non-European story in each five-story block. If news is
    // sparse, shrink that share instead of inventing stories or filling with scores.
    const quota = Math.min(outside.length, Math.floor(limit / 5), Math.ceil(main.length / 4));
    const selected = main.slice(0, limit - quota);
    for (let i = 0; i < quota; i++) selected.splice(Math.min(4 + i * 5, selected.length), 0, outside[i]);
    return selected;
  }
  function transferSummary(events) {
    const counts = { paid: 0, free: 0, loan: 0, loan_return: 0, exchange: 0, unknown: 0 };
    let fees = 0, agents = 0, signingBonuses = 0, missingFees = 0, missingBonuses = 0;
    for (const t of events) {
      const fee = t.fee_nominal_m ?? t.fee_m;
      const kind = ['loan', 'loan_return', 'exchange'].includes(t.kind) ? t.kind
        : fee == null ? 'unknown' : Number(fee) > 0 ? 'paid' : 'free';
      counts[kind]++;
      if (t.fee_m == null) missingFees++; else fees += Number(t.fee_m);
      if (t.agent_fee_m != null) agents += Number(t.agent_fee_m);
      if (t.signing_bonus_m == null) missingBonuses++; else signingBonuses += Number(t.signing_bonus_m);
    }
    return { counts, fees, agents, signingBonuses, missingFees, missingBonuses, transactions: events.length,
      moves: events.length - counts.loan_return };
  }
  function leagueScoringSummary(data) {
    const ref = data.calibration, observed = data.observed_scoring;
    const measured = Number(observed?.matches) > 0 && Number.isFinite(observed?.goals_per_match);
    return { reference: ref || null, observed: measured ? observed.goals_per_match : null,
      matches: Number(observed?.matches || 0),
      difference: measured && Number(ref?.reference_goals_per_match) > 0
        ? observed.goals_per_match / ref.reference_goals_per_match - 1 : null };
  }
  const api = { aggregateNominees, seasonProfile, seasonReview, domainProfile, pointsAudit, awardComparison, buildStories, filterStories, curate, selectEdition, readReports, competition, seasonName, phase, cupResolution, transferSummary, leagueScoringSummary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FMEditorial = api;
})(typeof window === 'undefined' ? globalThis : window);
