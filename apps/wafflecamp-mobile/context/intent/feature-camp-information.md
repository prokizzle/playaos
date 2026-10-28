# Feature: Camp information and travel planning

## What
Members can review camp guidance and update attendance, travel, dietary needs, emergency contacts, and container shipping details.

## Why
Give members one place to prepare for camp and supply the information organizers need for logistics and care.

## Acceptance Criteria
- [x] Camp guidance and relevant information links are available.
- [x] Members can update attendance and travel details.
- [x] Dietary needs, emergency contacts, and shipping details can be edited.

- [x] Members can see visible dates for the current operating camp year, with read failures surfaced.

## Related
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Pattern: Theme-aware style factory](../knowledge/patterns/theme-style-factory.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
