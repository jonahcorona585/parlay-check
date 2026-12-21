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
