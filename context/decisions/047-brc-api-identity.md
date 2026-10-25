# Decision: BRC OAuth and API-resolved member identity

## Decision
BRC follows the current auth-host OAuth facade and resolves camp profile identity through a member-bound public API call, using protected server-side session and transaction cookies. The technical decision and rationale live in [ADR-121](../../docs/decisions/121-brc-current-oauth-and-member-identity.md).

## Related
- [BRC administration](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md) — guarded camp operations and current saved state.
- [BRC member portal adoption](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md) — verified self-service and safe directory boundaries; staged acceptance remains separate.
- [Feature: Branded camp websites](../intent/feature-camp-websites.md)
- [Feature: Authentication](../intent/feature-authentication.md)
- [Feature: Public API and embeds](../intent/feature-public-api-and-embeds.md)
- [Pattern: Camp consumer isolation](../knowledge/patterns/camp-consumer-isolation.md)
- [Decision: Member token alongside org key](028-api-member-token-alongside-org-key.md)

## Status
- **Created**: 2026-10-23 (Phase: Build)
- **Status**: Accepted — implementation tracked by `playa-j7g`; production verification remains a release gate.
