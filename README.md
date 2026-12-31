# ParlayIQ

ParlayIQ is a transparent sports research workspace with NBA/NFL research, a user-entered-line builder, a DraftKings Showdown worksheet, Quick Draw chance-baseline tools, and a simulated paper wallet. It is not a sportsbook and does not place wagers.

## Status

This is the ground-up rebuild on `rebuild/parlayiq-clean`. Data feeds and projections are gated. The app labels user-entered values separately from provider quotes. NBA prop forecasts remain unavailable without a rights-cleared source. NFL forecasts require fresh event, participant, and injury-clearance evidence that the current feeds do not provide. There is no eligible prospective forecast sample yet, and no model accuracy result is claimed. Legacy simulated tickets and payout estimates are not carried into the rebuild. No live PrizePicks or DraftKings integration is configured.

## Run and test

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The manual paper builder caps tickets at ten legs. It does not calculate a joint probability or platform payout. The Showdown worksheet uses only user-supplied contest details. Quick Draw displays official rules and historical results as chance-game information, never as a prediction.

See [architecture and hosting](docs/rebuild/architecture.md), [feature plan and baseline inventory](docs/rebuild/feature-plan.md), and [data sources and limitations](docs/data-sources.md).

The browser fetches NFL data through the same-origin `/api/source-proxy` route. Vite mounts that allowlisted proxy during local development. Production hosting must support the included Vercel serverless function in `api/source-proxy.ts`. Static-only GitHub Pages hosting cannot serve that route, so NFL data stays unavailable there. NY Open Data Quick Draw results use the CORS-enabled public endpoint directly.

## Configuration and privacy

No API key is required for the initial version. Do not put provider credentials in a `VITE_*` variable or commit secrets. If a licensed provider is added, keep credentials on a server-side proxy and review that provider's app-display, retention, and model-training terms first. The paper wallet is simulated and local. JSON import/export is explicit and versioned. The legacy import reads known wallet, Quick Draw, and Showdown-salary keys only after a user starts import, and leaves those keys intact. The production website and existing browser storage are outside this branch and remain unchanged.

## Rollback

The original clean-rebuild baseline is existing commit `1f12b2d0a6140bfa26c63613320fc3c5f735a1af`. The published branch descends from the repository's latest main commit at push time and preserves all history. Review or revert this branch without changing `main`. A verified pre-rebuild working-copy archive is stored in the workspace snapshot directory.
