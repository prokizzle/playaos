# Settings Pages Cleanup Design

**Date:** 2026-03-09

## Problem

Three settings pages are either unused or misleading:

- **Pricing Windows** (`/admin/settings/pricing`): Never configured. Pricing is managed entirely through Givebutter campaigns and promo codes.
- **Google Data** (`/admin/settings/google-data`): Built to support a Google OAuth product demo. Not used in practice.
- **Fees** (`/admin/settings/fees`): Shows all fee tiers including base dues tiers, but base dues amounts and names are managed in Storyblok and Givebutter — not this page. Only RV fee tiers (`rv_30amp`, `rv_50amp`) are actually wired to the system via `calculateMemberFees()`.

## Solution

### Remove entirely

- `/admin/settings/pricing` — page, actions, tests, nav entry
- `/admin/settings/google-data` — page, actions, nav entry

### Rename and filter: Fees → RV Fees

- Rename page heading and nav entry from "Fees" to "RV Fees"
- Filter displayed tiers to only `rv_30amp` and `rv_50amp`
- Remove the Create Tier form (no need to create new tiers here; RV tiers are seeded)

### DB cleanup migration

- Delete any `fee_tiers` rows where `name NOT IN ('rv_30amp', 'rv_50amp')` (orphaned base dues rows)
- Delete any `pricing_windows` rows (all orphaned; feature is unused)

## What stays unchanged

- `pricing_windows` and `fee_tiers` tables remain in the schema
- All RV fee calculation logic (`fee-calculator.ts`, `shelter/actions.ts`) is untouched
- All other settings pages (Givebutter Widgets, Years, Dates, Cron, Integrations, Scheduling, Teams, Theme) are untouched

## Scope

- ~5 file deletions
- 3–4 file edits (fees page, fees actions, settings nav, cache invalidate)
- 1 DB migration (data cleanup only, no schema changes)
