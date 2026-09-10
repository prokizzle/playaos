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

## Related

- [Decision: Waffles Consumes the Public API](027-waffles-consumes-the-public-api.md)
- [Feature: Authentication](../intent/feature-authentication.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- [Anti-Pattern: RLS Keyed on Missing Claim](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md)
- [ADR-086](../../docs/decisions/086-api-member-token-alongside-org-key.md)

## Status
- **Created**: 2026-09-10 (Phase: Build)
- **Status**: Accepted
