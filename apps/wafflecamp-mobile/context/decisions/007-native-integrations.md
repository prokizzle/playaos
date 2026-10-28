# Decision: Native permissions, notifications, and lifecycle handling

## Context
Calendar events, push registration, credential persistence, browser auth, photos and realtime channels interact with native platform permissions and app foreground/background transitions.

## Decision
Use Expo native modules and app.json config plugins. Calendar integration requests permission, tracks app-managed shift events, and removes them when reminders are disabled or during sign-out. Push registration/handling uses Expo Notifications and existing legacy profile registration.

Use useRealtimeChannel to close Supabase channels on background/inactive transitions and recreate them on foreground; suppress expected background close errors. Enable subscriptions only with an applicable session/user. Auth refresh and update checks are scheduled away from critical foreground startup work. Native auth credentials use the secure storage adapter; photo upload recreates FormData for a possible authenticated retry.

## Rationale
Source comments explicitly describe iOS background socket closures, locked Keychain behavior, absent native calendar modules, and retry-sensitive multipart bodies. Broader library-selection rationale is inferred from Expo integration.

## Alternatives Considered
Source provides lazy calendar-module loading and browser fallbacks. Historical push/realtime provider comparisons are not documented. Canonical polling or device registration is not activated by these documents.

## Outcomes
Shift API null times remain blank in the read model; calendar synchronization excludes untimed
shifts rather than creating reminders at invented times. Device calendar identity migration and
native verification remain open.

The lifecycle wrappers and permission paths exist. Unit tests and a Hermes bundle export do not prove native permissions, provider sign-in, or installed-device behavior.

## Evidence
- [app.json](../../app.json)
- [hooks/use-realtime-channel.ts](../../hooks/use-realtime-channel.ts)
- [hooks/use-shift-calendar-sync.ts](../../hooks/use-shift-calendar-sync.ts)
- [hooks/use-pay-dues-realtime.ts](../../hooks/use-pay-dues-realtime.ts)
- [lib/calendar.ts](../../lib/calendar.ts)
- [lib/push-notifications.ts](../../lib/push-notifications.ts)
- [hooks/use-profile-photo.ts](../../hooks/use-profile-photo.ts)

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Sign-in and account management](../intent/feature-authentication-and-account.md)
- [Feature: Camp shifts and planning](../intent/feature-shifts-and-calendar.md)
- [Feature: Dues and payments](../intent/feature-dues-and-payments.md)
- [Feature: Inbox and communication preferences](../intent/feature-communications.md)
- [Feature: Updates and failure recovery](../intent/feature-updates-and-recovery.md)

- [Pattern: Foreground/background subscription cleanup](../knowledge/patterns/lifecycle-subscriptions.md)

- [Pattern: Chunked and serialized secure storage](../knowledge/patterns/secure-session-storage.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Accepted
- **Note:** Documented from current code/configuration; inferred rationale is labeled. Documentation date is not the original choice date.

## Review outcome — 2026-10-27

Await legacy push-token cleanup before provider sign-out invalidates the session. Cleanup keeps its existing best-effort error reporting; offline success is not guaranteed. The sign-out tests cover auth-event ordering and waiting for cleanup. Canonical native push/auth activation remains outside this import.

## Client security review outcome — 2026-10-27

[Client security boundaries](017-client-security-boundaries.md) records trusted role resolution, legacy S256 sign-in, diagnostic data minimization and Android backup exclusion. Existing account/data services and canonical native activation gates remain separate.

## Push cleanup review outcome — 2026-10-28

[Client security boundaries](017-client-security-boundaries.md) binds token registration to identity revisions and serializes server writes with logout cleanup. Cancel pending acquisition immediately, drain in-flight writes, then clear last while authentication remains available. Only a real identity transition resumes registration after logout; refreshed session objects do not.

The notification category map is platform-neutral and re-exported by native and web implementations. The web implementation retains no-op native effects without loading Expo Notifications or Supabase. Tests import the actual web module with throwing native-dependency sentinels and verify shared destinations.
