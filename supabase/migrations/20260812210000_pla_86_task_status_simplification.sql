-- PLA-86: simplify task_status enum from 5 values to 3 (open/completed/cancelled)
-- and add tasks.start_date (soft scheduling signal, no enforcement).
--
-- not_started, in_progress, blocked -> open (blocked becomes a computed UI badge)
-- completed, cancelled -> unchanged

set lock_timeout = '2s';
set statement_timeout = '30s';

-- Drop views that depend on tasks.status so the column type can be swapped.
DROP VIEW IF EXISTS "public"."build_week_tasks_by_day";
DROP VIEW IF EXISTS "public"."mob_required_tasks";
DROP VIEW IF EXISTS "public"."overdue_tasks";
DROP VIEW IF EXISTS "public"."task_tree";
DROP VIEW IF EXISTS "public"."tasks_by_phase";
DROP VIEW IF EXISTS "public"."tasks_by_team";

-- Stage old values as text so they survive the enum swap.
ALTER TABLE "public"."tasks" ADD COLUMN "status_migration_tmp" text;
UPDATE "public"."tasks"
SET "status_migration_tmp" = CASE "status"::text
  WHEN 'not_started' THEN 'open'
  WHEN 'in_progress' THEN 'open'
  WHEN 'blocked' THEN 'open'
  WHEN 'completed' THEN 'completed'
  WHEN 'cancelled' THEN 'cancelled'
END;

ALTER TABLE "public"."tasks" ALTER COLUMN "status" DROP DEFAULT;
-- CONCURRENTLY can't run inside this transactional migration; the index is dropped and
-- immediately recreated in the same migration, so the brief exclusive lock is acceptable.
-- squawk-ignore require-concurrent-index-deletion
DROP INDEX IF EXISTS "public"."idx_tasks_status";
-- Replaced 1:1 by the new task_status enum column two statements below; no client reads
-- the dropped column in between.
-- squawk-ignore ban-drop-column
ALTER TABLE "public"."tasks" DROP COLUMN "status";
DROP TYPE "public"."task_status";

CREATE TYPE "public"."task_status" AS ENUM ('open', 'completed', 'cancelled');
ALTER TYPE "public"."task_status" OWNER TO "postgres";

ALTER TABLE "public"."tasks" ADD COLUMN "status" "public"."task_status";
UPDATE "public"."tasks" SET "status" = "status_migration_tmp"::"public"."task_status";
ALTER TABLE "public"."tasks" ALTER COLUMN "status" SET DEFAULT 'open'::"public"."task_status";
-- Backfilled from status_migration_tmp immediately above in the same migration, so no
-- row is null when this runs.
-- squawk-ignore adding-not-nullable-field
ALTER TABLE "public"."tasks" ALTER COLUMN "status" SET NOT NULL;
-- Staging column, scoped to this migration only; never read by application code.
-- squawk-ignore ban-drop-column
ALTER TABLE "public"."tasks" DROP COLUMN "status_migration_tmp";

-- CONCURRENTLY can't run inside this transactional migration; the lock_timeout set at the
-- top of the file bounds how long a write can be blocked instead.
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX "idx_tasks_status" ON "public"."tasks" USING "btree" ("status");

ALTER TABLE "public"."tasks" ADD COLUMN "start_date" "date";

-- Recreate dependent views (identical SQL for the 5 untouched; tasks_by_team's
-- not_started/in_progress/blocked count columns collapse to open/cancelled).
--
-- security_invoker: these views are owned by postgres and granted to anon/authenticated.
-- Without it they run security-definer and bypass RLS on tasks/profiles (a cross-tenant
-- read via PostgREST). service_role (dbAdmin) bypasses RLS regardless, so server reads
-- are unaffected.

CREATE OR REPLACE VIEW "public"."build_week_tasks_by_day" WITH (security_invoker = true) AS
SELECT t.due_date, to_char(t.due_date::timestamp with time zone, 'Day'::text) AS day_name, t.due_date - (( SELECT min(tasks.due_date) AS min FROM tasks WHERE tasks.phase = 'build_week'::task_phase AND tasks.year = t.year AND tasks.org_id = t.org_id)) + 1 AS build_day_number, t.id, t.title, t.description, t.team, t.priority, t.status, t.sort_order, t.assignee_id, t.min_people_required, t.is_safety_critical, t.needs_followup, t.notes, t.org_id, p.name AS assignee_name FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE (t.phase = ANY (ARRAY['pre_event'::task_phase, 'build_week'::task_phase])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.due_date, t.sort_order, t.priority DESC;

CREATE OR REPLACE VIEW "public"."mob_required_tasks" WITH (security_invoker = true) AS
SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name, CASE WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'::text WHEN t.min_people_required >= 4 THEN 'Mob Required'::text ELSE 'Standard'::text END AS coordination_level FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE t.min_people_required > 1 AND (t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.min_people_required DESC, t.priority DESC;

CREATE OR REPLACE VIEW "public"."overdue_tasks" WITH (security_invoker = true) AS
SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours, t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year, t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name FROM tasks t LEFT JOIN profiles p ON p.id = t.assignee_id WHERE t.due_date < CURRENT_DATE AND (t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])) AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE) ORDER BY t.due_date, t.priority DESC;

