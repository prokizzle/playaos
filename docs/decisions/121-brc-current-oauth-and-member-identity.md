# ADR-121: BRC uses current PlayaOS OAuth and API-resolved identity

**Status**: Accepted — owner requested implementation of the Beads integration plan.
**Date**: 2026-10-23

## Context

The imported BRC app still uses the retired custom IdP exchange/refresh and JWKS conventions. Current PlayaOS OAuth issues access tokens accepted by ADR-086's member-token middleware. Auth subjects are not camp profile IDs. Existing BRC public and confidential clients have current registrations and include the production `/auth/callback` URI; the existing camp and data must be reused.

## Decision

Apply ADR-102's auth-host facade to BRC: server-side authorization code + PKCE through `/oauth/authorize` and `/oauth/token`, with local session revocation through `/oauth/logout?scope=local`. Preserve `/sign-in` and `/auth/callback`. Store state, verifier and a validated return path in a short-lived authenticated encrypted transaction cookie. Store access/refresh tokens in purpose-separated encrypted HttpOnly cookies, chunked below browser cookie limits. `PLAYAOS_SESSION_SECRET` is server-only key material; `PLAYAOS_OAUTH_REDIRECT_URI` identifies the exact registered callback (production default is the existing apex callback). Reject mismatched request origins; previews need their own registered URI and explicit configuration.

Resolve identity using `client.withMember(accessToken).members.get("me")`. The API verifies token/client binding and resolves the profile in the key's org. BRC checks the response against `PLAYAOS_ORG_ID` and a known role; `profileId` always means the returned profile UUID. Never decode unverified tokens or configure a separate Supabase issuer/JWKS in BRC. Return per-request clients without mutating a shared client. Middleware and server-side guards independently resolve identity; current roles are never trusted from a cookie alone.

Refresh on the server with rotated tokens and rewrite cookies on both request and response. Refresh/revocation/network errors fail closed without logging tokens. Logout requires a same-origin request, revokes the local upstream session best-effort, and clears BRC cookies. Legacy unsealed IdP cookies are rejected and require a fresh login.

## Rationale

One authenticated API boundary provides current membership, role and profile identity without duplicating provider-specific claims. Server-side transactions remove browser token handling and bind callbacks to the initiating browser. Purpose separation and authenticated encryption prevent cookie forgery and transaction/session replay; chunking handles realistic token sizes.

## Alternatives

- Retaining retired SDK exchange helpers or changing only the JWKS URL leaves incompatible token and profile assumptions.
- Trusting decoded role/org claims makes revocation and authorization depend on stale or unverified local hints.
- Importing another app's internals violates independent consumer ownership; BRC uses its own small adapter over public contracts.

## Outcomes

PR #2171 review hardening bounds the identity request to ten seconds and
distinguishes invalid credentials from temporary transport/upstream failures.
Middleware, callback and refresh HTTP boundaries return uncached, retryable 503
responses; server guards propagate a typed unavailable error. Exchanged/rotated
encrypted cookies survive a subsequent identity outage, but no cached role
grants access. The callback offers a safe portal retry instead of replaying an
already-consumed authorization code. Refreshable sessions renew within a
60-second expiry margin, and an initial identity 401 can trigger one refresh and
reverification. A rejected replacement or a 403/404 never creates a retry loop;
server guards retain their strict default expiry check.

## Related

- [ADR-086](086-api-member-token-alongside-org-key.md)
- [ADR-102](102-waffles-playaos-oauth-sign-in.md)
- [ADR-120](120-camp-sites-in-the-workspace.md)
- [Decision: BRC identity](../../context/decisions/047-brc-api-identity.md)
- [Feature: Camp websites](../../context/intent/feature-camp-websites.md)
- [Feature: Public API and embeds](../../context/intent/feature-public-api-and-embeds.md)
- [Feature: Authentication](../../context/intent/feature-authentication.md)
- Beads: `playa-j7g.1`, `playa-j7g.2`

## Member consumer adoption (playa-j7g.3)

Member pages/actions use the verified request context's client for self profile,
photo/preferences, dashboard/bootstrap, configured-year dues/history, documents
and safe directory reads. The shell no longer performs an unbound private read.
The common camp reader verifies the org before accepting configuredActiveCampYear;
missing configuration does not fall back to a clock year. Directory reads are
season-independent and use the server-safe directory projection, never an admin
roster/dues join or a private campmate GET.

The existing year-joined control uses bound PUT /members/me; profile details and
edits use the canonical self-profile contract. Existing shift self-service keeps
its supported embed transport because binding the old SDK signup method would
select admin assignment. Every action rechecks membership independently.

See [BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md)
and [consumer isolation](../../context/knowledge/patterns/camp-consumer-isolation.md).
This implementation does not provision credentials or certify staged rollout.

## Administrator consumer adoption (playa-j7g.4)

BRC administration independently verifies the current administrator in every
server action and uses the request-bound public client. Lists and detail reads
use current enriched admin projections; no authentication subject is substituted
for a profile or interviewer record ID. Annual operations require the verified
configured camp year, and stale selections are checked again before mutation.

Scheduling reads expose active, org-scoped booking-link IDs so the host does not
invent configuration. Org reads include the canonical nullable branding fields
written by settings operations; missing older-server fields disable editing
instead of clearing saved values. These additive reads expose no credentials.
Public application submission and opaque-token booking retain their independent
contracts. Calendar, email and payment activation are not implied.

See [BRC administration intent](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md).

Manual payment recording uses the existing payments.adminOperation manual_payment
contract with the verified configured year and eligible payer projection. The
legacy pending-row create method cannot credit the dues ledger and is not used
as a local substitute. No charge or new provider integration is introduced.
