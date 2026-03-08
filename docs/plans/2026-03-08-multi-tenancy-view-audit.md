# Multi-Tenancy View Audit — Fix org_id Filtering

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Fix all database views and queries that leak data across orgs by adding `org_id` to view definitions and filtering all view queries by `orgId`.

**Architecture:** Database views (`member_dues_status`, `dues_summary`, `tasks_by_phase`, `tasks_by_team`, `build_week_tasks_by_day`) currently aggregate across all orgs. Each view must be recreated with `org_id` in its SELECT and GROUP BY. Then every query against these views must include `eq(view.orgId, orgId)`. The `hasAdminRole`/`getAdminRoles` functions also need org-scoping (already fixed in `src/lib/auth/roles.ts`).

**Tech Stack:** Drizzle ORM, Neon Postgres, Next.js App Router server components

---

## Task 1: Recreate `member_dues_status` view with `org_id`

**Files:**
- Modify: DB view via SQL migration
- Modify: `src/lib/drizzle/schema/schema.ts:4149-4165` (update `.as()` SQL)

**Step 1: Run SQL to recreate the view**

Execute against Neon (project `cold-forest-37529452`):

```sql
DROP VIEW IF EXISTS member_dues_status;

CREATE VIEW member_dues_status AS
SELECT
  p.id AS user_id,
  p.name,
  p.email,
  p.status AS member_status,
  p.org_id,
  (EXTRACT(year FROM now()))::integer AS year,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues')
      AND pay.payment_status = 'succeeded'
      AND dp.year = (EXTRACT(year FROM now()))::integer
  ) AS has_paid_base_dues,
  EXISTS (
    SELECT 1 FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
      AND pay.payment_status = 'succeeded'
      AND dp.year = (EXTRACT(year FROM now()))::integer
  ) AS has_paid_rv_dues,
  (
    SELECT dp.dues_type::text FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND dp.dues_type IN ('rv_30amp', 'rv_50amp')
      AND pay.payment_status = 'succeeded'
      AND dp.year = (EXTRACT(year FROM now()))::integer
    LIMIT 1
  ) AS rv_type,
  COALESCE((
    SELECT sum(dp.total) FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = (EXTRACT(year FROM now()))::integer
      AND dp.dues_type IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp')
  ), 0) AS total_paid,
  COALESCE((
    SELECT sum(dp.total) FROM dues_payments dp
    JOIN payments pay ON pay.id = dp.payment_id
    WHERE dp.user_id = p.id
      AND pay.payment_status = 'succeeded'
      AND dp.year = (EXTRACT(year FROM now()))::integer
      AND dp.dues_type = 'donation'
  ), 0) AS total_donations,
  EXISTS (
    SELECT 1 FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type IN ('rv', 'trailer')
      AND s.year = (EXTRACT(year FROM now()))::integer
  ) AS owns_rv_shelter,
  (
    SELECT s.rv_amperage FROM shelters s
    WHERE s.owner_user_id = p.id
      AND s.shelter_type IN ('rv', 'trailer')
      AND s.year = (EXTRACT(year FROM now()))::integer
    LIMIT 1
  ) AS rv_amperage
FROM profiles p
WHERE p.status IN ('approved', 'active') OR p.role IN ('admin', 'super_admin')
ORDER BY p.name;
```

**Step 2: Update the Drizzle schema `.as()` SQL**

In `src/lib/drizzle/schema/schema.ts`, update the `memberDuesStatus` view definition's `.as()` SQL to match the new view (include `p.org_id` in SELECT). The column list already has `orgId: uuid("org_id")` — just update the SQL string.

**Step 3: Verify the view works**

```sql
SELECT user_id, name, org_id, has_paid_base_dues FROM member_dues_status LIMIT 5;
```

Expected: Results include `org_id` column with non-null values.

**Step 4: Commit**

```bash
git add src/lib/drizzle/schema/schema.ts
git commit -m "fix(views): add org_id to member_dues_status view"
```

---

## Task 2: Recreate `dues_summary` view with `org_id`

