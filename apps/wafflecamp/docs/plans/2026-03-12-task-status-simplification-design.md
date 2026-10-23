# Task Status Simplification + Shopping List Design

## Goal

Simplify the task status model from 5 states to 3, add a shopping list page for procurement, and connect completed shopping items to inventory.

## Task Status Simplification

### Statuses

`open`, `completed`, `cancelled` (down from `not_started`, `in_progress`, `completed`, `blocked`, `cancelled`)

### State Machine

```
open → completed | cancelled
completed → open  (reopen/uncomplete)
cancelled → []    (terminal)
```

Checkbox is a simple `open ↔ completed` toggle. No step-through.

### Blocking

Removed as a first-class status. Tasks with unmet dependencies show a visual "blocked" badge but remain `open`. Contract-level enforcement (safety-critical preconditions, dependency checks) still applies — you can't complete a safety-critical task with unmet deps.

### `start_date` Column

Optional date on tasks. Soft scheduling signal — tasks with a future `start_date` appear in a "Future" section in the UI rather than the active task list. No enforcement; any open task can be completed regardless.

### Migration

- `not_started` → `open`
- `in_progress` → `open`
- `blocked` → `open` (dependencies still tracked, visual badge computed from dependency state)
- Add `start_date` column (nullable date)

### Code Changes

- `TASK_STATUSES`: `["open", "completed", "cancelled"]`
- `TASK_STATUS_TRANSITIONS`: `{ open: ["completed", "cancelled"], completed: ["open"], cancelled: [] }`
- Remove `blocked` from all status checks, filters, badges, icons
- Update `canCompleteTask` — remove "must be started first" guard
- Update `assertSafetyCriticalPreconditions` — check `open` instead of `not_started`
- Update `assertValidProcurementTask` — check `open` instead of `not_started`
- Simplify `toggleTaskComplete` to `open ↔ completed`
- Update all UI components: status select, filters, badges, schedule grid icons/colors, my-tasks grouping
- Update API route validation schema
- Update all tests

## Shopping List

### Page

`/admin/shopping` — standalone admin page with title-only quick-add input at top.

### UX

- **Add item:** Title-only input (low friction, like a todo list)
- **Detail editing:** Tap into item for quantity, unit_cost, store, notes, assignee, team, due_date
- **Checking off:** Sets `status = completed` and `completed_at`

### Data Model — `shopping_items` table

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID | PK |
| `title` | text | Required |
| `quantity` | integer, nullable | How many to buy |
| `unit_cost` | decimal, nullable | Estimated cost per unit |
| `store` | text, nullable | Where to buy |
| `notes` | text, nullable | Special instructions |
| `status` | text (check constraint) | `open`, `completed`, `cancelled` |
| `assignee_id` | FK profiles, nullable | Who's buying |
| `team` | enum (reuse task teams) | Which team needs it |
| `due_date` | date, nullable | When it's needed by |
| `inventory_item_id` | FK inventory_items, nullable | Set when converted |
| `year` | integer | Scoped to camp year |
| `completed_at` | timestamptz, nullable | When checked off |
| `created_at` | timestamptz | Default now() |
| `updated_at` | timestamptz | Default now() |

Status uses a check constraint rather than a shared DB enum (tasks enum migration is already complex; keeping them independent avoids coupling).

## Inventory Integration

### "Recently Purchased" Section

Displayed on the existing inventory page. Shows completed shopping items where `inventory_item_id IS NULL`.

### Convert Flow

One-click creates a new inventory item pre-filled with the shopping item's title, quantity, and team. Admin reviews the pre-filled form and saves. Sets `shopping_items.inventory_item_id` to link them.

### Link to Existing

If an inventory item already exists, admin can choose to link it and update quantity instead of creating a duplicate.

## Schema Changes

1. Tasks: alter `task_status` enum (replace 5 values with 3), add `start_date` date column
2. New `shopping_items` table
3. No changes to `inventory_items` table (shopping items link to it via FK)

## Out of Scope

- Rotation controls on task schedule grid
- Automated reordering / restocking alerts
- Budget tracking beyond per-item `unit_cost`
