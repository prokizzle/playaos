-- Add org_id to all tenant-scoped views for multi-tenancy isolation
-- Each view previously aggregated across all orgs; now includes org_id
-- in SELECT and GROUP BY so queries can filter by org.

-- 1. member_dues_status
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

-- 2. dues_summary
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

-- 3. budget_summary (already applied)
DROP VIEW IF EXISTS budget_summary;
CREATE VIEW budget_summary AS
SELECT year, category, org_id,
  sum(estimated_amount) AS total_estimated,
  sum(COALESCE(actual_amount, 0::numeric)) AS total_actual,
  sum(estimated_amount) - sum(COALESCE(actual_amount, 0::numeric)) AS variance
FROM budget_items
GROUP BY year, category, org_id
ORDER BY year DESC, category;

-- 4. budget_totals (already applied)
DROP VIEW IF EXISTS budget_totals;
CREATE VIEW budget_totals AS
SELECT year, org_id,
  sum(estimated_amount) AS total_budget,
  sum(COALESCE(actual_amount, 0::numeric)) AS total_spent,
  sum(estimated_amount) - sum(COALESCE(actual_amount, 0::numeric)) AS remaining
FROM budget_items
GROUP BY year, org_id
ORDER BY year DESC;

-- 5. tasks_by_phase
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

-- 6. tasks_by_team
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

-- 7. build_week_tasks_by_day
DROP VIEW IF EXISTS build_week_tasks_by_day;
CREATE VIEW build_week_tasks_by_day AS
SELECT t.due_date,
  to_char(t.due_date::timestamp with time zone, 'Day') AS day_name,
  (t.due_date - (SELECT min(tasks.due_date) FROM tasks
    WHERE tasks.phase = 'build_week' AND tasks.year = t.year AND tasks.org_id = t.org_id)) + 1 AS build_day_number,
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
