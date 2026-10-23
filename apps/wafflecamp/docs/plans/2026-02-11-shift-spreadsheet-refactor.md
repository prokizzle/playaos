# Shift Management Refactor — Spreadsheet-First Design

**Date:** 2026-02-11
**Status:** Draft / Needs Review
**Trigger:** Stakeholder feedback — the current shifts interface is too confusing; they prefer managing shifts in Google Sheets.

---

## Problem Statement

The admin shifts page has grown into a complex multi-view interface with **4 tabs** (Calendar, Table, Staffing Matrix, Roster), **2 calendar sub-views** (Grid + Cards), **5 action buttons** (Publish, Export CSV, Bulk Edit, Bulk Create, Add Shift), and a detail modal with role management, self-service toggles, and deletion. 

The stakeholder's instinct to reach for Google Sheets tells us something important: **the interface has too many modes and too much cognitive overhead**. A spreadsheet is simple because it's one view, everything is inline, and you can see all the data at once.

### Current Component Count (shift-related)

| Component | Lines | Purpose |
|-----------|-------|---------|
| `page.tsx` | 188 | Server component, data fetching, action wiring |
| `shift-page-tabs.tsx` | 218 | 4-tab switcher + realtime + batch state |
| `shift-calendar-with-modal.tsx` | 293 | Grid/Card toggle, modal orchestration |
| `shift-calendar.tsx` | 186 | Card-per-day weekly view |
| `shift-calendar-grid.tsx` | 272 | Shift-type × day grid view |
| `shift-detail-modal.tsx` | 389 | Full-screen detail modal with roles, signups |
| `shift-table-view.tsx` | 388 | Sortable/filterable table |
| `shift-staffing-matrix.tsx` | 134 | Heatmap of coverage |
| `shift-roster-tab.tsx` | 294 | Pod/shelter grouping + batch select |
| `export-shifts-button.tsx` | 132 | CSV export |
| `publish-shifts-button.tsx` | 143 | Publish + notify modal |
| `bulk-create-shifts-dialog.tsx` | 261 | Multi-day shift creation |
| `bulk-edit-shifts-dialog.tsx` | ~200 | Clear/copy day operations |
| `create-shift-dialog.tsx` | 159 | Single shift creation |
| `assign-member-modal.tsx` | ~250 | Member assignment picker |
| `batch-assign-modal.tsx` | ~200 | Batch shift assignment |
| **Total** | **~3,700** | **16 components** |

That's a lot of surface area for what is fundamentally a table of shifts with people assigned to them.

---

## Options

### Option A: Simplify to Single Spreadsheet View (Recommended)

Replace the 4-tab, 2-sub-view setup with a **single, editable table** that feels like a spreadsheet. The table IS the interface — no separate calendar or staffing views needed.

**What it looks like:**

```
[Filter: Type ▾] [Filter: Status ▾] [Date Range ▾]    [+ Add Shift] [Bulk Create] [Export CSV]

Date         | Type           | Time          | Slots | Assigned           | Lead   | Status | Self-Serve | Actions
─────────────|────────────────|───────────────|───────|────────────────────|────────|────────|────────────|────────
Mon, Aug 25  | Waffle Service | 08:00–10:00   | 3/6   | Alice, Bob, Carol  | Alice  | ◉ Part | ☐          | [+] [✕]
Mon, Aug 25  | Dinner Prep    | 15:00–17:00   | 0/4   |         —          |   —    | ◉ Empty| ☐          | [+] [✕]
Tue, Aug 26  | Waffle Service | 08:00–10:00   | 6/6   | Alice, Bob, Car... | Bob    | ● Full | ☑          | [+] [✕]
...

[Showing 42 shifts · 12 empty · 28 partial · 2 full]
```

**Key design principles:**
- **One view.** No tabs, no view toggles. The table is the single source of truth.
- **Inline actions.** Click a name to remove them. Click [+] to add a member. Click a role to change it. No modals for common actions.
- **Inline expand.** Click a row to expand it for full roster detail (roles, dietary info, force-assigned flags). The expand replaces the detail modal.
- **Familiar sort/filter.** Column headers are sortable. Filters at the top. Feels like a spreadsheet.
- **Color-coded status.** Red/yellow/green dots for coverage. No badge soup.

**What gets removed:**
- Calendar card view (`shift-calendar.tsx`)
- Calendar grid view (`shift-calendar-grid.tsx`)
- Calendar wrapper (`shift-calendar-with-modal.tsx`)
- Tab switcher (`shift-page-tabs.tsx`) — replaced by single view
- Staffing matrix (`shift-staffing-matrix.tsx`) — the table already shows coverage
- Detail modal (`shift-detail-modal.tsx`) — replaced by inline expand

**What gets kept (mostly as-is):**
- Table view (`shift-table-view.tsx`) — becomes the primary view, enhanced with inline editing
- Roster tab (`shift-roster-tab.tsx`) — stays as a secondary section or drawer
- Export CSV button
- Publish/Notify button
- Create/Bulk Create dialogs
- All server actions
- Realtime subscription

