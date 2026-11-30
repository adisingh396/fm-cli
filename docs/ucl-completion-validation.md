# UCL squad completion and recorded knockout resolution

## Scope: 2026-11-29

This follow-up closes the two real-identity squad gaps, replaces the model
tiebreak with on-pitch extra time and recorded shootout kicks, and gives the
batch season the same 36-club UCL runner as the dashboard. It supersedes the
outstanding-items list in `ucl-realism-validation.md`, not that document's
historical measurements. No match-scoring coefficient, named-player boost,
scorer ceiling, award weight or positional quota is introduced here. The
explicit focal-prodigy experiment remains separate from normal calibration.

The entrant/pot snapshot remains 2026/27. Scoring comparisons remain against
the completed 2025/26 FotMob competition proper. Neither comparison is an
instruction to replay a particular historical result or produce a named winner.

## Sourced identities versus estimated attributes

The user approved explicitly labelled engine estimates on 2026-11-29.
`scripts/build-fotmob-squads.py` produces two separate artifacts:

- `data/benchmarks/fotmob-squad-estimates.json` keeps the original observations,
  missing values, source references, exclusions and an inspectable model projection.
- `data/fotmob-squad-estimates.csv` contains the projected engine attribute
  columns. It is **not** a set of published FotMob player attributes.

The source snapshots contain 55 identities: 32 from Slovan's squad route and
23 from Sabah's side of match 6106421, completed with player-profile observations.
Sabah's team squad route still returned no squad; that failure remains recorded.
Two Slovan roster/profile conflicts are excluded because the player profile
names a different current club: IDs 2481970 and 1064715. The reproducible
supplement therefore has **53 projections: 30 Slovan and 23 Sabah**, not 55
silently accepted players. No missing identity, position or birthdate is guessed.

The estimate uses a market-value-derived level and role-median attribute shape
from non-simregen men's database profiles rated 60-75. A league rating contributes
only with a minutes-gated adjustment; available role percentiles adjust the
corresponding attribute group. A one-match rating is not an ability estimate.
Missing measurements stay null in the observation JSON; engine defaults for
missing foot/height are disclosed as imputations. This is not a validated new
attribute provider. Its model and role priors remain inspectable in the JSON.

The loader preserves an existing rated profile on a unique full-name/country/age
match and moves its club membership rather than cloning or overwriting its
attributes. Only genuinely estimated profiles receive the player-card estimate
notice. UCL entry audits disclose the estimated-player count in each playing
squad. The field audit distinguishes 34 existing rated squads from two
real-identity/estimated-attribute squads: **36/36 real-identity entrants**, not
36 published rated squads or an exact historical registration-list replay.

A strengthened world-level regression initially failed for Slovan even though
the imported database contained its 30-player supplement. The catalogue defined
`Slovak Superliga`, but `normalize_league` omitted that canonical label. The
world-builder consequently skipped the real squad and used procedural fallback
material. Adding the missing identity mapping fixes the cause; the regression
still requires every reference club, exact field membership and no generated
starting squad. It was not weakened to tolerate the fallback.

Saved primary observations, retrieved 2026-11-29:

```text
https://www.fotmob.com/api/data/teams?id=6019&ccode3=INT
https://www.fotmob.com/api/data/teams?id=951893&ccode3=INT  [squad unavailable]
https://www.fotmob.com/api/data/matchDetails?matchId=6106421
```

Per-player source routes and observations are retained in
`ucl-completion-{slovan,sabah}-fotmob-source.json`; no failed route is backfilled
with an invented successful response.

## Knockout mechanism and presentation

- Ordinary matches and first legs retain regulation-only rules. A final or
  second leg continues only when the full aggregate is level, with no away goals.
- The same runtime continues for two fifteen-minute extra-time periods. On-field
  players, fatigue, dismissals, bench use and regulation statistics are retained;
  a sixth substitution is available. Extra-time goals, shots, xG and minutes enter
  the ordinary match/player ledger.
- If still level, eligible on-field players take alternating kicks, with a
  randomized first side, early best-of-five clinching and equal-kick sudden death.
  Reduce-to-equate preserves the goalkeeper. Every eligible taker must kick
  before a player repeats. Kick probability is a transparent attribute/fatigue
  model, not a claimed historical player-specific penalty rate.
- Each kick records side, taker, opposing keeper and success. Shootout goals are
  separate from match/aggregate scores, goals, shots and xG. The archive reverses
  a second-leg shootout into the tie's first-leg orientation before displaying it.
- Match JSON exposes regulation score, duration, extra-time state, period-labelled
  events and the kick list. The match page distinguishes after-extra-time and
  penalties; the events tab shows the kick ledger. Brackets use recorded scores.
  Older archives keep their explicit model-tiebreak/missing-evidence text; they
  do not acquire invented extra time or penalties.
- Club cups and international knockout/bronze games use recorded kicks, including
  the third-place finish flags. They no longer decide a level result with a
  second, unrecorded strength/nerve draw.

These are simulation rules, not a claim of implementing every officiating
detail: no extra-time-specific added-time model, substitution-window audit,
penalty retakes, keeper-infringement adjudication or shootout injury process is
modelled. Regulation stoppage time remains separately included in elapsed duration.

