# Anti-pattern: Participant RLS skips parent lifecycle

## Description

Letting a participant read a child record by membership alone when the child copies private details from an admin-only parent, such as a draft event requirement snapshot.

## Why It Breaks

The participant can read the copied title or description even though RLS blocks the parent event. Adding a direct parent-table lookup to the policy may still fail closed when that parent table is admin-only under RLS.

## Fix

Include the parent's visibility state in the child policy through a narrow, tenant-scoped security-definer predicate. Return only the authorization result, use an empty search path, revoke PUBLIC execution, grant only the required browser role, and test participant access against both published and draft parents.

## Related

- [Feature: Event operations](../../intent/feature-event-operations.md)
- [Decision: Browser-session RLS](../../decisions/015-browser-session-rls.md)
- [Pattern: RLS dual client](../patterns/rls-dual-client.md)
- [ADR-128](../../../docs/decisions/128-canonical-organization-events-and-participation.md)

## Status

- **Created**: 2026-10-30
- **Status**: Active
- **Note**: Found while hardening participant visibility for event requirement snapshots.