**What gets enhanced:**
- `shift-table-view.tsx` gains inline member assignment (click [+] → dropdown, no modal)
- `shift-table-view.tsx` gains inline role editing (click role → dropdown)
- `shift-table-view.tsx` gains expandable row detail
- Page header gets a small summary bar (42 shifts · 12 empty · 28 partial · 2 full)

**Component count after: ~8** (down from 16)

---

### Option B: Two-Pane Layout (Table + Roster Side-by-Side)

Keep the spreadsheet table on the left (70%) and a compact roster panel on the right (30%). The roster panel shows who still needs shifts, and you can drag-drop or click-to-assign from roster → table.

**Pros:** Roster context is always visible while scheduling.
**Cons:** More complex layout, still two things to look at. May not feel simpler.

---

### Option C: Google Sheets Integration (Sync, Don't Replace)

Keep the database as source of truth but build a bi-directional Google Sheets sync. The stakeholder edits in Sheets, and the system reads from it.

**Pros:** Stakeholder gets exactly what they want.
**Cons:** Highest engineering effort. Requires Google API setup, conflict resolution, real-time sync complexity. Fragile. Data integrity risks. Would need an admin-facing "sync status" UI.

**Verdict:** Overkill for this problem. The issue isn't the data format — it's the UI complexity.

---

## Recommended Approach: Option A

### Phase 1: Consolidate to Single Table View

**Goal:** Remove tabs and multiple views. Make the enhanced table the only view.

| File | Change |
|------|--------|
| `page.tsx` | Remove `ShiftPageTabs`, render enhanced table directly |
| `shift-table-view.tsx` | Promote to primary view, add inline expand rows |
| `shift-page-tabs.tsx` | Delete |
| `shift-calendar.tsx` | Delete |
| `shift-calendar-grid.tsx` | Delete |
| `shift-calendar-with-modal.tsx` | Delete |
| `shift-staffing-matrix.tsx` | Delete |
| `shift-detail-modal.tsx` | Delete (functionality moves to inline expand) |

### Phase 2: Inline Actions

**Goal:** Common actions happen inline — no modals for assign, remove, role change.

| Feature | Implementation |
|---------|---------------|
| Assign member | Click [+] in the "Assigned" column → inline dropdown with available members |
| Remove member | Click member name → confirm tooltip → remove |
| Change role | Click role badge → inline dropdown |
| Toggle self-service | Already inline (toggle in table) |
| Delete shift | Already inline (trash icon in table) |

### Phase 3: Roster Access

**Goal:** Keep the roster accessible but not as a competing tab.

| Option | Description |
|--------|-------------|
| Drawer | "👥 Roster" button in header opens a slide-over panel |
| Collapsible section | Below the table, a collapsible "Members Needing Shifts" section |
| Filter integration | Add "Show unassigned members" as a table filter mode |

### Phase 4: Polish

- Summary stats in the header (total shifts, empty count, fill rate)
- Keyboard shortcuts (↑↓ to navigate, Enter to expand, Esc to close)
- Better empty states
- CSV import (if stakeholder wants to seed from existing spreadsheet)

---

## Migration Strategy

The refactor can be done incrementally:

1. **Phase 1 is safe** — just changing which component `page.tsx` renders. Old components stay in the codebase until Phase 1 is validated. No data model changes.
2. **Phase 2 is additive** — adds inline editing to the table view. Can be done feature-by-feature.
3. **Phase 3 is a UX decision** — needs stakeholder input on how they want to access the roster.
4. **Phase 4 is polish** — can happen anytime.

### Rollback

Since all server actions and database schema stay the same, rolling back is as simple as reverting `page.tsx` to use `ShiftPageTabs` again. The deleted components can be restored from git history.

---

## Questions for Stakeholder

Before implementing, we should clarify:

1. **Is the table view (Tab 2 today) close to what you want?** If yes, we're mostly deleting the other views and polishing the table.
2. **Do you want inline editing on the table** (click to assign, click to change role), or is the current modal workflow acceptable?
3. **How do you access the roster/member list?** Side drawer, section below table, or separate page?
4. **Do you need a date-range view** (seeing a whole week at a glance) or is date-sorted table sufficient?
5. **Would CSV import be useful?** (Paste from Google Sheets → create shifts in bulk)

---

## Appendix: What Google Sheets Gets Right

The stakeholder's preference for Sheets isn't about the tool — it's about the interaction model:

| Sheets Trait | Current UI | Proposed Fix |
|-------------|-----------|--------------|
| One view, everything visible | 4 tabs, 2 sub-views | Single table |
| Click cell to edit | Open modal → find field → edit → close | Inline editing |
| All data in flat rows | Nested cards, grids, matrices | Flat table rows |
| Sort by any column | Only in Table tab | Table is the only view |
| Filter at top | Only in Table tab | Promoted to primary position |
| Copy-paste friendly | Must use CSV export | Table data is selectable |
| No mode switching | Tab switching loses context | No tabs |