## Shared batch format and remaining access limits

`run_one_season` freezes the previous completed domestic tables before resetting
them, prepares the field using those tables/holder/performance estimates, then
uses `CupRunner` through `run_ucl_batch`. The obsolete 32-club Swiss/top-16 path
is removed from that season entry point. Both batch and dashboard play 144
league-phase matches plus 45 knockout matches. Higher seeds host the second
play-off/round-of-16 leg. UCL titles are credited once by the shared runner.

Four batch world-seasons enforce 189 UCL matches internally, a real-roster
champion and next-season qualification. Their compact output is not a full
exported match-ledger audit. Batch still schedules its UCL run after domestic
play, rather than chronologically interleaving it as the dashboard does; sharing
the format/engine does not establish identical calendars or outcomes.

Future qualification is domestic-merit-based, holder-aware and non-frozen,
with association-safe, pot-balanced legal draws. It remains the disclosed access
model in `ucl-realism-validation.md`: no complete qualifying tournaments,
all-competition UEFA coefficient ledger or official future coefficient seeding.
The two performance places use observed UCL match points per entrant only and
are not labelled official UEFA EPS. The retained-topology draw is a legal sampler,
not UEFA's exact ceremony/distribution; venue-sequence rules remain absent.

## Reproduction

From the repository root:

```powershell
python scripts/build-fotmob-squads.py --source data/benchmarks/ucl-completion-slovan-fotmob-source.json data/benchmarks/ucl-completion-sabah-fotmob-source.json --output data/benchmarks/fotmob-squad-estimates.json --csv-output data/fotmob-squad-estimates.csv
python scripts/test-build-fotmob-squads.py
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\Temp\opencode\fm-cli-target-ucl-completion"
$env:CARGO_PROFILE_RELEASE_OPT_LEVEL = '2'
$env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
$env:CARGO_PROFILE_RELEASE_LTO = 'false'
cargo test --release --quiet
cargo fmt -- --check
node --test scripts/test-*.cjs
Get-ChildItem scripts/test-*.py | ForEach-Object { python $_.FullName }
$binary = (Get-ChildItem "$env:CARGO_TARGET_DIR\release\deps\fm-*.exe" |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
$root = "$env:LOCALAPPDATA\Temp\opencode\fm-validation"
$env:FM_ADITY_PRODIGY = '0'
$env:FM_VALIDATION_SEEDS = '17,42,91'
$env:FM_VALIDATION_YEARS = '2'
$env:FM_VALIDATION_OUTPUT = "$root\ucl-completion-final-normal.json"
Remove-Item Env:FM_UCL_DRAW_DIAGNOSTIC -ErrorAction SilentlyContinue
& $binary 'season::web_api::validation_tests::complete_world_records_and_award_contenders' --exact --ignored --nocapture
```

Repeat with independent normal holdouts `31337,8675309`. Keep prodigy seeds
`17,42` separate with `FM_ADITY_PRODIGY=1`. Check the final test result and exact
6/4/4 seed/year sets, not checkpoint-file existence. The batch check is:

```powershell
$env:FM_ADITY_PRODIGY = '0'
$env:FM_BATCH_VALIDATION_OUTPUT = "$root\ucl-completion-final-batch.json"
& $binary 'season::tests::batch_ucl_two_seasons_use_the_shared_competition' --exact --ignored --nocapture
python scripts/ucl-validation-audit.py compare --before "$root\ucl-capacity-final-normal.json" "$root\ucl-capacity-final-holdout.json" --after "$root\ucl-completion-final-normal.json" "$root\ucl-completion-final-holdout.json" --prodigy "$root\ucl-completion-final-prodigy.json" --reference data/benchmarks/ucl-2025-26-reference.json --expected-before-seasons 10 --expected-after-seasons 10 --expected-prodigy-seasons 4 --output data/audits/ucl-completion-final-comparison.json
python -X utf8 scripts/finishing-audit.py "$root\ucl-completion-final-normal.json" "$root\ucl-completion-final-holdout.json" --output data/audits/ucl-completion-final-finishing.json
python scripts/role-awards-audit.py --before "$root\ucl-capacity-final-normal.json" --after "$root\ucl-completion-final-normal.json" --holdout "$root\ucl-completion-final-holdout.json" --prodigy "$root\ucl-completion-final-prodigy.json" --output data/audits/ucl-completion-final-awards.json
python scripts/transfer-policy-audit.py "$root\ucl-completion-final-normal.json" "$root\ucl-completion-final-holdout.json" --output data/audits/ucl-completion-final-transfers.json
```

Unit regressions cover unchanged regulation prefixes, real extra-time duration,
aggregate orientation, eligible shootout takers, reduce-to-equate, no premature
repeat taker, team/player goal and shot reconciliation, and separate kick totals.
Complete-world checks additionally reconcile the bracket winner with its kick
score, require no extra time in the league phase, preserve all 189 matches and
validate holder/merit qualification at rollover. The Python audit independently
checks team/bracket/player/match goals and shootout winner/count consistency.
