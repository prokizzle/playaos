# Feature: Shelter coordination

## What
Members view their shelter, create or join a shelter, invite campmates, respond to invitations, and leave or remove a shelter where allowed.

## Why
Coordinate shared sleeping arrangements and keep camp housing information understandable to participants.

## Acceptance Criteria
- [x] Members can view their current shelter information.
- [x] Creation, joining, and invitations provide success or failure feedback.
- [x] Invitation responses can be queued while disconnected.
- [x] Shelter changes refresh the relevant member summaries.

## Related
- [Decision: Remaining member API boundaries](../decisions/015-remaining-member-api-boundaries.md)
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Pattern: Offline acknowledgement and replay generations](../knowledge/patterns/offline-replay.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
