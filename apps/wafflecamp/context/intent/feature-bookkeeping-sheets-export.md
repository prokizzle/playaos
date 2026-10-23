# Feature: Bookkeeping Sheets Export

## What
One-way export of camp data to a Google Sheet via SheetDB, across 7 tabs: Members, Shift signups, Shelters, Power, Headcount, Dietary, Menu. Header-mapped, replacing each tab's contents on sync.

## Why
The bookkeeper and ops volunteers live in Google Sheets. A one-way, header-mapped sync gives them live, familiar data while keeping the app's database the single source of truth.

## Acceptance Criteria
- Each tab is synced by exact name with a matching header row; the Members tab carries member + BM-ticket + dues columns plus dynamic `Shift: <type>` columns.
- Missing-header tabs are reported with a fix hint rather than silently failing.
- Export is one-way (Sheets never writes back to the DB).

## Related
- [Project Intent](project-intent.md)
- [Decision: Bookkeeping Sheets Export](../decisions/007-bookkeeping-sheets-export.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Draft
