# Task Status Simplification + Shopping List Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Simplify the task status model from 5 states to 3 (`open`, `completed`, `cancelled`), add a `start_date` column, create a standalone shopping list page, and connect completed shopping items to inventory.

**Architecture:** Three-layer update (DB enum migration → contract/runtime enforcement → UI). Shopping list is a new `shopping_items` table with its own page at `/admin/shopping`, plus a "Recently Purchased" section on the inventory page. The task status enum change propagates through contracts, runtime guards, API routes, and all UI components.

**Tech Stack:** Supabase (Postgres migration), TypeScript contracts, Next.js Server Components + server actions, Zod validation, DaisyUI/Tailwind, Vitest

---

## Task 1: Database Migration — Task Status Enum + start_date

**Files:**
- Create: `supabase/migrations/00204_task_status_simplification.sql`

**Step 1: Write the migration**

```sql
-- Task Status Simplification: 5 statuses → 3 (open, completed, cancelled)
-- Also adds start_date column for scheduling

BEGIN;

-- 1. Map existing statuses to new values
UPDATE tasks SET status = 'completed' WHERE status = 'completed';  -- no-op, but explicit
UPDATE tasks SET status = 'cancelled' WHERE status = 'cancelled';  -- no-op

-- For the enum swap, we need to:
-- a) Add a temp text column
-- b) Copy mapped values
-- c) Drop the old enum column
-- d) Create new enum
-- e) Add column with new enum
-- f) Copy back

ALTER TABLE tasks ADD COLUMN status_new text;

UPDATE tasks SET status_new = CASE
  WHEN status = 'not_started' THEN 'open'
  WHEN status = 'in_progress' THEN 'open'
  WHEN status = 'blocked' THEN 'open'
  WHEN status = 'completed' THEN 'completed'
  WHEN status = 'cancelled' THEN 'cancelled'
END;

ALTER TABLE tasks DROP COLUMN status;

-- Drop the old enum type (also used by views — drop them first, recreate after)
DROP VIEW IF EXISTS overdue_tasks;
DROP VIEW IF EXISTS mob_tasks;
DROP VIEW IF EXISTS tasks_by_phase_status;
DROP VIEW IF EXISTS tasks_by_team;

DROP TYPE task_status;

CREATE TYPE task_status AS ENUM ('open', 'completed', 'cancelled');

ALTER TABLE tasks ADD COLUMN status task_status NOT NULL DEFAULT 'open';
UPDATE tasks SET status = status_new::task_status;
ALTER TABLE tasks DROP COLUMN status_new;

-- 2. Add start_date column
ALTER TABLE tasks ADD COLUMN start_date date;

-- 3. Recreate views with new enum values
CREATE OR REPLACE VIEW overdue_tasks AS
SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team,
       t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at,
       t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at,
       t.min_people_required, t.is_safety_critical, p.name AS assignee_name
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.due_date < CURRENT_DATE
  AND t.status NOT IN ('completed', 'cancelled')
  AND t.year = EXTRACT(year FROM CURRENT_DATE)::int
ORDER BY t.due_date, t.priority DESC;

CREATE OR REPLACE VIEW mob_tasks AS
SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team,
       t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at,
       t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at,
       t.min_people_required, t.is_safety_critical, p.name AS assignee_name,
       CASE
         WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'
         WHEN t.min_people_required >= 4 THEN 'Mob Required'
         ELSE 'Standard'
       END AS coordination_level
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.min_people_required > 1
  AND t.status NOT IN ('completed', 'cancelled')
  AND t.year = EXTRACT(year FROM CURRENT_DATE)::int
ORDER BY t.min_people_required DESC, t.priority DESC;

CREATE OR REPLACE VIEW tasks_by_phase_status AS
SELECT phase, status,
       count(*) AS task_count,
       count(*) FILTER (WHERE status = 'completed') AS completed_count,
       sum(estimated_duration_hours) AS total_hours,
       sum(estimated_duration_hours) FILTER (WHERE status = 'completed') AS completed_hours
FROM tasks
GROUP BY phase, status
ORDER BY phase, status;

CREATE OR REPLACE VIEW tasks_by_team AS
SELECT team,
       count(*) AS total_tasks,
       count(*) FILTER (WHERE status = 'open') AS open,
       count(*) FILTER (WHERE status = 'completed') AS completed,
       count(*) FILTER (WHERE status = 'cancelled') AS cancelled,
       sum(estimated_duration_hours) AS total_hours
FROM tasks
GROUP BY team
ORDER BY team;

COMMIT;
```

