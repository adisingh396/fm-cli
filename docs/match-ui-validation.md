# Match display regression check

Validated locally on November 29, 2026. These changes affect rendering only;
team selection, simulation coefficients and stored results are unchanged.

## Reproduction and fix

- The actual `renderMatch` renderer forced every player with the same listed
  position onto one percentage-positioned row. Six midfielders overlapped names
  and event badges. The regression fixture failed before the layout change.
- Position groups now use flow-based grid rows, with at most four players and
  balanced extra rows for crowded groups (six becomes three plus three).
  Container queries reduce narrow rows further. Lineup cards stack when there
  is insufficient room for two readable pitches.
- Names can occupy two lines and retain their complete text in a title. Goal,
  assist and card badges have their own wrapping strip below the name.
- The view explicitly says that these are listed-position groups, not a
  recorded tactical formation. It neither invents tactical slots nor sorts
  players by match rating.
- Second legs read their actual reversed-venue first-leg record from the same
  season, competition and stage. Match goals, aggregate and the recorded
  shootout result have separate labels. Missing first-leg data stays explicit.
- Match dates use the archived match's season rather than the live world's year.

## Checks

```powershell
node --test scripts/test-match-ui.cjs scripts/test-awards-ui.cjs scripts/test-calibration-ui.cjs scripts/test-editorial.cjs scripts/test-player-status.cjs
```

Result: 73 tests passed, no failures (the calibration script also reports its
12 internal assertions). The eight match-specific tests exercise the shipped
renderer, including legacy API reconstruction and missing archive data.

Browser checks used the existing read-only match page on port 8128,
`/match/6522`: Real Betis 4–2 Como, aggregate 5–5 after Como's 3–1 first-leg win,
Betis winning the recorded shootout 4–3. The archived match date is February 27,
2027, while the live world remains in September 2027.

At 1440px desktop, 390px mobile and 320px mobile viewport widths, both lineups
retained all 11 recorded starters without overlapping player boxes, clipped
names/badges or page-level horizontal overflow. Desktop and 390px screenshots
were inspected. No simulation advance or restart was needed; the live save
remained at week 6, season 2027–28, with 11,852 matches.
