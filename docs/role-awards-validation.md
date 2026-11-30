# Role-based award evidence

Latest multi-season role-balance checkpoint: v8 reduces shared UCL team-run
credit after the archived ballots showed that the full team bonus crowded
individual performances out of the top ten. The prior measured checkpoint is
`docs/award-balance-v5-validation.md` (November 29, 2026), which records the
unique-action midfield correction, ten normal/two separate prodigy seasons, full
ballot/XI checks and unchanged match ledgers. A first three-seed measurement of
the later v9 award model is recorded below; it is not yet a multi-season
acceptance result.
The preceding `docs/award-balance-v4-validation.md` retains the keeper
double-reward correction and verified World Cup decisive-event credit.
Non-scoring shortlist/finishing problems remain open. Earlier populations below are
historical evidence, not proof that the current balance passes.

The current working tree adds v9 captain-proxy, underdog-leadership and
three-front award factors. They remain experimental pending broader role and
career validation.

## UCL shared-credit crowding probe (2026-11-29)

The v7 normal and holdout archives contained six seasons with at least five
players from one club in the top ten. Counterfactual re-ranking of the ten
retained normal/holdout top-30 lists, scaling only `UCL run` and `Underdog run`
by 0.40, reduced mean largest-club representation from 4.30 to 3.50. The
seed-17 2027 list changed from six Real Madrid players to four. This uses only
players already retained in each top 30; it is a directional score test, not a
new season simulation, and cannot account for players ranked below 30 entering.

Applied in v8: the participation-weighted UCL team-run grant is 40% of its
previous base (champion 90→36, finalist 35→14, semi-final 18→7.2,
quarter-final 8→3.2); the underdog team-run grant is 38→15.2 before the same
recorded-minutes factor. Individual goals, assists, decisive European events,
role evidence, league-title credit, and the match engine are unchanged. The
archive labels this as `role-and-decisive-evidence-v8`, and the scorecard shows
the base, shared-credit multiplier, and minutes factor separately.

Validation: `cargo test --release -- --test-threads 4` passed (228 passed, 0
failed, 6 ignored); `python scripts/test-role-awards-audit.py` passed (22 tests).
The complete v7 normal/holdout/prodigy cohorts remain the source for the
counterfactual. A new seeded cohort under v8 has not been run yet, so this is a
mechanism fix with measured archived-ballot evidence, not a claim that the
entire award balance is now calibrated. Keeper presence in the top 30 remains
an open issue.

## Leadership and three-front award evidence (current working tree)

The current v9 working tree extends the Ballon breakdown with previously
disconnected award evidence:

- `Domestic treble season` is emitted only when the same club wins its domestic
  league, domestic cup and Champions League. The shared grant is exposure-scaled
  by recorded league and UCL minutes; it is not a named-club or named-player
  boost.
- `Three-front season` covers the separate journalist narrative of a league and
  Champions League winner whose national team reaches the World Cup final or
  wins it. The grant uses the player's recorded league/UCL exposure and
  `world_cup_influence`, so a squad-only medal does not receive the full credit.

The simulation does not import official tournament armband records. Its
leadership evidence is therefore an explicitly labelled *estimated captain
proxy*: among the actual starters for each recorded match, a deterministic
profile of composure, passing, stamina, vision, strength, maturity and career
exposure selects one simulated leader. `captain_apps` and `captain_minutes` are
retained, and the breakdown identifies the estimate as not sourced captaincy.
The score includes a general deep-run leadership term and a stronger
underdog-leadership interaction based on expected nation rank, mean opponent
quality, tournament stage and tournament influence. No player or nation name
is consulted.

An initial six-season v8 replay (seeds 17, 42 and 91, two seasons each) exposed
why the v9 scale was adjusted: its underdog-captain interaction was only about
0.3–2.9 points for the inspected quarter-finalist-to-champion examples. That
replay predates the stronger v9 leadership and three-front values and is not
evidence that the revised weights are calibrated. A new v9 seeded cohort is
required before accepting them.

The nonlinear elite `wv()` experiment was rejected by the existing match probe:
the maxed-attacker storm reached 86 goals in one seeded eight-season probe. The
working tree therefore keeps the calibrated linear attribute conversion; elite
defensive and attacking leverage must come from the existing contest/role
mechanisms rather than a second scoring multiplier.

Validation command for this pass:

```powershell
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\Temp\opencode\fm-cli-target-balance"
cargo test --release --no-run
& "$env:CARGO_TARGET_DIR\release\deps\fm-<test-harness>.exe" `
  'season::web_api::validation_tests::complete_world_records_and_award_contenders' `
  --exact --ignored --nocapture
```

## v9 seeded profile and current-engine replay (2026-11-30)

The complete-world v9 ballot was replayed on the current match engine for seeds
17, 42 and 91, one 2026 season per seed. Each records 9,839 complete matches
(9,006 domestic-league fixtures). Separate repeats of seeds 42 and 91 were
run as repeatability checks only, not counted as additional independent seeds.
The seed-42 report was identical. The seed-91 report differed only in the order
of two tied international scorers (each 4 goals, 2 assists in 6 apps); the
season ledgers, awards and team records matched.

Observed mean top-30 positions were GK 0, DEF 2.67, MID 15.67, FWD 11.67;
mean largest-club representation in the top ten was 2.67. All 90 top-30 ballot entries
reconciled to their printed factors with maximum error 0.000174 points, and 33
Best XI rows were checked. No goalkeeper entered the top 30, so the keeper path
remains unresolved. The one-year role mix is descriptive, not a positional quota
or a substitute for the prior multi-season validation.

Across six tracked elite profiles and the three seasons, league-only output
pooled to 436 goals / 382.912 xG = 1.13864 goals/xG. That mean conceals two high
tails: Messi was 1.26224 and Aditya 1.26231; the other four profiles ranged from
0.98207 to 1.12333. Finishing is not accepted on the pooled mean alone. The five
Big-Five league rates were within 5.99% of their saved 2025/26 FotMob targets
(Premier League +1.18%, LaLiga +0.88%, Serie A +1.23%, Bundesliga +5.99%, Ligue 1
-0.12%). This is a three-seed, single-start-year sample, not a multi-season
league-calibration verdict. UCL rates ranged from 3.582 to 3.926 goals/match,
above the saved 2025/26 reference of 3.466.

Exact reports and metadata are retained under
`%USERPROFILE%\Documents\fm-cli\validation\awards-v10-profile-20261130T154118Z`
and `awards-v10-holdout-20261130T154118Z`. The three-seed report SHA-256 is
`0B0C44C8FC7202EEC5D8E4F6761DA9AEE16C1EDBE795FEEE9355C2434E5AE8F6`; the
repeat report SHA-256 is
`639F1CB0C7E20BE7308314D6859BA4747453AEA7BFD89C7326E70BF6377C2C65`. Both
used test binary SHA-256
`2CCEE21FF9198936340E79FC97A3DBA7F9770D6E719E630F5C5B4F9C6018A279`. The
compact audit is `data/audits/set-pieces-20261130-summary.json`, SHA-256
`0195A826599A006053B08B72510D8025AAF022FD780B2538BC76194E0C447B18`.

Reproduce with a fresh output directory; the script refuses to overwrite
existing evidence:

```powershell
$env:CARGO_TARGET_DIR = "$env:LOCALAPPDATA\Temp\opencode\fm-cli-set-pieces"
$env:CARGO_PROFILE_RELEASE_OPT_LEVEL = '2'
$env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
$env:CARGO_PROFILE_RELEASE_LTO = 'false'
cargo test --release --no-run
$testBinary = (Get-ChildItem "$env:CARGO_TARGET_DIR\release\deps\fm-*.exe" |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
& .\scripts\run-award-cohort.ps1 -TestBinary $testBinary `
  -ArtifactDirectory "$env:USERPROFILE\Documents\fm-cli\validation\awards-v9-replay-$(Get-Date -Format yyyyMMddTHHmmss)" `
  -SeedList '17,42,91' -Years 1
```

The v9 factors now have an initial seeded measurement, but they are not fully
calibrated: only three single-start-year normal seasons were assessed, the
overlapping repeat seeds are not a holdout, and no goalkeeper entered the
shortlist. The domestic-treble factor did not activate; the three-front factor
activated once in the retained top 30 (Bernardo Silva, seed 91, 9.04485 points
after recorded participation and World Cup influence). One case is not enough
to accept that scale. Do not describe v9 as a solved award balance.

## Research and scope (2026-11-28)

This pass addresses the missing non-scoring path into the Ballon top 30 and the
World Best XI. It does not prescribe winners or a positional quota. Existing
working-tree calibration, transfer work and preview worlds are preserved.