**Step 2: Apply migration locally**

Run: `supabase db push --local`
Expected: Migration applies successfully

**Step 3: Regenerate types**

Run: `pnpm db:types && pnpm db:pull`
Then apply the standard post-pull fixes per CLAUDE.md.

**Step 4: Commit**

```bash
git add supabase/migrations/00204_task_status_simplification.sql src/types/ src/lib/drizzle/
git commit -m "feat(tasks): migrate task_status enum from 5 states to 3 + add start_date"
```

---

## Task 2: Update Contract Layer

**Files:**
- Modify: `src/lib/contracts/tasks.ts`
- Modify: `src/lib/contracts/tasks.test.ts`

**Step 1: Write the failing tests**

Update `src/lib/contracts/tasks.test.ts`:

- Replace all `TASK_STATUSES` tests to expect `["open", "completed", "cancelled"]`
- Replace `TASK_STATUS_TRANSITIONS` tests:
  - `open → completed | cancelled`
  - `completed → open` (reopen)
  - `cancelled → []` (terminal)
- Update `isValidTaskStatusTransition` tests:
  - Remove: `not_started → in_progress`, `in_progress → completed`, `in_progress → blocked`, `blocked → in_progress`
  - Add: `open → completed`, `open → cancelled`, `completed → open`
  - Invalid: `open → open` (same-state is valid, keep), `cancelled → open` (terminal)
- Update `canCompleteTask`:
  - Remove: "not_started cannot complete" (was blocked by "must be started first")
  - `open` can complete (allowed: true)
  - Safety-critical `open` with unmet deps cannot complete
