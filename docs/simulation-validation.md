# Shared simulation fixes and validation

## Dead-ball taker and penalty-miss validation (2026-11-30)

Penalty, direct-free-kick and corner takers now use stable attribute/role
rankings among players still on the pitch, instead of random weighted draws.
Penalties favor shooting and composure, with a modest forward/role preference;
free kicks weigh shooting, passing and composure; corners weigh delivery and
vision while preferring providers over removing a central finisher from the box.
The ranking uses base attributes, not fatigue, so a designated taker does not
change simply because the match clock advances. An injury or dismissal permits
an eligible fallback. `Tactic.takers` remains a future customization surface;
this change implements automatic assignment, not a manual set-piece editor.

The existing 1% per-shot penalty opportunity probability and skill/keeper-based
conversion calculation were preserved. Missed in-play kicks were already
possible in the scoring roll but had no event record; they now produce a
`penalty missed` event in the API, CLI match log and observer. A miss stays a
shot with its penalty xG, does not increment the score, and does not generate a
corner. On-target misses still count as keeper saves.

The exact match-engine regression first failed before the fix at seed 26: a
randomly selected player took a penalty despite the designated specialist being
available. After the fix, 180 seeded matches validate active-taker assignment,
900 additional seeded matches reconcile penalty attempts to scored/missed event
records, and the full match-simulator set passes. UI coverage verifies that a
miss is shown as an event rather than a goal.

```powershell
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\Temp\opencode\fm-cli-set-pieces"
cargo test matchsim::tests:: -- --nocapture
node --test scripts/test-live-refresh.cjs scripts/test-player-history.cjs `
  scripts/test-calibration-ui.cjs scripts/test-editorial.cjs `
  scripts/test-match-ui.cjs scripts/test-awards-ui.cjs `
  scripts/test-player-status.cjs
cargo test
cargo fmt -- --check
```

Results: 43 matchsim tests passed (one ignored); **232 Rust tests passed, six
ignored** overall; **101 Node tests passed**; formatting and `git diff --check`
passed. A seeded complete-world smoke run used seed 17 for one season (2026),
checked 9,839 matches and exported complete player/team records. Its 85 domestic
leagues contained 2,041 penalty attempts in 9,006 league fixtures (0.227 per
match); UCL, World Cup and other international scopes recorded 44, 22 and 114
attempts respectively. That initial one-seed report was kept in a transient
directory and was removed on restart; its values remain a smoke result, not a
multi-seed rate claim. A durable replay now records three 2026 seasons (seeds
17, 42, 91), each with 9,006 domestic-league fixtures: 6,037 penalties, 4,594
goals and 1,443 misses in total (0.223 attempts per league match; 76.1%
conversion). The repeat runs for seeds 42 and 91 are repeatability checks and
overlap the main cohort, not additional independent seeds. The seed-91 export
differs only in the ordering of two tied international scorers; complete match,
award and team records match. UCL scoring was 3.582–3.926 goals/match in these
three initial seasons versus the saved reference 3.466, so this short window is
not accepted as UCL calibration.

Reports and metadata are retained in
`%USERPROFILE%\Documents\fm-cli\validation\awards-v10-profile-20261130T154118Z`
and `awards-v10-holdout-20261130T154118Z`. The three-seed JSON SHA-256 is
`0B0C44C8FC7202EEC5D8E4F6761DA9AEE16C1EDBE795FEEE9355C2434E5AE8F6`; repeat
JSON SHA-256 is
`639F1CB0C7E20BE7308314D6859BA4747453AEA7BFD89C7326E70BF6377C2C65`. Both use
test binary SHA-256
`2CCEE21FF9198936340E79FC97A3DBA7F9770D6E719E630F5C5B4F9C6018A279`. The
compact measurement and v9 comparison is
`data/audits/set-pieces-20261130-summary.json` (SHA-256
`0195A826599A006053B08B72510D8025AAF022FD780B2538BC76194E0C447B18`).

## In-place dashboard refresh (2026-11-30)

After a simulation advance, the dashboard retains the current route and refreshes
its live data without reloading the page. League, UCL and international views
update their stable content containers; player refreshes patch the hero and
statistic panels while preserving the history panel, its open state, filters,
and scroll. The match centre selects the new live week, adding its option before
selection so a week beyond the original page load cannot silently revert to
“All weeks.” Failed or stale reads do not replace the last complete page with a
loading or empty-world placeholder. `scripts/test-live-refresh.cjs` covers the
new-week selector regression; player pager behavior remains covered by
`scripts/test-player-history.cjs`.

Browser verification on disposable preview seed `2026113003` advanced the
player page from week 15 to 16: the live API and visible hero changed from 18
apps / 22 goals to 19 / 24, while the same hero and history nodes remained,
history stayed open on the League filter at scroll position 100, and no loading
placeholder appeared. On the match centre, week 18 advanced to 19; the selector
contained and selected week 19, the same results node updated, and the previous
all-weeks result length (181,922 characters) was avoided. An international
view also retained its mounted content container without a loading flash when
that advance produced no new international fixtures. The disposable preview
was separate from the user's saved worlds.

Validation for this checkpoint: all 102 Node tests, 232 Rust tests (six
ignored), 84 Python tests across ten runnable scripts, `cargo fmt -- --check`,
and `git diff --check` passed. The network-dependent FotMob squad-build test
was not included.

## Current award/history checkpoint (2026-11-29)

## Current award/history checkpoint (2026-11-29)

See `docs/award-balance-v5-validation.md` for the latest unique-action midfield
correction: 221 passing Rust tests, ten normal/two separate prodigy seasons,
149 independently reconstructed midfield records and identical before/after
normal player/league aggregate ledgers. Normal top-30 means are now GK/DEF/MID/FWD
0/4.5/14.9/10.6; this is an observation, not a quota. Its tables retain
per-league rates, all-player scorer/assist tails, missing penalty coverage,
run/report hashes and browser checks of disposable preview 8132.

The preceding `docs/award-balance-v4-validation.md` retains the keeper-budget
and World Cup decisive-event work plus the rejected 0.80 shot-volume
experiment. This checkpoint
supersedes the current-status claims in historical sections below: extra time
and shootouts are now simulated and the two formerly missing UCL squads use
explicitly disclosed stat-derived attribute estimates. Full calibration is
**not** accepted: elite league finishing is 1.17605 goals/xG, the normal UCL
leading-scorer range reaches 23, the separate prodigy finishing cohort is
1.28324, and no goalkeeper reaches the normal top 30. Finishing, opportunity
tails and non-scoring award balance remain open; no universal shot cut was
introduced to conceal them.

## UCL field and rollover follow-up (2026-11-29)

See `docs/ucl-realism-validation.md` for the source-roster, access-model and
pot-constrained draw changes. A full normal holdout exposed a failed UCL
rollover at seed `8675309`. Its minimized regression proved an impossible pot
distribution: six association entrants and four in one pot violate `M+K <= 9`.
The repaired future-seeding capacity rule preserves qualified clubs and legal
draw constraints. All fourteen final world-seasons now pass: ten normal and
four separate prodigy, reconstructing 97,475 and 38,988 match ledgers.

The normal UCL goal rate changed from 3.8534 to 3.3222 against the saved
2025/26 FotMob reference's 3.4656. Mean leading-scorer goals changed from 17.0
to 15.5, with 12-19 still observed; no scorer cap or shared scoring-coefficient
change was used. Combined elite league finishing is 811/708.7038 = 1.14434
goals/xG across thirty preselected player-seasons. Each Big Five league's
goal rate is within 3.56% of its own saved table target; Bundesliga is highest
at +3.56%, Serie A lowest at -2.57%. This does not establish complete realism:
two rated reference squads are missing, future access/seeding is approximate,
and extra time/shootouts and the legacy 32-club batch path remain outstanding.

The final regular suite passes **208 Rust tests (five ignored), 62 Node tests
and 54 Python tests**. Earlier build results below remain historical evidence,
not acceptance results for the changed field/draw. The binary/report hashes,
exact seed/year coverage, original failed cohort and reproducible audit
commands are recorded in `docs/ucl-realism-validation.md` and
`data/audits/ucl-capacity-final-runs.json`.

### Role-award checks on the corrected UCL population

`data/audits/ucl-capacity-final-awards.json` rechecks the entire top 30 and
World Best XI, including every factor's derivation and total, in all fourteen
new world-seasons. These are simulation assessment points, not real voter
totals. No award coefficients or positional quotas changed in this follow-up.
The ten normal shortlists average **GK 2.2 / DEF 4.5 / MID 15.0 / FWD 8.3**.
Main and holdout are retained separately; the four prodigy seasons average
2.25 / 3.75 / 15.25 / 8.75 and are not pooled into normal results.

The normal shortlists include 22 GK, 42 DEF and 2 MID player-seasons with at
most five goals and at most five assists across all competitions. Examples
are Courtois second with no goals or assists (seed 42, 2027), Kounde fifth
with two goals/four assists (seed 8675309, 2026), and Nmecha sixth with five
of each (seed 42, 2026). The audit retains their full defensive/technical
records, participation, honours and score components; these are observations,
not prescribed winners or historical recreations. The midfield share remains
high, and two low-goal/assist MID cases are not broad validation of every
playmaker archetype. Keeper prevention remains a labelled simulation estimate,
not sourced post-shot xG. Own-team monopolies of the top five occurred in
five of ten earlier seasons and none of these ten; three from one club still
occur in six seasons and four in one. No club-diversity rule was introduced.

Read-only browser checks of the older preview on port 8126 loaded thirty
distinct player stories, eleven Best XI explanations, the transfer ledger and
weekly newspaper with no console errors or horizontal page overflow. Its save
stayed at 2027 week 2 and 7,715 matches. This is presentation evidence only,
not browser validation of the new UCL engine or transfer-policy calibration.

## Final role/draw validation (2026-11-28)

The final build `014060d394e540fa` completed six main, four independent holdout
and four separate prodigy world-seasons. The full regular Rust suite passed
200 tests (five slow checks ignored); the complete-world audit and reported-seed
World Cup reconciliation were then run explicitly. Final normal coverage is
70,319 match ledgers; prodigy adds 28,120. Every retained top-30/Best XI component,
role counter, tournament appearance and instrumented career total reconciles.

The paired six-season shortlist changed from GK/DEF/MID/FWD
0.00/1.00/9.33/19.67 to 1.00/4.00/16.50/8.50. Independent holdouts give
1.50/4.00/16.75/7.75. These are observations, not quotas or a claim to reproduce
real voting. The high midfield share remains a balance concern. No <=5-goal,
<=5-assist midfielder occurred in the final normal shortlist; that technical
path is tested at the role-scoring seam rather than claimed as an observed
historical replay. Keepers and defenders do make the shortlist with no goals
or assists, on retained efficiency/prevention evidence.

Normal Big Five goals/match versus exact saved 2025/26 table targets:
Premier League 2.695/2.750, LaLiga 2.658/2.695, Serie A 2.452/2.426,
Bundesliga 3.352/3.235, Ligue 1 2.795/2.820. The largest relative drift is
Bundesliga +3.61%; a matching global average is not used to hide league gaps.
The attribute-selected instrumented elite finishing cohort records
867/749.732 = 1.1564 league goals/xG (30 player-seasons), just above the
requested 1.10-1.15 range; independent holdout 1.1440. Separate prodigy cohort:
1.1206. These ratios were not forced per player, fixture or season.

The actual web UCL draw regression first failed on Barcelona/Villarreal.
New draws forbid same-association opponents, cap other-association opponents
at two and give eight distinct opponents with exactly 4H/4A. Qualification
uses completed tables after initialization. Full UEFA access lists,
coefficient-pot balance and venue-sequence constraints are explicitly not
implemented. Level knockout ties still use the existing model tiebreak;
the UI no longer pretends that unrecorded penalty kicks happened.

All ten final normal transfer windows reconcile each of 655 club books using
nominal fees, agents and signing bonuses. Mean Big Five non-return arrivals are
4.270 per club/window. This is not full transfer-economics calibration: the real
returned snapshot is incomplete and covers a different period, so its known
spend cannot justify scaling simulated fees to that lower bound. The flagged
old-world moves are retained and audited, not blocked by player name.

Reproducible commands, role examples, replay changes, browser checks and
remaining limitations are in `docs/role-awards-validation.md`. Repository
evidence: `data/audits/role-awards-final-summary.json`,
`role-awards-final-finishing.json`, `role-awards-final-prodigy-finishing.json`
and `role-awards-final-transfers.json`. Existing preview worlds were not
advanced. New preview 8126 remains seed 17/week zero.

## Competition opportunity and transfer-policy calibration (2026-11-28)

This pass uses the saved FotMob corpus, not a new scrape or AI-search totals.
`fotmob-2025-26-targets.json` retains the reference season, retrieval date,
provider route failures and source filenames. Final-table goals divided by
completed fixtures supply the exact league rates. Missing provider statistics
stay missing.

### Mechanisms and reproducibility

`scripts/build-match-environments.py` derives bounded possession-opportunity
rates from twelve completed normal-mode seasons across six seeds. Its generated
`data/benchmarks/match-environments.json` retains input SHA-256 hashes, baseline
fixture counts, reference counts and the calculation. The runtime only changes
the number of possession contests. It does not inspect target goals, change
finishing, reward a player identity or correct a score during a fixture. Cups
and unmeasured leagues retain the neutral rate. The engine build fingerprint
also includes this compiled profile file.

The transfer audit now compares incoming moves only, excluding contract
extensions and loan returns. The saved source contains 443 returned incoming
rows across 96 clubs: 213 paid permanent, 62 free, 128 loans and 40 unknown-fee
moves. That is snapshot coverage, not proof of an exhaustive annual market.
Its July 2025-June 2026 window is not identical to one simulated summer window.
The 40 unknown fees are not treated as free and estimated values are not used
as disclosed fees.

The shared market fixes address specific paths found in the code:

- Recruitment assesses credible rotation cover in each line as well as the
  weakest starting slot. It checks depth, wage room and total acquisition cost.
- Loans compete for squad places before permanent recruitment. Both youth
  development and contracted, under-used senior players have a loan route.
  A taker needs plausible starting minutes, wage room, a funded fee and an
  available incoming-loan slot; a full taker no longer prevents trying another.
- Parent and borrower payroll shares sum to the full loan wage, including odd
  amounts. Expired contracts cannot be lent, and expired surplus sales have no
  club fee. Signing bonuses must fit the upfront budget.
- The CSV has no contract-end dates. Initial 1-3-year terms for lower-rated
  rostered players and three-year generated-youth deals are explicit simulation
  assumptions, not sourced real-world contracts. They replace artificial
  already-expired roster contracts, not actual imported dates.
- Ledger events retain transaction-time leagues, nominal payments, comparable
  2026-money fees, agent fees and signing bonuses. The audit reconciles each
  club's nominal net spend, rather than comparing rounded real-money totals
  with nominal books.

### Japan assertion

The old test conflated a national-team ranking with an arbitrary 80-point
attribute-overall floor. Its nationality-only loader uplift still produced a
79.5 top-eleven mean and violated the common source mapping. The uplift is now
removed. The replacement regression imports the same Japanese CSV cohort under
two nationalities and checks identical attributes, source cards and derived
overalls across goalkeeper, defence, midfield and attack. There is no new
nationality boost or ranking guarantee.

### Audit commands

```powershell
python scripts/build-match-environments.py `
  "$env:LOCALAPPDATA\Temp\opencode\fm-validation\selection-after-normal-3seeds-2years.json" `
  "$env:LOCALAPPDATA\Temp\opencode\fm-validation\selection-after-normal-extra3seeds-2years.json"
