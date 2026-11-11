# Feature: Offline camp use

## What
Previously loaded information can remain available without connectivity. Selected packing, profile, shelter-response, bike, and shift edits can be queued and retried after reconnecting.

## Why
Support camp preparation and participation when connectivity is unreliable.

## Acceptance Criteria
- [x] The app shows connectivity and pending-edit state.
- [x] A queued attendance response remains visibly pending after reopening the app and cannot be submitted again while waiting. Failed saves allow retry.
- [x] Edits reported as saved leave the pending list without removing newer edits.
- [x] When an earlier pending edit fails, later edits wait.
- [x] Previously saved edits this version cannot process remain pending.

- [x] New profile edits remain pending if the account or camp changes before they can be saved.

- [x] Pending edits remain visible while connected.
- [x] People can export a copy, retry, and confirm removal of an individual pending edit.
- [x] Removing one pending edit preserves other edits, including newer ones.
- [x] A queued shift sign-up or cancellation keeps the event that was picked when the member acted. A later change of event does not move it. Edits queued before an event was picked are sent without one (playa-0i3qp.11.43).
- [x] A queued packing status or profile edit keeps the event it was made for, and replays against that event even after the member picks another (playa-0i3qp.11.4.7).
- [x] An edit that cannot be replayed for an event reason stays pending, with a notice that says what to do and which item or fields it changes. Edits saved after it wait behind it, and the dialog says so.
- [x] An older edit saved without its camp year stays pending; the app never takes a year from the device clock.

- Maintenance pauses camp access and pending-edit replay while preserving saved edits on the device.
- A compatible downloaded update remains installable while maintenance is active.

## Related
- [Decision: Remaining member API boundaries](../decisions/015-remaining-member-api-boundaries.md)
- [Project Intent](project-intent.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Decision: Existing migration boundary and discovery retirement](../decisions/009-migration-and-discovery-retirement.md)
- [Pattern: Offline acknowledgement and replay generations](../knowledge/patterns/offline-replay.md)
- [Pattern: Reuse the same request for immediate and queued work](../knowledge/patterns/shared-request-executors.md)

- [Decision: Off-season maintenance bridge](../decisions/014-off-season-maintenance.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.

## Client security review outcome — 2026-10-27

[Client security boundaries](../decisions/017-client-security-boundaries.md) records trusted role resolution, legacy S256 sign-in, diagnostic data minimization and Android backup exclusion. Existing account/data services and canonical native activation gates remain separate.

## Account-safe replay — 2026-10-28

Pending bike, shift and shelter-response actions remain associated with the account and service that created them across restarts. Another login cannot replay them as its own requests. Entries with unknown or changed ownership remain pending for recovery rather than being silently reassigned. Signing out still follows the existing export-before-clear policy.
