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

    def test_missing_and_non_finite_are_not_valid_totals(self):
        for value in [None, "2", float("nan"), float("inf"), True]:
            with self.assertRaises(ValueError):
                audit.ballot_audit({"points": 2, "breakdown": [{"points": value}]})

    def test_mismatched_total_rejected(self):
        with self.assertRaises(ValueError):
            audit.ballot_audit({"points": 9, "breakdown": [{"points": 5}]})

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

    def test_duplicate_normal_seed_year_and_empty_exports_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "Duplicate seed/year"):
            audit.summarize([self.report(17), self.report(17)], {})
        with mock.patch.object(Path, "read_text", return_value="[]"):
            with self.assertRaisesRegex(ValueError, "nonempty complete-season"):
                audit.read_reports([Path("empty.json")])


if __name__ == "__main__":
    unittest.main()
