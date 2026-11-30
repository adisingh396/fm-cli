# UCL field, draw and scoring audit

## Scope (2026-11-29)

This pass changes source provenance, competition entry and the league-phase
draw for the **36-club interactive/web season path**. It does not change match
scoring coefficients, add player/team boosts, cap scorer totals, or prescribe
an award winner. Existing preview saves are not advanced. Normal and
`FM_ADITY_PRODIGY=1` validation cohorts stay separate.

The comparison reference is the **completed 2025/26 competition proper**.
The starting entrant/pot snapshot is **2026/27**. These are different scopes:
matching the later entrant identities is not a replay of the earlier results.

## Mechanisms and regressions

- `data.rs` rejects CSV rows whose `edition` is `simregen`. Such rows are
  simulation material, not additional rated source-player coverage. This
  removes fabricated coverage rather than assigning it to missing real clubs.
- `Team.source_roster` distinguishes source-backed club squads from generated
  national-pool material. European candidates must be source-backed UEFA clubs.
  The old eight-outsider cap and blanket entry of reserve group 5 are removed.
- `european_field::association_name` resolves association aliases. The red
  next-season entry regression traced to `Holland` versus `Netherlands`, which
  dropped two direct berths. Canonicalization fixes identity, not team quality.
- Future direct entrants come from completed domestic tables. The UCL holder
  qualifies; next-finisher performance places use observed simulated UCL match
  points divided by association entrants. That is **not** the official
  all-competition UEFA coefficient calculation. Missing domestic competitions
  retain an explicit source-coverage/reputation estimate.
- The access model uses 25 domestic direct places, two performance estimates,
  two title-holder/rebalanced slots, five champions-path estimates and two
  league-path estimates. Qualifying matches and a full coefficient ledger are
  not fabricated. This is a disclosed approximation, not UEFA access-list
  compliance.
- Four pots of nine produce two opponents per pot, one home and one away.
  No same-association league-phase opponent is permitted; another association
  supplies at most two opponents. Each club plays eight distinct opponents,
  once per matchday, with four home and four away fixtures.
- A joint backtracking draw could stall on concentrated seeded fields. The
  replacement starts from an identity-free validated topology, then varies
  edges and club slots within their directed pot constraints using a bounded
  seeded constraint search. A nonzero-cost/illegal draw is never returned.
  This is a legal-draw sampler, **not** UEFA's exact sampling distribution or
  ceremony procedure. Later seeding uses squad quality with disclosed
  draw-compatibility rebalancing, not official club coefficients. Official
  first-season pots are not rebalanced. Venue-sequence rules remain absent.
- Pot capacity uses both the internal-pot constraint and the whole-field
  association total: for M entrants from an association and K in one pot,
  `M + K <= 9` and `K <= 4`. Every one of those M entrants needs two opponents
  from the pot; the 9-K other clubs can each face at most two of them. Thus six
  entrants require no more than three slots per pot, seven no more than two.
  Only approximate future seeding is rebalanced; no club loses qualification.

The regular Rust suite passed **208 tests, 0 failed, 5 ignored** after the
cross-pot capacity repair. Its draw tests include 32 prospective qualified
fields, 32 protected-draw seeds, eight captured/rebalanced rollover seeds and a
reproducible retained-topology test. The Node suite passed 62 tests, including
the actual renderer's visible roster-gap warning and entry audit. The eight
pre-existing Python test scripts passed 44 tests; the additional UCL audit
script passes ten tests (54 Python tests across nine scripts).
`cargo fmt -- --check` passed.

## Reference-field coverage is incomplete

`data/benchmarks/ucl-2026-27-field.json` preserves the fetched FotMob entrant
identities and UEFA's published 27 August 2026 pots. Only **34/36** have rated
squads in the imported database. Slovan Bratislava and Sabah FK remain missing.
The Slovan roster route returned real names but not usable rated coverage;
the Sabah route returned no squad. Neither gap is filled with invented
players, attributes, or copied stars.

The development competition currently uses two **explicit provisional
real-roster substitutes**. Both the API (`field_entries`, `field_status`,
`missing_rated_squads`) and the visible UCL page disclose them. This is still
not the requested exact 36-club reference field; it is a coverage limitation,
not a completed acceptance item. Later fields use simulated domestic results,
not a frozen set of these reference entrants.

