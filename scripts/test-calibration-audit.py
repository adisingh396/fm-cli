import copy
import runpy
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parent
build_module = runpy.run_path(str(HERE / "build-match-environments.py"))
transfer_module = runpy.run_path(str(HERE / "transfer-policy-audit.py"))


class CalibrationTests(unittest.TestCase):
    def fixture(self):
        names = build_module["NAMES"]
        reports = [{"seed": s, "year": y, "archive": {"leagues": [
            {"name": n, "table": [{"played": 10, "gf": 15, "ga": 15}]}
            for n in names]}} for s in range(6) for y in (2026, 2027)]
        targets = {"leagues": [{"league": {"name": n}, "source_file": n,
                               "season": "2025/2026", "table": {"goals": 14, "matches": 5}}
                              for n in names.values()]}
        return reports, targets

    def test_opportunity_rate_uses_exact_tables(self):
        reports, targets = self.fixture()
        result = build_module["build"](reports, targets)
        self.assertEqual(result["baseline_seasons"], 12)
        self.assertAlmostEqual(result["profiles"][0]["possession_rate"], 2.8 / 3)

    def test_duplicate_seed_rejected(self):
        reports, targets = self.fixture()
        with self.assertRaisesRegex(ValueError, "Duplicate seed"):
            build_module["build"](reports + [reports[0]], targets)

    def test_missing_league_rejected(self):
        reports, targets = self.fixture()
        reports[0]["archive"]["leagues"].pop()
        with self.assertRaisesRegex(ValueError, "All five"):
            build_module["build"](reports, targets)

    def test_one_seed_not_enough(self):
        reports, targets = self.fixture()
        with self.assertRaisesRegex(ValueError, "six seeds"):
            build_module["build"](reports[:2], targets)

    def test_unknown_fees_are_not_free_and_renewals_not_transfers(self):
        source = {"window": {}, "retrieved_at": "test", "teams": [{
            "team": {"leagueId": 47}, "transfers": [
                {"direction": "Players in", "playerId": 1, "name": "Unknown", "fee": None},
                {"direction": "Players in", "playerId": 2, "name": "Free",
                 "fee": {"localizedFeeText": "transfer_type_free_transfer"}},
                {"direction": "Players in", "playerId": 3, "name": "Renewal", "contractExtension": True}]}]}
        source["teams"][0]["transfers"].append(copy.deepcopy(source["teams"][0]["transfers"][0]))
        result = transfer_module["reference_audit"](source)["total"]
        self.assertEqual(result["incoming"], 2)
        self.assertEqual(result["kinds"], {"free": 1, "unknown": 1})
        self.assertEqual(result["known_fees"], 1)

    def test_returns_excluded_from_incoming(self):
        result = transfer_module["simulation_audit"]({"seed": 1, "market": {
            "year": 2027, "scope": "summer", "clubs": [{"id": 0, "league_idx": 0}],
            "events": [{"id": 1, "to_id": 0, "kind": "loan_return", "fee_m": None},
                       {"id": 2, "to_id": 0, "kind": "permanent", "fee_m": 0}]}})
        self.assertEqual(result["total"]["incoming"], 1)
        self.assertEqual(result["loan_returns_excluded"], 1)
        self.assertEqual(result["total"]["kinds"], {"free": 1})

    def test_nominal_books_include_bonuses_and_reject_money_leaks(self):
        report = {"seed": 1, "market": {"year": 2027, "scope": "summer",
            "clubs": [{"id": 0, "name": "Seller", "league_idx": 0, "net_spend_m": -10},
                      {"id": 1, "name": "Buyer", "league_idx": 1, "net_spend_m": 13}],
            "events": [{"id": 1, "from_id": 0, "to_id": 1, "kind": "permanent",
                        "fee_m": 9, "fee_nominal_m": 10, "agent_fee_nominal_m": 1,
                        "signing_bonus_nominal_m": 2}]}}
        result = transfer_module["simulation_audit"](report)
        self.assertTrue(result["accounting"]["checked"])
        self.assertEqual(result["accounting"]["net_outflow_nominal_m"], 3)
        report["market"]["clubs"][1]["net_spend_m"] = 12
        with self.assertRaisesRegex(ValueError, "books mismatch"):
            transfer_module["simulation_audit"](report)


if __name__ == "__main__":
    unittest.main()
