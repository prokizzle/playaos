# Decision: Member-safe mobile directory

## Context
Mobile directory filtering and details must preserve camp boundaries without using private profiles.

## Decision
[ADR-106](../../docs/decisions/106-mobile-directory-summary-contract.md) defines an explicit,
member-authenticated directory mode on the canonical members list, with filters before pagination
and a fixed display-safe projection regardless of caller role.

## Rationale
A separate query mode preserves existing admin list behavior and prevents email-search inference.

## Alternatives Considered
Private detail reads and client-side whole-camp filtering were rejected in ADR-106.

## Outcomes

[ADR-109](../../docs/decisions/109-member-directory-options.md) adds member-safe directory filter choices, with self-only confirmed shelter membership and minimal camp shift-type fields. The canonical OpenAPI export and generated reference/navigation are committed together; both documentation drift checks pass.

Directory attendance history excludes future calendar years, matching self-profile history; active-camp-year attendance remains available independently, and general admin annual history remains unchanged.

Shelter filtering verifies both assignment and referenced shelter tenant ownership; the ID-only foreign key alone cannot establish the boundary.

Summary and directory projections reuse member-detail string-map sanitization for opted-in social JSON; malformed values are omitted.


Shelter membership filtering requires confirmed assignments, excluding invitations and declined requests.

Local implementation and verification are recorded in the changelog; deployment is separate.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Feature: Marketplace and Directory](../intent/feature-marketplace-and-directory.md)
- [Decision: API Paradigm](010-api-paradigm.md)

## Status
- **Created**: 2026-10-10 (Phase: Build)
- **Status**: Accepted
