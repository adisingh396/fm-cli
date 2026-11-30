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
import hashlib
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


def assessment_scale(rows):
    values = [row["points"] for row in rows]
    factors = Counter()
    for row in rows:
        for part in row["breakdown"]:
            factors[part["label"]] += part["points"]
    return {"top30_rows": len(rows), "top30_points": sum(values),
            "mean_top30_points": sum(values) / len(values) if values else None,
            "minimum_top30_points": min(values) if values else None,
            "maximum_top30_points": max(values) if values else None,
            "mean_points_by_factor": {label: points / len(rows) for label, points in sorted(factors.items())}}


def club_honours_audit(player, model="role-and-decisive-evidence-v6"):
    """Check current trophy-credit rules independently of Rust.

    This is not a desired club mix or a real-world journalist point scale.
    Minutes are retained simulation evidence; absent legacy evidence remains
    unknown rather than being reconstructed from an explanatory string.
    """
    factors = Counter()
    for part in player["breakdown"]:
        if not number(part.get("points")):
            raise ValueError("Invalid club-honours component")
        factors[part["label"]] += part["points"]
    if abs(factors["Clean-sweep season"]) > .002:
        raise ValueError(f"duplicate league/UCL double grant for {player['name']}")
    record = (player.get("role_evidence") or {}).get("ucl")
    participation = None
    if record is not None:
        if any(not number(record.get(k)) or record[k] < 0 for k in ("apps", "minutes")):
            raise ValueError("Invalid European participation evidence")
        if record["apps"] == 0 and record["minutes"] > 0:
            raise ValueError("Inconsistent European participation evidence")
        is_v7_or_later = model in {"role-and-decisive-evidence-v7", "role-and-decisive-evidence-v8", "role-and-decisive-evidence-v9"}
        is_v8_or_later = model in {"role-and-decisive-evidence-v8", "role-and-decisive-evidence-v9"}
        participation = min(record["minutes"] / (1080 if is_v7_or_later else 720), 1)
        run_maximum = 36 if is_v8_or_later else 90
        underdog_maximum = 15.2 if is_v8_or_later else 38
        for label, maximum in (("UCL run", run_maximum), ("Underdog run", underdog_maximum)):
            if factors[label] < -.002 or factors[label] > maximum * participation + .002:
                raise ValueError(f"{label} exceeds recorded European participation for {player['name']}")
        underdog = factors["Underdog run"]
        expected_underdog = underdog_maximum * participation
        if underdog > .002 and abs(underdog - expected_underdog) > .002:
            raise ValueError(f"Underdog run does not scale with European participation for {player['name']}")
    league_record = (player.get("role_evidence") or {}).get("league")
    league_participation = None
    if league_record is not None and model in {"role-and-decisive-evidence-v7", "role-and-decisive-evidence-v8", "role-and-decisive-evidence-v9"}:
        if not number(league_record.get("minutes")) or league_record["minutes"] < 0:
            raise ValueError("Invalid league participation evidence")
        league_participation = min(league_record["minutes"] / 2700, 1)
        if factors["League title"] < -.002 or factors["League title"] > 35 * league_participation + .002:
            raise ValueError(f"League title exceeds recorded league participation for {player['name']}")
        if factors["League title"] > .002 and abs(factors["League title"] - 35 * league_participation) > .002:
            raise ValueError(f"League title does not scale with participation for {player['name']}")
    return {"ucl_participation": participation, "participation_verified": record is not None,
            "league_participation": league_participation, "league_participation_verified": league_record is not None,
            "european_team_points": factors["UCL run"] + factors["Underdog run"],
            "league_title_points": factors["League title"], "europa_team_points": factors["Europa run"],
            "duplicate_double_points": factors["Clean-sweep season"]}


