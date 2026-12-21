# ParlayCheck — Autonomous Sports Betting Simulator

A paper-trading research app for NBA and NFL player-prop parlays.

## Core rules
- One five-leg parlay for every eligible NBA/NFL game.
- Exactly $5 simulated stake per game.
- No real-money betting or sportsbook account access.
- Show each leg, sportsbook line, odds, model probability, combined odds, estimated payout, and estimated net profit.
- Never fabricate a player, market, line, odds, injury status, or result.
- If fewer than five independently verified eligible legs are available for a game, mark it **NO BET — insufficient verified markets**. Do not silently reduce the leg count.
- Grade bets only after official results are available. Preserve immutable prediction snapshots so historical picks cannot be rewritten.
- Track bankroll, total stake, payouts, profit/loss, ROI, parlay record, leg-level accuracy, calibration, and sport/market splits.
- Retrain or adjust model weights only from settled historical outcomes; retain a baseline model and record every model version.

## Data integrity
The app separates schedule/results data from sportsbook market data. ESPN's public scoreboard endpoints may be used for schedule and results discovery, but they are not sportsbook odds or prop-line sources. Player props and current odds require a supported odds provider and a configured API key. Missing or stale market data must produce NO BET, never invented lines.

## Local development
```bash
npm install
npm run dev
```

## Configuration
Copy `.env.example` to `.env` and configure the provider keys described there. Never commit secrets. GitHub Actions secrets should be used for scheduled runs.

## Deployment status
This repository is the project source. It is not live or autonomously operating until data-provider credentials, persistent storage, and a deployment target are configured and tested. GitHub Actions can run scheduled research/grading jobs, but a static GitHub Pages site alone cannot securely store API keys or provide a durable transactional database.


## Prediction and pricing methodology

The free-tier engine currently uses full-game two-way player props from DraftKings, FanDuel, BetMGM, BetRivers, Bovada, and Pinnacle only. It requires both Over and Under prices, a fresh market timestamp, one or more approved books on the same player/market/line, and a usable market-implied probability. Candidates are ranked by estimated expected value, then probability; the model does not pretend a negative-edge market is positive. It rejects extreme quoted prices and does not treat DFS pick'em prices or exchange contracts as sportsbook odds.

The initial probability is a de-vigged multi-book consensus. After a tracked leg settles from an official free box score, the engine updates a probability-bucket calibration record and shrinks future estimates toward that observed history. This is a small-sample calibration mechanism, not proof of predictive advantage. The app does not currently incorporate a complete injury feed or paid player trend/history endpoint; it must not imply that it has done so.

Combined five-leg odds and hit probability are independent-leg approximations. Same-game correlations can materially alter both. The app does not claim a true sportsbook SGP price. It paper-trades $5 per eligible game, and marks games NO BET when fewer than five qualified legs can be found. Expected value is shown transparently, including negative estimates; ranking by EV does not guarantee a positive edge.


## New York Quick Draw panel
The dashboard shows the four most frequent Quick Draw numbers over the trailing 365 days, ranked by the number of draws in which each number appeared. The calculation uses the New York State Open Data dataset **Lottery Quick Draw Winning Numbers: Beginning 2013**. GitHub Actions refreshes the published calculation hourly (the underlying state dataset is updated daily). Frequencies are descriptive history only; they do not predict the next draw or improve the probability of any number.

## Live in-game paper picks
The autonomous cycle now runs every 10 minutes. It separately scans NBA and NFL games marked live by PropLine, reads the current score/period/clock feed, and only considers approved-book player-prop quotes from bookmakers actively pricing the game in-play, with fresh last-seen timestamps. One live player-stat snapshot per sport per cycle is added where quota allows; score and clock context is recorded for every detected live game. Bookmakers flagged as pregame-only are excluded, both Over and Under quotes must be present and fresh (within 10 minutes), and a live slip is recorded only when one to five distinct-player legs qualify. Otherwise the game is recorded as **NO LIVE BET** and can be reconsidered on the next cycle. A live snapshot is immutable once recorded; live slips are graded from the same official event stats feed after the game is final. Live and pregame bets are stored separately and both count toward the paper bankroll.

The free PropLine odds, scores, event stats, and player game-log endpoints are used; no paid history, trend, or live streaming tier is required. The 15-minute GitHub Actions cadence is not tick-by-tick live trading. Market prices themselves are sourced from PropLine's in-play feed, and the game-state score/clock is captured at each scan. Provider quota is monitored in each run.

## Data refresh
- Sports odds and game-state scans: every 10 minutes.
- Quick Draw frequency calculation: at most once per hour, based on the trailing 365 days.
- Official stats grading: checked at most hourly per open event to limit free API usage.


## Player-prop prediction model
The dashboard now displays a specific numeric forecast for every player/stat leg (for example, 24.6 points or 6.8 rebounds). The number is not rounded from a sportsbook line. The engine retrieves the player's recent official box-score game log from PropLine's free `/players/{player}/games` endpoint and calculates a weighted forecast from the last 5, 10 and 20 games. It applies a capped adjustment when recent playing time differs from the player's longer recent baseline and blends in head-to-head results only when at least three prior games against that opponent are available. The model estimates uncertainty and the chance of landing on each side of the current market price from the player's own recent stat distribution. Picks without at least six usable historical games are skipped.

The sportsbook feed is used separately for current price comparison and paper-bet execution; it does not supply the numeric projection. Live cards adjust the full-game forecast using the current official player stat snapshot and game clock when both are available. Each forecast records its method, sample size, last-5/10/20 averages, matchup sample and confidence label. The model is a transparent statistical forecasting system, not a guarantee and not a claim of human-level certainty. No reliable free injury-status feed is currently integrated, so injury news is not represented as verified model input.

## DraftKings Showdown Captain optimizer

The dashboard includes a separate NBA/NFL Showdown optimizer. DraftKings' official rules require one Captain plus five FLEX/UTIL players, a $50,000 salary cap, players from both teams, and 1.5x Captain salary and fantasy points. NBA and NFL use their own scoring tables; the app applies those scoring formulas to the same PropLine player game-log cache used by the player-prop model.

DraftKings does not provide a documented public self-service DFS salary API. Unofficial internal endpoints are not used because their availability and terms are uncertain. Import the current salary/player CSV exported from the exact DraftKings Showdown slate. The optimizer reads player IDs, CPT/FLEX salaries, team, position and game information locally in the browser. It matches player names to the app's verified game-log projections, excludes players without at least six completed games and generates the top five salary-cap-valid combinations. It requires both teams in every lineup. No salaries or player projections are invented.

The optimizer ranks by projected DraftKings fantasy points, not a claimed probability of winning a tournament. Its current projection is a recency-weighted average (50% L5, 30% L10, 20% L20) of DraftKings fantasy points calculated from official game logs. The model does not yet have complete injury/news, ownership, defensive-unit, kicker-distance or correlation inputs; players without a usable verified projection are excluded. Recheck the current player pool and late news before entering a contest. This is a research estimate, not a guaranteed winning lineup.

Official scoring/rules: [NBA Showdown Captain Mode](https://www.draftkings.com/help/rules/nba/showdown-captain-mode) · [NFL Showdown Captain Mode](https://games.draftkings.com/help/rules/nfl/showdown-captain-mode) · [Showdown overview](https://support.draftkings.com/dk/en-us/game-style-showdowns-overview?id=kb_article_view&sysparm_article=KB0010694).
