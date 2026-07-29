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
// 1. profile is written, THEN the year is validated — a partial cross-table write
if (updatedProfileFields.length > 0) {
  await dbAdmin.update(profiles).set(profileUpdate).where(/* … */);
}
if (updatedCampYearFields.length > 0) {
  const year = (await getActiveYear(orgId))?.year;
  if (!year) throw new ValidationError("No active camp year");   // too late
  await dbAdmin.update(memberCampYears).set(campYearUpdate).where(/* … */);
  //                  ^ matches zero rows for a member with no camp-year row
}
```

## Right

```ts
// Resolve everything that can fail BEFORE the first write.
let campYear: number | undefined;
if (updatedCampYearFields.length > 0) {
  campYear = input.year ?? (await getActiveYear(orgId))?.year;
  if (!campYear) throw new ValidationError("No active camp year — arrival/departure can't be set yet.");
}

if (updatedProfileFields.length > 0) {
  await dbAdmin.update(profiles).set(profileUpdate).where(/* … */);
}
// UPSERT so a row that another feature never created is created here.
if (campYear !== undefined) {
  await upsertCampYear(targetProfileId, campYear, orgId, campYearUpdate);
}
```

Pin it with a test that asserts **nothing** was written on the failure path, and verify the test
fails against the old ordering — otherwise it proves nothing.

## Related

- [Pattern: Upsert Across Feature Seams](../patterns/upsert-across-feature-seams.md)
- [Pattern: Field Allowlist Authorization](../patterns/field-allowlist-authorization.md)
- [Decision: Member Groups and Leader Authority](../../decisions/007-member-groups.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