CREATE OR REPLACE VIEW "public"."task_tree" WITH (security_invoker = true) AS
WITH RECURSIVE tree AS ( SELECT tasks.id, tasks.title, tasks.parent_task_id, tasks.team, tasks.phase, tasks.status, tasks.priority, tasks.due_date, tasks.sort_order, tasks.needs_followup, tasks.year, 0 AS depth, ARRAY[tasks.id] AS path FROM tasks WHERE tasks.parent_task_id IS NULL UNION ALL SELECT t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority, t.due_date, t.sort_order, t.needs_followup, t.year, tree_1.depth + 1, tree_1.path || t.id FROM tasks t JOIN tree tree_1 ON t.parent_task_id = tree_1.id WHERE NOT (t.id = ANY (tree_1.path)) ) SELECT tree.id, tree.title, tree.parent_task_id, tree.team, tree.phase, tree.status, tree.priority, tree.due_date, tree.sort_order, tree.needs_followup, tree.year, tree.depth, tree.path, parent.title AS parent_title, ( SELECT count(*) AS count FROM tasks c WHERE c.parent_task_id = tree.id) AS child_count, ( SELECT count(*) AS count FROM tasks c WHERE c.parent_task_id = tree.id AND c.status = 'completed'::task_status) AS completed_child_count FROM tree LEFT JOIN tasks parent ON parent.id = tree.parent_task_id ORDER BY tree.path, tree.sort_order;

CREATE OR REPLACE VIEW "public"."tasks_by_phase" WITH (security_invoker = true) AS
SELECT phase, status, org_id, count(*) AS task_count, count(*) FILTER (WHERE status = 'completed'::task_status) AS completed_count, sum(estimated_duration_hours) AS total_hours, sum(estimated_duration_hours) FILTER (WHERE status = 'completed'::task_status) AS completed_hours FROM tasks GROUP BY phase, status, org_id ORDER BY phase, status;

CREATE OR REPLACE VIEW "public"."tasks_by_team" WITH (security_invoker = true) AS
SELECT team, org_id, count(*) AS total_tasks, count(*) FILTER (WHERE status = 'open'::task_status) AS open, count(*) FILTER (WHERE status = 'completed'::task_status) AS completed, count(*) FILTER (WHERE status = 'cancelled'::task_status) AS cancelled, sum(estimated_duration_hours) AS total_hours FROM tasks GROUP BY team, org_id ORDER BY team;

GRANT ALL ON TABLE "public"."build_week_tasks_by_day" TO "anon";
GRANT ALL ON TABLE "public"."build_week_tasks_by_day" TO "authenticated";
GRANT ALL ON TABLE "public"."build_week_tasks_by_day" TO "service_role";

GRANT ALL ON TABLE "public"."mob_required_tasks" TO "anon";
GRANT ALL ON TABLE "public"."mob_required_tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."mob_required_tasks" TO "service_role";

GRANT ALL ON TABLE "public"."overdue_tasks" TO "anon";
GRANT ALL ON TABLE "public"."overdue_tasks" TO "authenticated";
GRANT ALL ON TABLE "public"."overdue_tasks" TO "service_role";

GRANT ALL ON TABLE "public"."task_tree" TO "anon";
GRANT ALL ON TABLE "public"."task_tree" TO "authenticated";
GRANT ALL ON TABLE "public"."task_tree" TO "service_role";

GRANT ALL ON TABLE "public"."tasks_by_phase" TO "anon";
GRANT ALL ON TABLE "public"."tasks_by_phase" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks_by_phase" TO "service_role";

GRANT ALL ON TABLE "public"."tasks_by_team" TO "anon";
GRANT ALL ON TABLE "public"."tasks_by_team" TO "authenticated";
GRANT ALL ON TABLE "public"."tasks_by_team" TO "service_role";
