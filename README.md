# ParlayIQ

A research-driven NFL/NBA player-prop combo planner. The main builder generates up to five complete ten-leg combos per sport for the current Eastern calendar day, one per scheduled game. It never fills missing legs with fabricated lines or duplicate players.

## Open the app

[Launch ParlayIQ](https://jonahcorona585.github.io/parlay-check/)

## Main builder

- NFL and NBA have separate tabs. A parlay never mixes sports.
- The daily builder only uses games scheduled for the current Eastern calendar day and ranks complete ten-leg research combos by modeled joint probability. It estimates same-game dependencies only from at least 12 aligned historical player outcomes, shrinks uncertain correlations toward zero, and uses a regularized Gaussian dependence model. Where no usable pair evidence exists, it explicitly reports an independence baseline. The separate reproducible 100-run simulation is illustrative, not a guarantee.
- A complete game card contains exactly ten distinct prop IDs. Player-name suffix variants such as “Kenneth Walker” and “Kenneth Walker III” are normalized so the same player is not counted twice.
- If a game does not have ten usable projections, the app reports the actual number available. It never invents legs or pads the card with duplicate selections.
- ESPN player game logs are backfilled one season at a time across the current season and the prior four seasons. The five-season backfill is incremental; the app exposes per-sport coverage so incomplete historical coverage is never presented as complete.
- Projections blend short-, mid-, and long-horizon statistics using adaptive weights learned from rolling-origin errors on older games. Recency-weighted hit rates, sample-size shrinkage and a modest opponent adjustment reduce unsupported confidence. The UI shows the actual estimated line, direction, and modeled projection behind its probability.
- Individual defender assignments, stadium-specific splits and weather/climate adjustments are not yet included; the app does not imply those factors have been researched.
- The versioned prediction ledger stores raw and delivered probabilities before the game begins, grades against completed game logs, and learns only from valid, unique athlete/game/market outcomes. Calibration learns a shrunk residual from at least 20 comparable same-sport, same-market, same-direction outcomes. New-model Brier scores report prediction error prospectively; no historical improvement is claimed until real games settle.
- Player projections, estimated prop lines and fair prices are research estimates, not live Polymarket contracts, market prices or execution quotes. Confirm that the exact player market is listed and eligible for a Polymarket Combo before trading.
- The main builder does not depend on a sportsbook-odds or player-props API. Polymarket contract availability and live Combo pricing are not queried by this research-only build.

## Data feeds

### Primary: ESPN public endpoints

ESPN public scoreboard, team-roster and athlete game-log endpoints provide schedules, player identities and recent performance without an API key. GitHub Actions refreshes schedules hourly and rebuilds cached player-history projections at 7 AM and noon Eastern. Current-season logs refresh daily; one historical season per player is backfilled per day and cached for seven days, limiting repeated requests to ESPN's free public endpoints. The app reads the published JSON snapshot rather than calling ESPN separately from every user's browser.

### Optional backup: Statpad

The integration in `scripts/statpad-refresh.mjs` uses Statpad's REST API for NFL/NBA schedules and live scores. Its Free tier advertises 2,500 requests per month with no credit card, but it requires a free account and an API key. The refresh job keeps usage predictable: two schedule requests per hourly run and at most one live box-score request across both leagues per run.

To enable it, create a free Statpad key and add it to GitHub repository Actions secrets as `STATPAD_API_KEY`. The key is only used in the server-side GitHub Actions workflow; it is never exposed in the browser bundle. If the secret is absent, the Statpad step writes a clear “not configured” snapshot and ESPN continues as the no-key source.

## Other pages

- **QuickDraw:** displays the ten latest New York Quick Draw results and refreshes hourly; historical results do not predict future draws.
- **DraftKings Showdown:** separate Captain + FLEX optimizer. The Captain salary multiplier and $50,000 cap are validated by the optimizer.

## Reliability checks

Before deployment, GitHub Actions runs:

1. Syntax checks for the data pipeline and parlay engine.
2. Deterministic regression tests for ten-leg selection, unique prop IDs, player-name suffix normalization, incomplete-game handling, rolling forecast behavior, leakage controls, calibration and matched-game dependencies.
3. A production build.
4. A production smoke test that imports the same game-parlay engine used by the app and tests the actual published NFL/NBA projection snapshots. It verifies that every game with available candidates builds exactly ten unique legs.
5. GitHub Pages deployment.

The smoke test currently validates data and production bundles. It is not a substitute for a real visual check on a user's phone, so deployment status and device rendering are reported separately.

## Local development

```bash
npm install
npm run dev
npm run build
node scripts/parlay-engine-test.mjs
node scripts/smoke-test.mjs
```

The app is a static GitHub Pages site. Generated JSON snapshots are committed by GitHub Actions. ParlayIQ is a research and paper-tracking tool; it does not connect to sportsbook accounts or place wagers.