$env:FM_ADITY_PRODIGY = '0'
$env:FM_VALIDATION_SEEDS = '17,42,91,509,1234,2026'
$env:FM_VALIDATION_YEARS = '2'
$env:FM_VALIDATION_OUTPUT = "$env:LOCALAPPDATA\Temp\opencode\fm-validation\calibration-final-6seeds-2years.json"
cargo test --release --target-dir "$env:LOCALAPPDATA\Temp\opencode\fm-cli-target-calibration-final" complete_world_records_and_award_contenders -- --ignored --nocapture
python scripts/finishing-audit.py $env:FM_VALIDATION_OUTPUT --output data/audits/calibration-finishing-final.json
python scripts/transfer-policy-audit.py $env:FM_VALIDATION_OUTPUT --output data/audits/calibration-transfers-final.json
cargo fmt -- --check
cargo test --quiet
python scripts/test-calibration-audit.py
node --test scripts/test-editorial.cjs scripts/test-player-status.cjs scripts/test-calibration-ui.cjs
```

Final multi-seed measurements and browser checks are recorded after these
commands complete. Preliminary runs are not treated as the final acceptance
sample.

## Positional selection investigation (2026-11-28)

The ISL complaint led to a separate, reproducible lineup defect rather than a
reason to reduce that league's player ratings. `select_xi` filled defensive
slots first, ranking a player's overall with only an 18% out-of-position
discount. A generic 99 FWD therefore outranked natural 52-rated defenders and
was assigned defensive line 1 even with a complete defence available. A new
regression failed on exactly that assertion before the fix. Match API
`position` is the player's natural position; it does not retain the assigned
match role and cannot independently prove a historical tactical assignment.

Selection now reserves natural starters on all four lines before covering
genuine outfield shortages with unused players. Shortage replacements receive
the role for the vacant line; the returned XI remains in geometric line order.
Spare goalkeepers cannot fill outfield slots. `pick_shape` now scores one actual
distinct selected XI rather than independently reusing the same versatile player
in each line's hypothetical score. No names, leagues, goal totals or shooting
probabilities appear in this fix.

The teammate-relative chance boost and subsequent extra dribbling-mismatch
experiments were rejected and removed. The latter improved one controlled
attacker sample but pushed the existing rotation-asymmetry stress scenario to
82 goals versus 77 without it. Existing stress thresholds were restored, not
weakened. The retained opponent-ladder regression checks falling chance quality
against stronger opponents, not a hard-coded one-goal-per-game outcome.

After removing probability trials, `cargo test --quiet matchsim::tests --
--nocapture` passed 33 tests (one diagnostic ignored). The three selection
regressions pass, including natural-line preservation and a short defence that
must not consume a reserved forward. The full Rust suite passed 182 tests with
five ignored and the existing Japan top-11 calibration assertion failing at
79.5; it is not an all-tests-green result. The 42 editorial and seven
player-status JavaScript tests and ten finishing/benchmark Python tests passed.
Paired completed-world normal/focal measurements are pending below; isolated
fresh synthetic matches are not an ISL season forecast.

The first paired **normal** comparison is complete (seeds 17, 42, 91; two
seasons each; focal override disabled). Before: 42,201 match ledgers; after:
42,195. All retained tables, careers, top-30 component totals and Best XI
cutoffs passed their audit assertions. These checks establish accounting
consistency, not agreement with every real-world distribution.

| League-only measure | Before selection fix | After selection fix |
| --- | ---: | ---: |
| Instrumented elite goals / xG (18 player-seasons) | 488 / 435.440 = 1.1207 | 525 / 468.004 = 1.1218 |
| Premier League goals / match | 3.235 | 3.219 |
| La Liga goals / match | 3.052 | 3.029 |
| Serie A goals / match | 2.980 | 3.050 |
| Bundesliga goals / match | 2.959 | 2.952 |
| Ligue 1 goals / match | 2.989 | 2.991 |

Files under `%LOCALAPPDATA%\Temp\opencode\fm-validation\`:
`finishing-final-3seeds-2years.json`,
`selection-after-normal-3seeds-2years.json` and their `-summary.json` files.
`scripts/finishing-audit.py` now retains observed competition IDs/names from the
match ledger rather than labelling a finished season with a post-rollover club.
It reports summed-minute per-90 rates, shots, assists and full-team-season goal
share where that denominator is retained. Missing competition coverage is not
inferred; a season spanning leagues is not silently split.

The release-mode `world_cup_complete_draws_preserve_paths_and_specialists`
check also passes after selection changes: eight independently seeded
tournaments, 832 match ledgers and 1,664 starting XIs. It checks tournament
paths, specialist goalkeeper selection and goal/shot/xG reconciliation; it is
not a requirement for a named nation to win. Evidence:
`selection-eight-world-cups.log` in the same validation directory.

The full-season World Cup awards reconciliation also passes for seed
`1795632288204` with the focal override disabled. This changed simulation has
Lautaro Martinez leading tournament scoring with nine goals; Kane tops the
overall ballot (62 goals across competitions) but England exits in the round of
16, so his decisive-SF/final journalist factor is correctly zero. Sinayoko is
not in this new top 30. Earlier replay results are historical evidence for their
own builds, not promised outcomes after the selection change. Tournament
scorer rows and every current nominee's component sum reconcile. Evidence:
`selection-world-cup-awards-2026.json` and `.log`.

Historical comparison: Google AI Mode supplied the ISL scoring-record lead;
the official ISL knockout-review article was then read directly. It reports
Alaaeddine Ajaraie's **2024/25 ISL** total as 23 goals in 25 appearances
(0.92 per appearance), not a prediction for a hypothetical 99-rated player.
Source: `https://www.indiansuperleague.com/features/isl-2024-25-key-takeaways-from-knockout-fixtures`.
The initial Markdown fetch failed; a direct HTTP read of that primary page
succeeded. The saved Big Five 2025/26 FotMob corpus contains no ISL season
distribution, so no such dataset is implied here.

