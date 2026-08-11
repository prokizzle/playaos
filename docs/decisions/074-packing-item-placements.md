# 074 — Slug-keyed packing placements (containers)

**Status:** Accepted
**Date:** 2026-08-11

## Context

Account-scoped packing already had `containers` and `personal_items.container_id` for the
dashboard organizer, but composed packing (template + personal slugs via MCP / public API)
only tracked triage status (`have` / `need` / `nope` / `packed` / `camp_has`). Agents could
not CRUD bags or put arbitrary list items into them.

## Decision

1. **`packing_item_placements`** — `(supabase_user_id, slug, year) → container_id`, unique
   per user/slug/year. Same slug identity as `packing_item_status` and the packing resolver.
2. **Coupling** — place or move into a container upserts status to `packed`; unpack (clear
   placement) sets status to `have`. Manual status writes do not create or clear placements.
3. **Capacity** — descriptive only (`containers.size` + `containers.notes`). No numeric
   capacity or enforcement. API/MCP `description` maps to `notes`.
4. **Delete container** — app code sets placed items to `have`, then deletes the container;
   FK `ON DELETE CASCADE` removes placement rows.
5. **Backfill** — one-shot from `personal_items.container_id` for the current calendar year.
   Legacy `personal_items.container_id` remains for the dashboard organizer until a follow-up
   migrates that UI to placements.

## Consequences

### Good

- MCP and `/api/public/packing` can pack any composed-list slug into a bag.
- Placement (“in a container”) and triage status stay distinguishable; list filters use
  placement.

### Bad

- Dual stores until the organizer UI drops `personal_items.container_id`.
- Status can still be `packed` without a placement (manual triage).

## What we considered and rejected

- **Only personal_items.container_id** — template/base slugs cannot be packed without
  materializing personal rows first.
- **Numeric capacity enforcement** — not needed for v1; size stays freeform text.
