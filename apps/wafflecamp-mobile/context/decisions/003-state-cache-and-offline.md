# Decision: Server cache, local state, and offline replay

## Context
Members need reusable query results, shared UI state, and selected mutations that can survive loss of connectivity. Replay can overlap with new edits, sign-out, or another replay caller.

## Decision
Use TanStack queryOptions and centralized query keys, mutation-specific invalidation, and a persisted query cache. Query defaults are five-minute staleness, 24-hour garbage collection, and two retries. Persist through the syncStorage adapter using MMKV on native, localStorage on web, and an in-memory fallback when native storage is unavailable. The fallback is not durable.

Use Zustand for auth, dues selection, UI and toast state; keep local form/interaction state in React hooks. Explicit transition maps guard dues and other domain states. Packing status uses optimistic cache updates with rollback.

Queue supported edits with IDs, creation time, and payload. Coalesce concurrent flushes, persist each success against the latest queue, stop at the first failure, retain unknown kinds, and use a generation counter to prevent old completions restoring cleared entries. Clearing cannot cancel an already dispatched server request. The existing hook clears queue state on sign-out/account change. New packing status edits use `packing-api-v1` with the same account/host/profile/backend and captured-year binding. New profile edits use `profile-api-v1` with account/profile/backend/host and server-selected year binding. Their shared executor checks queue generation after preflight and server expectations close account/backend transition races. Older entries still belong to legacy contracts and are retained without replay when the host reports PlayaOS or lacks backend metadata. Old identifier reconciliation and other mutation binding remain pending.

## Rationale
These choices are visible in query-client, services, stores, and regression tests. Per-success acknowledgement and FIFO failure handling address lost concurrent edits and stale overwrite risks. Original cache-duration trade-offs are not documented.

## Alternatives Considered
Dropping unknown entries or rewriting the queue from an old snapshot would lose data. A generic cross-backend mutation translator is not implemented. Historical storage-provider alternatives are not documented.

## Outcomes
Selected offline edits and cache persistence exist, with regression coverage. Not every mutation supports offline use, and legacy queue identity cannot be silently translated during backend activation.

## Evidence
- [lib/query-client.ts](../../lib/query-client.ts)
- [lib/query-keys.ts](../../lib/query-keys.ts)
- [lib/mmkv-storage.ts](../../lib/mmkv-storage.ts)
- [lib/offline/mutation-queue.ts](../../lib/offline/mutation-queue.ts)
- [hooks/use-offline-sync.ts](../../hooks/use-offline-sync.ts)
- [hooks/use-packing.ts](../../hooks/use-packing.ts)
- [stores/pay-dues-store.ts](../../stores/pay-dues-store.ts)

## Manual recovery outcome — 2026-10-09

[ADR 0007](../../docs/adr/0007-pending-edit-recovery.md) adds root-level review of pending edits,
explicit native JSON export and confirmed individual removal. Removal waits for active replay and
uses latest storage. Manual retry reuses guarded FIFO replay and invalidates cached queries only
after successful acknowledgement. Unknown payloads remain intact in exports. Existing account-change
and sign-out clearing remains; recovery explains the export-before-sign-out requirement.

## Review outcome — 2026-10-11

The attendance gate restores and subscribes to matching pending attendance entries bound to account, API host, profile, backend and captured year. Unknown/malformed entries do not hydrate its state. The gate uses loaded profile-year metadata and disables writes when it is absent. A profile read alone (`profileScope: "profile"`, a year with several events and none picked) captures a profile-only write: no year, no event, `scope: "profile"`. It carries profile fields and `yearsAttended` only. A camp-year or attendance field is refused before it is sent or queued, and replay refuses a persisted profile-only entry that names a year, an event or a camp field. Replay re-reads the unscoped profile and still sends no year, so it lands even if the year has since become single-event (playa-0i3qp.11.4.19).

## Related
- [Decision: Remaining member API boundaries](015-remaining-member-api-boundaries.md)
- [Project Intent](../intent/project-intent.md)
- [Feature: Readiness and member home](../intent/feature-readiness-and-home.md)
- [Feature: Camp information and travel planning](../intent/feature-camp-information.md)
- [Feature: Camp shifts and planning](../intent/feature-shifts-and-calendar.md)
- [Feature: Packing lists](../intent/feature-packing.md)
- [Feature: Shelter coordination](../intent/feature-shelter.md)
- [Feature: Bike rental requests](../intent/feature-bike-rentals.md)
- [Feature: Dues and payments](../intent/feature-dues-and-payments.md)
- [Feature: Offline camp use](../intent/feature-offline-use.md)

- [Anti-pattern: Stale queue snapshot](../knowledge/anti-patterns/stale-queue-snapshot.md)

- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)

- [Pattern: Offline acknowledgement and replay generations](../knowledge/patterns/offline-replay.md)

- [Pattern: Guarded domain transitions](../knowledge/patterns/guarded-state-machines.md)

- [Pattern: Reuse the same request for immediate and queued work](../knowledge/patterns/shared-request-executors.md)

- [Pattern: Optimistic update with cache rollback](../knowledge/patterns/optimistic-cache-update.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.

## Cold-restart ownership review — 2026-10-28

New subject-scoped bike, shift and shelter-response entries persist the initiating Supabase user ID, API base and auth-project URL. Capture that context before connectivity awaits; a changed account cannot accept the old action into its queue. Never assign the current login to historical unowned entries. Retain missing/mismatched ownership for explicit recovery, preserving IDs, years, FIFO ordering and existing sign-out clearing policy.

Replay validates stored context, current SDK identity and the legacy profile before dispatch. HTTP credentials remain pinned to the initiating subject through 401 refresh, and the queue generation is checked again after credential awaits. A delayed request cannot sign out a replacement account or acknowledge its newer queue. Current versioned profile/packing executors and the existing legacy-only backend guard remain intact; this does not enable canonical replay of legacy identifiers. Expected context changes warn rather than becoming Sentry faults; actual SDK errors still report.