Entrant source:
`https://www.fotmob.com/api/data/leagues?id=42&season=2026%2F2027&ccode3=INT`

Pot source:
`https://www.uefa.com/uefachampionsleague/news/02a8-21717d0c6cb5-03a9a5ff1552-1000--champions-league-league-phase-draw-pots-confirmed/`

## Scoring ground truth

Google AI Mode provided the comparison lead. The official UEFA season
statistics page was then read directly and the complete FotMob fixture list
was independently summed. Both give **655 goals in 189 matches**, or
**3.465608 goals/match** (UEFA displays 3.47). FotMob's league-wide scoring route
gives Mbappe 15 goals in 11 appearances/912 minutes and Kane 14 in 13/1,039.
These are observations from one season, not maximum permissible outputs.

Repository snapshots:

- `data/benchmarks/ucl-2025-26-fotmob-source.json`: selected season and all 189
  completed fixture results. Shootout kicks are not added to scorelines.
- `ucl-2025-26-fotmob-goals-source.json`: scorer goals, penalty goals, minutes
  and appearances. The initial gzip decode failure is retained in transport
  notes; standard gzip decompression succeeded on retry.
- `ucl-2025-26-fotmob-expected_goals-source.json`,
  `ucl-2025-26-fotmob-total_scoring_att-source.json`,
  `ucl-2025-26-fotmob-goal_assist-source.json` and
  `ucl-2025-26-fotmob-mins_played-source.json`: additional sourced checks.
- `ucl-2025-26-reference.json`: reproducibly generated compact reference.
  Shots are the provider's rounded **per-90 rate**, not an invented exact
  count. xG retains provider rounding. Missing metric rows stay null.
  Team goal shares use the full team-season fixture total.

Sources (retrieved 2026-11-29; competition proper, excludes qualification):

`https://www.uefa.com/uefachampionsleague/history/seasons/2026/statistics/`

`https://www.fotmob.com/api/data/leagues?id=42&season=2025%2F2026&ccode3=INT`

`https://data.fotmob.com/stats/42/season/28184/goals.json`

Other saved player metrics use that same FotMob competition/season route with
their named metric in place of `goals`. No route is treated as exhaustive
simply because it returns a leaderboard.

## Validation commands and interpretation

From the repository root:

```powershell
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\Temp\opencode\fm-cli-target-ucl-rollover"
$env:CARGO_PROFILE_RELEASE_OPT_LEVEL = '2'
$env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
$env:CARGO_PROFILE_RELEASE_LTO = 'false'
cargo test --release --quiet
node --test scripts/test-editorial.cjs scripts/test-player-status.cjs scripts/test-calibration-ui.cjs scripts/test-awards-ui.cjs
python scripts/test-ucl-validation-audit.py
cargo fmt -- --check
cargo test --release --no-run
$binary = (Get-ChildItem "$env:CARGO_TARGET_DIR\release\deps\fm-*.exe" |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
$env:FM_ADITY_PRODIGY = '0'
$env:FM_VALIDATION_SEEDS = '17,42,91'
$env:FM_VALIDATION_YEARS = '2'
$env:FM_VALIDATION_OUTPUT = "$env:LOCALAPPDATA\Temp\opencode\fm-validation\ucl-capacity-final-normal.json"
& $binary 'season::web_api::validation_tests::complete_world_records_and_award_contenders' --exact --ignored --nocapture
```

Independent normal holdouts use seeds `31337,8675309`. Separate prodigy runs
use `17,42` with the override enabled. Do not infer completion from an existing
output file: the test checkpoints reports after each complete world-season.
The final test result and expected cohort size must both agree.
The original parallel wrapper mistakenly reported `Seasons=1` by counting a
nested PowerShell pipeline array. Python independently verified the actual
6/4/4 report lengths, their exact seed/year sets, and all three successful
final test summaries. The original manifests remain unchanged;
`data/audits/ucl-capacity-final-runs.json` records the correction, timings,
report hashes and the tested binary SHA-256.

Generate the reference from saved source files, then compare the full cohorts:

```powershell
python scripts/ucl-validation-audit.py reference --source data/benchmarks/ucl-2025-26-fotmob-source.json --scorers-source data/benchmarks/ucl-2025-26-fotmob-goals-source.json --player-source data/benchmarks/ucl-2025-26-fotmob-expected_goals-source.json data/benchmarks/ucl-2025-26-fotmob-total_scoring_att-source.json data/benchmarks/ucl-2025-26-fotmob-goal_assist-source.json data/benchmarks/ucl-2025-26-fotmob-mins_played-source.json --output data/benchmarks/ucl-2025-26-reference.json
$root = "$env:LOCALAPPDATA\Temp\opencode\fm-validation"
python scripts/ucl-validation-audit.py compare --before "$root\role-awards-final.json" "$root\role-awards-final-holdout.json" --after "$root\ucl-capacity-final-normal.json" "$root\ucl-capacity-final-holdout.json" --prodigy "$root\ucl-capacity-final-prodigy.json" --reference data/benchmarks/ucl-2025-26-reference.json --expected-before-seasons 10 --expected-after-seasons 10 --expected-prodigy-seasons 4 --output data/audits/ucl-capacity-final-comparison.json
python -X utf8 scripts/finishing-audit.py "$root\ucl-capacity-final-normal.json" "$root\ucl-capacity-final-holdout.json" --output data/audits/ucl-capacity-final-finishing.json
python scripts/role-awards-audit.py --before "$root\role-awards-final.json" --after "$root\ucl-capacity-final-normal.json" --holdout "$root\ucl-capacity-final-holdout.json" --prodigy "$root\ucl-capacity-final-prodigy.json" --output data/audits/ucl-capacity-final-awards.json
```

The complete-world test checks per-match and complete-season player/team
records, all retained award-component totals, World Cup awards and career
counters. This pass adds 189-match UCL completion, 144 league-phase matches,
288 table appearances, protected association pairings, a next-season holder
berth, source-roster provenance and non-frozen qualification. The Python UCL
audit independently reconciles team table plus knockout goals, player-ledger
goals and the exported match goal total. It reports top-scorer distributions,
not named-player acceptance requirements.

Field/roster/draw changes consume different random numbers. Before/after
cohorts use corresponding seeds and years, but are not identical-match
counterfactuals and cannot isolate each field/draw mechanism's causal effect.
One reference season cannot establish a historical record-frequency ceiling.

### Full-world failure found after the regular suite

The first main/holdout/prodigy release-binary batches were **not all green**.
The four-season prodigy test completed successfully. The normal holdout test
failed at `next-season UCL field and draw` during seed `8675309`'s second
rollover (510.55 seconds for that batch). Its three checkpointed rows are not
a completed four-season acceptance cohort. The new rollover assertions caught
this failure; it must not be hidden by scoring averages from surviving rows.
An isolated reproduction captured the failing 36 association/pot identities.
The attempted RNG debug string did not expose its internal state; the
minimized test reproduced independently at draw seed 1. It revealed a
mathematically impossible field, not search-budget exhaustion: six English
entrants with four in pot 1 require twelve edges to that pot, but five other
clubs can supply only ten under association protection. The cross-pot
capacity rule above fixes the seeding cause without altering the qualified
clubs or relaxing match legality. Both the minimized regression and original
two-season seed `8675309` now pass. Temporary capture instrumentation was
removed.

## Completed multi-seed results

All three final runs passed, including all requested rollovers: six main
world-seasons, four independent normal holdouts and four separate prodigy
world-seasons. The normal runs reconstruct **97,475 match ledgers**; prodigy
adds **38,988**. Each of the fourteen UCL seasons has 189 matches, including
144 league-phase matches, and no same-association league-phase fixture.
The tests also verify holder entry and source-roster provenance next season.

| Cohort | World-seasons | UCL goals/match | Mean leading scorer goals | Mean players with 17+ goals |
| --- | ---: | ---: | ---: | ---: |
| Previous field, normal | 10 | 3.8534 | 17.0 | 1.00 |
| Corrected field, main | 6 | 3.2716 | 15.5 | 0.33 |
| Corrected field, holdout | 4 | 3.3981 | 15.5 | 0.75 |
| Corrected field, combined normal | 10 | 3.3222 | 15.5 | 0.50 |
| Corrected field, separate prodigy | 4 | 3.4101 | 14.0 | 0.00 |
| FotMob 2025/26, one reference season | 1 | 3.4656 | 15 | 0 |

