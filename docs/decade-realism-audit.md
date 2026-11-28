# Ten-year realism audit: international workload and microstats

Audit date: 26 November 2026. Simulation editions: 2026-2035. These are
counterfactual game seasons, not predictions or replayed historical results.

## Why four France appearances kept recurring

`friendly_windows` previously received only four regular match rounds per year.
The web scheduled two in each of two release blocks. In years when France had
no simulated major tournament, a selected player could therefore finish with
four appearances. In the new baseline ten-year replay (seed 17), Mbappé did
exactly that in 2027 and 2029. Injuries were not the explanation for that
fixture ceiling.

Extra guest matches were not a satisfactory substitute: their host selection
chose the first/strongest same-confederation nation, creating additional caps
against anonymous opponents for certain strong nations. This also affected
international goals, workload and award inputs.

### Real-world scope check

FotMob player 701154's national-team career rows include four appearances in
2025/26 World Cup qualifying. That is a **competition-season** row, not his
complete senior international calendar year. His dated FFF match table shows:

| Calendar year | Senior France appearances | Competition split |
| --- | ---: | --- |
| 2023 | 9 | 8 EURO qualifiers, 1 friendly |
| 2024 | 11 | 5 EURO, 4 friendlies, 2 Nations League |
| 2025 | 8 | 4 World Cup qualifiers, 4 Nations League |

The unused-substitute row against the Netherlands on 21 June 2024 does not
count. FFF's displayed match minutes include added time; this audit does not
compare those directly with the game's regulation-minute counters. Nations
League rows also span calendar years, so assigning a whole row to its first
year would be wrong.

Sources and retrieval coverage:

