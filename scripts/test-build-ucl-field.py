import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("ucl_field", Path(__file__).with_name("build-ucl-field.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class FieldCoverageTests(unittest.TestCase):
    def test_labelled_identity_supplement_closes_coverage_without_claiming_published_ratings(self):
        supplement={'players':[{'club':'Club 0'} for _ in range(18)]}
        result=module.build(self.source(),[],estimate_source=supplement)
        self.assertEqual(result['rated_squad_coverage'],0)
        self.assertEqual(result['real_identity_squad_coverage'],1)
        club=result['clubs'][0]
        self.assertEqual(club['coverage'],'real_identity_squad_with_estimated_attributes')
        self.assertIn('NOT published FotMob',club['attribute_provenance'])
        self.assertEqual(club['source_profile_count'],0)

    def source(self):
        return {"details": {"selectedSeason": "2026/2027"}, "table": [{"data": {"table": {
            "all": [{"id": 2000000 + i, "name": f"Club {i}"} for i in range(36)]}}}]}

    def test_generated_profiles_do_not_close_a_missing_squad(self):
        players = [{"gender": "Men's Football", "club": "Club 0", "overall_rating": 80,
                    "edition": "simregen"} for _ in range(18)]
        data = module.build(self.source(), players)
        self.assertEqual(data["rated_squad_coverage"], 0)
        self.assertEqual(data["clubs"][0]["synthetic_profile_count"], 18)

    def test_real_profiles_and_missing_route_are_separate(self):
        players = [{"gender": "Men's Football", "club": "Club 0", "overall_rating": 65,
                    "edition": "fc27"} for _ in range(18)]
        data = module.build(self.source(), players, {2000000: {"squad": {"squad": None}}})
        self.assertEqual(data["rated_squad_coverage"], 1)
        self.assertEqual(data["clubs"][0]["squad_route_status"], "missing")
        self.assertEqual(data["clubs"][0]["observed_squad"], [])

    def test_incomplete_or_duplicate_field_is_rejected(self):
        source = self.source()
        source["table"][0]["data"]["table"]["all"][-1]["id"] = 2000000
        with self.assertRaises(ValueError):
            module.build(source, [])


if __name__ == "__main__":
    unittest.main()
