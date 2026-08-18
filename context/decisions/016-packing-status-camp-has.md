# Decision: Packing status includes camp_has

## Context

Members and MCP agents need to mark gear the camp already provides without implying
personal ownership (`have`) or a packed bag (`packed`).

## Decision

Packing item status is `have | need | nope | packed | camp_has`. See
[ADR-073](../../docs/decisions/073-packing-status-camp-has.md). Priority remains dropped
(ADR-036).

## Related

- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Decision: MCP and Agent Access](./011-mcp-agent-access.md)
- [Anti-Pattern: Collapsing a restored enum in normalize helpers](../knowledge/anti-patterns/normalize-collapses-restored-enum.md)
- [ADR-036](../../docs/decisions/036-packing-status-model.md)
- [ADR-071 packing composition](../../docs/decisions/071-packing-list-composition.md)
- [ADR-073](../../docs/decisions/073-packing-status-camp-has.md)
- [Decision: Member packing notes live on packing_item_status](./022-packing-status-member-notes.md)

## Status
- **Created**: 2026-08-11 (Phase: Build)
- **Status**: Accepted
