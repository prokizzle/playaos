# Bookkeeping Section Design

**Linear Issue:** PLA-92
**Date:** 2026-03-20
**Status:** Approved

## Purpose

Add a Bookkeeping section to the admin portal for multi-year financial management, year lifecycle operations, and comprehensive data export. Finance pages handle day-to-day operations against the active year; Bookkeeping handles the higher-level view — closing years, starting new ones, reviewing past years, and exporting data.

## Navigation

New "Bookkeeping" section in admin sidebar with `requiredRole: "finance"`:

- **Active Year** — dashboard for the current active year (empty state if none)
- **Year Archive** — table of finalized years with drill-down to read-only detail
- **[Year] Setup** — dynamic label (e.g. "2027 Setup"), only visible when a `planning` year exists

## Year Lifecycle

### States

| State | Description | Finance Pages | Bookkeeping Visibility |
|-------|-------------|---------------|----------------------|
| `planning` | Year created, configurable. Fee tiers and pricing windows can be edited. | Not visible (empty state) | Year Setup page |
| `active` | Current operating year. At most one active at a time. | Full CRUD operations | Active Year page |
| `finalized` | Read-only. Financial data frozen. | Not visible | Year Archive detail |

### Transitions

```
planning → active → finalized
                        ↓
                   (auto-creates next year in planning)
```

- **Activate** (`planning → active`): Validates at least one fee tier exists. Blocks if another year is currently active.
- **Close Year** (`active → finalized`): Confirmation dialog. Auto-creates the next year in `planning` state with rolled-over fee tiers and pricing windows via `rolledFromYear`.
- No backwards transitions. Finalization is permanent.

### Constraint

Exactly 0 or 1 year can be `active` at any time. The "no active year" state is valid and handled by Finance page gating.

## Pages

### Active Year Page

**Route:** `/admin/bookkeeping`

Summary cards (server-side aggregation):
- **Revenue** — total dues collected, broken down by tier (from `duesSummary` view)
- **Budget** — total budgeted / spent / remaining (from `budgetTotals` view)
- **Vendors** — total quoted / paid / outstanding
- **Members** — total members, paid %, unpaid %

Actions:
- "Close Year" button with confirmation dialog
- "Export" button (xlsx download or Google Sheets)

**Empty state:** When no year is `active`, show banner: "No active camp year" with link to Year Setup (if planning year exists) or Year Archive.

### Year Archive Page

**Route:** `/admin/bookkeeping/archive`

Table columns: Year, Revenue Total, Budget Total, Vendor Total, Date Finalized. Each row links to a read-only detail view.

**Detail view route:** `/admin/bookkeeping/archive/[year]`

Same summary cards as Active Year, but read-only. Includes export button.

### Year Setup Page

**Route:** `/admin/bookkeeping/setup`

Only accessible when a `planning` year exists. Redirects to Active Year otherwise.

Displays:
- Year identifier and `rolledFromYear` reference
- Rolled-over fee tiers (editable: add, remove, adjust amounts)
- Rolled-over pricing windows (editable)
- "Activate Year" button (validates fee tiers exist, confirms no other active year)

## Finance Page Gating

All Finance operation pages (Payments, Dues, Budget, Vendors) check for an active year early:

```typescript
const activeYear = await getActiveYear(orgId);
if (!activeYear) {
  return <NoActiveYearBanner />;
}
```

`NoActiveYearBanner` links to Year Setup (if planning year exists) or Year Archive.

**Settings pages** (Fee Tiers, Pricing Windows, Discount Codes) remain always accessible regardless of year state.

## Export

Two export options available from Active Year page and Year Archive detail:

1. **Download .xlsx** — client-side generation via `exceljs`, multi-sheet workbook
2. **Create Google Sheet** — API integration, pushes to org's Google Drive

### Export Tabs

Tabs adapt to the camp's enabled features:

| Tab | Included | Feature Gate |
|-----|----------|-------------|
| Summary | Always | — |
| Members | Always | — |
| Dues Transactions | Always | — |
| Fee Tiers | Always | — |
| Budget | Always | `BudgetManagement` |
| Vendors | Always | — |
| Scholarships | Always | — |
| Shelters | Always | `ShelterManagement` |
| Inventory | Always | — |
| Shifts | Always | — |
| Packing List | Always | — |
| Tickets | Always | — |
| Early Arrival | Always | — |
| Kitchen Dashboard | Feature-gated | `KitchenManagement` |
| Menu Planning | Feature-gated | `KitchenManagement` |
| Kitchen Inventory | Feature-gated | `KitchenManagement` |
| Procurement | Feature-gated | `KitchenManagement` |

## Access Control

- All Bookkeeping pages: `requiredRole: "finance"`
- Year lifecycle actions (close, activate): finance role + confirmation dialog
- Export: finance role

## Data Model

No new tables required. Uses existing:
- `campYears` — year state, `rolledFromYear`
- `feeTiers`, `pricingWindows` — rolled over on year close
- `duesPayments`, `budgetItems`, `vendors`, `vendorPayments` — year-scoped financial data
- DB views: `memberDuesStatus`, `duesSummary`, `budgetSummary`, `budgetTotals`

New server-side logic:
- `closeYear(orgId, year)` — finalize year, create next year, copy fee tiers + pricing windows
- `activateYear(orgId, year)` — validate and transition to active
- `getActiveYear(orgId)` — shared helper for Finance page gating
- `getYearExportData(orgId, year)` — aggregate all tabs for export

## Testing

- Unit tests for year lifecycle state machine (transitions, rollover, constraint enforcement)
- Unit tests for export data aggregation per tab
- Component tests for summary cards, archive table, setup form
- Server action tests with auth mocks (finance role required)
- Empty state rendering when no active year

## Related Issues

- **PLA-132** — PDF export (backlog)
- **PLA-133** — QuickBooks API integration (backlog)
- **PLA-134** — Wave API integration (backlog)
- **PLA-135** — Google Sheets export integration (backlog)
