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

Use the table's existing write helper where one exists. It already encodes the correct conflict
target and lock order, so do not hand-roll `onConflictDoUpdate` at the call site. For member
participation the helper is the shared writer `writeParticipation`
([ADR-128](../../../docs/decisions/128-canonical-organization-events-and-participation.md),
[ADR-132](../../../docs/decisions/132-event-scope-on-published-contracts.md)). Its `create` option
is the status a missing event participation is created with: a participation mode such as
`"approved"` (created as `confirmed`) or `"pending"`. `create: false` never creates one and does not
throw: the event side comes back as `{ status: "skipped", reason: "no_participation" }`.

So a caller that passes `create: false` must check `result.event` itself, inside the same
transaction, and throw when the write did not land. Otherwise the transaction commits and the UI
reports success for an edit nobody stored.

## Example

A member ingested by the group-leader flow has a profile and a membership but no participation yet.
The original bare `UPDATE` matched nothing and discarded the leader's edit while the UI reported
success. The edit now goes through the shared writer with the request's scope:

```ts
// packages/portal-data/src/queries/member-groups-edit.ts (writeTravelDates)
const result = await writeParticipation(tx, target, patch, { create: false });
if (!("eventId" in target.scope)) return;
const registered =
  result.event.status === "written" && (await isVisibleParticipation(tx, target.orgId, result.event.participationId));
if (!registered) {
  // Thrown inside the transaction, so nothing commits.
  throw new ValidationError(`${await memberName(tx, target.orgId, target.profileId)} isn't registered for this event`);
}
```

A writer that may create the participation passes the mode instead, as application approval
(`approval-participation.ts`) and member provisioning (`provision.ts`) do:
`writeParticipation(tx, target, patch, { create: "approved" })`.

On the `{ year }` path the writer upserts the annual row. On the participation path the annual compatibility mirror
(`member_camp_years`) is written by `writeAnnualMirror`, which owns its conflict target:

```ts
// packages/portal-data/src/participation/write.ts
.onConflictDoUpdate({
  target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId],
  set: { ...fields, updatedAt },
})
```

## Files Using This Pattern

- `packages/portal-data/src/participation/write.ts`: `writeParticipation`, plus `writeAnnualMirror`, the participation path's writer of the mirror (playa-0i3qp.11.5.9; `upsertCampYear` is gone)
- `packages/portal-data/src/queries/member-groups-edit.ts`: consumer
- `packages/portal-data/src/queries/member-groups-ingest.ts`: `onConflictDoUpdate` on re-add

## Related

- [Decision: Member Groups and Leader Authority](../../decisions/007-member-groups.md)
- [Decision: Canonical event operations](../../decisions/065-canonical-event-operations.md)
- [Anti-Pattern: Silent Partial Write](../anti-patterns/silent-partial-write.md)
- [Pattern: Camp Year Derivation](camp-year-derivation.md)

## Status
- **Created**: 2026-07-29
- **Updated**: 2026-11-11 (playa-0i3qp.11.5.11: the shared participation writer replaces `upsertCampYear`)
- **Status**: Active
