# Decision: Waffles is a first-party tenant, not an API-key consumer

## Context

waffles-admin is the app PlayaOS was ported from, still running its own Supabase project and
reaching it through `supabase-js`/PostgREST. Merging it into PlayaOS needs a stance on *how* it
talks to the platform — as an internal consumer of the workspace packages, or as an external API
client like any third party.

> **Superseded 2026-09-10** by [Decision 027](027-waffles-consumes-the-public-api.md) /
> [ADR-085](../../docs/decisions/085-waffles-consumes-the-public-api.md): waffles-admin gets no
> direct Supabase connection and consumes the published `/api/v1` instead of the internal packages.

## Decision

waffles-admin becomes a first-party tenant: its rows live as `org_id = <waffles>` in the canonical
PlayaOS database, and its server code consumes `@playa-os/portal-data`, `@playa-os/db` and
`@playaos/ui*` directly, once the app moves into the monorepo. It keeps its own UI — this is not a
re-skin of `apps/portal`.

Rejected: a rewrite onto `pk_live_*` + `/api/v1`; re-skinning `apps/portal`; and publishing the
internal `@playa-os/*` packages to npm as a workaround. The published `@playaos/api-client` /
`@playaos/sdk` stay the path for wafflecamp-mobile and genuine third parties.

See [ADR-084](../../docs/decisions/084-waffles-is-a-first-party-tenant.md).

## Related

- [Feature: Multi-Tenancy](../intent/feature-multi-tenancy.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Pattern: Domain Logic in portal-data](../knowledge/patterns/domain-logic-in-portal-data.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- [Decision: Multi-Tenancy Model](003-multi-tenancy-model.md)
- [Decision: Package Boundaries](013-package-boundaries.md)
- [ADR-084](../../docs/decisions/084-waffles-is-a-first-party-tenant.md)
- [Waffles ↔ PlayaOS schema and RLS diff](../../docs/plans/waffles-tenant-schema-diff.md)

## Status
- **Created**: 2026-09-10 (Phase: Build)
- **Status**: Superseded by [Decision 027](027-waffles-consumes-the-public-api.md)
