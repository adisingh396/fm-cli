# Unique-action midfield award evidence - November 29, 2026

This follow-up removes a demonstrated overlap in possession-role scoring.
It is not a global point reduction, a positional quota, a named-player fix or
a declaration that the whole simulation is calibrated. The preceding keeper,
World Cup and rejected-shot-cut evidence remains in
`docs/award-balance-v4-validation.md`.

## Reproduction and cause

Successful contested phase passes increment `passes_cmp`,
`pressure_passes_cmp` and `progression_passes` together in
`src/matchsim.rs` (the successful build-up, midfield-pass and final-third-pass
resolutions). A successful phase carry also increments `dribbles_cmp` and
`progression_carries`. The v4 midfield-role scorer then rewarded these as
independent progression, pressure-passing and retention achievements.

The minimized regression uses 350 successful contested phase passes from
500 attempts, 750/1,000 total passing and 2,700 minutes. Before the change,
`midfield_possession_actions_are_not_three_independent_achievements` failed:
**117.28409** possession points versus **64.8** supported by unique actions.
No player name, club reputation, goals, assists or honours enter that fixture.

The correction is localized to `award_evidence::role_components`:

- Progression retains its existing efficiency and exposure gates.
- Pressure-passing receives only credit exceeding what overlapping passes
  already earned from progression. The deduction uses allocated progression
  credit after the exposure cap, not an uncapped hypothetical value. Distinct
  pressure-only passes still count.
- Retention uses completed passes outside the union of contested/phase passes
  and successful take-ons outside the phase-carry set. Saturating subtraction
  prevents negative counts.
- Club and international records use the same allocation independently.
  Zero-minute records still earn nothing. Existing factor labels are retained;
  their printed derivations now disclose the overlap and incremental credit.

The old technical-midfielder unit asserted an arbitrary 230-point minimum
that depended on duplicated events. Rather than raising coefficients to keep
that score, the test now checks positive contributions from observed work.
A separate full `ballon_score` regression verifies that a strong recorded
creator with zero goals/assists and no trophies can outscore the comparison
forward's routine output at identical appearances, rating and reputation.
Removing the creator's role evidence removes that advantage. This is a
synthetic mechanism check, not an assertion that a particular player should
beat another in a real or simulated season.

The scorer does not alter shot generation, conversion, assist attribution or
match-rating formulas. Other correlated award factors, including legacy
build-up/creation and final-shot creation, are outside this narrow correction.
Archive model: `role-and-decisive-evidence-v5`.

## Tests and audit contracts

The complete Rust suite passes **221 tests**, with six long-run tests ignored
by default. The additional unit checks cover distinct pressure-only passes,
binding progression caps, cameo exposure, matching international allocation
and zero-minute records. The audit-script tests also reproduce a reconciled
but duplicated possession score before rejecting it independently.

`scripts/role-awards-audit.py` now reconstructs each v5 shortlisted/Best-XI
midfielder's three role factors from retained counters, independently of the
Rust implementation. Missing/invalid evidence fails closed. Keeper budget and
factor-total checks remain in force. Fingerprints compare all retained
league/player aggregate ledgers, excluding post-rollover age/retirement
metadata; they do not claim individual event-ticker identity. Missing ledger
evidence yields `null`, never an assumed match.

## Reported-seed regression probe

The one-season normal-mode replay of **1795937544038** completed successfully
in 141.78 seconds. `data/audits/awards-v5-user-case.json` compares it with v4:

- All retained league/player aggregate ledgers have identical fingerprints.
  The changed ballot is not explained by different goals, minutes, shots or
  fixtures being forced toward an expected winner.
- Olise's score changes from 793.1892 to 720.5538 and his rank from first to
  fourth. The leading three are now Dembele, Kane and Ferran Torres. This is an
  observation, not an acceptance target or a prescribed ranking.
- The top 30 changes from 16 midfielders / 2 defenders / 12 forwards to
  12 / 4 / 14. Neither version selects a goalkeeper in this probe.
- Mean top-30 points fall 3.87%, not a universal 40% normalization. Forward
  scores are unchanged in this first-year replay.

## Completed multi-seed, multi-season checks

All four isolated runs exited successfully. The main seeds are 17/42/91 and
the independent holdouts are 31337/8675309, each over 2026 and 2027. The
prodigy run is seed 17 over two seasons; the reported-seed probe above is a
separate one-season normal run, never pooled into either cohort.

| Cohort | World-seasons | Match ledgers | Test time (seconds) |
| --- | ---: | ---: | ---: |
| Main normal | 6 | 58,877 | 1,127.59 |
| Independent normal holdout | 4 | 39,278 | 836.07 |
| Separate prodigy | 2 | 19,629 | 376.83 |
| Reported-seed probe | 1 | 9,839 | 141.78 |

