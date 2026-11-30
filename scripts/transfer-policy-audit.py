"""Compare actual incoming transactions with the saved Big Five FotMob snapshot.

Usage: python scripts/transfer-policy-audit.py report.json --output audit.json
The source covers incoming moves for 96 clubs over July 2025-June 2026. It
does not cover every world club, and undisclosed fees are never counted as free.
Simulation reports use the following summer window, explicitly labelled by year.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / "data/benchmarks/transfers-big-five-2025-26.json"
LEAGUES = {47: 0, 87: 1, 55: 2, 54: 3, 53: 4}


def summarize(events, clubs):
    kinds = Counter(e["kind"] for e in events)
    fees = [e["fee_m"] for e in events if e.get("fee_m") is not None]
    paid = sorted((e for e in events if (e.get("fee_m") or 0) > 0),
                  key=lambda e: e["fee_m"], reverse=True)
    return {"clubs": clubs, "incoming": len(events),
            "incoming_per_club": len(events) / clubs if clubs else None,
            "kinds": dict(sorted(kinds.items())),
            "kind_shares": {k: v / len(events) for k, v in sorted(kinds.items())} if events else {},
            "known_fees": len(fees), "known_spend_m": sum(fees),
            "top_fees": paid[:10]}


def reference_audit(data):
    events, seen, covered = [], set(), Counter()
    for club in data["teams"]:
        li = LEAGUES.get(club["team"]["leagueId"])
        if li is None:
            continue
        covered[li] += 1
        for e in club.get("transfers", []):
            if e.get("direction") != "Players in" or e.get("contractExtension"):
                continue
            key = (e.get("playerId"), e.get("fromClubId"), e.get("toClubId"), e.get("transferDate"))
            if key in seen:
                continue
            seen.add(key)
            fee = e.get("fee") or {}
            label = fee.get("localizedFeeText", "")
            loan = e.get("onLoan") or (e.get("transferType") or {}).get("localizationKey") == "on_loan"
            kind = "loan" if loan else ("free" if label in {"free_transfer", "transfer_type_free_transfer"} else
                    "paid" if isinstance(fee.get("value"), (int, float)) and fee["value"] > 0 else "unknown")
            # Estimated fees remain separate from disclosed amounts.
            value = fee.get("value")
            if kind == "free":
                value = 0
            events.append({"player": e["name"], "league_idx": li, "kind": kind,
                           "fee_m": value / 1_000_000 if isinstance(value, (int, float)) else None})
    return {"window": data["window"], "retrieved_at": data["retrieved_at"],
            "coverage": "returned incoming snapshot rows, not proven exhaustive season coverage; renewals excluded; missing/undisclosed fees unknown; no estimates substituted",
            "total": summarize(events, sum(covered.values())),
            "leagues": {str(li): summarize([e for e in events if e["league_idx"] == li], n)
                        for li, n in sorted(covered.items())}}


def simulation_audit(report):
    market = report["market"]
    clubs = {c["id"]: c for c in market["clubs"]}
    accounting = {"checked": False, "reason": "nominal fees or club books not retained"}
    if (market["events"] and all("fee_nominal_m" in e and "agent_fee_nominal_m" in e
                                and "signing_bonus_nominal_m" in e for e in market["events"])
            and all("net_spend_m" in c for c in clubs.values())):
        books = Counter()
        for event in market["events"]:
            fee = event["fee_nominal_m"] or 0
            books[event["from_id"]] -= fee
            books[event["to_id"]] += fee + (event["agent_fee_nominal_m"] or 0) + event["signing_bonus_nominal_m"]
        mismatches = {c["name"]: {"ledger": books[i], "club": c["net_spend_m"]}
                      for i, c in clubs.items() if books[i] != c["net_spend_m"]}
        if mismatches:
            raise ValueError(f"Transfer ledger/club books mismatch: {mismatches}")
        accounting = {"checked": True, "clubs": len(clubs), "transactions": len(market["events"]),
                      "net_outflow_nominal_m": sum(books.values()),
                      "scope": "nominal club net transfer spend; includes agent fees and signing bonuses; interclub fees cancel"}
    incoming, returns = [], []
    seen = set()
    for e in market["events"]:
        if e["id"] in seen:
            raise ValueError("Duplicate transaction ID")
        seen.add(e["id"])
        li = e.get("to_league_idx", clubs[e["to_id"]]["league_idx"])
        if li >= 5:
            continue
        if e["kind"] == "loan_return":
            returns.append(e)
            continue
        if e["kind"] == "exchange":
            kind = "exchange"
        elif e["kind"] == "loan":
            kind = "loan"
        else:
            fee = e.get("fee_nominal_m", e.get("fee_m"))
            kind = "unknown" if fee is None else ("free" if fee == 0 else "paid")
        incoming.append({**e, "league_idx": li, "kind": kind})
    covered = Counter(c["league_idx"] for c in clubs.values() if c["league_idx"] < 5)
    return {"seed": report["seed"], "year": market["year"], "scope": market["scope"],
            "accounting": accounting,
            "loan_returns_excluded": len(returns),
            "total": summarize(incoming, sum(covered.values())),
            "leagues": {str(li): summarize([e for e in incoming if e["league_idx"] == li], n)
                        for li, n in sorted(covered.items())}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reports", nargs="+")
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    reports = [r for path in args.reports for r in json.loads(Path(path).read_text(encoding="utf-8"))]
    keys = [(r["seed"], r["market"]["year"]) for r in reports]
    if len(keys) != len(set(keys)):
        raise ValueError("Duplicate seed/window year")
    result = {"reference": reference_audit(json.loads(REFERENCE.read_text(encoding="utf-8"))),
              "simulation": [simulation_audit(r) for r in reports],
              "caveat": "Annual real snapshot versus simulated summer windows; not identical populations/calendars. Loan returns excluded on simulation side. Unknown real fees remain unknown."}
    Path(args.output).write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"reference": result["reference"]["total"],
                      "simulation": [{"seed": r["seed"], "year": r["year"], **r["total"]} for r in result["simulation"]]}, indent=2))


if __name__ == "__main__":
    main()
