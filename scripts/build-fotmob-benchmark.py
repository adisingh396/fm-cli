"""Build compact, reproducible targets from the saved FotMob MCP snapshots.

The snapshots in data/benchmarks are the evidence. This script does not make
network requests and never fills unavailable provider metrics with estimates.
"""

from __future__ import annotations

import json
import hashlib
import math
import statistics
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "benchmarks"
OUT = DATA / "fotmob-2025-26-targets.json"


def percentile(values: list[float], q: float) -> float | None:
    if not values:
        return None
    xs = sorted(values)
    pos = (len(xs) - 1) * q
    lo, hi = math.floor(pos), math.ceil(pos)
    if lo == hi:
        return xs[lo]
    return xs[lo] * (hi - pos) + xs[hi] * (pos - lo)


def describe(values) -> dict:
    xs = [float(x) for x in values if isinstance(x, (int, float)) and math.isfinite(x)]
    if not xs:
        return {"count": 0}
    return {
        "count": len(xs),
        "min": min(xs),
        "p10": percentile(xs, 0.10),
        "median": statistics.median(xs),
        "mean": statistics.fmean(xs),
        "p90": percentile(xs, 0.90),
        "max": max(xs),
        "stdev": statistics.pstdev(xs),
    }


def score(score_str: str | None) -> tuple[int, int] | None:
    if not score_str or "-" not in score_str:
        return None
    try:
        left, right = score_str.split("-", 1)
        return int(left.strip()), int(right.strip())
    except ValueError:
        return None


def metric_map(snapshot: dict) -> dict[tuple[str, str], dict]:
    return {(m["type"], m["stat"]): m for m in snapshot.get("metrics", [])}


def compact_metric(metric: dict) -> dict:
    rows = metric.get("rows", [])
    values = [r.get("statValue", {}).get("value") for r in rows]
    return {
        "title": metric.get("title"),
        "category": metric.get("category"),
        "format": next((r.get("statValue", {}).get("format") for r in rows if r.get("statValue")), None),
        "distribution": describe(values),
        "leaders": [
            {
                "rank": r.get("rank"),
                "id": r.get("id"),
                "team_id": r.get("teamId"),
                "name": r.get("name"),
                "value": r.get("statValue", {}).get("value"),
                "substat": r.get("substatValue", {}).get("value"),
            }
            for r in rows[:10]
        ],
    }


def league_target(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    # Tournament snapshots also include a best-third-place ranking. Those are
    # repeated group rows, not twelve additional national teams.
    unique_teams = {}
    for row in data["standings"]:
        unique_teams.setdefault(row["id"], row)
    table = list(unique_teams.values())
    is_tournament = len({row.get("group") for row in table}) > 1
    fixtures = [m for m in data["fixtures"] if m.get("finished") and not m.get("cancelled")]
    scores = [s for m in fixtures if (s := score(m.get("score"))) is not None]
    home_wins = sum(a > b for a, b in scores)
    away_wins = sum(a < b for a, b in scores)
    draws = sum(a == b for a, b in scores)
    gf = [score(r.get("scoresStr"))[0] for r in table if score(r.get("scoresStr"))]
    ga = [score(r.get("scoresStr"))[1] for r in table if score(r.get("scoresStr"))]
    points = [r["pts"] for r in table]
    metrics = metric_map(data)
    return {
        "source_file": path.name,
        "source": data["source"],
        "retrieved_at": data["retrieved_at"],
        "league": data["league"],
        "season": data["season"],
        "provider_season_id": data["provider_season_id"],
        "coverage": data["validation"],
        "table": {
            "teams": len(table),
            "matches": len(scores),
            "goals": sum(a + b for a, b in scores),
            "goals_per_match": sum(a + b for a, b in scores) / max(1, len(scores)),
            "home_win_rate": home_wins / max(1, len(scores)),
            "draw_rate": draws / max(1, len(scores)),
            "away_win_rate": away_wins / max(1, len(scores)),
            "scope": "group standings" if is_tournament else "domestic league final standings",
            "champion": table[0] if table and not is_tournament else None,
            "points": describe(points),
            "goals_for": describe(gf),
            "goals_against": describe(ga),
            "final_standings": table,
        },
        "team_metrics": {
            stat: compact_metric(m) for (kind, stat), m in metrics.items() if kind == "teams"
        },
        "player_metrics": {
            stat: compact_metric(m) for (kind, stat), m in metrics.items() if kind == "players"
        },
    }


def transfer_target(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    transfers = data["transfers"]
    fees = []
    for row in transfers:
        fee = (row.get("fee") or {}).get("value") or row.get("amountEuroEstimated")
        if isinstance(fee, (int, float)) and fee > 0:
            fees.append(fee)
    return {
        "source_file": path.name,
        "source": data["source"],
        "retrieved_at": data["retrieved_at"],
        "window": data["window"],
        "scope": data["scope"],
        "coverage": data["validation"],
        "fee_eur": describe(fees),
        "top_fees": sorted(
            [
                {
                    "name": row["name"],
                    "from": row.get("fromClubFullName") or row.get("fromClub"),
                    "to": row.get("toClubFullName") or row.get("toClub"),
                    "fee_eur": (row.get("fee") or {}).get("value") or row.get("amountEuroEstimated"),
                    "loan": bool(row.get("onLoan")),
                }
                for row in transfers
                if (row.get("fee") or {}).get("value") or row.get("amountEuroEstimated")
            ],
            key=lambda row: row["fee_eur"],
            reverse=True,
        )[:25],
    }


def main() -> None:
    files = [
        DATA / "league-premier-league.json",
        DATA / "league-laliga.json",
        DATA / "league-serie-a.json",
        DATA / "league-bundesliga.json",
        DATA / "league-ligue-1.json",
        DATA / "league-world-cup.json",
    ]
    missing = [str(path) for path in files if not path.exists()]
    if missing:
        raise SystemExit(f"Missing snapshots: {missing}")
    result = {
        "schema": 1,
        "description": "Observed 2025-26 Big Five and 2026 World Cup distributions; not exact-match mandates.",
        "leagues": [league_target(path) for path in files],
        "transfers": transfer_target(DATA / "transfers-big-five-2025-26.json"),
    }
    OUT.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # Only immutable input snapshots belong in this manifest. A manifest
    # cannot include its own hash; derived targets are rebuilt above.
    evidence = files + [DATA / "transfers-big-five-2025-26.json"]
    manifest = [
        {"File": path.name, "Bytes": path.stat().st_size,
         "SHA256": hashlib.sha256(path.read_bytes()).hexdigest().upper()}
        for path in sorted(evidence)
    ]
    (DATA / "fotmob-2025-26-manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    for league in result["leagues"]:
        t = league["table"]
        title = f"champion {t['champion']['pts']} pts" if t['champion'] else f"{t['teams']} teams; group standings"
        print(f"{league['league']['name']:<16} {t['matches']:>3} matches, {t['goals_per_match']:.2f} goals/match, {title}")
    print(f"Wrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