The corrected normal mean is 4.14% below the reference rather than the
previous 11.19% above it. Its leading scorers range from 12 to 19, with one
season containing multiple 17+ scorers. Those exceptional outputs remain
possible; no ceiling was introduced. The ten-season sample is too small,
and the real reference too short, to establish a record-frequency distribution.

Normal UCL goals/xG is 1.0444; xG/match is 3.1810. The mean top club scores
40.9 goals, against PSG's 45 in the reference. Matches with 6+ total goals are
244/1,890 (12.91%) versus 27/189 (14.29%) in the reference. Margins of 4+ goals
are 197/1,890 (10.42%) versus 24/189 (12.70%). These comparisons include the
reference's extra-time goals while the simulation has no extra time.
Field/provenance/draw changed together, so these measurements support
addressing entrant quality before touching shared scoring coefficients; they
do not isolate the causal contribution of each change.

### Domestic scoring and elite finishing cross-check

The same ten normal world-seasons keep each league close to its own saved
2025/26 FotMob table total, not just a global average:

| League | Sim goals/match | Reference | Relative difference | Sim goals/team-season | Reference |
| --- | ---: | ---: | ---: | ---: | ---: |
| Premier League | 2.7245 | 2.7500 | -0.93% | 51.765 | 52.250 |
| La Liga | 2.6879 | 2.6947 | -0.25% | 51.070 | 51.200 |
| Serie A | 2.3639 | 2.4263 | -2.57% | 44.915 | 46.100 |
| Bundesliga | 3.3503 | 3.2353 | +3.56% | 56.956 | 55.000 |
| Ligue 1 | 2.7735 | 2.8203 | -1.66% | 47.150 | 47.944 |

The fixed season-start instrumented FWD sample (shooting >=88, composure >=80)
contains thirty player-seasons, not the players selected after scoring most.
League-only totals are **811 goals / 708.7038 xG = 1.14434 goals/xG**, 4,723
shots, 1,023 appearances, 82,757 minutes and 76 assists. World Cup or other
international records are not mixed into this ratio. The sample is limited
to the instrumented profiles, not all elite forwards in the database.

| Player in that sample | Player-seasons | League goals | Assists | Apps | Minutes | Shots | Goals/xG | Club goal-share range |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Haaland | 10 | 223 | 20 | 351 | 29,016 | 1,289 | 1.1328 | 23.81%-40.91% |
| Kane | 10 | 356 | 27 | 331 | 26,766 | 2,045 | 1.1164 | 26.88%-48.39% |
| Mbappe | 10 | 232 | 29 | 341 | 26,975 | 1,389 | 1.2023 | 23.19%-38.10% |

Share denominators are each represented club's full domestic-season goals,
not only the player's minutes or tenure. League identities come from match
ledgers rather than next-season profiles. Appearances range 30-37, 30-34 and
31-36 respectively. Individual season ratios range 0.8393-1.5044 across the
sample; the pooled ratio, not every season, is near the requested band. Kane's
24-45 league-goal range and high shot volume remain visible outliers, not
hidden by the pooled finishing ratio. No named-player remedy was applied.

## Remaining limitations

- Exact reference-field acceptance is blocked by two rated-squad gaps.
- Future entry and seeding remain estimates rather than full UEFA access and
  coefficient implementations; partial-source associations lack full tables.
- The capacity inequalities are necessary, not a complete existence proof.
  The legal-draw sampler has finite retries and can still fail closed on an
  untested field; these runs do not prove every possible future field succeeds.
- Level knockout ties still use the disclosed strength-weighted model
  tiebreak. Extra time and shootout kicks are not simulated. No archive text
  or UI should claim that an unrecorded shootout happened.
- The legacy batch `run_season`/`run_cup` path still constructs its separate
  32-club European competition. The new 36-club field/draw and the complete
  world-season checks here exercise `web_api::WebState`; they are not proof
  that the legacy batch competition now follows this format. Shared database
  provenance changes affect both paths. Unifying those competition paths
  remains separate work.
- The full planned cohorts pass, but statistical realism is not established
  by a passing suite or matching the global mean. A single real reference
  season and five normal seeds across two years cannot calibrate the entire
  historical tail or long-career behaviour.
- This pass does not complete transfer-economics calibration or newgen-potential
  analysis. Read-only browser checks of awards/transfers/newspaper on the old
  8126 build are recorded in `data/audits/dashboard-browser-8126-20261129.json`;
  they are not browser acceptance of this newly compiled UCL build.