- Update `canAssignTask`: `open` → allowed, `completed`/`cancelled` → not allowed
- Update `assertSafetyCriticalPreconditions`: check `open` instead of `not_started`
- Update `assertValidProcurementTask`: check `open` instead of `not_started`
- Remove all references to `not_started`, `in_progress`, `blocked`

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/lib/contracts/tasks.test.ts`
Expected: Multiple failures (old enum values don't match new)

**Step 3: Update the contract implementation**

In `src/lib/contracts/tasks.ts`:

```typescript
export const TASK_STATUSES = ["open", "completed", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  open: ["completed", "cancelled"],
  completed: ["open"],
  cancelled: [],
};
```

Update `canCompleteTask`: Remove the `not_started` guard ("must be started first"). An `open` task can be completed directly.

```typescript
export function canCompleteTask(task: {
  status: TaskStatus;
  is_safety_critical?: boolean;
  dependencies?: TaskDependency[];
}): { allowed: boolean; reason?: string } {
  if (status === "cancelled") return { allowed: false, reason: "Cannot complete a cancelled task" };
  if (status === "completed") return { allowed: false, reason: "Task is already completed" };
  // open → completed is always allowed (safety-critical dep check still applies)
  if (task.is_safety_critical && task.dependencies) {
    const blocking = getBlockingDependencies(task.dependencies);
    if (blocking.length > 0) {
      return { allowed: false, reason: `Safety-critical task has incomplete dependencies: ${blocking.map((d) => d.title ?? d.id).join(", ")}` };
    }
  }
  return { allowed: true };
}
```

Update `assertSafetyCriticalPreconditions`: Change `not_started` to `open`.

Update `assertValidProcurementTask`: Change `not_started` to `open`.

Update `AdminTaskSummary`: Remove `blocked_tasks` field.

**Step 4: Run tests to verify they pass**

Run: `pnpm test -- src/lib/contracts/tasks.test.ts`
Expected: All PASS

**Step 5: Commit**

```bash
git add src/lib/contracts/tasks.ts src/lib/contracts/tasks.test.ts
git commit -m "feat(tasks): update contract layer to 3-status model (open/completed/cancelled)"
```

---

## Task 3: Update Runtime Enforcement Layer

**Files:**
- Modify: `src/lib/tasks/task-status-contract.ts`
- Modify: `src/lib/tasks/task-status-contract.test.ts`

**Step 1: Write the failing tests**

Update `src/lib/tasks/task-status-contract.test.ts`:
- Replace `not_started → in_progress` dependency check tests with `open → completed` safety-critical dep checks
- Remove `not_started → completed` blocked test (now allowed for non-safety-critical)
- Update all test task objects to use `open` instead of `not_started`/`in_progress`
- Test `completed → open` (reopen) is valid

**Step 2: Run tests to verify they fail**

Run: `pnpm test -- src/lib/tasks/task-status-contract.test.ts`
Expected: Failures on old status references

**Step 3: Update runtime enforcement**

In `src/lib/tasks/task-status-contract.ts`, update `assertTaskStatusTransitionContract`:

```typescript
export function assertTaskStatusTransitionContract(
  context: TaskStatusGuardContext,
  nextStatus: string,
): asserts nextStatus is TaskStatus {
  assertValidTaskStatus(nextStatus);
  const from = context.task.status;
  const to = nextStatus;
  assertValidTaskStatusTransition(from, to);
  if (from === to) return;

  const isSafetyCritical = context.task.is_safety_critical ?? false;

  // Safety-critical tasks: check dependencies before completing
  if (to === "completed" && isSafetyCritical) {
    assertSafetyCriticalPreconditions({ is_safety_critical: true, status: from }, context.dependencies);
  }

  if (to === "completed") {
    assertCanComplete({
      status: from,
      is_safety_critical: isSafetyCritical,
      dependencies: context.dependencies,
    });
  }
}
```

The key change: remove the `from === "not_started" && to === "in_progress"` dependency check block. Dependencies are now only enforced for safety-critical tasks at completion time.

**Step 4: Run tests to verify they pass**

Run: `pnpm test -- src/lib/tasks/task-status-contract.test.ts`
Expected: All PASS

**Step 5: Commit**

```bash
git add src/lib/tasks/task-status-contract.ts src/lib/tasks/task-status-contract.test.ts
git commit -m "feat(tasks): update runtime enforcement for 3-status model"
```

---

## Task 4: Update API Route

**Files:**
- Modify: `src/app/api/admin/tasks/route.ts`

**Step 1: Update the API route**

- `taskActionSchema`: `z.enum(TASK_STATUSES)` will auto-update (imports from contracts)
- GET endpoint comment: change default status filter description from `not_started,in_progress,blocked` to just note that it returns tasks filtered by status param
- No other changes needed — the Zod schema references `TASK_STATUSES` which is already updated

**Step 2: Run build to verify**

Run: `pnpm run build`
Expected: No type errors

**Step 3: Commit**

```bash
git add src/app/api/admin/tasks/route.ts
git commit -m "feat(tasks): update API route comments for 3-status model"
```

---

## Task 5: Update Tasks Page (Server Component + Actions)

**Files:**
- Modify: `src/app/(portal)/admin/tasks/page.tsx`

**Step 1: Update status constants and UI**

Replace:
```typescript
const STATUSES = ["not_started", "in_progress", "completed", "blocked", "cancelled"] as const;
```
With:
```typescript
const STATUSES = ["open", "completed", "cancelled"] as const;
```

Replace `statusColors`:
```typescript
const statusColors: Record<Status, string> = {
  open: "badge-ghost",
  completed: "badge-success",
  cancelled: "badge-neutral",
};
```

Replace `statusLabels`:
```typescript
const statusLabels: Record<Status, string> = {
  open: "Open",
  completed: "Completed",
  cancelled: "Cancelled",
};
```

Update `toggleTaskComplete` — unchecking reopens to `open` (not `in_progress`):
```typescript
// line ~203: change "in_progress" to "open"
assertTaskStatusTransitionContract(context, "open");
const { error } = await supabase.from("tasks").update({ status: "open" }).eq("id", taskId);
```

Update stats section — remove "In Progress" and "Blocked" cards, replace with single "Open" card:
```typescript
const openTasks = tasks?.filter((t) => t.status === "open").length ?? 0;
```

Replace the 4-card stats grid with 3 cards: Total, Open, Completed.

**Step 2: Run build**

Run: `pnpm run build`
Expected: Compiles without errors

**Step 3: Commit**

```bash
git add src/app/(portal)/admin/tasks/page.tsx
git commit -m "feat(tasks): update tasks page for 3-status model"
```

---

## Task 6: Update Task Schedule Grid

**Files:**
- Modify: `src/app/(portal)/admin/tasks/task-schedule-grid.tsx`

**Step 1: Update types and mappings**

Replace Status type:
```typescript
type Status = "open" | "completed" | "cancelled";
```

Replace `STATUS_ICON`:
```typescript
const STATUS_ICON: Record<Status, React.ReactNode> = {
  open: <CircleDot className="h-3.5 w-3.5 text-base-content/40" />,
  completed: <Check className="h-3.5 w-3.5 text-success" />,
  cancelled: <CircleDot className="h-3.5 w-3.5 text-base-content/20" />,
};
```

Replace `STATUS_BG`:
```typescript
const STATUS_BG: Record<Status, string> = {
  open: "bg-base-200",
  completed: "bg-success/10 border-success/30",
  cancelled: "bg-base-200 opacity-50",
};
```

Remove `Clock` and `OctagonAlert` imports from lucide-react (no longer needed).

**Step 2: Run build**

Run: `pnpm run build`
Expected: Compiles

**Step 3: Commit**

```bash
git add src/app/(portal)/admin/tasks/task-schedule-grid.tsx
git commit -m "feat(tasks): update schedule grid for 3-status model"
```

---

## Task 7: Update My Tasks Component

**Files:**
- Modify: `src/app/(portal)/admin/tasks/my-tasks.tsx`

**Step 1: Update status badges**

Remove the `blocked` and `in_progress` badge lines (lines 58-59):
```typescript
{task.status === "blocked" && <span className="badge badge-sm badge-error">blocked</span>}
{task.status === "in_progress" && <span className="badge badge-sm badge-info">in progress</span>}
```

These are no longer needed — all incomplete tasks are `open`.

**Step 2: Run build**

Run: `pnpm run build`
Expected: Compiles

**Step 3: Commit**

```bash
git add src/app/(portal)/admin/tasks/my-tasks.tsx
git commit -m "feat(tasks): update my-tasks for 3-status model"
```

---

## Task 8: Update summer-camp contract test

**Files:**
- Modify: `src/lib/contracts/summer-camp.test.ts`

**Step 1: Fix the reference**

Line 212 references `in_progress` as an invalid task signup status. This is testing `assertValidTaskSignupStatus` which is unrelated to task statuses — it's about summer camp signup statuses. Verify this doesn't need changing. If the test is asserting that `in_progress` is NOT a valid signup status, it's still correct (signup statuses are their own enum). No change needed.

**Step 2: Verify**

Run: `pnpm test -- src/lib/contracts/summer-camp.test.ts`
Expected: PASS (no changes needed)

---

## Task 9: Database Migration — Shopping Items Table

**Files:**
- Create: `supabase/migrations/00205_shopping_items.sql`

**Step 1: Write the migration**

```sql
-- Shopping Items table for procurement tracking

