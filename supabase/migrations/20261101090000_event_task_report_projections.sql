-- Event task reports use canonical task.event_id rather than active-year inference.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- Keep legacy views useful for legacy year-based routes, but never blend event-owned tasks into them.
CREATE OR REPLACE VIEW public.build_week_tasks_by_day WITH (security_invoker = true) AS
SELECT t.due_date,
  to_char(t.due_date::timestamp with time zone, 'Day'::text) AS day_name,
  t.due_date - (SELECT min(tasks.due_date) FROM public.tasks
    WHERE tasks.phase = 'build_week'::task_phase AND tasks.year = t.year
      AND tasks.org_id = t.org_id AND tasks.event_id IS NULL) + 1 AS build_day_number,
  t.id, t.title, t.description, t.team, t.priority, t.status, t.sort_order, t.assignee_id,
  t.min_people_required, t.is_safety_critical, t.needs_followup, t.notes, t.org_id, p.name AS assignee_name
FROM public.tasks t
LEFT JOIN public.profiles p ON p.id = t.assignee_id AND p.org_id = t.org_id
WHERE t.event_id IS NULL
  AND t.phase = ANY (ARRAY['pre_event'::task_phase, 'build_week'::task_phase])
  AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE);

CREATE OR REPLACE VIEW public.mob_required_tasks WITH (security_invoker = true) AS
SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours,
  t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year,
  t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name,
  CASE WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'::text
    WHEN t.min_people_required >= 4 THEN 'Mob Required'::text ELSE 'Standard'::text END AS coordination_level
FROM public.tasks t
LEFT JOIN public.profiles p ON p.id = t.assignee_id AND p.org_id = t.org_id
WHERE t.event_id IS NULL AND t.min_people_required > 1
  AND t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])
  AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE);

CREATE OR REPLACE VIEW public.overdue_tasks WITH (security_invoker = true) AS
SELECT t.id, t.title, t.description, t.phase, t.priority, t.status, t.team, t.estimated_duration_hours,
  t.due_date, t.assignee_id, t.completed_at, t.completed_by, t.dependencies, t.notes, t.year,
  t.created_at, t.updated_at, t.min_people_required, t.is_safety_critical, p.name AS assignee_name
FROM public.tasks t
LEFT JOIN public.profiles p ON p.id = t.assignee_id AND p.org_id = t.org_id
WHERE t.event_id IS NULL AND t.due_date < CURRENT_DATE
  AND t.status <> ALL (ARRAY['completed'::task_status, 'cancelled'::task_status])
  AND t.year::numeric = EXTRACT(year FROM CURRENT_DATE);

CREATE OR REPLACE VIEW public.task_tree WITH (security_invoker = true) AS
WITH RECURSIVE tree AS (
  SELECT t.id, t.org_id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority, t.due_date,
    t.sort_order, t.needs_followup, t.year, 0 AS depth, ARRAY[t.id] AS path
  FROM public.tasks t WHERE t.parent_task_id IS NULL AND t.event_id IS NULL
  UNION ALL
  SELECT t.id, t.org_id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority, t.due_date,
    t.sort_order, t.needs_followup, t.year, tree.depth + 1, tree.path || t.id
  FROM public.tasks t
  JOIN tree ON tree.org_id = t.org_id AND t.event_id IS NULL AND tree.id = t.parent_task_id
  WHERE NOT t.id = ANY(tree.path)
)
SELECT tree.id, tree.title, tree.parent_task_id, tree.team, tree.phase, tree.status, tree.priority,
  tree.due_date, tree.sort_order, tree.needs_followup, tree.year, tree.depth, tree.path,
  parent.title AS parent_title,
  (SELECT count(*) FROM public.tasks child
    WHERE child.org_id = tree.org_id AND child.event_id IS NULL AND child.parent_task_id = tree.id) AS child_count,
  (SELECT count(*) FROM public.tasks child
    WHERE child.org_id = tree.org_id AND child.event_id IS NULL AND child.parent_task_id = tree.id
      AND child.status = 'completed'::task_status) AS completed_child_count
FROM tree
LEFT JOIN public.tasks parent
  ON parent.org_id = tree.org_id AND parent.event_id IS NULL AND parent.id = tree.parent_task_id;

CREATE OR REPLACE VIEW public.tasks_by_phase WITH (security_invoker = true) AS
SELECT phase, status, org_id, count(*) AS task_count,
  count(*) FILTER (WHERE status = 'completed'::task_status) AS completed_count,
  sum(estimated_duration_hours) AS total_hours,
  sum(estimated_duration_hours) FILTER (WHERE status = 'completed'::task_status) AS completed_hours
FROM public.tasks WHERE event_id IS NULL
GROUP BY phase, status, org_id;

CREATE OR REPLACE VIEW public.tasks_by_team WITH (security_invoker = true) AS
SELECT team, org_id, count(*) AS total_tasks,
  count(*) FILTER (WHERE status = 'open'::task_status) AS open,
  count(*) FILTER (WHERE status = 'completed'::task_status) AS completed,
  count(*) FILTER (WHERE status = 'cancelled'::task_status) AS cancelled,
  sum(estimated_duration_hours) AS total_hours
