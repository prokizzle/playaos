-- Add sort_order for sequencing tasks within a day, and a build week day view

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;

-- View: build week tasks grouped by day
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

-- Also fix the existing year-filtered views while we're here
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
