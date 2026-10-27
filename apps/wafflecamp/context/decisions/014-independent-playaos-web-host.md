# Decision: Independent PlayaOS web host

## Context

Production native clients use `https://wafflecamp.com` and legacy authentication.
Changing that host's backend would change the API serving installed clients.
The owner requested a separate Vercel project for the PlayaOS-backed Waffles UI.

## Decision

**2026-10-15 revision:** The fixed staging project remains useful for acceptance, but moving
`app.wafflecamp.com` is no longer the production plan. DNS is unavailable and the owner requires
the Waffles interface at the existing `/admin` and `/member` URLs. The
[same-host maintenance cutover](018-same-host-maintenance-cutover.md) supersedes the production
host assignment below. No domain or production backend change has occurred.

Prepare `waffles-playaos-web` in the `feeling-mindful` Vercel team, connected to
the same Waffles repository. Its intended web host is `app.wafflecamp.com`.
Keep the existing `waffles-admin` project and apex host on `legacy`.
Only legacy middleware redirects the app host to the apex.

Review environment variables individually; use `PLAYAOS_BACKEND=playaos`,
an independent session sealing secret and the exact app-host OAuth callback.
Do not duplicate privileged legacy database, sender or worker credentials.
Disable automatic production builds during preparation to prevent duplicate cron jobs.

## Rationale

Separate deployments preserve old clients without routing shared API paths by
token type or introducing a legacy fallback into the PlayaOS web application.

## Alternatives Considered

Routing mobile and browser requests on the same apex requires an additional
gateway contract because both use member API paths. Updating every installed
client before the web launch cannot be assumed from successful binary builds.

## Outcomes

The project is created and GitHub-linked. A dedicated camp-scoped API key and
confidential Supabase OAuth client are installed; original credentials remain
active. The org API read succeeds and member routes still require a member token.
The client has exact app-host and fixed staging callbacks. Domain movement and production
activation remain subject to the existing acceptance gates. Production native
builds finished, but the merge's OTA publication was skipped. Neither EAS
configuration nor completed builds prove installed-device acceptance.

## Outcomes — scheduler audit (2026-10-27)

The staging project still had twelve inherited schedules enabled and was reporting
missing cron credentials. Disabled its Vercel scheduler without adding legacy
credentials or changing its hosts. The live PlayaOS-backed Waffles project also
has its redundant Vercel scheduler disabled; maintained source registers no
legacy schedules. Canonical job ownership remains with PlayaOS.

## Related

- [Feature: Auth and access](../intent/feature-auth-access.md)
- [Backend flip runbook](../../docs/runbooks/playaos-backend-flip.md)

## Status

- **Created**: 2026-10-11 (Phase: Build)
- **Status**: Superseded for production host assignment; staging preparation retained
- **Note**: Project preparation authorized; live cutover acceptance is pending.