FROM public.tasks WHERE event_id IS NULL
GROUP BY team, org_id;

CREATE VIEW public.event_build_week_tasks_by_day
WITH (security_invoker = true)
AS
SELECT
  t.org_id,
  t.event_id,
  t.due_date,
  to_char(t.due_date::timestamp with time zone, 'Day'::text) AS day_name,
  t.due_date - min(t.due_date) OVER (PARTITION BY t.org_id, t.event_id) + 1 AS build_day_number,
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
  p.name AS assignee_name
FROM public.tasks t
LEFT JOIN public.profiles p ON p.org_id = t.org_id AND p.id = t.assignee_id
WHERE t.event_id IS NOT NULL AND t.phase IN ('pre_event'::task_phase, 'build_week'::task_phase);

COMMENT ON VIEW public.event_build_week_tasks_by_day IS
  'Event-scoped build tasks with day numbering derived from that event''s own task dates.';

CREATE VIEW public.event_mob_required_tasks
WITH (security_invoker = true)
AS
SELECT
  t.org_id,
  t.event_id,
  t.id,
  t.title,
  t.description,
  t.phase,
  t.priority,
  t.status,
  t.team,
  t.estimated_duration_hours,
  t.due_date,
  t.assignee_id,
  t.completed_at,
  t.completed_by,
  t.dependencies,
  t.notes,
  t.min_people_required,
  t.is_safety_critical,
  p.name AS assignee_name,
  CASE
    WHEN t.min_people_required >= 8 THEN 'Full Camp Rally'::text
    WHEN t.min_people_required >= 4 THEN 'Mob Required'::text
    ELSE 'Standard'::text
  END AS coordination_level
FROM public.tasks t
LEFT JOIN public.profiles p ON p.org_id = t.org_id AND p.id = t.assignee_id
WHERE t.event_id IS NOT NULL
  AND t.min_people_required > 1
  AND t.status NOT IN ('completed'::task_status, 'cancelled'::task_status);

COMMENT ON VIEW public.event_mob_required_tasks IS
  'Event-scoped multi-person task list with no active-year inference.';

CREATE VIEW public.event_overdue_tasks
WITH (security_invoker = true)
AS
SELECT
  t.org_id,
  t.event_id,
  t.id,
  t.title,
  t.description,
  t.phase,
  t.priority,
  t.status,
  t.team,
  t.estimated_duration_hours,
  t.due_date,
  t.assignee_id,
  t.completed_at,
  t.completed_by,
  t.dependencies,
  t.notes,
  t.min_people_required,
  t.is_safety_critical,
  p.name AS assignee_name
FROM public.tasks t
LEFT JOIN public.profiles p ON p.org_id = t.org_id AND p.id = t.assignee_id
WHERE t.event_id IS NOT NULL
  AND t.due_date < CURRENT_DATE
  AND t.status NOT IN ('completed'::task_status, 'cancelled'::task_status);

COMMENT ON VIEW public.event_overdue_tasks IS
  'Overdue work for explicitly identified events; task due dates do not infer event identity.';

CREATE VIEW public.event_task_tree
WITH (security_invoker = true)
AS
WITH RECURSIVE tree AS (
  SELECT
    t.org_id,
    t.event_id,
    t.id,
    t.title,
    t.parent_task_id,
    t.team,
    t.phase,
    t.status,
    t.priority,
    t.due_date,
    t.sort_order,
    t.needs_followup,
    0 AS depth,
    ARRAY[t.id] AS path
  FROM public.tasks t
  WHERE t.event_id IS NOT NULL AND t.parent_task_id IS NULL
  UNION ALL
  SELECT
    t.org_id,
    t.event_id,
    t.id,
    t.title,
    t.parent_task_id,
    t.team,
    t.phase,
    t.status,
    t.priority,
    t.due_date,
    t.sort_order,
    t.needs_followup,
    tree.depth + 1,
    tree.path || t.id
  FROM public.tasks t
  JOIN tree ON tree.org_id = t.org_id AND tree.event_id = t.event_id AND tree.id = t.parent_task_id
  WHERE NOT t.id = ANY(tree.path)
)
SELECT
  tree.org_id,
  tree.event_id,
  tree.id,
  tree.title,
  tree.parent_task_id,
  tree.team,
  tree.phase,
  tree.status,
  tree.priority,
  tree.due_date,
  tree.sort_order,
  tree.needs_followup,
  tree.depth,
  tree.path,
  parent.title AS parent_title,
  (SELECT count(*) FROM public.tasks child
    WHERE child.org_id = tree.org_id AND child.event_id = tree.event_id AND child.parent_task_id = tree.id)
    AS child_count,
  (SELECT count(*) FROM public.tasks child
    WHERE child.org_id = tree.org_id AND child.event_id = tree.event_id
      AND child.parent_task_id = tree.id AND child.status = 'completed'::task_status) AS completed_child_count