**Files:**
- Modify: DB view via SQL
- Modify: `src/lib/drizzle/schema/schema.ts:4167-4180` (update `.as()` SQL)

**Step 1: Run SQL to recreate the view**

The `dues_summary` view is a UNION ALL of 3 queries. Each needs `org_id` from `fee_tiers` or `dues_payments`. Since `fee_tiers` has `org_id` and `dues_payments` references profiles which have `org_id`, the cleanest approach is to join through `fee_tiers.org_id` for the first UNION branch and add `org_id` via a join to `profiles` for the other two.

```sql
DROP VIEW IF EXISTS dues_summary;

CREATE VIEW dues_summary AS
SELECT ft.year,
  CASE ft.name
    WHEN 'base' THEN 'base_dues'
    WHEN 'standard' THEN 'standard_dues'
    WHEN 'supporter' THEN 'supporter_dues'
    WHEN 'patron' THEN 'patron_dues'
    ELSE ft.name
  END AS dues_type,
  ft.display_name,
  ft.amount AS tier_price,
  ft.org_id,
  count(DISTINCT dp.user_id) AS member_count,
  COALESCE(sum(dp.total), 0) AS total_collected,
  count(dp.id) AS payment_count
FROM fee_tiers ft
LEFT JOIN dues_payments dp ON dp.dues_type::text = CASE ft.name
    WHEN 'base' THEN 'base_dues'
    WHEN 'standard' THEN 'standard_dues'
    WHEN 'supporter' THEN 'supporter_dues'
    WHEN 'patron' THEN 'patron_dues'
    ELSE ft.name
  END AND dp.year = ft.year
LEFT JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE ft.is_active = true
GROUP BY ft.year, ft.name, ft.display_name, ft.amount, ft.org_id

UNION ALL

SELECT dp.year,
  dp.dues_type::text AS dues_type,
  'Donations' AS display_name,
  NULL::numeric AS tier_price,
  dp.org_id,
  count(DISTINCT dp.user_id) AS member_count,
  COALESCE(sum(dp.total), 0) AS total_collected,
  count(dp.id) AS payment_count
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE dp.dues_type = 'donation'
GROUP BY dp.year, dp.dues_type, dp.org_id

UNION ALL

SELECT dp.year,
  dp.dues_type::text AS dues_type,
  'Other' AS display_name,
  NULL::numeric AS tier_price,
  dp.org_id,
  count(DISTINCT dp.user_id) AS member_count,
  COALESCE(sum(dp.total), 0) AS total_collected,
  count(dp.id) AS payment_count
FROM dues_payments dp
JOIN payments pay ON pay.id = dp.payment_id AND pay.payment_status = 'succeeded'
WHERE dp.dues_type = 'other'
GROUP BY dp.year, dp.dues_type, dp.org_id

ORDER BY 1 DESC, 2;
```

**Step 2: Update Drizzle schema `.as()` SQL to match**

**Step 3: Verify**

```sql
SELECT year, dues_type, org_id, total_collected FROM dues_summary LIMIT 5;
```

**Step 4: Commit**

```bash
git add src/lib/drizzle/schema/schema.ts
git commit -m "fix(views): add org_id to dues_summary view"
```

---

## Task 3: Recreate `tasks_by_phase`, `tasks_by_team`, `build_week_tasks_by_day` views with `org_id`

**Files:**
- Modify: DB views via SQL
- Modify: `src/lib/drizzle/schema/schema.ts` (3 view definitions)

**Step 1: Recreate `tasks_by_phase`**

```sql
DROP VIEW IF EXISTS tasks_by_phase;

CREATE VIEW tasks_by_phase AS
SELECT phase, status, org_id,
  count(*) AS task_count,
  count(*) FILTER (WHERE status = 'completed') AS completed_count,
  sum(estimated_duration_hours) AS total_hours,
  sum(estimated_duration_hours) FILTER (WHERE status = 'completed') AS completed_hours
FROM tasks
GROUP BY phase, status, org_id
ORDER BY phase, status;
```

**Step 2: Recreate `tasks_by_team`**

