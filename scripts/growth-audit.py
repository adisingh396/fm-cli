"""Read-only rating-tail and record-frequency audit of full-world validation JSON.

Historical records are diagnostic landmarks, never limits on simulated results.
Usage: python scripts/growth-audit.py report.json --output summary.json
"""

import argparse
import collections
import hashlib
import json
import math
from pathlib import Path


def histogram_summary(counts):
    if len(counts) != 100 or any(type(v) is not int or v < 0 for v in counts):
        raise ValueError("expected 100 non-negative histogram counts")
    return {"count": sum(counts), "90_plus": sum(counts[90:]),
            "95_plus": sum(counts[95:]), "99": counts[99],
            "max": max((i for i, n in enumerate(counts) if n), default=None)}


def checked_awards(rows):
    for row in rows:
        points = [part.get("points") for part in row.get("breakdown", [])]
        total = row.get("points")
        if not points or any(type(v) not in (int, float) or not math.isfinite(v)
                             for v in [total, *points]):
            raise ValueError("award has missing or non-numeric component scores")
        if not math.isclose(sum(points), total, abs_tol=0.01, rel_tol=1e-6):
            raise ValueError("award components do not reconcile")
    return rows[:5]


def compare_snapshots(before, after):
    old = {(s["seed"], s["year"]): s for s in before["seasons"]}
    new = {(s["seed"], s["year"]): s for s in after["seasons"]}
    pairs = []
    for key in sorted(old.keys() & new.keys()):
        a, b = old[key], new[key]
        pairs.append({"seed": key[0], "year": key[1],
                      "ovr": {"before": a["ovr"], "after": b["ovr"]},
                      "attributes": {name: {"before": a["attributes"][name],
                                            "after": b["attributes"][name]}
                                     for name in a["attributes"].keys() & b["attributes"].keys()},
                      "record_flags": {"before": {k: len(v) for k, v in a["record_flags"].items()},
                                       "after": {k: len(v) for k, v in b["record_flags"].items()}}})
    return {"matched_seasons": len(pairs), "before_only": sorted(old.keys() - new.keys()),
            "after_only": sorted(new.keys() - old.keys()), "seasons": pairs}


def audit(reports):
    seasons = []
    for report in reports:
        pop = report["population_next"]
        ovr = histogram_summary(pop["ovr_histogram"])
        if ovr["count"] != pop["active"]:
            raise ValueError("population histogram does not reconcile")
        cohorts = {}
        for label, cohort in pop.get("cohorts", {}).items():
            summary = histogram_summary(cohort["ovr_histogram"])
            if summary["count"] != cohort["active"]:
                raise ValueError("cohort histogram does not reconcile")
            cohorts[label] = {"ovr": summary,
                              "potential": histogram_summary(cohort["potential_histogram"])}
        micro = report["micro"]
        records = collections.defaultdict(list)
        international = {}
        for row in micro["players"]:
            stats = dict(zip(micro["player_columns"], row["totals"]))
            entry = {"id": row["id"], "name": row["name"], "scope": row["scope"],
                     "league_ids": row.get("league_ids"), **stats}
            team_goals = row.get("full_team_season_goals")
            entry["team_goal_share"] = (stats["goals"] / team_goals
                                        if row["scope"] == "league" and team_goals else None)
            league_ids = row.get("league_ids") or []
            if row["scope"] == "league" and len(league_ids) == 1 and league_ids[0] < 5:
                if stats["goals"] >= 50:
                    records["top5_league_50_goals"].append(entry)
                if stats["assists"] >= 21:
                    records["top5_league_21_assists_review_only"].append(entry)
                if league_ids[0] == 3 and stats["assists"] > 21:
                    records["bundesliga_above_2019_20_assist_landmark"].append(entry)
            if row["scope"] == "ucl" and stats["goals"] >= 17:
                records["ucl_17_goals"].append(entry)
            if row["scope"] in ("world_cup", "other_international"):
                bucket = international.setdefault(row["id"], {"id": row["id"], "name": row["name"],
                                                              "apps": 0, "goals": 0, "assists": 0, "minutes": 0})
                for key in ("apps", "goals", "assists", "minutes"):
                    bucket[key] += stats[key]
        records["international_23_goals_review_only"] = [r for r in international.values() if r["goals"] >= 23]
        leagues = []
        for league in micro["leagues"]:
            totals = dict(zip(micro["league_columns"], league["totals"]))
            if league["league_idx"] < 5:
                leagues.append({"name": league["name"], "matches": totals["matches"],
                                "goals_per_match": totals["goals"] / totals["matches"],
                                "xg_per_match": totals["xg"] / totals["matches"]})
        seasons.append({"seed": report["seed"], "year": report["year"], "ovr": ovr,
                        "potential": (histogram_summary(pop["potential_histogram"])
                                      if "potential_histogram" in pop else None),
                        "cohorts": cohorts,
                        "attributes": {key: histogram_summary(v) for key, v in pop["attributes"].items()},
                        "record_flags": dict(records), "top_players": pop["top_players"],
                        "leagues": leagues,
                        "award_top5": checked_awards(report["archive"]["awards"]["ballon_dor"]),
                        "checked_matches": micro["checked_matches"]})
    flags = collections.Counter()
    for season in seasons:
        flags.update({key: len(rows) for key, rows in season["record_flags"].items()})
    return {"season_samples": len(seasons), "checked_matches": sum(s["checked_matches"] for s in seasons),
            "record_flag_counts": dict(flags),
            "record_flags_per_world_season": {key: n / len(seasons) for key, n in flags.items()},
            "scope_notes": [
                "50 league goals: Messi, La Liga 2011/12. https://www.fcbarcelona.com/en/news/1138992/barcas-outstanding-league-stats",
                "17 UCL goals: Ronaldo, 2013/14. https://www.uefa.com/uefachampionsleague/news/0252-0cdc68c5ee7f-854c7d82fcc8-1000--record-breaking-ronaldo-takes-scoring-honours/",
                "Modern UCL has more matches than the historical group format; raw records require opportunity context.",
                "21 assists: Mueller, Bundesliga 2019/20. https://www.bundesliga.com/en/bundesliga/news/thomas-muller-career-stats-numbers-records-bayern-munich-germany-28984 . Historical league landmark, not a universal top-five threshold or a simulation cap.",
                "The cross-league 21-assist and 23-international-goal flags remain review thresholds, not verified current all-time records for those scopes.",
                "International totals are simulated season windows, not guaranteed calendar years. World Cup and other international ledgers are disjoint.",
                "Flags never truncate a result or determine a player's attributes."], "seasons": seasons}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--baseline", type=Path, help="Compare only matching seed/year snapshots")
    args = parser.parse_args()
    result = audit(json.loads(args.input.read_text(encoding="utf-8-sig")))
    paths = [args.input]
    if args.baseline:
        baseline = audit(json.loads(args.baseline.read_text(encoding="utf-8-sig")))
        result["comparison"] = compare_snapshots(baseline, result)
        paths.append(args.baseline)
    provenance = []
    for path in paths:
        digest = hashlib.sha256()
        with path.open("rb") as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(chunk)
        provenance.append({"path": str(path.resolve()), "sha256": digest.hexdigest()})
    result["inputs"] = provenance
    text = json.dumps(result, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(text + "\n", encoding="utf-8")
    else:
        print(text)


if __name__ == "__main__":
    main()
