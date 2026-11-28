import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("transfer_audit", Path(__file__).with_name("transfer-policy-audit.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class TransferAuditTests(unittest.TestCase):
    def source(self, *events):
        return {"window": {"from": "2025-07-01", "to": "2026-06-30"}, "retrieved_at": "2026-11-25",
                "teams": [{"team": {"leagueId": 47}, "transfers": list(events)}]}

    def event(self, **overrides):
        return {"direction": "Players in", "name": "Example", "playerId": 1,
                "fromClubId": 10, "toClubId": 20, "transferDate": "2025-08-01",
                "fee": {}, **overrides}

    def test_unknown_fee_is_not_free_and_estimate_is_not_disclosed(self):
        result = audit.reference_audit(self.source(self.event(amountEuroEstimated=20_000_000)))
        self.assertEqual(result["total"]["kinds"], {"unknown": 1})
        self.assertEqual(result["total"]["known_fees"], 0)
        self.assertEqual(result["total"]["known_spend_m"], 0)

    def test_loans_free_moves_renewals_and_duplicate_source_rows(self):
        loan = self.event(onLoan=True, fee={"value": 2_000_000})
        free = self.event(playerId=2, fee={"localizedFeeText": "free_transfer"})
        renewal = self.event(playerId=3, contractExtension=True)
        outgoing = self.event(playerId=4, direction="Players out")
        result = audit.reference_audit(self.source(loan, loan, free, renewal, outgoing))["total"]
        self.assertEqual(result["incoming"], 2)
        self.assertEqual(result["kinds"], {"free": 1, "loan": 1})
        self.assertEqual(result["known_spend_m"], 2)

    def report(self):
        return {"seed": 17, "market": {"year": 2027, "scope": "fixture summer",
                "clubs": [{"id": 0, "name": "Seller", "league_idx": 0, "net_spend_m": -10},
                          {"id": 1, "name": "Buyer", "league_idx": 1, "net_spend_m": 13}],
                "events": [{"id": 1, "player": "Example", "from_id": 0, "to_id": 1,
                            "to_league_idx": 1, "kind": "permanent", "fee_m": 9,
                            "fee_nominal_m": 10, "agent_fee_nominal_m": 2,
                            "signing_bonus_nominal_m": 1}]}}

    def test_nominal_books_reconcile_while_comparison_uses_constant_money(self):
        result = audit.simulation_audit(self.report())
        self.assertTrue(result["accounting"]["checked"])
        self.assertEqual(result["accounting"]["net_outflow_nominal_m"], 3)
        self.assertEqual(result["total"]["known_spend_m"], 9)

    def test_inconsistent_club_books_are_rejected(self):
        report = self.report()
        report["market"]["clubs"][1]["net_spend_m"] = 12
        with self.assertRaisesRegex(ValueError, "ledger/club books mismatch"):
            audit.simulation_audit(report)

    def test_loan_return_is_not_another_acquisition(self):
        report = self.report()
        report["market"]["events"].append({"id": 2, "player": "Loan return", "from_id": 1,
            "to_id": 0, "kind": "loan_return", "fee_m": None, "fee_nominal_m": None,
            "agent_fee_nominal_m": None, "signing_bonus_nominal_m": 0})
        result = audit.simulation_audit(report)
        self.assertEqual(result["total"]["incoming"], 1)
        self.assertEqual(result["loan_returns_excluded"], 1)
        self.assertTrue(result["accounting"]["checked"])

    def test_duplicate_simulation_transactions_are_rejected(self):
        report = self.report()
        # No nominal books in a legacy export; ID uniqueness still applies.
        for club in report["market"]["clubs"]:
            del club["net_spend_m"]
        report["market"]["events"].append(dict(report["market"]["events"][0]))
        with self.assertRaisesRegex(ValueError, "Duplicate transaction ID"):
            audit.simulation_audit(report)


if __name__ == "__main__":
    unittest.main()
