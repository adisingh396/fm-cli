import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("growth_audit", Path(__file__).with_name("growth-audit.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class GrowthAuditTests(unittest.TestCase):
    def test_histogram_tail(self):
        counts = [0] * 100
        for i in (70, 90, 94, 95, 99):
            counts[i] += 1
        self.assertEqual(audit.histogram_summary(counts),
                         {"count": 5, "90_plus": 4, "95_plus": 2, "99": 1, "max": 99})

    def test_invalid_histogram_is_not_reported_as_zero(self):
        for values in ([], [0] * 99, [-1] * 100, [None] * 100, [True] * 100):
            with self.assertRaises(ValueError):
                audit.histogram_summary(values)

    def test_award_components_must_be_complete_finite_and_reconciled(self):
        row = {"points": 12, "breakdown": [{"points": 15}, {"points": -3}]}
        self.assertEqual(audit.checked_awards([row]), [row])
        for bad in (None, "", "15", float("nan"), float("inf"), True, 5):
            with self.assertRaises(ValueError):
                audit.checked_awards([{**row, "breakdown": [{"points": bad}]}])
        with self.assertRaises(ValueError):
            audit.checked_awards([{"points": 12, "breakdown": []}])

    def test_comparison_matches_keys_not_row_order_or_run_length(self):
        def row(seed, year):
            return {"seed": seed, "year": year, "ovr": {}, "attributes": {}, "record_flags": {}}
        before = {"seasons": [row(17, 2026), row(42, 2026)]}
        after = {"seasons": [row(42, 2026), row(17, 2045), row(17, 2026)]}
        result = audit.compare_snapshots(before, after)
        self.assertEqual(result["matched_seasons"], 2)
        self.assertEqual(result["after_only"], [(17, 2045)])
        self.assertEqual(result["before_only"], [])
        self.assertEqual([(r["seed"], r["year"]) for r in result["seasons"]],
                         [(17, 2026), (42, 2026)])

    def test_country_components_are_merged_not_double_counted(self):
        hist = [0] * 100
        hist[85] = 1
        rows = [{"id": 1, "name": "Fixture", "scope": scope, "totals": [5, 450, goals, 2]}
                for scope, goals in (("world_cup", 10), ("other_international", 13))]
        rows.extend({"id": 1, "name": "Fixture", "scope": scope, "totals": [20, 1800, goals, 2],
                     "league_ids": [0], "full_team_season_goals": 100}
                    for scope, goals in (("league", 50), ("ucl", 17)))
        rows.append({"id": 2, "name": "Creator", "scope": "league", "totals": [34, 3060, 1, 22],
                     "league_ids": [3], "full_team_season_goals": 100})
        report = {"seed": 1, "year": 2030, "population_next": {
            "active": 1, "ovr_histogram": hist, "attributes": {"passing": hist}, "top_players": []},
            "micro": {"players": rows, "player_columns": ["apps", "minutes", "goals", "assists"],
                      "leagues": [], "checked_matches": 2}, "archive": {"awards": {"ballon_dor": []}}}
        result = audit.audit([report])
        entry = result["seasons"][0]["record_flags"]["international_23_goals_review_only"][0]
        self.assertEqual(entry["goals"], 23)
        self.assertEqual(entry["apps"], 10)
        self.assertEqual(result["checked_matches"], 2)
        flags = result["seasons"][0]["record_flags"]
        self.assertEqual(flags["top5_league_50_goals"][0]["team_goal_share"], 0.5)
        self.assertIsNone(flags["ucl_17_goals"][0]["team_goal_share"],
                          "league team goals cannot be the UCL denominator")
        self.assertEqual(flags["bundesliga_above_2019_20_assist_landmark"][0]["name"], "Creator")


if __name__ == "__main__":
    unittest.main()
