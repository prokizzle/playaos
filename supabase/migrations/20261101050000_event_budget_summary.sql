-- Event-keyed budget reporting keeps same-year events independent.
-- Legacy annual budget items with event_id IS NULL remain in the existing annual views.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_budget_summary
WITH (security_invoker = true)
AS
SELECT
  bi.org_id,
  bi.event_id,
  bi.category,
  sum(bi.estimated_amount) AS total_estimated,
  sum(COALESCE(bi.actual_amount, 0::numeric)) AS total_actual,
  sum(bi.estimated_amount) - sum(COALESCE(bi.actual_amount, 0::numeric)) AS variance
FROM public.budget_items bi
WHERE bi.event_id IS NOT NULL
GROUP BY bi.org_id, bi.event_id, bi.category;

COMMENT ON VIEW public.event_budget_summary IS
  'Per-event budget category totals; excludes annual budget rows without event attribution.';

CREATE VIEW public.event_budget_totals
WITH (security_invoker = true)
AS
SELECT
  e.org_id,
  e.id AS event_id,
  COALESCE(sum(bi.estimated_amount), 0::numeric) AS total_budget,
  COALESCE(sum(bi.actual_amount), 0::numeric) AS total_spent,
  COALESCE(sum(bi.estimated_amount), 0::numeric) - COALESCE(sum(bi.actual_amount), 0::numeric) AS remaining
FROM public.events e
LEFT JOIN public.budget_items bi ON bi.org_id = e.org_id AND bi.event_id = e.id
GROUP BY e.org_id, e.id;

COMMENT ON VIEW public.event_budget_totals IS
  'Per-event budget totals including events with no budget items; excludes annual budget rows without event attribution.';

-- Organizer report reads use org/event-filtered privileged server helpers.
REVOKE ALL ON public.event_budget_summary, public.event_budget_totals FROM anon, authenticated;
GRANT SELECT ON public.event_budget_summary, public.event_budget_totals TO service_role;
