# Anti-Pattern: Silent Partial Write

## Description

A multi-step write that persists part of its work and then throws — or issues an `UPDATE` that
matches zero rows and reports success.

## Why It Breaks

The caller is told the operation failed (or succeeded) while the database says otherwise. Both
directions are corruption:

- **Throw after write**: validation that runs *between* writes leaves the first one committed. The
  user retries, and the already-written half is applied twice or conflicts.
- **Zero-row UPDATE**: Postgres does not treat "matched nothing" as an error, so a write against a
  row that was never created silently vanishes while the UI reports success.

Both were real defects in this codebase, found in review on PLA-971.

## Wrong

```ts
// 1. profile is written, THEN the target is validated — a partial cross-table write
if (updatedProfileFields.length > 0) {
  await dbAdmin.update(profiles).set(profileUpdate).where(/* … */);
}
if (updatedCampYearFields.length > 0) {
  if (!scope) throw new ValidationError("No event selected");   // too late
  await dbAdmin.update(memberCampYears).set(campYearUpdate).where(/* … */);
  //                  ^ matches zero rows for a member with no row, and bypasses the shared writer
}
```

## Right

```ts
// One transaction: a failure anywhere rolls back every half.
await dbAdmin.transaction(async (tx) => {
  if (updatedProfileFields.length > 0) {
    await tx.update(profiles).set(profileUpdate).where(/* … */);
  }
  if (updatedCampYearFields.length > 0) {
    // The request's scope, through the shared writer. A missing participation on the event
    // path is thrown inside the transaction, so the profile half rolls back too.
    await writeTravelDates(tx, { orgId, profileId: targetProfileId, scope: input.scope }, campYearUpdate);
  }
});
```

Pin it with a test that asserts **nothing** was written on the failure path, and verify the test
fails against the old ordering — otherwise it proves nothing.

## Related

- [Pattern: Upsert Across Feature Seams](../patterns/upsert-across-feature-seams.md)
- [Pattern: Camp Year Derivation](../patterns/camp-year-derivation.md)
- [Pattern: Field Allowlist Authorization](../patterns/field-allowlist-authorization.md)
- [Decision: Member Groups and Leader Authority](../../decisions/007-member-groups.md)
- [Decision: Canonical event operations](../../decisions/065-canonical-event-operations.md)

## Status
- **Created**: 2026-07-29
- **Updated**: 2026-11-11 (playa-0i3qp.11.5.11: example uses the request scope and the shared writer)
- **Status**: Active
