# Feature: Updates and failure recovery

## What
The app checks for compatible updates, offers a reload when an update is ready, and provides visible recovery for loading and unexpected errors.

## Why
Keep members on a usable version and provide a way forward when a screen cannot complete its task.

## Acceptance Criteria
- [x] Update checks do not block initial app startup.
- [x] Ready updates offer the user a reload action.
- [x] Unexpected failures are reported and show recovery UI where supported.

- Maintenance pauses camp access and pending-edit replay while preserving saved edits on the device.
- A compatible downloaded update remains installable while maintenance is active.

## Related
- [Project Intent](project-intent.md)
- [Decision: Verification and Expo release workflow](../decisions/008-verification-and-release.md)
- [Decision: Native permissions, notifications, and lifecycle handling](../decisions/007-native-integrations.md)
- [Pattern: Classify expected errors and report actionable faults](../knowledge/patterns/error-reporting.md)

- [Decision: Off-season maintenance bridge](../decisions/014-off-season-maintenance.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
