# Anti-pattern: Archive check outside the write transaction

## Problem

A writer reads the event, sees it is not archived, and only then opens its transaction to write rows keyed by that event. An archive can commit between the read and the write. The write then lands on an archived event, which ADR-132 makes read-only, and nothing reports it.

The same gap appears when the check runs inside the transaction but reads the event without a lock. `READ COMMITTED` gives each statement a fresh snapshot, so the archive can still commit between the check and the write.

## Use Instead

Call `assertEventWritable(tx, orgId, eventId)` (`packages/portal-data/src/org/event-writable.ts`) inside the writer's transaction, before its first write. It reads the event FOR SHARE, so the lock lasts until commit:

- An archive started during the write waits for the write to commit.
- A write started during an archive waits for it, then sees `archived` and throws `EventReadOnlyError`.

Place it where the [lock order](../patterns/event-row-lock-order.md) puts the event: after the member's profile and annual rows, before the participation. Archiving locks only the event row, so archive alone can never deadlock. Registration takes the profile before the event, though, so a writer that takes the event first deadlocks against it.

A helper that writes event rows without checking, such as `lockOrCreateParticipation`, must say in its JSDoc that the caller owns the check. A guard test then pins its callers (`participation/lock-or-create-participation-callers.test.ts`).

Reconciliation writers stay open on archived events (ADR-132). They skip the assert on purpose, and the allowlist in `src/__tests__/event-scope-delegated-actor.test.ts` records each one.

## Instances

- playa-0i3qp.11.2.33: `writeParticipation` event scope, the year-scope mirror onto the main event, and event requirement writes. The race is covered by `participation/archived-event-write.integration.test.ts` in `pnpm test:rls`.
- playa-0i3qp.11.2.40: the SAP writers (`queries/sap.ts`, shared by REST `/api/v1/sap` and the admin portal) and the portal day delete. The routes and actions resolved the event in write mode, outside the write. Each writer now checks inside its transaction. `queries/archived-sap-write.integration.test.ts` covers the race in `pnpm test:rls`.

## Related
- [Decision: canonical event operations](../../decisions/065-canonical-event-operations.md)
- [Feature: Event operations](../../intent/feature-event-operations.md)
- [Feature: Camp logistics](../../intent/feature-camp-logistics.md) — member shelter and bike writers (PR2)

## Status
- **Created**: 2026-11-07
- **Status**: Active
