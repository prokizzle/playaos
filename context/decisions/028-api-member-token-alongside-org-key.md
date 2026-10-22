# Decision: Member-scoped API calls carry the member's JWT alongside the org key

## Context

waffles-admin reaches PlayaOS over `/api/v1` with an org API key
([Decision 027](027-waffles-consumes-the-public-api.md)). An org key acts as the camp, not a
person, so the API cannot on its own scope a response to whoever is signed in — and where that
check lives decides whether a mistake leaks one member's data to another.

## Decision

A member-scoped call presents two credentials: the org key in `Authorization: Bearer pk_live_*`
(names the org) and the acting member's own Supabase session JWT in `X-PlayaOS-Member-Token`
(names the person). The API verifies the JWT and resolves the profile by `(orgId, sub)` — the
portal's own `requireOrgContext()` resolution. Handlers call `requireMember(c)`, which fails
closed: no token → 401; bad token → 401, never a silent downgrade; valid user not in this org →
403.

The org must come from the key because a login-session JWT carries no org claims — the custom
access-token hook only enriches OAuth-client tokens, and a user can hold profiles in several
camps. The existing `authMiddleware` in `services/api` would 401 every real session for exactly
that reason and is now marked as such.

See [ADR-086](../../docs/decisions/086-api-member-token-alongside-org-key.md).

## Outcomes

- **2026-10-21:** `GET /members/me/payment-overview` requires both credentials plus `members:read`, and uses only the verified org/profile to read dues, history and active donation configuration. Caller-supplied identity/year cannot override the member context.


- **2026-09-10 (PLA-1195):** the member-facing routes adopted it. Per-member reads and writes
  across members, applications, dues, payments, tickets, vehicle passes, scholarships,
  onboarding progress, check-ins, shelter assignment, bikes, tags, shift signup, referrals and
  notifications now 401 on an org key alone; a non-admin member is pinned to their own
  `profileId` (`scopeToMember`), an admin may name anyone. Org-level routers stay on the key
  alone with a note saying why. `GET /notifications` gained the `recipientId` filter that made
  it scopeable. `@playaos/api-client` 0.13.0 carries the token (`withMember`). Breaking for
  org-key-only callers of those endpoints; measured zero external consumers before shipping.
  Route table in the ADR's Outcomes.

## Related

- [Decision: Waffles Consumes the Public API](027-waffles-consumes-the-public-api.md)
- [Decision: Authenticated Writes Move to /api/v1](029-authenticated-writes-move-to-api-v1.md) — applies this token to the authenticated write surface
- [Feature: Authentication](../intent/feature-authentication.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- [Anti-Pattern: RLS Keyed on Missing Claim](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md)
- [ADR-086](../../docs/decisions/086-api-member-token-alongside-org-key.md)

## Status
- **Created**: 2026-09-10 (Phase: Build)
- **Status**: Accepted
