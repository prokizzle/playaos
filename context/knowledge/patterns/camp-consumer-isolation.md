# Pattern: Independently deployed camp consumers

## Description
Camp websites share source context and public-contract packages without sharing privileged data access or app-specific test aliases.

## When to Use
Maintain Wafflecamp or build the BRC portal alongside API/UI changes.

## Pattern
Use published-scope workspace packages. Resolve each site's `@/` alias in its own runner. Root Vitest excludes both sites; CI invokes app scripts using pnpm filters. App-only changes, including accompanying documentation updates, run the selected app; other paths conservatively check all consumers, including HTTP contracts absent from package imports.

Shared UI packages declare the table implementation used for local compilation as a development dependency as well as advertising consumer peer ranges. This prevents pnpm from auto-installing a second table minor whose recursive generic declarations are incompatible with the apps’ version.

Repository-wide sweeps for privileged helpers must respect this ownership boundary: a frozen camp adapter named `sendPush` is not PlayaOS’s multi-tenant helper. Keep the canonical org-scoping guard on core sources and enforce the camp internal-import guard separately.

## Example
From `apps/brc-pickleball-club/package.json`:

```json
{
  "dependencies": {
    "@playaos/api-client": "workspace:*",
    "@playaos/ui": "workspace:*"
  }
}
```

The CI command keeps the Wafflecamp runner's working directory and alias local:

```sh
pnpm --filter @playa-os/wafflecamp run test
```

## Files Using This Pattern
- [Wafflecamp manifest](../../../apps/wafflecamp/package.json) — public workspace contracts and independent app scripts.
- [BRC manifest](../../../apps/brc-pickleball-club/package.json) — separate deployment with the same contract boundary.
- [CI selector](../../../scripts/ci/camp-scope.mjs) — conservative change selection.
- [Boundary guards](../../../scripts/ci/camp-boundaries.test.mjs) — prevent internal package imports.

## Related
- [Decision: Camp sites share the workspace](../../decisions/046-camp-sites-workspace.md)
- [Feature: Branded camp websites](../../intent/feature-camp-websites.md)

## Status
- **Created**: 2026-10-22
- **Status**: Active
