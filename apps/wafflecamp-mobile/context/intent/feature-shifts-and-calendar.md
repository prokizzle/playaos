# Feature: Camp shifts and planning

## What
Members browse available shifts, sign up, cancel a signup, and view assigned shifts. Camp dates and the planning view support preparation; assigned shifts can be mirrored into the device calendar with permission.

## Why
Help the camp fill necessary work and help members remember their commitments.

## Acceptance Criteria
- [x] Shift and camp-date failures are shown independently with retry; successfully loaded or saved information remains visible.
- [x] Available and assigned shifts can be viewed.
- [x] Signup and cancellation report whether they completed or are queued.
- [x] Calendar permission is requested before adding device events.
- [x] Turning off shift reminders removes the app-managed shift events.

- [x] Failed shift reads report failure instead of showing incomplete signup information.
- [x] Shifts without scheduled times do not create calendar reminders.
- [x] When the camp has more than one published event in the camp year, the member API answers 409 `EVENT_REQUIRED`. The app then asks which event to use and sends it as `?eventId=` on the directory, shifts, dues and shelter routes. The pick is remembered for that account until it signs out or the server stops offering that event. A camp with one event sees no change (playa-0i3qp.11.43).

## Related
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Decision: Native permissions, notifications, and lifecycle handling](../decisions/007-native-integrations.md)
- [Pattern: Reuse the same request for immediate and queued work](../knowledge/patterns/shared-request-executors.md)
- [Pattern: Foreground/background subscription cleanup](../knowledge/patterns/lifecycle-subscriptions.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.

## Pending change ownership

Queued signup/cancellation remains associated with its initiating account across restarts and refresh. A different account cannot submit the old action as its own. See the [offline decision](../decisions/003-state-cache-and-offline.md).
