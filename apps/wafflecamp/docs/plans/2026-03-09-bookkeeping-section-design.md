# Bookkeeping Section Design

**Date:** 2026-03-09

## Problem

The "Camp Years" settings page fails on discoverability. Admins cannot determine what it does from the name alone. It sits buried in Settings alongside unrelated configuration pages. Its interface — a few stat counts, a lessons-learned textarea, and lifecycle buttons — understates its significance: it controls the entire annual cycle of the app.

The feature needs a name that communicates lifecycle management, a location that reflects its importance, and an interface scaled to what it actually does and will do.

## Solution

Replace the single "Camp Years" settings page with a dedicated **Bookkeeping** section in the admin sidebar. The section contains three focused pages.

### Bookkeeping Section (new sidebar nav group)

| Page | Route | Purpose |
|---|---|---|
| Active Year | `/admin/bookkeeping/active-year` | Open, close, and roll over the current year |
| Year Archive | `/admin/bookkeeping/archive` | Browse and drill into any year's records |
| Exports | `/admin/bookkeeping/exports` | Consolidated data exports including Google Sheets |

"Camp Years" is removed from Settings. `/admin/settings/years` redirects to `/admin/bookkeeping/active-year`. The existing `/admin/export` page redirects to `/admin/bookkeeping/exports`.

---

### Active Year Page

The lifecycle control panel. Shows only the active year and any planning year — finalized years belong in the Archive.

**When a year is active:** a prominent card showing the year, "Active" badge, start date, and key stats. Primary action: **Close Year**, which opens a modal listing exactly what happens:
- Member attendance resets for the new year
- Vendors, inventory, discount codes, and important dates clone forward
- This year's records move to the Archive and remain fully accessible

**After closing:** the page surfaces a **Start Planning [Year+1]** prompt inline. Admins never need to visit the Archive to begin the next cycle.

**If a planning year exists alongside the active year:** a secondary card with an **Open [Year]** button to move it from planning to active.

**Status labels:**

| DB value | Display |
|---|---|
| `planning` | Upcoming |
| `active` | Active |
| `finalized` | Closed |

**Action labels:**

| Old | New |
|---|---|
| Finalize Year | Close Year |
| Begin [Year+1] | Start Planning [Year+1] |

---

### Year Archive Page

The historical record. Lists all years — closed, active, and planning — in reverse chronological order. Each row shows year, status badge, date range, and a headline stat.

Clicking any year opens a detail view at `/admin/bookkeeping/archive/[year]`:

- **Stats panel** — members attending, vendors, inventory, discount codes, important dates
- **Lessons Learned** — autosaving textarea (same as today)
- **Post-Burn Surveys** — placeholder section; wired up when surveys ship
- **Reports** — placeholder section for future year-end reports

No lifecycle actions appear here. If an admin views the active year from the Archive, a link directs them to Active Year for any actions.

---

### Exports Page

Consolidates all data export functionality in one place. Scattered export buttons across the app move here.

- **Year selector** at the top — export data for the active year or any archived year
- **Sections by data type** — Members, Payments, Vendors, Inventory, Shifts, etc.
- **Google Sheets export** (primary future feature) — generates a multi-tab Google Sheets doc via SheetDB or Google Drive API, one sheet per data type, for the selected year

The year selector connects Exports to the rest of Bookkeeping: when reviewing 2024 records in the Archive, an admin can jump directly to exporting 2024 data.

---

## What Stays Unchanged

- DB schema: `camp_years` table, `CampYearStatus` type, `rollover_year` RPC — no migrations
- All server actions and business logic — file moves and renames only
- Internal code identifiers: `camp_years`, `CampYearStatus`, `CAMP_YEAR_STATUSES`

## Scope

- 3 new route directories under `src/app/(portal)/admin/bookkeeping/`
- Sidebar nav: add Bookkeeping group, remove Camp Years from Settings
- 2 redirects: `/admin/settings/years` and `/admin/export`
- Status and action label updates in UI components
- Enhanced Close Year modal with rollover checklist
- Placeholder sections in year detail view for surveys and reports
- No DB migrations
