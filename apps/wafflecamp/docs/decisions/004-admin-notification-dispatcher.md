# ADR 004 — Admin Notification Dispatcher

**Status:** Accepted
**Date:** 2026-04-02
**Deciders:** Nick Prokesch

## Context

Admin-triggered operations (approving applications, assigning shifts, sending payment nudges) previously scattered multi-channel notification logic across individual action files. Each action directly called `sendEmail`, `sendPush`, and `track`, making channel failure handling inconsistent and the notification surface hard to audit or extend.

## Decision

Extract a centralized `dispatchAdminNotification(event)` function in `src/lib/notifications/dispatcher.ts` that:

1. **Typed event union** — Callers pass strongly-typed event objects (e.g. `{ type: "application_approved", payload: {...} }`). All payload shapes are defined as exported interfaces. This makes the full notification surface statically visible and prevents callers from passing ad-hoc data.

2. **Channel routing** — Each event type maps to a private handler that knows which channels to use: email (`sendEmail` / `sendBulkEmails`), push (`sendPush`), and analytics (`track`). Channel selection is co-located with the event handler, not scattered across callers.

3. **Best-effort delivery via `Promise.allSettled`** — Individual channel failures are isolated using a shared `settleChannels()` helper that runs tasks under `Promise.allSettled` and logs rejections without throwing. This ensures a failure in any single channel does not prevent the remaining channels from delivering.

4. **Bulk result handlers** — For bulk operations (`shift_assignments_published`, `payment_nudge_bulk`) the dispatcher returns an `AdminNotificationBulkResult` (succeeded/failed/total). Email and push branches run concurrently under `Promise.allSettled`; if the email branch throws unexpectedly, the push branch still runs and the caller receives a graceful `{ succeeded: 0, failed: N, total: N }` result with the error logged.

5. **Push decoupled from email** — Push notifications are sent regardless of whether a profile has an email address. The `if (profileEmail)` guard applies only to email tasks, not to `sendPush`.

## Consequences

**Positive:**
- Notification channels are auditable in one place.
- Adding a new channel (e.g. SMS) requires changes only in the dispatcher, not in every action file.
- Channel failures are isolated; partial delivery is logged, not silently dropped.
- Callers (server actions) are simplified — they pass typed events instead of orchestrating channels directly.

**Negative:**
- Adds an indirection layer between action files and notification calls.
- The typed event union must be kept in sync when new notification scenarios are added (low overhead — TypeScript enforces exhaustive switching).

## Related Files

- `src/lib/notifications/dispatcher.ts` — dispatcher implementation
- `src/lib/notifications/push.ts` — push notification client
- `src/lib/email/client.ts` — email send helpers