### Verified historical evidence

Retrieved through FotMob MCP `player_data`, `leagues` and
`get_league_top_stats` on 2026-11-28. League numbers below are **league only**,
not club all-competitions or club plus country.

| Player / season / league | Verified non-scoring evidence | Attacking context |
| --- | --- | --- |
| Virgil van Dijk / 2018-19 / Premier League, internal season 12776 | 3,385 minutes, 38 appearances; rating 7.52; 72.4 accurate passes/90 at 89.7%; 5.4 accurate long balls/90 at 61.7%; 199 clearances (5.3/90); 38 tackles (1.0/90); 40 interceptions (1.1/90); 18 blocks (0.5/90) | 4 goals, 2 assists |
| Andres Iniesta / 2017-18 / LaLiga, internal season 11742 | 1,842 minutes, 30 appearances; rating 7.23; 65.5 accurate passes/90 at 88.2%; 3.1 successful dribbles/90 at 81.8% success | 1 goal, 2 assists; 17 chances created; 3 big chances created |
| Alisson Becker / 2018-19 / Premier League, internal season 12776 | 3,420 minutes; 21 clean sheets; 76 saves (2.0/90); 77.6% save percentage; 22 goals conceded | Low save volume did not imply poor keeping |

The later Iniesta season is an illustration of technical output, **not** a
substitute numeric record for his peak. His FotMob profile explicitly marks
2011-12 deep statistics unavailable. Do not invent peak passing or progression
figures from it.

Primary-source checks:

- UEFA, 2012-07-02, *Iniesta named Best Player of the Tournament*:
  https://www.uefa.com/uefaeuro/history/news/0250-0c50fb25cc4a-39e4ed6ee389-1000--iniesta-named-best-player-of-the-tournament/
  records six EURO 2012 matches, no goals and one assist, and explains the
  technical team's assessment of his incisive running with and without the ball.
- UEFA, 2019-08-29, *Virgil van Dijk wins UEFA Men's Player of the Year award*:
  https://www.uefa.com/uefachampionsleague/news/0254-0e99dfdb0a8a-83156f467259-1000--virgil-van-dijk-wins-uefa-men-s-player-of-the-year-award/
  confirms league 38 appearances / 4 goals / 2 assists and UCL 12 / 2 / 2,
  Champions League final man of the match, and **Premier League runner-up**.
  A league-title prerequisite would exclude this defensive season incorrectly.
- FotMob profiles: https://www.fotmob.com/players/209405/virgil-van-dijk
  and https://www.fotmob.com/players/30955/andres-iniesta .
- Reproducible FotMob tables:
  `https://data.fotmob.com/stats/47/season/12776/{stat}.json` and
  `https://data.fotmob.com/stats/87/season/11742/{stat}.json`.
  Metric keys: `rating`, `mins_played`, `accurate_pass`, `accurate_long_balls`,
  `effective_clearance`, `total_tackle`, `interception`, `outfielder_block`,
  `won_contest`, `clean_sheet`, `_save_percentage`, `saves`, `goals_conceded`.

### Missing / failed retrievals

- Team-filtered deep-stat requests failed for all 11 requested metrics in each
  of the two historical leagues. The same supported league-wide tables worked
  without `teamId`; player rows were selected by FotMob ID, not row position.
- Historical aerial-duel and times-dribbled-past tables are not in the
  retrieved 2018-19 league menu. Those numbers remain unverified here.
- Iniesta's 2011-12 FotMob deep stats are explicitly unavailable.
- Google AI Mode was used for research leads, not as numerical ground truth.
  Its unsourced counts were not imported into calibration targets.

## Acceptance and implementation

The acceptance test is a route into the ballot through actual role work, not a
mandatory number of defenders or keepers, a named historical winner, or the
user's proposed top-30 order. Retained match events must reconcile with the
season totals and every printed assessment component. Existing archived ballots
must not be silently rescored by the browser.

- `src/award_evidence.rs` owns observed action counters, role scoring and
  European knockout evidence. `MatchStats::evidence` records those events at
  their existing resolutions without an additional random draw. `apply_match`
  aggregates separate club and international records; annual resets clear
  them. The same `ballon_breakdown` feeds the batch and web awards.
- Midfield evidence includes successful phase-progressing passes/carries,
  contested passing, retention, recoveries and supplied shot xG. Progression
  credit depends on observed contested-pass/take-on efficiency. No assists are
  invented when a team-mate misses.
