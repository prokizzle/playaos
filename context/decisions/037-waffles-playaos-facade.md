# Decision: waffles-admin's PlayaOS backend facade

## Context

[Decision 027](027-waffles-consumes-the-public-api.md) and
[Decision 028](028-api-member-token-alongside-org-key.md) settled that waffles-admin reaches PlayaOS
over REST `/api/v1` (org API key + member JWT). The remaining question was the shape of the adapter
inside waffles-admin, and how an org-key-only path is kept out of request code.

## Decision

waffles-admin adopts its backend through a **domain-operation facade** under `src/lib/playaos/`.
Each domain exposes the operations the app needs, with `legacy` (existing Supabase) and `playaos`
(`@playaos/api-client`) implementations — not a query-builder shim.

- `getPlayaos(memberToken)` builds the client with `withMember(token)`; the facade cannot be built
  without a member token.
- `system.ts`'s `getSystemClient()` is org-key-only, for cron and webhook routes only, not
  re-exported from the barrel, and fenced by an import-guard test.
- One global `PLAYAOS_BACKEND=legacy|playaos` flag, read once, default `legacy`, flipped once at
  Phase 5. `PLAYAOS_BACKEND__<DOMAIN>` overrides are local/rehearsal only and throw in production.
- `PLAYAOS_API_URL` / `PLAYAOS_API_KEY` are server-side env only.

The session domain is the first proven through the seam (`GET /members/me` vs the Supabase profile
read).

See [ADR-095](../../docs/decisions/095-waffles-playaos-facade.md).

## Related

- [Decision: waffles-admin consumes the public API](027-waffles-consumes-the-public-api.md)
- [Decision: Member Token Alongside Org Key](028-api-member-token-alongside-org-key.md)
- [Decision: Authenticated Writes Move to /api/v1](029-authenticated-writes-move-to-api-v1.md)
- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [ADR-095](../../docs/decisions/095-waffles-playaos-facade.md)

## Status
- **Created**: 2026-09-24 (Phase: Build)
- **Status**: Active
