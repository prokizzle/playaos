# Decision: One import per org, and imported years are finalized by an operator

## Context

The platform importer leaves every imported camp year planning, and the portal refuses to finalize
or archive it. Two runs for the same org could otherwise race each other, or a finalize could
complete a year that is still missing rows.

## Decision

A `public.migration_runs` row is a per-org lease: one running import or finalize per org, with a
timer heartbeat, a fence in every write transaction, and expiry after 15 minutes without a beat. The
row is also the run's audit record. A platform admin finalizes one imported year at a time under
Org > Import. The finalize refuses while any source row of the year is not imported, then completes
the year and records it verified, which lifts the portal refusal.

See [ADR-133](../../docs/decisions/133-platform-import-lease-and-operator-finalize.md).

## Related

- [ADR-133](../../docs/decisions/133-platform-import-lease-and-operator-finalize.md)
- [ADR-132](../../docs/decisions/132-event-scope-on-published-contracts.md)
- [Decision: Canonical organization events and participation](065-canonical-event-operations.md)
- [Feature: Events across an enduring organization](../intent/feature-event-operations.md)

## Status
- **Created**: 2026-11-12 (Phase: Build)
- **Status**: Accepted