- Defence includes interventions, blocks, observed take-on challenges and
  times beaten/fouls, set-piece aerial success and distribution. There is no
  league-title prerequisite. Absence of challenges earns no perfect-duel bonus.
- Keepers have actual on-target workload, conceded goals, save success and a
  conditional reference-keeper threat estimate. Prevention is that estimate
  minus conceded goals and may be negative. Busy but inefficient keeping does
  not earn a quality bonus. Clean-sheet credit requires at least 60 minutes.
- European impact is recorded by actual round: play-off/R16 1, QF 1.5, SF 2,
  final 3, with opponent quality bounded to 0.65-1.20. The existing all-UCL goal
  component no longer retroactively makes league-phase goals knockout goals.
  Decisive-goal and assist evidence requires a complete goal ticker and a
  settling second leg or single-leg final. Level aggregates and first legs do
  not manufacture a winning-goal claim. Name/ID changes do not change credit.
- `web/editorial.js` aggregates versioned extended report fields and declines
  full-season claims when any report lacks them. Its GK/DEF/MID profiles and
  the existing `web/app.js::awardScorecard` distinguish workload, efficiency,
  shared clean sheets, source limitations and the full printed calculation.

### Metric limitations

These are **simulation measurements**, not newly retrieved FotMob statistics.
Phase progression has no measured metre threshold. Contested passing is a
resolved opposition contest, not optical pressure tracking. Aerial contests and
clearances cover set-piece deliveries, not all open-play duels; clearances are
a subset of defending aerial wins and the formula discloses the overlap.
Keeper threat conditions on the model's shot/target process against a reference
keeper. There is no recorded placement, so it is **not xGOT or Opta/FotMob
post-shot xG**. Defensive errors, open-play aerials and progressive distances
remain unavailable. Old reports do not acquire fabricated values.

## Measured first iteration: rejected

The first release run completed seeds 17/42/91 for 2026 and 2027. All 194 regular
Rust tests passed, and the six full-season runs reconciled every retained
top-30/Best XI role counter, UCL appearance/minute/KO G/A total, component sum,
league table and instrumented career ledger. Accounting correctness did **not**
make the award distribution acceptable:

| Mean places per top 30 | First iteration |
| --- | ---: |
| GK | 0.000 |
| DEF | 0.833 |
| MID | 24.833 |
| FWD | 4.333 |

That version over-rewarded routine midfield phase volume and still left keeper
quality too weak. It is rejected, not presented as a successful final result.
Evidence is retained in `%LOCALAPPDATA%\Temp\opencode\fm-validation\role-awards-after-3seeds-2years.json`
and `role-awards-after.log`. The revision adds efficiency gates to progression
and contested passing, strengthens observed defensive-contest discrimination,
and puts meaningful weight on sustained keeper save quality and prevention.
A new regression rejects ordinary midfield volume as an automatic elite year.

### Reproducible checks

```powershell
cargo test --release --no-run --target-dir "$env:LOCALAPPDATA\Temp\opencode\fm-cli-target-role-awards"
$tests = (Get-ChildItem "$env:LOCALAPPDATA\Temp\opencode\fm-cli-target-role-awards\release\deps\fm-*.exe" | Select-Object -First 1).FullName
& $tests --quiet
$env:FM_ADITY_PRODIGY = '0'
$env:FM_VALIDATION_SEEDS = '17,42,91'
$env:FM_VALIDATION_YEARS = '2'
$env:FM_VALIDATION_OUTPUT = "$env:LOCALAPPDATA\Temp\opencode\fm-validation\role-awards-revised.json"
& $tests 'season::web_api::validation_tests::complete_world_records_and_award_contenders' --exact --ignored --nocapture
python scripts/role-awards-audit.py --before "$env:LOCALAPPDATA\Temp\opencode\fm-validation\role-awards-before-3seeds-2years.json" --after $env:FM_VALIDATION_OUTPUT --output "$env:LOCALAPPDATA\Temp\opencode\fm-validation\role-awards-revised-comparison.json"
python scripts/test-role-awards-audit.py
node --test scripts/test-awards-ui.cjs scripts/test-editorial.cjs scripts/test-player-status.cjs scripts/test-calibration-ui.cjs
cargo fmt -- --check
```

