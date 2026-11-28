"""Derive competition opportunity rates from a frozen multi-seed baseline.

python scripts/build-match-environments.py baseline.json other-seeds.json

This is an offline calibration, not a runtime score target or feedback loop.
Every possession still runs the same player/tactics/finishing contests.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NAMES = {"Premier League": "Premier League", "La Liga": "LaLiga", "Serie A": "Serie A",
         "Bundesliga": "Bundesliga", "Ligue 1": "Ligue 1"}


def build(reports, targets):
    seen = set()
    totals = {name: [0, 0] for name in NAMES}
    for r in reports:
        key = r["seed"], r["year"]
        if key in seen:
            raise ValueError("Duplicate seed/year baseline")
        seen.add(key)
        present = set()
        for league in r["archive"]["leagues"]:
            name = league["name"]
            if name not in totals:
                continue
            if name in present:
                raise ValueError("Duplicate league in a baseline season")
            present.add(name)
            table = league["table"]
            played = sum(t["played"] for t in table)
            gf, ga = (sum(t[k] for t in table) for k in ("gf", "ga"))
            if played <= 0 or played % 2 or gf != ga:
                raise ValueError("Incomplete or unbalanced baseline table")
            totals[name][0] += played // 2
            totals[name][1] += gf
        if present != set(NAMES):
            raise ValueError("All five completed leagues required in every baseline season")
    if len({s for s, _ in seen}) < 6 or len(seen) < 12:
        raise ValueError("At least six seeds and twelve completed seasons required")
    refs = {r["league"]["name"]: r for r in targets["leagues"]}
    profiles = []
    for name, refname in NAMES.items():
        matches, goals = totals[name]
        ref = refs[refname]
        table = ref["table"]
        target = table["goals"] / table["matches"]
        baseline = goals / matches
        rate = target / baseline
        if not 0.75 <= rate <= 1.25:
            raise ValueError(f"{name}: opportunity adjustment outside bounded calibration range")
        profiles.append({"name": name, "source_file": ref["source_file"],
                         "reference_season": ref["season"], "reference_matches": table["matches"],
                         "reference_goals_per_match": target, "baseline_matches": matches,
                         "baseline_goals_per_match": baseline, "possession_rate": rate})
    return {"schema": 1, "method": "reference table goals/match divided by frozen baseline goals/match; scales possession opportunities, never finishing or scores",
            "baseline_seeds": sorted({s for s, _ in seen}), "baseline_seasons": len(seen),
            "default_possession_rate": 1.0, "profiles": profiles}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reports", nargs="+")
    parser.add_argument("--output", default=str(ROOT / "data/benchmarks/match-environments.json"))
    args = parser.parse_args()
    reports, inputs = [], []
    for path in args.reports:
        data = Path(path).read_bytes()
        inputs.append({"file": Path(path).name, "sha256": hashlib.sha256(data).hexdigest()})
        reports.extend(json.loads(data))
    result = build(reports, json.loads((ROOT / "data/benchmarks/fotmob-2025-26-targets.json").read_text(encoding="utf-8")))
    result["baseline_inputs"] = inputs
    Path(args.output).write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