`data/audits/awards-v5-runs.json` records the manifests and report hashes.
`awards-v4-runs.json` now preserves the historical v4 manifests and hashes its
reports too. Missing historical execution-time binary/source hashes remain
explicitly missing; current artifacts are not used to backdate provenance.

The complete normal population has **98,155** checked match ledgers. All ten
paired v4/v5 normal aggregate-ledger fingerprints are identical, including
both years and both holdout seeds. This narrow change did not alter any
retained player/league result, minutes, shots, xG or competition totals.

| Mean normal top-30 places | v4 | v5 |
| --- | ---: | ---: |
| GK | 0.0 | 0.0 |
| DEF | 3.0 | 4.5 |
| MID | 17.4 | 14.9 |
| FWD | 9.6 | 10.6 |

The independent v5 holdouts average GK/DEF/MID/FWD **0/5.25/14.25/10.5**;
the separate prodigy cohort averages **0/6.5/14.5/9**. No quota, mandatory
goalkeeper place or scoring boost was introduced. No normal keeper reaches
the top 30: reduced midfield overlap does **not** establish balanced
recognition of shot-stopping. The normal audit independently reconstructs
149 shortlisted/Best-XI midfield possession records and checks ten keeper
records from Best XI. Maximum full-ballot/XI component-sum error is 0.000152
points. Paired normal mean top-30 scores fall **3.25-5.27%**, not a universal
normalization toward an assumed historical points total.

### Finishing, league rates and individual tails

The normal elite cohort still records **833 goals / 708.303168 xG = 1.17605**
across thirty preselected league player-seasons: 1,051 appearances, 84,550
minutes, 4,891 shots and 103 assists. Shots/90 is 5.2063, xG/shot is 0.14482
and minutes/appearance is 80.447. These remain unchanged from v4; the
1.10-1.15 objective has **not** been met. The separate prodigy-mode
instrumented cohort is **262/204.171389 = 1.28324**, eight player-seasons;
it must not be hidden by pooling it with normal worlds.

| League | Simulated goals/match | Saved 2025/26 target | Relative difference |
| --- | ---: | ---: | ---: |
| Premier League | 2.7400 | 2.7500 | -0.36% |
| La Liga | 2.7279 | 2.6947 | +1.23% |
| Serie A | 2.4397 | 2.4263 | +0.55% |
| Bundesliga | 3.3536 | 3.2353 | +3.66% |
| Ligue 1 | 2.8052 | 2.8203 | -0.53% |

These are per-league comparisons, not a global-average acceptance shortcut.
The rejected uniform 0.80 shot damper remains rejected and absent from the
engine. No new finishing/chance-generation coefficient changed in v5.

`finishing-audit.py` now also retains the five goal and assist leaders in
each of fifty normal Big Five league-seasons, from **all** retained player
ledgers rather than only the preselected elite names. It reports appearances,
minutes, shots, xG, key passes and full-team-season goal share. Multi-league
totals would be retained unsplit rather than assigned to both leagues; none
occur in this cohort. The older aggregate exports omit penalties, so those
counts remain `null`, not zero or an inferred penalty contribution.

| League | Leading-scorer goals, min / median / max | Leading-creator assists, min / median / max |
| --- | ---: | ---: |
| Premier League | 23 / 28.5 / 31 | 12 / 13 / 21 |
| La Liga | 21 / 28.5 / 35 | 12 / 13.5 / 15 |
| Serie A | 22 / 29.5 / 35 | 10 / 12.5 / 17 |
| Bundesliga | 23 / 34.5 / 49 | 12 / 15 / 20 |
| Ligue 1 | 20 / 24.5 / 28 | 11 / 15.5 / 19 |

For example, the highest normal Bundesliga scorer has 49 league goals from
35.783756 xG, 220 shots and 2,647 minutes across 32 appearances: 7.4802
shots/90 and 41.88% of his team's 117 league goals. This isolates both high
chance volume and a realized 1.3693 goals/xG ratio; it does not prove which
mechanism causes the cohort-level drift. Ten simulated season maxima are
not the same statistical object as the one saved reference season. No
record ceiling or named-player restriction was applied.

UCL normal scoring remains **3.42328 goals/match** over 1,890 matches, with
leading scorers **12-23** (mean 16.4). The separate prodigy range is **18-28**
(mean 23). Normal archives contain 30 extra-time matches and 16 shootouts,
with zero same-association league-phase pairings. These totals do not by
themselves validate individual scorer tails.

