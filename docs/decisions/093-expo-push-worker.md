# ADR-093: Expo push replaces the OneSignal ack-drain stub (PLA-1182)

**Status**: Accepted
**Date**: 2026-09-16
**Context**: PLA-532 removed OneSignal and left the `push` pgmq consumer as an ack-drain stub so in-flight messages would not dead-letter. Waffles mobile (`send-expo-notification`) needs Expo delivery before mobile cutover. Device registration already exists at portal `POST /api/member/devices` (`device_tokens`). Web cutover must not wait on mobile using the worker.

## Decision

1. **Restore a real `push` consumer** in `supabase/functions/process-queue/consumers/push.ts` that resolves org-scoped recipients via `profiles`, loads active Expo tokens from `device_tokens`, filters by `push_notification_prefs`, posts to Expo (`https://exp.host/--/api/v2/push/send`), writes `notification_log` after the attempt (including zero-device outcomes), and deactivates tokens Expo marks `DeviceNotRegistered`. `MessageRateExceeded` rethrows only when nothing was delivered yet so pgmq can retry without duplicating accepted tokens.
2. **Require `orgId` on `pushQueuePayloadSchema`** (producer and consumer) and require `role` or non-empty UUID `userIds`.
3. **Always org-scope explicit `userIds`** through a `profiles` lookup before send — never trust client-supplied IDs alone. Page role lookups past PostgREST `max_rows`.
4. **Do not add a separate Edge Function** for Waffles' `send-expo-notification` name — pg_cron already drains `playaos_push_queue` via `process-queue`. Enqueue is the integration point for camps (including Waffles).

## Consequences

- Callers that enqueued push without `orgId` must be updated (none in production paths today; tests updated).
- Mobile can keep registering tokens through `/api/member/devices` before it starts enqueueing pushes.

## Alternatives considered

- **Separate `send-expo-notification` Edge Function** — rejected; duplicates the existing pgmq drain.
- **Keep ack-drain until mobile ships** — rejected; PLA-1182 asks the worker to exist so registration is not wasted.
