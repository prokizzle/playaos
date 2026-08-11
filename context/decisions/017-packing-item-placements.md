# Decision: Packing item placements (containers)

## Context

Assistants and the public API need to put packing-list items into bags/totes and query
what is still unpacked, without inventing a second item identity system.

## Decision

Physical placement is stored in `packing_item_placements` keyed by `(user, slug, year)`,
pointing at account-owned `containers`. Placing sets status `packed`; unpacking sets
`have`. Capacity is descriptive (`size` / notes) only. See
[ADR-074](../../docs/decisions/074-packing-item-placements.md).

## Related

- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Decision: MCP and Agent Access](./011-mcp-agent-access.md)
- [Decision: Packing status includes camp_has](./016-packing-status-camp-has.md)
- [ADR-071 packing composition](../../docs/decisions/071-packing-list-composition.md)
- [ADR-074](../../docs/decisions/074-packing-item-placements.md)

## Status
- **Created**: 2026-08-11 (Phase: Build)
- **Status**: Accepted
