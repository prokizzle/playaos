# Anti-pattern: Checking out a second connection inside a transaction

## Wrong shape

A transaction holds a connection and a row lock while a helper independently reads through the global client. When the small pool fills, every transaction can wait for another connection that none can release.

```ts
await dbAdmin.transaction(async (tx) => {
  // Lock the applicant through tx...
  const referrer = await findEligibleReferrerByCode(orgId, code); // global dbAdmin checkout
});
```

## Correct shape

Pass the caller’s transaction into the helper; keep the global client as the default for standalone callers.

```ts
await dbAdmin.transaction(async (tx) => {
  const referrer = await findEligibleReferrerByCode(orgId, data.referralCode, tx);
});

export async function findEligibleReferrerByCode(
  orgId: string,
  code: string,
  client: Pick<typeof dbAdmin, "query"> = dbAdmin,
) {
  // The same org/role constraints apply to either client.
  return client.query.profiles.findFirst({ /* scoped predicate */ });
}
```

## Related

- [Feature: Membership Lifecycle](../../intent/feature-membership-lifecycle.md)
- [Pattern: Domain logic](../patterns/domain-logic-in-portal-data.md)
- [Source: Referral helper](../../../packages/db/src/queries/referrals.ts)
- [Source: Member application submission](../../../apps/portal/src/app/api/member/application/route.ts)

## Status

- **Created**: 2026-10-13 (Phase: Learn)
- **Status**: Active
