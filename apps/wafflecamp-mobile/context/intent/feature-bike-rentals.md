# Feature: Bike rental requests

## What
Members view bike options and existing reservation information and request a rental. Requests made without connectivity can be queued.

## Why
Help members arrange camp transportation and understand the status of their request.

## Acceptance Criteria
- [x] Available bike options and reservation information are displayed.
- [x] A rental request reports success, pending sync, or an error.
- [x] An existing active reservation is explained instead of reported as an unexplained failure.

## Related
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Pattern: Classify expected errors and report actionable faults](../knowledge/patterns/error-reporting.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.

## Pending request ownership

A pending rental request can replay only under its initiating account and service, including after restart or token refresh. Unknown historical ownership stays pending for recovery. See the [offline decision](../decisions/003-state-cache-and-offline.md).