def midfield_possession_audit(player):
    """Reconstruct the three v5 role factors from retained action counters.

    Total reconciliation alone cannot detect three rewards for one completed
    pass. These formulas implement the documented unique-action allocation,
    independently of the Rust scorer. No real-world point scale is assumed.
    """
    records = player.get("role_evidence")
    if not isinstance(records, dict):
        raise ValueError("Missing v5 midfield role evidence")
    result = {}
    for context, prefix in (("club", "Club"), ("international", "International")):
        record = records.get(context)
        if not isinstance(record, dict) or not number(record.get("minutes")) or record["minutes"] < 0:
            raise ValueError("Invalid v5 midfield exposure")
        labels = [f"{prefix} {factor}" for factor in
                  ("midfield progression", "passing under pressure", "ball retention")]
        if record["minutes"] == 0:
            expected = [0, 0, 0]
        else:
            actions = record.get("actions", {})
            keys = ("passes_att", "passes_cmp", "dribbles_att", "dribbles_cmp")
            action_keys = ("pressure_passes_att", "pressure_passes_cmp",
                           "progression_passes", "progression_carries")
            if any(not number(source.get(k)) or source[k] < 0
                   for source, fields in ((record, keys), (actions, action_keys)) for k in fields):
                raise ValueError("Missing or invalid v5 midfield action counters")
            exposure = min(record["minutes"] / 2700, 1.35)
            pass_rate = record["passes_cmp"] / max(record["passes_att"], 1)
            dribble_rate = record["dribbles_cmp"] / max(record["dribbles_att"], 1)
            pressure_rate = actions["pressure_passes_cmp"] / max(actions["pressure_passes_att"], 1)
            clamp01 = lambda value: max(0, min(value, 1))
            pass_value = .18 * clamp01((pressure_rate - .5) / .2)
            raw_progression = actions["progression_passes"] * pass_value + actions["progression_carries"] * .8 * dribble_rate
            progression = min(raw_progression, 125 * exposure)
            scale = progression / raw_progression if raw_progression else 0
            pressure_value = .16 * clamp01((pressure_rate - .5) / .22)
            overlap_credit = min(actions["progression_passes"], actions["pressure_passes_cmp"]) * min(pressure_value, pass_value * scale)
            pressure = min(max(actions["pressure_passes_cmp"] * pressure_value - overlap_credit, 0), 75 * exposure)
            routine_passes = max(record["passes_cmp"] - max(actions["pressure_passes_cmp"], actions["progression_passes"]), 0)
            routine_take_ons = max(record["dribbles_cmp"] - actions["progression_carries"], 0)
            retention = min(routine_passes * .018 * clamp01((pass_rate - .7) / .2) + routine_take_ons * .7 * dribble_rate, 75 * exposure)
            expected = [progression, pressure, retention]
        actual = []
        for label, target in zip(labels, expected):
            parts = [part for part in player["breakdown"] if part["label"] == label]
            if len(parts) > 1 or (record["minutes"] > 0 and not parts):
                raise ValueError(f"Missing or duplicate v5 possession credit: {label}")
            value = parts[0]["points"] if parts else 0
            if not number(value) or abs(value - target) > .002:
                raise ValueError(f"Invalid v5 possession credit for {player['name']}: {label} {value} != {target}")
            actual.append(value)
        result[context] = {"total": sum(actual), "expected_total": sum(expected),
                           "maximum_component_error": max(abs(a - b) for a, b in zip(actual, expected))}
    return result


def aggregate_ledger_fingerprint(report):
    micro = report.get("micro", {})
    if not all(micro.get(key) for key in
               ("checked_matches", "league_columns", "leagues", "player_columns", "players")):
        return None
    # Exclude age, retirement and honours assigned after the measured season.
    # This compares retained aggregate ledgers, not individual event tickers.
    fields = ("id", "scope", "totals", "club_ids", "league_ids", "full_team_season_goals")
    ledger = {"matches": micro["checked_matches"],
              "league_columns": micro["league_columns"], "leagues": micro["leagues"],
              "player_columns": micro["player_columns"],
              "players": [{key: row[key] for key in fields if key in row}
                          for row in sorted(micro["players"], key=lambda p: (p["id"], p["scope"]))]}
    return hashlib.sha256(json.dumps(ledger, sort_keys=True, separators=(",", ":")).encode("utf8")).hexdigest()


