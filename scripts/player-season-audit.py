"""Inspect complete recorded player/team seasons, not just the recent-20 list.

python scripts/player-season-audit.py --player 513 --season 2026
Read-only; use a player world ID returned by /api/players/search.
"""

import argparse
import json
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8099")
    parser.add_argument("--player", required=True, type=int)
    parser.add_argument("--season", required=True, type=int)
    parser.add_argument("--output")
    args = parser.parse_args()

    def api(path):
        with urlopen(args.url.rstrip("/") + path, timeout=300) as response:
            return json.load(response)

    player = api(f"/api/player/wp:{args.player}")
    runtime = api("/api/status")
    matches = api(f"/api/matches?season={args.season}")["matches"]
    # Club and national matches: scan the full ledger so mid-season transfers
    # and international caps are not lost by using only the current club.
    ids = [m["id"] for m in matches]
    totals = defaultdict(lambda: dict(apps=0, minutes=0, goals=0, assists=0, shots=0,
                                    on_target=0, xg=0.0, penalties=0, team_goals=0,
                                    team_shots=0, team_xg=0.0))
    teammates = defaultdict(lambda: dict(goals=0, shots=0, xg=0.0, minutes=0))
    with ThreadPoolExecutor(max_workers=12) as workers:
        details = list(workers.map(lambda i: api(f"/api/match/{i}"), ids))
    for d in details:
        for side, prefix in enumerate(("home", "away")):
            lines = d[f"{prefix}_stats"]
            own = next((s for s in lines if s["id"] == args.player), None)
            if own is None:
                continue
            m = d["match"]
            t = totals[m["competition"]]
            t["apps"] += 1
            for key in ("minutes", "goals", "assists", "shots", "on_target", "xg", "penalties"):
                t[key] += own.get(key, 0)
            t["team_goals"] += m[f"{prefix}_goals"]
            t["team_shots"] += m["shots"][side]
            t["team_xg"] += m["xg"][side]
            if m["competition"] == "League":
                for s in lines:
                    for key in ("goals", "shots", "xg", "minutes"):
                        teammates[s["name"]][key] += s[key]
    for t in totals.values():
        for key in ("goals", "shots", "xg"):
            t[f"{key}_per90"] = t[key] * 90 / max(1, t["minutes"])
        t["goal_share"] = t["goals"] / max(1, t["team_goals"])
        t["shot_share"] = t["shots"] / max(1, t["team_shots"])
    published = {k: sum(t[k] for t in totals.values()) for k in ("apps", "goals", "assists", "minutes", "shots", "xg")}
    errors = []
    if runtime.get("year") == args.season:
        for key in ("apps", "goals", "assists"):
            if player.get(f"overall_{key}") != published[key]:
                errors.append(f"displayed overall {key} differs from published match reports")
    history = next((s for s in player.get("season_history", []) if s["year"] == args.season), None)
    if history:
        for key in ("apps", "goals", "assists", "minutes"):
            if history["total"][key] != published[key]:
                errors.append(f"season history {key} differs from published match reports")
    out = dict(player=player["name"], world_id=args.player, season=args.season,
               engine_build=runtime.get("engine_build"), published_total=published,
               goal_share_scope="team goals in this player's appearances",
               competitions=dict(totals), league_teammates=dict(teammates), errors=errors)
    text = json.dumps(out, indent=2, ensure_ascii=True)
    if args.output:
        with open(args.output, "w", encoding="utf-8") as f:
            f.write(text + "\n")
    print(text)
    if errors:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
