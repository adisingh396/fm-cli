"""Audit the actual fm-cli web simulation, without fixture-specific tuning.

Start a freshly built `fm serve` with FM_API_SEED pinned, then run:
  python scripts/simulation-audit.py --url http://127.0.0.1:8101 --weeks 40

--weeks explicitly advances that server's world. Omit it for read-only checks.
Uses only the Python standard library. Fails on accounting inconsistencies;
league averages are diagnostics, not promises that every league is identical.
"""

import argparse
import json
import math
from collections import defaultdict
from urllib.request import Request, urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8099")
    parser.add_argument("--weeks", type=int, default=0)
    parser.add_argument("--details-per-league", type=int, default=10)
    args = parser.parse_args()
    if args.weeks < 0 or args.details_per_league < 0:
        parser.error("week and sample counts cannot be negative")

    def api(path, payload=None):
        data = None if payload is None else json.dumps(payload).encode()
        request = Request(args.url.rstrip("/") + path, data=data,
                          headers={"Content-Type": "application/json"})
        with urlopen(request, timeout=300) as response:
            result = json.load(response)
        assert "error" not in result, result
        return result

    for start in range(0, args.weeks, 10):
        progress = api("/api/simulate/week", {"weeks": min(10, args.weeks - start)})
        print(f"Week {progress['week']}: {progress['matches_played']} new matches", flush=True)

    matches = api("/api/matches?week=all")["matches"]
    assert matches, "No matches. Advance the world with --weeks first."
    groups = defaultdict(list)
    sampled = defaultdict(int)
    details_checked = 0
    short_lineups = 0
    for m in matches:
        groups[m["league"]].append(m)
        goals = [m["home_goals"], m["away_goals"]]
        assert 92 <= m["duration"] <= 98, m["id"]
        assert 0 <= m["possession"] <= 100
        for side in (0, 1):
            assert goals[side] <= m["on_target"][side] <= m["shots"][side], m["id"]
            assert m["passes_completed"][side] <= m["passes_attempted"][side]
            assert math.isfinite(m["xg"][side]) and 0 <= m["xg"][side] <= m["shots"][side]
        if sampled[m["league"]] >= args.details_per_league:
            continue
        sampled[m["league"]] += 1
        d = api(f"/api/match/{m['id']}")
        events = d["events"]
        assert all(1 <= e["minute"] <= m["duration"] for e in events), m["id"]
        assert [e["minute"] for e in events] == sorted(e["minute"] for e in events)
        for side, prefix in enumerate(("home", "away")):
            lines = d[f"{prefix}_stats"]
            # Thin source rosters can legitimately be short through bans or
            # injuries. Report these instead of silently inventing players.
            starters = len(d[f"{prefix}_lineup"])
            assert 7 <= starters <= 11, (m["id"], starters)
            short_lineups += starters < 11
            assert len({s["id"] for s in lines}) == len(lines), m["id"]
            assert sum(s["goals"] for s in lines) == goals[side], m["id"]
            assert abs(sum(s["xg"] for s in lines) - m["xg"][side]) < 0.0001, m["id"]
            for key, player_key in (("shots", "shots"), ("on_target", "on_target"),
                                    ("saves", "saves"), ("tackles", "tackles"),
                                    ("interceptions", "interceptions"), ("fouls", "fouls")):
                assert sum(s[player_key] for s in lines) == m[key][side], (m["id"], key)
            for s in lines:
                assert 1 <= s["minutes"] <= 90
                assert s["shots"] == 0 or s["xg"] > 0, (m["id"], s["name"])
            goal_events = [e for e in events if e["side"] == prefix and
                           e["type"] in ("goal", "set piece", "penalty")]
            assert len(goal_events) == goals[side], m["id"]
        details_checked += 1

    print(f"\nPASS: {len(matches)} match summaries; {details_checked} full match ledgers")
    print(f"Short starting lineups in sampled details: {short_lineups}")
    print("\nLeague                       Games Goals Shots   xG   SoT  Pass% Corners Tkl   Int  Pens")
    for league, rows in sorted(groups.items()):
        n = len(rows)
        avg = lambda key: sum(sum(m[key]) for m in rows) / n
        goals = sum(m["home_goals"] + m["away_goals"] for m in rows) / n
        attempted = sum(sum(m["passes_attempted"]) for m in rows)
        completed = sum(sum(m["passes_completed"]) for m in rows)
        print(f"{league[:28]:28} {n:5} {goals:5.2f} {avg('shots'):5.1f} "
              f"{avg('xg'):5.2f} {avg('on_target'):5.1f} {100 * completed / max(1, attempted):6.1f} "
              f"{avg('corners'):7.1f} {avg('tackles'):5.1f} {avg('interceptions'):5.1f} {avg('penalties'):5.2f}")


if __name__ == "__main__":
    main()
