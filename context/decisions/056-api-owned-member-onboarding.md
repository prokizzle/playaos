# Decision: API-owned member onboarding

## Context
Waffles candidate acceptance exposed stale completion after signing; both camp interfaces currently derive their own preparation sequence.

## Decision
Use one server-owned gate plan, returned by the member gates endpoint and bootstrap. Existing authenticated APIs persist the underlying facts; completion is inferred. Publish shared gate behavior, forms and appearance through the three UI tiers. See [ADR-116](../../docs/decisions/116-api-owned-member-onboarding.md) for the contract, security and rollout.

## Rationale
Central rules prevent consumer drift; shared components let camps brand the experience without copying decision logic. No arbitrary completion flag can replace a real signature.

## Alternatives Considered
Cache-only fixes retain duplicated decisions. Generic completion flags diverge from underlying records. Client-only rules cannot serve non-React consumers.

## Outcomes
Implemented with 11,403 passing reviewed full-suite tests, 158 passing shared UI tests, workspace typechecks, and API/portal/platform/root production builds. Existing signatures drive completion; no duplicate completion storage was introduced. Gate status reads do not parse document content, and bootstrap defers document rendering until that gate is selected; malformed content cannot block earlier attendance/account steps or complete signing. External links and canonical legal interpolation cross bootstrap/SDK/kit boundaries; editable templates retain tokens. Host-injected optional name generation replaces host-relative requests. Search generations protect all picker updates, and signed-copy receipts live outside the active gate. Package publication and coordinated Waffles candidate acceptance follow the merged release.

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Member onboarding](../intent/feature-member-onboarding.md)
- [Pattern: Three-tier UI kit](../knowledge/patterns/ui-kit-three-tier.md)

- [Pattern: API-owned onboarding](../knowledge/patterns/api-owned-onboarding.md)

- [Pattern: Debounced search](../knowledge/patterns/debounced-async-search.md)

## Status
- **Created**: 2026-10-18 (Phase: Intent)
- **Status**: Accepted
