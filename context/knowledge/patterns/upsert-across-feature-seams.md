# Pattern: Upsert Across Feature Seams

## Description

When a write targets a row that a *different* feature is responsible for creating, upsert — do
not assume the row exists.

## When to Use

Any write to a table whose rows are created elsewhere, especially across slices of a feature built
incrementally.

## Pattern

A bare `UPDATE` matching zero rows is **not an error** in Postgres. If the row was never created,
the write silently does nothing and the caller reports success.

Use the table's existing upsert helper where one exists — it already encodes the correct conflict
target — rather than hand-rolling `onConflictDoUpdate` at the call site.

## Example

A member ingested by the group-leader flow has a profile and a membership but no camp-year row.
The original `UPDATE` matched nothing and discarded the leader's edit while the UI reported
success:

```ts
// packages/portal-data/src/queries/member-groups-edit.ts
// UPSERT, not UPDATE: a member ingested in Slice 2 has a profile + membership but NO
// camp-year row yet, so a bare UPDATE matches zero rows and silently discards the edit.
await upsertCampYear(targetProfileId, campYear, orgId, campYearUpdate);
```

The helper owns the conflict target:

```ts
// packages/portal-data/src/queries/camp-years.ts
.onConflictDoUpdate({
  target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId],
  set: { ...fields, updatedAt: new Date().toISOString() },
})
```

## Files Using This Pattern

- `packages/portal-data/src/participation/write.ts` — `writeAnnualMirror` (replaced `upsertCampYear`, playa-0i3qp.11.5.9)
- `packages/portal-data/src/queries/member-groups-edit.ts` — consumer
- `packages/portal-data/src/queries/member-groups-ingest.ts` — `onConflictDoUpdate` on re-add

## Related

- [Decision: Member Groups and Leader Authority](../../decisions/007-member-groups.md)
- [Anti-Pattern: Silent Partial Write](../anti-patterns/silent-partial-write.md)
- [Pattern: Camp Year Derivation](camp-year-derivation.md)

## Status
- **Created**: 2026-07-29
- **Status**: Active
