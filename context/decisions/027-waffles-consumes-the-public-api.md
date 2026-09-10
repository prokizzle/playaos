# Decision: waffles-admin consumes the public API, not the internal packages

## Context

waffles-admin is merging into PlayaOS as a tenant. The open question was *how* it reaches the
platform: as an in-repo consumer of the internal workspace packages, or as a client of the
published API. [Decision 026](026-waffles-first-party-tenant.md) recorded the former and is wrong.

## Decision

waffles-admin stays its own repository and gets **no direct Supabase connection**. It reaches
PlayaOS entirely over published interfaces:

- **Data** — REST `/api/v1` through the published `@playaos/api-client`, authenticated with a
  server-side **org API key**.
- **Identity** — login delegated to the PlayaOS auth app (`auth.playaos.app`), which redirects back
  to waffles-admin.
- **UI** — the `waffles` token pack for the published `@playaos/ui*` kit.

It imports no `@playa-os/*` internal package, so the namespace rule holds without exception.
Waffles rows still live as `org_id = <waffles>` in the canonical database — this remains a tenant
merge, and only the access path changes.

**Carries a security consequence to design before Phase 2:** an org key acts as the camp, not the
member, so `/api/v1` cannot scope a response to the signed-in user. Per-member authorization becomes
waffles-admin's responsibility, and RLS cannot catch a mistake there.

See [ADR-085](../../docs/decisions/085-waffles-consumes-the-public-api.md).

## Related

- [Decision: Waffles is a First-Party Tenant](026-waffles-first-party-tenant.md) (superseded by this)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Feature: Multi-Tenancy](../intent/feature-multi-tenancy.md)
- [Decision: API Paradigm](010-api-paradigm.md)
- [ADR-085](../../docs/decisions/085-waffles-consumes-the-public-api.md)
- [Waffles ↔ PlayaOS schema and RLS diff](../../docs/plans/waffles-tenant-schema-diff.md)

## Status
- **Created**: 2026-09-10 (Phase: Build)
- **Status**: Accepted
