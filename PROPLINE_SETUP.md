# Free sports data setup

## Recommended odds + prop feed: PropLine

PropLine currently advertises a free API tier with 1,000 requests per day and no credit card. Its documentation lists NBA and NFL player-prop markets, game schedules, odds from multiple books, player/stat data, and freshness reporting. Verify the provider's current terms and coverage before relying on it.

- Website and free-key signup: https://prop-line.com/player-props-api
- API documentation: https://prop-line.com/docs

The app should use the provider server-side only. Never put the API key in React/browser code or commit it to GitHub.

## Add the key to GitHub

1. Open this repository's **Settings → Secrets and variables → Actions**.
2. Choose **New repository secret**.
3. Name it `PROPLINE_API_KEY`.
4. Paste the API key from PropLine.
5. Save.

No paid plan is required for the planned initial integration. The app must respect free-tier quotas and stop cleanly when rate-limited.

## NBA markets

Start with verified main lines for:
- Points
- Rebounds
- Assists
- Threes
- Steals
- Blocks
- Turnovers
- Points + rebounds + assists

## NFL markets

Start with verified main lines for:
- Passing yards
- Passing touchdowns
- Pass completions
- Interceptions
- Rushing yards
- Rushing touchdowns
- Receiving yards
- Receptions
- Anytime touchdown (only if model and settlement rules support it)

Market availability varies by event, book, and date. The engine must discover the actual available markets and never assume every market exists.

## Important limitation

A free API key provides data access, not a guarantee of complete coverage or an accurate probability model. The app must validate timestamps, book availability, player identity, injury/active status, line freshness, and settlement results. It must not create a bet if it cannot verify five valid legs for that game.
