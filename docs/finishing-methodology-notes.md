# Finishing and chance-creation scope checks

Research checked on November 29, 2026. These are methodology references, not a
replacement for the saved 2025/26 FotMob season corpus or new scoring targets.

## Discovery and verification

Google AI Mode was used to discover primary explanations for xG, shot
execution and pass creation. The returned answer had no resolved source list
and made broader assertions about foot preference than the primary material
establishes. Its numerical examples and unsupported assertions were **not**
adopted. The Opta Analyst xG article was read directly. The xGOT article's
display route returned HTTP 403; its complete official WordPress JSON was
read at `https://theanalyst.com/wp-json/wp/v2/posts/2117`. The Stats Perform
definitions returned HTTP 403 and Hudl returned only a JavaScript/CSS-error
shell. Those two definitions were checked in the primary pages' search-indexed
text only; complete live-page coverage is not claimed, and the failed fetches
remain missing rather than becoming successful source reads.

| Primary reference | Metric scope | Consequence for this engine |
| --- | --- | --- |
| Opta Analyst, *What Is Expected Goals (xG)?*, August 8, 2023: `https://theanalyst.com/articles/what-is-expected-goals-xg` | Pre-shot chance quality; includes shot context, pressure, goalkeeper position and shot type. Its explanation explicitly allows outcome variance. | Keep chance quality separate from finishing execution. A completed seed's goals/xG ratio is not itself the underlying scoring probability. |
| Opta Analyst, *What Are Expected Goals on Target (xGOT)?*, June 23, 2021: `https://theanalyst.com/articles/what-are-expected-goals-on-target-xgot` | On-target shot execution and goalmouth end location. | The engine has no recorded shot-placement model. Its conditional keeper threat must remain labelled a simulation estimate, never sourced/measured xGOT. |
| Stats Perform, *Opta Event Definitions*: `https://www.statsperform.com/opta-event-definitions/` | Opta xA estimates whether a completed pass becomes a goal assist, using pass context. | The engine's sum of assisted-shot xG is not automatically the same metric as Opta pass-based xA. |
| Hudl Statsbomb, *Event Data Glossary - Player Metrics*: `https://support.hudl.com/s/article/event-data-glossary-player-metrics?language=en_US` | xG Assisted is the expected-goal value of assisted shots. | This is the closer description of the engine's current `Actions.xa` counter. The visible award factor already calls it expected chance supply and prints the calculation. |

No player, club, competition season or numerical record is inferred from these
methodology pages. In particular, the user's 1.10-1.15 elite-finishing objective
is an engine acceptance objective, not a published universal football law.
The saved season sources, including their missing fields and coverage errors,
remain authoritative for the real-world comparisons used in the audits.

## Current limits

- The normal finishing audit selects the instrumented season-start forwards
  with shooting >=88 and composure >=80. It is not a census of every elite
  attacker and does not justify named-player corrections.
- League, European and international records remain separate. World Cup
  totals are a subset of internationals, not another additive competition.
- Assist totals, key passes and shot-derived chance supply overlap causally.
  A reconciled model-points total alone cannot prove they are independent
  achievements or establish that assist assignment is calibrated.
- The midfield v5 change addresses overlap among three possession-role
  factors. It does not recalibrate shot allocation, finishing, assist
  assignment or all other potentially correlated award components.
- Any later finishing change should be assessed against per-league rates,
  player minutes/availability, shots, xG, penalties, team-goal share and
  multi-seed/multi-season tails. A single reported match remains a regression
  probe, not the acceptance population.
