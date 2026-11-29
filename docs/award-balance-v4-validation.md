# Award budget and history follow-up - November 29, 2026

This is a measured checkpoint, **not full calibration acceptance**. The keeper
double reward, World Cup decisive-event regression and player-history loading
path have fixes and regression evidence. Finishing, extreme scorer seasons,
assist concentration and shortlist balance still have open findings. No named
player/team boost, positional shortlist quota, scorer ceiling or global point
normalization was introduced in this follow-up.

## Source and metric scope

Ground truth remains the saved 2025/26 FotMob corpus:
`data/benchmarks/fotmob-2025-26-targets.json`, its referenced `league-*.json`
files, and `data/benchmarks/ucl-2025-26-reference.json`. The league summaries
retain provider route, source filename, retrieval date, competition, season,
coverage/errors and final standings. Failed/missing statistics are not filled
with invented values. This pass did not replace that corpus with a new scrape
or an AI-search summary, and makes no new external factual claim from memory.

Scope is especially important for the reported high-scoring cases:

- The retained Bundesliga source records Bayern's **122 league goals** and
  Kane's **36 league goals**. A simulated 130-goal team season is an outlier to
  assess against that distribution, not by itself proof that all leagues need
  twenty percent fewer chances.
- In the new **normal seed 17 / 2026** ledger, Kane has 34 league goals in
  32 appearances / 2,650 minutes / 238 shots / 32.5478 xG, 16 UCL goals and
  16 international goals: **66 club-plus-country goals**, not 66 league goals.
  Seven World Cup goals are included in the international sixteen; adding
  them again would double-count the same matches.
- The normal instrumented elite sample is selected from season-start FWD
  attributes (shooting >=88, composure >=80), not from whoever finishes at the
  top of the scoring chart. It contains thirty player-seasons, not every
  attacker. Finishing ratios use pooled goals divided by pooled xG.

## Corrected mechanisms

### One shot-stopping award budget

The old retained keeper example (3,420 minutes, 107 saves from 135 shots faced,
28 conceded, 44.53693 conditional model goal threat) earned **506.6667** from
prevention plus save reliability. Both rewarded the same saved shots.

The two visible factors now share at most **120 club points** for a full
season, and a separate exposure-scaled international budget. Quality is
`tanh(((model threat - conceded) / shots faced) / 0.10)`. Prevention uses 85
points times quality and exposure. Reliability uses 35 points times positive
quality, exposure and `sqrt(min(shots faced/100, 1))`. Raw save rate is
descriptive, not a second quality award. Workload only affects confidence;
the same per-shot quality cannot manufacture an unbounded score with volume.
Poor model-adjusted stopping can still contribute negatively.

This is explicitly a **conditional simulation estimate, not measured
FotMob/Opta post-shot xG**. Exposure is `min(minutes/2700, 1)`. The keeper
regression was observed failing before the correction; the workload/quality
test checks that workload and save percentage alone do not establish quality.

The export auditor now verifies this v4 budget in addition to factor-sum
reconciliation. Its own regression went red on a fully reconciled 506-point
fixture before the budget check was added. Historical v3 exports remain
readable for before/after comparisons.

### Verified decisive World Cup events

World Cup semi-final and final assessment now uses the shared
`award_evidence::settling_goal` definition: the winner's goal exceeding the
loser's final total. It requires a complete scoring ticker and does not turn a
draw or shootout kick into a winning match goal. The actual scorer receives
the decisive-event weight; the recorded assist receives 0.65 of that weight.
Round values are 60 for a semi-final and 110 for a final, plus 14 for a goal
at/after minute 80, multiplied by the opponent factor. The visible journalist
factor also retains the existing spotlight evidence, capped at 180 overall.

The regression originally gave a winning final hat-trick only 36 spotlight
points. It now checks substantive scorer and actual winning-goal creator
credit, less credit from an incomplete ticker, and no final-style journalist
credit for a group match. Names and years do not select these bonuses.
Archive model label: `role-and-decisive-evidence-v4`.

## Completed cohort

Run the isolated test executables directly, in scratch directories with a
`data` junction to the repository, not in an existing live server:

```powershell
$env:FM_ADITY_PRODIGY = '0'
$env:FM_VALIDATION_SEEDS = '17,42,91' # independent holdout: 31337,8675309
$env:FM_VALIDATION_YEARS = '2'
$env:FM_VALIDATION_OUTPUT = '<scratch>\complete-seasons.json'
Remove-Item Env:FM_UCL_DRAW_DIAGNOSTIC -ErrorAction SilentlyContinue
& '<isolated target>\release\deps\fm-644f4fdff406ea4a.exe' `
  season::web_api::validation_tests::complete_world_records_and_award_contenders `
  --exact --ignored --nocapture
```

Normal main: three seeds x two seasons. Independent normal holdout: two seeds
x two seasons. Separate prodigy check: seed 17 x two seasons with
`FM_ADITY_PRODIGY=1`; never pool it into the normal results. All three runs
exited zero, covering **117,784 match ledgers** (98,155 normal). Audits:

- `data/audits/awards-v4-validation.json`: 300 normal top-30 rows and 110 Best XI
  rows, plus 60/22 separate prodigy rows. Every factor total reconciles within
  0.002; observed maximum error is below 0.00014.
- `data/audits/awards-v4-finishing.json`: league-only elite and per-league
  records, including shots, minutes, availability and team-goal-share scope.
- `data/audits/awards-v4-ucl.json`: UCL match/scorer tails and real extra-time /
  shootout counts. All 1,890 normal UCL fixtures have zero same-association
  league-phase pairings; the audit also checks retained draw constraints.

Normal goals per match, compared separately with each saved final table:

| Competition | Simulation | Saved target | Difference |
| --- | ---: | ---: | ---: |
| Premier League | 2.7400 | 2.7500 | -0.36% |
| LaLiga | 2.7279 | 2.6947 | +1.23% |
| Serie A | 2.4397 | 2.4263 | +0.55% |
| Bundesliga | 3.3536 | 3.2353 | +3.66% |
| Ligue 1 | 2.8052 | 2.8203 | -0.53% |

The elite sample scores **833 / 708.3032 = 1.17605 goals/xG**, above the
requested 1.10-1.15 average band. The prior accepted range is not proof that
this changed role/rating population also passes. Individual records are not
clipped to the target and no per-player correction has been applied.

Normal UCL scoring is 3.4233 goals/match, compared with the saved 3.4656.
The average leading scorer has 16.4 goals, with **12-23** observed; that high
tail remains material despite the acceptable competition mean. The separate
two-season prodigy check has 18-28, not a normal-population result. Real UCL
extra time/shootouts occur in 30/16 normal fixtures and 8/5 prodigy fixtures.

Normal top-30 composition averages GK **0.0**, DEF **3.0**, MID **17.4**,
FWD **9.6**. Removing the keeper exploit does not validate balanced recognition
of non-scoring excellence: no keeper reaches this normal top 30 and midfield
representation remains high. The Best XI is position-constrained as disclosed;
the Ballon shortlist is not. Do not fix this finding by imposing quotas.

The normal top-30 mean is 560.769 model points. For the six matched main
seed/year cohorts, mean-point changes against the previous completion build
range from -14.17% to +2.84%. These are **different simulated outcomes**, not
fixed-player rescoring. They neither establish nor resolve a universal claimed
40% inflation. The auditor retains per-factor means so duplicate evidence and
changed competition opportunity can be investigated without a blanket damper.
These points are not real journalist vote totals or a sourced target scale.

## Rejected uniform shot cut

The requested **0.80 final-third shot-generation multiplier** was tested only
in a scratch source copy. Same normal seeds 17/42/91, first full season, with
all other implementation choices retained. It was **not applied to the
repository's match engine**.

| Competition | Unchanged baseline | 0.80 candidate | Candidate vs target |
| --- | ---: | ---: | ---: |
| Premier League | 2.7570 | 2.1947 | -20.19% |
| LaLiga | 2.7772 | 2.2158 | -17.77% |
| Serie A | 2.4535 | 1.8982 | -21.76% |
| Bundesliga | 3.3682 | 2.7560 | -14.81% |
| Ligue 1 | 2.8224 | 2.2919 | -18.73% |

