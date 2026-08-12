# Decision: SELECT-only tables revoke client write grants

## Context

Parity issue PLA-1056 pointed at waffles #580 (fix three PERMISSIVE write RLS
policies). PlayaOS never had those policies — the tables are SELECT-only for
browser roles and writes go through the privileged client.

## Decision

REVOKE INSERT/UPDATE/DELETE/TRUNCATE on `shift_signups`, `shelter_assignments`,
and `push_queue` from `anon`/`authenticated` so grants match SELECT-only intent.
Do not recreate the waffles write policies. See
[ADR-076](../../docs/decisions/076-select-only-write-revokes.md).

## Related

- [Feature: Authentication and Access Control](../intent/feature-authentication.md)
- [Feature: Multi-Tenancy and Org Context](../intent/feature-multi-tenancy.md)
- [Decision: Browser-Reachable RLS Keys on sub](./015-browser-session-rls.md)
- [Decision: Multi-Tenancy Model](./003-multi-tenancy-model.md)
- [ADR-013 Drizzle RLS](../../docs/decisions/013-drizzle-rls-enforcement.md)
- [ADR-076](../../docs/decisions/076-select-only-write-revokes.md)

## Status
- **Created**: 2026-08-12 (Phase: Build)
- **Status**: Accepted
