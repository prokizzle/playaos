# Decision: Member packing notes live on packing_item_status

## Context

Portal packing checkoffs carried per-member notes with no column on the composed status store.

## Decision

`packing_item_status.member_notes` holds per-user annotations. Item `notes` stay the composed layer field. See [ADR-080](../../docs/decisions/080-packing-status-member-notes.md).

## Related

- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Decision: Packing status includes camp_has](./016-packing-status-camp-has.md)
- [ADR-071 packing composition](../../docs/decisions/071-packing-list-composition.md)
- [ADR-080](../../docs/decisions/080-packing-status-member-notes.md)

## Status
- **Created**: 2026-08-18 (Phase: Build)
- **Status**: Accepted
