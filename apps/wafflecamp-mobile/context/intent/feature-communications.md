# Feature: Inbox and communication preferences

## What
Members can read notifications, mark messages read, see unread counts, and manage topic preferences and Community Updates email consent.

## Why
Help people receive camp information while choosing the communications they want.

## Acceptance Criteria
- [x] Inbox entries and unread counts are available.
- [x] Individual messages and displayed unread messages can be marked read without acknowledging newer arrivals.
- [x] Failed reads or acknowledgements remain visible; unread counts reflect remaining messages.
- [x] Topic preference changes and email consent saves report success or failure.
- [x] Available notification links open the relevant app destination consistently on native and web.

## Related
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Native permissions, notifications, and lifecycle handling](../decisions/007-native-integrations.md)
- [Pattern: Normalize server rows at the data boundary](../knowledge/patterns/row-mapping.md)
- [Pattern: Foreground/background subscription cleanup](../knowledge/patterns/lifecycle-subscriptions.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
