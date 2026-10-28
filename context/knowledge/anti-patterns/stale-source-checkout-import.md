# Anti-pattern: Importing a stale local checkout

## Problem

A local mobile main checkout pointed at e889fac while remote main was eight commits ahead at 9f1da34. The remote changes included member API migration, guarded offline writes, maintenance handoff and Burn retirement. Importing local HEAD would have restored retired code and omitted current work even though the local tests passed.

## Use instead

Resolve the source remote branch before selecting a snapshot and record its immutable SHA. Clone/filter in a separate temporary repository; preserve the original working tree and unrelated edits. Check the delta if remote changes during the import, especially feature retirement or security/data-boundary work. Pin the accepted snapshot intentionally rather than chasing unrelated updates indefinitely.

Validate and generate provenance against that snapshot. Test counts from a discarded source revision do not validate its replacement. Preserve existing source migration/deployment distinctions; code on main does not establish native production activation.

## Related

- [Workspace import](../../decisions/064-wafflecamp-mobile-workspace.md)
- [Camp experience intent](../../intent/feature-camp-websites.md)
- [Consumer isolation](../patterns/camp-consumer-isolation.md)
- [ADR-127](../../../docs/decisions/127-wafflecamp-mobile-workspace.md)

## Status

- **Created**: 2026-10-27
- **Status**: Active
