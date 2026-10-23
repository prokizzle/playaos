# Decision: Bookkeeping Sheets Export Technical Approach

## Context
Giving the bookkeeper/ops live camp data in Google Sheets.

## Decision
A server action (`src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.ts`) builds typed row sets for 7 tabs (Members, Shift signups, Shelters, Power, Headcount, Dietary, Menu) and syncs each via the SheetDB client (`src/lib/sheetdb/client.ts`), replacing tab contents and mapping by the row-1 header. Selectors (`str`/`joinList`) normalize cells (null → ""). Members tab includes dynamic `Shift: <type>` columns. Export is one-way; Sheets never writes back. Empty-header tabs are surfaced with a fix hint.

## Rationale
Ops volunteers live in Sheets; a one-way, header-mapped sync gives familiar, live data while the database stays authoritative.

## Alternatives Considered
- **Google Sheets API directly** — OAuth/service-account complexity vs SheetDB's simple REST bridge.
- **CSV download** — no live sync.
- **Two-way sync** — would split the source of truth and risk corruption.

## Outcomes
- Header-mapped sync has one sharp edge: SheetDB silently drops any row key with no matching row-1 header. A tab
  can look "synced" (no error, correct row count) while a whole column is blank. Missing *tabs* raise; missing
  *columns* do not.
- Counts that feed the export must key off the same restriction constants the profile form writes. The
  `daily_headcount` view drifted to hyphenated keys and reported zeros for months (fixed in migration `00290`,
  2026-07-26). Values are normalized on read rather than backfilled, since legacy imports carry title-cased and
  space-separated variants.
- A headcount serving both ops and procurement needs more than one column. `daily_headcount` fused "confirmed
  present" with "we have no dates for this person", so nobody could tell which they were reading. It now exports
  `total_present` / `unknown_dates` / `projected_present` and each consumer reads the one it needs — logistics the
  confirmed count, the kitchen the projection (migration `00292`, 2026-07-26).

## Related
- [Project Intent](../intent/project-intent.md)
- [Feature: Bookkeeping Sheets Export](../intent/feature-bookkeeping-sheets-export.md)
- [Decision: Tech Stack](001-tech-stack.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Accepted
