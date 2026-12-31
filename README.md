# ParlayIQ

## Dashboard and data reliability

The dashboard opens directly to NBA and NFL matchups. Choose a game to view its published rankings, or use Tools for the other research pages. Links and browser Back work for each matchup.

The browser loads schedules, projections and ranked tickets independently. Historical line evidence loads only when the line checker is opened. The production build creates compact browser snapshots while preserving the original research archives. A failed or overdue projection feed pauses new picks. Rankings must match the current model timestamp and be less than two hours old.

Forecasts remain estimates. The builder uses model-generated lines until actual lines are entered manually. Verify player availability and the exact line before relying on a forecast. No real wagers are placed.


A research-driven NFL/NBA player-prop combo planner. The hourly main builder generates up to six ten-leg research combos for every upcoming game on the current Eastern calendar day: three ranked by modeled joint hit probability and three by illustrative return. It never fills missing legs with fabricated lines or duplicate players.

## Open the app

[Launch ParlayIQ](https://jonahcorona585.github.io/parlay-check/)

## Main builder

- NFL and NBA have separate tabs. A parlay never mixes sports.
- The hourly builder uses still-upcoming games scheduled for the current Eastern calendar day. It searches distinct ten-player combinations and publishes both rankings for every game; the same combo may appear in both rankings. The illustrative return is based on model-derived fair odds for a $5 hypothetical stake, not an available sportsbook payout or guarantee. It estimates same-game dependencies only from at least 12 aligned historical player outcomes, shrinks uncertain correlations toward zero, and uses a regularized Gaussian dependence model. Where no usable pair evidence exists, it explicitly reports an independence baseline. The separate reproducible 100-run simulation is illustrative, not a guarantee.
- A complete game card contains exactly ten distinct prop IDs. Player-name suffix variants such as “Kenneth Walker” and “Kenneth Walker III” are normalized so the same player is not counted twice.
- If a game does not have ten usable projections, the app reports the actual number available. It never invents legs or pads the card with duplicate selections.
- ESPN player game logs are backfilled one season at a time across the current season and the prior four seasons. The five-season backfill is incremental; the app exposes per-sport coverage so incomplete historical coverage is never presented as complete.
- Projections blend short-, mid-, and long-horizon statistics using adaptive weights learned from rolling-origin errors on older games. Recency-weighted hit rates, sample-size shrinkage and a modest opponent adjustment reduce unsupported confidence. The UI shows the actual estimated line, direction, and modeled projection behind its probability.
- Individual defender assignments, stadium-specific splits and weather/climate adjustments are not yet included; the app does not imply those factors have been researched.
- The versioned prediction ledger stores raw and delivered probabilities before the game begins, grades against completed game logs, and learns only from valid, unique athlete/game/market outcomes. Calibration learns a shrunk residual from at least 20 comparable same-sport, same-market, same-direction outcomes. New-model Brier scores report prediction error prospectively; no historical improvement is claimed until real games settle.
- Player projections, estimated prop lines and fair prices are research estimates, not live Polymarket contracts, market prices or execution quotes. Confirm that the exact player market is listed and eligible for a Polymarket Combo before trading.
- The main builder does not depend on a sportsbook-odds or player-props API. Polymarket contract availability and live Combo pricing are not queried by this research-only build.

## Live game research

Select Live within NBA or NFL to choose an in-progress game. The app requests the public ESPN scoreboard and selected game's player box score approximately every minute while the tab is visible. It uses confirmed observed regulation clock and player totals, combined with the most recent strictly pregame projection and uncertainty. Completed, unsupported, stale, missing, and overtime games are excluded. Live research thresholds and fair modeled returns are hypothetical, not available sportsbook lines. Live conditional probabilities are uncalibrated and exclude crossed lines. If a game lacks ten distinct eligible players, no complete live combination is fabricated.

Each hourly build preserves recent verified pregame baselines in live-baselines.json and reconstructs missing active-game player-market reference baselines using only distinct completed historical games with timestamps strictly before kickoff. Reconstructed references are labeled as such, never recorded as forecasts generated before the game. The model retains saved pregame baselines when available. The build publishes a timestamped verification snapshot of active box scores in live-feed-bootstrap.json. The browser may use that snapshot only while the original observation is fresh; it cannot relabel old data as current. The new play clock and live estimates never change the pregame learning ledger.

## Check an actual line

In the NBA and NFL workspaces, select the game, player, market and side, then enter the line exactly as shown in PrizePicks, DraftKings or Polymarket. The app shows the model's projection, directional difference in stat units, and observed win/push counts across up to 60 completed pregame observations. Model probability is displayed only for the exact published line and side; an alternate-line historical frequency is descriptive rather than a calibrated forecast. Unsupported player markets are not invented. No account connection, live betting execution, or paid odds feed is used.

## Data feeds

### Primary: ESPN public endpoints

ESPN public scoreboard, team-roster and athlete game-log endpoints provide schedules, player identities and recent performance without an API key. GitHub Actions refreshes the ESPN schedule, player forecasts, and hourly combo snapshot once per hour (scheduled at minute 05 UTC, subject to GitHub scheduling delays). Player logs are cached; recent completed games and outstanding outcomes can trigger targeted refreshes. Historical backfill remains incremental to limit free-source requests. The app reads the latest hourly-parlays.json snapshot rather than calling ESPN separately from every user's browser. The snapshot carries source timestamps, estimated joint probabilities, 100-run illustrative simulations, and coverage diagnostics. hourly-parlay-history.json records the first ranked probability and return forecast per game for paper-only grading after actual outcomes settle; subsequent hourly revisions do not multiply the learning sample.

### Optional backup: Statpad

The integration in `scripts/statpad-refresh.mjs` uses Statpad's REST API for NFL/NBA schedules and live scores. Its Free tier advertises 2,500 requests per month with no credit card, but it requires a free account and an API key. The refresh job keeps usage predictable: two schedule requests per hourly run and at most one live box-score request across both leagues per run.

To enable it, create a free Statpad key and add it to GitHub repository Actions secrets as `STATPAD_API_KEY`. The key is only used in the server-side GitHub Actions workflow; it is never exposed in the browser bundle. If the secret is absent, the Statpad step writes a clear “not configured” snapshot and ESPN continues as the no-key source.

## Other pages

- **Quick Draw:** the official NY Open Data archive posts daily, so the app explicitly labels delayed results and links to the actual [official live board](https://nylottery.ny.gov/live-drawings/quickdraw/). The hourly background job pre-registers five research numbers for each upcoming scheduled four-minute drawing for the next two hours, and the open page refreshes the archive approximately once per minute. Predictions are graded only against the exact verified result using the original pre-draw timestamp. A local New Numbers alternate does not alter the published historical record. When the archive is delayed, the optional live-board check accepts an exact past draw number and 20 winning numbers from the visitor, displays a provisional match count, and never includes that entry in official grading or model training. A full catch-up fetch runs on opening or explicitly checking results, and when publication advances by more than one page. The model evaluates heuristics on separate past selection and held-out samples against random chance (1.25 expected matches per five-number selection); there is no proven future edge in a random lottery.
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
node scripts/hourly-parlays-test.mjs
node scripts/smoke-test.mjs
```

The app is a static GitHub Pages site. Generated JSON snapshots are committed by GitHub Actions. ParlayIQ is a research and paper-tracking tool; it does not connect to sportsbook accounts or place wagers.
