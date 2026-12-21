# ParlayCheck

A visual NBA/NFL player-prop research dashboard with live paper-tracking and a separate DraftKings Showdown Captain optimizer.

## Open the app

[Launch ParlayCheck](https://jonahcorona585.github.io/parlay-check/)

GitHub Actions builds and deploys the GitHub Pages site on pushes to `main` and runs the autonomous research/deployment cycle every 10 minutes. The latest successful cycle built the app, published the data snapshots and deployed the Pages artifact. The production smoke test now checks the built JavaScript/CSS, relative GitHub Pages asset paths and all three JSON data feeds before deployment. A separate live-browser rendering check is not currently part of the workflow.

## Dashboard features

- Separate NFL and NBA tabs, with live games shown before upcoming games.
- Numeric player-stat projections, recent L5/L10/L20 history, sample size and model confidence.
- Live game cards with bright-green backgrounds and numeric player-stat progress bars when official in-game stats are available.
- Adjustable displayed parlay size from 1–20 legs (default 5) and stake preview from $1–$1,000 (default $5).
- “Today’s top Parlay” featured mode: separate NBA/NFL selections or one combined selection, exactly 10 unique players and a fixed $10 paper stake. It reports unavailable rather than inventing or duplicating picks when there are not 10 eligible selections.
- Four most frequent New York State Quick Draw numbers over the trailing 365 days. The calculation refreshes hourly; the state dataset itself is updated by its publisher. Historical frequency is descriptive only and does not improve future lottery odds.
- Paper bankroll, wager, results and model-health metrics. No real-money wagers are placed.

## DraftKings Showdown Captain optimizer

The separate Showdown page supports NBA and NFL single-game slates. Import the player/salary CSV for the exact DraftKings contest. It uses the imported CPT/FLEX salary rows, teams and player IDs, matches the pool to recent game-log projections, applies the sport's DraftKings scoring formula and returns up to five high-projection lineups with one Captain, five FLEX players and a $50,000 salary cap. It requires both teams and excludes players without sufficient usable game history.

DraftKings does not provide a documented public self-service salary API; the app does not rely on unofficial internal endpoints. The current-slate CSV import is therefore required. The optimizer ranks projected fantasy points, not tournament-winning probability. It does not yet model complete injury/news, ownership, defensive-unit, kicker-distance or lineup-correlation inputs. Verify the latest slate, salaries, player status and contest eligibility before using a lineup.

Official rules: [NBA Showdown Captain Mode](https://www.draftkings.com/help/rules/nba/showdown-captain-mode) · [NFL Showdown Captain Mode](https://games.draftkings.com/help/rules/nfl/showdown-captain-mode).

## Data and model limits

- Sports market, score, event-stat and player game-log data come from the configured free PropLine API tier. The provider key is stored as a GitHub Actions secret and is never embedded in the browser bundle.
- Player forecasts use recent official game logs and require at least six usable completed games. The current projection model uses recency-weighted samples; probabilities and expected value are estimates, not guarantees.
- There is no verified comprehensive free injury feed integrated. Injury/news context must be checked independently.
- Live scans run every 10 minutes, not tick-by-tick. Live stats and quotes appear only when the provider returns fresh data.
- Combined parlay hit estimates use an independence approximation; real player outcomes can be correlated.
- Quick Draw frequencies describe past draws only and are not predictive.

## Local development

```bash
npm install
npm run dev
npm run build
node scripts/smoke-test.mjs
```

## Deployment and data persistence

The site is static GitHub Pages. GitHub Actions performs the scheduled research/grading and commits the generated JSON snapshots to the repository before publishing the site. This is versioned file persistence, not a transactional database. The app is paper-trading research only; it does not connect to sportsbook accounts, place wagers or spend money.
