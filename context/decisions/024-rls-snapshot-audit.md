# Decision: RLS is audited from a database snapshot

## Context

The RLS audit derived what policies exist by regex-parsing migrations. The effective policy set is
computed — a catalog-driven loop enables RLS, 80 `DROP POLICY` statements retract earlier `CREATE`s,
and Realtime publication membership is set outside migrations entirely — so the audit's model had
drifted from the database without failing.

## Decision

`supabase/rls-snapshot.json` is generated from the database, committed, and is what the audit
asserts against. A runtime test fails if it drifts from a freshly migrated database. The generator
and generic audit rules are the `@prokizzle/pg-rls-snapshot` library (ADR-140); PlayaOS config is in
`packages/db/src/__tests__/rls-audit-config.ts`.
See [ADR-082](../../docs/decisions/082-rls-audited-from-a-database-snapshot.md).

## Related

- [Feature: Multi-Tenancy and Org Context](../intent/feature-multi-tenancy.md)
- [Decision: Browser-Reachable RLS Keys on sub](./015-browser-session-rls.md)
- [Anti-Pattern: RLS Keyed on Missing Claim](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md)
- [ADR-082](../../docs/decisions/082-rls-audited-from-a-database-snapshot.md)

## Status
- **Created**: 2026-08-19 (Phase: Build)
- **Status**: Accepted
