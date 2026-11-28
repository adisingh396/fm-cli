"""Read-only, offline comparison of complete-world validation reports and FotMob.

Produce input with FM_VALIDATION_YEARS=10 and FM_VALIDATION_SEEDS=17,42, then
cargo test --release complete_world_records_and_award_contenders -- --ignored.
Never advances a live world. Differences are diagnostic flags, not forced targets.
"""

import argparse
import collections
import json
import math
import statistics
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BENCH = ROOT / "data" / "benchmarks"
ELITE = ["Kylian Mbappé", "Erling Haaland", "Harry Kane", "Mohamed Salah", "Lionel Messi"]


def percentile(values, q):
    xs = sorted(values)
    if not xs:
        return None
    i = (len(xs) - 1) * q
    lo, hi = math.floor(i), math.ceil(i)
    return xs[lo] * (hi - i) + xs[hi] * (i - lo) if lo != hi else xs[lo]


def describe(values):
    xs = [float(x) for x in values if isinstance(x, (int, float)) and math.isfinite(x)]
    return {"count": len(xs), "median": percentile(xs, .5), "p90": percentile(xs, .9),
            "max": max(xs) if xs else None, "mean": statistics.fmean(xs) if xs else None}


def ratio(a, b):
    return a / b if b else None


def references():
    result = {}
    for path in BENCH.glob("league-*.json"):
        raw = json.loads(path.read_text(encoding="utf-8-sig"))
        if path.stem == "league-world-cup":
            continue
        metrics = {(m["type"], m["stat"]): m for m in raw["metrics"]}
        teams = {r["id"]: r for r in raw["standings"]}
        games = sum(r["played"] for r in teams.values()) / 2

        def vals(stat):
            return [r["statValue"]["value"] for r in metrics.get(("teams", stat), {}).get("rows", [])]

        def team_mean(stat):
            vs = vals(stat)
            return statistics.fmean(vs) if len(vs) == len(teams) else None

        def totals(stat):
            vs = vals(stat)
            return sum(vs) / games if len(vs) == len(teams) else None

        both = lambda v: None if v is None else v * 2
        result[raw["league"]["name"] if isinstance(raw["league"], dict) else raw["league"]] = {
            "source_file": str(path.relative_to(ROOT)), "season": raw["season"],
            "provider_season_id": raw["provider_season_id"], "retrieved_at": raw["retrieved_at"],
            "scope": "completed domestic league, both teams per match except completed passes per team",
            "team": {"goals": sum(int(r["scoresStr"].split("-")[0]) for r in teams.values()) / games,
                     "xg": totals("expected_goals_team"), "corners": totals("corner_taken_team"),
                     "sot": both(team_mean("ontarget_scoring_att_team")), "fouls": both(team_mean("fk_foul_lost_team")),
                     "yellows": totals("total_yel_card_team"), "reds": totals("total_red_card_team"),
                     "passes_cmp_per_team": team_mean("accurate_pass_team"),
                     "tackles": both(team_mean("total_tackle_team")), "interceptions": both(team_mean("interception_team")),
                     "saves": both(team_mean("saves_team"))},
            "player_metrics": {stat: {"title": m.get("title"), "distribution": describe(r["statValue"]["value"] for r in m["rows"]),
                                      "rows": m["rows"]} for (kind, stat), m in metrics.items() if kind == "players"}}
    return result


