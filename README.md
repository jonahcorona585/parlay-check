# ParlayIQ

A simplified NFL/NBA player-history research app. The main page has one shared generation engine: it groups projections by scheduled game and builds a ten-leg parlay for each game with enough distinct player-stat selections.

## Open the app

[Launch ParlayIQ](https://jonahcorona585.github.io/parlay-check/)

## Main builder

- NFL and NBA have separate tabs. A parlay never mixes sports.
- Each upcoming matchup is built independently from the same tested selection function.
- A complete game card contains exactly ten distinct prop IDs. Player-name suffix variants such as “Kenneth Walker” and “Kenneth Walker III” are normalized so the same player is not counted twice.
- If a game does not have ten usable projections, the app reports the actual number available. It never invents legs or pads the card with duplicate selections.
- Player projections, estimated prop lines and fair prices come from recent ESPN public athlete game logs. They are research estimates, not live sportsbook quotes.
- The main builder no longer depends on the legacy sportsbook ledger or a sportsbook-props API.

## Data feeds

### Primary: ESPN public endpoints

ESPN public scoreboard, team-roster and athlete game-log endpoints provide schedules, player identities and recent performance without an API key. GitHub Actions refreshes schedules hourly and rebuilds cached player-history projections at 7 AM and noon Eastern. Player logs are cached to avoid unnecessary calls. The app reads the published JSON snapshot rather than calling ESPN separately from every user's browser.

### Optional backup: Statpad

The integration in `scripts/statpad-refresh.mjs` uses Statpad's REST API for NFL/NBA schedules and live scores. Its Free tier advertises 2,500 requests per month with no credit card, but it requires a free account and an API key. The refresh job keeps usage predictable: two schedule requests per hourly run and at most one live box-score request across both leagues per run.

To enable it, create a free Statpad key and add it to GitHub repository Actions secrets as `STATPAD_API_KEY`. The key is only used in the server-side GitHub Actions workflow; it is never exposed in the browser bundle. If the secret is absent, the Statpad step writes a clear “not configured” snapshot and ESPN continues as the no-key source.

## Other pages

- **QuickDraw:** displays the ten latest New York Quick Draw results and refreshes hourly; historical results do not predict future draws.
- **DraftKings Showdown:** separate Captain + FLEX optimizer. The Captain salary multiplier and $50,000 cap are validated by the optimizer.

## Reliability checks

Before deployment, GitHub Actions runs:

1. Syntax checks for the data pipeline and parlay engine.
2. Deterministic regression tests for ten-leg selection, unique prop IDs, player-name suffix normalization and incomplete-game handling.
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