- [FotMob player profile](https://www.fotmob.com/players/701154/kylian-mbappe),
  retrieved 26 November 2026 through the verified `player_data` route. Raw
  snapshot: `data/benchmarks/mbappe-fotmob-profile-20261126.json`.
- [FFF senior profile and dated match table](https://www.fff.fr/equipe-nationale/joueur/8566-mbappe-kylian/fiche.html).
  Primary indexed table retrieved; direct HTTP fetch returned 403. The 2024
  and 2025 appearance dates are retained in
  `data/benchmarks/international-appearance-reference.json`.
- [FIFA's published 2025-2030 calendar](https://inside.fifa.com/organisation/fifa-council/media-releases/fifa-council-approves-international-match-calendars),
  fetched directly: from 2026, March 2, June 2, September/October 4 and November
  2 match opportunities, with major finals additional. This is capacity, not a
  guaranteed cap total for any player.

Google AI Mode was attempted first, but its persistent Chrome session failed
to launch. Its answer was not substituted for primary evidence. Follow-up
team-filtered FotMob deep-stat requests failed; the complete saved 2025/26
league snapshots remain the comparison corpus. The public
[Real Madrid fouls table](https://www.fotmob.com/leagues/87/stats/season/27233/players/fouls/team/8633/real-madrid)
was fetched directly and confirms Mbappé's 0.4 fouls per 90 and four yellows.

## Localized mechanism corrections

- Batch and web scheduling share ten regular opportunities, with the web
  using four release blocks containing 4/2/2/2 matches. Club fixtures do not
  share those blocks. These are abstract game slots, not exact FIFA dates.
- Guest fixtures fill an unpaired nation's bye instead of adding fixtures
  beyond the release capacity or favouring the strongest host.
- Injured, club-retired and internationally retired players are excluded from
  national squads, starting XIs and benches. The XI/bench checks also apply to
  an injury sustained after the initial squad was assembled.
- International fixtures no longer grant the entire world pool additional
  fatigue recovery after every match. The participating players' existing
  between-fixture recovery remains in `play_nation_crowd`.
- No player gets compulsory appearances or a name-specific scoring adjustment.

## What the retained old ten-year report does and does not establish

`season_10yr.md` was inspected without overwriting it. It reports Paris SG
winning 10/10 league titles, Lombardia FC 8/10, Barcelona 5/10 Champions
Leagues, and Lamine Yamal five Ballons d'Or. Those concentrations deserve
investigation across seeds, but one winner list is not evidence that any
particular championship or award outcome must be prohibited.

That report uses the removed name-hash "Narrative & recency" award component
and contains neither a seed/build fingerprint nor full match ledgers. Its
microstats therefore cannot be independently certified from the prose. The
fresh measured runs use the current web simulation and retain every ledger,
elite-player season record, all top-30 award components and all eleven XI
selections. The batch sandbox still has different competition coverage and
timing; the two paths are not claimed to be identical.

## Audit method and artifacts

The ignored `complete_world_records_and_award_contenders` test now accepts
`FM_VALIDATION_YEARS` and `FM_VALIDATION_SEEDS`. Its normal default remains
three seeds over two seasons. Decade runs reconstruct every player's
competition-scoped appearances, minutes, goals, assists, shots, shots on
target, xG, creation, passing, dribbling, defensive actions, fouls, cards and
saves from retained match lines, rather than reading a top-scorer list or the
next season's reset counters.

Each match checks unique player IDs, goal/shot/xG reconciliation, finite xG,
shot and completion ordering and regulation-minute bounds. Final league goals
are checked against fixtures; final tables must balance games, wins/losses and
goals. Top-30 award appearances/goals/assists are checked against full-season
ledgers; component sums, ranking order, XI quotas, uniqueness and positional
cutoffs are checked separately. The dedicated summer regression checks all
players' published counters against visible reports while the tournament is
being revealed.

`scripts/decade-audit.py` compares all five major domestic leagues with the
saved completed FotMob 2025/26 corpus. Team rates use both teams per match,
except completed passes per team. Season-total provider metrics are divided
by league matches, not confused with already-normalized per-match figures.
Player distributions use per-90 denominators and at least 900 simulated league
minutes; FotMob's own leaderboard qualification can differ. These comparisons
are diagnostic, not formal significance tests or universal future targets.
An absolute 15% team-rate gap is a screening flag only.

For single-club players, goal share uses that club's full-season league goals,
including matches the player missed. Multi-club shares remain unavailable
rather than using a misleading denominator. Club and country are kept apart,
and World Cup lines are not counted twice in all-international totals.

Artifacts:

- `%LOCALAPPDATA%\Temp\opencode\fm-validation\decade-before-international.json`:
  seed 17, ten seasons, after the preceding foul-attribution correction but
  before the international scheduling/availability correction.
- `%LOCALAPPDATA%\Temp\opencode\fm-validation\decade-after-international.json`:
  corrected international model, seeds 17 and 42, ten seasons each.
- `data/audits/decade-before-international-audit.json` and
  `data/audits/decade-after-international-audit.json`: compact measured
  comparisons, full elite microstats, France fixtures and top-five award
  contenders with their component calculations.

The raw validation artifacts remain local temporary evidence, not a restorable
world save. Existing running worlds were not advanced, restarted or migrated.

## Completed measurements

The baseline checked **67,436 match ledgers** over ten seasons, seed 17. The
corrected model checked **141,900 ledgers** over twenty seed-seasons (17 and 42,
2026-2035). The decade ledger/season/award regression passed. The overall Rust
suite did **not** pass: **156 passed, 1 failed**, with the scorer stress failure
described below. The international capacity, no-club-overlap and unavailable
national-player tests passed, as did both other slow record/award tests.

### International workload

France has ten regular fixtures in every corrected seed-season, plus whatever
major-tournament fixtures it earns. Caps are not pinned to the fixture count:

| Simulated season | Seed 17, before: Mbappé caps | Seed 17, after | Seed 42, after |
| --- | ---: | ---: | ---: |
| 2026 | 13 | 16 | 14 |
| 2027 | 4 | 8 | 10 |
| 2028 | 13 | 16 | 11 |
| 2029 | 4 | 10 | 10 |
| 2030 | 10 | 15 | 13 |
| 2031 | 6 | 9 | 8 |
| 2032 | 9 | 15 | 11 |
| 2033 | 6 | 10 | 10 |
| 2034 | 10 | 18 | 8 |
| 2035 | 5 | 0 | 10 |

The zero in seed 17's final year is accompanied by zero club league appearances,
not a four-game fixture ceiling. These are game-season counts, not calendar
year reproductions of the FFF rows above. Changed fixtures and availability
change subsequent seeded outcomes; later-season comparisons are model-level
comparisons, not identical player histories held fixed.

### Team rates versus completed FotMob 2025/26

All figures below are both teams combined per match. The comparison corpus is
one historical season; the simulated values average twenty future seed-seasons.

| League | Goals sim / reference | xG sim / reference | Fouls sim / reference | Completed passes per team sim / reference |
| --- | --- | --- | --- | --- |
| Premier League | 3.33 / 2.75 | 3.15 / 2.80 | 20.42 / 21.67 | 373.5 / 360.5 |
| La Liga | 3.07 / 2.69 | 2.97 / 2.71 | 23.42 / 25.17 | 371.2 / 363.9 |
| Serie A | 3.18 / 2.43 | 3.08 / 2.52 | 22.00 / 25.35 | 371.4 / 359.2 |
| Bundesliga | 3.13 / 3.24 | 3.05 / 3.17 | 21.61 / 20.86 | 370.5 / 374.6 |
| Ligue 1 | 3.10 / 2.82 | 3.06 / 2.88 | 21.68 / 24.12 | 370.7 / 383.8 |

The largest scoring gaps remain Premier League (+21%) and Serie A (+31%).
Serie A also supplies too much xG relative to this reference (+22%). La Liga
bookings remain low: 3.57 yellows and 0.20 reds versus 4.24 and 0.28. Corners,
tackles, interceptions, saves and shots on target are also present in the
machine-readable comparison; broadly reasonable totals do not certify their
allocation to individual players.

### Mbappé: the small numbers reveal larger role-allocation problems

The simulation column below is minute-weighted across 19 active league
seed-seasons: 627 appearances, 48,336 minutes, 525 goals, 69 assists, 2,870
shots and 417.25 xG. It is not intended to duplicate a single real season.
The reference column is **La Liga 2025/26 only**, player ID 701154 from the
saved complete FotMob snapshot (2,604 minutes, 31 appearances, 25 goals,
5 assists, 23.9 xG). Provider rates are rounded.

| Metric | Simulation | FotMob reference |
| --- | ---: | ---: |
| Shots / 90 | 5.34 | 5.0 |
| Shots on target / 90 | 2.00 | 2.2 |
| Key passes / chances created per 90 | 1.08 | 2.2 |
| Successful dribbles / 90 | 1.51 | 2.7 |
| Completed passes / 90 | 29.6 | 29.8 |
| Tackles / 90 | 0.44 | 0.1 |
| Interceptions / 90 | 0.40 | 0.1 |
| Fouls / 90 | 0.08 | 0.4 |
| Yellow cards | 0 across 627 appearances | 4 in 31 appearances |

Creation and carrying are low even though shooting and passing volume are
reasonably close. Defensive credits are disproportionately high; committed
fouls and bookings are too low. Across all major-league player lines, forwards
receive only 0.59% of yellows and defenders 79.05%. The code confirms a
mechanism: midfield-foul handling can injure an opponent but never books the
fouler. Moving a defender's booking to a random forward was not a valid cure.

Other concrete role-allocation warnings:

- Kane has zero completed dribbles across nine active league seed-seasons,
  versus FotMob's 1.2 successful dribbles per 90 in Bundesliga 2025/26.
  His 6.22 simulated shots per 90 also exceed that reference's 4.5.
- Courtois completes 6.47 passes per 90 across eleven active league
  seed-seasons, versus FotMob's 25.3 in La Liga 2025/26. Team passing totals
  looking reasonable therefore mask an under-involved goalkeeper.
- The 90th percentile of successful dribbles per 90 is 2.30/2.46/2.31 in
  Serie A/Bundesliga/Ligue 1, compared with 1.40/1.43/1.48 on the provider's
  qualified leaderboards. Qualification differs; these are investigation
  flags, not proof that every individual should have fewer dribbles.

### Finishing and awards remain separate from accounting correctness

Minute/chance totals, not only goal totals, were retained. League goals/xG
aggregates are **1.258 for Mbappé**, **1.233 for Kane**, and **1.125 for Haaland**.
The first two still exceed the intended sustained elite-finishing reference;
no extra finishing adjustment was smuggled into this international-calendar
change. Messi's 1.128 is based on only four active MLS league seed-seasons;
the five-European-league corpus does not establish his MLS realism.

All top-30 components and all XI selections reconcile, but contenders still
deserve review. For example:

- Seed 17, 2027: Dembélé wins on 672.5 points (42 all-competition goals,
  16 assists), ahead of Kane on 646.4 (66 goals, 7 assists).
- Seed 42, 2026: Kane wins on 991.4 (70 all-competition goals, 7 assists).
  His breakdown includes 252 league-goal points, 174.43 World Cup goal
  points, 95 scoring-lead points and 94.62 tournament-run points. This is an
  auditable accumulation, not a claim that the weighting is realistic.
- Dembélé wins 5/10 awards in seed 17; Doué wins three consecutively in
  seed 42. Concentration and potentially overlapping reward components need
  review against actual competition performance, not only the winner's name.

Paris SG wins 10/10 league titles in seed 17 and 9/10 in seed 42. Real Madrid
wins 9/10 and 5/10 respectively. No artificial title limit is warranted from
these counts. A concrete implementation gap does merit attention:
`post_season_evolution` is called by `run_one_season`, but the web
`finish_rollover` path never calls it. Reputation/manager evolution and some
competition coverage differ between the two simulation paths. That discrepancy
is not fixed or concealed by the international changes.

Offline validation: four decade-audit Python tests, five existing benchmark
tests, all **41** editorial tests, both JavaScript syntax checks and
`git diff --check` passed.

## World Cup 2030 anomaly review

The reported 2030 page came from an older running world, before this bracket
fix. Its tournament ledger was still useful for diagnosis:

- Nigeria's path was Germany 1-0, Ghana 3-0, Holland 1-1, England 2-1 and
  Turkey 1-2. The Germany and England wins were real upset results, but the
  xG lines were 0.73-2.06 and 1.23-3.65 against Nigeria respectively. Those
  are possible single-match shocks, not evidence that Nigeria was stronger
  than England. They do show why one tournament cannot be used to infer a
  team-strength calibration.
- Turkey's group was three 2-1 wins; it then beat Serbia 2-1, Egypt 1-1,
  Norway 2-0, Uruguay 0-0 and Nigeria 2-1. Its final xG was 2.00-1.46 and
  its reported XI was approximately 78.6 versus Nigeria's 76.6. Turkey was
  an underdog champion, not an impossible one, although the old path was
  incorrectly strength-shuffled.
- The old forensic log exposed the stronger bug: England, Germany and
  Argentina were displayed with no goalkeeper in their selected XI. The raw
  top-23 roster could omit specialist positions, then `nation_xi`'s fallback
  filled the missing slot with an outfielder. That materially distorted
  nation strength, saves, xG and knockout outcomes.

The correction now reserves 3 GK, 7 DEF, 6 MID and 5 FWD places before filling
the 26-player national roster by overall. `nation_xi` cannot use a goalkeeper
as an outfield fallback and every major-tournament XI must contain a real GK.
The strength score is computed from that positional XI and reserve depth, not
from the raw top eleven numbers.

The old World Cup knockout code sorted qualifiers by strength, paired the top
half against a shuffled bottom half and paired adjacent winners again. That is
not the 48-team World Cup format. FIFA's official 2026 regulations specify 12
groups of four, the top two plus eight best thirds, and fixed M73-M88 slot
types. Article 12.7 fixes the M89-M96 Round-of-16 pairings and Articles 12.8-
12.11 fix the quarter-finals, semi-finals, final and third-place match. The
implementation now uses those fixed paths and the official Annex C third-place
combination table rather than a strength-based draw. All 495 third-place
qualification combinations and the exact M73-M104 winner path are covered by
unit tests.

Primary source: [FIFA Regulations for the FIFA World Cup 26, May 2026](https://digitalhub.fifa.com/m/636f5c9c6f29771f/original/FWC2026_regulations_EN.pdf),
Articles 12.5-12.11 and Annex C, retrieved 26 November 2026. The raw local
PDF is recorded at `data/benchmarks/world-cup-2026-annex-c.txt`'s companion
validation artifact and has SHA-256
`bad4ea83cf1f51055598b0c12c3dab280a78777e08a623b9e9098508b4ecc8d9`.

This does not make Nigeria or Turkey unable to win. It removes two unrelated
sources of artificial variance: invalid national lineups and a non-FIFA
knockout draw. A seeded multi-year tournament replay is required before
making claims about the remaining upset rate or champion distribution.

## Known limitations that must not be hidden

- Regular internationals are still explicitly **friendlies**. The extra
  opportunities do not implement qualification groups or Nations League
  promotion/relegation, opponent draws or standings.
- Calendar ticks are not literal Gregorian weeks, and the general UI calendar
  length was already an approximation. The FIFA source stops at 2030;
  retaining its release capacity through 2035 is a simulation assumption.
- The single rotating continental summer slot is not the real simultaneous
  confederation calendar. In particular it cannot represent all continental
  tournament frequencies. No full international-calendar realism claim is made.
- Booking attribution now belongs to the fouler, but midfield challenges do
  not yet produce bookings. That makes forwards' card distributions especially
  suspect even when a league's overall foul/card average looks plausible.
- The extreme sole-star scorer guard currently fails at 413 goals across eight
  synthetic 38-match seasons (51.6 per season, above its existing 50-goal mean
  ceiling). It is not weakened or disabled. General finishing/chance allocation
  still needs work; a reconciled xG ledger alone does not establish realism.
- xA, blocks, clearances, aerial duel win rates, progressive passing distance,
  post-shot xG and goals prevented are not implemented comparably. They are
  unavailable, not zeros and not metrics this audit claims to validate.
- The requested `Mohamed Salah` focal profile is absent from these world
  reports and their recorded player lines (Anass Salah-Eddine is not him).
  The input CSV lists him at Trabzonspor; this audit does not certify that
  database-only/unrepresented player's simulation or compare him with a
  different player. `missing_named_elite_profiles` now exposes that gap.

## Reproduce

```powershell
$env:FM_VALIDATION_YEARS = '10'
$env:FM_VALIDATION_SEEDS = '17,42'
$env:FM_VALIDATION_OUTPUT = "$env:LOCALAPPDATA\Temp\opencode\fm-validation\decade-after-international.json"
cargo test --release -- --include-ignored
py -3.10 scripts/decade-audit.py --input $env:FM_VALIDATION_OUTPUT --output data/audits/decade-after-international-audit.json
py -3.10 scripts/test-decade-audit.py
py -3.10 scripts/test-season-benchmark-audit.py
node --test scripts/test-editorial.cjs
node --check web/app.js
node --check web/editorial.js
git diff --check
```

The `cargo test` exit status must be reported separately from the successful
ledger audit: the retained scorer stress-test failure is not an audit pass.