The role-only revision completed ten normal seasons (17/42/91 plus independent
31337/8675309 holdouts, two years each) and four prodigy seasons (17/42, two
years each). Normal-mode mean top-30 positions were GK 1.2, DEF 4.2, MID 15.6,
FWD 9.0. Forward and midfield winners both occurred. Examples of low-scoring
nominees include Willian Pacho with no goals or assists, Jonathan Tah with one
of each, and keepers with no attacking output. This proves an observed route
into the ballot, not that a specific positional mix is a target or that every
winner matches a real journalist vote. The first rejected iteration is retained.

The subsequent draw repair changes RNG consumption and European opponents, so
that earlier sample is **not** the final-build validation. The final build
`014060d394e540fa` completed all fourteen world-seasons in
`role-awards-final*.json`: six main (17/42/91), four independent holdout
(31337/8675309), and four opt-in prodigy (17/42), two years per seed. Both award
calculations and full-season ledgers are checked, rather than accepting a run
merely because it finished. No existing preview was advanced; isolated 8126
remains seed 17, week zero, with no matches played.

| Mean top-30 places | Before, paired six | Final main, paired six | Final holdout, four | Final normal combined, ten |
| --- | ---: | ---: | ---: | ---: |
| GK | 0.000 | 1.000 | 1.500 | 1.200 |
| DEF | 1.000 | 4.000 | 4.000 | 4.000 |
| MID | 9.333 | 16.500 | 16.750 | 16.600 |
| FWD | 19.667 | 8.500 | 7.750 | 8.200 |

These are descriptive results, not quotas. The coarse MID group also contains
some wide attackers. No role is assigned a mandatory shortlist place. The
midfield share is still high and merits wider validation; a top-30 claim is not
a claim that the distribution reproduces real voting. All ten normal winners
were forwards or midfielders. No normal-sample midfielder had at most five
goals **and** five assists: the pure technical, no-scoring mechanism is covered
by the efficiency/cameo regression, not demonstrated as an observed nominee in
this final normal sample. It must not be presented as an observed Iniesta replay.

Two observed, non-scoring examples distinguish the mechanism from simple volume:

- Seed 42/2027: Mile Svilar, rank six, no goals/assists. His club record is
  3,420 minutes, 82 saves from 104 shots on target, 22 conceded against model
  threat 31.639, and 21 clean sheets. The two main quality components are
  278.667 save reliability and 192.780 prevention; the printed formulas expose
  both, with 67.200 shared clean-sheet credit separate. Workload is modest, not
  the most saves in the sample. Model threat is not measured post-shot xG.
- Seed 17/2027: Kim Min Jae, rank 22, no goals/assists. Club: 2,798 minutes,
  59 ball wins, 21 blocks and 86/144 set-piece aerials won; international:
  1,500 minutes, 66 ball wins, 16 blocks and 69/99 set-piece aerials. Role
  components and shared clean sheets, rather than invented attacking output,
  support the case. The regression explicitly rejects no-challenge perfection,
  repeatedly beaten defenders and fouls as substitutes for won contests.

Seed 42/2027 also supplies a decisive-final example: Marcos Llorente ranks
second after a recorded final-winning goal. The journalist decisive-night
component is 84, with actual knockout impact and participation-scaled team
honours shown separately. This is a general event-based calculation, not an
instruction to elect that player or every UCL winner.

Reconciled detailed summaries are retained in
`data/audits/role-awards-final-summary.json`, with full temporary input paths.
`scripts/role-awards-audit.py` accepts separate `--holdout` and `--prodigy`
groups and rejects duplicate normal seed/year pairs. Prodigy runs are never
pooled into normal-mode calibration.

Reproduce the final groups with the release test executable from the preceding
build command (the exports overwrite only these audit files, not a web world):

