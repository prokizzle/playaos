# 038 — Remove OneSignal; notifications become in-app broadcast only

- **Status:** Accepted
- **Date:** 2026-06-18
- **Linear:** PLA-532

## Context

OneSignal was the sole push-notification provider in PlayaOS. `sendPush()` delivered either
directly via the OneSignal REST API or through a `push` pgmq queue consumed by a Supabase
Edge Function (`process-queue/consumers/push.ts`) that also called OneSignal. The Web SDK was
loaded from CDN by `OneSignalInit` / `OneSignalSubscribe` components plus a
`public/OneSignalSDKWorker.js` service worker, and a per-profile `onesignal_subscription_id`
column stored device subscriptions.

A second, independent channel already existed: `broadcastNotification()` writes to
`notification_log`, which realtime listeners surface as an in-app toast to online users.

We decided to remove OneSignal entirely (cost + maintenance; the mobile app push is not a
current priority), keeping the in-app broadcast channel.

## Decision

- **`sendPush()` becomes broadcast-only.** Its signature is unchanged (callers don't change),
  but it now only resolves role targeting, writes the `notification_log` audit row, and calls
  `broadcastNotification()`. The OneSignal REST path and the `push` enqueue path are removed.
  The OneSignal-only `segments` option is dropped from `SendPushOptions` / `PushQueuePayload`.
- **Delete** the OneSignal REST client (`notifications/onesignal.ts`), the SDK components
  (`OneSignalInit`, `OneSignalSubscribe`), the service worker, and the edge push consumer.
- **Edge side-effect consumers** (`admin-notif`, `webhook-fx`) stop calling OneSignal and
  instead insert `notification_log` rows (realtime delivers them in-app). The deleted push
  consumer's dispatch becomes a `case "push": return;` no-op so any in-flight queue messages
  ack-drain instead of dead-lettering.
- **Admin broadcast** (`admin/notifications`) targeted OneSignal *segments*, which have no
  in-app analog. It now targets an **audience role** (`member` / `admin`) via
  `broadcastNotification()` + an audit row; the composer's segment picker became an audience
  selector.
- The OneSignal-specific Sentry `beforeSend` filter and the `NEXT_PUBLIC_ONESIGNAL_APP_ID`
  env example entry are removed.

## Consequences

- **No offline/device push.** Notifications are delivered in-app (realtime toast for online
  users; visible on next portal load otherwise). `notification_log` still records every
  notification for audit/history.
- **`profiles.onesignal_subscription_id` is left in place for now** (unused) and dropped in a
  **separate, locally-verified migration** (it is referenced by the `member_current_year`
  view, which must be recreated before the column is dropped — the WAFW #280 footgun). The
  column drop is deferred specifically because Supabase auto-applies migrations on merge to
  main and `DROP COLUMN` is irreversible; staging it lets the code removal land and verify
  first with no half-state risk.
- Out-of-repo cleanup (manual): remove `ONESIGNAL_APP_ID` / `ONESIGNAL_REST_API_KEY` /
  `NEXT_PUBLIC_ONESIGNAL_APP_ID` from Vercel, CI, and Supabase Edge Function secrets.
- The `services/api` notifications tRPC mutation remains `NOT_IMPLEMENTED` (it was never wired
  to OneSignal); its OneSignal-referencing comments were scrubbed.
