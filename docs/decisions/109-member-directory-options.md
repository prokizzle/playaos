# ADR-109: Member-safe directory filter options

Date: 2026-10-12
Status: Accepted

## Context
The native directory needs the acting member's shelter and camp shift-type names to construct its filters. Administrative shift-type configuration must remain restricted.

## Decision
Expose GET `/api/v1/members/me/directory-options` with `members:read` and a verified member token. Return only `{ year, myShelterId, shiftTypes: [{ id, name }] }`. Resolve the active camp year on the server; fail with a configuration error if none exists. The domain query owns privileged access, joins shelters with organization ownership, and selects only the acting profile's confirmed assignment in that year. Shift types are organization-wide reference data, without a year column. Return only their identifiers and names, ordered by name and identifier. No caller profile, organization or year override is supported. The administrative shift-type endpoint is unchanged.

## Alternatives
Bootstrap returns the assignment identifier rather than the shelter identifier. Administrative type reads over-fetch and are forbidden to members. Client-side private database reads would bypass the public API boundary.

## Validation
Exercise required member authentication, organization-scoped profile resolution, ordinary-member access, server-owned year, confirmed assignment and both sides of the tenant join, safe field projection and failures without fallback.

## Related
- [Directory decision](../../context/decisions/047-mobile-directory.md)
- [Public API](../../context/intent/feature-public-api-and-embeds.md)