```powershell
$dir = "$env:LOCALAPPDATA\Temp\opencode\fm-validation"
foreach ($run in @(
  @{name='final'; seeds='17,42,91'; prodigy='0'},
  @{name='final-holdout'; seeds='31337,8675309'; prodigy='0'},
  @{name='final-prodigy'; seeds='17,42'; prodigy='1'}
)) {
  $env:FM_ADITY_PRODIGY = $run.prodigy
  $env:FM_VALIDATION_SEEDS = $run.seeds
  $env:FM_VALIDATION_YEARS = '2'
  $env:FM_VALIDATION_OUTPUT = "$dir\role-awards-$($run.name).json"
  & $tests 'season::web_api::validation_tests::complete_world_records_and_award_contenders' --exact --ignored --nocapture
  if ($LASTEXITCODE -ne 0) { throw "Validation failed: $($run.name)" }
}
$env:FM_ADITY_PRODIGY = '0'
$env:FM_WC_AWARD_OUTPUT = "$dir\role-awards-final-world-cup-replay.json"
& $tests 'season::web_api::validation_tests::world_cup_award_records_reconcile_with_seeded_tournament' --exact --ignored --nocapture
python scripts/role-awards-audit.py --before "$dir\role-awards-before-3seeds-2years.json" --after "$dir\role-awards-final.json" --holdout "$dir\role-awards-final-holdout.json" --prodigy "$dir\role-awards-final-prodigy.json" --output data/audits/role-awards-final-summary.json
python scripts/finishing-audit.py "$dir\role-awards-final.json" "$dir\role-awards-final-holdout.json" --output data/audits/role-awards-final-finishing.json
python scripts/finishing-audit.py "$dir\role-awards-final-prodigy.json" --output data/audits/role-awards-final-prodigy-finishing.json
python scripts/transfer-policy-audit.py "$dir\role-awards-final.json" "$dir\role-awards-final-holdout.json" --output data/audits/role-awards-final-transfers.json
python scripts/test-role-awards-audit.py
python scripts/test-transfer-policy-audit.py
```

## Final league scoring and elite finishing cross-check

Normal sample: 70,319 retained match ledgers across ten complete worlds,
including 17,520 Big Five fixtures. Prodigy: 28,120 ledgers across four worlds.
Sources remain the saved 2025/26 FotMob tables; no benchmark file was hand-edited.
Rates below use exact table goals/fixtures, not rounded team-rate means.

| League | Final goals/match | Saved reference | Relative difference | Final goals/team-season |
| --- | ---: | ---: | ---: | ---: |
| Premier League | 2.695 | 2.750 | -1.99% | 51.21 |
| LaLiga | 2.658 | 2.695 | -1.38% | 50.50 |
| Serie A | 2.452 | 2.426 | +1.04% | 46.58 |
| Bundesliga | 3.352 | 3.235 | +3.61% | 56.98 |
| Ligue 1 | 2.795 | 2.820 | -0.88% | 47.52 |

All five are close individually; the Bundesliga remains the largest positive
drift. This is not evidence that every secondary metric is calibrated. The
audit also retains league xG, shots, shots on target, corners and fouls for
separate comparison rather than inferring them from goals.

`scripts/finishing-audit.py` selects its instrumented cohort from season-start
attributes (FWD, shooting >=88, composure >=80), **not** from who scored most.
Its normal sample contains thirty player-seasons, 867 goals / 749.732 xG =
**1.1564 goals/xG**; main 1.1645, holdout 1.1440. This is close to, but slightly
above, the requested 1.10-1.15 range. Individual pooled league ratios are
Mbappe 1.1668, Haaland 1.1955 and Kane 1.1225. Individual season ratios range
0.9257-1.5049. No season or named player is forced into the target range.

The separate prodigy cohort gives 448 / 399.792 = **1.1206**, sixteen
player-seasons. Aditya's four prodigy league seasons give 118 / 94.333 = 1.2509,
110 appearances, 8,880 minutes, 616 shots and 23 assists. His full-team-season
goal denominators imply 39.3%-56.0% shares; these are not on-pitch-only shares.
The profile remains the requested opt-in 99 experiment, not a normal-mode
calibration anchor. Audit files retain availability/minutes, observed club and
league IDs, individual goal shares and every season rather than only averages.

Files: `data/audits/role-awards-final-finishing.json` and
`data/audits/role-awards-final-prodigy-finishing.json`.

## World Cup replay and remaining transfer limits

The final-build `world_cup_award_records_reconcile_with_seeded_tournament`
replay passed for seed 1795632288204. Every retained tournament scorer and
all thirty published ballots reconcile. The new draw consumes RNG, so this
does **not** reproduce the original match-identical Sinayoko season: the final
fresh replay has two eight-goal leaders, Dembele and Griezmann, and no Sinayoko
in its retained World Cup scorer list. The earlier match-identical 13th-place
result remains a test of the earlier frozen tournament, not a promised rank on
every subsequent build. No named-player guarantee was added.

