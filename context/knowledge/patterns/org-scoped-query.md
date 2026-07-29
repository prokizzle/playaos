# Pattern: Org-Scoped Query

## Description

Every tenant-scoped table carries an `org_id`. Every read and write filters on it — including
JOIN conditions and internal helpers, not just the top-level `WHERE`.

## When to Use

Any query touching a tenant-scoped table. This is not optional and has no exceptions in
application code; privileged system paths are the separate concern handled by
[RLS Dual Client](rls-dual-client.md).

## Pattern

1. Take `orgId` from the authenticated context, never from client input.
2. Include `eq(table.orgId, orgId)` in the `WHERE`.
3. Scope **JOIN conditions** too — a join that matches only on a foreign key can pull a row from
   another tenant.
4. Pass `orgId` explicitly into helper functions; never let a helper assume the caller's tenant.
5. Derive the year from camp data, not the server clock (see [Camp Year Derivation](camp-year-derivation.md)).

## Example

Scoping the read even though the membership rows were already filtered — the denormalised
`org_id` on a join row is not trusted on its own:

```ts
// apps/portal/src/app/member/group/page.tsx
const memberProfiles = memberProfileIds.length
  ? await dbAdmin.query.profiles.findMany({
      where: and(eq(profiles.orgId, orgId), inArray(profiles.id, memberProfileIds)),
      columns: { id: true, name: true, email: true, status: true },
    })
  : [];
```

Scoping the **write** as well, so a target id from another tenant cannot be reached even if an
upstream authorization check were loosened:

```ts
// packages/portal-data/src/queries/member-groups-edit.ts
await dbAdmin
  .update(profiles)
  .set({ ...profileUpdate, updatedAt: new Date().toISOString() })
  .where(and(eq(profiles.id, targetProfileId), eq(profiles.orgId, orgId)));
```

## Files Using This Pattern

- `packages/portal-data/src/queries/**` — the domain query layer; every function takes `orgId`
- `apps/portal/src/app/**/page.tsx` — server components resolving `orgId` from context
- `packages/db/src/queries/**` — shared queries

## Related

- [Decision: Multi-Tenancy Model](../../decisions/003-multi-tenancy-model.md)
- [Feature: Multi-Tenancy and Org Context](../../intent/feature-multi-tenancy.md)
- [Anti-Pattern: Unscoped Tenant Query](../anti-patterns/unscoped-tenant-query.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
