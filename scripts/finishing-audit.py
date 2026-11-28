"""Summarize completed-world finishing reports without advancing a server.

Example:
    python scripts/finishing-audit.py report.json another-report.json --output summary.json

The cohort is selected from the audit's retained season-start profiles, never
from who scored most: FWD, shooting >= 88, composure >= 80. This is the
instrumented elite sample, not every forward in the world. League records are
kept separate from club+country records, and World Cup subsets are not added.
"""

from __future__ import annotations

import argparse
import json
import math
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TARGETS = ROOT / "data/benchmarks/fotmob-2025-26-targets.json"
LEAGUES = {
    "Premier League": "Premier League",
    "La Liga": "LaLiga",
    "Serie A": "Serie A",
    "Bundesliga": "Bundesliga",
    "Ligue 1": "Ligue 1",
}


def summarize(rows):
    totals = {k: sum(row.get(k, 0) for row in rows)
              for k in ("goals", "xg", "shots", "apps", "minutes", "assists")}
    totals["player_seasons"] = len(rows)
    totals["goals_per_xg"] = totals["goals"] / totals["xg"] if totals["xg"] else None
    totals["season_ratio_min"] = min((r["goals"] / r["xg"] for r in rows if r["xg"]), default=None)
    totals["season_ratio_max"] = max((r["goals"] / r["xg"] for r in rows if r["xg"]), default=None)
    totals["goals_per_90"] = totals["goals"] * 90 / totals["minutes"] if totals["minutes"] else None
    totals["goals_per_appearance"] = totals["goals"] / totals["apps"] if totals["apps"] else None
    totals["shots_per_90"] = totals["shots"] * 90 / totals["minutes"] if totals["minutes"] else None
    totals["xg_per_shot"] = totals["xg"] / totals["shots"] if totals["shots"] else None
    totals["minutes_per_appearance"] = totals["minutes"] / totals["apps"] if totals["apps"] else None
    return totals


def audit(reports, targets):
    seen = set()
    player_rows = defaultdict(list)
    league_rows = defaultdict(list)
    checked_matches = 0
    for report in reports:
        key = report["seed"], report["year"]
        if key in seen:
            raise ValueError(f"Duplicate seed/year report: {key}")
        seen.add(key)
        micro = report.get("micro", {})
        checked_matches += micro.get("checked_matches", 0)
        for player in report["elite"]:
            profile = player.get("season_start_profile", {})
            attrs = profile.get("attrs", {})
            if not (profile.get("position") == "FWD"
                    and attrs.get("shooting", 0) >= 88
                    and attrs.get("composure", 0) >= 80):
                continue
            row = player.get("competitions", {}).get("league", {})
            if not row.get("apps"):
                continue
            if any(not isinstance(row.get(k), (int, float)) or not math.isfinite(row[k]) or row[k] < 0
                   for k in ("goals", "xg", "shots", "apps", "minutes", "assists")):
                raise ValueError(f"Invalid league record for {player['name']}, {key}")
            # Rollover profiles may already name the player's next club. Only
            # retained match-ledger league IDs establish where these totals
            # were earned; never label the full season from that next profile.
            ledger = next((r for r in micro.get("players", [])
                           if r.get("scope") == "league" and r.get("id") == player.get("world_id")), None)
            metadata = {"season_start_club": profile.get("club"),
                        "season_start_league": profile.get("league")}
            if ledger is not None:
                league_ids = ledger.get("league_ids", [])
                names = {r["league_idx"]: r["name"] for r in report["archive"]["leagues"]}
                metadata.update({"observed_league_ids": league_ids,
                                 "observed_leagues": [names.get(i) for i in league_ids],
                                 "observed_club_ids": ledger.get("club_ids", []),
                                 "full_team_season_goals": ledger.get("full_team_season_goals")})
                team_goals = ledger.get("full_team_season_goals")
                metadata["goals_over_full_team_season_goals"] = row["goals"] / team_goals if team_goals else None
            player_rows[player["name"]].append({"seed": key[0], "year": key[1], **row, **metadata})
        for league in report["archive"]["leagues"]:
            if league["name"] not in LEAGUES:
                continue
            table = league["table"]
            gf = sum(r["gf"] for r in table)
            ga = sum(r["ga"] for r in table)
            if gf != ga:
                raise ValueError(f"Unbalanced table: {league['name']}, {key}")
            matches = sum(r["played"] for r in table) / 2
            if matches <= 0 or not matches.is_integer():
                raise ValueError(f"Invalid completed league fixture count: {key}")
            ledger = next((r for r in micro.get("leagues", []) if r["name"] == league["name"]), None)
            metrics = dict(zip(micro.get("league_columns", []), ledger["totals"])) if ledger else {}
            if metrics and (metrics["goals"] != gf or metrics["matches"] != matches):
                raise ValueError(f"League ledger/table mismatch: {league['name']}, {key}")
            league_rows[league["name"]].append({"matches": matches, "goals": gf, "teams": len(table), **metrics})
    references = {r["league"]["name"]: r for r in targets["leagues"]}
    leagues = {}
    for name, rows in league_rows.items():
        matches = sum(r["matches"] for r in rows)
        stats = {"matches": int(matches), "goals_per_match": sum(r["goals"] for r in rows) / matches}
        team_seasons = sum(r["teams"] for r in rows)
        stats["team_seasons"] = team_seasons
        stats["goals_per_team_season"] = sum(r["goals"] for r in rows) / team_seasons
        for metric in ("xg", "shots", "sot", "corners", "fouls"):
            stats[f"{metric}_per_match"] = (sum(r[metric] for r in rows) / matches
                                               if all(metric in r for r in rows) else None)
        reference = references[LEAGUES[name]]
        mean = reference["team_metrics"]["goals_team_match"]["distribution"].get("mean")
        stats["reference_goals_per_match_rounded_team_rates"] = None if mean is None else mean * 2
        table = reference.get("table", {})
        exact = table.get("goals_per_match")
        stats["reference_goals_per_match_exact_table"] = exact
        stats["reference_goals_per_team_season"] = table["goals"] / table["teams"] if table.get("teams") else None
        stats["relative_goal_rate_error"] = stats["goals_per_match"] / exact - 1 if exact else None
        stats["reference_season"] = reference["season"]
        leagues[name] = stats
    all_rows = [r for rows in player_rows.values() for r in rows]
    return {
        "scope": "Instrumented season-start FWD sample with shooting >=88 and composure >=80; league only",
        "completed_world_seasons": len(seen), "checked_match_ledgers": checked_matches,
        "cohort": summarize(all_rows),
        "players": {name: {**summarize(rows), "seasons": rows} for name, rows in sorted(player_rows.items())},
        "leagues": leagues,
        "caveat": "Ratios use summed goals / summed xG, not mean season ratios. No season is forced into a band. Rounded provider team rates are a reference, not exact league totals. Observed leagues come from match ledgers; multi-league totals are not split. Team-goal denominator, when available, covers the represented club's full season, not only the player's minutes or tenure.",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reports", nargs="+", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    reports = []
    for path in args.reports:
        reports.extend(json.loads(path.read_text(encoding="utf-8")))
    result = audit(reports, json.loads(TARGETS.read_text(encoding="utf-8")))
    text = json.dumps(result, indent=2, ensure_ascii=False)
    if args.output:
        args.output.write_text(text + "\n", encoding="utf-8")
    compact = {**result, "players": {k: {x: y for x, y in v.items() if x != "seasons"}
                                     for k, v in result["players"].items()}}
    print(json.dumps(compact, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
