"""Compare complete seeded season exports without prescribing award winners.

python scripts/role-awards-audit.py --before <baseline.json> --after <new.json> \
    --output <audit.json>

Inputs come from complete_world_records_and_award_contenders. No server is
advanced. Position counts are observations, not acceptance quotas. League
targets are read from the saved FotMob corpus and never changed here.
Optional --holdout and --prodigy inputs keep independent and experimental
populations separate; normal combines main and holdout, never prodigy runs.
"""
from __future__ import annotations

import argparse
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POSITIONS = ("GK", "DEF", "MID", "FWD")


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def ballot_audit(row):
    parts = row.get("breakdown", [])
    if not parts or not number(row.get("points")) or any(not number(p.get("points")) for p in parts):
        raise ValueError("Missing or invalid assessment components")
    if abs(sum(p["points"] for p in parts) - row["points"]) > .002:
        raise ValueError(f"Unreconciled ballot for {row.get('name')}")


def summarize(reports, targets):
    seen = set()
    seasons, role_cases = [], []
    positions, league_totals, finishers = Counter(), defaultdict(Counter), defaultdict(Counter)
    for report in reports:
        key = (report["seed"], report["year"])
        if key in seen:
            raise ValueError(f"Duplicate seed/year {key}")
        seen.add(key)
        archive = report["archive"]
        if archive["year"] != report["year"]:
            raise ValueError("Archive year does not match report year")
        ranking = archive["awards"]["ballon_dor"]
        if len(ranking) != 30 or len({r["id"] for r in ranking}) != 30:
            raise ValueError("A completed top 30 must contain 30 unique players")
        if any(a["points"] < b["points"] for a, b in zip(ranking, ranking[1:])):
            raise ValueError("Ranking is not ordered by published score")
        xi = archive["awards"]["best_xi"]
        if Counter(p["position"] for p in xi) != Counter({"GK": 1, "DEF": 4, "MID": 3, "FWD": 3}):
            raise ValueError("Best XI does not match its published 4-3-3")
        for row in ranking + xi:
            ballot_audit(row)
        counts = Counter(p["position"] for p in ranking)
        positions.update(counts)
        seasons.append({"seed": key[0], "year": key[1], "top30_positions": dict(counts),
                        "winner": {k: ranking[0][k] for k in ("name", "position", "club", "goals", "assists")},
                        "low_goal_assist_nominees": sum(p["goals"] <= 5 and p["assists"] <= 5 for p in ranking)})
        for p in ranking:
            if p["position"] == "FWD":
                continue
            role = p.get("role_evidence")
            role_cases.append({"seed": key[0], "year": key[1],
                **{k: p[k] for k in ("rank", "name", "position", "club", "goals", "assists", "points")},
                "low_goal_assist_season": p["goals"] <= 5 and p["assists"] <= 5,
                "club_role_record": role.get("club") if role else None,
                "international_role_record": role.get("international") if role else None,
                "factors": [{k: part[k] for k in ("label", "points", "detail")} for part in p["breakdown"] if abs(part["points"]) > .0001]})
        for league in archive["leagues"]:
            name = {"La Liga": "LaLiga"}.get(league["name"], league["name"])
            if name not in targets:
                continue
            table = league["table"]
            goals, conceded, played = (sum(t[k] for t in table) for k in ("gf", "ga", "played"))
            if goals != conceded or played % 2:
                raise ValueError(f"League ledger does not balance: {name}")
            league_totals[name].update({"goals": goals, "matches": played // 2, "team_seasons": len(table), "seasons": 1})
        for p in report.get("elite", []):
            s = p["competitions"]["league"]
            finishers[p["name"]].update({k: s[k] for k in ("goals", "xg", "shots", "minutes", "apps", "assists")})
    leagues = {name: {**dict(s), "goals_per_match": s["goals"] / s["matches"],
                     "goals_per_team_season": s["goals"] / s["team_seasons"],
                     "fotmob_reference_goals_per_match": targets[name],
                     "difference_from_reference": s["goals"] / s["matches"] - targets[name]}
               for name, s in league_totals.items() if s["matches"]}
    return {"complete_seasons": len(seasons), "seasons": seasons,
            "top30_position_totals": dict(positions),
            "mean_top30_positions": {pos: positions[pos] / len(seasons) if seasons else None for pos in POSITIONS},
            "non_forward_cases": role_cases, "big_five_league_scoring": leagues,
            "elite_league_output": {name: {**dict(s), "pooled_goals_per_xg": s["goals"] / s["xg"] if s["xg"] else None}
                                    for name, s in finishers.items()}}


def compare(before, after):
    index = lambda s: {(r["seed"], r["year"]): r for r in s["seasons"]}
    b, a = index(before), index(after)
    common = sorted(b.keys() & a.keys())
    return {"paired_complete_seasons": len(common),
            "before_only": [list(k) for k in sorted(b.keys() - a.keys())],
            "after_only": [list(k) for k in sorted(a.keys() - b.keys())],
            "paired_position_deltas": [{"seed": seed, "year": year,
                "after_minus_before": {pos: a[seed, year]["top30_positions"].get(pos, 0) - b[seed, year]["top30_positions"].get(pos, 0) for pos in POSITIONS}}
                for seed, year in common]}


def read_reports(paths):
    reports = []
    for path in paths:
        rows = json.loads(Path(path).read_text(encoding="utf8"))
        if not isinstance(rows, list) or not rows:
            raise ValueError(f"Expected a nonempty complete-season report list: {path}")
        reports.extend(rows)
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before", required=True, type=Path)
    parser.add_argument("--after", required=True, nargs="+", type=Path)
    parser.add_argument("--holdout", nargs="+", type=Path, default=[])
    parser.add_argument("--prodigy", nargs="+", type=Path, default=[])
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    corpus = json.loads((ROOT / "data/benchmarks/fotmob-2025-26-targets.json").read_text(encoding="utf8"))
    targets = {l["league"]["name"]: l["table"]["goals_per_match"] for l in corpus["leagues"] if "table" in l}
    baseline, main_rows = read_reports([args.before]), read_reports(args.after)
    holdout_rows, prodigy_rows = read_reports(args.holdout), read_reports(args.prodigy)
    before, after = summarize(baseline, targets), summarize(main_rows, targets)
    result = {"scope": "all competitions for awards; league only for finishing and league targets",
              "limits": "No positional quotas or claim of matching real journalist votes. Low-goal/assist means at most five of each, all competitions. Keeper threat is a simulation estimate, not post-shot xG.",
               "before": before, "after": after, "comparison": compare(before, after)}
    if holdout_rows:
        result["holdout"] = summarize(holdout_rows, targets)
    result["normal"] = summarize(main_rows + holdout_rows, targets)
    if prodigy_rows:
        result["prodigy"] = summarize(prodigy_rows, targets)
    result["inputs"] = {"before": str(args.before), "after": list(map(str, args.after)),
                        "holdout": list(map(str, args.holdout)), "prodigy": list(map(str, args.prodigy))}
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
    print(json.dumps({"before": before["mean_top30_positions"], "after": after["mean_top30_positions"],
                      "paired_seasons": result["comparison"]["paired_complete_seasons"], "output": str(args.output)}))


if __name__ == "__main__":
    main()
