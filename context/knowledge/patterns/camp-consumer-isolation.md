# Pattern: Independently deployed camp consumers

## Description
Camp websites share source context and public-contract packages without sharing privileged data access or app-specific test aliases.

## When to Use
Maintain Wafflecamp or build the BRC portal alongside API/UI changes.

## Pattern
Use published-scope workspace packages. Resolve each site's `@/` alias in its own runner. Root Vitest excludes both sites; CI invokes app scripts using pnpm filters. App-only changes, including accompanying documentation updates, run the selected app; other paths conservatively check all consumers, including HTTP contracts absent from package imports.

Shared UI packages declare the table implementation used for local compilation as a development dependency as well as advertising consumer peer ranges. This prevents pnpm from auto-installing a second table minor whose recursive generic declarations are incompatible with the apps’ version.

Repository-wide sweeps for privileged helpers must respect this ownership boundary: a frozen camp adapter named `sendPush` is not PlayaOS’s multi-tenant helper. Keep the canonical org-scoping guard on core sources and enforce the camp internal-import guard separately.

## Identity at the API boundary

Bound BRC's identity lookup with an abort signal. A transient lookup or token
refresh failure is retryable unavailability, not proof of invalid credentials.
Protected HTTP boundaries return uncached 503 responses with `Retry-After`;
server guards propagate a typed unavailable error. Preserve rotated/exchanged
encrypted credentials when a subsequent identity read fails, without granting
access until verification succeeds. Explicit credential/membership refusals
still take the denied/sign-in path. Refresh tokens within a 60-second margin
when renewal credentials exist; a first identity 401 may renew and reverify once.
Do not retry 403/404 or repeatedly renew a rejected replacement token.

BRC resolves the acting profile through `resolveMemberClaims(accessToken)` in `lib/playaos/verify.ts`, which calls `playaos.withMember(accessToken).members.get("me")` and checks the returned camp and role. Session guards expose a fresh `ctx.client` for each request. Use `ctx.claims.profileId` for camp records; never a decoded auth subject, and never mutate a cached client to bind a token. The app test runner aliases the public API client to its workspace source so tests cannot silently use stale built output.

## Member shift transport

Use the request-bound client for BRC schedule reads and its verified profile ID
for own signup projections. Preserve the selected self-action protocol in host
server actions: the embed path supports waitlisting, while mobile member actions
reject full shifts. A blanket conversion of `members.shifts.signup` to a bound
client can select the administrator assignment route instead. Shared controls
receive action callbacks and canonical state, never a credential or raw auth subject.

See [self-signup transport](../anti-patterns/self-signup-via-admin-assignment.md)
and [shift intent](../../intent/feature-shifts-and-labor.md).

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
- [BRC member shifts](../../../apps/brc-pickleball-club/context/intent/feature-member-shifts.md)
- [Decision: Shared portal components](../../decisions/058-shared-camp-portal-components.md)
- [Decision: BRC identity](../../decisions/047-brc-api-identity.md)
- [Decision: Camp sites share the workspace](../../decisions/046-camp-sites-workspace.md)
- [Feature: Branded camp websites](../../intent/feature-camp-websites.md)

## Status
- **Created**: 2026-10-22
- **Status**: Active
