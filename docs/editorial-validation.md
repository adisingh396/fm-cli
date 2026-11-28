# Award profiles and world newspaper

## Scope

The original weekly editorial revision did not alter match simulation, award
rankings or voting formulas. The later transparent-awards revision below changes
the award model and finishing execution; those changes require separate seeded
validation. The weekly revision adds a read-only compact report API in `src/season.rs`.
`web/editorial.js` contains
testable data aggregation, factual season writing and newspaper selection.
Both static entry pages load it before `web/app.js`.

All 30 nominees get season profiles. The first three are expanded and the
remaining profiles use native disclosure controls. The World Best XI is also
expandable, keeping the season profiles near the top of the page. The later
revision adds assessment totals and expandable component calculations, including
deductions and comparisons with the winner or runner-up.

The writer aggregates the selected season's match ledgers, checks appearances,
goals, assists and minutes against that player's selected season-history row,
and uses appearance-weighted ratings. A missing or mismatched record suppresses
detail instead of substituting current-season figures. It describes quantified
shooting, xG, creation, passing, dribbling, defensive actions, goalkeeping,
discipline and competition splits. Injuries are explicitly historical event
estimates, not current fitness or a fabricated count of days missed. Honours
require both an archived winner and an appearance in that competition. Named
player overrides and external text-generation services are not used.

The newspaper is a weekly world edition, independent of Manager mode's selected
club. Its front page has at most ten stories, including up to two major
non-European stories. European top divisions receive editorial priority.
International tournaments are a separate geography-neutral category. The
quota does not fabricate filler when major news is sparse. Filtered desks are
also curated, not an exhaustive list of every candidate. Duplicate fixtures and
protagonists are suppressed; scenario variety affects supporting selections.

Filters: season, weekly issue, section tabs, region, competition, team/nation,
player and text search. Competition/team/player options are linked; constraints
have removable chips. Issue and filters round-trip in the URL. Previous/next
issue buttons advance the newspaper, not the simulation. Reset clears filters;
Refresh issue re-reads the
API. The last completed season opens by default immediately after rollover,
while the new season's actual transfer window is selectable. Zero-match tables
cannot generate a league-leader headline. The right-hand news wire uses the
same world editorial policy rather than the old default Arsenal club paper.

Results and pre-match-table upsets use fixtures no later than the selected week.
Player and injury stories examine every retained match report from that week,
including low-scoring games. Late goals, assists, comebacks, goalkeepers,
knockout ties, injuries, winless sequences, title races and transfers supply
different article scenarios. Each story links
back to its evidence view. Drawn finals can name the archived champion, but
never invent a penalty-shootout score. Transfers retain logged fees and only
receive regional classification when their destination matches a known club.

Requests use bounded concurrency, timeouts and bounded retries. The compact API
returns up to 64 reports per request, optionally scoped to a week. Older servers
fall back to individual reports. Successful reports are cached immediately:
one failed request no longer throws away the entire season. Retry resumes missing
reads. Progress updates after each request and explicitly switches to player
history reconciliation after the last report. In-memory edition caches are keyed by API,
seed, world start, engine build, year, week and match count. Reads are rejected
if the world changes during loading. Navigating away stops further award-report
requests; initial reads show progress. No simulation-advance request is made.

## Checks

```powershell
node --test scripts/test-editorial.cjs
node --check web/editorial.js
node --check web/app.js
git diff --check
```

The pure tests cover season isolation, duplicate IDs, quantified prose,
missing/mismatched records, goalkeeper/creator differences, competition-specific
honours, drawn finals, unplayed tables, real result sources, regional selection,
filters, recent weeks, anonymous opponents and injury scope.

Browser checks against the existing port-8099 world (seed `1795632288204`,
engine `9ebf3d89669a1417`, completed 2026-27 season):

- All 30 profiles reconciled after reading 6,763 detailed reports. Each has
  at least six factual paragraphs; the first three are expanded. No voting
  totals appear in the view or its collapsed text.
- The archived edition selected 25 stories, five outside Europe, from 791
  candidates. Outside-Europe filtering returned only that region; La Liga
  filtering returned 51 stories; Arsenal filtering returned nine actual
  stories. A nonsense text query returned an explicit empty state.
- The 2027-28 edition at week zero reported ten actual transfer stories and no
  invented title-race leader. Only one qualifying non-European story existed,
  so its regional share was below 20% rather than padded.
- At a 390-pixel mobile viewport, the newspaper and filters fitted within the
  document width. Desktop newspaper and awards screenshots were inspected.
- The world was neither restarted nor advanced during these checks.

Browser evidence and screenshots are saved under
`%LOCALAPPDATA%\Temp\opencode\fm-validation\editorial-awards-browser-check.json`,
`awards-editorial.png` and `newspaper-editorial.png`.

