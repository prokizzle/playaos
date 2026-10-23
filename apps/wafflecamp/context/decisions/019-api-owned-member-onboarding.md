# Decision: API-owned member onboarding

## Context
The member layout currently reconstructs preparation rules and can retain stale agreement progress after signing.

## Decision
For the PlayaOS backend, consume the canonical member bootstrap gate plan through the facade and render `MemberOnboarding` from `@playaos/ui-kit`. The kit handles forms and authoritative refresh; Waffles supplies artwork, copy, header, and authenticated server actions. Keep the existing legacy workflow behind its backend flag. Never fall back to legacy rules after an API failure. Use the API's active camp year for onboarding writes.

## Rationale
Camp branding should not require a second decision tree. Existing signatures remain the source of truth, and failed reads do not grant access.

## Alternatives Considered
Cache invalidation alone fixes the immediate symptom but retains duplicate rules. Arbitrary completion flags could bypass real agreements.

## Outcomes
Implemented against PlayaOS ADR-116 in [PlayaOS PR #2160](https://github.com/feeling-mindful/playa-os/pull/2160). The same shared component stays mounted across refreshed server layouts and receives the member shell through its ready-content outlet, preserving saved shelter confirmations until authoritative progress is loaded. Shared-package and consumer regression suites cover this transition; registry-package regression tests and the production build passed, as recorded in the changelog. The production backend remains unchanged.

## Related
- [Shared portal extraction boundary](../../../../docs/decisions/122-shared-camp-portal-components.md) — the member document route now reuses shared signing and receipt primitives, with authenticated host actions and canonical gate refresh.
- [Feature: Auth & Access](../intent/feature-auth-access.md)
- [Pattern: Cache invalidation](../knowledge/patterns/cache-invalidate-only.md)

## Status
- **Created**: 2026-10-18
- **Status**: Accepted