FROM tree
LEFT JOIN public.tasks parent
  ON parent.org_id = tree.org_id AND parent.event_id = tree.event_id AND parent.id = tree.parent_task_id;

COMMENT ON VIEW public.event_task_tree IS
  'Recursive task hierarchy constrained to one organization and event at every level.';

CREATE FUNCTION public.get_event_task_tree(p_org_id uuid, p_event_id uuid)
RETURNS TABLE (
  org_id uuid,
  event_id uuid,
  id uuid,
  title text,
  parent_task_id uuid,
  team public.task_team,
  phase public.task_phase,
  status public.task_status,
  priority public.task_priority,
  due_date date,
  sort_order integer,
  needs_followup boolean,
  depth integer,
  path uuid[],
  parent_title text,
  child_count bigint,
  completed_child_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH RECURSIVE tree AS (
    SELECT t.org_id, t.event_id, t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority,
      t.due_date, t.sort_order, t.needs_followup, 0 AS depth, ARRAY[t.id] AS path
    FROM public.tasks t
    WHERE t.org_id = p_org_id AND t.event_id = p_event_id AND t.parent_task_id IS NULL
    UNION ALL
    SELECT t.org_id, t.event_id, t.id, t.title, t.parent_task_id, t.team, t.phase, t.status, t.priority,
      t.due_date, t.sort_order, t.needs_followup, tree.depth + 1, tree.path || t.id
    FROM public.tasks t
    JOIN tree ON t.org_id = tree.org_id AND t.event_id = tree.event_id AND t.parent_task_id = tree.id
    WHERE t.org_id = p_org_id AND t.event_id = p_event_id AND NOT t.id = ANY(tree.path)
  )
  SELECT tree.org_id, tree.event_id, tree.id, tree.title, tree.parent_task_id, tree.team, tree.phase,
    tree.status, tree.priority, tree.due_date, tree.sort_order, tree.needs_followup, tree.depth, tree.path,
    parent.title AS parent_title,
    (SELECT count(*) FROM public.tasks child
      WHERE child.org_id = p_org_id AND child.event_id = p_event_id AND child.parent_task_id = tree.id)
      AS child_count,
    (SELECT count(*) FROM public.tasks child
      WHERE child.org_id = p_org_id AND child.event_id = p_event_id AND child.parent_task_id = tree.id
        AND child.status = 'completed'::public.task_status) AS completed_child_count
  FROM tree
  LEFT JOIN public.tasks parent ON parent.org_id = p_org_id AND parent.event_id = p_event_id
    AND parent.id = tree.parent_task_id;
$$;

COMMENT ON FUNCTION public.get_event_task_tree(uuid, uuid) IS
  'Returns one org-owned event task hierarchy, filtering the recursive seed before traversal.';

CREATE VIEW public.event_tasks_by_phase
WITH (security_invoker = true)
AS
SELECT
  t.org_id,
  t.event_id,
  t.phase,
  t.status,
  count(*) AS task_count,
  count(*) FILTER (WHERE t.status = 'completed'::task_status) AS completed_count,
  sum(t.estimated_duration_hours) AS total_hours,
  sum(t.estimated_duration_hours) FILTER (WHERE t.status = 'completed'::task_status) AS completed_hours
FROM public.tasks t
WHERE t.event_id IS NOT NULL
GROUP BY t.org_id, t.event_id, t.phase, t.status;

COMMENT ON VIEW public.event_tasks_by_phase IS
  'Event task phase and status counters, excluding unassigned legacy annual tasks.';

CREATE VIEW public.event_tasks_by_team
WITH (security_invoker = true)
AS
SELECT
  t.org_id,
  t.event_id,
  t.team,
  count(*) AS total_tasks,
  count(*) FILTER (WHERE t.status = 'open'::task_status) AS open,
  count(*) FILTER (WHERE t.status = 'completed'::task_status) AS completed,
  count(*) FILTER (WHERE t.status = 'cancelled'::task_status) AS cancelled,
  sum(t.estimated_duration_hours) AS total_hours
FROM public.tasks t
WHERE t.event_id IS NOT NULL
GROUP BY t.org_id, t.event_id, t.team;

COMMENT ON VIEW public.event_tasks_by_team IS
  'Event task team counters, excluding unassigned legacy annual tasks.';

REVOKE ALL ON public.event_build_week_tasks_by_day, public.event_mob_required_tasks,
  public.event_overdue_tasks, public.event_task_tree, public.event_tasks_by_phase, public.event_tasks_by_team
  FROM PUBLIC, anon, authenticated, rls_client;
GRANT SELECT ON public.event_build_week_tasks_by_day, public.event_mob_required_tasks,
  public.event_overdue_tasks, public.event_task_tree, public.event_tasks_by_phase, public.event_tasks_by_team
  TO service_role;
REVOKE ALL ON FUNCTION public.get_event_task_tree(uuid, uuid) FROM PUBLIC, anon, authenticated, rls_client;
GRANT EXECUTE ON FUNCTION public.get_event_task_tree(uuid, uuid) TO service_role;
