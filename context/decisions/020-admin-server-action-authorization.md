# Decision: Authorization for admin server actions

## Context

Admin Server Actions must not rely on living under `/admin` or on the admin
layout. Middleware and layout are not action auth boundaries; `dbAdmin` bypasses
RLS; `requireAdminContext` admits scoped admins.

## Decision

Every exported action under `apps/portal/src/app/admin/**` asserts authorization
before any query, using the existing three tiers (`requireAdminContext`,
`hasAdminRole`, `requireFullAdminContext`). Remediation is sequenced by severity.
See [ADR-077](../../docs/decisions/077-admin-server-action-authorization.md) and
the [remediation spec](../../docs/superpowers/specs/2026-08-12-admin-action-authorization-design.md).

## Related

- [Feature: Authentication and Access Control](../intent/feature-authentication.md)
- [Pattern: Server Action Authorization](../knowledge/patterns/server-action-authorization.md)
- [Decision: Authentication Provider](./004-authentication.md)
- [ADR-077](../../docs/decisions/077-admin-server-action-authorization.md)

## Status
- **Created**: 2026-08-12 (Phase: Build)
- **Status**: Accepted
