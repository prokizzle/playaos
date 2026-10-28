# Decision: Remaining member API boundaries

## Context
Selected live reads and packing/shelter writes still bypass the authenticated member API.

## Decision
Follow [ADR 0016](../../docs/adr/0016-remaining-member-api-boundaries.md): use authenticated
contracts and bind new offline packing statuses to account, host, verified profile, backend and
server-selected year. Preserve historical queues; reject incompatible targets rather than guessing.

## Rationale
Server ownership keeps canonical identifiers and years separate from legacy storage.

## Alternatives Considered
Direct-storage fallback and automatic identifier/year translation are unsafe during migration.

## Outcomes
The live boundaries are migrated. New offline packing statuses share the immediate-write executor,
while older queue payloads and export remain unchanged. Cache persistence restores serializable
status records and the UI derives its Map. Dues errors block checkout; explicit legacy-host
requirements offer browser recovery. Tier saves verify the captured account and suppress stale
completions after switching accounts.

Local lint/typecheck and 140 files / 1,447 tests pass. Coverage meets unchanged thresholds:
statements 94.15%, branches 90.98%, functions 94.85%, lines 95.41%. A maintenance-enabled iOS Hermes export passes (11 MB bundle). These are local results; deployment and
installed-device acceptance remain separately gated.

## Review outcomes — 2026-10-12
Optimistic packing status updates preserve the loaded member notes while queued. Dues website
handoff uses a dedicated member origin, defaulting to app.wafflecamp.com, independent of admin
checkout configuration. The account-switch regression follows the suite lifecycle and waits for
actual promise rejection settlement rather than a fixed microtask count.

## Related
- [Pattern: Reuse the same request for immediate and queued work](../knowledge/patterns/shared-request-executors.md)
- [Feature: Packing lists](../intent/feature-packing.md)
- [Feature: Offline camp use](../intent/feature-offline-use.md)
- [Feature: Dues and payments](../intent/feature-dues-and-payments.md)
- [Feature: Member profiles and crew directory](../intent/feature-profiles-and-directory.md)
- [Feature: Shelter coordination](../intent/feature-shelter.md)
- [Decision: Runtime authentication and mixed data access](002-auth-and-backend-boundaries.md)

## Status
- **Created:** 2026-10-12 (Phase: Build)
- **Status:** Accepted
- **Note:** Authorized migration scope; not native auth activation or production cutover.
