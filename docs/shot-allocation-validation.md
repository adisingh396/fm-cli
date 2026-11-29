# Shot allocation investigation - November 29, 2026

Status: diagnostic baseline and candidate season cohorts complete. The
shot-allocation candidate improves scoring but does not solve award crowding.
The existing preview is not an updated or calibrated release.

## Completed baseline

The frozen diagnostic executable is
`%LOCALAPPDATA%/Temp/opencode/fm-balance/execution-baseline-engine/fm-tests.exe`,
SHA-256 `B8DC6B880F393B0ECE4A92EA998FB8A71644E7F43E31197FD42C860C5CCE5DCD`.
It records the conditional scoring probability at each actual shot resolution,
without consuming randomness or changing the shot outcome. Open play,
penalties, delivered set pieces and direct free kicks are recorded separately.
Shootout kicks are excluded. A match-level test reconciles attempts, goals and
xG to the player ledger for every shot path, including extra time.

The main seeds 17/42/91 and holdouts 31337/8675309 each completed two seasons.
The separate prodigy run completed seed 17 over two seasons. Each run exited
successfully. The runs are isolated from the dashboard and existing saves.
Their manifests retain the binary hash and report hash.

`data/audits/execution-baseline-normal.json` pools thirty eligible
player-seasons, selected by season-start position/attributes, not by goals:

| Metric | Normal cohort | Separate prodigy cohort |
| --- | ---: | ---: |
| Shots | 4,891 | 1,327 |
| Recorded goals | 833 | 262 |
| xG | 708.303156 | 204.171393 |
| Sum of actual conditional goal probabilities | 792.808455 | 231.491941 |
| Expected execution / xG | 1.119307 | 1.133812 |
| Realized goals / xG | 1.176050 | 1.283236 |
| Goals minus conditional expectation | +40.191545 | +30.508059 |

The normal expected execution ratio is inside the requested 1.10-1.15 band.
The realized normal ratio is not. This distinction does not establish that
all individual finishing profiles, scorer tails or award rankings are correct.
The diagnostic cannot justify tuning the same seeds' conversion until their
realized outcomes hit a desired number. Its standardized residual is only a
descriptive scale: match state adapts, so it is not an exact fixed-binomial
significance test.

The prior normal report retains 6.475625 shots/90 for the instrumented Kane
sample (ten league player-seasons). The saved provider snapshot reports
4.5 shots/90, 2,382 minutes and 36 goals for the 2025/26 Bundesliga. The
provider's shot rate is rounded; it must not be converted into an asserted
exact shot count. Source: `data/benchmarks/league-bundesliga.json`, retrieved
November 25, 2026, player metrics `total_scoring_att`, `mins_played`, `goals`.
This is a calibration probe, not a named-player target or season mandate.

## Candidate causal mechanism

`matchsim::Rt::shoot_candidates` currently compounds finishing skill in the
selection weight with a power, an extra threshold-based star multiplier and
weaker defensive attention for the same star. The selected player's skill
then affects chance quality and conversion separately. There is also an
immediate goal-triggered hot-hand multiplier and a goal-count supply taper.
Neither goal-triggered allocation adjustment records a tactical change.

The candidate removes redundant selection amplification and goal-triggered
feeding/ceilings. Role, position, fatigue, shot workload and explicit marking
must still affect allocation; ability must still affect actual execution.
The candidate is not accepted unless complete seeded league/player ledgers
support it, including per-league scoring and the separate prodigy cohort.
No universal chance-volume damper or named-player restriction is proposed.

## Reproduction

```powershell
python scripts/test-execution-audit.py
python scripts/execution-audit.py `
  "$root/execution-baseline-normal/complete-seasons.json" `
  "$root/execution-baseline-holdout/complete-seasons.json" `
  --output data/audits/execution-baseline-normal.json
python scripts/execution-audit.py `
  "$root/execution-baseline-prodigy/complete-seasons.json" `
  --output data/audits/execution-baseline-prodigy.json
