# BRC PlayaOS integration audit

Plan and dependencies: Beads `playa-j7g` (children `.1`–`.6`). This inventory describes the imported implementation, not verified live functionality.

## Confirmed prerequisites (2026-10-23)

Read-only production checks found the existing `brc-pickleball-club` org, 27 profiles (three active administrators, one approved member, 17 invited members, six pending applicants), public and confidential OAuth registrations with current Supabase mappings and the production `https://brcpickleballclub.com/auth/callback` URI. Local development callbacks currently register port 3000, while this workspace uses 3300; update registration before testing a local callback. No duplicate org/client is needed.

Three non-revoked org keys exist. Two portal keys have member/application/dues/shift read/write, org read and email write scopes; a third integration key also has document read/write. Which key is configured in BRC is not verified. Do not widen unrelated keys. Documents and org-setting mutations need their actual route scopes checked before rollout.

Vercel lists production entries for org/API/client configuration and secrets, but sensitive values are unavailable through export. This proves entries exist, not that their values are nonempty/current or that the client secret matches its current registration. `PLAYAOS_SESSION_SECRET` and `PLAYAOS_OAUTH_REDIRECT_URI` are not yet provisioned. No production settings or data changed during this audit.

## Route/credential matrix

| Surface | Imported behavior/gap | Supported target |
|---|---|---|
| Sign-in/callback/refresh | Old IdP login/exchange/refresh + custom issuer/org audience | Current auth-host OAuth facade, server PKCE and protected cookies; API-resolved membership |
| All member/admin guards | Token `sub` treated as profile UUID | `withMember(accessToken)` + `/members/me`; explicit returned profile ID/role/org |
| Member home/profile/payment | Bare org-key reads; legacy self-update | Member-bound v1 profile/dues/payment page; active camp year from org data |
| Member shifts | Legacy embed signup/cancel, subject-ID comparisons | Member-bound v1 signup/cancel and API profile identity; existing waitlist guards |
| Member directory | Admin roster helper joins dues; full private profile lookup | Member-safe directory list/detail contracts, no private campmate profile read |
| Waivers/documents | Legacy embed waiver/status; unscoped application lookup | Published active document requirements, signatures/status/download and API-owned gates; preserve historical records |
| Admin dashboard/roster/applications | Bare key list/get, per-row enrichment, failures become empty arrays | Current member-bound admin contracts and explicit unavailable states |
| Admin transitions/annotations/history/settings/dues/announcements | Older Bearer embed dispatch | Inspect SDK v1 dispatch per method, bind admin member token and enforce action permissions |
| Admin interview/calendar + public booking | Existing SDK adapters and interviewer=token sub | Current scheduling contracts, profile IDs, token-protected public booking; retain unconfigured-provider states |
| Public interest form | Resend x2 + SheetDB + API mirror; fake birthday/consents and free-text answer encoding | Honest configurable answers and durable acceptance; preserve existing pipes until tested parity |
| SheetDB/backfill | Existing email joins and zero-state backfill | Dry-run reconciliation, idempotency and no notification replay before any retirement |
| Packing | Static content and uncontrolled checklist | Preserve for this repair; do not claim persisted packing functionality |

Public machine submissions and token-protected booking use their supported public/embed contracts; do not blindly add a human credential. Human-facing private reads/writes require member identity. Use current route schemas for scopes and actual method dispatch, not historical documentation.

## Remaining release evidence

Current credentials/registration matching, configured key scopes, exact registered local/preview callbacks, session-secret provisioning, staged browser flows for member/admin and production smoke remain release prerequisites (`playa-j7g.6`). Email, payment and Google/calendar provider activation are outside this repair. Authenticated behavior is not certified by a successful build or a public-page smoke test.