## Latest ten-year follow-up (2026-11-26)

See [the decade realism audit](decade-realism-audit.md) for the completed
2026-2035 runs, seeds 17 and 42: 141,900 match ledgers checked, corrected
international fixture capacity/availability, FotMob player-level comparisons
and remaining anomalies. The prior four-match non-tournament ceiling is gone;
individual caps remain dependent on availability/selection and tournaments.

This latest build is **not an all-tests-pass or realism-complete result**:
156 Rust tests pass and the existing extreme-scorer guard fails (413 goals over
eight synthetic sole-star seasons). Mbappé/Kane finishing, role-specific
fouls/cards, creation/carrying, goalkeeper passing, scoring differences between
leagues and web/batch evolution differences remain explicitly documented.
Earlier results below are dated measurements of their respective builds, not
claims that the latest run supersedes their values without qualification.

## Prime-age downward moves and development loans (2026-11-27)

The observed sequence of repeated low-appearance seasons at Gor Mahia is
consistent with a player being repeatedly loaned rather than permanently
transferred, but the supplied career row did not identify the player and could
not be tied to a retained transaction ledger. The cause is therefore not
confirmed for that individual. The transfer code did expose a general route for
this class of failure: mandatory registration compliance could loan any
unregistered non-starter to a smaller club, even though normal loans were
described as development loans. Surplus-sale and loan-conversion paths also
needed to share the sporting-destination check.

Registration loans now require a prospect aged 21 or younger with at least five
points of potential headroom. Surplus sales and loan-to-buy conversions use the
same destination guard as ordinary transfers. A proven 24-30-year-old with a
current contextual rating of at least 82 cannot be pushed from an elite UEFA
club to a non-elite competition unless he has both explicitly requested a move
and has very low contract happiness (0.25 or below). These rules apply to all
players; no named-player or club exceptions were added. The career table now
labels recorded loan seasons explicitly.

Validation: `cargo test --quiet season::tests:: -- --nocapture` passed 54/54,
including unit checks for development-loan eligibility and the prime-performer
destination guard. The ignored full-world audit passed for seeds 17 and 42 over
three seasons each (`FM_VALIDATION_SEEDS=17,42`,
`FM_VALIDATION_YEARS=3`, then
`cargo test --release --target-dir target/validation-prime
complete_world_records_and_award_contenders -- --ignored --nocapture`). All six
completed seasons reconciled league goals/results, finance, award component
totals, Best XI position counts, and sampled elite career totals. In those
sampled records, Mbappé, Haaland, Kane and Messi had no recorded transfer, while
Aditya's recorded move was upward from Kerala Blasters to FC Barcelona (seed 17)
or Real Sociedad (seed 42). This is a small targeted sample, not a population
estimate or proof that every career arc is fixed. Raw output:
`%TEMP%/opencode/fm-validation/prime-destination-seed17-42-3y.json`.

The full Rust suite is not green: 171 passed, 2 failed, 4 ignored. The failures
are the existing Japan cohort calibration assertion (top-11 mean 79.5 vs. its
80.0 threshold) and the synthetic sole-star wonderkid stress guard (413 goals
on 2,088 shots over eight seasons). Neither was weakened or changed for this
transfer fix. `cargo fmt -- --check`, both JavaScript syntax checks and all 48
web/editorial Node tests passed. A fresh release build is available in
`target/website-preview-5`; it is running as a separate seeded preview on
`http://127.0.0.1:8130/` so no pre-existing world was replaced.

## Messi best-of-100 season sample (2026-11-28)

Ran the existing full-world, complete-record validation once each for seeds
1-100 and one season per seed (`FM_VALIDATION_SEEDS=1,...,100`,
`FM_VALIDATION_YEARS=1`,
`cargo test --release --target-dir target/validation-prime
complete_world_records_and_award_contenders -- --ignored --nocapture`). All 100
season audits passed. Each simulated the full world and 2026 international
calendar, including the World Cup, and checked ledgers, records, finances and
award totals. The match took 2,885.73 seconds (48m 05.73s), not a Messi-only
simulation. Raw report: `%TEMP%/opencode/fm-validation/messi-100-seeds-1y.json`.

Ranked by goals + assists, the best club season was seed 68: Inter Miami, 30
apps, 2,492 minutes, 21 goals from 14.68 xG, 16 assists (37 G+A), 95 shots and
an 8.14 average match rating. That run had one 22-minute Argentina appearance
and no goal involvement. Messi's best country season was a different run, seed
48: Argentina, 6 apps, 369 minutes, 7 goals from 3.25 xG and 1 assist (8 G+A),
18 shots and an 8.15 average rating; his Inter Miami line in that run was 22
apps, 1,670 minutes, 8 goals, 11 assists (19 G+A). Country totals include
friendlies and the World Cup where played; World Cup rows are a subset of the
international total and were not added a second time. These are maxima in this
sample, not a forecast or a claim about a typical season.

## Upper-tail attribute growth (2026-11-28)