def summarize(reports, targets):
    seen = set()
    seasons, role_cases = [], []
    positions, league_totals, finishers = Counter(), defaultdict(Counter), defaultdict(Counter)
    ballot_rows, xi_rows, keeper_cases, midfield_cases, honours_cases = [], [], [], [], []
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
        ballot_rows.extend(ranking)
        xi_rows.extend(xi)
        # A reconciled total alone would have accepted the original 506-point
        # double reward. Check the v4 shot-stopping contract as well, without
        # retrospectively rejecting the historical v3 comparison population.
        for p in {p["id"]: p for p in ranking + xi}.values():
            if archive["awards"].get("model") in {"role-and-decisive-evidence-v6", "role-and-decisive-evidence-v7", "role-and-decisive-evidence-v8", "role-and-decisive-evidence-v9"}:
                honours_cases.append({"seed": key[0], "year": key[1], "name": p["name"],
                                      "rank": p["rank"], **club_honours_audit(p, archive["awards"]["model"])})
            if p["position"] == "MID" and archive["awards"].get("model") in {"role-and-decisive-evidence-v5", "role-and-decisive-evidence-v6", "role-and-decisive-evidence-v7", "role-and-decisive-evidence-v8", "role-and-decisive-evidence-v9"}:
                midfield_cases.append({"seed": key[0], "year": key[1], "name": p["name"],
                                       "rank": p["rank"], "possession": midfield_possession_audit(p)})
            if p["position"] != "GK":
                continue
            budgets = {}
            for context, prefix in (("club", "Club"), ("international", "International")):
                labels = {f"{prefix} goalkeeper prevention", f"{prefix} goalkeeper save reliability"}
                points = sum(part["points"] for part in p["breakdown"] if part["label"] in labels)
                record = (p.get("role_evidence") or {}).get(context)
                exposure = min(record["minutes"] / 2700, 1) if record is not None else 1
                budget = 120 * exposure
                if archive["awards"].get("model") in {"role-and-decisive-evidence-v4", "role-and-decisive-evidence-v5", "role-and-decisive-evidence-v6", "role-and-decisive-evidence-v7", "role-and-decisive-evidence-v8", "role-and-decisive-evidence-v9"} and points > budget + .002:
                    raise ValueError(f"goalkeeper {context} budget exceeded for {p['name']}: {points} > {budget}")
                budgets[context] = {"points": points, "budget": budget,
                                    "exposure_known": record is not None}
            keeper_cases.append({"seed": key[0], "year": key[1], "name": p["name"],
                                 "rank": p["rank"], "points": p["points"], "shot_stopping": budgets})
        counts = Counter(p["position"] for p in ranking)
        top10_clubs = Counter(p["club"] for p in ranking[:10])
        positions.update(counts)
        seasons.append({"seed": key[0], "year": key[1], "top30_positions": dict(counts),
                        "club_concentration": {"top10_clubs": dict(top10_clubs),
                                               "largest_top10_club": max(top10_clubs.values())},
                        "award_model": archive["awards"].get("model"),
                        "aggregate_ledger_sha256": aggregate_ledger_fingerprint(report),
                        "winner": {k: ranking[0][k] for k in ("name", "position", "club", "goals", "assists")},
                        "assessment_scale": assessment_scale(ranking),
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
            "assessment_scale": {**assessment_scale(ballot_rows), "best_xi_rows_checked": len(xi_rows),
                "maximum_component_sum_error": max((abs(sum(p["points"] for p in row["breakdown"]) - row["points"])
                                                    for row in ballot_rows + xi_rows), default=0)},
            "keeper_budget_cases": keeper_cases,
            "club_honours_cases": honours_cases,
            "midfield_possession_cases": midfield_cases,
            "mean_largest_top10_club": sum(s["club_concentration"]["largest_top10_club"] for s in seasons) / len(seasons) if seasons else None,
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
            "paired_assessment_scale": [{"seed": seed, "year": year,
                "before_mean_top30_points": b[seed, year]["assessment_scale"]["mean_top30_points"],
                "after_mean_top30_points": a[seed, year]["assessment_scale"]["mean_top30_points"],
                "relative_change": a[seed, year]["assessment_scale"]["mean_top30_points"] /
                                   b[seed, year]["assessment_scale"]["mean_top30_points"] - 1
                    if b[seed, year]["assessment_scale"]["mean_top30_points"] else None}
                for seed, year in common if "assessment_scale" in b[seed, year] and "assessment_scale" in a[seed, year]],
            "paired_aggregate_ledgers": [{"seed": seed, "year": year,
                "identical": b[seed, year]["aggregate_ledger_sha256"] == a[seed, year]["aggregate_ledger_sha256"]
                    if b[seed, year].get("aggregate_ledger_sha256") and a[seed, year].get("aggregate_ledger_sha256") else None}
                for seed, year in common],
            "comparison_limit": "Matched seed/year cohorts, not fixed-player ballots. Where available, fingerprints compare all retained league/player aggregate ledgers, not individual event tickers; missing data is null, not a match. No point total is a real journalist vote or a calibration target.",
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


def iter_reports(paths):
    # Complete-world exports are large. Release each file before loading the
    # next cohort instead of retaining before/main/holdout/prodigy at once.
    for path in paths:
        rows = read_reports([path])
        yield from rows
        del rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--before", required=True, nargs="+", type=Path)
    parser.add_argument("--after", required=True, nargs="+", type=Path)
    parser.add_argument("--holdout", nargs="+", type=Path, default=[])
    parser.add_argument("--prodigy", nargs="+", type=Path, default=[])
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    corpus = json.loads((ROOT / "data/benchmarks/fotmob-2025-26-targets.json").read_text(encoding="utf8"))
    targets = {l["league"]["name"]: l["table"]["goals_per_match"] for l in corpus["leagues"] if "table" in l}
    before = summarize(iter_reports(args.before), targets)
    after = summarize(iter_reports(args.after), targets)
    result = {"scope": "all competitions for awards; league only for finishing and league targets",
              "limits": "No positional quotas or claim of matching real journalist votes. Low-goal/assist means at most five of each, all competitions. Keeper threat is a simulation estimate, not post-shot xG.",
               "before": before, "after": after, "comparison": compare(before, after)}
    if args.holdout:
        result["holdout"] = summarize(iter_reports(args.holdout), targets)
    result["normal"] = summarize(iter_reports(args.after + args.holdout), targets)
    result["normal_comparison"] = compare(before, result["normal"])
    if args.prodigy:
        result["prodigy"] = summarize(iter_reports(args.prodigy), targets)
    result["inputs"] = {"before": str(args.before[0]) if len(args.before) == 1 else list(map(str, args.before)), "after": list(map(str, args.after)),
                        "holdout": list(map(str, args.holdout)), "prodigy": list(map(str, args.prodigy))}
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
    print(json.dumps({"before": before["mean_top30_positions"], "after": after["mean_top30_positions"],
                      "paired_seasons": result["comparison"]["paired_complete_seasons"], "output": str(args.output)}))


if __name__ == "__main__":
    main()