The next finishing diagnosis must distinguish (1) opportunity/shot allocation,
(2) expected execution uplift including keeper/foot/set-piece interactions,
and (3) realized outcome variance. The current exports do not retain every
shot's conditional scoring probability, so they cannot separate the last two
causally. Fixing a goals/xG headline by changing a universal shot coefficient
would conceal that missing evidence.

### Browser and existing-save boundaries

Disposable preview **8132**, seed 17, build `eab13e9fa2324a5a`, passes the
actual ten-row history checks: expand to 20/30 within a fixed-height panel,
cached pages and scroll, filters, navigation cache, refresh after advancement,
320/390px containment and no world-catalog scans or page errors. In this run,
cold profile/expanded history took 3.24 seconds and the two expansions took
362/425ms. Several simulations were running concurrently; these timings are
not a controlled speed comparison against the earlier preview.

The read-only editorial pass confirms model v5, thirty distinct nominee
stories, eleven Best-XI explanations, visible unique-action calculations,
transfer accounting/disclosures and four weekly newspaper stories selected
from sixteen candidates. Screenshots were inspected; no browser page errors
were recorded. These are presentation checks, not calibration evidence.

The disposable world's rollover request exceeded the harness's 120-second
timeout. A status read-back established its actual state at **2027 week 1 /
10,238 matches** before read-only editorial QA continued. The preview was not
reset or mistaken for a fresh save. Existing user worlds were not advanced.

### Audit reproduction

From the repository, with `$root` pointing to the scratch run root:

```powershell
python scripts/role-awards-audit.py `
  --before "$root/awards-v4-normal/complete-seasons.json" "$root/awards-v4-holdout/complete-seasons.json" `
  --after "$root/awards-v5-normal/complete-seasons.json" `
  --holdout "$root/awards-v5-holdout/complete-seasons.json" `
  --prodigy "$root/awards-v5-prodigy/complete-seasons.json" `
  --output data/audits/awards-v5-validation.json
python scripts/finishing-audit.py `
  "$root/awards-v5-normal/complete-seasons.json" "$root/awards-v5-holdout/complete-seasons.json" `
  --output data/audits/awards-v5-finishing.json
python scripts/finishing-audit.py "$root/awards-v5-prodigy/complete-seasons.json" `
  --output data/audits/awards-v5-prodigy-finishing.json
```

The role auditor loads baseline/main/holdout/prodigy files sequentially to
avoid retaining all large exports at once. `comparison` retains the six main
pairs; `normal_comparison` includes all ten normal pairs. The finishing audit
initially wrote the complete UTF-8 artifact but failed while printing an
accented leader to a legacy Windows console. Its output was read back and
verified, and a failing-first CLI regression now protects ASCII-safe console
summaries while saved names remain Unicode.

Final offline checks pass **95 Node tests**, **12 calibration-UI assertions**
and **75 Python tests** across the ten individual `scripts/test-*.py` suites.
`cargo fmt -- --check` and the repository-configured `git diff --check` are
clean. The Rust source is unchanged from the frozen executable's passing
221-test suite; no second suite result is inferred from an older binary.

## Reproduction environment

The completed unit-suite executable was copied before validation to
`%LOCALAPPDATA%\Temp\opencode\fm-balance\awards-v5-engine\fm-tests.exe`.
SHA-256:
`694A56F892D323A483B55550089FEA95B556BD989B859DDB6C5686153EB5EF1A`.
Each run uses its own scratch working directory with a `data` junction. No
existing web server/save is advanced by the test executable. Manifests retain
the immutable binary hash, source-at-run-start hashes, reference hash, output
hash, seed list, mode, years, elapsed time and exit status.

```powershell
$env:FM_VALIDATION_SEEDS = '17,42,91' # independent holdout: 31337,8675309
$env:FM_VALIDATION_YEARS = '2'
$env:FM_ADITY_PRODIGY = '0' # separate prodigy cohort: seed 17, value 1
$env:FM_VALIDATION_OUTPUT = '<scratch>\complete-seasons.json'
Remove-Item Env:FM_UCL_DRAW_DIAGNOSTIC -ErrorAction SilentlyContinue
# Run from the isolated scratch directory, not an existing save directory.
& '<frozen test executable>' `
  season::web_api::validation_tests::complete_world_records_and_award_contenders `
  --exact --ignored --nocapture
```

Reference hash (`fotmob-2025-26-targets.json`):
`80B721F3280231F8430BE90DE83512C50161C15BA0103A2E7206C41DD1C2F7D9`.
The saved benchmark is unchanged by this follow-up. New methodology/source
scope checks and failed-fetch coverage are documented separately in
`docs/finishing-methodology-notes.md`; no search-generated scoring target was
substituted for the saved corpus.
