# 036 — Packing status model (drop priority, member status = have/need/nope/packed)

**Status:** Superseded in part by [ADR-073](./073-packing-status-camp-has.md) (status set; priority drop still stands)
**Date:** 2026-06-17
**Revised:** 2026-08-11

## Context

The packing and checklist templates carried a `priority` field (`packing_list_items.priority`, `checklist_items.priority`, `member_custom_packing_items.priority`) with a CHECK of `must / nice / optional / na`, defaulting to `nice`. The default org packing/checklist content (seeded from Jessie Newburn's Burning Man Packing List — see #1005) contains **no priority data**: there is no priority column, label, or consistent color scheme in the source sheet, so every seeded item was uniformly `nice`. The field added no signal and misrepresented the source.

Separately, the per-member packing tracking status (`member_packing_items.status`, `member_custom_packing_items.status`) used `review / camp_has / have / need / packed`, where `review` (the default) and `camp_has` were unclear and rarely meaningful to members.

## Decision

1. **Drop `priority`** from `packing_list_items`, `checklist_items`, and `member_custom_packing_items` (with their CHECK constraints). The template is just category + name + notes; the admin priority UI is removed.
2. **Member packing status = `have / need / nope / packed`**, default `need` (`nope` = decided not to bring). Applies to `member_packing_items` and `member_custom_packing_items`. Existing data migrates `review → need`, `camp_has → have`.
3. **Checklist tracking is unchanged** — it remains a `completed` boolean (`member_checklist_progress.completed`, `member_custom_checklist_items.completed`); checklist only loses its template `priority`.

> **Amendment (ADR-073):** `camp_has` is restored as a first-class status on
> `packing_item_status` and the legacy member packing tables. Priority remains dropped;
> `review` remains retired.

## Consequences

- The model reflects the source (a curated list with notes, no priority) and gives members a clear per-item state that mirrors the source sheet's "Have it" / "Packed" columns plus an explicit opt-out (`nope`).
- The migration (`20260617050000`) is destructive (DROP COLUMN) but the dropped data was uniformly `nice`; status data is migrated, not lost. It is ordered after the seed migration (`20260617040000`) so a fresh environment seeds then drops cleanly.
- Admin packing-list UI loses the priority select/badge/"must" count; member packing UI shows have/need/nope/packed.
- Already-seeded prod data: `priority` columns dropped; existing member packing statuses migrated in the same transaction.
