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

DraftKings does not provide a documented public self-service salary API; the app does not rely on unofficial internal endpoints. The optimizer now enriches its player pool with automatically refreshed ESPN injury data, NBA official injury designations, NBA projected/confirmed starters, and NFL starters/bench/inactives through the existing free PropLine research feed. It excludes confirmed out/inactive players and displays available status context. The research feed is refreshed at most every 18 minutes to preserve the free API request budget. Exact DraftKings slate salaries and CPT/FLEX eligibility still require a licensed current-slate feed; no dependable, free, publicly redistributable NBA+NFL Showdown salary API was verified. The CSV remains a fallback for the salary pool only, not the player research. The optimizer ranks projected fantasy points, not tournament-winning probability. Verify the latest slate, salaries, player status and contest eligibility before using a lineup.

Official rules: [NBA Showdown Captain Mode](https://www.draftkings.com/help/rules/nba/showdown-captain-mode) · [NFL Showdown Captain Mode](https://games.draftkings.com/help/rules/nfl/showdown-captain-mode).

## Showdown research source comparison

Ten online sources were reviewed for slate data, player history, projections, injuries, and contest rules. They are not treated as ten equally reliable votes:

| Source | Best use | Access / decision |
|---|---|---|
| [PropLine API](https://prop-line.com/docs) | Player game logs, play-by-play, lineup changes, ESPN injury reports and NBA official injury designations | Free feed already configured; now integrated for injury and lineup context |
| [NBA official injury report](https://www.nba.com/players/injury-report) | NBA availability and official status | Highest-priority NBA injury authority; also included in PropLine's injury response |
| [DraftKings NBA Showdown rules](https://www.draftkings.com/help/rules/nba/showdown-captain-mode) | Captain multiplier, salary cap, six-player roster and scoring | Official contest rules; used for lineup validation and scoring |
| [NFL.com player statistics](https://www.nfl.com/stats/player-stats/) | NFL player production and season context | Official reference; use to verify unusual player-stat discrepancies |
| [RotoWire NFL projections](https://www.rotowire.com/football/projections.php) | Independent NFL projection and role context | Editorial cross-check; not treated as a free licensed API feed |
| [RotoWire NBA injury report](https://www.rotowire.com/basketball/injury-report.php) | Secondary NBA injury/news check | Editorial cross-check; official NBA report takes precedence |
| [RotoBaller NFL matchup ratings](https://www.rotoballer.com/updated-start-sit-chart-week-5-matchups-for-all-games-2026/1961869) | Matchup and role commentary | Secondary editorial context; not a machine-readable salary feed |
| [FTN Fantasy](https://ftnfantasy.com/) | Player news, usage/role changes and team context | Secondary news validation; not a verified free DFS salary API |
| [SportsDataIO NBA coverage](https://sportsdata.io/developers/coverages/nba) | DraftKings slate salaries, projections, injuries and fantasy scoring | Strong structured feed, but real production data is paid; excluded from free integration |
| [BALLDONTLIE NBA DFS API](https://nba.balldontlie.io/) | DraftKings slates, draftables, salary and roster-slot data | Structured feed, but DFS endpoints require GOAT paid tier; excluded |

[STAT-API's DFS documentation](https://stat-api.com/faq/billing/) was also checked as an additional alternative: complete salary pools require its paid Pro tier. No paid service or undocumented DraftKings scraping endpoint has been added. Ten-source research is a comparison framework, not a claim that all ten are live API connections. The app only labels a source as integrated when its data is actually retrieved.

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