Potential remains a **soft estimate**. Reaching it does not prohibit youth or
prime-age development: the new regression explicitly checks that players can
outgrow it. No source card is used to override attribute-derived OVR, no
named-player boost is added, and historical scoring landmarks never truncate
match output.

The identified inflation paths were (1) wide generated attribute rolls clipping
their entire overflow to 99, (2) peak bonuses using unconditional positive
increments instead of diminishing returns, and (3) simultaneous positive
development channels stacking without a shared annual allowance. In addition,
the generated-profile age adjustment repeatedly modified the highest-weight
attribute; it could produce a weak-finishing forward surrounded by implausibly
high secondary attributes. The age adjustment now preserves the profile's
relative shape. Imported profiles are not rescaled.

The first normalization experiment used a smooth upper tail above 80 rather
than clipping excess rolls to 99. All permanent growth, including peak bonuses,
used the same
per-point diminishing-return probabilities: below 80 = 1.0; 80-84 = 0.65;
85-89 = 0.35; 90-92 = 0.12; 93-94 = 0.04; 95-96 = 0.008;
97 = 0.002; 98 = 0.0005. These are simulation parameters, **not empirically
estimated football probabilities**. Opportunities above estimated potential
still occur (35% annual opportunity check); existing proof-of-performance
requirements above 90 remain. Concurrent channels share at most +3 derived OVR
per youth year or +1 thereafter; losses still occur independently and an input
attribute is never lowered to hide a ceiling breach.

Regression coverage includes monotonic upper-tail difficulty over 10,000
attribute rolls per band, 500 elite specialists repeatedly receiving strong
coaching and peak bonuses, the ability to exceed estimated potential, and
balanced generated-profile age calibration. A paired generic match experiment
also checks that rare high skills matter without changing the match engine:
over eight 38-game samples, an 84 attacking profile produced 119 goals / 1,027
shots / 118.76 xG / 26,903 minutes; the equivalent 94 profile produced 222 goals
/ 1,454 shots / 194.52 xG / 26,973 minutes. Teammates/opponents/roles were held
equal. This is an isolated quality-response test, not a prime-Messi forecast.
Command: `cargo test rare_elite_attributes_have_measurable_match_influence --
--nocapture`.

Real-world landmarks were verified directly with Manchester City's FC 24 base
ratings announcement (De Bruyne: 91 OVR / 94 PAS), FC Barcelona's 2011/12 league
statistics (Messi: 50 goals in 37 appearances), and UEFA's 2013/14 competition
report (Ronaldo: 17 UCL goals). URLs and metric scope are retained in
`data/benchmarks/rating-tail-record-references.json`. Google AI Mode was attempted
but initially failed to launch its browser profile. A later Google AI Mode
search succeeded; the linked Bundesliga/DFL career retrospective was read
directly to verify Mueller's 21 assists in the **2019/20 Bundesliga**. The
source describes a league record at its publication in August 2025; this is a
historical benchmark, not proof of a universal current assist record. The caller's speculative ISL
projection, exhaustive card-history maxima, typical-winner ranges and disputed
assist/international records are not treated as verified targets. Modern UCL
fixture opportunities differ from 2013/14; international simulated seasons are
not necessarily calendar years.

`scripts/growth-audit.py` reads complete-world reports without advancing live
worlds. It reports OVR/attribute histograms, league averages, top players,
reconciled top-five award contenders and the frequency/details of record-scale
player seasons. Verified landmarks and unverified caller review thresholds are
labelled separately. Its five Python regressions pass, including rejection of
missing/non-finite award component scores and keyed seed/year comparisons.
The CLI records input SHA-256 values using Python-3.10-compatible chunked reads.
Full-world audit
instrumentation now records population snapshots before/after each season.
The baseline completed: seeds 17/42, 10 seasons each, 141,443 reconciled match
ledgers in 686.71 seconds. Neither run had a 95+ OVR player, so this is primarily
**attribute-tail** inflation, not observed perfect-card inflation in this sample.
At the year-10 snapshots, 95+ passing counted 59/70 players (4/3 at 99),
95+ shooting counted 66/48 (4/2 at 99), and 95+ dribbling counted 36/50
(14/20 at 99). Baseline record flags: zero top-five league seasons at 50+
goals, 10 player-seasons at 17+ UCL goals, and 25 top-five league player-seasons
at the caller's 21-assist review threshold. These are raw frequencies, not
proof that every flagged season is unrealistic.

The first normalized run **completed but failed the balance review**: 40/40
seasons, 284,608 reconciled match ledgers, 1,692.60 seconds. For seed 17, year-10 95+
passing changed 59 -> 2, 99 passing 4 -> 0, 99 dribbling 14 -> 1 and 95+
shooting 66 -> 0. For seed 42, the same counts changed 70 -> 1, 3 -> 0,
20 -> 1 and 48 -> 0. Neither version had a 95+ OVR player at these snapshots.
By year 20 the highest overall was only **84/86**, with no 90+ players in
either world. Fewer perfect attributes did not mean a healthy replacement
generation. In matched first decades the normalized run had 6 UCL 17-goal
flags and 21 top-five 21-assist review flags; in the subsequent two decades
(2036-2045 per seed, 20 world-season samples) it had 6 UCL flags, **139**
assist flags and three 50-goal league seasons. These periods are not equivalent
to a 20-year baseline: the old baseline stops at 2035.

The largest league-assist outlier was Thijs Peters, seed 42, 2044, Bundesliga:
34 apps, 3,060 minutes, 1 goal, 48 assists, 15 shots, 1.53 xG, 234 key passes,
42 big chances, and 48% of his club's 100 league goals assisted. It is a
single-league season, not an all-competitions mix or duplicate counting. His
award rank was 13. The 2045 seed-42 winner was instead a 15G/43A all-competitions
midfielder; component totals reconcile, but creation, assists and rating can
reward the same concentrated involvement through several score components.
Award weights have not been altered to conceal this.

### Narrower frontier follow-up (completed, balance review failed)

Two generic bottlenecks are adjusted in the next experiment. Generated values
through 90 are preserved; only the tail above 90 is compressed. Annual
per-point growth probabilities are now: below 82 = 1.0; 82-84 = 0.85;
85-89 = 0.65; 90-92 = 0.35; 93-94 = 0.12. The steep 95-99 probabilities
above are unchanged, as are the annual allowance and soft-potential rule.
The regen potential reference previously used
`max(global_p96, top50_mean - 2)`, about 83 in this dataset. It now uses the
highest active **attribute-derived** ability, not source-card metadata. This
only supplies an exceptional potential estimate; no player is assigned that
ability and no national/club result is guaranteed.

A controlled 200-seed-per-position cohort starting at 75 with elite coaching
and uninterrupted opportunity (ages 17-30) has these median final OVRs:
GK 87 -> 88, DEF 86 -> 88, MID 85 -> 87, FWD 86 -> 88. Max specialty attributes
remain 97 or below. These are favorable developmental conditions, not evidence
that real full-world careers necessarily receive that opportunity. The focused
season suite passes 59 tests. The complete Rust suite is **178 passed, 2 failed,
5 ignored**: Japan cohort threshold (79.5 vs 80) and the existing synthetic
sole-star scorer stress test (413 goals / 2,088 shots over eight seasons).
Neither assertion was weakened.

Creation-only diagnostics, without match-engine changes, give a uniform
75-rated playmaker a nominal 21.0% creation-selection share and 6-14 assists
over eight 38-match samples. A 94-passing/vision specialist among 75-rated
teammates has a 27.4% share and 10-22 assists; on an 80-rated side facing a
65-rated opponent every week, 25.4% nominal share and 21-32 assists with
115-137 team goals. This isolates both concentration and team-goal opportunity;
it does not establish that role weighting alone caused the full-world outlier.
Command: `cargo test creation_concentration_probe -- --ignored --nocapture`.
No assist cap or forced redistribution was added.

Reproduce the frontier follow-up in PowerShell (separate build directory, no
live-world mutation):

```powershell
$env:FM_VALIDATION_SEEDS='17,42'
$env:FM_VALIDATION_YEARS='20'
$env:FM_VALIDATION_OUTPUT="$env:LOCALAPPDATA\Temp\opencode\fm-validation\growth-frontier-17-42-20y.json"
cargo test --release --target-dir target/validation-growth-frontier complete_world_records_and_award_contenders -- --ignored --nocapture
python scripts/growth-audit.py "$env:FM_VALIDATION_OUTPUT" --baseline "$env:LOCALAPPDATA\Temp\opencode\fm-validation\growth-normalized-17-42-20y.json" --output "$env:LOCALAPPDATA\Temp\opencode\fm-validation\growth-frontier-summary.json"
```

The new population snapshots also separate database/generated and
youth/prime/veteran OVR and potential histograms. The frontier run completed
40 seasons and **284,590 reconciled match ledgers** in 2,500.38 seconds.
The raw report SHA-256 is
`4035ff3c92fc372a1029fc5333d0e99ee09217ddc957ac85b42be524d37ebfdb`.
It passed accounting checks but **failed the balance review**. These are three
distinct code versions, not updated labels for the same report:

| Metric (seed 17 / seed 42) | Old baseline | First normalization | Frontier follow-up |
| --- | --- | --- | --- |
| Year-10 players with 95+ passing | 59 / 70 | 2 / 1 | 22 / 23 |
| Year-10 players with 99 passing | 4 / 3 | 0 / 0 | 0 / 0 |
| Year-10 players with 99 dribbling | 14 / 20 | 1 / 1 | 1 / 1 |
| Year-20 players with 95+ passing | Not run | 3 / 2 | 99 / 111 |
| Year-20 maximum OVR, all active players | Not run | 84 / 86 | 90 / 87 |
| Year-20 maximum generated-player OVR | Not run | Not separately retained | 87 / 87 |

The frontier version had **zero generated players at 90+ OVR at every saved
season-end snapshot in both seeds**. Seed 17's 90 at year 20 is a surviving
imported player, not a regenerated replacement. At year 20 there were 77/125
active players with 90+ estimated potential, so the potential reference alone
does not resolve actual development. Neither seed has a 99 passer. This is
still inadequate: 95-98 passing accumulates while well-rounded elite ability
is not replaced.

Code/profile evidence points to uneven development: annual youth and coached
MID branches repeatedly grow passing plus vision/stamina/dribbling; other
role-weighted attributes can remain at intake values. A year-20 generated
27-year-old forward has 96 shooting, 96 dribbling, 95 pace and 90 composure,
but 39 passing and 69 first touch (87 OVR). A generated 24-year-old MID has
94 passing, 93 vision and 95 stamina but 49 composure and 57 pace (86 OVR).
This is evidence for reviewing developmental allocation and intake profiles,
not justification for granting enough attributes to force a desired OVR.
No such automatic refill or another global probability increase was added.

Across the frontier first decades (2026-2035, 20 world-season samples), there
were 19 top-five-league 21+ assist review flags, five UCL 17+ goal flags and
no top-five 50+ league-goal flags. In the second decades (2036-2045, 20 samples),
these became **169**, four and three respectively. There were 20 Bundesliga
player-seasons above the verified historical 21-assist landmark across the full
run, 19 in the second decades. Cross-league 21-assist flags are still review
thresholds rather than universal current records. Record counts are not caps.

Second-decade mean goals/xG per match by league: Premier League 3.531/3.576,
La Liga 3.612/3.681, Serie A 3.730/3.751, Bundesliga 3.596/3.671,
Ligue 1 3.588/3.753. High goals accompany high underlying chance volume, not
only an occasional finishing overperformance. The most extreme top-five
league scorer was Archie Liam Hughes, seed 17, 2045: 59G/0A in 38 apps,
3,306 minutes, 299 shots, 48.05 xG and 53.15% of his team's 111 league goals.
Seed 42 had a 58G/2A season in 37 apps, 3,245 minutes, 287 shots and 47.42 xG.
The highest top-five assist season was Rayan Cherki, seed 42, 2033:
22G/38A in 36 apps, 2,926 minutes, 130 shots, 15.21 xG and 143 key passes;
his club scored 133 league goals. These are actual league ledgers, not
all-competitions award totals.

All 30 award contender totals per season and Best XI components reconciled in
the Rust audit; the Python audit independently rejects invalid/mismatched
component sums. At year 20 seed 17's winner had 49G/12A in **all competitions**
and a league/UCL double. Seed 42's winner had 21G/41A across competitions,
with league assists worth 88 points, chance creation 63, build-up/creation
76.93 and average rating 78.02, alongside league/UCL success. This makes
creation concentration and overlapping award rewards review targets, not a
reason to substitute only the winner's goal count for component inspection.
Named starting stars are mostly retired by this horizon; generic replacement
cohorts and ledger leaders must be checked, rather than validating only the
remaining custom player. No player-specific changes were made.

Compact measured findings and input provenance are retained in
`data/audits/growth-frontier-review.json`. Next causal work is developmental
allocation/intake balance and chance-volume/concentration diagnosis, with
separate controlled comparisons before another long-run balance claim. The
current version must not be presented as a completed realism fix.

Input-data caveat: the custom Aditya Singh record in `data/players.csv` has 59
fields against a 60-field header, while retaining a source-card label of 99.
The imported shooting/composure profile is not an actual 99 overall. It was not
silently repaired or retuned as part of this population-wide change. A
source-data correction needs the intended missing attribute, not guessed values.

## World Cup field and knockout correction (2026-11-26)

The reported 2030 Turkey/Nigeria tournament was investigated from retained
match ledgers. The old path had two structural problems: raw top-23 national
rosters could omit every goalkeeper, and the 48-team knockout was strength-
sorted/shuffled instead of following FIFA's fixed group-position bracket.

The roster now reserves specialist places before filling a 26-player pool;
national XI selection enforces a positional quota whenever specialists exist,
and an outfielder cannot become the goalkeeper fallback. The knockout uses
FIFA Articles 12.6-12.11 plus the official Annex C table. Unit tests cover all
495 possible sets of eight qualified third-place groups and assert the exact
M73-M104 Round-of-32 through final path. This preserves
the possibility of an underdog champion while removing invalid lineups and
synthetic draw paths.

