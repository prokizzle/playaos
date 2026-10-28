# Feature: Packing lists

## What
Members browse packing items, record item status, see packing progress, and manage personal additions. Selected status edits can wait for reconnection.

## Why
Help members remember essentials and track what still needs preparation before leaving for camp.

## Acceptance Criteria
- [x] Packing items and personal additions can be viewed.
- [x] Item status changes update the visible progress.
- [x] A failed edit restores the previous visible state.
- [x] A queued edit is identified as pending rather than confirmed saved.

## Related
- [Pattern: Reuse the same request for immediate and queued work](../knowledge/patterns/shared-request-executors.md)
- [Decision: Remaining member API boundaries](../decisions/015-remaining-member-api-boundaries.md)
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Pattern: Optimistic update with cache rollback](../knowledge/patterns/optimistic-cache-update.md)
- [Pattern: Offline acknowledgement and replay generations](../knowledge/patterns/offline-replay.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
