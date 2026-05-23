# ADR-017: Portal auth workspace package

**Status**: Accepted
**Date**: 2026-05-23
**Context**: The portal extraction work needs the same host-scoped auth helpers in `apps/portal` without keeping a local `@/lib/auth` stub. Portal auth is distinct from platform auth: it resolves the organization from the portal hostname, finds the member profile inside that organization, and builds the role ability for that org.

## Decision

Create `packages/portal-auth` as the workspace package for portal-only authentication helpers.

The package owns:

- host-to-org resolution for portal requests,
- `requirePortalAuth()` and the `requireOrgContext()` compatibility surface,
- `requireAdminContext()` admin role checks,
- portal role helpers that depend on the scoped auth context.

`apps/portal` imports these helpers from `@playa-os/portal-auth` instead of a local `@/lib/auth` implementation.

## Rationale

Keeping portal auth in a package makes the extraction boundary explicit. It avoids duplicating the hostname/org/profile lookup between the root portal code and the extracted `apps/portal` app, while still keeping portal auth separate from the platform and auth-app flows.

The package also keeps the import graph aligned with the extraction plan: app code can depend on `@playa-os/portal-auth`, and the package can depend on shared DB, CASL, and infra packages.

## Consequences

- Portal auth changes now happen in one package instead of local app stubs.
- Tests that import server-only modules need the package-level Vitest alias for the `server-only` shim.
- Public or system code must not use portal auth context implicitly; those paths should accept an explicit `orgId` or use the existing default-org fallback only where a global fallback is intentional.