Source: [FIFA Regulations for the FIFA World Cup 26](https://digitalhub.fifa.com/m/636f5c9c6f29771f/original/FWC2026_regulations_EN.pdf),
May 2026, Articles 12.5-12.11 and Annex C. The extracted local Annex C table
is `data/benchmarks/world-cup-2026-annex-c.txt`; the retrieved PDF SHA-256 is
`bad4ea83cf1f51055598b0c12c3dab280a78777e08a623b9e9098508b4ecc8d9`.

The old 2030 ledger still showed plausible single-match shocks: Nigeria beat
Germany and England despite lower xG in those matches. That is not by itself a
bug. A final judgement on upset/champion rates needs fresh multi-seed replays
after the structural corrections.

## Award scoring, role explanations and finishing calibration (2026-11-26)

UEFA's published criteria say individual performances with decisive/impressive
character lead, team performances/achievements follow, and class/fair play is
third. The calculator is explicitly the game's simulation assessment, not a
reproduction of 100 human ballots or their 15-to-1 vote points. Sources:
[UEFA, “Ballon d'Or: How are the winners decided?” (28 October 2024)]
(https://www.uefa.com/ballondor/news/0292-1c2705cb8fd5-8f2dcb111a8a-1000--ballon-d-or-how-are-the-winners-decided/)
and [UEFA, 2025 ceremony and voting explainer (22 September 2025)]
(https://www.uefa.com/uefachampionsleague/news/029d-1ec2c3cf6f25-45f93870ea1c-1000--2025-ballon-d-or-ceremony-when-and-where-all-the-nominees-h/).

The old 0–28 ``Narrative & recency`` component was a name/year hash with no
performance evidence. It is removed. The replacement is bounded and inspectable:
World Cup knockout contributions use recorded goals, assists, defensive impact,
match result, stage and opponent strength; a player scoring 2+ goals in both a
winning semi-final and final gets an additional 20 points. A separate club and
country leadership factor is at most 30, only applies to a league champion who
also wins the World Cup, and scales with actual tournament minutes and goal
involvement. These are deterministic, shared rules, not a Harry Kane exception.
Each is a visible breakdown row with an auditable expression. The UI labels the
result *simulation assessment points*, sums every positive and negative factor,
checks the archived total, and compares the winner with the leading rival by
factor. These are not real journalist votes.

The World Best XI is described as implemented: highest ballot-model score among
active players with a season appearance in each of 1 GK / 4 DEF / 3 MID / 3 FWD
slots. Each card shows the positional rank and score gap to the first excluded
player. It is a broad 4-3-3, not a separate coach vote or an optimized
full-back/centre-back tactical shape. The page gives each selected player's
season report, scorecard and role profile.

Role-specific summaries derive from ledger fields and disclose absent evidence.
Playmakers show key passes, big chances and assists; passers show completion and
build-up volume without claiming press resistance or progressive passing;
ball-winners show tackles, interceptions and fouls without inventing a
success-rate; forwards show goals/xG, xG/shot and shots on target; defenders
include clean-sheet appearances while noting missing aerial duels, blocks and
errors; keepers show saves and team clean sheets while noting missing post-shot
xG/goals-prevented. Relevant match examples link to their reports.

### Finishing source and model change

The caller's 1.10–1.15 goals/xG range is a multi-season elite-finisher reference,
not an individual-season target. The saved verified FotMob LaLiga 2025/26 corpus
reports Kylian Mbappé at 25 goals / 23.9 xG (ratio 1.046):
`data/benchmarks/league-laliga.json`, `expected_goals`, provider season
2025/2026, retrieved 2026-11-25. FotMob's public 2024/25 LaLiga xG leaderboard
has Mbappé at 31 goals / 25.9 xG (1.197):
[FotMob LaLiga 2024/25 xG leaderboard](https://www.fotmob.com/leagues/87/stats/season/23686/players/expected_goals/laliga).
Those two source rows show why the model should allow a sustained finishing
advantage and natural season variation, rather than forcing 1.12 every year.
The caller-supplied 2021–2026 aggregate has not been independently verified as
a complete historical series. A separate caller example of 31 / 41.30 xG is
0.751 (31 ÷ 41.30), substantially below the proposed elite reference.

The previous open-play match code clipped goal probability at .26 for an average
finisher (up to .37 for elite players), then applied an independent shot-volume
penalty. That could make a .30–.40 xG opportunity convert below neutral
expectation and penalize shot volume twice. `src/matchsim.rs` now preserves the
chance probability and applies a shared skill adjustment based on finishing,
residual fatigue and keeper quality. Penalties stay separate. The neutral
finisher's expected ratio is 1.00; a unit test checks that the same .15-xG
chance converts at roughly 1.12 for an elite profile. A per-shot invariant is
not a season-result claim: weak foot, keepers, workload, shot selection and
chance mix still change observed goals/xG. Multi-seed full-season results below
remain the deciding evidence.

This work is in fm-cli's own possession engine and web API. It does not use the
external open-football harness, club-specific overrides, or Clásico targets.

## Dashboard runtime and data provenance

The November 25 screenshot was reproduced from the actual port-8099 API, not
inferred from its pixels. It was still running the executable built at 18:41,
before the identity, role and later calibration fixes. That world had 911 goals
in 380 La Liga fixtures (2.397 goals/match); Madrid had 70 GF and Barcelona 64.
Mbappé's API counters were 37 league appearances / 17 goals and 59 appearances /
21 goals including club and country. Its career response was a legacy zero
object, even though current-season appearances existed.

The frontend reads JS from disk, whereas the simulation runs inside the
already-started executable. Updating `web/app.js` therefore changed the labels
without installing engine changes into that process. Reloading the browser
alone cannot update its simulated world. New engine builds expose an
`engine_build` source fingerprint in `/api/status`; the connection indicator
shows it and labels results simulated. An older backend instead shows a legacy
engine warning. Unscoped legacy career zeros are displayed as unavailable.

Player identities and attributes originate in `data/players.csv`; scores,
standings, microstats and careers come from simulated match events. The saved
FotMob corpus is calibration/reference evidence, not a live results feed or a
replacement for simulated outcomes. A simulated 2026-27 season is compared with
2025-26 distributions, not required to reproduce particular teams' results.

Before replacing port 8099, all 6,655 available detailed match ledgers, summaries,
80 league views, status, player view and transfer log were exported under
`%LOCALAPPDATA%\Temp\opencode\fm-validation\pre-upgrade-8099\`, with a SHA-256
manifest. This is a read-only evidence export, **not a restorable world save**.

### Subsequent shared calibration changes

- Reduced the frequency of high-quality open-play looks; finishing, movement,
  creativity, marking and player roles still differentiate players.
- Set-piece deliveries now face delivery/defensive coverage as well as the
  aerial contest. A cleared delivery is not a completed pass or a shot.
- Separated saved shots from wide/blocked misses in the on-target model;
  previously almost one in three misses became saves, driving roughly 13 shots
  on target per match despite reasonable total shot counts.
- Retained the calibrated corner volume and reduced interception credits, while
  making changes through the match event pipeline rather than post-hoc totals.
- The expanded full-season audit reconstructs final tables from fixtures and
  reconciles goals, shots, on-target efforts, defensive actions and xG against
  every detailed ledger. It verifies the requested seed against the server and
  records the engine fingerprint. Goal shares use full team-season goals,
  including fixtures the player missed; World Cup player records are not
  truncated to the top-50 scorer list.
- That stricter audit exposed the web scheduler dropping the last team in an
  odd-sized league. It now inserts rotating byes, with regression checks for
  odd/even fields, every home/away pairing and no duplicate round appearance.
- Browser verification during the first World Cup matchday exposed another
  inconsistency: the staged summer tournament had already applied its final
  player stats while only its first batch of match reports was published.
  Player counters now advance with the published batches; the computed final
  tournament state is banked for season close. Guest friendlies also retain
  reports, with anonymous opponents explicitly labelled and not treated as
  persistent world players. A release regression checks every player's visible
  appearance/goal/assist totals against published reports throughout summer.
- Fixed benchmark units: team-season xG and corners divide by team games, not
  league fixture totals. Missing provider fields remain null. The World Cup's
  repeated best-third-place rows no longer count as extra nations or identify
  the first group leader as tournament champion. The evidence manifest hashes
  raw input snapshots only, never itself or generated targets.

Reproduce offline checks:

```powershell
python scripts/build-fotmob-benchmark.py
python scripts/test-season-benchmark-audit.py
cargo test
node --check web/app.js
```

For a newly built, pinned API world, simulate through rollover before running:

```powershell
python scripts/season-benchmark-audit.py --url http://127.0.0.1:8113 --season 2026 --seed 2025112501 --output data/audits/upgrade-2025112501.json
```

The preceding command is read-only. A completed audit proves accounting
consistency, not perfect realism. League-specific scoring styles, international
outliers and transfer-policy calibration remain separate checks.

### Measured calibration (three complete web seasons)

Seeds 2025112501, 2025112502 and 2025112505 each have complete league campaigns.
Their simulated 2026-27 averages are compared with the saved 2025-26 provider
reference, not used as compulsory results for individual clubs:

| League | Goals/match sim / reference | xG/match sim / reference | Accurate passes/team sim / reference | SoT/match sim | Corners/match sim |
| --- | --- | --- | --- | --- | --- |
| Premier League | 2.91 / 2.75 | 3.06 / 2.80 | 371.1 / 360.5 | 8.88 | 9.89 |
| La Liga | 2.68 / 2.69 | 2.86 / 2.71 | 366.7 / 363.9 | 8.46 | 9.56 |
| Serie A | 2.76 / 2.43 | 2.97 / 2.52 | 367.5 / 359.2 | 8.36 | 9.74 |
| Bundesliga | 2.62 / 3.24 | 2.92 / 3.17 | 366.9 / 374.6 | 8.36 | 9.76 |
| Ligue 1 | 2.73 / 2.82 | 2.90 / 2.88 | 366.6 / 383.8 | 8.40 | 9.52 |

La Liga's seed range is 2.62-2.72 goals/match, with mean team GF/GA 50.9 vs
51.2 in the reference. Mean points are 52.3 vs 52.4. Tackles average 32.8 per
match vs 33.1, interceptions 16.6 vs 16.1, corners 9.56 vs 9.66. These are
three seeds, not confidence that all future seasons fall in those intervals.
Bundesliga is still too low-scoring and Serie A too high-scoring relative to
this reference. xG remains above actual conversion in several competitions.
No competition-label multiplier was added to conceal those discrepancies.

The screenshot's own input seed (1795624882644), replayed to the same week 54,
produced Madrid 102 GF / 40 GA / 87 points, Atlético 73 / 30 / 83 and Barcelona
72 / 38 / 77. Mbappé had 25 league goals / 6 assists, 3,043 minutes, 181 shots
and 26.36 xG, versus the old build's 17 league goals. This was not a selected
seed or imported historical score line. The World Cup is still in progress at
that point, so its remaining matches must not count toward the player card yet.

Across the three calibration seeds, Mbappé scored 19-25 league goals; Kane
22-25; Haaland 24-30. The separate two-season checks use seeds 17, 42 and 91,
and inspect minutes, xG, creator output, club continuity and top-30 ballot
component sums as well as goal counts. One lower-scoring campaign is not by
itself a reason to hard-code a minimum for a star. Transfer-policy fit and
exceptional Messi tournament output are not claimed solved by these changes.

### Final runtime verification

Port 8099 runs engine build `9ebf3d89669a1417` from the same input seed as the
screenshot, replayed to week 54. The copied `target/release/fm.exe` SHA-256 is
`1e34c4d6803012825a2b55a5f43de5172a53965d589adc0c0adfe13a57a14879`.
The connection indicator and rendered player page were checked in the browser,
not only through API requests. Mbappé's card, career table and published ledgers
agree on 53 appearances / 37 goals / 11 assists, including 37 league appearances
/ 25 goals / 6 assists. Future World Cup fixtures are not included.

Final validation:

- `cargo test`: 145 passed, 2 explicitly slow tests ignored by default.
- Both slow `complete_world_records` release tests run explicitly: 2 passed.
  These cover three seeds over two seasons, ballot component reconciliation,
  and all-player counter/report equality throughout a staged summer tournament.
- Three final-build web seasons: 6,763 summaries AND full ledgers per seed,
  20,289 in total, with zero audit errors. Includes the previously missing
  eight guest-friendly reports and twenty odd-league fixtures per season.
- The actual dashboard at week 54: 6,683 summaries / 830 sampled full ledgers
  pass the independent match audit, plus a full-season Mbappé report audit with
  zero displayed-counter/history mismatches.
- Five offline Python benchmark tests, JS syntax, Python compilation and
  `git diff --check` pass. Rust retains pre-existing compiler warnings.

Complete-season calibration artifacts are `data/audits/upgrade-*.json`.
Runtime snapshots, executable hash, old-world evidence, six-season report and
verification logs are under `%LOCALAPPDATA%\Temp\opencode\fm-validation\`.
No historical score lines were injected, no player-specific bonus was added,
and no remote deployment, push or final merge was performed.

## Correctness fixes

- A substitution refreshes cached passing, finishing, defending, goalkeeping,
  aerial and shooting-tendency values from the incoming player's attributes
  and traits. Previously the replacement inherited the outgoing man's skills.
- Injured players, including keepers, can be replaced. Sent-off players cannot.
  Replacement slots become active again, without double-counting starting fatigue.
- The regulation clock ends at 90, followed by one stoppage-time extension.
  Previously 190 regulation possessions were mapped to 96 minutes before adding
  another stoppage-time period. Season minutes remain regulation minutes.
- Players who leave through injury or dismissal retain their actual playing
  time. Match fatigue is proportional to minutes, rather than charging a late
  substitute the same load as a full-match starter.
- Existing suspensions are served before new match cards are applied. A new
  one-match ban no longer disappears immediately after it is awarded.
- Selection excludes already-used players before taking each line's quota and
  does not field a spare goalkeeper outfield to fill a short line.
- Every set-piece shot records player xG. Team xG is derived from all player
  lines, including departed players. A delivery cannot find its own taker for
  a headed shot or self-assist.
- Penalty probability is separate from the shifted open-play chance-quality
  roll. An attacking mismatch previously pushed up to 16% of shots into the
  penalty-sized bucket. Penalties now have their own counter and goal event,
  no assist, and no forced weak-foot attempt.
- Marking pressure follows the danger man when he receives a teammate's pass.
  Finishing effectiveness is relative to the opposition's defensive level,
  rather than penalizing both sides in equally matched lower-league games.
- Reported open-play xG uses neutral keeper/finisher execution assumptions,
  instead of a pre-save chance weight that systematically exceeded conversion.
- The earlier uncommitted position/role xG boost and raised conversion ceiling
  were removed: they broke the existing extreme-scorer regression guard.

The web match summary exposes on-target shots, passing totals, saves, tackles,
interceptions, fouls, cards, penalties and duration. The Facts tab displays the
new team stats; the Stats tab includes substitutes. Existing lineup fields
remain starter-only so the pitch does not display more than eleven players.
Missing match links show an error panel instead of an endless loading spinner.
CLI observer goal tickers include penalty goals as well as open-play/set pieces.

## Reproduce

```powershell
cargo test -- --nocapture
cargo build --release
$env:PORT = '8099'
$env:FM_API_SEED = '9716535755759314085'
.\target\release\fm.exe serve
```

In another terminal, from the repository root:

```powershell
python scripts/simulation-audit.py --weeks 40 --details-per-league 10
node --check web/app.js
git diff --check
```

`--weeks` advances that server's world. Omit it for a read-only audit. Use a
separate server/port for experiments rather than resetting an ongoing session.
The script uses the actual `/api/simulate/week`, `/api/matches` and
`/api/match/<id>` routes. Accounting assertions fail with the match ID; league
averages are diagnostic output, not assertions that all leagues are identical.

## Results, 2026-11-25

- 132 Rust tests passed. New tests cover substitutions, injury replacement,
  minute accounting, xG/shot/goal ledgers, fatigue, suspension execution,
  selection and penalty rates in equal/unequal matchups.
- Three seeds at each of three ability levels: 900 synthetic matches for
  aggregate shape plus 270 additional matches for detailed-ledger invariants.
- Actual web world: 40 calendar weeks, 5,690 results, 830 sampled complete
  match ledgers. All accounting assertions passed; no short starting lineups
  in the final sampled details. This is **not a completed-season or multi-year
  validation**: international/cup weeks mean 40 weeks is not 40 league rounds.
- Browser: Facts and Stats verified on `/match/1`; 29 participant rows matched
  the API (22 starters and seven substitutes), no invalid stat-bar widths and
  no console errors on that valid match page.
- Current fast suite after the elite/international pass: 143 passed, 0 failed;
  one intentionally ignored multi-season test is run separately below.

Final web-run averages (both teams combined except passing percentage):

| Competition | Matches | Goals | Shots | xG | On target | Pass completion | Corners | Penalties |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Premier League | 270 | 2.61 | 28.8 | 2.90 | 11.9 | 80.9% | 6.4 | 0.24 |
| La Liga | 270 | 2.39 | 28.1 | 2.79 | 11.3 | 80.9% | 6.5 | 0.17 |
| Serie A | 270 | 2.61 | 28.6 | 2.92 | 11.7 | 81.0% | 6.4 | 0.18 |
| Bundesliga | 243 | 2.42 | 28.6 | 2.86 | 11.7 | 81.1% | 6.5 | 0.15 |
| Ligue 1 | 243 | 2.55 | 29.0 | 2.95 | 11.9 | 80.9% | 6.7 | 0.22 |
| Champions League | 184 | 2.86 | 29.8 | 3.10 | 12.4 | 81.0% | 6.6 | 0.25 |

## Remaining work from the initial aggregate audit

Passing volume is still high, corners remain low, and interception counts need
further modeling against defensible general baselines. The current circulation
phase logs safe passes without ending possession on an unsuccessful one, which
needs a possession-flow change rather than cosmetic counter scaling. The first
audit also showed goals below xG in several competitions. The later elite pass
produced above-xG seasons for strong finishers, so conversion now needs a
general multi-seed calibration in both directions. The penalty model is still
a coarse per-opportunity model, not a spatial foul/award simulation.

The codebase has existing compiler warnings. Passing tests establish the
specified invariants and sampled behavior, not that every aspect of football
or long-term world evolution is now correct.

## Elite players, international football and career continuity

The original completed-world probe (seeds 17 and 42, two seasons each) exposed
issues hidden by league averages:

- Kane scored 36/21 league goals in the first season, then 5/7 in the second.
  Inspection showed a direct annual "last payday" relocation to Barracas
  Central / Atlético Tucumán. This bypassed normal negotiation, transfer
  accounting and history. Aging now expresses an interest/request only; the
  normal transfer window must complete any move. Ambition alone no longer
  means a player wants a lower-prestige payday.
- Annual development replaced the database's overall with a different,
  compressed attribute formula: Haaland went to 85, Kane to 82-83 and Messi to
  78 at the first rollover. Development now applies the change in attribute
  overall to the existing calibrated rating. Actual physical decline and
  potential limits still apply; there is no age-based immunity.
- National starters AND reserves were still losing traits and footedness.
  Both now retain the same player identity as the club simulation. National
  benches take one reserve per line before filling remaining places.
- Tournament fixtures were charged match fatigue without the club calendar's
  between-game recovery. They now receive half a week's recovery per fixture.
- Attack-minded MID profiles can now receive an advanced-playmaker role
  instead of being classified as deep holders purely because of composure.
  This matters for database CAMs, including Messi (CAM; alternate ST/RW/RM).
- Chance-creator involvement now depends more strongly on technical ability
  and role. Vision-based creation retains more effectiveness under fatigue
  than sprinting/duels. This is a general mechanism for technical veterans,
  not a named-player override or an unmeasured "IQ" attribute.

The synthetic creator regression uses 240 matches per profile across three
seeds. A slow elite false nine produced 686 key passes, the same technical
profile with higher pace 648, and a technically ordinary control 294.
This checks that pace loss does not erase creative influence; it is not a
claim that all veteran players produce those totals in a real season.

The second six-season run (seeds 17, 42 and 91; seasons 2026 and 2027)
includes the latest role/finishing and international-retirement changes. In
these simulated worlds, Kane stayed at Bayern in all six seasons and scored
19-29 league goals in five of them (one season was 34 goals). Mbappé scored
21-34 league goals each season. His 2026 World Cup campaigns produced 1, 4 and
3 goals in 4-5 appearances; none is forced to match the historical 10-goal
outlier. These are six seeded samples, not estimates of a universal mean.

Messi's 2026 World Cup lines were 5 goals/2 assists (5 games), 2/1 (5 games)
and 1/3 (8 games) across the three seeds. Two seasons in which Argentina
failed to qualify for the knockouts show only group matches. His simulated
league key passes were 42-66 and his 2026 international key passes 18-27;
his World Cup-only key passes were 11-15 in the two runs that reached that
stage of the recorded season data. The deterministic validation now reports
World Cup matches separately from friendlies/other internationals, and the
player career table has a dedicated World Cup column. Continue to treat these
as plausibility signals: event model key passes are not provider-normalized
real-world counts.

Mbappé's league goal totals are no longer anemic, but several seed-seasons
still show goals materially above xG. That is a known finishing calibration
issue, not evidence that every strong player should overperform xG by that
margin. Messi's output is highly seed- and tournament-run-dependent and remains
less consistent than the 2026 real-world outlier. No named player receives a
hidden goals, minutes, or tournament-progression bonus.

### External comparisons and scope

Google AI Mode was used for leads. Its Kane shot/assist figures did not match
the league's own reporting, so those AI figures were not used as targets.

- [Bundesliga's 2024/25 Kane report](https://www.bundesliga.com/en/bundesliga/news/stats-behind-harry-kane-title-winning-season-bayern-munich-2024-25-32211):
  26 league goals and 8 assists. [Official season numbers](https://www.bundesliga.com/en/bundesliga/news/season-24-25-in-numbers-kane-bayern-munich-olise-alonso-muller-32306)
  list 110 shots. These describe a particular season, not compulsory totals.
- [MLS's 2025 Golden Boot release](https://www.mlssoccer.com/news/inter-miami-cf-forward-lionel-messi-wins-2025-mls-golden-boot-presented-by-audi):
  Messi, 29 goals and 19 assists in 28 regular-season matches. MLS assists use
  their own definition; our last-pass assists are not an identical metric.
- [FIFA's indexed World Cup award summary](https://www.fifa.com/en/tournaments/mens/worldcup/articles/golden-ball-winners-highlights):
  Messi's 2026 entry lists 8 appearances, 8 goals, 4 assists and the Silver
  Ball at 39; Mbappé's lists 8 appearances, 10 goals and 4 assists. Rodri is
  listed as Golden Ball winner. Direct FIFA fetches returned no body and the
  paired browser was offline, so these remain primary-domain search-index
  evidence, not independently browsed match/stat tables. Do not force one
  simulated tournament to reproduce these exceptional results.

### Reproduce complete-world checks

```powershell
$env:FM_VALIDATION_OUTPUT = "$env:LOCALAPPDATA\Temp\opencode\fm-validation\international-after.json"
cargo test --release complete_world_records -- --ignored --nocapture
```

The slow test runs three seeds for two complete seasons each. It records
league/UCL/international AND World-Cup-only appearances, minutes, shots, xG,
goals, assists, key passes and big chances, with season-start and next-season
profiles. Ballon d'Or top-30 scores must reconcile to their components;
league goals, wins/losses and appearance identities must balance. Statistical
plausibility still requires inspecting the output, not just passing assertions.

### Attribute-derived overall and temporary form level (2026-11-27)

The FC source supplies both a source-database card overall and detailed
attributes. Those are retained as separate facts: `seen_ovr` is provenance for
the imported card, while the live `ovr` is always the position-weighted
projection of the visible attributes. The importer no longer reshapes an
individual's attributes to make them explain the source card, and the model no
longer uses the source card as an overall floor. This prevents a hidden rating
from making a player display an overall that the profile cannot explain.

Generated-player age caps are applied to the role attributes themselves, so a
young player cannot show a capped OVR beside uncapped adult attributes. The
simulation's short-term performance adjustment remains separate as `current_ovr`
and is displayed in the UI as **Form level** when it differs from OVR. Form and
morale can affect match performance and current market context, but do not
rewrite the card or the attributes.

Regression checks:

```powershell
cargo test imported_overalls_are_derived_from_role_attributes -- --nocapture
cargo test birthdays_keep_overall_derived_from_attributes -- --nocapture
cargo test age_capped_generated_profiles_explain_their_overall -- --nocapture
cargo test fresh_world_cards_match_their_visible_attribute_profiles -- --nocapture
node --test scripts/test-player-status.cjs
node --check web/app.js
$env:FM_VALIDATION_YEARS = "3"
$env:FM_VALIDATION_SEEDS = "17,42"
$env:FM_VALIDATION_OUTPUT = "$env:LOCALAPPDATA\Temp\opencode\fm-validation\attribute-derived-no-card-calibration-seed17-42-3y.json"
cargo test --release complete_world_records_and_award_contenders -- --ignored --nocapture
```

The focused Rust checks, six JavaScript player-page checks and syntax check
passed. The complete-world audit passed for both seeds over three seasons (six
season reports), including match-ledger reconciliation, complete player/team
records and award-component sums. In that run, the same attribute-derived OVR
path produced different but coherent elite profiles: for example, Mbappé stayed
around 89-90, Haaland around 85-86 and Kane around 81-82 by the end of the
three-season sample, while their match output and awards continued to be
calculated from the retained attributes and ledgers. The output is evidence of
accounting and causal consistency, not a claim that these source-database
attributes are perfect real-world ratings.

### Elite retention and cross-league recruitment (2026-11-27)

The late 2052-53 seed-17 profile that prompted this audit was not evidence that
the player had stopped appearing in matches that season. The profile endpoint
returned zero season counters, while the recent-match endpoint returned the
last ten retained records from **2042**, the player's final active season; the
server was already in **2052**. The old web response omitted the club-retirement
flag, and the UI treated those previous-season records as current availability.
The player-page code now filters its recent-match list to the live season, and
the API exposes club/international retirement status and retirement ages.

The causal retirement bug was a minor-league age curve that ignored ability:
it gave a 32-year-old outfielder a 24% annual retirement chance even at 98 OVR.
The curve now applies the same age/ability distinction in lower leagues, so
league purchasing power alone cannot retire a world-class player in his early
30s. Regression test: `elite_players_in_lower_leagues_keep_an_elite_retirement_curve`.

The transfer audit identified separate structural gates: only the club's single
weakest XI position was considered; the prospect route required unused
potential (excluding already-developed 99/99 players); the wider scouting
visibility aged out elite players at 25; release clauses were being mistaken
for minimum asking prices; and the breakout route used an absolute 35 domestic
goal threshold regardless of competition length. The local changes now score
marquee candidates against their own position, retain visibility for current
ability, support developed young players in the scouting pathway, treat clauses
as walk-away ceilings for negotiated deals, and scale breakout rates to league
matches. This does not reserve a destination or guarantee an individual move.

Independent real-world comparison: the Premier League's official 2026 feature
reports Cristiano Ronaldo scored **18 Premier League goals in 30 appearances
at age 36** in 2021-22. Scope: Premier League only, not all competitions.
Primary source: <https://www.premierleague.com/en/news/4097665/who-is-the-best-deadline-day-signing-in-premier-league-history>.
This supports keeping elite ability distinct from a generic lower-division
retirement curve; it is an exceptional career, not a typical retirement age.

Validation results:

- `cargo test --release season::tests:: -- --nocapture`: **45 passed, 0 failed**.
- `FM_VALIDATION_SEEDS=17,42 FM_VALIDATION_YEARS=2 cargo test --release complete_world_records_and_award_contenders -- --ignored --nocapture`: **1 passed, 0 failed**, 28,128 retained match records. Before the finance fix, Aditya remained at Kerala in both seeds.
- After the finance and wage-unit fixes, the same audit with `FM_VALIDATION_YEARS=3`: **1 passed, 0 failed**, 42,156 retained match records. Aditya moved in both seeds during the 2027 window: seed 17, Kerala Blasters → Paris SG for €99m plus €9m agent fee; seed 42, Kerala Blasters → Man Utd for €99m plus €9m agent fee. He then recorded 29 and 35 league appearances in the first post-transfer season respectively.
- The corrected three-season output also reconciled complete-season player/team records, award components and career totals across both seeds. Aditya's career path retained the origin and destination clubs, and subsequent seasons kept him at the new club.
- `node --test scripts/test-player-status.cjs scripts/test-editorial.cjs`: **44 passed, 0 failed**. The player-page tests cover historical-ledger filtering, retirement display, and the eight-record recent-match cap.

The transfer blocker was not personality or a missing named-player exception. The
shortlist's wage check compared annual revenue in millions directly with weekly
wages in thousands, making major clubs appear over the wage limit. The shortlist
also ran before sell-to-buy relief. Wage limits now convert annual revenue into
weekly-thousands, and web rollover now uses the same finance settlement as batch
simulation. The transfer path remains budget-, position-, reputation- and
player-willingness-driven.

Remaining gaps: the three-season audit showed a later Aditya campaign with only
5 domestic goals despite strong international/continental production, so scoring
role balance and team goal share still need a separate audit. The full default
Rust run was **164 passed, 1 failed, 5 ignored**: the only failure remains the
intentional `wonderkid_environments_probe` guard. Its sole-star case averaged
51.6 goals from 261 shots and 40.7 xG per season across eight seeds, so the
failure is a concentration/conversion stress case rather than a ledger or
transfer regression. The 45-test season module, complete-world replay and all
44 JavaScript tests are green; compiler warnings remain.
