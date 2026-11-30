"""Offline checks for benchmark units, evidence integrity and audit parsing."""

import hashlib
import importlib.util
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("season_audit", Path(__file__).with_name("season-benchmark-audit.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class BenchmarkTests(unittest.TestCase):
    def test_player_pass_display_is_completed_then_attempted(self):
        self.assertEqual(audit.parse_score(" 13/17 "), (13, 17))

    def test_missing_metric_stays_missing(self):
        self.assertIsNone(audit.per_game(None, 38))
        self.assertIsNone(audit.per_game({"distribution": {"count": 0}}, 38))
        self.assertEqual(audit.per_game({"distribution": {"mean": 0}}, 38), 0)

    def test_team_season_total_divided_by_team_games_not_league_games(self):
        self.assertAlmostEqual(audit.per_game({"distribution": {"mean": 53.12}}, 38), 53.12 / 38)

    def test_manifest_covers_exact_input_snapshots(self):
        directory = ROOT / "data" / "benchmarks"
        manifest = json.loads((directory / "fotmob-2025-26-manifest.json").read_text(encoding="utf-8"))
        expected = {p.name for p in directory.glob("league-*.json")} | {"transfers-big-five-2025-26.json"}
        self.assertEqual({row["File"] for row in manifest}, expected)
        for row in manifest:
            data = (directory / row["File"]).read_bytes()
            self.assertEqual(row["Bytes"], len(data))
            self.assertEqual(row["SHA256"].lower(), hashlib.sha256(data).hexdigest())

    def test_world_cup_has_unique_group_standings_not_a_false_champion(self):
        targets = json.loads((ROOT / "data/benchmarks/fotmob-2025-26-targets.json").read_text(encoding="utf-8"))
        wc = next(t for t in targets["leagues"] if t["league"]["name"] == "World Cup")
        self.assertEqual(wc["table"]["teams"], 48)
        self.assertEqual(wc["table"]["matches"], 104)
        self.assertIsNone(wc["table"]["champion"])


if __name__ == "__main__":
    unittest.main()
