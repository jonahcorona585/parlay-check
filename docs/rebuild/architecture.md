# ParlayIQ rebuild architecture

## Stack

- TypeScript, React, and Vite for the browser application, with a small same-origin serverless source proxy for NFL data.
- Provider-specific adapters normalize remote payloads into `src/domain/contracts.ts`.
- Domain modules own projection gates, evaluation, dependence handling, settlement, and wallet accounting.
- Browser persistence is limited to the simulated wallet, preferences, and user-entered records. Export/import uses a versioned JSON envelope and validation.
- Vitest and Testing Library cover unit and integration behavior. Playwright covers main workflows and keyboard/accessibility checks. GitHub Actions runs reproducible build and tests on the rebuild branch and pull requests. No workflow deploys production.

## Data flow

1. The browser requests NFL release assets through `/api/source-proxy`. The proxy maps a strict source ID allowlist to fixed nflverse release URLs, omits credentials, and returns no arbitrary upstream URL. NY Open Data is requested directly because its public SODA API returns CORS headers. Adapters return provenance, provider update time, checked time, and normalized IDs.
2. Domain validation checks event/player/team identity, UTC start time, exact roster week/game type, participation and event-linked injury clearance, market semantics, quote provenance, freshness, and conflicting inputs. Historical player stats are admitted only when joined to a final schedule event.
3. A forecast can be frozen only with a pre-event exact line and fresh source evidence. It is unavailable when any gate fails. The app currently has no eligible forecast because current roster participation and injury clearance cannot be verified.
4. A model outcome is eligible only after the event completes and provider outcome provenance is updated and checked after event start. Manual wallet settlements stay separate and do not enter model evaluation.
5. Evaluation reports settled and pending sample sizes, calibration, Brier score, uncertainty, and baseline only when prospective records and verified outcomes exist. Parlay probability is withheld when dependence evidence is insufficient.
6. Paper-wallet settlement updates pending stake and realized balance without creating or implying a real wager.

## Hosting and setup

Vite mounts the source proxy locally at `/api/source-proxy`. Production builds include `api/source-proxy.ts` for Vercel serverless hosting. A production host must serve that route from the same origin as the app. Static-only hosting, including GitHub Pages without an external same-origin function, cannot serve NFL data and the app will show that source as unavailable. The proxy accepts GET requests for explicitly allowlisted nflverse assets only and sends no provider credentials. NY Open Data Quick Draw does not use the proxy. Production remains on its current deployment until a reviewed pull request and separate production release decision.

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run test:e2e
```
