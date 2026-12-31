# Feature inventory and rebuild plan

## Verified baseline inventory

The existing application included NBA/NFL navigation, game and player research, prop/parlay builders, DraftKings Showdown optimization, Quick Draw, prediction histories, and local paper-wallet code. Its current sports path used undocumented ESPN JSON endpoints for schedules, rosters, injuries and player logs. Generated model lines and modeled fair odds were not live PrizePicks or sportsbook offers. The old research surface also contained precomputed/generated JSON. The current UI snapshot showed daily 10-leg rankings, simulated returns, player projections, and a pending/settled tracker. This is an inventory of visible behaviors and source code, not proof of forecast accuracy.

The legacy Quick Draw path queried the New York State Gaming Commission's [NY Open Data archive](https://data.ny.gov/Government-Finance/Lottery-Quick-Draw-Winning-Numbers-Beginning-2013/7sqk-ycpk), whose metadata says results date back to 2013 and are posted daily. It also linked to the NY Lottery live board. The old UI nevertheless called a historical-heuristic five-number routine an AI prediction. The rebuild will not preserve that predictive claim. The sports and archived Quick Draw sources listed here have limits detailed in [data sources](../data-sources.md).

The current user-side Quick Draw predictions/ledgers, virtual-wallet records, and DraftKings salary imports may be stored in browser storage. The rebuild's legacy-reader knows the old storage keys and reads them only after the user requests an import. It never deletes or rewrites the old keys. Import/export will be validated and versioned, and keeps the exact raw legacy JSON alongside any normalized view.

## Feature-by-feature target

| Feature | Rebuild behavior | Initial limitation / gate |
|---|---|---|
| Overview | Source health, today's supported events, pending/settled research counts, evaluation summaries, retry affordances | Never invent a live slate or accuracy score |
| NBA research | Dedicated event/player research view and manual line capture | Prop projections stay unavailable until an authorized, documented NBA data source is configured |
| NFL research | Event/player view from individually license-checked nflverse datasets | No current platform quotes; injury/report gaps remain unknown, not active |
| PrizePicks-style builder | Up to ten explicitly labelled selection legs with player, event, market, side, line, source, timestamp, status, and saved wallet snapshot | User-entered lines are labelled; no PrizePicks API connection; joint probability and payout are withheld without verified platform terms and dependence data |
| DraftKings Showdown | Roster/slot tool using a user-supplied salary/scoring sheet | No current DraftKings slate, salary, scoring, or payout feed; no scraping |
| Quick Draw | Explain the 20-of-80 chance baseline, history import/manual verification, and official result link | Random draws are not forecast; automated result ingestion is not asserted |
| Paper wallet | Simulated-only accounting, pending stake, realized P/L, exact leg snapshots, validated JSON export/import | No real-money transactions; legacy records require explicit import |
| Evaluation | Chronological pre-event freeze checks, provider-verified outcome provenance, first eligible forecast per selection, 50/50 Brier baseline, calibration, pending count, and conservative Brier uncertainty interval when sample size permits | No eligible forecast/outcome sample is currently available; manual wallet outcomes are excluded, intervals require 30 settled observations and assume independent per-selection scores, and no accuracy claim is made |

## Milestones

1. Verify backup, clean branch, and preserve production. (Complete.)
2. Replace the tracked application tree with new contracts, source documentation, CI, and architecture. (Implemented on the isolated branch.)
3. Implement source adapters, validation, forecast and evaluation gates. (Implemented, with prediction and scoring unavailable until required evidence exists.)
4. Build accessible responsive feature flows, ten-leg paper builder, Showdown manual worksheet, wallet import/export, and sample-aware evaluation interval display. (Implemented. CI run #19 passed the browser flows and all-view, all-appearance accessibility scan. The branch-only Vercel preview and NFL source proxy were smoke-verified.)
5. CI run #19 passed npm install, moderate-level dependency audit (0 vulnerabilities), typecheck, 67 tests across 11 files, production build, and eight Playwright browser tests. Preview commit 036fe4b89ad02ac9fd5e721147912bea501f27ff returned HTTP 200 for the app, the NFL schedule manifest, and the 2.2 MB NFL schedule CSV. Missing source and arbitrary upstream URL checks returned HTTP 400. The deployment has no production target or alias.

## Rollback

The original clean-rebuild baseline is existing repository commit `1f12b2d0a6140bfa26c63613320fc3c5f735a1af`. The published branch descends from the latest main commit at push time and preserves repository history. The prior local tracked and uncommitted workspace snapshot is stored separately. An existing scheduled workflow on `main` published generated research data in commit `225591afe423cf6c78e55cd34efb675b8ce61dfb` while the rebuild was under way. This work did not merge into `main`, and the scheduled workflow was left as found. Reverting this branch or switching back to `main` leaves the rebuild branch separate.
