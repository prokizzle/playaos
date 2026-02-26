# Shift Calendar Improvements — Design

## Problem

The admin shift calendar has UX friction in three areas:

1. **Assignment workflow** lacks shelter/pod awareness. Admins assign members individually with no visibility into who lives together or who still needs shifts. No batch assignment capability.
2. **Calendar views** have inconsistencies: different week start days (Sunday vs Monday), no today indicator, raw ISO dates in the detail modal, broken mobile layout (hard-coded 7-column grid), and stale coverage badges after mutations.
3. **Quota tracking** exists in code (`getMemberShiftQuotaStatus`) but is not surfaced during the assignment workflow.

Members do not self-assign shifts. All assignment is admin-driven with discretion over who to place where, preferring to group shelter mates and pod mates on the same shifts.

## Design

### Two-Tab Layout

The shifts page gets two tabs: **Calendar** (existing, polished) and **Roster** (new).

#### Calendar Tab

Existing grid and card views with the following fixes:

- **Week start**: Both views standardized to Sunday (`weekStartsOn: 0`). The grid view currently uses Monday; the card view already uses Sunday.
- **Today indicator**: Ring highlight (`ring-2 ring-primary`) on card view day columns, subtle background (`bg-primary/5`) on grid view columns for today's date.
- **Formatted dates**: Detail modal header changes from raw ISO string to `"EEEE, MMMM d"` (e.g., "Monday, August 25").
- **Mobile responsive**: Card view grid changes from `grid-cols-7` to `grid-cols-2 sm:grid-cols-4 lg:grid-cols-7`.
- **Stale data fix**: Call `router.refresh()` after assign/remove mutations in the detail modal.
- **Action buttons**: Collapse into a dropdown menu below `md` breakpoint.

#### Roster Tab

All members grouped by Pod and Shelter with shift quota status:

```
[Filter bar: "Show: All | Needs Waffle | Needs Dinner | Unassigned"]

Pod: "The Neighborhood" (3 shelters, 8 members)
  Shelter: "RV Paradise" (3 members)
    [ ] Alice Smith    [waffle done] [dinner needed]  Aug 25-Sep 2
    [ ] Bob Jones      [waffle needed] [dinner needed]  Aug 26-Sep 1
    [ ] Carol Lee      [waffle done] [dinner done]  Aug 25-Sep 2
  Shelter: "Hexayurt Haven" (2 members)
    ...
  [Select all in pod]

No Pod Assigned
  Shelter: "Solo Tent" (1 member)
    ...
  No Shelter (2 members)
    ...

[Sticky bar] 3 members selected -> [Assign to Shift]
```

Key behaviors:

- Quota badges use existing `getMemberShiftQuotaStatus()` from `utils.ts`
- Shelter-level checkbox selects all members in that shelter; pod-level selects all in the pod
- Filter bar: All, Needs Waffle, Needs Dinner, Unassigned (no shifts at all)
- Members without a shelter or pod grouped at the bottom

### Batch Assignment Flow

1. Admin selects members via checkboxes (individual, shelter, or pod level)
2. Clicks "Assign to Shift" in the sticky action bar
3. Shift picker modal opens showing shifts grouped by date, filtered to shifts with enough open slots
4. Each shift shows: type, time, coverage (e.g., "3/6"), warnings for members outside travel dates
5. Admin picks a shift, sees confirmation with member list and any warnings
6. "Assign All" executes — calls existing `assignMemberToShift` per member
7. Result toast: "Assigned 5 of 6 members. 1 skipped (arrives after shift date)."
8. Roster refreshes to show updated quota badges

No new server actions needed for assignment itself. New pieces:

- `fetchRosterWithQuotas()` — joins members + shelter_assignments + shelters + pods + shift_signups for quota calculation
- Client-side batch loop calling the existing assign action per member

### Sidebar Removal

The Unassigned Members Sidebar (`unassigned-members-sidebar.tsx`) is removed. Its functionality is fully absorbed by the Roster tab, which is always accessible on all screen sizes.

## File Changes

| File | Change | Scope |
|------|--------|-------|
| `src/app/(portal)/admin/shifts/page.tsx` | Add Roster tab, wire `fetchRosterWithQuotas` | Medium |
| `src/app/(portal)/admin/shifts/actions.ts` | Add `fetchRosterWithQuotas()` action | Medium |
| `src/components/admin/shift-roster-tab.tsx` | New: grouped member list with checkboxes, quota badges, filters | Large |
| `src/components/admin/batch-assign-modal.tsx` | New: shift picker for batch assignment with confirmation | Medium |
| `src/components/admin/shift-calendar.tsx` | Week start Sunday, today indicator, responsive grid | Small |
| `src/components/admin/shift-calendar-grid.tsx` | Week start Sunday, today indicator | Small |
| `src/components/admin/shift-calendar-with-modal.tsx` | `router.refresh()` after mutations, tab toggle | Small |
| `src/components/admin/shift-detail-modal.tsx` | Format date in header | Small |
| `src/components/admin/unassigned-members-sidebar.tsx` | Delete (replaced by Roster tab) | Delete |

## Implementation Order

1. Calendar polish — week start, today indicator, formatted dates, mobile responsiveness, stale data fix
2. `fetchRosterWithQuotas` action + unit tests
3. Roster tab component with pod/shelter grouping and quota badges
4. Batch assign modal
5. Wire tabs on shifts page, remove sidebar
6. Verify existing tests pass, add tests for new action

## Notes

- No new migrations needed — all data relationships (pods, shelters, shelter_assignments, shift_signups) already exist
- Shift quota is 1 waffle + 1 dinner per member (hardcoded in `utils.ts`)
- The existing `assignMemberToShift` action handles availability validation, overlap checks, and force-assign — batch assignment reuses all of this