```sql
DROP VIEW IF EXISTS tasks_by_team;

CREATE VIEW tasks_by_team AS
SELECT team, org_id,
  count(*) AS total_tasks,
  count(*) FILTER (WHERE status = 'not_started') AS not_started,
  count(*) FILTER (WHERE status = 'in_progress') AS in_progress,
  count(*) FILTER (WHERE status = 'completed') AS completed,
  count(*) FILTER (WHERE status = 'blocked') AS blocked,
  sum(estimated_duration_hours) AS total_hours
FROM tasks
GROUP BY team, org_id
ORDER BY team;
```

**Step 3: Recreate `build_week_tasks_by_day`**

```sql
DROP VIEW IF EXISTS build_week_tasks_by_day;

CREATE VIEW build_week_tasks_by_day AS
SELECT t.due_date,
  to_char(t.due_date::timestamp with time zone, 'Day') AS day_name,
  (t.due_date - (SELECT min(tasks.due_date) FROM tasks WHERE tasks.phase = 'build_week' AND tasks.year = t.year AND tasks.org_id = t.org_id)) + 1 AS build_day_number,
  t.id, t.title, t.description, t.team, t.priority, t.status,
  t.sort_order, t.assignee_id, t.min_people_required,
  t.is_safety_critical, t.needs_followup, t.notes,
  t.org_id,
  p.name AS assignee_name
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.phase IN ('pre_event', 'build_week')
  AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE)
ORDER BY t.due_date, t.sort_order, t.priority DESC;
```

**Step 4: Update all 3 Drizzle schema `.as()` SQL strings to match**

**Step 5: Verify each view**

```sql
SELECT phase, org_id, task_count FROM tasks_by_phase LIMIT 3;
SELECT team, org_id, total_tasks FROM tasks_by_team LIMIT 3;
SELECT id, org_id, title FROM build_week_tasks_by_day LIMIT 3;
```

**Step 6: Commit**

```bash
git add src/lib/drizzle/schema/schema.ts
git commit -m "fix(views): add org_id to task views"
```

---

## Task 4: Fix admin page queries — add `orgId` filter to all view queries

**Files:**
- Modify: `src/app/(portal)/admin/dashboard/page.tsx:61-78`
- Modify: `src/app/(portal)/admin/dues/page.tsx:47-53`
- Modify: `src/app/(portal)/admin/payments/page.tsx:96-103`
- Modify: `src/app/(portal)/admin/shelters/page.tsx:80-86`

**Step 1: Fix `dashboard/page.tsx`**

Line 61-64 — `duesSummary` query:
```typescript
// Before:
.where(eq(duesSummary.year, year))
// After:
.where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId)))
```

Line 69-78 — `memberDuesStatus` query:
```typescript
// Before:
.where(eq(memberDuesStatus.hasPaidBaseDues, false))
// After:
.where(and(eq(memberDuesStatus.hasPaidBaseDues, false), eq(memberDuesStatus.orgId, orgId)))
```

**Step 2: Fix `dues/page.tsx`**

The page currently doesn't call `requireOrgContext()`. Add it after the `hasAdminRole` check.

Line 46-47:
```typescript
// Before:
const memberDues: DuesMember[] = await db.select().from(memberDuesStatus).orderBy(asc(memberDuesStatus.name));
// After:
const { orgId } = await requireOrgContext();
const memberDues: DuesMember[] = await db.select().from(memberDuesStatus)
  .where(eq(memberDuesStatus.orgId, orgId))
  .orderBy(asc(memberDuesStatus.name));
```

Line 50-53:
```typescript
// Before:
.where(eq(duesSummary.year, new Date().getFullYear()))
// After:
.where(and(eq(duesSummary.year, new Date().getFullYear()), eq(duesSummary.orgId, orgId)))
```

Add imports: `and` from `drizzle-orm`, `requireOrgContext` from `@/lib/auth/clerk`.

**Step 3: Fix `payments/page.tsx`**

Line 96-103:
```typescript
// Before:
.where(eq(duesSummary.year, year))
// After:
.where(and(eq(duesSummary.year, year), eq(duesSummary.orgId, orgId)))
```

