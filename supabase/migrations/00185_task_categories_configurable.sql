-- Configurable task categories: phase, priority, status, team.
-- Replaces PostgreSQL enums with tables so camps can add/edit values without migrations.

-- =============================================================================
-- 1. Config tables (slug as PK for simple FK from tasks)
-- =============================================================================

CREATE TABLE task_phases (
  slug TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE task_priorities (
  slug TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  badge_color TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE task_statuses (
  slug TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  badge_color TEXT,
  is_completed BOOLEAN NOT NULL DEFAULT false,
  is_terminal BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE task_teams (
  slug TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- =============================================================================
-- 2. Seed current enum values
-- =============================================================================

INSERT INTO task_phases (slug, label, sort_order) VALUES
  ('pre_event', 'Pre-Event', 10),
  ('build_week', 'Build Week', 20),
  ('burn_week', 'Burn Week', 30),
  ('strike', 'Strike', 40);

INSERT INTO task_priorities (slug, label, sort_order, badge_color) VALUES
  ('low', 'Low', 10, 'badge-ghost'),
  ('medium', 'Medium', 20, 'badge-info'),
  ('high', 'High', 30, 'badge-warning'),
  ('urgent', 'Urgent', 40, 'badge-error');

INSERT INTO task_statuses (slug, label, sort_order, badge_color, is_completed, is_terminal) VALUES
  ('not_started', 'Not Started', 10, 'badge-ghost', false, false),
  ('in_progress', 'In Progress', 20, 'badge-info', false, false),
  ('completed', 'Completed', 30, 'badge-success', true, true),
  ('blocked', 'Blocked', 25, 'badge-error', false, false),
  ('cancelled', 'Cancelled', 50, 'badge-neutral', false, true);

INSERT INTO task_teams (slug, label, sort_order) VALUES
  ('infrastructure', 'Infrastructure', 10),
  ('kitchen', 'Kitchen', 20),
  ('power', 'Power', 30),
  ('water', 'Water', 40),
  ('entertainment', 'Entertainment', 50),
  ('logistics', 'Logistics', 60),
  ('placement', 'Placement', 70),
  ('general', 'General', 80),
  ('lounge', 'Lounge', 90);

-- =============================================================================
-- 3. Convert tasks columns from enum to TEXT + FK
-- =============================================================================
-- Drop views that depend on tasks columns so we can alter their types.
DROP VIEW IF EXISTS overdue_tasks;
DROP VIEW IF EXISTS mob_required_tasks;
DROP VIEW IF EXISTS build_week_tasks_by_day;
DROP VIEW IF EXISTS tasks_by_phase;
DROP VIEW IF EXISTS tasks_by_team;
DROP VIEW IF EXISTS task_tree;

ALTER TABLE tasks
  ALTER COLUMN phase TYPE TEXT USING phase::text,
  ALTER COLUMN priority TYPE TEXT USING priority::text,
  ALTER COLUMN status TYPE TEXT USING status::text,
  ALTER COLUMN team TYPE TEXT USING team::text;

ALTER TABLE tasks
  ADD CONSTRAINT tasks_phase_fkey FOREIGN KEY (phase) REFERENCES task_phases(slug) ON DELETE RESTRICT,
  ADD CONSTRAINT tasks_priority_fkey FOREIGN KEY (priority) REFERENCES task_priorities(slug) ON DELETE RESTRICT,
  ADD CONSTRAINT tasks_status_fkey FOREIGN KEY (status) REFERENCES task_statuses(slug) ON DELETE RESTRICT,
  ADD CONSTRAINT tasks_team_fkey FOREIGN KEY (team) REFERENCES task_teams(slug) ON DELETE RESTRICT;

-- =============================================================================
-- 4. Update trigger: set completed_at using task_statuses.is_completed
-- =============================================================================

CREATE OR REPLACE FUNCTION set_task_completion()
RETURNS TRIGGER AS $$
DECLARE
  new_completed BOOLEAN;
  old_completed BOOLEAN;
BEGIN
  SELECT COALESCE((SELECT is_completed FROM task_statuses WHERE slug = NEW.status LIMIT 1), false) INTO new_completed;
  SELECT COALESCE((SELECT is_completed FROM task_statuses WHERE slug = OLD.status LIMIT 1), false) INTO old_completed;

  IF new_completed AND NOT old_completed THEN
    NEW.completed_at := NOW();
    NEW.completed_by := auth.uid();
  ELSIF NOT new_completed AND old_completed THEN
    NEW.completed_at := NULL;
    NEW.completed_by := NULL;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- =============================================================================
-- 5. Fix check_task_dependencies return type (dependency_status was task_status enum)
-- =============================================================================

DROP FUNCTION IF EXISTS check_task_dependencies(UUID);

CREATE OR REPLACE FUNCTION check_task_dependencies(task_id UUID)
RETURNS TABLE (
  dependency_id UUID,
  dependency_title TEXT,
  dependency_status TEXT,
  is_blocking BOOLEAN
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    dep.id,
    dep.title,
    dep.status,
    NOT COALESCE((SELECT ts.is_completed FROM task_statuses ts WHERE ts.slug = dep.status LIMIT 1), false) AS is_blocking
  FROM tasks t
  CROSS JOIN LATERAL unnest(t.dependencies) as dep_id
  JOIN tasks dep ON dep.id = dep_id
  WHERE t.id = check_task_dependencies.task_id;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- 6. RLS: read for authenticated, write for admin
-- =============================================================================

ALTER TABLE task_phases ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_priorities ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_teams ENABLE ROW LEVEL SECURITY;

CREATE POLICY "task_phases_read" ON task_phases FOR SELECT TO authenticated USING (true);
CREATE POLICY "task_phases_admin" ON task_phases FOR ALL TO authenticated USING (is_admin());

CREATE POLICY "task_priorities_read" ON task_priorities FOR SELECT TO authenticated USING (true);
CREATE POLICY "task_priorities_admin" ON task_priorities FOR ALL TO authenticated USING (is_admin());

CREATE POLICY "task_statuses_read" ON task_statuses FOR SELECT TO authenticated USING (true);
CREATE POLICY "task_statuses_admin" ON task_statuses FOR ALL TO authenticated USING (is_admin());

CREATE POLICY "task_teams_read" ON task_teams FOR SELECT TO authenticated USING (true);
CREATE POLICY "task_teams_admin" ON task_teams FOR ALL TO authenticated USING (is_admin());

-- =============================================================================
-- 7. Indexes (tasks already have idx_tasks_phase etc.; columns are now text)
-- =============================================================================

COMMENT ON TABLE task_phases IS 'Configurable task phases (pre_event, build_week, etc.)';
COMMENT ON TABLE task_priorities IS 'Configurable task priorities with optional badge color';
COMMENT ON TABLE task_statuses IS 'Configurable task statuses; is_completed drives completion trigger';
COMMENT ON TABLE task_teams IS 'Configurable task teams/departments';

-- Recreate views that were dropped so we could alter tasks column types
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

CREATE OR REPLACE VIEW mob_required_tasks AS
SELECT
  t.*,
  p.name as assignee_name,
  CASE
    WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'
    WHEN t.min_people_required >= 4 THEN 'Mob Required'
    ELSE 'Standard'
  END as coordination_level
FROM tasks t
LEFT JOIN profiles p ON p.id = t.assignee_id
WHERE t.min_people_required > 1
  AND t.status NOT IN ('completed', 'cancelled')
  AND t.year = EXTRACT(YEAR FROM CURRENT_DATE)
ORDER BY t.min_people_required DESC, t.priority DESC;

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

CREATE OR REPLACE VIEW tasks_by_team AS
SELECT
  team,
  COUNT(*) as total_tasks,
  COUNT(*) FILTER (WHERE status = 'not_started') as not_started,
  COUNT(*) FILTER (WHERE status = 'in_progress') as in_progress,
  COUNT(*) FILTER (WHERE status = 'completed') as completed,
  COUNT(*) FILTER (WHERE status = 'blocked') as blocked,
  SUM(estimated_duration_hours) as total_hours
FROM tasks
GROUP BY team
ORDER BY team;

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
