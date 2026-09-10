# Feature: Multi-Tenancy and Org Context

## What

One PlayaOS deployment serves many independent camps. Each camp gets its own branded space with
its own members, settings, content, and data, reachable at its own web address.

A person can belong to more than one camp, and their experience of each camp is separate — being an
administrator of one camp grants nothing in another.

## Why

Camps are independent organizations that happen to share software. A camp's roster, finances, and
member data are private to that camp, and leadership expects that boundary to be absolute.

Running one system per camp would not be viable to operate or afford, so the isolation has to hold
inside a shared deployment rather than around it.

## Acceptance Criteria

- [ ] Each camp is reachable at its own address and shows only its own data
- [ ] A member of one camp cannot see another camp's members, finances, or content
- [ ] A person can hold separate memberships in multiple camps without them interacting
- [ ] Camp administrators can only administer camps they belong to

## Related

- [Project Intent](project-intent.md)
- [Decision: Multi-Tenancy Model](../decisions/003-multi-tenancy-model.md)
- [Decision: Browser-Reachable RLS Keys on sub](../decisions/015-browser-session-rls.md)
- [Decision: RLS is Audited from a Database Snapshot](../decisions/024-rls-snapshot-audit.md)
- [Decision: Waffles Consumes the Public API](../decisions/027-waffles-consumes-the-public-api.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- [Anti-Pattern: Unscoped Tenant Query](../knowledge/anti-patterns/unscoped-tenant-query.md)
- [Anti-Pattern: RLS Keyed on Missing Claim](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active (already implemented)