```

`$root` is `%LOCALAPPDATA%/Temp/opencode/fm-balance`. These commands only
read saved validation exports; they do not advance a server.

## Candidate 1: measured outcome

The allocation-only candidate executable has SHA-256
`11B1CA95C1F79969D620C64F760FC30EAEAA0A111CB94321C614FA3D5F615F03`.
Its main, holdout and prodigy runs all exited successfully. It changes no
award weights, league environment constants, player attributes or conversion
coefficients. The same five normal seeds and two seasons give ten paired
world-seasons and thirty eligible league player-seasons. The prodigy cohort
remains separate.

| Normal elite sample | Baseline | Allocation candidate |
| --- | ---: | ---: |
| Goals | 833 | 617 |
| xG | 708.303168 | 549.267698 |
| Shots | 4,891 | 3,744 |
| Shots/90 | 5.206268 | 4.063480 |
| Assists | 103 | 110 |
| Realized goals/xG | 1.176050 | 1.123314 |
| Expected execution/xG | 1.119307 | 1.120880 |

The execution coefficient has not been lowered to fit this result. The
conditional-probability diagnostic shows essentially unchanged expected
execution; the selection mechanism changes who receives attempts. The
instrumented Kane sample moves from 6.475625 to 4.856127 shots/90. The other
two sampled finishers also lose attempts, so this does not establish that
each individual profile is calibrated against his saved source season.

| League | Candidate goals/match | Saved target | Relative difference |
| --- | ---: | ---: | ---: |
| Premier League | 2.707368 | 2.750000 | -1.55% |
| La Liga | 2.677368 | 2.694737 | -0.64% |
| Serie A | 2.454474 | 2.426316 | +1.16% |
| Bundesliga | 3.308170 | 3.235294 | +2.25% |
| Ligue 1 | 2.780065 | 2.820261 | -1.43% |

The Bundesliga's ten season-leading scorers now have 22 / 32.5 / 35 goals
(minimum / median / maximum), versus 23 / 34.5 / 49 before. No maximum is
enforced by the engine. The candidate removes the pre-existing goal-count
taper instead of imposing another record ceiling. League-leading assist
maxima are 16, 15, 15, 16 and 17 in the table's league order.

The separate eight-player-season prodigy sample records 146/133.805110 =
1.091139 realized goals/xG and 1.136290 expected execution/xG. Its realized
ratio is below the requested band; it is not silently pooled into normal
worlds or adjusted to hit that band on these seeds.

### Award limitation

The descriptive mean maximum count from one club in the top ten rises from
4.3 to 5.3. The main six-season top-30 role mix changes from
GK/DEF/MID/FWD 0/4/15.333/10.667 to 0/5.5/15.833/8.667. These counts are
diagnostics, not quotas or a desired ranking. In particular, changing which
club supplies several nominees is not evidence that crowding is fixed.
The allocation candidate must not be presented as a complete award-balance
solution. `data/audits/allocation-candidate-role-awards.json` retains the
component and role-work checks separately from the scoring improvement.

### Regression evidence

Two focused allocation tests failed before the change. With equal role,
position and shot workload, a finishing ratio of 1.1875 produced selection
odds of 2.0057745. Changing only an earlier goal count also changed the next
selection weights. Both focused tests pass after the correction.

The frozen candidate's first complete unit run had 223 passes, one failure
and six ignored tests. The failing opponent-ladder test demanded strictly
decreasing xG per *surviving shot*: its 78/88-quality opponents yielded
0.105/0.109 xG per shot, despite total xG falling 26.991 to 19.683 over the
same exposure. That conditional statistic need not be monotone when better
defending also removes speculative attempts. The test now checks expected
threat per 90, retaining the stronger-opposition requirement; this test-only
correction does not alter the frozen candidate's season results. A fresh
complete suite is required before claiming it passes.

Artifacts: `allocation-candidate-normal-comparison.json`,
`allocation-candidate-normal-finishing.json`,
`allocation-candidate-normal-execution.json`,
`allocation-candidate-prodigy-finishing.json`, and
`allocation-candidate-prodigy-execution.json` under `data/audits/`.