Transfer accounting passes for all ten final normal windows across 655 club
books each, including nominal fees, agent fees and signing bonuses. The Big
Five receive a mean 4.270 non-return arrivals per club per simulated summer.
The saved snapshot has 4.615 returned incoming rows per covered club, but is
not proven exhaustive and includes a different annual window. Known source
spend is a lower bound, so it cannot responsibly set a fee/spend scaling factor.
The simulation's mean known Big Five incoming spend is EUR10,387m in comparable
2026 money per window, versus EUR2,533.7m in the incomplete returned source.
**Transfer economics are not declared calibrated by this comparison.**

The supplied old-world ledger confirms Yamal to Lombardia FC (2027), Bellingham
to Arsenal (2027), Kane to Man Utd (2027) and Doku to Real Sociedad (2027), and
subsequent 2028 moves for Yamal, Kane and Doku. It records fee, buyer, seller,
agent/signing costs and generic reasons. It does not retain their full
transaction-time happiness, requested minutes or every rejected offer, so those
particular decisions cannot be reconstructed as verified rational choices.
There is no Antony transaction in the retained ledger; CSV membership at Betis
is initial database state, not proof of an unrecorded simulated purchase.
These findings do not justify identity-specific transfer bans. The general
destination, willingness, wage, budget and clause regressions remain in place.
`data/audits/role-awards-final-transfers.json` retains the ten-window comparison;
six dedicated transfer-audit tests protect unknown fees, return exclusion,
source deduplication and the distinction between nominal books and constant money.

## Browser and automated QA

Final regular Rust suite: **200 passed, five ignored**; the full-season and
World Cup ignored checks above were then run explicitly. Frontend: **60 Node
tests**, plus JavaScript syntax checks. Python audit suite: **41 tests** after
adding grouped-export and transfer-accounting checks. `cargo fmt -- --check`
is clean. No debug instrumentation or named-player ranking boosts were added.

Read-only browser checks:

- Awards (old supplied 2027 archive): thirty nominee cards, eleven Best XI
  reviews, all 7,004 retained reports loaded, no numeric point totals in prose,
  and no undefined/NaN values or 390px page overflow. Existing ballot totals
  were not rewritten. The new scorecard's role limitations have renderer tests.
- Transfers: the old ledger renders 8,296 transactions with filters, including
  an explicit 250-row display cap, and labels live inside-track signals as
  simulation state rather than reporting or confirmed deals.
- Newspaper: week 40 selects ten stories from 859 candidates; two are outside
  Europe. A story opens an accessible reader with the linked match ledger.
  The outside-Europe filter reduces to seven selected stories from 27 candidates
  and removes Premier League from the linked competition options. Changing
  filters or opening an article does not advance the world.
- New isolated 8126: build `014060d394e540fa`, seed 17, week zero; a 36-club UCL
  field and explicit qualification/draw/tiebreak limitations render correctly.
  No Play/advance endpoint was used on existing previews.

## Association-protected draw and honest tiebreaks

`cargo test --quiet ucl_draw_protects_associations_and_balances_venues` first
failed on Barcelona versus Villarreal, directly reproducing the reported
same-association symptom. The initial 2026 model field contained sixteen
English clubs and only one French club: even a better pairing algorithm could
not give the English clubs eight opponents under the two-per-association cap.
The old builder also excluded the imported outsider group entirely.

The replacement has two explicit layers:

- **Model qualification, not UEFA's full access list:** top four completed-table
  finishers from each full Big Five league, the imported outsider group, then
  highest-reputation champions from the smaller UEFA leagues until 36 places
  are filled. Fifth/sixth Big Five finishers are fallback candidates only if
  champion candidates are insufficient. At initialization, reputation seeds
  the domestic order because no preceding simulated season exists. Rollover
  passes the completed tables before their match counters are reset.
- **Protected fixtures:** `src/european_draw.rs::league_phase` uses bounded
  seeded matching and fails closed if no legal draw is found. Every club has
  eight distinct opponents, none from its association, at most two from each
  other association, and plays once per matchday. Closed-walk edge orientation
  gives exactly four home/four away instead of assuming alternating rounds
  guarantees venue balance. Thirty-two seeded property cases and the actual
  web-world regression pass, including a deliberately impossible field that
  must return no draw rather than relax the rule.

The qualification regression also caught an implementation error before any
new full-season export was accepted: granting four slots to every six-club mini
league overflowed the field and could omit Big Five finishers. Smaller leagues
now supply champion candidates instead; reversed completed-table tests prove
that reputation cannot displace a qualified top-four finisher.

