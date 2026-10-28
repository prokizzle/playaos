# ADR 0015: Dashboard API adoption

## Status
Accepted — 2026-10-11. Authorized continuation of the cutover.

## Context
Home/readiness still queried the legacy database while profile, inbox, dates and shifts had API boundaries.
The companion now has a corrected legacy contract and ADR-108 canonical self-only equivalent.

## Decision
Read `/api/member/dashboard?dateFrom=...` using a local calendar cutoff and the authenticated API helper.
Validate the response and require JSON failure metadata before trusting statuses. Normalize null optional
fields and restore failure names to a Set. Version the cache by account, API host, and local day under
its existing dashboard invalidation prefix. Do not hydrate old direct-query snapshots or fall back to
legacy storage. Signing and payment-change refresh invalidate the dashboard alongside their own data.
Preserve existing requirement rules and independent Home resources. Native authentication/deployment
and live device acceptance remain separate; canonical API deployment precedes companion/native adoption.

## Rationale
A validated shared contract preserves unknown states and tenant identity while removing live legacy reads.

## Alternatives
Endpoint swapping without failure normalization recreates false completion. Portal checklist reuse changes
native requirements. A client direct-database fallback defeats canonical authentication isolation.

## Outcomes
See the Context Mesh changelog for local validation. No release or auth activation implied.

## Related
- [Decision: Dashboard API boundary](../../context/decisions/013-dashboard-api-boundary.md)
