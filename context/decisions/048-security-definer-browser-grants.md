# Decision: Explicit browser grants for privileged functions

## Decision

Internal privileged functions are service-only. Browser access is retained only for reviewed,
exact-signature RLS predicates. The runtime catalog audit guards new exposures.

## Rationale and Alternatives

See [ADR-110](../../docs/decisions/110-security-definer-browser-grants.md). PUBLIC revocation does
not remove Supabase's explicit browser grants; revoking all functions would break RLS predicates.

## Outcomes

Live catalog audit confirmed the gap. The isolated runtime suite passes 240 tests; root unit tests pass 11,094 tests. Production deployment and live grant-verification evidence are tracked on [PLA-1374](https://linear.app/feelingmindful/issue/PLA-1374); local checks alone do not establish production state.

## Related

- [Anti-pattern: PUBLIC-only revocation](../knowledge/anti-patterns/public-only-function-revocation.md)
- [Feature: Multi-tenancy](../intent/feature-multi-tenancy.md)
- [Decision: Browser-session RLS](015-browser-session-rls.md)

## Status

- **Created**: 2026-10-12 (Phase: Build)
- **Status**: Accepted
