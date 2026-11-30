"""Build explicit engine estimates from verified identities, never source attributes.

User-approved 2026-11-29. Missing measurements remain null in the source JSON.
The engine CSV is a separate, inspectable model projection, not FotMob ratings.
"""
import argparse
import csv
import io
import json
import math
import statistics
from pathlib import Path

GROUPS = {
    'pace': ['movement_acceleration','movement_sprint_speed'],
    'shooting': ['attacking_finishing','power_shot_power','power_long_shots','attacking_volleys'],
    'passing': ['attacking_short_passing','skill_long_passing','mentality_vision','attacking_crossing'],
    'dribbling': ['skill_dribbling','skill_ball_control','movement_agility','movement_balance'],
    'defending': ['defending_standing_tackle','defending_sliding_tackle','mentality_interceptions','defending_awareness'],
    'physicality': ['attacking_heading_accuracy','power_strength','power_stamina','mentality_composure'],
    'goalkeeping': ['goalkeeping_diving','goalkeeping_handling','goalkeeping_kicking','goalkeeping_reflexes','goalkeeping_positioning'],
}
ATTRS = list(GROUPS)[:-1]


def position(row):
    key = (row.get('position') or {}).get('key') or (row.get('position') or {}).get('label', '').lower()
    if 'keeper' in key:
        return 'GK'
    if 'back' in key or key == 'defender':
        return 'CB'
    if any(k in key for k in ['striker', 'winger', 'attacker', 'forward']):
        return 'ST'
    if 'midfield' in key:
        return 'CM'
    raise ValueError(f'Unknown sourced position: {row["id"]}')


def build(sources, baseline):
    priors = {}
    for pos in ['GK', 'CB', 'CM', 'ST']:
        group = [r for r in baseline if r.get('edition') != 'simregen'
                 and r.get('gender') == "Men's Football"
                 and position({'id': 'prior', 'position': {'key': (
                     'keeper' if r['position'] == 'GK' else 'centerback' if r['position'] in ['CB','LB','RB','LWB','RWB']
                     else 'striker' if r['position'] in ['ST','CF','LW','RW'] else 'midfielder')}}) == pos
                 and 60 <= float(r.get('overall_rating') or 0) <= 75]
        if not group:
            raise ValueError(f'No measured role prior for {pos}')
        overall_prior = statistics.median(float(r['overall_rating']) for r in group)
        priors[pos] = {a: statistics.median([float(r[a]) for r in group if r.get(a)] or [overall_prior])
                       for a in [*ATTRS, *[a for members in GROUPS.values() for a in members]]}
        priors[pos]['overall'] = overall_prior
    players, seen, excluded = [], set(), []
    for source in sources:
        for p in source['players']:
            if p.get('team_id') != source['team_id']:
                excluded.append({'id': p['id'], 'reason': 'profile current team differs from roster/match source'})
                continue
            if p['id'] in seen:
                raise ValueError('Duplicate FotMob player identity')
            seen.add(p['id'])
            if not p.get('birthdate') or not p.get('country') or not p.get('name'):
                raise ValueError(f'Incomplete identity: {p["id"]}')
            pos = position(p)
            prior = priors[pos]
            market = p.get('market_value')
            # No one-match rating is used to infer ability. Market value is a
            # noisy generic prior, shrunk toward the measured role population.
            base = (58 + 8 * math.log10(max(market, 50000) / 100000)) if market else prior['overall'] - 8
            stats = {s['localizedTitleId']: s['value'] for s in (p.get('league') or {}).get('stats') or []}
            minutes = stats.get('minutes_played', 0)
            rating = stats.get('rating')
            adjustment = (rating - 6.7) * 3 * min(minutes / 900, 1) if rating is not None else 0
            overall = min(85, max(40, base + adjustment))
            attrs = {a: round(min(95, max(8, prior[a] + overall - prior['overall']))) for a in ATTRS}
            pct = {x['key']: x['value'] for x in (p.get('percentiles') or {}).get('items', [])}
            for key, attr in [('chances_created','passing'), ('defensive_actions','defending'), ('shot_attempts','shooting')]:
                if key in pct:
                    attrs[attr] = round(min(95, max(8, attrs[attr] + (pct[key] - .5) * 8)))
            detailed = {a: round(min(95,max(8,prior[a] + overall - prior['overall'])))
                        for members in GROUPS.values() for a in members}
            for key,members in GROUPS.items():
                if key in attrs:
                    delta = attrs[key] - (prior.get(key,overall) + overall - prior['overall'])
                    for a in members:
                        detailed[a] = round(min(95,max(8,detailed[a] + delta)))
            for a in GROUPS['goalkeeping']:
                detailed[a] = round(min(95,max(8,overall + (pct.get('save_percentage',.5)-.5)*8))) if pos=='GK' else 8
            players.append({**p, 'club': source['club'], 'league_name': source['league_name'],
                'engine_estimate': {'position': pos, 'overall_rating': round(overall), **attrs,
                    **detailed},
                'attribute_provenance': 'estimated from FotMob observations plus measured role priors; NOT published player attributes'})
    return {'schema': 'fotmob-identity-engine-estimates-v1', 'retrieved_at': '2026-11-29',
        'consent': 'User explicitly approved labelled engine attribute estimates on 2026-11-29',
        'model': {'name': 'market-and-role-prior-v1', 'role_priors': priors,
                  'limitations': 'Not a calibrated attribute provider. Null measurements stay null; engine imputations are estimates, including foot/height where missing.'},
        'sources': [{k:v for k,v in s.items() if k!='players'} for s in sources],
        'players': players, 'excluded': excluded}


def engine_csv(data):
    columns = ['common_name','overall_rating','position','club','league','gender','edition','birthdate','nationality',*ATTRS,
               *[a for members in GROUPS.values() for a in members], 'preferred_foot','height_cm']
    out = io.StringIO(newline='')
    writer = csv.DictWriter(out, fieldnames=columns,lineterminator='\n')
    writer.writeheader()
    for p in data['players']:
        e = p['engine_estimate']
        row = {k:e[k] for k in ['overall_rating','position',*ATTRS,*[a for members in GROUPS.values() for a in members]]}
        row.update(common_name=p['name'], club=p['club'], league=p['league_name'], gender="Men's Football",
                   edition='fotmob_estimate', birthdate=p['birthdate'][:10], nationality=p['country'],
                   preferred_foot=p.get('preferred_foot') or '', height_cm=p.get('height') or '')
        writer.writerow(row)
    return out.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, nargs='+', required=True)
    parser.add_argument('--baseline', type=Path, default=Path('data/players.csv'))
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--csv-output', type=Path, required=True)
    args = parser.parse_args()
    with args.baseline.open(encoding='utf-8-sig', newline='') as f:
        result = build([json.loads(p.read_text(encoding='utf8')) for p in args.source], list(csv.DictReader(f)))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
    args.csv_output.write_text(engine_csv(result), encoding='utf8')
    print(json.dumps({'players':len(result['players']), 'excluded':result['excluded']}))
