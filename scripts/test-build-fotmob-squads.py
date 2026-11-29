import csv
import importlib.util
import io
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('squads', ROOT/'scripts/build-fotmob-squads.py')
squads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(squads)


class SquadEstimates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sources = [json.loads((ROOT/f'data/benchmarks/ucl-completion-{club}-fotmob-source.json').read_text(encoding='utf8'))
                       for club in ['slovan','sabah']]
        with (ROOT/'data/players.csv').open(encoding='utf-8-sig',newline='') as f:
            cls.baseline = list(csv.DictReader(f))
        cls.result = squads.build(cls.sources,cls.baseline)

    def test_observations_and_estimates_remain_separate(self):
        for player in self.result['players']:
            self.assertIn('NOT published',player['attribute_provenance'])
            self.assertIn('engine_estimate',player)
            self.assertTrue(player['source'].startswith('https://www.fotmob.com/'))
            self.assertIn('birthdate',player)
        self.assertEqual(sum(len(s['players']) for s in self.sources),len(self.result['players'])+len(self.result['excluded']))

    def test_both_real_identity_squads_have_depth(self):
        for source in self.sources:
            members=[p for p in self.result['players'] if p['team_id']==source['team_id']]
            self.assertGreaterEqual(len(members),18)
            self.assertTrue(any(p['engine_estimate']['position']=='GK' for p in members))
        self.assertEqual(len({p['id'] for p in self.result['players']}),len(self.result['players']))

    def test_null_measurements_are_not_relabelled_as_observed(self):
        for source in self.sources:
            for original in source['players']:
                player=next((p for p in self.result['players'] if p['id']==original['id']),None)
                if player:
                    for key in ['preferred_foot','market_value','height','league','percentiles']:
                        self.assertEqual(player.get(key),original.get(key))

    def test_saved_outputs_are_reproducible(self):
        stored=json.loads((ROOT/'data/benchmarks/fotmob-squad-estimates.json').read_text(encoding='utf8'))
        self.assertEqual(self.result,stored)
        stored_csv=(ROOT/'data/fotmob-squad-estimates.csv').read_text(encoding='utf8').replace('\r\n','\n')
        self.assertEqual(squads.engine_csv(self.result).replace('\r\n','\n'),stored_csv)

    def test_csv_contains_full_loader_attributes_not_only_headline_columns(self):
        rows=list(csv.DictReader(io.StringIO(squads.engine_csv(self.result))))
        for row in rows:
            self.assertEqual(row['edition'],'fotmob_estimate')
            for attrs in squads.GROUPS.values():
                for attr in attrs:
                    self.assertTrue(8<=int(row[attr])<=95)
        with self.assertRaises(ValueError):
            squads.position({'id':123,'position':None})


if __name__=='__main__':
    unittest.main()