Primary rule verification, retrieved 2026-11-28:
https://www.uefa.com/uefachampionsleague/news/02a8-215821715a96-9a3b43fad585-1000--uefa-champions-league-league-phase-draw/
(published 27 August 2026; 2026/27 competition, Articles 16/17). The rules also
specify coefficient pots, two opponents from each pot with one home/one away,
venue-sequence conditions and a three-season repeated-home-fixture restriction.
Those additional constraints and the full access-list/qualifier system remain
**unimplemented**. API and dashboard disclose these limitations; this repair is
not labelled a complete UEFA-format implementation.

The existing knockout engine still picks a level-tie winner by a strength-weighted
draw. It does not simulate extra time or penalty kicks. New API archives expose
`resolution: model_tiebreak`, `shootout: null` and an explicit note. The bracket
and linked season stories show that note. Old archives without metadata say
that the method/score cannot be verified, rather than asserting penalties or
away goals. Read-only browser QA of the supplied 2027 bracket found all five
corrected notices, no "on penalties" claim, and no horizontal overflow at
desktop or 390px width. No old world, result or advancing club was changed.

## Supplied 2027 season: evidence audit, not a prescribed ballot

Read-only source: 7,004 retained reports from the 8124 world, including 189 UCL
fixtures. All 30 published nominee appearance/goal/assist totals reconcile with
those reports. `role-awards-user-case-audit.json` retains SHA-256 hashes of the
input archive/report files, per-nominee competition totals and match/event IDs.

- Gyökeres: seven UCL KO goals; final event at 59 minutes, assisted by Eze.
  Eze has two KO goals and two KO assists. Diomande has ten UCL goals, eight
  in the knockouts. These observations support testing round/decisive-event
  credit. They do not establish a uniquely correct subjective final ranking.
- Guirassy's 17 UCL goals are retained; five came in the knockouts. Haaland's
  16 include nine KO goals; Cherki's 12 UCL assists include eight in knockouts.
  The audit does not turn every European goal into a semi-final contribution.
- Forty league-phase fixtures paired clubs from the same domestic league.
  They came from the old strongest-club field and circle draw. The protected
  draw above applies only to new draws; the old archive is left intact.
- Five KO ties have level aggregates and a recorded advancing club but no
  kick ledger. `TieResult` retains only legs/winner; `play_tie` chooses the
  level-tie winner probabilistically. It does **not** simulate and then lose a
  per-kick shootout score in a newspaper parser. An honest missing-score notice
  cannot recover unrecorded kicks. A proper extra-time/shootout engine remains
  separate work; away goals must not be invented as the resolution.
- Yan Diomande is present in the imported CSV (source ID 78012), not created as
  a newgen by these award changes. Chukwuemeka's CSV row already has Austria
  (source ID 259356); this is not evidence of an engine allegiance switch.
  Borussia Dortmund's official **5 October 2026** international report also
  lists him with Austria, so the England-youth observation is not proof of a
  current nationality bug. Primary source:
  https://www.bvb.de/de/de/aktuelles/news/news.html/2026/10/5/BVB-Quartett-bei-Laenderspielen-im-Einsatz-Kein-Sieger-im-Borussen-Duell.html .
  The ÖFB Ghana/debut and squad pages returned HTTP 403 during direct retrieval;
  their dates/tallies have not been imported from the AI-search lead.
- Not every unfamiliar name is a real source player. For example, the
  role-only seed-42/2027 keeper nominee Youssef Bouzid is CSV ID 9900845 with
  `edition=simregen`, originally at Al Talaba. His archived season is with
  Newcastle, with 108 saves from 145 club shots faced, 37 conceded against
  model threat 48.251, plus separate international evidence. These are
  simulated performances, not claims about a real footballer or newly sourced
  FotMob data. The audit does not suppress or boost a player for being a regen;
  identity provenance and match performance are distinct questions. A source
  CSV presence alone must not be taken as proof that a player is real.
- Unusual club moves, high individual outliers and cross-confederation fixtures
  are audit leads, not automatically illegal fixtures or identity glitches.
  No named player's career is locked to the proposed narrative.

The preserved old reports lack the new role events and match-time opponent
strengths. This case therefore is not advertised as a full exact v3 rescore;
missing event values have not been backfilled or treated as sourced facts.