CREATE TABLE shopping_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  quantity integer,
  unit_cost decimal,
  store text,
  notes text,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'completed', 'cancelled')),
  assignee_id uuid REFERENCES profiles(id),
  team text,  -- reuses task_team values but as text (no enum coupling)
  due_date date,
  inventory_item_id uuid REFERENCES inventory_items(id),
  year integer NOT NULL DEFAULT EXTRACT(year FROM CURRENT_DATE)::int,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- RLS
ALTER TABLE shopping_items ENABLE ROW LEVEL SECURITY;

-- Admin-only access (same pattern as tasks)
CREATE POLICY "Admins can view shopping items"
  ON shopping_items FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

CREATE POLICY "Admins can insert shopping items"
  ON shopping_items FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

CREATE POLICY "Admins can update shopping items"
  ON shopping_items FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

CREATE POLICY "Admins can delete shopping items"
  ON shopping_items FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role = 'admin'
    )
  );

-- Index for common queries
CREATE INDEX idx_shopping_items_year_status ON shopping_items(year, status);
CREATE INDEX idx_shopping_items_inventory ON shopping_items(inventory_item_id) WHERE inventory_item_id IS NOT NULL;
```

**Step 2: Apply migration**

Run: `supabase db push --local`
Expected: Success

**Step 3: Regenerate types**

Run: `pnpm db:types && pnpm db:pull`
Apply post-pull fixes.

**Step 4: Commit**

```bash
git add supabase/migrations/00205_shopping_items.sql src/types/ src/lib/drizzle/
git commit -m "feat(shopping): create shopping_items table with RLS"
```

---

## Task 10: Shopping List Page — Server Actions

**Files:**
- Create: `src/app/(portal)/admin/shopping/actions.ts`

**Step 1: Write the server actions**

```typescript
"use server";

