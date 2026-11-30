"""Build a sourced UCL reference or compare whole-season validation cohorts.

No server is advanced and no engine/benchmark coefficients are changed.
Scorer thresholds describe frequency; they are not record ceilings.
"""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import re
import statistics


UEFA_STATS = 'https://www.uefa.com/uefachampionsleague/history/seasons/2026/statistics/'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def reference(source, scorer_source, player_sources=()):
    payload = source.get('payload', source)
    if payload.get('details', {}).get('selectedSeason') != '2025/2026':
        raise ValueError('Expected the completed 2025/2026 reference season')
    fixtures, seen = [], set()
    for match in payload.get('fixtures', {}).get('allMatches', []):
        status = match.get('status', {})
        score = re.fullmatch(r'(\d+)\s*-\s*(\d+)', status.get('scoreStr', ''))
        if not status.get('finished') or status.get('cancelled') or not score:
            raise ValueError(f'Unavailable completed result: {match.get("id")}')
        match_id = str(match['id'])
        if match_id in seen:
            raise ValueError(f'Duplicate source fixture: {match_id}')
        seen.add(match_id)
        fixtures.append({'id': match_id, 'round': match.get('round'),
            'home': match['home']['name'], 'away': match['away']['name'],
            'home_id': match['home'].get('id'), 'away_id': match['away'].get('id'),
            'home_goals': int(score[1]), 'away_goals': int(score[2])})
    if len(fixtures) != 189:
        raise ValueError('A completed 36-club reference must contain 189 competition-proper matches')
    team_goals = Counter()
    for match in fixtures:
        for side in ('home', 'away'):
            if match[side + '_id'] is not None:
                team_goals[str(match[side + '_id'])] += match[side + '_goals']
    metrics, metric_routes = {}, {}
    for snapshot in player_sources:
        metric = snapshot['metric']
        metric_routes[metric] = {'source': snapshot.get('source'),
            'status': snapshot.get('status', 'not_recorded'), 'error': snapshot.get('error')}
        top_list = next((row for row in (snapshot.get('payload') or {}).get('TopLists', [])
            if row.get('StatName') == metric), None)
        if top_list is not None:
            metrics[metric] = {row['ParticiantId']: row for row in top_list.get('StatList', [])}
    scorer_payload = scorer_source.get('payload') if scorer_source else None
    lists = (scorer_payload or {}).get('TopLists', [])
    goals_list = next((row for row in lists if row.get('StatName') == 'goals'), None)
    scorers = None
    if goals_list is not None:
        scorers, player_ids = [], set()
        for player in goals_list.get('StatList', []):
            goals = player.get('StatValue')
            if not isinstance(goals, (int, float)) or not math.isfinite(goals) or goals < 0:
                raise ValueError('Missing or invalid source goal value')
            player_id = player.get('ParticiantId')  # Provider spelling.
            if player_id is None or player_id in player_ids:
                raise ValueError('Missing or duplicate source player identity')
            player_ids.add(player_id)
            scorers.append({'id': player_id, 'name': player['ParticipantName'],
                'club': player.get('TeamName'), 'club_id': player.get('TeamId'), 'goals': goals,
                'apps': player.get('MatchesPlayed'), 'minutes': player.get('MinutesPlayed'),
                'penalty_goals': player.get('SubStatValue')})
            result = scorers[-1]
            for metric, field in [('expected_goals', 'xg'), ('total_scoring_att', 'shots_per_90'),
                                  ('goal_assist', 'assists')]:
                row = metrics.get(metric, {}).get(player_id)
                result[field] = row.get('StatValue') if row else None
            result['goals_per_xg'] = goals / result['xg'] if result['xg'] else None
            denominator = team_goals.get(str(player.get('TeamId')))
            result['full_team_season_goals'] = denominator
            result['team_goal_share'] = goals / denominator if denominator else None
        scorers.sort(key=lambda row: (-row['goals'], row['id']))
    goals = sum(m['home_goals'] + m['away_goals'] for m in fixtures)
    return {'schema': 'ucl-season-reference-v1', 'season': '2025/2026',
        'retrieved_at': source.get('retrieved_at'),
        'scope': 'Competition proper: league phase through final; excludes qualification and shootout kicks; provider results include extra time when played.',
        'sources': {'fixtures': source.get('source'),
            'scorers': scorer_source.get('source') if scorer_source else None,
            'official_cross_check': UEFA_STATS, 'player_metrics': metric_routes},
        'matches': len(fixtures), 'goals': goals, 'goals_per_match': goals / len(fixtures),
        'six_plus_goal_matches': sum(m['home_goals'] + m['away_goals'] >= 6 for m in fixtures),
        'four_plus_goal_margin_matches': sum(abs(m['home_goals'] - m['away_goals']) >= 4 for m in fixtures),
        'fixtures': fixtures, 'scorers': scorers,
        'scorer_route_status': 'available' if scorers is not None else 'missing',
        'limits': ['A single reference season is not a historical record-frequency distribution.',
            'FotMob and UEFA assist definitions may differ; no assist totals are merged.',
            'Shots per 90 and xG retain provider rounding; exact shot counts are not reconstructed.',
            'Absent player-metric rows remain null, not zero; team-goal share uses the full team season.',
            'Resolution metadata is not reconstructed for older simulations that did not record extra time or shootout kicks.']}


