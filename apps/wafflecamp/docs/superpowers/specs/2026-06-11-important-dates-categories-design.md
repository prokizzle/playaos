# Important Dates: Add Meeting / Burn / On-Playa Categories (WAFW-410)

## Problem

`important_dates.category` accepts only 5 values: `dues`, `documents`, `tickets`, `event`, `other`. The catch-all `event` blurs together distinct concepts the team wants surfaced separately — pre-camp meetings, the official burn dates, and on-playa camp-specific events (Fancy Dinner, etc.). Admins currently overload `event` for all of these, which makes filtering, sorting, and the member-facing timeline less useful.

WAFW-410 also teases a larger idea: collapse the `meetings` table into `important_dates` so meetings flow through the same admin surface. That's out of scope here — see *Follow-ups* at the bottom.

## Scope

V1 (this PR): add 3 categories, keep the existing 5. No data migration. No meetings-table changes.

Out of scope: meeting-table unification (separate Linear issue), backfill existing `event` rows into specific types (separate Linear issue).

## Changes

### 1. Migration — `supabase/migrations/00284_extend_important_dates_categories.sql`

Replace the existing CHECK constraint:

```sql
-- Verify constraint name first; migration 00012 created the table with an inline
-- CHECK on `category`. Postgres auto-names inline constraints
-- `important_dates_category_check`. Confirm via:
--   SELECT conname FROM pg_constraint
--   WHERE conrelid = 'important_dates'::regclass AND contype = 'c';

ALTER TABLE important_dates DROP CONSTRAINT important_dates_category_check;
ALTER TABLE important_dates ADD CONSTRAINT important_dates_category_check
  CHECK (category IN ('dues','documents','tickets','event','meeting','burn','on_playa','other'));
```

No data backfill; existing rows keep their current category values, all of which are still valid under the new constraint.

After applying locally: `pnpm db:types` to regenerate TypeScript types.

### 2. Contract — `src/lib/contracts/important-dates.ts`

Extend three exports:

```ts
export const DATE_CATEGORIES = [
  "dues",
  "documents",
  "tickets",
  "event",
  "meeting",
  "burn",
  "on_playa",
  "other",
] as const;

export const CATEGORY_COLORS: Record<DateCategory, string> = {
  dues: "badge-primary",
  documents: "badge-secondary",
  tickets: "badge-error",
  event: "badge-outline",
  meeting: "badge-info",
  burn: "badge-warning",
  on_playa: "badge-accent",
  other: "badge-ghost",
};

export const CATEGORY_PRIORITY: Record<DateCategory, number> = {
  dues: 1,
  tickets: 2,
  documents: 3,
  burn: 4,
  on_playa: 5,
  meeting: 6,
  event: 7,
  other: 8,
};
```

Priority rationale: payment/admin obligations first (dues > tickets > documents), then the 3 new event-specific types in user-facing importance order (burn first because it's THE date, on_playa next for camp events, meeting last among events), then generic `event`, then `other`.

### 3. Admin form — `src/app/(portal)/admin/settings/dates/edit-date-row.tsx`

Add 3 `<option>` entries to the category `<select>` and 3 entries to the local `categoryColors` map. Better: drop the local `categoryColors` map at the top of the file and import `CATEGORY_COLORS` from `@/lib/contracts/important-dates` — DRY fix for an existing duplication.

Display labels for the dropdown:
- `meeting` → "Meeting"
- `burn` → "Burn"
- `on_playa` → "On Playa"

### 4. Tests — `src/lib/contracts/important-dates.test.ts`

Extend existing test suite:
- `assertValidDateCategory` accepts all 8 values; rejects unknown.
- `CATEGORY_COLORS` has an entry for every value in `DATE_CATEGORIES`.
- `CATEGORY_PRIORITY` has an entry for every value in `DATE_CATEGORIES` and values are unique.
- `buildTimeline` correctly groups/sorts with the new categories present.

## Display labels — single source

There's no existing "display label" lookup table; the admin form hard-codes labels via the `<option>` text. The dropdown will use the labels above directly. If a label map turns out to be needed elsewhere (member widget, future MCP tool), that's a separate refactor — YAGNI for V1.

## File Structure

- New: `supabase/migrations/00284_extend_important_dates_categories.sql`
- Modify: `src/lib/contracts/important-dates.ts`
- Modify: `src/lib/contracts/important-dates.test.ts`
- Modify: `src/app/(portal)/admin/settings/dates/edit-date-row.tsx`
- Regenerate: `src/types/database.ts` (via `pnpm db:types`)

## Error Handling

No new error paths. Existing `assertValidDateCategory` already throws `ContractError` on unknown values; just the allow-list grows.

The DB CHECK constraint enforces the same allow-list. Any code path that bypasses `assertValidDateCategory` and writes a stale value would surface as a Postgres error at write time — surfaced to admins via the existing server-action error envelope.

## Testing

- Unit: extend `important-dates.test.ts`.
- Manual: open `/admin/settings/dates`, edit a row, confirm the dropdown shows 8 options, save with `burn` selected, refresh, confirm the badge color is `badge-warning`.
- No E2E test needed — admin-only, low-risk surface.

## Risks + Decisions

- **CHECK constraint name brittleness:** Migration assumes Postgres named the constraint `important_dates_category_check`. If it didn't, the DROP fails. Mitigation: implementer queries `pg_constraint` to confirm the name before writing the migration (one-line `psql` check against local Supabase).
- **No mobile-app contract change:** Categories are returned as raw strings via `/api/member/dashboard` — the mobile app already handles unknown values gracefully (per `docs/api/README.md` schema where category is typed as `string`). No coordination required.
- **Member widget:** `src/components/dashboard/important-dates-widget.tsx` renders categories. Confirm during implementation that it doesn't break on unknown categories; if it has a hardcoded color map, apply the same import-from-contract DRY fix.

## Follow-ups (separate Linear issues, to be filed alongside this PR)

1. **WAFW-XXX: Meeting category unification — phase 1.** Add meeting-shape fields to `important_dates` (location, time-of-day, optional RSVP link) so the `meeting` category can replace the standalone meetings UI for simple announcements. Dual-write from meetings into important_dates for member-facing views; keep meetings table for RSVP. ~3-5 day project.
2. **WAFW-XXX: Meeting table merge — phase 2.** Migrate `meetings` rows into `important_dates` with subtype attributes (RSVP, mandatory flag, target group). Retire `/admin/meetings` UI. Port RSVP logic to important_dates. Multi-PR. Depends on phase 1 landing first.

## Out of Scope (V2+)

- Per-category notification defaults
- Per-category icon (lucide-react) alongside color
- Backfill existing `event` rows into the new specific types
- Member-facing category filter UI on `/member/important-dates`