import { invalidate } from "@/lib/cache";
import { requireUUID } from "@/lib/contracts";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

export async function addShoppingItem(title: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      if (!title.trim()) throw new ValidationError("Title is required");

      const supabase = await createServiceClient();
      const year = new Date().getFullYear();

      const { data, error } = await supabase
        .from("shopping_items")
        .insert({ title: title.trim(), year })
        .select("id")
        .single();

      if (error) throw error;
      invalidate.adminShopping();
      return data;
    },
    { action: "addShoppingItem" },
  );
}

export async function updateShoppingItem(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();
      const itemId = formData.get("itemId") as string;
      requireUUID(itemId, "itemId");

      const { error } = await supabase
        .from("shopping_items")
        .update({
          title: (formData.get("title") as string)?.trim() || undefined,
          quantity: formData.get("quantity") ? parseInt(formData.get("quantity") as string, 10) : null,
          unit_cost: formData.get("unitCost") ? parseFloat(formData.get("unitCost") as string) : null,
          store: (formData.get("store") as string) || null,
          notes: (formData.get("notes") as string) || null,
          assignee_id: (formData.get("assigneeId") as string) || null,
          team: (formData.get("team") as string) || null,
          due_date: (formData.get("dueDate") as string) || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", itemId);

      if (error) throw error;
      invalidate.adminShopping();
    },
    { action: "updateShoppingItem" },
  );
}

export async function toggleShoppingItem(itemId: string, completed: boolean) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      requireUUID(itemId, "itemId");
      const supabase = await createServiceClient();

      const { error } = await supabase
        .from("shopping_items")
        .update({
          status: completed ? "completed" : "open",
          completed_at: completed ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", itemId);

      if (error) throw error;
      invalidate.adminShopping();
    },
    { action: "toggleShoppingItem" },
  );
}

export async function deleteShoppingItem(itemId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      requireUUID(itemId, "itemId");
      const supabase = await createServiceClient();

      const { error } = await supabase.from("shopping_items").delete().eq("id", itemId);
      if (error) throw error;
      invalidate.adminShopping();
    },
    { action: "deleteShoppingItem" },
  );
}

