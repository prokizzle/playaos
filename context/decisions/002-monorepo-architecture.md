# Decision: Monorepo Architecture

## Context

Several deployable surfaces (marketing site, camp portal, platform console, auth app, API) share
domain logic, database schema, auth, and UI components. Duplicating any of those across
repositories would let them drift.

## Decision

A single pnpm workspace with three groups:

- `apps/` — deployable Next.js apps: `portal`, `platform`, `auth`, `docs`, `status`
- `packages/` — shared libraries: `db`, `portal-auth`, `portal-data`, `portal-infra`, `portal-ui`, `casl`, `queue`, `shared`, the UI kit tiers, and published SDKs
- `services/` — backend services: `api`, `workers`, `ai`

Two npm scopes, deliberately distinct: **`@playaos/*`** (no hyphen) for published/public packages
(`ui`, `ui-default`, `ui-kit`, `sdk`, `api-client`, `mcp`, `embed-sdk`), and **`@playa-os/*`**
(hyphen) for internal workspace packages (`db`, `portal-*`, `shared`, `auth`).

Domain logic lives in `@playa-os/portal-data`; every delivery surface is a thin adapter over it.

## Rationale

Keeping domain logic in one package and treating REST, embed, and the portal as adapters means a
rule like "a group leader may only edit these fields" is enforced once, no matter which surface
the request arrives through. That property is the main reason for the structure.

The scope split marks the trust boundary: `@playaos/*` is published and externally consumed, so it
carries compatibility obligations that internal packages do not.

## Alternatives Considered

Polyrepo was not chosen; no record of the deliberation exists in the codebase. The near-identical
scope names are a known ergonomic cost — easy to mistype at import time — accepted in exchange for
the published/internal distinction being visible in every import line.

## Outcomes

Workspace packages must be built before consumer typechecks resolve their types
(`pnpm build:packages`). `services/api` avoids this via `transpilePackages`.

## Related

- [Project Intent](../intent/project-intent.md)
- [Decision: Tech Stack](001-tech-stack.md)
- [Decision: API Paradigm](010-api-paradigm.md)
- [Decision: Schema Domain Exports](012-schema-domain-exports.md)
- [Decision: Package Boundaries](013-package-boundaries.md)
- [Pattern: Domain Logic in portal-data](../knowledge/patterns/domain-logic-in-portal-data.md)
- [Pattern: Schema Domain Imports](../knowledge/patterns/schema-domain-imports.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.

## Camp website extension

[Decision: Camp sites share the workspace](046-camp-sites-workspace.md) adds independently deployed branded consumers while retaining the authenticated API boundary.
