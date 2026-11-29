# Expandable player match history

Latest follow-up: `docs/award-balance-v5-validation.md` records the passing
history and editorial browser checks on disposable v5 preview 8132, including
fixed-panel expansion, cache reuse and refresh after a QA-only advance. The
current Rust suite passes 221 tests; earlier measurements below are retained
as historical evidence, not a controlled speed comparison between builds.

## Pagination correction (November 29, 2026)

The implementation below under **Original full-scan implementation** is
superseded. Its world-catalog/report scan caused the reported lag and its
same-world week guard caused the empty reload warning.

The replacement uses `web/player-history.js#createPager` and a versioned,
read-only `/api/player/wp:<id>/matches?limit=10` endpoint:

- First page: latest ten appearances, not the full career. **Load 10 more**
  appends one page only, in the same fixed-height, keyboard-accessible scrolling
  region. Table headings remain visible. No full reports, transfers, editorial
  pages or world match catalog are downloaded by this feature.
- Native server pagination filters all retained appearances by season and
  competition before selecting a page. It uses exact player IDs, excludes
  unused bench places, and returns each recorded stat line with the match link.
- The server lazily indexes the newly appended match suffix once. Subsequent
  pages inspect that player's indexed appearances, not every player's reports.
  It serializes at most ten rows and does not repeat the full player dossier.
  Index construction still costs one traversal of existing records on first use;
  this is not a claim that every request is constant-time.
- A fixed match-ID watermark and cursor keep older pages stable during normal
  simulation advances. Reopening or **Refresh latest** obtains the latest
  watermark without requiring a profile reload. Only a genuinely different
  seed/start/build rejects the old player identity.
- Expanded pages, active filter views and scroll positions are held in a
  bounded, 128-view in-memory LRU cache, scoped to world/player/filters/watermark.
  Reopening or returning to a profile reuses them. Concurrent reads of the same
  page share one request. This cache lasts for the current browser tab/session;
  it is not disk persistence. Page failures retain already loaded rows.
- Older running binaries return only twenty recent rows. The compatibility path
  displays those ten at a time and explicitly discloses the older-history limit.
  It never resumes the full-world scan or claims complete career coverage.
  Obtaining older pages on those saves requires a backend update; this change
  does not restart an existing in-memory save to achieve that.

Regression evidence: the shipped binder test reproducing the same-world-advance
reload warning was run red before the replacement. The updated UI tests pass
for cold ten-row loading, 10/20/30/40/45 expansion, filter changes, cache reuse,
scroll restoration, failed-page retries, in-flight request deduplication,
cross-world isolation and legacy-server fallback. The Rust pagination test also
checks a frozen cursor after a new result, the incremental index, API row bounds,
filter completeness and unused-bench exclusion.

Commands:

```powershell
node --test scripts/test-player-history.cjs scripts/test-player-status.cjs scripts/test-match-ui.cjs scripts/test-awards-ui.cjs scripts/test-editorial.cjs scripts/test-calibration-ui.cjs
cargo test --release
```

Results at this checkpoint: 96 Node tests passed (plus 12 calibration UI
assertions); 218 Rust tests passed, six ignored, no failures. Replacement
browser evidence is recorded below; the old full-scan browser observations
do not validate its pagination or performance.

Replacement browser QA is now complete on the **new disposable preview 8130**
(seed 17, build `c80913af95c17c66`). Native initial loading, 20/30-row
expansion, fixed panel height, no world-catalog/report scans, cached profile
navigation, scroll restoration, whole-history filters and a refresh after a
QA-only advance all passed. At 390px and 320px, the page width stays exactly
the viewport width while the table scrolls within its region. Desktop and
390px screenshots were inspected. Observed local load-more actions were
129.7ms and 166.4ms; cold profile plus expansion took 1.98 seconds, not a timed
comparison against the older implementation. Evidence:
`%LOCALAPPDATA%\Temp\opencode\fm-balance\history-preview\browser-history-qa.json`.
No existing preview save was advanced or restarted. The full current checkpoint
and remaining engine gaps are in `docs/award-balance-v4-validation.md`.

