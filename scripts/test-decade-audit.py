"""Offline checks for audit units, reference coverage and missing evidence."""

import importlib.util
import unittest
from pathlib import Path


spec = importlib.util.spec_from_file_location("decade_audit", Path(__file__).with_name("decade-audit.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class AuditTests(unittest.TestCase):
    def test_percentiles_do_not_fill_missing_data(self):
        self.assertIsNone(audit.percentile([], .9))
        self.assertEqual(audit.percentile([1, 3], .5), 2)
        self.assertIsNone(audit.describe([None, float("inf")])["mean"])

    def test_ratio_keeps_missing_and_zero_denominators_unavailable(self):
        self.assertIsNone(audit.ratio(10, None))
        self.assertIsNone(audit.ratio(10, 0))
        self.assertEqual(audit.ratio(0, 4), 0)

    def test_reference_team_units_and_source_scope(self):
        refs = audit.references()
        self.assertEqual(len(refs), 5)
        spain = next(r for name, r in refs.items() if name.replace(" ", "").lower() == "laliga")
        self.assertEqual(spain["season"], "2025/2026")
        self.assertAlmostEqual(spain["team"]["fouls"], 25.17)
        self.assertAlmostEqual(spain["team"]["yellows"], 1612 / 380)
        self.assertTrue(350 < spain["team"]["passes_cmp_per_team"] < 400)
        self.assertTrue(2.5 < spain["team"]["xg"] < 3)

    def test_provider_per90_tables_are_identified(self):
        refs = audit.references()
        for ref in refs.values():
            self.assertIn("per 90", ref["player_metrics"]["total_scoring_att"]["title"])
            self.assertIn("per 90", ref["player_metrics"]["fouls"]["title"])


if __name__ == "__main__":
    unittest.main()
