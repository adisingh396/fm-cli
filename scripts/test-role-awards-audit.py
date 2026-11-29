import importlib.util
import json
from pathlib import Path
import unittest
from unittest import mock

spec = importlib.util.spec_from_file_location("audit", Path(__file__).with_name("role-awards-audit.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class AwardAuditTests(unittest.TestCase):
    def report(self, seed):
        positions = ["GK"] + ["DEF"] * 4 + ["MID"] * 3 + ["FWD"] * 22
        ranking = [{"id": i, "rank": i + 1, "name": f"Player {i}", "position": pos,
                    "club": "Example", "goals": 0, "assists": 0, "points": 30 - i,
                    "breakdown": [{"label": "Example", "detail": "fixture", "points": 30 - i}]}
                   for i, pos in enumerate(positions)]
        return {"seed": seed, "year": 2026, "elite": [],
                "archive": {"year": 2026, "leagues": [],
                            "awards": {"ballon_dor": ranking, "best_xi": ranking[:11]}}}

    def test_deductions_reconcile(self):
        audit.ballot_audit({"points": 3, "breakdown": [{"points": 5}, {"points": -2}]})

    def test_v6_honours_reject_duplicate_double_grant(self):
        player = {"name": "Double winner", "breakdown": [
            {"label": "League title", "points": 35},
            {"label": "UCL run", "points": 90},
            {"label": "Clean-sweep season", "points": 45}]}
        with self.assertRaisesRegex(ValueError, "duplicate.*double"):
            audit.club_honours_audit(player)

    def test_v6_honours_require_recorded_european_participation(self):
        player = {"name": "Unused squad member", "role_evidence": {"ucl": {"apps": 0, "minutes": 0}},
                  "breakdown": [{"label": "Underdog run", "points": 38}]}
        with self.assertRaisesRegex(ValueError, "European participation"):
            audit.club_honours_audit(player)

    def test_v6_honours_budget_scales_with_minutes(self):
        player = {"name": "European substitute", "role_evidence": {"ucl": {"apps": 2, "minutes": 180}},
                  "breakdown": [{"label": "UCL run", "points": 22.5},
                                {"label": "Underdog run", "points": 9.5}]}
        result = audit.club_honours_audit(player)
        self.assertEqual(result["ucl_participation"], .25)
        self.assertEqual(result["european_team_points"], 32)
        player["breakdown"][1]["points"] = 38
        with self.assertRaisesRegex(ValueError, "European participation"):
            audit.club_honours_audit(player)

    def test_v6_honours_missing_evidence_stays_unknown(self):
        result = audit.club_honours_audit({"name": "Legacy", "breakdown": [
            {"label": "UCL run", "points": 90}]})
        self.assertIsNone(result["ucl_participation"])
        self.assertFalse(result["participation_verified"])

    def test_v7_honours_reconstruct_each_competition_minutes(self):
        player = {"name": "Substitute champion", "role_evidence": {
            "league": {"apps": 1, "minutes": 45}, "ucl": {"apps": 8, "minutes": 720}},
            "breakdown": [{"label": "League title", "points": 35 * 45 / 2700},
                          {"label": "UCL run", "points": 90 * 720 / 1080}]}
        result = audit.club_honours_audit(player, "role-and-decisive-evidence-v7")
        self.assertAlmostEqual(result["league_participation"], 45 / 2700)
        self.assertAlmostEqual(result["ucl_participation"], 2 / 3)
        player["breakdown"][0]["points"] = 35
        with self.assertRaisesRegex(ValueError, "league participation"):
            audit.club_honours_audit(player, "role-and-decisive-evidence-v7")

    def test_v7_missing_league_minutes_are_not_inferred_from_club_minutes(self):
        player = {"name": "Legacy", "role_evidence": {"club": {"minutes": 2700}},
                  "breakdown": [{"label": "League title", "points": 35}]}
        result = audit.club_honours_audit(player, "role-and-decisive-evidence-v7")
        self.assertIsNone(result["league_participation"])
        self.assertFalse(result["league_participation_verified"])

    def test_v8_shared_ucl_credit_is_bounded_and_participation_scaled(self):
        player = {"name": "European underdog", "role_evidence": {"ucl": {"apps": 12, "minutes": 1080}},
                  "breakdown": [{"label": "UCL run", "points": 36},
                                {"label": "Underdog run", "points": 15.2}]}
        for version in ("v8", "v9"):
            model = f"role-and-decisive-evidence-{version}"
            result = audit.club_honours_audit(player, model)
            self.assertEqual(result["ucl_participation"], 1)
            self.assertAlmostEqual(result["european_team_points"], 51.2)
            player["breakdown"][0]["points"] = 90
            with self.subTest(version=version), self.assertRaisesRegex(ValueError, "UCL run exceeds"):
                audit.club_honours_audit(player, model)
            player["breakdown"][0]["points"] = 36
            player["breakdown"][1]["points"] = 38
            with self.subTest(version=version), self.assertRaisesRegex(ValueError, "Underdog run exceeds"):
                audit.club_honours_audit(player, model)
            player["breakdown"][1]["points"] = 15.2

    def test_concentration_is_reported_without_club_quota(self):
        report = self.report(17)
        result = audit.summarize([report], {})
        concentration = result["seasons"][0]["club_concentration"]
        self.assertEqual(concentration["top10_clubs"], {"Example": 10})
        self.assertEqual(concentration["largest_top10_club"], 10)
        self.assertEqual(result["mean_largest_top10_club"], 10)

    def test_missing_and_non_finite_are_not_valid_totals(self):
        for value in [None, "2", float("nan"), float("inf"), True]:
            with self.assertRaises(ValueError):
                audit.ballot_audit({"points": 2, "breakdown": [{"points": value}]})

    def test_mismatched_total_rejected(self):
        with self.assertRaises(ValueError):
            audit.ballot_audit({"points": 9, "breakdown": [{"points": 5}]})

    def test_v4_keeper_budget_is_checked_not_just_total_reconciliation(self):
        report = self.report(17)
        keeper = report["archive"]["awards"]["ballon_dor"][0]
        keeper["points"] = 506.66666
        keeper["breakdown"] = [
            {"label": "Club goalkeeper prevention", "detail": "same saved shots", "points": 286.66666},
            {"label": "Club goalkeeper save reliability", "detail": "same saved shots", "points": 220.0},
        ]
        for version in (4, 5, 6, 7, 8, 9):
            report["archive"]["awards"]["model"] = f"role-and-decisive-evidence-v{version}"
            with self.subTest(version=version), self.assertRaisesRegex(ValueError, "keeper.*budget"):
                audit.summarize([report], {})
        report["archive"]["awards"]["model"] = "role-and-decisive-evidence-v3"
        self.assertEqual(audit.summarize([report], {})["complete_seasons"], 1,
                         "Historical pre-fix exports remain readable for comparison")

    def test_assessment_scale_counts_top30_once_and_retains_factor_scale(self):
        result = audit.summarize([self.report(17), self.report(42)], {})
        scale = result["assessment_scale"]
        self.assertEqual(scale["top30_rows"], 60)
        self.assertEqual(scale["best_xi_rows_checked"], 22)
        self.assertEqual(scale["mean_top30_points"], 15.5)
        self.assertEqual(scale["mean_points_by_factor"], {"Example": 15.5})
        self.assertEqual(result["seasons"][0]["assessment_scale"]["top30_points"], 465)

    def midfield_case(self):
        return {"name": "Example creator", "position": "MID", "role_evidence": {
            "club": {"minutes": 2700, "passes_att": 1000, "passes_cmp": 750,
                     "dribbles_att": 0, "dribbles_cmp": 0, "actions": {
                         "pressure_passes_att": 500, "pressure_passes_cmp": 350,
                         "progression_passes": 350, "progression_carries": 0}},
            "international": {"minutes": 0}},
            "breakdown": [{"label": label, "points": points} for label, points in (
                ("Club midfield progression", 63.0), ("Club passing under pressure", 0.0),
                ("Club ball retention", 1.8))]}

    def test_v5_midfield_audit_rejects_reconciled_duplicate_evidence(self):
        row = self.midfield_case()
        row["breakdown"][1]["points"] = 350 * .16 * (.7 - .5) / .22
        row["points"] = sum(part["points"] for part in row["breakdown"])
        audit.ballot_audit(row)
        with self.assertRaisesRegex(ValueError, "possession.*credit"):
            audit.midfield_possession_audit(row)
        row["breakdown"][1]["points"] = 0
        self.assertEqual(audit.midfield_possession_audit(row)["club"]["total"], 64.8)

    def test_v5_missing_or_invalid_midfield_counters_fail_closed(self):
        for mutation in (lambda r: r.pop("role_evidence"),
                         lambda r: r["role_evidence"]["club"].pop("passes_cmp"),
                         lambda r: r["role_evidence"]["club"]["actions"].update(progression_passes=True),
                         lambda r: r["role_evidence"]["club"].update(minutes=-1)):
            row = self.midfield_case()
            mutation(row)
            with self.assertRaises(ValueError):
                audit.midfield_possession_audit(row)

    def test_v5_summary_checks_each_unique_midfielder_in_ballot_or_xi(self):
        report = self.report(17)
        for version in (5, 6, 7):
            report["archive"]["awards"]["model"] = f"role-and-decisive-evidence-v{version}"
            with self.subTest(version=version), mock.patch.object(audit, "midfield_possession_audit", return_value={}) as check:
                result = audit.summarize([report], {})
            self.assertEqual(check.call_count, 3)
            self.assertEqual(len(result["midfield_possession_cases"]), 3)

    def test_ledger_fingerprint_ignores_rollover_metadata_not_player_totals(self):
        import copy
        report = self.report(17)
        report["micro"] = {"checked_matches": 1, "league_columns": ["goals"],
                           "leagues": [{"name": "Example", "totals": [2]}],
                           "player_columns": ["goals", "shots"],
                           "players": [{"id": 1, "scope": "league", "totals": [2, 5],
                                        "age_after_rollover": 25}]}
        other = copy.deepcopy(report)
        other["micro"]["players"][0]["age_after_rollover"] = 26
        before = audit.summarize([report], {})
        after = audit.summarize([other], {})
        same = audit.compare(before, after)["paired_aggregate_ledgers"][0]
        self.assertTrue(same["identical"])
        other["micro"]["players"][0]["totals"][0] = 3
        after = audit.summarize([other], {})
        self.assertFalse(audit.compare(before, after)["paired_aggregate_ledgers"][0]["identical"])
        unavailable = audit.compare(audit.summarize([self.report(17)], {}), before)
        self.assertIsNone(unavailable["paired_aggregate_ledgers"][0]["identical"])

    def test_only_common_seed_years_are_paired(self):
        b = {"seasons": [{"seed": 17, "year": 2026, "top30_positions": {"FWD": 30}},
                          {"seed": 42, "year": 2026, "top30_positions": {"FWD": 30}}]}
        a = {"seasons": [{"seed": 17, "year": 2026, "top30_positions": {"FWD": 25, "DEF": 3, "MID": 2}},
                          {"seed": 91, "year": 2027, "top30_positions": {"FWD": 30}}]}
        result = audit.compare(b, a)
        self.assertEqual(result["paired_complete_seasons"], 1)
        self.assertEqual(result["before_only"], [[42, 2026]])
        self.assertEqual(result["after_only"], [[91, 2027]])
        self.assertEqual(result["paired_position_deltas"][0]["after_minus_before"],
                         {"GK": 0, "DEF": 3, "MID": 2, "FWD": -5})

    def test_grouped_cli_never_pools_prodigy_with_normal(self):
        documents = {"fotmob-2025-26-targets.json": {"leagues": []},
                     "before.json": [self.report(17)], "after.json": [self.report(17)],
                     "after2.json": [self.report(42)], "holdout.json": [self.report(91)],
                     "prodigy.json": [self.report(17)]}
        with mock.patch("sys.argv", ["audit", "--before", "before.json", "--after", "after.json", "after2.json",
                                    "--holdout", "holdout.json", "--prodigy", "prodigy.json", "--output", "out.json"]), \
             mock.patch.object(Path, "read_text", autospec=True,
                               side_effect=lambda path, **kw: json.dumps(documents[path.name])), \
             mock.patch.object(Path, "write_text", autospec=True) as write, \
             mock.patch("builtins.print"):
            audit.main()
        result = json.loads(write.call_args.args[1])
        self.assertEqual(result["after"]["complete_seasons"], 2)
        self.assertEqual(result["holdout"]["complete_seasons"], 1)
        self.assertEqual(result["normal"]["complete_seasons"], 3)
        self.assertEqual(result["prodigy"]["complete_seasons"], 1)
        self.assertEqual(result["comparison"]["paired_complete_seasons"], 1)
        self.assertEqual(result["normal_comparison"]["paired_complete_seasons"], 1)

    def test_cli_compares_all_normal_pairs_from_separate_baseline_files(self):
        documents = {"fotmob-2025-26-targets.json": {"leagues": []},
                     "b1.json": [self.report(17)], "b2.json": [self.report(42)],
                     "main.json": [self.report(17)], "holdout.json": [self.report(42)]}
        with mock.patch("sys.argv", ["audit", "--before", "b1.json", "b2.json", "--after", "main.json",
                                    "--holdout", "holdout.json", "--output", "out.json"]), \
             mock.patch.object(Path, "read_text", autospec=True,
                               side_effect=lambda path, **kw: json.dumps(documents[path.name])), \
             mock.patch.object(Path, "write_text", autospec=True) as write, \
             mock.patch("builtins.print"):
            audit.main()
        result = json.loads(write.call_args.args[1])
        self.assertEqual(result["normal_comparison"]["paired_complete_seasons"], 2)
        self.assertEqual(result["normal_comparison"]["before_only"], [])
        self.assertEqual(result["inputs"]["before"], ["b1.json", "b2.json"])

    def test_report_iterator_loads_one_file_at_a_time(self):
        with mock.patch.object(audit, "read_reports", side_effect=lambda paths: [str(paths[0])]) as read:
            rows = audit.iter_reports(["a.json", "b.json"])
            self.assertEqual(read.call_count, 0)
            self.assertEqual(next(rows), "a.json")
            self.assertEqual(read.call_count, 1)
            self.assertEqual(next(rows), "b.json")
            self.assertEqual(read.call_count, 2)

    def test_duplicate_normal_seed_year_and_empty_exports_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "Duplicate seed/year"):
            audit.summarize([self.report(17), self.report(17)], {})
        with mock.patch.object(Path, "read_text", return_value="[]"):
            with self.assertRaisesRegex(ValueError, "nonempty complete-season"):
                audit.read_reports([Path("empty.json")])


if __name__ == "__main__":
    unittest.main()
