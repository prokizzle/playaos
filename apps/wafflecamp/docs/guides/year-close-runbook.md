# Year Close Runbook (Bookkeeping)

Use this runbook for the annual close/rollover workflow in `Bookkeeping`.

## Pre-close checklist

- Confirm the target year is in `active` status on `Admin > Bookkeeping > Active Year`.
- Confirm all required end-of-year entries are complete (Givebutter scholarship code usage reconciled, important dates reviewed).
- Capture/export backup packets from `Admin > Bookkeeping > Exports`.
- Notify operators that closing is irreversible for lifecycle state (year moves to finalized/archive context).

## Close year

1. Open `Admin > Bookkeeping > Active Year`.
2. Click `Close {year}` on the active year card.
3. In the confirmation modal, verify carry-over/reset notes:
   - Clones forward later: `important_dates`.
   - Resets in new year: attendance and year-scoped assignments.
4. Confirm close.

Expected result:
- Year status becomes `finalized`.
- Year appears in `Bookkeeping > Year Archive`.

## Start planning next year

1. On the finalized year card in `Active Year`, click `Start Planning {year + 1}`.
2. Confirm action.

Expected result:
- New `camp_years` row is created with status `planning`.
- `important_dates` are cloned for the new year.
- Givebutter discount codes remain managed in Givebutter; local rollover does not clone them.
- Year-scoped attendance/assignment data starts empty.

## Post-rollover validation checklist

- `Active Year` shows the new planning year.
- `Exports` page default year matches the new planning year.
- Export packet filenames include the new year.
- `Year Archive` still shows the finalized previous year and links to detail page.
- Archive detail clearly indicates historical/snapshot context.

## Failure and incident guidance

- If close action fails:
  - Read inline error on `Active Year`.
  - Verify year status transition is valid (`active -> finalized` only).
- If start planning fails:
  - Confirm source year is `finalized`.
  - Confirm destination year does not already exist.
  - Check latest rollover migration is applied (`00275_drop_legacy_discount_tables.sql` or later).
- If data appears inconsistent:
  - Re-run exports and verify year filters.
  - Inspect `camp_years` and `important_dates` rows directly in Supabase.
  - Escalate with error text and affected year pair (`from_year`, `to_year`).