def season(report):
    micro = report['micro']
    columns = micro['player_columns']
    players = []
    for row in micro['players']:
        if row['scope'] != 'ucl':
            continue
        stats = dict(zip(columns, row['totals']))
        if not all(key in stats for key in ('goals', 'apps', 'minutes', 'shots', 'xg', 'assists')):
            raise ValueError('Missing UCL player ledger columns')
        players.append({'id': row['id'], 'name': row['name'],
            **{key: stats[key] for key in ('goals', 'apps', 'minutes', 'shots', 'xg', 'assists')}})
        players[-1]['shots_per_90'] = stats['shots'] * 90 / stats['minutes'] if stats['minutes'] else None
        players[-1]['goals_per_xg'] = stats['goals'] / stats['xg'] if stats['xg'] else None
    if not players:
        raise ValueError('Missing complete-season UCL player ledger')
    players.sort(key=lambda p: (-p['goals'], p['id']))
    detail = report['archive']['ucl']['detail']
    audit = report.get('ucl_audit', {})
    table = detail['table']
    if len(table) != 36 or len({row['id'] for row in table}) != 36 or any(row['played'] != 8 for row in table):
        raise ValueError('A completed league phase requires 36 unique clubs playing eight matches')
    phase_matches = sum(row['played'] for row in table) // 2
    knockout_matches = sum(2 if tie.get('leg2') else 1 if tie.get('leg1') else 0
        for round in detail['knockout'] for tie in round['teams'])
    matches = phase_matches + knockout_matches
    if matches != 189 or phase_matches != 144:
        raise ValueError(f'Incomplete UCL season: {report["seed"]}/{report["year"]}')
    goals = sum(p['goals'] for p in players)
    team_goals = {row['id']: row['gf'] for row in detail['table']}
    for round in detail['knockout']:
        for tie in round['teams']:
            team_goals[tie['home_id']] += tie['agg_home']
            team_goals[tie['away_id']] += tie['agg_away']
    if sum(team_goals.values()) != goals:
        raise ValueError('UCL team-table/bracket goals do not reconcile with player goals')
    if 'goals' in audit and audit['goals'] != goals:
        raise ValueError('UCL player goals do not reconcile with match goals')
    recorded_shootouts = []
    for round in detail['knockout']:
        for tie in round['teams']:
            if tie.get('resolution') != 'penalties':
                continue
            kicks = tie.get('shootout')
            if (not isinstance(kicks, dict) or any(type(kicks.get(k)) is not int or kicks[k] < 0
                                                 for k in ('home', 'away'))
                    or kicks['home'] == kicks['away'] or tie['agg_home'] != tie['agg_away']
                    or tie.get('extra_time') is not True):
                raise ValueError('Invalid recorded UCL shootout resolution')
            winner = tie['home_id'] if kicks['home'] > kicks['away'] else tie['away_id']
            if tie.get('winner_id') != winner:
                raise ValueError('UCL shootout winner does not match the kick score')
            recorded_shootouts.append(kicks)
    if audit.get('shootouts') is not None and audit['shootouts'] != len(recorded_shootouts):
        raise ValueError('UCL shootout match/bracket counts do not reconcile')
    ranking = report['archive'].get('awards', {}).get('ballon_dor', [])
    club_counts = Counter(p['club'] for p in ranking[:5])
    return {'seed': report['seed'], 'year': report['year'], 'matches': matches,
        'goals': goals, 'xg': sum(p['xg'] for p in players), 'goals_per_match': goals / matches,
        'goals_per_team_season': goals / len(table),
        'top_team_goals': max(team_goals.values()),
        'top_scorer_goals': players[0]['goals'],
        'scorers_15_plus': sum(p['goals'] >= 15 for p in players),
        'scorers_17_plus': sum(p['goals'] >= 17 for p in players),
        'scorers_over_17': sum(p['goals'] > 17 for p in players),
        'leading_scorers': players[:10], 'largest_single_club_top_five': max(club_counts.values(), default=0),
        'team_goals': team_goals,
        'field_status': detail.get('field_status', 'not_recorded'),
        'missing_rated_squads': detail.get('missing_rated_squads'),
        'same_association_phase_matches': audit.get('same_association_phase_matches'),
        'extra_time_matches': audit.get('extra_time_matches'),
        'shootouts': audit.get('shootouts'),
        'six_plus_goal_matches': audit.get('six_plus_goal_matches'),
        'four_plus_goal_margin_matches': audit.get('four_plus_goal_margin_matches')}


