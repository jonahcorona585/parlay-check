# ParlayCheck

A visual NBA/NFL player-prop research dashboard with live paper-tracking and a separate DraftKings Showdown Captain optimizer.

## Open the app

[Launch ParlayCheck](https://jonahcorona585.github.io/parlay-check/)

GitHub Actions builds and deploys the GitHub Pages site on pushes to `main` and runs the autonomous research/deployment cycle every 10 minutes. The latest successful cycle built the app, published the data snapshots and deployed the Pages artifact. The production smoke test now checks the built JavaScript/CSS, relative GitHub Pages asset paths and all three JSON data feeds before deployment. A separate live-browser rendering check is not currently part of the workflow.

## Dashboard features

- Separate NFL and NBA tabs, with live games shown before upcoming games.
- Numeric player-stat projections, recent L5/L10/L20 history, sample size and model confidence.
- Live game cards with bright-green backgrounds and numeric player-stat progress bars when official in-game stats are available.
- Adjustable displayed parlay size from 1–20 legs (default 10); the same selector controls every NBA, NFL, live, upcoming and featured parlay and stake preview from $1–$1,000 (default $5).
- “Today’s top Parlay” featured mode: separate NBA/NFL selections or one combined selection, the selected number of unique players (default 10) and a fixed $10 paper stake. It reports unavailable rather than inventing or duplicating picks when there are not 10 eligible selections.
- Four most frequent New York State Quick Draw numbers over the trailing 365 days. The calculation refreshes hourly; the state dataset itself is updated by its publisher. Historical frequency is descriptive only and does not improve future lottery odds.
- Paper bankroll, wager, results and model-health metrics. No real-money wagers are placed.

## DraftKings Showdown Captain optimizer

The Showdown page now discovers upcoming NBA and NFL games automatically. There is no required slate selection, manual CSV upload or per-game import step. It lists each upcoming matchup separately, joins the game's official lineup feed, checks player injury status, retrieves recent player game logs for listed starters, applies DraftKings scoring, and ranks Captain + five FLEX projection combinations for every game with enough usable player history.

- NBA: automatic starting-five and injury-report research.
- NFL: automatic QB/RB/WR/TE/K starter and inactive-status research.
- Projection: 50% weighted L5 + 30% weighted L10 + 20% weighted L20.
- Players marked out, inactive or suspended are excluded. Players without at least six completed games are excluded.
- Research is refreshed on the autonomous 10-minute cycle; the DFS research snapshot is cached for up to 18 minutes to preserve the free API request budget.
- Games whose official lineups are not yet available remain visible with a waiting status; the app does not invent starters or player projections.

**DraftKings salary validation:** import the official DraftKings Showdown player-salary CSV for the slate from the Showdown page. The file is parsed and saved in that browser, and player salaries are matched by player name and team. The optimizer applies the 1.5× Captain multiplier to the base salary, then searches valid Captain + five FLEX combinations under the $50,000 cap. Players without a matching imported salary are excluded. Salary files are slate-specific and must be refreshed when using a different slate. DraftKings does not publish a supported general-purpose public salary API; third-party automated salary feeds reviewed for this project require paid usage or rely on undocumented endpoints, so the app does not silently scrape them.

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

[STAT-API's DFS documentation](https://stat-api.com/faq/billing/) was also checked as an additional alternative: complete salary pools require its paid Pro tier. No paid service or undocumented DraftKings scraping endpoint has been added. The editorial and rules references in this table are research references, not live API connections; the separate ten-venue market comparison below is the live market-data request.

## Data and model limits

- Sports market, score, event-stat and player game-log data come from the configured free PropLine API tier. The provider key is stored as a GitHub Actions secret and is never embedded in the browser bundle.
- Player forecasts use recent official game logs and require at least six usable completed games. The current projection model uses recency-weighted samples; probabilities and expected value are estimates, not guarantees.
- The Showdown research page integrates PropLine's ESPN injury reports and NBA official injury designations. Other dashboard forecasts should still be checked against late-breaking news.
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


## Provider configuration

GitHub Actions reads provider credentials from repository Actions secrets. Add `PARLAY_API_KEY` for ParlayAPI and `PROPLINE_API_KEY` for the existing player game-log and research pipeline. Never commit API keys or include them in issue reports. The autonomous workflow reports whether ParlayAPI is configured and runs the player-props connectivity probe when the secret is available.