The nine-player-season elite ratio happens to move from 1.2324 to 1.1004,
but that does not rescue the damaged league rates. Changing RNG consumption
also changes the realized chances and fixtures; this is not evidence that
uniformly thinning shots fixes finishing skill. Evidence is retained in
`shot-damper-080-finishing.json` and `shot-damper-080-comparison.json`.

## Original reported-seed replay

The separate normal-mode replay of seed **1795937544038** completed in 114.42s
and is audited in `data/audits/awards-v4-user-case.json`. Its top three remain
Olise **793.1892**, Dembele **770.4607**, Kane **764.2444**. This is evidence
that the v4 keeper/final-event changes alone do **not** resolve the user's
shortlist concern; it is not relabelled as a successful ranking fix.

The replay has Kane's 70 goals split **43 league + 17 UCL + 10 international**,
with five of the ten international goals in the World Cup. Bayern's league
table is 119-33. The recorded World Cup final is France 0-2 Spain, with no
Mbappe final goal in that replay. It cannot verify a claim about a different
save's final hat-trick. The actual double-brace semi-final/final scorer in this
replay, Ferran Torres, now receives the evidenced decisive-event factor and
moves from outside the previous top five to fourth; no name-specific rule
was added. The independent synthetic final-hat-trick regression is distinct
from this replay, and neither is used to prescribe an overall winner.

## UI and preview verification

`docs/player-match-history-validation.md` records the replacement of full-world
history scans with native ten-row pagination, a lazy append-only appearance
index, a 128-view session LRU cache and stable snapshot cursors. The browser
checks used **a new disposable world on 8130**, never an existing saved world:

- Ten rows initially, then twenty/thirty; exactly one bounded API page per
  expansion and no world-report scan. Collapse/reopen and in-app profile
  navigation preserve pages and scroll position.
- Scroll panel height stays fixed, filters query the whole retained history,
  390px/320px widths have no page overflow, and Refresh latest after a QA-only
  simulation advance replaces the old snapshot with ten current rows.
- Local observed cold profile plus expansion: 1.98 seconds. Load-more actions:
  129.7ms and 166.4ms. These are local measurements, not a benchmark against a
  timed old implementation or guarantees on another computer.
- The same preview completed 2026 for read-only awards, transfers and newspaper
  inspection. Thirty distinct season stories, eleven XI stories and every
  archived factor sum passed. The award prose contains no numeric point totals.
  All 9,839 retained reports were read. Transfer accounting/disclaimers and
  week-30 newspaper selection (four stories from sixteen candidates), reader,
  and 390px/320px newspaper containment passed with no page errors.

Browser evidence is under
`%LOCALAPPDATA%\Temp\opencode\fm-balance\history-preview\`:
`browser-history-qa.json`, `browser-editorial-qa.json` and screenshots. The
preview binary SHA-256 is
`19F2C42A385CAF26B81AFE3E120DA60A3DD3296B7C04C251CA96010CBC7DB6D0`,
engine build `c80913af95c17c66`. The preview was advanced only for these QA
checks and is now 2027 week zero. Existing previews were not restarted or
advanced by this work. Earlier preview state in historical docs may have
changed independently; it is not asserted as current.

## Remaining work

- Diagnose the high individual scorer/assist tails using bulk match ledgers,
  opportunities, finishing, penalties, availability and team shares. Do not
  infer a global chance defect from one league, player or seed.
- Improve non-scoring shortlist competitiveness without restoring the keeper
  double reward or prescribing who wins. Continue independent holdout and
  multi-season validation after any causal change.
- The original reported seed replay is a regression probe, not part of the
  independent acceptance cohort; its unchanged top three remain an open
  investigation rather than a claim that the user saw the wrong save.
- Transfer-policy realism, long-run development/newgen tails and finite-source
  coverage limitations remain separate from the successful ledger/UI checks.

No remote push or deployment was performed. No existing save was silently
upgraded or rescored by the browser.
