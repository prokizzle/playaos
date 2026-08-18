# ADR-080: Member packing notes live on packing_item_status

**Status**: Accepted
**Date**: 2026-08-18
**Context**: PLA-1071 migrates portal packing off `member_packing_items`. That table's `member_notes` had no destination on the composed status store, and item `notes` already mean something else.

## Decision

Add `packing_item_status.member_notes` (nullable text). Per-user annotations stay on the status row keyed by `(supabase_user_id, slug, year)`. Composed item `notes` (template / camp / personal layers) are unchanged.

Do **not** drop `member_packing_items` or `member_custom_packing_items` in the same change. Portal reads/writes the composed path; a follow-up drop waits on production verify so notes and statuses are known to have landed.

## Rationale (or "Why X over Y")

Member notes are "I already bought this tent," not "cap exposed rebar." Folding them into item `notes` would overwrite camp/template copy. A new table would duplicate the status key. Dropping notes would lose live user-authored text.

Custom portal items become `personal_items` (`me:<uuid>`) plus a status row. Camp-list checkoffs map to `overrides_slug` or `camp:<item uuid>`.

## Consequences

### Good
- One status store for MCP, dashboard, and portal, including personal annotations.
- Item notes and member notes can both render.

### Bad
- Existing camps still have frozen `packing_list_items` copies; those show as camp adds beside the curated base until the deferred dedupe PR.
- Old tables remain until the drop migration.

## What we considered and rejected

- **Put notes on personal_items only** — that misses annotations on base and camp items.
- **Reuse composed item `notes`** — collides with layer notes (ADR-071).
- **Drop member notes** — violates the PLA-1071 data-preservation requirement.

## Related

- Linear: [PLA-1071](https://linear.app/feelingmindful/issue/PLA-1071)
- [Feature: Camp Logistics](../../context/intent/feature-camp-logistics.md)
- [ADR-071 packing composition](071-packing-list-composition.md)
