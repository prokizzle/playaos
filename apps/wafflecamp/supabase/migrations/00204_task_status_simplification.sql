-- Migration: Simplify task_status enum from 5 values to 3
-- Old: not_started, in_progress, completed, blocked, cancelled
-- New: open, completed, cancelled
-- Mapping: not_started → open, in_progress → open, blocked → open
-- Also adds start_date column to tasks table.

BEGIN;

-- ============================================================================
-- 1. Drop dependent views, triggers, and functions that reference task_status
-- ============================================================================

DROP VIEW IF EXISTS task_tree;
DROP VIEW IF EXISTS overdue_tasks;
DROP VIEW IF EXISTS mob_required_tasks;
DROP VIEW IF EXISTS tasks_by_phase;
DROP VIEW IF EXISTS tasks_by_team;
DROP VIEW IF EXISTS build_week_tasks_by_day;

-- Drop the completion trigger and its function BEFORE altering the enum
-- (trigger references the enum type; function will be recreated after)
DROP TRIGGER IF EXISTS task_completion_trigger ON tasks;
DROP FUNCTION IF EXISTS set_task_completion();
DROP FUNCTION IF EXISTS check_task_dependencies(UUID);

-- Drop the status index (will be recreated after column restore)
DROP INDEX IF EXISTS idx_tasks_status;

-- ============================================================================
-- 2. Convert status column from enum to text (to allow enum swap)
-- ============================================================================

-- Add temp text column and copy mapped values
ALTER TABLE tasks ADD COLUMN status_text TEXT;

UPDATE tasks SET status_text = CASE
  WHEN status::TEXT IN ('not_started', 'in_progress', 'blocked') THEN 'open'
  ELSE status::TEXT  -- 'completed' and 'cancelled' stay as-is
END;

-- Drop the old enum column and enum type
ALTER TABLE tasks DROP COLUMN status;
DROP TYPE task_status;

-- ============================================================================
-- 3. Create new enum and restore the column
-- ============================================================================

CREATE TYPE task_status AS ENUM ('open', 'completed', 'cancelled');

ALTER TABLE tasks ADD COLUMN status task_status NOT NULL DEFAULT 'open';

-- Backfill status from temp column (no trigger exists yet, so no side effects)
UPDATE tasks SET status = status_text::task_status;

ALTER TABLE tasks DROP COLUMN status_text;

-- Recreate the status index
CREATE INDEX idx_tasks_status ON tasks(status);

-- ============================================================================
-- 4. Add start_date column
-- ============================================================================

ALTER TABLE tasks ADD COLUMN start_date DATE;

-- ============================================================================
-- 5. Recreate the trigger function and trigger
-- ============================================================================

CREATE OR REPLACE FUNCTION set_task_completion()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status != 'completed' THEN
    NEW.completed_at := NOW();
    NEW.completed_by := auth.uid();
  END IF;
  IF NEW.status != 'completed' AND OLD.status = 'completed' THEN
    NEW.completed_at := NULL;
    NEW.completed_by := NULL;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER task_completion_trigger
  BEFORE UPDATE ON tasks
  FOR EACH ROW
  EXECUTE FUNCTION set_task_completion();

-- ============================================================================
-- 6. Recreate dependent views with new enum values
-- ============================================================================

-- View: overdue tasks
CREATE OR REPLACE VIEW overdue_tasks AS
SELECT
  t.*,
  p.name as assignee_name
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.due_date < CURRENT_DATE
  AND t.status NOT IN ('completed', 'cancelled')
  AND t.year = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY t.due_date, t.priority DESC;

-- View: mob-required tasks (coordination needed)
CREATE OR REPLACE VIEW mob_required_tasks AS
SELECT
  t.*,
  p.name as assignee_name,
  CASE
    WHEN min_people_required >= 8 THEN 'Full Camp Rally'
    WHEN min_people_required >= 4 THEN 'Mob Required'
    ELSE 'Standard'
  END as coordination_level
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.min_people_required > 1
  AND t.status NOT IN ('completed', 'cancelled')
  AND t.year = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY t.min_people_required DESC, t.priority DESC;

-- View: tasks by phase
CREATE OR REPLACE VIEW tasks_by_phase AS
SELECT
  phase,
  status,
  COUNT(*) as task_count,
  COUNT(*) FILTER (WHERE status = 'completed') as completed_count,
  SUM(estimated_duration_hours) as total_hours,
  SUM(estimated_duration_hours) FILTER (WHERE status = 'completed') as completed_hours
FROM tasks
GROUP BY phase, status
ORDER BY phase, status;

-- View: tasks by team (simplified columns for new 3-state enum)
CREATE OR REPLACE VIEW tasks_by_team AS
SELECT
  team,
  COUNT(*) as total_tasks,
  COUNT(*) FILTER (WHERE status = 'open') as open,
  COUNT(*) FILTER (WHERE status = 'completed') as completed,
  COUNT(*) FILTER (WHERE status = 'cancelled') as cancelled,
  SUM(estimated_duration_hours) as total_hours
FROM tasks
GROUP BY team
ORDER BY team;

-- View: build week tasks by day
CREATE OR REPLACE VIEW build_week_tasks_by_day AS
SELECT
  t.due_date,
  to_char(t.due_date, 'Day') as day_name,
  t.due_date - (SELECT MIN(due_date) FROM tasks WHERE phase = 'build_week' AND year = t.year) + 1 as build_day_number,
  t.id,
  t.title,
  t.description,
  t.team,
  t.priority,
  t.status,
  t.sort_order,
  t.assignee_id,
  t.min_people_required,
  t.is_safety_critical,
  t.needs_followup,
  t.notes,
  p.name as assignee_name
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.phase IN ('pre_event', 'build_week')
  AND t.year = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY t.due_date, t.sort_order, t.priority DESC;

-- ============================================================================
-- 7. Recreate check_task_dependencies function
-- ============================================================================

CREATE OR REPLACE FUNCTION check_task_dependencies(task_id UUID)
RETURNS TABLE (
  dependency_id UUID,
  dependency_title TEXT,
  dependency_status task_status,
  is_blocking BOOLEAN
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    dep.id,
    dep.title,
    dep.status,
    (dep.status != 'completed')::BOOLEAN as is_blocking
  FROM tasks t
  CROSS JOIN LATERAL unnest(t.dependencies) as dep_id
  JOIN tasks dep ON dep.id = dep_id
  WHERE t.id = check_task_dependencies.task_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 8. Recreate task_tree view (from 00155_add_task_hierarchy)
-- ============================================================================

CREATE OR REPLACE VIEW task_tree AS
WITH RECURSIVE tree AS (
  SELECT
    id, title, parent_task_id, team, phase, status, priority,
    due_date, sort_order, needs_followup, year,
    0 as depth,
    ARRAY[id] as path
  FROM tasks
  WHERE parent_task_id IS NULL

  UNION ALL

  SELECT
    t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority,
    t.due_date, t.sort_order, t.needs_followup, t.year,
    tree.depth + 1,
    tree.path || t.id
  FROM tasks t
  JOIN tree ON t.parent_task_id = tree.id
  WHERE NOT t.id = ANY(tree.path)
)
SELECT
  tree.*,
  parent.title as parent_title,
  (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = tree.id) as child_count,
  (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = tree.id AND c.status = 'completed') as completed_child_count
FROM tree
LEFT JOIN tasks parent ON parent.id = tree.parent_task_id
ORDER BY tree.path, tree.sort_order;

COMMIT;