def audit(reports):
    refs = references()
    # Display names vary between the API and saved provider snapshots.
    def ref_for(name):
        clean = lambda s: s.lower().replace(" ", "")
        return next((r for k, r in refs.items() if clean(k) == clean(name)), None)

    league_totals = collections.defaultdict(collections.Counter)
    league_years = collections.Counter()
    player_populations = collections.defaultdict(lambda: collections.defaultdict(list))
    position_totals = collections.defaultdict(collections.Counter)
    elite = collections.defaultdict(list)
    award_years, france = [], []
    for report in reports:
        micro = report["micro"]
        for league in micro["leagues"]:
            if league["league_idx"] >= 5:
                continue
            league_totals[league["name"]].update(dict(zip(micro["league_columns"], league["totals"])))
            league_years[league["name"]] += 1
        for row in micro["players"]:
            if row["scope"] != "league":
                continue
            s = dict(zip(micro["player_columns"], row["totals"]))
            if row["name"] in ELITE:
                entry = {"seed": report["seed"], "year": report["year"], "age_after_rollover": row["age_after_rollover"], **s,
                         "full_team_season_goals": row.get("full_team_season_goals"),
                         "team_goal_share": ratio(s["goals"], row.get("full_team_season_goals")),
                         "g_xg": ratio(s["goals"], s["xg"])}
                entry["per90"] = {key: value * 90 / s["minutes"] for key, value in s.items() if key not in ("apps", "minutes")} if s["minutes"] else {}
                elite[row["name"]].append(entry)
            ids = row.get("league_ids") or []
            if len(ids) == 1 and ids[0] < 5:
                position_totals[row["position"]].update(s)
            if s["minutes"] < 900 or len(ids) != 1 or ids[0] >= 5:
                continue
            league = next(x["name"] for x in micro["leagues"] if x["league_idx"] == ids[0])
            for key in ["shots", "sot", "key_passes", "passes_cmp", "dribbles_cmp", "tackles", "interceptions", "fouls", "saves"]:
                if key == "saves" and row["position"] != "GK":
                    continue
                if key != "saves" and row["position"] == "GK":
                    continue
                player_populations[league][key].append(s[key] * 90 / s["minutes"])
        cap = next((x for x in report["elite"] if x["name"] == "Kylian Mbappé"), None)
        fixtures = micro["france_fixtures"]
        france.append({"seed": report["seed"], "year": report["year"], "fixtures": len(fixtures),
                       "regular_fixtures": sum(x["stage"].startswith("Friendly") for x in fixtures),
                       "mbappe_apps": cap["competitions"]["international"]["apps"] if cap else None,
                       "mbappe_world_cup_apps": cap["competitions"]["world_cup"]["apps"] if cap else None,
                       "stages": dict(collections.Counter(x["stage"] for x in fixtures))})
        ranking = report["archive"]["awards"]["ballon_dor"]
        award_years.append({"seed": report["seed"], "year": report["year"], "top5": ranking[:5]})
    teams = []
    for name, t in league_totals.items():
        ref = ref_for(name)
        comparison = []
        for key in ["goals", "xg", "corners", "sot", "fouls", "yellows", "reds", "passes_cmp_per_team", "tackles", "interceptions", "saves"]:
            sim = t["passes_cmp"] / (2 * t["matches"]) if key == "passes_cmp_per_team" else t[key] / t["matches"]
            target = ref["team"].get(key) if ref else None
            delta = ratio(sim - target, target) if target else None
            comparison.append({"metric": key, "sim": sim, "reference": target, "relative_gap": delta,
                               "flag": delta is not None and abs(delta) > .15})
        teams.append({"league": name, "season_samples": league_years[name], "matches": t["matches"], "comparison": comparison,
                      "shot_on_target_share": ratio(t["sot"], t["shots"]), "pass_completion": ratio(t["passes_cmp"], t["passes_att"]),
                      "dribble_completion": ratio(t["dribbles_cmp"], t["dribbles_att"]),
                      "source_file": ref["source_file"] if ref else None})
    player_mapping = {"shots": "total_scoring_att", "sot": "ontarget_scoring_att", "passes_cmp": "accurate_pass",
                      "dribbles_cmp": "won_contest", "tackles": "total_tackle", "interceptions": "interception", "fouls": "fouls", "saves": "saves"}
    distributions = []
    for name, populations in player_populations.items():
        ref = ref_for(name)
        if not ref:
            continue
        for metric, stat in player_mapping.items():
            simulated = describe(populations[metric])
            provider = ref["player_metrics"].get(stat, {})
            distributions.append({"league": name, "metric_per90": metric, "sim": simulated,
                                  "fotmob": provider.get("distribution"), "provider_title": provider.get("title"),
                                  "qualification": "sim >=900 league minutes; FotMob provider-qualified leaderboard, thresholds may differ"})
    return {"schema": 1, "seed_seasons": len(reports), "seeds": sorted({x["seed"] for x in reports}),
            "year_range": [min(x["year"] for x in reports), max(x["year"] for x in reports)],
            "checked_match_ledgers": sum(r["micro"]["checked_matches"] for r in reports),
            "scope_warning": "Simulation seasons are not calendar-year caps. Future careers are diagnostics, not predictions. One source season is not a universal target. 15% team flags are screening thresholds, not hypothesis tests.",
            "team_comparisons": teams, "player_distributions": distributions, "elite_seasons": dict(elite),
            "big_five_position_totals": dict(position_totals),
            "france_seasons": france, "award_contenders": award_years,
            "missing_named_elite_profiles": sorted(set(ELITE) - {p["name"] for r in reports for p in r["elite"]}),
            "unsupported_metrics": ["progressive passing distance", "aerial duel win rate", "blocks", "clearances", "xA", "post-shot xG", "goals prevented"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    result = audit(json.loads(args.input.read_text(encoding="utf-8")))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    print(f"{result['seed_seasons']} seed-seasons; {result['checked_match_ledgers']} checked match ledgers")
    for league in result["team_comparisons"]:
        flags = [f"{x['metric']} {x['sim']:.2f}/{x['reference']:.2f}" for x in league["comparison"] if x["flag"]]
        print(league["league"], "; ".join(flags) or "no team screening flags")
    for name, seasons in result["elite_seasons"].items():
        print(name, "G/xG", round(sum(x["goals"] for x in seasons) / max(.001, sum(x["xg"] for x in seasons)), 3))


if __name__ == "__main__":
    main()