## Original full-scan implementation (historical record, superseded)

Validated locally on November 29, 2026. This is a dashboard-only change, served
by the existing preview on port 8128. No engine, selection, award, transfer or
simulation coefficients were changed. No backend restart, simulation-advance
request, remote push or deployment was performed for this feature.

## Behaviour

- Live-world player profiles have a collapsed **View all recorded matches**
  section. Expanding it loads retained appearances across seasons, club and
  country, rather than labelling the older API's latest 20 rows as all matches.
- Season and competition filters narrow a newest-first table containing the
  match result, date/season, competition/stage, minutes, goals, assists, shots
  and rating. The match link comes first so it remains accessible on mobile;
  the remaining columns scroll within the table, not the whole page.
- Each result opens `/match/<id>?player=<world-id>`, displaying the exact
  player's recorded stat line. The normal match report remains available,
  and its Stats tab highlights the selected player. Recent profile matches
  use the same links. Modified clicks retain normal new-tab behaviour.
- Matching uses world-player IDs, never names. Retired players retain access
  to archived appearances; source-only players do not receive invented history.
- Missing values display as unavailable. Failed archive reads retain successful
  results and expose **Resume / retry history**. Collapsing or leaving the
  profile stops scheduling more reports.
- A changed world identity or an advanced simulation ledger requests a profile
  reload. A change detected during reading clears provisional table rows,
  preventing a stale career total from certifying a different save or week.

## Compatibility and coverage

The running server caps `/api/player/wp:<id>/matches` at 20 records. To preserve
its in-memory save, the client reads the retained match index and reports using
existing read-only routes. Known clubs, country and transfer records only
prioritize requests; they never exclude matches. If necessary, bounded
64-report pages scan the remaining seasons. At most three individual report
requests run concurrently. Reports can take time to load on a long save.

Coverage is either reconciled to the profile's scoped simulated-career
appearance count, or explicitly identified as all retained reports checked.
Any difference from the career total is disclosed, not filled with synthetic
match rows. This does not add pre-simulation real-world match history.

## Reproducible tests

```powershell
node --test scripts/test-player-history.cjs scripts/test-match-ui.cjs scripts/test-player-status.cjs scripts/test-awards-ui.cjs scripts/test-calibration-ui.cjs scripts/test-editorial.cjs
```

The checks cover more than 20 appearances; two seasons spanning multiple
64-report pages; deduplication; unavailable reports; retries; exact player IDs;
season/competition filters; cancellation; lazy loading; save/week changes;
source-only and retired profiles; direct match links; substitute stat lines;
missing metrics; and full-match Stats highlighting. The existing awards,
editorial, match layout and player-profile regression suites are included.

## Live browser checks

- On `/player/wp/1197`, the expanded Luis Milla profile loaded **42 of 42**
  retained appearances and reconciled to its career total. The Champions
  League filter showed **10** appearances, alongside League and Internationals
  options.
- Clicking the Champions League row for match **7072** opened
  `/match/7072?player=1197`: Como 2-3 PSV. The selected player panel and the
  highlighted Stats row agreed with the API: 90 minutes, one assist,
  7.594000339508057 raw rating (displayed 7.59), three key passes and 57/72
  completed/attempted passes.
- At 390px mobile width, the expanded history and selected-player panel were
  rendered without page-level horizontal overflow; the history table itself
  scrolls horizontally. Mobile screenshots were inspected.
- The live preview was observed moving from week 0 / 9,839 matches to week 2 /
  10,637 matches during the work, with the same seed **1795937544038**, start
  marker and engine build **504af4019adf5c9f**. All agent verification requests
  were read-only; these observations must not be reported as an unchanged save.
