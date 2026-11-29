import copy
import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location('execution_audit', Path(__file__).with_name('execution-audit.py'))
audit=importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class ExecutionAuditTests(unittest.TestCase):
    def report(self):
        kinds=[{'attempts': 10, 'goals': 3, 'xg': 2, 'conditional_goals': 2.2, 'conditional_variance': 1.5}]
        kinds += [{k: 0 for k in audit.FIELDS} for _ in range(3)]
        return {'seed':17, 'year':2026, 'elite':[{'world_id':1, 'name':'Example',
            'season_start_profile':{'position':'FWD','attrs':{'shooting':90,'composure':85}}}],
            'micro':{'player_columns':['apps','minutes','goals','shots','xg'], 'players':[
                {'id':1, 'name':'Example','scope':'league','club_ids':[2],
                 'totals':[1,90,3,10,2], 'shot_execution_audit':{'kinds':kinds}},
                {'id':2, 'name':'Teammate','scope':'league','club_ids':[2], 'totals':[1,90,0,20,1]}]}}

    def test_expected_execution_and_realized_outcomes_are_separate(self):
        result=audit.audit([self.report()])
        self.assertEqual(result['cohort']['expected_execution_over_xg'],1.1)
        self.assertEqual(result['cohort']['realized_goals_over_xg'],1.5)
        self.assertAlmostEqual(result['cohort']['outcome_residual'],.8)
        self.assertEqual(result['team_shot_shares'][0]['share'],1/3)

    def test_missing_diagnostic_is_missing_not_zero_or_inferred_from_xg(self):
        report=self.report()
        report['micro']['players'][0].pop('shot_execution_audit')
        result=audit.audit([report])
        self.assertEqual(len(result['missing']),1)
        self.assertIsNone(result['cohort']['expected_execution_over_xg'])

    def test_international_goals_are_not_added_to_league_execution(self):
        report=self.report()
        row=copy.deepcopy(report['micro']['players'][0])
        row.update(scope='world_cup',totals=[8,720,99,100,80])
        report['micro']['players'].append(row)
        self.assertEqual(audit.audit([report])['cohort']['goals'],3)

    def test_competition_scopes_do_not_mix_league_and_european_shots(self):
        report=self.report()
        row=copy.deepcopy(report['micro']['players'][0])
        row['scope']='ucl'
        row['totals'][2]=2
        row['shot_execution_audit']['kinds'][0]['goals']=2
        report['micro']['players'].append(row)
        result=audit.audit([report], 'ucl')
        self.assertEqual(result['cohort']['goals'],2)
        self.assertEqual(result['competition'],'ucl')
        self.assertEqual(result['player_seasons'],1)
        self.assertEqual(audit.audit([report])['cohort']['goals'],3)
        with self.assertRaisesRegex(ValueError,'Unknown competition'):
            audit.audit([report], 'club_and_country')

    def test_malformed_or_unreconciled_probability_records_fail(self):
        for field, value in [('conditional_goals',11),('conditional_variance',3),('xg',3),('goals',4)]:
            report=self.report()
            report['micro']['players'][0]['shot_execution_audit']['kinds'][0][field]=value
            with self.assertRaises(ValueError):
                audit.audit([report])

    def test_ratio_pools_sums_and_rejects_duplicate_world_seasons(self):
        first=self.report()
        second=self.report()
        second['seed']=42
        second['micro']['players'][0]['totals'][4]=4
        second['micro']['players'][0]['shot_execution_audit']['kinds'][0]['xg']=4
        self.assertAlmostEqual(audit.audit([first,second])['cohort']['expected_execution_over_xg'],4.4/6)
        with self.assertRaisesRegex(ValueError,'Duplicate'):
            audit.audit([first,first])


if __name__=='__main__':
    unittest.main()
