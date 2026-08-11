# 073 — Restore packing status `camp_has`

**Status:** Accepted
**Date:** 2026-08-11
**Supersedes in part:** [036-packing-status-model.md](./036-packing-status-model.md) (status set only; priority drop remains)

## Context

ADR-036 narrowed member packing status to `have / need / nope / packed` and migrated
`camp_has → have`. That collapsed a useful signal: “the camp already provides this, so I
do not need to bring or pack it” is not the same as “I own a copy.” Hosted MCP packing
tools (`playaos_set_packing_item_status`, item widgets) and the composed
`packing_item_status` store inherited the four-value enum, so agents could not mark
camp-provided gear correctly.

## Decision

1. **Restore `camp_has`** on:
   - `packing_item_status` (composed / MCP / dashboard path)
   - legacy `member_packing_items` and `member_custom_packing_items` (portal `/member/packing`)
2. **Meaning:** camp provides the item; the member does not need to acquire or pack it.
   Progress treats `camp_has` as ready alongside `have` and `packed` (still excluding `nope`).
3. **Do not reintroduce `review`.** Legacy `review` rows (if any) still normalize to `need`.
4. **Shared enum:** `PACKING_ITEM_STATUSES` in `@playa-os/db` is the single source for Zod,
   Drizzle CHECKs, MCP card actions, and portal status controls.

## Consequences

### Good

- MCP and portal can distinguish “camp provides” from “I have it.”
- One enum across composed and legacy packing writes.

### Bad

- Status set grows; UIs need a fifth control.
- Partially revisits ADR-036’s simplification.

## What we considered and rejected

- **MCP-only soft label without DB support** — writes would fail the CHECK.
- **Reuse `have` with notes** — agents and filters cannot query “camp provides” reliably.