export async function convertToInventoryItem(itemId: string, inventoryItemId?: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      requireUUID(itemId, "itemId");
      const supabase = await createServiceClient();

      if (inventoryItemId) {
        // Link to existing inventory item
        requireUUID(inventoryItemId, "inventoryItemId");
        const { error } = await supabase
          .from("shopping_items")
          .update({ inventory_item_id: inventoryItemId, updated_at: new Date().toISOString() })
          .eq("id", itemId);
        if (error) throw error;
      } else {
        // Get shopping item details to pre-fill
        const { data: item, error: fetchError } = await supabase
          .from("shopping_items")
          .select("title, quantity, team")
          .eq("id", itemId)
          .single();
        if (fetchError) throw fetchError;

        // Create new inventory item
        const { data: newItem, error: createError } = await supabase
          .from("inventory_items")
          .insert({
            name: item.title,
            quantity_on_hand: item.quantity ?? 0,
            category: (item.team as string) ?? "other",
            location: "unknown",
          })
          .select("id")
          .single();
        if (createError) throw createError;

        // Link shopping item to new inventory item
        const { error: linkError } = await supabase
          .from("shopping_items")
          .update({ inventory_item_id: newItem.id, updated_at: new Date().toISOString() })
          .eq("id", itemId);
        if (linkError) throw linkError;
      }

      invalidate.adminShopping();
      invalidate.adminInventory();
    },
    { action: "convertToInventoryItem" },
  );
}
```

**Step 2: Add cache invalidation function**

In `src/lib/cache/invalidate.ts`, add:
```typescript
adminShopping: () => revalidatePath("/admin/shopping"),
```

**Step 3: Commit**

```bash
git add src/app/(portal)/admin/shopping/actions.ts src/lib/cache/invalidate.ts
git commit -m "feat(shopping): add server actions for shopping list CRUD"
```

---

## Task 11: Shopping List Page — UI

**Files:**
- Create: `src/app/(portal)/admin/shopping/page.tsx`

**Step 1: Build the shopping list page**

Server component with:
- Title-only quick-add input at top (low friction)
- List of items grouped by status (open first, completed collapsible)
- Each item shows title, optional badges (store, assignee, quantity)
- Checkbox to toggle complete
- Click to expand/edit details (inline or modal)

Key patterns to follow:
- Component-Action Pattern: pass actions as props to client components
- Use `createServiceClient()` for data fetching (admin page, no RLS needed)
- Use `invalidate.adminShopping()` after mutations
- DaisyUI components (card, table, badge, checkbox, form fields)

**Step 2: Add admin nav link**

In `src/components/admin-nav.tsx`, add a Shopping link under the Operations section:
```typescript
{ href: "/admin/shopping", label: "Shopping", icon: ShoppingCart },
```

**Step 3: Run build**

Run: `pnpm run build`
Expected: Compiles

**Step 4: Commit**

```bash
git add src/app/(portal)/admin/shopping/ src/components/admin-nav.tsx
git commit -m "feat(shopping): add shopping list page with quick-add and toggle"
```

---

## Task 12: Inventory Page — Recently Purchased Section

**Files:**
- Modify: `src/app/(portal)/admin/inventory/page.tsx`

**Step 1: Add "Recently Purchased" section**

Query completed shopping items where `inventory_item_id IS NULL`:
```typescript
const { data: recentPurchases } = await supabase
  .from("shopping_items")
  .select("id, title, quantity, unit_cost, team, completed_at")
  .eq("status", "completed")
  .is("inventory_item_id", null)
  .order("completed_at", { ascending: false })
  .limit(20);
```

Display as a card section below the stats with "Convert to Inventory" buttons. Each button calls `convertToInventoryItem` action.

**Step 2: Run build**

Run: `pnpm run build`
Expected: Compiles

**Step 3: Commit**

```bash
git add src/app/(portal)/admin/inventory/page.tsx
git commit -m "feat(inventory): add Recently Purchased section from shopping items"
```

---

## Task 13: Lint + Type Check + Full Test Suite

**Step 1: Run linter**

Run: `npx biome check --write`
Expected: No errors

**Step 2: Run type check**

Run: `pnpm run build`
Expected: Build succeeds

**Step 3: Run full test suite**

Run: `pnpm test`
Expected: All tests pass

**Step 4: Final commit (if any fixes needed)**

```bash
git add -A
git commit -m "chore: lint fixes and type cleanup for task status simplification"
```