Verify `requireOrgContext()` is already called earlier in the function and `orgId` is available.

**Step 4: Fix `shelters/page.tsx`**

Line 80-86:
```typescript
// Before:
.from(memberDuesStatus);
// After:
.from(memberDuesStatus)
.where(eq(memberDuesStatus.orgId, orgId));
```

Verify `orgId` is available from `requireOrgContext()` call.

**Step 5: Run lint**

```bash
npx biome check src/app/\(portal\)/admin/dashboard/page.tsx src/app/\(portal\)/admin/dues/page.tsx src/app/\(portal\)/admin/payments/page.tsx src/app/\(portal\)/admin/shelters/page.tsx
```

**Step 6: Commit**

```bash
git add src/app/\(portal\)/admin/
git commit -m "fix(admin): add orgId filter to all view queries"
```

---

## Task 5: Fix non-admin view queries — gates, export, analytics

**Files:**
- Modify: `src/lib/gates/server.ts:54-59`
- Modify: `src/app/(portal)/admin/members/export-actions.ts:85-94`

**Step 1: Fix `gates/server.ts`**

The function already receives `orgId` as a parameter. Line 54-59:
```typescript
// Before:
.where(eq(memberDuesStatus.userId, profileId))
// After:
.where(and(eq(memberDuesStatus.userId, profileId), eq(memberDuesStatus.orgId, orgId)))
```

**Step 2: Fix `export-actions.ts`**

Line 85-94 — remove incorrect comment, add orgId filter:
```typescript
// Before:
// 2. Fetch dues status for all members (view — no orgId filter needed, view handles it)
const duesRows = await db.select({...}).from(memberDuesStatus)
  .where(inArray(memberDuesStatus.userId, userIds));
// After:
// 2. Fetch dues status for members in this org
const duesRows = await db.select({...}).from(memberDuesStatus)
  .where(and(inArray(memberDuesStatus.userId, userIds), eq(memberDuesStatus.orgId, orgId)));
```

Verify `orgId` is available from `requireOrgContext()` call earlier in the function.

**Step 3: Commit**

```bash
git add src/lib/gates/server.ts src/app/\(portal\)/admin/members/export-actions.ts
git commit -m "fix(queries): add orgId filter to gates and export view queries"
```

---

## Task 6: Fix webhook view queries (lower priority)

**Files:**
- Modify: `src/lib/webhooks/givebutter.ts` (lines 272, 569, 623, 816)

**Step 1: Audit each `memberDuesStatus` usage in givebutter.ts**

Each query filters by `userId` only. Add `orgId` filter. The webhook handler should have `orgId` available from the payment/attendee context. If not, resolve it from the profile being queried.

```typescript
// Pattern for each occurrence:
// Before:
.where(eq(memberDuesStatus.userId, someId))
// After:
.where(and(eq(memberDuesStatus.userId, someId), eq(memberDuesStatus.orgId, orgId)))
```

**Step 2: Commit**

```bash
git add src/lib/webhooks/givebutter.ts
git commit -m "fix(webhooks): add orgId filter to givebutter dues status queries"
```

---

## Task 7: Write migration file for all view changes

**Files:**
- Create: `migrations/006-views-add-org-id.sql`

**Step 1: Create migration file**

Consolidate all the DROP/CREATE VIEW statements from Tasks 1-3 into a single migration file at `migrations/006-views-add-org-id.sql`.

**Step 2: Commit**

```bash
git add migrations/006-views-add-org-id.sql
git commit -m "chore(migrations): add org_id to all tenant-scoped views"
```

---

## Summary

| Task | Scope | Files |
|------|-------|-------|
| 1 | `member_dues_status` view + schema | 1 DB view, 1 schema file |
| 2 | `dues_summary` view + schema | 1 DB view, 1 schema file |
| 3 | Task views + schema | 3 DB views, 1 schema file |
| 4 | Admin page queries | 4 page files |
| 5 | Gates + export queries | 2 files |
| 6 | Webhook queries | 1 file |
| 7 | Migration file | 1 new file |

**Total:** 7 tasks, ~10 files modified, 6 DB views recreated.
