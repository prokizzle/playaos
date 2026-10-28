# Feature: Auth & Access

## What
Authentication and authorization across web, mobile, and Camp List. Supports Google/Apple OAuth, magic link/OTP, and email+password; resolves where a user lands after sign-in; gates routes by role (applicant → member → admin → super_admin); scopes data via Supabase RLS. Unregistered sign-ins are routed to a not-registered page.

Under `PLAYAOS_BACKEND=playaos` the browser signs in through PlayaOS OAuth instead (playa-os ADR-102, PLA-1380): `/auth/playaos/start` → PlayaOS authorize + consent → `/auth/playaos/callback`. waffles-admin is a confidential client; the PlayaOS tokens live in a sealed (AES-256-GCM) `playaos_session` cookie that the proxy refreshes, and `getMemberToken()` returns the PlayaOS access token. Legacy sign-in is unchanged under `legacy`. Mobile/bearer routes, `api/mcp` and `/oauth/consent` are not covered yet.

## Why
A single managed identity layer for every surface (web, Expo mobile via Bearer token, Camp List OAuth consumer) avoids per-surface auth drift and pushes authorization into the database (RLS), where it is hardest to bypass.

## Acceptance Criteria
- Members retain access to required agreements, current and historical resources,
  and signed copies through a shared, camp-branded document hub. Failed status
  reads preserve saved signatures and offer read-only retries.
- Revoking Apple consent or deleting the Apple account disables the linked legacy account and ends its saved sign-ins.
- Temporary revocation failures remain retryable; other members remain unaffected.

- Signing the last required agreement automatically advances onboarding without requiring another signature or a manual page reload.

- Camp administrators retain their dashboard link while completing personal onboarding.

- Members using the new sign-in service can continue onboarding without setting another password. Optional password changes open their existing account settings.

- Retired delivery and one-off transfer routes remain safely paused when scheduled maintenance ends.
- Account deletion and background deliveries pause before changing saved information during maintenance.
- During scheduled maintenance, camp changes can be paused without deleting saved information;
  normal access can be restored after the maintenance window.
- PlayaOS sign-out works for members still behind the attendance confirmation gate.
- Signed-in members can report bugs on desktop; crash-report actions appear only for production errors accepted by browser filters. Feedback follows viewport changes.
- Background refresh, including initial notification loads, pauses while offline, resumes on reconnect, and treats cancelled requests as normal lifecycle events. Genuine refresh failures remain reportable.
- Failures confined to the injected deployment toolbar do not trigger member-facing crash reports; application storage failures remain reportable.
- All sign-in methods resolve to the correct destination (portal / apply / not-registered).
- Middleware blocks protected routes for unauthenticated/under-privileged users.
- RLS scopes member data to the owning user; admins use the service client only where justified.
- Camp List OAuth consent + mobile Bearer auth both work.

- Members can update their own attendance history without deleting associated annual records.
- Members can search campmates by real or playa name, filter by location or attendance, and view
  their shared directory information without private contacts being exposed.

- Members can read their own inbox and acknowledge displayed messages without marking later arrivals as read.
- Inbox failures remain visible rather than showing an empty inbox or a false zero unread count.

- Members can view visible dates for the current operating camp year.

- Members see their next preparation step and remaining count, with completed work recognized automatically.
- Camp branding can change without changing preparation requirements.

## Related
- [Decision: Legacy Apple notification revocation](../decisions/020-legacy-apple-revocation.md)
- [Decision: API-owned member onboarding](../decisions/019-api-owned-member-onboarding.md)
- [Pattern: Cache invalidate only](../knowledge/patterns/cache-invalidate-only.md)
- [Decision: Same-host maintenance cutover](../decisions/018-same-host-maintenance-cutover.md)
- [Decision: Mobile camp dates](../decisions/012-mobile-camp-dates.md)
- [Decision: Mobile inbox adapter](../decisions/011-mobile-inbox.md)
- [Decision: Safe mobile directory](../decisions/010-mobile-directory.md)
- [Decision: Mobile attendance history](../decisions/009-mobile-attendance-history.md)
- [Project Intent](project-intent.md)
- [Decision: Auth & Access](../decisions/002-auth-access.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Draft

## Mobile migration progress (WAF-379 / WAF-380)

The profile adapter accepts verified PlayaOS member Bearer identity and reads/writes the canonical active
camp year. Mobile profile/social/travel field parity is implemented; native authentication activation,
offline reconciliation, remaining member API contracts, and preview device verification are still pending.

- [Decision: Independent PlayaOS web host](../decisions/014-independent-playaos-web-host.md)

- [Decision: Off-season cutover bridge and local dashboard](../decisions/015-off-season-cutover-bridge.md)

## Canonical member API role boundary — 2026-10-28

`authenticatePlayaosApi` requires a verified member/admin/super_admin role by default, before a member operation reaches domain services. Application, identity/profile, preferences, notification settings, inbox and device endpoints explicitly request account access so applicants can complete their own flows. Admin checks remain mandatory independently of account access. A real shelter-join route regression rejects applicant/unknown bearer identities before domain or service-client effects and preserves member/admin behavior. Legacy authentication and the production freeze are unchanged.