def summarize(paths, expected_seasons=None):
    seasons, seen = [], set()
    for path in paths:
        for report in read(path):
            key = (report['seed'], report['year'])
            if key in seen:
                raise ValueError(f'Duplicate seed/year: {key}')
            seen.add(key)
            seasons.append(season(report))
    if not seasons:
        raise ValueError('Empty validation cohort')
    if expected_seasons is not None and len(seasons) != expected_seasons:
        raise ValueError(f'Expected {expected_seasons} complete seasons, found {len(seasons)}')
    total_matches = sum(s['matches'] for s in seasons)
    total_xg = sum(s['xg'] for s in seasons)
    optional_total = lambda key: (sum(s[key] for s in seasons)
        if all(s[key] is not None for s in seasons) else None)
    return {'complete_seasons': len(seasons), 'matches': total_matches,
        'goals_per_match': sum(s['goals'] for s in seasons) / total_matches,
        'xg_per_match': total_xg / total_matches,
        'goals_per_xg': sum(s['goals'] for s in seasons) / total_xg if total_xg else None,
        'goals_per_team_season': statistics.fmean(s['goals_per_team_season'] for s in seasons),
        'mean_top_team_goals': statistics.fmean(s['top_team_goals'] for s in seasons),
        'mean_top_scorer_goals': statistics.fmean(s['top_scorer_goals'] for s in seasons),
        'median_top_scorer_goals': statistics.median(s['top_scorer_goals'] for s in seasons),
        'top_scorer_goals_range': [min(s['top_scorer_goals'] for s in seasons), max(s['top_scorer_goals'] for s in seasons)],
        'mean_scorers_15_plus': statistics.fmean(s['scorers_15_plus'] for s in seasons),
        'mean_scorers_17_plus': statistics.fmean(s['scorers_17_plus'] for s in seasons),
        'seasons_with_multiple_17_plus': sum(s['scorers_17_plus'] > 1 for s in seasons),
        **{key: optional_total(key) for key in ('six_plus_goal_matches', 'four_plus_goal_margin_matches', 'same_association_phase_matches', 'extra_time_matches', 'shootouts')},
        'seasons': seasons}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    build = commands.add_parser('reference')
    build.add_argument('--source', type=Path, required=True)
    build.add_argument('--scorers-source', type=Path)
    build.add_argument('--player-source', nargs='+', type=Path, default=[])
    compare = commands.add_parser('compare')
    compare.add_argument('--before', nargs='+', type=Path, required=True)
    compare.add_argument('--after', nargs='+', type=Path, required=True)
    compare.add_argument('--prodigy', nargs='+', type=Path, default=[])
    compare.add_argument('--reference', type=Path, required=True)
    compare.add_argument('--expected-before-seasons', type=int)
    compare.add_argument('--expected-after-seasons', type=int)
    compare.add_argument('--expected-prodigy-seasons', type=int)
    for command in (build, compare):
        command.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    if args.command == 'reference':
        result = reference(read(args.source), read(args.scorers_source) if args.scorers_source else None,
            [read(path) for path in args.player_source])
    else:
        result = {'reference': read(args.reference), 'before': summarize(args.before, args.expected_before_seasons),
            'after': summarize(args.after, args.expected_after_seasons),
            'limits': 'Normal and prodigy cohorts remain separate. No record cap or forced winners. Field/roster changes alter RNG consumption, so these are cohort comparisons, not identical-match counterfactuals.'}
        if args.prodigy:
            result['prodigy'] = summarize(args.prodigy, args.expected_prodigy_seasons)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'output': str(args.output), 'command': args.command}))


if __name__ == '__main__':
    main()
