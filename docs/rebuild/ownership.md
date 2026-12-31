# Rebuild ownership and checkpoints

| Owner | Workstream | Deliverables |
|---|---|---|
| Jonah | Data contracts, source adapters, validation, projection/settlement/evaluation logic | nflverse adapter and source attribution, Quick Draw chance/data adapter, freshness and identity gates, frozen forecasts, evaluation metrics, adapter/domain tests |
| Dev | Product UI and interaction design | Responsive accessible shell, overview and sport research, manual-line builder, Showdown worksheet, Quick Draw chance view, paper wallet and validated import/export UI, flow/accessibility tests |
| Root | Integration and release safety | Snapshot/branch, shared contracts, persistence boundary, source documentation, CI, cross-layer review, local preview/build verification, branch push and production-state checks |

## Checkpoints

1. **Protection:** verified working-copy archive, clean rebuild branch from the existing main commit, no production changes. Complete.
2. **Architecture:** clean TypeScript/Vite/React tree, normalized contracts, documented source and hosting limits. In progress.
3. **Source and domain:** actual supported data adapter, freshness/identity gates, forecasts, dependence withholding, settlement, and chronological evaluation tests. In progress.
4. **Product flows:** all requested screens, local paper accounting, legacy import/export, keyboard and responsive checks. In progress.
5. **Reviewable build:** run unit, integration, end-to-end, accessibility, typecheck and production build. Verify a separate preview if the connected hosting workflow supports branch-only preview. Production remains unchanged.

Each checkpoint requires test output and a short evidence note. A source or UI state stays unavailable when its data or terms do not pass the relevant gate.
