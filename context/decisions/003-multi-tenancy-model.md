# Decision: Multi-Tenancy Model

## Context

Many independent camps share one deployment. Camp data must be strictly isolated, and a bug in
one query must not be able to expose another camp's roster or finances.

## Decision

Shared-database, shared-schema multi-tenancy with `org_id` on every tenant-scoped table, enforced
at three layers:

1. **Routing** — the portal resolves the org from the subdomain host in middleware, not from a
   client-supplied value or a JWT claim (ADR-024).
2. **Application** — every query filters on `org_id`, including JOIN conditions and internal helpers.
3. **Database** — Postgres Row-Level Security policies read Supabase JWT claims (ADR-002, ADR-013).

Two database clients exist: `dbAdmin` bypasses RLS for system work, and `dbRls` runs queries as a
restricted role with claims injected so policies fire.

## Rationale

Defense in depth. Application-level `org_id` filtering is the primary control but is only as good
as the least careful query; RLS is a backstop that holds even when a query forgets its filter.

Resolving the org from the host rather than the token means a token issued for one camp cannot be
replayed against another — the boundary is established before any data is read.

A database per tenant would give stronger isolation but makes migrations, cross-camp platform
features, and cost untenable at this scale.

## Alternatives Considered

Database-per-tenant and schema-per-tenant were not adopted; the reasoning is inferred from the
implementation rather than documented. RLS-only (no application filtering) is not viable because
privileged paths — webhooks, cron, background jobs — legitimately run without a user context.

## Outcomes

`dbAdmin` bypasses RLS by design, so its use is auditable (`grep "dbAdmin"`). The legacy
unscoped `db` export was removed in PLA-476 to force an explicit choice at every call site.

Realtime policies that keyed only on `current_org_id()` were deny-all for browser sessions
(PLA-977/978); browser-reachable RLS must key on `sub` — see
[Decision: Browser-Reachable RLS](015-browser-session-rls.md).

Global Burning Man reference tables are an explicit **non-tenant** exception (no `org_id`) —
see [Decision: Burning Man Search](014-bm-search-and-embeddings.md).

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: Multi-Tenancy and Org Context](../intent/feature-multi-tenancy.md)
- [Feature: Authentication and Access Control](../intent/feature-authentication.md)
- [Feature: Playa Reference Data](../intent/feature-playa-reference-data.md)
- [Decision: Authentication Provider](004-authentication.md)
- [Decision: Browser-Reachable RLS Keys on sub](015-browser-session-rls.md)
- [Decision: Burning Man Search and Embeddings](014-bm-search-and-embeddings.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- [Anti-Pattern: Unscoped Tenant Query](../knowledge/anti-patterns/unscoped-tenant-query.md)
- [Anti-Pattern: RLS Keyed on Missing Claim](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md)
- ADRs: [002](../../docs/decisions/002-supabase-rls-auth.md), [013](../../docs/decisions/013-drizzle-rls-enforcement.md), [024](../../docs/decisions/024-portal-session-org-resolution-by-host.md), [061](../../docs/decisions/061-rls-for-browser-sessions-must-key-on-sub.md), [063](../../docs/decisions/063-public-reference-tables-not-tenant-scoped.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
