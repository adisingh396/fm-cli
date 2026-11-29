"""Audit a dated FotMob UCL field against genuine rated database profiles.

Never infer an identity by fuzzy matching, treat simregen rows as source players,
or invent attributes when a team/squad route is missing. This builds reference
data, not a strength table or a permanent list of entitled qualifiers.
"""

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path


# Identity aliases only. No ratings, strength adjustments or qualification boosts.
ALIASES = {
    9847: "Paris SG", 8634: "FC Barcelona", 8636: "Lombardia FC",
    9823: "FC Bayern München", 9906: "Atlético de Madrid", 10260: "Man Utd",
    8402: "FK Bodø/Glimt", 10205: "Villarreal CF", 8686: "AS Roma",
    8478: "Viking FK", 9875: "SSC Napoli", 8639: "LOSC Lille",
    8640: "PSV", 951893: "Sabah", 8588: "RC Lens", 7787: "Slavia Praha",
}

# Verified against UEFA's published 27 August 2026 draw-pots article. These
# seed the reference season only, never future simulated seasons.
POT_SOURCE = "https://www.uefa.com/uefachampionsleague/news/02a8-21717d0c6cb5-03a9a5ff1552-1000--champions-league-league-phase-draw-pots-confirmed/"
POTS = {team: pot for pot, teams in enumerate([
    [9847, 9823, 8633, 8650, 8636, 8456, 9825, 8634, 9906],
    [9789, 8686, 9768, 10252, 9773, 10260, 8342, 8603, 8640],
    [10235, 8639, 8402, 9875, 178475, 10205, 8695, 9728, 8637],
    [7787, 6019, 10269, 8563, 9977, 10171, 8588, 8478, 951893],
], 1) for team in teams}


def build(source, players, squad_sources=None, estimate_source=None):
    payload = source.get("payload", source)
    season = payload.get("details", {}).get("selectedSeason")
    tables = payload.get("table") or []
    rows = tables[0].get("data", {}).get("table", {}).get("all", []) if tables else []
    ids = [int(row["id"]) for row in rows]
    if not season or len(ids) != 36 or len(set(ids)) != 36:
        raise ValueError("Expected an identified season and 36 distinct league-phase clubs")
    real = defaultdict(list)
    generated = Counter()
    for player in players:
        if player.get("gender") != "Men's Football":
            continue
        club = player.get("club", "")
        if player.get("edition") == "simregen":
            generated[club] += 1
        elif float(player.get("overall_rating") or 0) >= 40:
            real[club].append(player)
    clubs = []
    supplements=Counter(p['club'] for p in (estimate_source or {}).get('players',[]))
    for row in sorted(rows, key=lambda row: int(row["id"])):
        team_id = int(row["id"])
        database_name = ALIASES.get(team_id, row["name"])
        profiles = real[database_name]
        club = {
            "fotmob_id": team_id,
            "name": row["name"],
            "database_name": database_name,
            "source_profile_count": len(profiles),
            "synthetic_profile_count": generated[database_name],
            "coverage": "rated_database_squad" if len(profiles) >= 11 else "missing_rated_squad",
            "fotmob_identity_supplement_count": supplements[database_name],
            "source_pot": POTS.get(team_id) if season == "2026/2027" else None,
        }
        if club['coverage']=='missing_rated_squad' and supplements[database_name]>=18:
            club['coverage']='real_identity_squad_with_estimated_attributes'
            club['attribute_provenance']='User-approved engine estimates, NOT published FotMob attributes; existing matched rated profiles are retained at runtime.'
            club['estimate_source']='data/benchmarks/fotmob-squad-estimates.json'
        if team_id in (squad_sources or {}):
            raw = squad_sources[team_id]
            data = raw.get("payload", raw)
            groups = (data.get("squad") or {}).get("squad")
            club["squad_source"] = raw.get("source")
            club["squad_route_status"] = "available" if groups else "missing"
            club["observed_squad"] = [
                {key: member.get(key) for key in ("id", "name", "dateOfBirth", "cname", "positionIdsDesc")}
                for group in groups or [] if group.get("title") != "coach"
                for member in group.get("members", [])
            ]
        clubs.append(club)
    return {
        "schema": "ucl-source-field-v1",
        "season": season,
        "retrieved_at": source.get("retrieved_at"),
        "source": source.get("source"),
        "pot_source": POT_SOURCE if season == "2026/2027" else None,
        "scope": "League-phase identities only; not qualifiers, match results or game attributes",
        "rated_squad_coverage": sum(c["coverage"] == "rated_database_squad" for c in clubs),
        "real_identity_squad_coverage": sum(c['coverage']!='missing_rated_squad' for c in clubs),
        "clubs": clubs,
        "limitations": [
            "Database attributes remain the existing FC-style snapshot, not FotMob attributes.",
            "Verified roster identities may use the separately labelled, user-approved engine estimate supplement; those attributes are not claimed as published FotMob ratings.",
            "Missing squad routes remain missing; synthetic database rows do not close a coverage gap.",
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--players", type=Path, default=Path("data/players.csv"))
    parser.add_argument("--squad-source", action="append", default=[], metavar="ID=PATH")
    parser.add_argument('--estimate-source',type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    squads = {}
    for item in args.squad_source:
        team_id, path = item.split("=", 1)
        squads[int(team_id)] = json.loads(Path(path).read_text(encoding="utf-8"))
    with args.players.open(encoding="utf-8-sig", newline="") as handle:
        result = build(json.loads(args.source.read_text(encoding="utf-8")), csv.DictReader(handle), squads,
                       json.loads(args.estimate_source.read_text(encoding='utf8')) if args.estimate_source else None)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"season": result["season"], "rated_squads": result["rated_squad_coverage"],
                      "real_identity_squads":result['real_identity_squad_coverage'],
                      "missing": [c["name"] for c in result["clubs"] if c["coverage"] == "missing_rated_squad"]}))


if __name__ == "__main__":
    main()
