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


def opportunity_tails(reports, targets):
    """Describe league tails from all retained players, not an elite selection.

    A transfer between leagues does not make either league own the entire
    combined season. Keep those records separate until match-level splits are
    available. Missing penalties also remain missing, never assumed zero.
    """
    seasons, missing, unsplit = [], [], []
    required = {"apps", "minutes", "goals", "assists", "shots", "xg", "key_passes"}
    seen = set()
    for report in reports:
        key = {"seed": report["seed"], "year": report["year"]}
        pair = key["seed"], key["year"]
        if pair in seen:
            raise ValueError(f"Duplicate tail ledger season: {pair}")
        seen.add(pair)
        micro = report.get("micro", {})
        columns = micro.get("player_columns", [])
        if not required.issubset(columns) or not micro.get("players"):
            missing.append(key)
            continue
        names = {league["league_idx"]: league["name"] for league in report["archive"]["leagues"]}
        by_league, player_ids = defaultdict(list), set()
        for player in micro["players"]:
            if player.get("scope") != "league":
                continue
            totals = player.get("totals", [])
            if (len(totals) != len(columns) or len(set(columns)) != len(columns)
                    or player["id"] in player_ids):
                raise ValueError(f"Malformed or duplicate tail ledger: {pair}, {player.get('id')}")
            player_ids.add(player["id"])
            stats = dict(zip(columns, totals))
            if any(isinstance(stats[k], bool) or not isinstance(stats[k], (int, float))
                   or not math.isfinite(stats[k]) or stats[k] < 0 for k in required):
                raise ValueError(f"Invalid tail ledger totals: {pair}, {player['id']}")
            if stats["apps"] == 0:
                continue
            leagues = [names.get(i) for i in player.get("league_ids") or []]
            if not any(name in LEAGUES for name in leagues):
                continue
            record = {"id": player["id"], "name": player.get("name"),
                      "position": player.get("position"),
                      **{k: stats[k] for k in sorted(required)},
                      "penalties": stats.get("penalties"),
                      "club_ids": player.get("club_ids"), "observed_leagues": leagues,
                      "goals_per_xg": stats["goals"] / stats["xg"] if stats["xg"] else None,
                      "shots_per_90": stats["shots"] * 90 / stats["minutes"] if stats["minutes"] else None,
                      "xg_per_shot": stats["xg"] / stats["shots"] if stats["shots"] else None,
                      "minutes_per_appearance": stats["minutes"] / stats["apps"],
                      "full_team_season_goals": player.get("full_team_season_goals"),
                      "goals_over_full_team_season_goals": stats["goals"] / player["full_team_season_goals"]
                          if player.get("full_team_season_goals") else None}
            if len(leagues) != 1:
                unsplit.append({**key, **record})
                continue
            by_league[leagues[0]].append(record)
        for league, records in sorted(by_league.items()):
            seasons.append({**key, "league": league, "observed_single_league_players": len(records),
                            "top_scorers": sorted(records, key=lambda row: (-row["goals"], row["id"]))[:5],
                            "top_creators": sorted(records, key=lambda row: (-row["assists"], row["id"]))[:5]})
    references = {}
    for source in targets["leagues"]:
        name = source["league"]["name"]
        if name not in LEAGUES.values():
            continue
        metrics = source.get("player_metrics", {})
        references[name] = {"season": source["season"], **{
            metric: {"leader": data.get("leaders", [None])[0] if data.get("leaders") else None,
                     "title": data.get("title"), "format": data.get("format"),
                     "scope": "Saved provider metric; preserve its units and coverage, not an inferred all-competition total"}
            for metric in ("goals", "goal_assist") if (data := metrics.get(metric))}}
    return {"scope": "Big Five league-only goals/assists from all retained player ledgers, five leaders per season and metric",
            "seasons": seasons, "missing_ledger_seasons": missing,
            "unsplit_multi_league_cases": unsplit, "references": references,
            "limits": "Absent penalties are null. Multi-league totals are not assigned to either league. Goals/team goals uses the represented club's full season, not time on pitch. Leader tails are descriptive, not record ceilings or a population-wide distribution."}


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
        "opportunity_tails": opportunity_tails(reports, targets),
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
                                     for k, v in result["players"].items()},
               "opportunity_tails": {"league_seasons": len(result["opportunity_tails"]["seasons"]),
                   "missing_ledger_seasons": result["opportunity_tails"]["missing_ledger_seasons"],
                   "unsplit_multi_league_cases": len(result["opportunity_tails"]["unsplit_multi_league_cases"])}}
    # Saved JSON retains Unicode names; stdout also works under legacy Windows
    # code pages when redirected by the validation runner.
    print(json.dumps(compact, indent=2, ensure_ascii=True))


if __name__ == "__main__":
    main()
