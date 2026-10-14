# Decision: Durable broadcast preparation

## Decision

Custom audiences are prepared through pgmq and the existing authenticated Node job runner, with durable recipient progress, bounded provider calls and explicit uncertain-send reconciliation. The complete decision is [ADR-112](../../docs/decisions/112-durable-broadcast-preparation.md).

## Related

- [Feature: Communications](../intent/feature-communications.md)
- [Feature: Public API and embeds](../intent/feature-public-api-and-embeds.md)
- [Pattern: Background queue work](../knowledge/patterns/background-queue-work.md)

## Status

- **Created**: 2026-10-13 (Phase: Build)
- **Status**: Accepted
