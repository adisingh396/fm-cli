import copy
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('ucl_audit', Path(__file__).with_name('ucl-validation-audit.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class UclAuditTests(unittest.TestCase):
    def source(self):
        return {'payload': {'details': {'selectedSeason': '2025/2026'}, 'fixtures': {'allMatches': [
            {'id': str(i), 'round': '1', 'home': {'name': 'Home'}, 'away': {'name': 'Away'},
             'status': {'finished': True, 'scoreStr': '2 - 1'}} for i in range(189)]}}}

    def test_reference_uses_match_scores_not_shootout_or_guessed_scorers(self):
        result = module.reference(self.source(), None)
        self.assertEqual(result['matches'], 189)
        self.assertEqual(result['goals'], 567)
        self.assertEqual(result['goals_per_match'], 3)
        self.assertIsNone(result['scorers'])
        self.assertEqual(result['scorer_route_status'], 'missing')

    def test_missing_result_is_not_zero_zero(self):
        source = self.source()
        source['payload']['fixtures']['allMatches'][0]['status']['scoreStr'] = ''
        with self.assertRaises(ValueError):
            module.reference(source, None)

    def test_duplicate_fixture_and_wrong_season_are_rejected(self):
        source = self.source()
        duplicate = copy.deepcopy(source)
        duplicate['payload']['fixtures']['allMatches'][-1]['id'] = '0'
        with self.assertRaises(ValueError):
            module.reference(duplicate, None)
        source['payload']['details']['selectedSeason'] = '2026/2027'
        with self.assertRaises(ValueError):
            module.reference(source, None)

    def test_scorer_minutes_and_penalty_goals_keep_the_provider_scope(self):
        scorers = {'payload': {'TopLists': [{'StatName': 'goals', 'StatList': [{
            'ParticiantId': 42, 'ParticipantName': 'Fixture Forward', 'TeamName': 'Fixture Club',
            'StatValue': 15, 'SubStatValue': 3, 'MatchesPlayed': 11, 'MinutesPlayed': 912}]}]}}
        result = module.reference(self.source(), scorers)
        self.assertEqual(result['scorers'][0]['goals'], 15)
        self.assertEqual(result['scorers'][0]['penalty_goals'], 3)
        self.assertEqual(result['scorers'][0]['minutes'], 912)
        self.assertIsNone(result['scorers'][0]['xg'])
        self.assertIsNone(result['scorers'][0]['assists'])

    def test_shot_rate_is_not_mislabelled_as_an_exact_total(self):
        scorers = {'payload': {'TopLists': [{'StatName': 'goals', 'StatList': [{
            'ParticiantId': 42, 'ParticipantName': 'Fixture Forward', 'TeamId': 1,
            'StatValue': 15, 'MatchesPlayed': 11, 'MinutesPlayed': 912}]}]}}
        metric = {'metric': 'total_scoring_att', 'status': 'available', 'payload': {'TopLists': [{
            'StatName': 'total_scoring_att', 'StatList': [{'ParticiantId': 42, 'StatValue': 5.5}]}]}}
        result = module.reference(self.source(), scorers, [metric])['scorers'][0]
        self.assertEqual(result['shots_per_90'], 5.5)
        self.assertNotIn('shots', result)
        self.assertIsNone(result['team_goal_share'])

    def report(self):
        ties = [{'home_id': 0, 'away_id': 1, 'agg_home': 4, 'agg_away': 2,
                 'leg1': {'home_goals': 2, 'away_goals': 1},
                 'leg2': {'home_goals': 1, 'away_goals': 2}} for _ in range(22)]
        ties.append({'home_id': 0, 'away_id': 1, 'agg_home': 2, 'agg_away': 1,
                     'leg1': {'home_goals': 2, 'away_goals': 1}, 'leg2': None})
        return {'seed': 1, 'year': 2026,
            'micro': {'player_columns': ['goals', 'apps', 'minutes', 'shots', 'xg', 'assists'],
                'players': [{'id': 1, 'name': 'Fixture player', 'scope': 'ucl',
                    'totals': [567, 17, 1530, 1000, 500, 0]}]},
            'archive': {'ucl': {'detail': {'table': [{'id': i, 'played': 8, 'gf': 12}
                for i in range(36)], 'knockout': [{'teams': ties}]}}},
            'ucl_audit': {'goals': 567}}

    def test_complete_team_and_player_ledgers_reconcile_without_a_scorer_cap(self):
        result = module.season(self.report())
        self.assertEqual(result['matches'], 189)
        self.assertEqual(result['goals'], 567)
        self.assertEqual(result['top_scorer_goals'], 567)
        self.assertEqual(sum(result['team_goals'].values()), 567)

    def test_team_or_match_ledger_drift_is_rejected(self):
        report = self.report()
        report['archive']['ucl']['detail']['table'][0]['gf'] += 1
        with self.assertRaisesRegex(ValueError, 'team-table/bracket'):
            module.season(report)
        report = self.report()
        report['ucl_audit']['goals'] += 1
        with self.assertRaisesRegex(ValueError, 'match goals'):
            module.season(report)

    def test_planned_cohort_cannot_pass_from_checkpoint_rows(self):
        with patch.object(module, 'read', return_value=[self.report()]):
            with self.assertRaisesRegex(ValueError, 'Expected 2 complete seasons, found 1'):
                module.summarize(['fixture.json'], expected_seasons=2)
            self.assertEqual(module.summarize(['fixture.json'], expected_seasons=1)['complete_seasons'], 1)

    def test_shootout_goals_never_enter_the_match_or_player_total(self):
        report=self.report()
        tie=report['archive']['ucl']['detail']['knockout'][0]['teams'][-1]
        tie.update(agg_home=1,agg_away=1,leg1={'home_goals':1,'away_goals':1},
                   resolution='penalties',extra_time=True,shootout={'home':4,'away':5},winner_id=1)
        report['micro']['players'][0]['totals'][0]=566
        report['ucl_audit'].update(goals=566,shootouts=1,extra_time_matches=1)
        result=module.season(report)
        self.assertEqual(result['goals'],566)
        self.assertEqual(result['shootouts'],1)
        tie['winner_id']=0
        with self.assertRaisesRegex(ValueError,'kick score'):
            module.season(report)
        tie['winner_id']=1
        tie['shootout']['home']=5
        with self.assertRaisesRegex(ValueError,'Invalid recorded'):
            module.season(report)

    def test_legacy_resolution_counts_remain_unknown(self):
        result=module.season(self.report())
        self.assertIsNone(result['shootouts'])
        self.assertIsNone(result['extra_time_matches'])

    def test_total_played_does_not_hide_unbalanced_individual_schedules(self):
        report = self.report()
        table = report['archive']['ucl']['detail']['table']
        table[0]['played'], table[1]['played'] = 7, 9
        with self.assertRaisesRegex(ValueError, '36 unique clubs playing eight matches'):
            module.season(report)

    def test_duplicate_table_clubs_cannot_pass_a_288_appearance_total(self):
        report = self.report()
        report['archive']['ucl']['detail']['table'][-1]['id'] = 0
        with self.assertRaisesRegex(ValueError, '36 unique clubs playing eight matches'):
            module.season(report)


if __name__ == '__main__':
    unittest.main()
