# Anti-Pattern: Unscoped Tenant Query

## Description

Querying a tenant-scoped table without filtering on `org_id` — or filtering the outer query but
not the JOIN, or calling a helper that assumes the caller's tenant.

## Why It Breaks

It is a cross-tenant data leak. One camp sees another camp's members, finances, or contact
details. RLS is a backstop, but privileged paths using `dbAdmin` bypass it entirely, so the
application filter is the only control on those paths.

The JOIN variant is the easiest to miss: the outer `WHERE` looks correct while the join pulls rows
from another tenant.

## Wrong

```ts
// leaks across tenants: join matches on shelter id alone
.leftJoin(shelterAssignments, eq(shelters.id, shelterAssignments.shelterId))

// helper silently assumes the caller's tenant
await notifyMember(profileId);

// trusts a denormalised org_id from a joined row
where: inArray(profiles.id, memberProfileIds)
```

## Right

```ts
.leftJoin(
  shelterAssignments,
  and(eq(shelters.id, shelterAssignments.shelterId), eq(shelterAssignments.orgId, orgId)),
)

await notifyMember(profileId, orgId);

where: and(eq(profiles.orgId, orgId), inArray(profiles.id, memberProfileIds))
```

## Related

- [Pattern: Org-Scoped Query](../patterns/org-scoped-query.md)
- [Decision: Multi-Tenancy Model](../../decisions/003-multi-tenancy-model.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
