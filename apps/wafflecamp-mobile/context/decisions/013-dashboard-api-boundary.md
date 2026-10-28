# Decision: Dashboard API boundary

## Context
The Home aggregate was the remaining live legacy read for preparation status.

## Decision
Use the authenticated dashboard API with a validated response, explicit Set failure normalization, nullable
amounts, and account/host/local-day cache identity. Retain the dashboard invalidation prefix and invalidate
it after signatures and payment status changes. No legacy fallback. [ADR 0015](../../docs/adr/0015-dashboard-api-adoption.md)
records the approach and deployment order.

## Rationale
A shared self-scoped contract avoids mixed identity and false completion while preserving current requirements.

## Alternatives Considered
Raw JSON failure metadata and old hydrated caches are unsafe. Direct database fallback defeats cutover.

## Outcomes
See local verification in the changelog; deployments and device acceptance remain separate.

## Related
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Pattern: Normalize server rows at the data boundary](../knowledge/patterns/row-mapping.md)
- [Feature: Readiness and member home](../intent/feature-readiness-and-home.md)
- [Decision: Runtime authentication and mixed data access](002-auth-and-backend-boundaries.md)

## Status
- **Created:** 2026-10-11 (Phase: Build)
- **Status:** Accepted
