"""Offline regression checks for finishing-audit.py."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest
from unittest import mock


spec = importlib.util.spec_from_file_location("finishing_audit", Path(__file__).with_name("finishing-audit.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class FinishingAuditTests(unittest.TestCase):
    def report(self, seed=1, goals=2, xg=1.0):
        return {"seed": seed, "year": 2026, "elite": [
            {"name": "Generic forward", "season_start_profile": {
                "position": "FWD", "attrs": {"shooting": 90, "composure": 85}},
             "competitions": {"league": {"goals": goals, "xg": xg, "shots": 10,
                "apps": 1, "minutes": 90, "assists": 0}, "international": {"goals": 999}}}],
            "archive": {"leagues": []}}

    def test_ratio_uses_sums_not_average_ratios_or_international_goals(self):
        result = module.audit([self.report(), self.report(seed=2, goals=2, xg=4.0)], {"leagues": []})
        self.assertEqual(result["cohort"]["goals"], 4)
        self.assertEqual(result["cohort"]["goals_per_xg"], 0.8)

    def test_cohort_is_selected_before_results_and_excludes_wrong_role(self):
        report = self.report()
        ineligible = copy.deepcopy(report["elite"][0])
        ineligible["name"] = "High scoring midfielder"
        ineligible["season_start_profile"]["position"] = "MID"
        ineligible["competitions"]["league"]["goals"] = 100
        report["elite"].append(ineligible)
        self.assertEqual(module.audit([report], {"leagues": []})["cohort"]["player_seasons"], 1)

    def test_duplicate_world_season_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            module.audit([self.report(), self.report()], {"leagues": []})

    def test_invalid_record_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Invalid league record"):
            module.audit([self.report(xg=float("nan"))], {"leagues": []})

    def test_empty_cohort_has_no_invented_ratio(self):
        report = self.report()
        report["elite"][0]["competitions"]["league"]["apps"] = 0
        self.assertIsNone(module.audit([report], {"leagues": []})["cohort"]["goals_per_xg"])

    def test_rates_use_summed_minutes_and_shots(self):
        first, second = self.report(), self.report(seed=2, goals=1, xg=2.0)
        second["elite"][0]["competitions"]["league"].update(minutes=180, shots=20, apps=3)
        cohort = module.audit([first, second], {"leagues": []})["cohort"]
        self.assertEqual(cohort["goals_per_90"], 1.0)
        self.assertEqual(cohort["goals_per_appearance"], 0.75)
        self.assertEqual(cohort["shots_per_90"], 10.0)
        self.assertEqual(cohort["xg_per_shot"], 0.1)

    def test_observed_leagues_do_not_use_the_post_rollover_club(self):
        report = self.report()
        report["elite"][0].update(world_id=7, next_season_profile={"club": "Next club", "league": "Next league"})
        report["micro"] = {"players": [{"id": 7, "scope": "league", "league_ids": [6],
                                        "club_ids": [12], "full_team_season_goals": 10}]}
        report["archive"]["leagues"] = [{"league_idx": 6, "name": "Observed league"}]
        row = module.audit([report], {"leagues": []})["players"]["Generic forward"]["seasons"][0]
        self.assertEqual(row["observed_leagues"], ["Observed league"])
        self.assertEqual(row["goals_over_full_team_season_goals"], 0.2)

    def test_missing_observed_league_is_not_inferred(self):
        report = self.report()
        report["elite"][0]["next_season_profile"] = {"club": "Next club", "league": "Next league"}
        row = module.audit([report], {"leagues": []})["players"]["Generic forward"]["seasons"][0]
        self.assertNotIn("observed_leagues", row)

    def tail_report(self):
        report = self.report()
        report["archive"]["leagues"] = [{"league_idx": 2, "name": "Bundesliga"},
                                            {"league_idx": 3, "name": "Premier League"}]
        report["micro"] = {"player_columns": ["apps", "minutes", "goals", "assists", "shots", "xg", "key_passes"],
            "players": [{"id": 8, "name": "Not in the elite sample", "scope": "league", "league_ids": [2],
                         "club_ids": [10], "full_team_season_goals": 100, "totals": [30, 2700, 40, 4, 150, 35, 20]},
                        {"id": 9, "name": "Creator", "scope": "league", "league_ids": [2],
                         "club_ids": [10], "full_team_season_goals": 100, "totals": [30, 2500, 2, 21, 30, 3, 120]},
                        {"id": 8, "name": "Not in the elite sample", "scope": "international", "league_ids": None,
                         "totals": [8, 720, 99, 5, 120, 80, 30]}]}
        return report

    def test_tail_evidence_uses_all_league_players_not_elite_or_international(self):
        tail = module.opportunity_tails([self.tail_report()], {"leagues": []})
        season = tail["seasons"][0]
        self.assertEqual(season["top_scorers"][0]["goals"], 40)
        self.assertEqual(season["top_scorers"][0]["goals_over_full_team_season_goals"], .4)
        self.assertEqual(season["top_scorers"][0]["shots_per_90"], 5)
        self.assertEqual(season["top_creators"][0]["assists"], 21)
        self.assertIsNone(season["top_scorers"][0]["penalties"])

    def test_multi_league_totals_are_retained_unsplit_not_assigned_twice(self):
        report = self.tail_report()
        report["micro"]["players"][0]["league_ids"] = [2, 3]
        result = module.opportunity_tails([report], {"leagues": []})
        self.assertEqual(result["unsplit_multi_league_cases"][0]["goals"], 40)
        self.assertEqual(result["seasons"][0]["top_scorers"][0]["goals"], 2)

    def test_tail_audit_marks_absent_ledgers_and_rejects_malformed_totals(self):
        result = module.opportunity_tails([self.report()], {"leagues": []})
        self.assertEqual(result["missing_ledger_seasons"], [{"seed": 1, "year": 2026}])
        report = self.tail_report()
        report["micro"]["players"][0]["totals"].pop()
        with self.assertRaisesRegex(ValueError, "tail ledger"):
            module.opportunity_tails([report], {"leagues": []})

    def test_tail_reference_preserves_metric_scope_and_unobserved_penalties(self):
        reference = {"leagues": [{"league": {"name": "Bundesliga"}, "season": "2025/2026",
            "player_metrics": {"goals": {"leaders": [{"name": "Source scorer", "value": 36}]},
                               "goal_assist": {"leaders": [{"name": "Source creator", "value": 15.0}]}}}]}
        result = module.opportunity_tails([self.tail_report()], reference)
        source = result["references"]["Bundesliga"]
        self.assertEqual(source["season"], "2025/2026")
        self.assertEqual(source["goals"]["leader"]["value"], 36)
        self.assertEqual(source["goal_assist"]["leader"]["value"], 15)
        self.assertIn("provider", source["goal_assist"]["scope"])

    def test_cli_summary_remains_printable_on_windows_legacy_console(self):
        report = self.report()
        report["elite"][0]["name"] = "Creator \u010d"
        with mock.patch("sys.argv", ["audit", "report.json"]), \
             mock.patch.object(Path, "read_text", autospec=True, side_effect=lambda path, **kw:
                               json.dumps({"leagues": []} if path == module.TARGETS else [report])), \
             mock.patch("builtins.print") as printed:
            module.main()
        printed.call_args.args[0].encode("cp1252")


if __name__ == "__main__":
    unittest.main()
