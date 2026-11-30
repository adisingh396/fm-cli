"""Separate conditional execution probability from realized finishing variance.

Reads isolated complete-season exports; never advances or edits a server.
These are internal simulator probabilities, not provider xG or post-shot xG.
"""
import argparse
from collections import defaultdict
import json
import math
from pathlib import Path

KINDS = ('open_play', 'penalty', 'delivered_set_piece', 'direct_free_kick')
FIELDS = ('attempts', 'goals', 'xg', 'conditional_goals', 'conditional_variance')
SCOPES = ('league', 'ucl', 'europa', 'world_cup', 'other_international')


def total(rows):
    result = {field: sum(row[field] for row in rows) for field in FIELDS}
    result['expected_execution_over_xg'] = result['conditional_goals'] / result['xg'] if result['xg'] else None
    result['realized_goals_over_xg'] = result['goals'] / result['xg'] if result['xg'] else None
    result['outcome_residual'] = result['goals'] - result['conditional_goals']
    result['conditional_residual_scale'] = (result['outcome_residual'] / math.sqrt(result['conditional_variance'])
                                            if result['conditional_variance'] else None)
    return result


def audit(reports, scope='league'):
    if scope not in SCOPES:
        raise ValueError('Unknown competition scope')
    seen, rows, missing, players = set(), [], [], defaultdict(list)
    all_kinds = defaultdict(list)
    team_cases = []
    for report in reports:
        pair = report['seed'], report['year']
        if pair in seen:
            raise ValueError('Duplicate seed/year')
        seen.add(pair)
        eligible = {p['world_id']: p for p in report['elite']
                    if p.get('season_start_profile', {}).get('position') == 'FWD'
                    and p['season_start_profile'].get('attrs', {}).get('shooting', 0) >= 88
                    and p['season_start_profile']['attrs'].get('composure', 0) >= 80}
        ledger = report.get('micro', {})
        if not ledger.get('player_columns') or not ledger.get('players'):
            missing.append({'seed': pair[0], 'year': pair[1], 'reason': 'missing player ledger'})
            continue
        club_shots, single_club = defaultdict(float), []
        for player in ledger['players']:
            if player['scope'] != scope:
                continue
            values = dict(zip(ledger['player_columns'], player['totals']))
            clubs = player.get('club_ids') or []
            if len(clubs) == 1:
                club_shots[clubs[0]] += values['shots']
                single_club.append((player, values, clubs[0]))
            if player['id'] not in eligible:
                continue
            diagnostic = player.get('shot_execution_audit', {})
            kinds = diagnostic.get('kinds')
            if not isinstance(kinds, list) or len(kinds) != len(KINDS):
                missing.append({'seed': pair[0], 'year': pair[1], 'id': player['id'], 'reason': 'missing conditional shot probabilities'})
                continue
            for kind, data in zip(KINDS, kinds):
                if any(isinstance(data.get(k), bool) or not isinstance(data.get(k), (int, float))
                       or not math.isfinite(data[k]) or data[k] < 0 for k in FIELDS):
                    raise ValueError('Invalid execution diagnostic')
                if (data['goals'] > data['attempts'] or data['conditional_goals'] > data['attempts']
                        or data['conditional_variance'] > data['attempts'] * .25 + 1e-6):
                    raise ValueError('Impossible execution diagnostic')
                all_kinds[kind].append(data)
            combined = total(kinds)
            if (combined['attempts'] != values['shots'] or combined['goals'] != values['goals']
                    or abs(combined['xg'] - values['xg']) > .01):
                raise ValueError('Execution/player ledger does not reconcile')
            record = {'seed': pair[0], 'year': pair[1], 'id': player['id'], 'name': player['name'],
                      'minutes': values['minutes'], 'apps': values['apps'], **combined,
                      'kinds': {name: total([data]) for name, data in zip(KINDS, kinds)}}
            rows.append(record)
            players[player['name']].append(record)
        for player, values, club in single_club:
            if player['id'] in eligible:
                team_cases.append({'seed': pair[0], 'year': pair[1], 'id': player['id'], 'name': player['name'],
                                   'club_id': club, 'shots': values['shots'], 'observed_team_shots': club_shots[club],
                                   'share': values['shots'] / club_shots[club] if club_shots[club] else None})
    return {'scope': f'Instrumented season-start FWD, shooting>=88 and composure>=80; {scope} only',
            'competition': scope,
            'simulation_world_seasons': len(seen), 'player_seasons': len(rows),
            'cohort': total(rows), 'kinds': {kind: total(data) for kind, data in all_kinds.items()},
            'players': {name: {'total': total(data), 'seasons': data} for name, data in players.items()},
            'team_shot_shares': team_cases, 'missing': missing,
            'limits': 'Conditional probabilities are internal diagnostics, not provider xG/xGOT. Residual scale uses sum(p*(1-p)); adaptive match state means this is not an exact fixed-binomial p-value. Team shots use uniquely assigned club ledgers only; multi-club contributions cannot be split here.'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reports', nargs='+', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--scope', choices=SCOPES, default='league')
    args = parser.parse_args()
    def reports():
        for path in args.reports:
            with path.open(encoding='utf8') as stream:
                rows = json.load(stream)
            yield from rows
            del rows
    result = audit(reports(), args.scope)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    print(json.dumps({'cohort': result['cohort'], 'kinds': result['kinds'], 'missing': result['missing'], 'output': str(args.output)}, ensure_ascii=True))


if __name__ == '__main__':
    main()
