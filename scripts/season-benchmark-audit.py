"""Compare one complete fm-cli web season with the saved FotMob reference.

The server must be advanced through a rollover before running. For example:

    python scripts/season-benchmark-audit.py --url http://127.0.0.1:8110 \
        --season 2026 --seed 2025112501 --output data/audits/seed-2025112501.json

Reads all match summaries and detailed player ledgers for that season. No
historical team/player result is imposed on the simulation.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import statistics
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
TARGETS = ROOT / "data" / "benchmarks" / "fotmob-2025-26-targets.json"
DOMESTIC = {"Premier League", "La Liga", "Serie A", "Bundesliga", "Ligue 1"}


def get_json(url: str):
    with urlopen(url, timeout=180) as response:
        return json.load(response)


def parse_score(value: str) -> tuple[int, int]:
    """Parse the player display value as (completed, attempted)."""
    match = re.fullmatch(r"\s*(\d+)\s*/\s*(\d+)\s*", value)
    if not match:
        return 0, 0
    return int(match.group(1)), int(match.group(2))


def describe(values) -> dict:
    xs = [float(v) for v in values if isinstance(v, (int, float)) and math.isfinite(v)]
    if not xs:
        return {"count": 0}
    return {
        "count": len(xs),
        "mean": statistics.fmean(xs),
        "median": statistics.median(xs),
        "min": min(xs),
        "max": max(xs),
        "stdev": statistics.pstdev(xs),
    }


def per_game(metric, games):
    mean = (metric or {}).get("distribution", {}).get("mean")
    return None if mean is None or games <= 0 else mean / games


def empty_player(row: dict) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "nation": row.get("nation"),
        "position": row.get("position"),
        "apps": 0,
        "minutes": 0,
        "goals": 0,
        "assists": 0,
        "shots": 0,
        "on_target": 0,
        "xg": 0.0,
        "key_passes": 0,
        "big_chances_created": 0,
        "passes_attempted": 0,
        "passes_completed": 0,
        "tackles": 0,
        "interceptions": 0,
        "competitions": Counter(),
        "clubs": Counter(),
        "player_goals_by_team_comp": Counter(),
        "player_stats_by_team_comp": defaultdict(lambda: {
            "goals": 0, "assists": 0, "minutes": 0, "shots": 0,
            "on_target": 0, "xg": 0.0, "key_passes": 0,
            "big_chances_created": 0,
        }),
        "team_totals": defaultdict(lambda: {"goals": 0, "xg": 0.0}),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8099")
    parser.add_argument("--season", type=int, required=True)
    parser.add_argument("--seed", type=int, required=True, help="FM_API_SEED used when this server started")
    parser.add_argument("--workers", type=int, default=16)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    base = args.url.rstrip("/")
    runtime = get_json(f"{base}/api/status")
    if runtime.get("seed") != args.seed:
        parser.error(f"server seed {runtime.get('seed')} differs from --seed {args.seed}")
    if args.workers < 1:
        parser.error("--workers must be positive")
    archive = get_json(f"{base}/api/seasons/{args.season}")
    if not archive.get("leagues"):
        parser.error("season must be complete and archived before auditing")
    payload = get_json(f"{base}/api/matches?week=all")
    all_matches = payload["matches"]
    matches = [m for m in all_matches if m.get("season") == args.season]
    if not matches:
        raise SystemExit(f"No match records for season {args.season}")

    targets = json.loads(TARGETS.read_text(encoding="utf-8"))
    target_by_name = {row["league"]["name"]: row for row in targets["leagues"]}
    if "LaLiga" in target_by_name:
        target_by_name["La Liga"] = target_by_name["LaLiga"]
    archive_leagues = {row["name"]: row for row in archive.get("leagues", [])}

    match_agg = defaultdict(lambda: {
        "matches": 0, "goals": 0, "shots": 0, "on_target": 0, "xg": 0.0,
        "corners": 0, "tackles": 0, "interceptions": 0, "fouls": 0,
        "passes_attempted": 0, "passes_completed": 0, "penalties": 0,
        "home_wins": 0, "draws": 0, "away_wins": 0,
    })
    teams = defaultdict(lambda: {"played": 0, "won": 0, "drawn": 0, "lost": 0,
                                  "gf": 0, "ga": 0, "pts": 0})
    competition_team_totals = defaultdict(lambda: {"goals": 0, "xg": 0.0})
    seen_ids = set()
    errors = []
    for m in matches:
        mid = m["id"]
        if mid in seen_ids:
            errors.append(f"duplicate match id {mid}")
        seen_ids.add(mid)
        for idx, side in enumerate(("home", "away")):
            scopes = [m["competition"]]
            if m.get("competition") == "Internationals" and m.get("stage", "").startswith("World Cup"):
                scopes.append("World Cup")
            for scope in scopes:
                totals = competition_team_totals[f"{scope}|{m[side]}"]
                totals["goals"] += m[f"{side}_goals"]
                totals["xg"] += m["xg"][idx]
        assert m["home_goals"] <= m["on_target"][0] <= m["shots"][0], mid
        assert m["away_goals"] <= m["on_target"][1] <= m["shots"][1], mid
        assert all(math.isfinite(x) and x >= 0 for x in m["xg"]), mid
        league = m.get("league", "Unknown")
        row = match_agg[league]
        row["matches"] += 1
        row["goals"] += m["home_goals"] + m["away_goals"]
        for key, field in (("shots", "shots"), ("on_target", "on_target"),
                           ("xg", "xg"), ("corners", "corners"),
                           ("tackles", "tackles"), ("interceptions", "interceptions"),
                           ("fouls", "fouls"), ("passes_attempted", "passes_attempted"),
                           ("passes_completed", "passes_completed"), ("penalties", "penalties")):
            row[key] += sum(m[field])
        if m["home_goals"] > m["away_goals"]:
            row["home_wins"] += 1
        elif m["home_goals"] < m["away_goals"]:
            row["away_wins"] += 1
        else:
            row["draws"] += 1

        if m.get("competition") == "League":
            for idx, side in enumerate(("home", "away")):
                team_id = m[f"{side}_team"]
                t = teams[(league, team_id, m[side])]
                gf, ga = m[f"{side}_goals"], m["away_goals" if side == "home" else "home_goals"]
                t["played"] += 1
                t["gf"] += gf
                t["ga"] += ga
                if gf > ga:
                    t["won"] += 1
                    t["pts"] += 3
                elif gf == ga:
                    t["drawn"] += 1
                    t["pts"] += 1
                else:
                    t["lost"] += 1

    players = {}
    world_cup_players = {}
    details_count = 0

    def read_detail(summary):
        return get_json(f"{base}/api/match/{summary['id']}")

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(read_detail, m): m for m in matches}
        for future in as_completed(futures):
            summary = futures[future]
            try:
                detail = future.result()
            except Exception as exc:
                errors.append(f"match {summary['id']}: {exc}")
                continue
            details_count += 1
            match = detail["match"]
            if match != summary:
                errors.append(f"match {summary['id']}: detail summary differs")
            for idx, side in enumerate(("home", "away")):
                lines = detail[f"{side}_stats"]
                for key, field in (("goals", f"{side}_goals"), ("shots", "shots"),
                                   ("on_target", "on_target"), ("tackles", "tackles"),
                                   ("interceptions", "interceptions")):
                    expected = summary[field] if key == "goals" else summary[field][idx]
                    if sum(s.get(key, 0) for s in lines) != expected:
                        errors.append(f"match {summary['id']} {side}: {key} does not reconcile")
                if abs(sum(s.get("xg", 0) for s in lines) - summary["xg"][idx]) > 0.001:
                    errors.append(f"match {summary['id']} {side}: xG does not reconcile")
            is_world_cup = (match.get("competition") == "Internationals"
                            and str(match.get("stage", "")).startswith("World Cup"))
            for side in ("home", "away"):
                ids = set()
                for line in detail[f"{side}_stats"]:
                    if line.get("source") == "guest-player":
                        continue  # anonymous opponents have no persistent player identity
                    pid = line["id"]
                    if pid in ids:
                        errors.append(f"duplicate player {pid} in match {match['id']} {side}")
                    ids.add(pid)
                    p = players.setdefault(pid, empty_player(line))
                    if line.get("minutes", 0) > 0:
                        p["apps"] += 1
                    for key in ("minutes", "goals", "assists", "shots", "on_target", "key_passes",
                                "big_chances_created", "tackles", "interceptions"):
                        p[key] += line.get(key, 0) or 0
                    p["xg"] += line.get("xg", 0.0) or 0.0
                    completed, attempted = parse_score(line.get("passes", ""))
                    p["passes_attempted"] += attempted
                    p["passes_completed"] += completed
                    p["competitions"][match["competition"]] += 1
                    p["clubs"][match[side]] += 1
                    comp_team = f"{match['competition']}|{match[side]}"
                    # Entire team season, including games this player missed.
                    p["team_totals"][comp_team] = dict(competition_team_totals[comp_team])
                    p["player_goals_by_team_comp"][comp_team] += line.get("goals", 0) or 0
                    scoped = p["player_stats_by_team_comp"][comp_team]
                    for key in ("goals", "assists", "minutes", "shots", "on_target",
                                "key_passes", "big_chances_created"):
                        scoped[key] += line.get(key, 0) or 0
                    scoped["xg"] += line.get("xg", 0.0) or 0.0
                    if is_world_cup:
                        wc = world_cup_players.setdefault(pid, empty_player(line))
                        if line.get("minutes", 0) > 0:
                            wc["apps"] += 1
                        for key in ("minutes", "goals", "assists", "shots", "on_target",
                                    "key_passes", "big_chances_created"):
                            wc[key] += line.get(key, 0) or 0
                        wc["xg"] += line.get("xg", 0.0) or 0.0
                        wc_team = f"World Cup|{match[side]}"
                        wc["team_totals"][wc_team] = dict(competition_team_totals[wc_team])
                        wc["player_goals_by_team_comp"][wc_team] += line.get("goals", 0) or 0
                        wc_scoped = wc["player_stats_by_team_comp"][wc_team]
                        for key in ("goals", "assists", "minutes", "shots", "on_target",
                                    "key_passes", "big_chances_created"):
                            wc_scoped[key] += line.get(key, 0) or 0
                        wc_scoped["xg"] += line.get("xg", 0.0) or 0.0

    if details_count != len(matches):
        errors.append(f"detailed ledgers cover {details_count}/{len(matches)} matches")

    leagues = {}
    for name, agg in match_agg.items():
        n = agg["matches"]
        if not n:
            continue
        played_teams = [
            {"id": key[1], "name": key[2], **value}
            for key, value in teams.items() if key[0] == name
        ]
        played_teams.sort(key=lambda t: (-t["pts"], -(t["gf"] - t["ga"]), -t["gf"], t["name"]))
        target = target_by_name.get(name)
        actual_table = archive_leagues.get(name, {}).get("table", [])
        table_by_id = {t["id"]: t for t in played_teams}
        for archived in actual_table:
            reconstructed = table_by_id.get(archived["id"], {})
            for key in ("played", "won", "drawn", "lost", "gf", "ga", "pts"):
                if reconstructed.get(key) != archived.get(key):
                    errors.append(f"{name} team {archived['id']}: archived {key} differs from fixtures")
        leader = archive_leagues.get(name, {}).get("top_scorer")
        metrics = {
            "matches": n,
            "goals_per_match": agg["goals"] / n,
            "shots_per_match": agg["shots"] / n,
            "on_target_per_match": agg["on_target"] / n,
            "xg_per_match": agg["xg"] / n,
            "corners_per_match": agg["corners"] / n,
            "tackles_per_match": agg["tackles"] / n,
            "interceptions_per_match": agg["interceptions"] / n,
            "fouls_per_match": agg["fouls"] / n,
            "passes_attempted_per_match": agg["passes_attempted"] / n,
            "passes_completed_per_team_match": agg["passes_completed"] / n / 2,
            "pass_completion_pct": 100 * agg["passes_completed"] / max(1, agg["passes_attempted"]),
            "home_win_rate": agg["home_wins"] / n,
            "draw_rate": agg["draws"] / n,
            "away_win_rate": agg["away_wins"] / n,
            "points": describe([t["pts"] for t in played_teams]),
            "team_goals_for": describe([t["gf"] for t in played_teams]),
            "team_goals_against": describe([t["ga"] for t in played_teams]),
            "top_scorer": leader,
        }
        if target:
            real = target["table"]
            team_games = real["matches"] * 2 / max(1, real["teams"])
            metrics["fotmob_reference"] = {
                "matches": real["matches"],
                "goals_per_match": real["goals_per_match"],
                "points": real["points"],
                "goals_for": real["goals_for"],
                "goals_against": real["goals_against"],
                "team_microstats": {
                    "accurate_pass_team_per_match": target["team_metrics"].get("accurate_pass_team", {}).get("distribution", {}).get("mean"),
                    "tackles_team_per_match": target["team_metrics"].get("total_tackle_team", {}).get("distribution", {}).get("mean"),
                    "interceptions_team_per_match": target["team_metrics"].get("interception_team", {}).get("distribution", {}).get("mean"),
                    "corners_team_per_match": per_game(target["team_metrics"].get("corner_taken_team"), team_games),
                    "xg_per_team_match": per_game(target["team_metrics"].get("expected_goals_team"), team_games),
                },
            }
        leagues[name] = {
            "metrics": metrics,
            "simulated_table": played_teams,
            "fotmob_final_table": target["table"]["final_standings"] if target else None,
            "archive_final_table": actual_table,
        }

    for p in players.values():
        p["goals_per90"] = p["goals"] * 90 / max(1, p["minutes"])
        p["assists_per90"] = p["assists"] * 90 / max(1, p["minutes"])
        p["xg_per90"] = p["xg"] * 90 / max(1, p["minutes"])
        p["competitions"] = dict(p["competitions"])
        p["clubs"] = dict(p["clubs"])
        p["player_goals_by_team_comp"] = dict(p["player_goals_by_team_comp"])
        p["player_stats_by_team_comp"] = dict(p["player_stats_by_team_comp"])
        p["team_totals"] = dict(p["team_totals"])
        p["goal_share_by_team_competition"] = {
            key: p["player_goals_by_team_comp"].get(key, 0) / max(1, totals["goals"])
            for key, totals in p["team_totals"].items()
        }

    for p in world_cup_players.values():
        p["goals_per90"] = p["goals"] * 90 / max(1, p["minutes"])
        p["assists_per90"] = p["assists"] * 90 / max(1, p["minutes"])
        p["xg_per90"] = p["xg"] * 90 / max(1, p["minutes"])
        p["competitions"] = dict(p["competitions"])
        p["clubs"] = dict(p["clubs"])
        p["player_goals_by_team_comp"] = dict(p["player_goals_by_team_comp"])
        p["player_stats_by_team_comp"] = dict(p["player_stats_by_team_comp"])
        p["team_totals"] = dict(p["team_totals"])
        p["goal_share_by_team_competition"] = {
            key: p["player_goals_by_team_comp"].get(key, 0) / max(1, totals["goals"])
            for key, totals in p["team_totals"].items()
        }

    player_rows = list(players.values())
    output = {
        "schema": 1,
        "source": "fm-cli web simulation API",
        "season": args.season,
        "seed": args.seed,
        "engine_build": runtime.get("engine_build"),
        "matches": len(matches),
        "detailed_ledgers": details_count,
        "coverage": {
            "unique_match_ids": len(seen_ids),
            "detail_errors": len(errors),
            "players_with_minutes": sum(p["minutes"] > 0 for p in player_rows),
        },
        "league_match_counts": dict(Counter(m.get("league", "Unknown") for m in matches)),
        "leagues": leagues,
        "player_leaders": {
            "goals": sorted(player_rows, key=lambda p: (-p["goals"], -p["minutes"]))[:50],
            "assists": sorted(player_rows, key=lambda p: (-p["assists"], -p["minutes"]))[:50],
            "xg": sorted(player_rows, key=lambda p: (-p["xg"], -p["minutes"]))[:50],
            "key_passes": sorted(player_rows, key=lambda p: (-p["key_passes"], -p["minutes"]))[:50],
        },
        "player_records": sorted(player_rows, key=lambda p: p["name"].casefold()),
        "ballon_dor_top_30": archive.get("awards", {}).get("ballon_dor", []),
        "world_cup": {
            "player_records": sorted(world_cup_players.values(), key=lambda p: p["id"]),
            "matches": [
                m for m in matches
                if m.get("competition") == "Internationals" and str(m.get("stage", "")).startswith("World Cup")
            ],
            "archive": archive.get("international"),
            "player_leaders": {
                "goals": sorted(world_cup_players.values(), key=lambda p: (-p["goals"], -p["minutes"]))[:50],
                "assists": sorted(world_cup_players.values(), key=lambda p: (-p["assists"], -p["minutes"]))[:50],
                "xg": sorted(world_cup_players.values(), key=lambda p: (-p["xg"], -p["minutes"]))[:50],
                "key_passes": sorted(world_cup_players.values(), key=lambda p: (-p["key_passes"], -p["minutes"]))[:50],
            },
        },
        "errors": errors,
    }

    out_path = Path(args.output)
    if not out_path.is_absolute():
        out_path = ROOT / out_path
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(output, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"season {args.season}, seed {args.seed}: {len(matches)} match summaries, {details_count} full ledgers, {len(errors)} errors")
    print("League                 matches goals shots  xG corners passes/team tackles/team interceptions/team")
    for name in sorted(DOMESTIC):
        if name not in leagues:
            continue
        m = leagues[name]["metrics"]
        print(f"{name:21} {m['matches']:>4} {m['goals_per_match']:5.2f} {m['shots_per_match']:5.1f} {m['xg_per_match']:5.2f} {m['corners_per_match']:7.1f} {m['passes_completed_per_team_match']:11.1f} {m['tackles_per_match']/2:11.1f} {m['interceptions_per_match']/2:17.1f}")
    print(f"saved {out_path}")
    if errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