The initial revision used a 160-report sample; the weekly revision below removes
that sampling limit. The first awards load reads a complete retained season and can take
longer than ordinary dashboard views; revisits within that page session reuse
the checked edition.

## Weekly revision checks (2026-11-26)

- `node --test scripts/test-editorial.cjs`: 34 passing tests, including weekly
  time isolation, first-leg future-result suppression,
  named creator/finisher writing, keeper/injury scenarios, varied selection,
  transient retry, resumable failures and compact/legacy report loading.
- `cargo test`: 148 passed, three slow tests intentionally ignored.
  `cargo test editorial_report_pages` also passed;
  it checks page bounds, season/week scope and equality to full ledgers.
- Release build succeeded. A separate preview on port 8118 replayed seed
  `1795632288204`; all 6,763 match summaries exactly matched the preserved
  original. Existing worlds on 8099 and 8117 were not advanced or restarted.
- Browser fault injection: offset 64 failed once; offset 128 failed permanently.
  The page retained 6,699 successful reports and offered Retry. Removing the
  fault resumed with offsets `[0, 128]` (capability check and missing page),
  reconciled all 30 profiles and displayed the exact 6,763-report completion.
  The complete failure/retry exercise took about 11.4 seconds on this machine.
- Week 25 checked all 121 weekly reports and selected ten of 52 candidates,
  including two outside Europe. Premier League -> Crystal Palace -> Strand Larsen
  narrowed to the recorded 82nd-minute equaliser story, with Canvot's assist in
  the article. Desktop and 390px mobile layouts were inspected; no page errors
  occurred in the filter/article exercise.
- Screenshots: `%LOCALAPPDATA%\Temp\opencode\fm-validation\weekly-newspaper-desktop.png`
  and `weekly-newspaper-mobile.png`.

This is still an evidence-driven scenario writer, not an external language-model
newsroom. It cannot invent interviews, medical diagnoses, fan reactions or
real-world historical records. The earlier 160-report sampling limitation and
season-wide newspaper described in the historical checks above have been removed.

## Transparent awards and transfer follow-up (2026-11-26)

Work resumed from the interrupted `fmcli` session without resetting its working
tree or changing the worlds already running on ports 8099, 8117 and 8118.

- Ballon profiles display the archived assessment points, every component and
  its calculation, a sum check, and the largest component differences against
  the winner (runner-up for the winner). These are simulation assessment points,
  not real journalist ballots. Missing or invalid components do not become zero,
  and unreconciled scores are not used to explain a comparison.
- Journalist assessment now uses recorded semi-final/final contributions,
  opponent strength, results and a bounded consecutive-braces bonus. Club and
  World Cup title leadership is explicit. No name-hash mood bonus remains.
  Completed archives are not silently rescored by the browser.
- World Best XI retains a full score breakdown for all eleven selections,
  including players outside the top 30. Each shows positional rank, slot count,
  first excluded player and margin. This is a broad-position 4-3-3 chosen from
  model scores, not a hidden coaches' vote or full-back/centre-back allocation.
- Season profiles explain role-specific creation, ball-winning, circulation,
  carrying, finishing and goalkeeper workload, with per-90 facts and a report
  example. They explicitly avoid claims about unrecorded aerial duels, errors,
  progressive distance and post-shot xG.
- A structured transfer ledger retains stable player IDs, origin, destination,
  move type, year/week, recorded fees and decision reasons. Loans, returns,
  conversions and exchanges are separate events. Unknown fees stay unavailable.
  Search and season/team/type filters replace the truncated headline-only view.
  Inside-track items disclose live contract/request state, not invented sources,
  destinations or completed deals. Historical weekly papers do not import
  current live signals.

Additional pure checks cover negative and invalid scoring components, comparison
reconciliation, creator/defender profiles, transfer publication weeks, duplicate
legacy headlines, unknown return fees and unconfirmed inside-track signals.
`node --test scripts/test-editorial.cjs` passes all 39 tests; both JS syntax checks,
the five offline Python benchmark tests and `git diff --check` also pass.

The old slow replay assertion required a particular seed to produce exactly
seven goals for Mali. Finishing changes legitimately change the random match
sequence; that assertion failed at eleven goals. Its replacement reconciles the
actual tournament scorers, appearances, assists and scoring-lead shares against
the match ledgers, then verifies nominee component totals. The deterministic
outside-league World Cup weighting test remains in place. Multi-season validation
also checks XI positions, unique IDs, score sums and positional cutoff margins.

The subsequent ten-year international/microstat audit is documented in
`docs/decade-realism-audit.md`. The current editorial suite has 41 passing
tests. Award accounting still reconciles, but the simulation's unresolved
finishing/role-allocation and competition-calendar gaps are not editorially
presented as solved realism.
