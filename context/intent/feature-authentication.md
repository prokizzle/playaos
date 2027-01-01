# Feature: Authentication and Access Control

## What

People sign in once and reach whichever camps they belong to, plus the platform console if they
have that access. What each person can see and do is determined by their role within a given camp.

Camps can configure which sign-in options they offer.

## Why

Camp data is sensitive — home addresses, emergency contacts, dietary and medical notes, payment
records. Access has to be controlled per camp and per role.

Members should not have to manage a separate account per camp, and camp leaders should be able to
delegate administration without handing over everything.

## Acceptance Criteria
- Administrator photo uploads require full camp-admin access for both upload authorization and saving. Scoped portal access alone cannot change another member’s photo.
- The club sign-in screen remains understandable with assistive navigation and does not introduce duplicate primary-content landmarks.
- Expiring sign-ins renew without unnecessary reauthentication while usable
  renewal credentials remain available.
- Temporary camp-service failures leave saved sign-ins intact and offer a retry;
  protected information remains unavailable until current membership can be verified.
- BRC members return signed in to their club site, with permissions checked against their current camp membership; integration release verification is tracked separately.

- [x] Signed-in camp members can manage their sign-in settings before completing camp preparation, even when preparation data is unavailable.


- [ ] A person signs in once and reaches every camp they belong to
- [ ] Roles determine what a person can see and do within a camp
- [ ] Administrative capabilities are unavailable to ordinary members
- [ ] Signing out ends access everywhere
- [ ] Camps can configure their available sign-in options
- [x] Withdrawing Apple consent or deleting an Apple account disables the member’s accounts and ends their saved sign-ins (PLA-1184, PLA-1437)
- [x] Password sign-in can require Cloudflare Turnstile when configured (PLA-1062)
- [x] One-time code sign-in sends a Turnstile token with every code request, including a resend, when Turnstile is configured (playa-9wmg0.1)
- [x] Expected password failures (wrong credentials, captcha, rate limit) do not page on-call; submitted emails are never sent to Sentry
- [x] Admin Server Actions must assert authorization in the action itself (layout/middleware are not enough); remediation tracked under PLA-1070 / ADR-077
- [x] Admin member directory server actions require full admin (`role` admin|super_admin); granting or demoting admin-conferring roles requires super_admin (PLA-1057). Org-wide action inventory remains PLA-1070.
- [x] Browser roles cannot DML SELECT-only tables that app code writes via the privileged client (PLA-1056)
- [x] Members cannot escalate privilege by updating their own `profiles` row via PostgREST (role / admin_roles / is_developer / status / id) — PLA-1058 / ADR-075
- [x] An API caller acting for a member presents that member's own session token alongside the camp key; the API resolves the person itself and never trusts a caller-asserted member id (PLA-1193/1195)
- [x] An org can submit a custom domain in settings; after DNS verification that origin may be allowlisted for absolute post-login redirects (cookie session bounce stays on `{slug}.{BASE_DOMAIN}`), and unverified hosts are refused (PLA-1221 / ADR-090)
- [x] A response that sets session cookies, or that depends on who is asking (a redirect to sign-in, a role gate), is marked `private, no-store`, so a shared cache never serves one person's session or redirect to another. The portal, platform and wafflecamp middlewares and the auth app's cookie-setting Route Handlers apply the `@supabase/ssr` `setAll` cache headers (playa-0i3qp.11.92)
- [ ] A first-party app on another domain (waffles-admin on `wafflecamp.com`) signs its members in through PlayaOS: the member is redirected to PlayaOS to sign in and approve access once, and returns signed in without a separate password. A migrated member's first sign-in uses an emailed code. The client talks only to `auth.playaos.app/oauth/{authorize,token,logout}`, never to the Supabase project URL (D8, ADR-102 and its 2026-10-08 amendment)
- [x] The sign-in approval screen names the camp an app is registered to. Apps with no live camp registration show an unverified-application warning instead. Both show the permissions, the roster access and the destination host

## Account lifecycle

The auth app offers verified, explicitly confirmed global deletion across camps. Personal data and
login access are removed; financial attribution, signed agreements and historical camp records remain
on anonymized detached profiles. Owners and sole usable administrators must transfer responsibility;
pending cleanup rejects stale sessions and remains retryable outside the camp portal. See
[decision 045](../decisions/045-global-account-deletion.md) and [ADR-104](../../docs/decisions/104-global-self-service-account-deletion.md).
Before the deletion migration has ever been installed, ordinary auth remains available through an
uncached, history-verified compatibility check; deletion cannot start without the durable claim table.
After installation, a missing table or unverifiable history fails closed.

## Related

- [Anti-pattern: Filtering mapped browser stacks](../knowledge/anti-patterns/filtering-source-mapped-browser-stacks.md)
- [Decision: Administrator member photos](../decisions/062-portal-admin-member-photo-uploads.md)
- [Decision: BRC identity](../decisions/047-brc-api-identity.md)

- [Anti-pattern: Pathname exceptions in persistent layouts](../knowledge/anti-patterns/pathname-gates-in-persistent-layout.md)


- [Decision: Apple Session Revocation](../decisions/054-apple-session-revocation.md)

- [Decision: Member Token Alongside Org Key](../decisions/028-api-member-token-alongside-org-key.md)
- [Decision: Verified Custom Domain Allowlist](../decisions/031-verified-custom-domain-vercel-allowlist.md)
- [Decision: waffles-admin Signs In Through PlayaOS OAuth](../decisions/043-waffles-playaos-oauth-sign-in.md)
- [Project Intent](project-intent.md)
- [Decision: Authentication Provider](../decisions/004-authentication.md)
- [Decision: Multi-Tenancy Model](../decisions/003-multi-tenancy-model.md)
- [Decision: Browser-Reachable RLS Keys on sub](../decisions/015-browser-session-rls.md)
- [Decision: Admin Server Action Authorization](../decisions/020-admin-server-action-authorization.md)
- [Decision: SELECT-only write REVOKEs](../decisions/019-select-only-write-revokes.md)
- [Decision: Block Privilege Self-Escalation on Profiles](../decisions/018-block-privilege-self-escalation.md)
- [Pattern: Server Action Authorization](../knowledge/patterns/server-action-authorization.md)
- [Anti-Pattern: Trusting Client-Supplied Identity](../knowledge/anti-patterns/trusting-client-supplied-identity.md)
- [Anti-Pattern: RLS Keyed on Missing Claim](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md)


Successful sign-in diagnostics do not create error-tracker issues. Missing sign-in prerequisites and genuine authentication failures remain visible to operators; diagnostics never contain verifier cookie values.

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active (already implemented)
