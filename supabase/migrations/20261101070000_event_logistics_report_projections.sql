-- Event-keyed logistics reports use canonical event relationships. Annual reports remain
-- available for legacy consumers until their routes explicitly select an event.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_kitchen_ingredient_needs
WITH (security_invoker = true)
AS
SELECT
  m.org_id,
  m.event_id,
  m.id AS menu_item_id,
  m.name AS menu_item,
  m.meal_type,
  m.date,
  h.total_present AS headcount,
  m.per_capita_quantity,
  ceiling(h.projected_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed,
  m.description
FROM public.menu_items m
LEFT JOIN public.event_daily_headcount h
  ON h.org_id = m.org_id AND h.event_id = m.event_id AND h.date_value = m.date
WHERE m.event_id IS NOT NULL;

CREATE VIEW public.event_shelter_occupancy
WITH (security_invoker = true)
AS
SELECT
  s.org_id,
  s.event_id,
  s.id AS shelter_id,
  s.name AS shelter_name,
  s.shelter_type,
  s.rv_amperage,
  s.max_occupants,
  owner.name AS owner_name,
  owner.id AS owner_id,
  array_agg(member.name ORDER BY member.name, sa.user_id)
    FILTER (WHERE member.name IS NOT NULL AND sa.status = 'confirmed') AS members,
  count(DISTINCT sa.user_id) FILTER (WHERE sa.status = 'confirmed') AS occupant_count
FROM public.shelters s
LEFT JOIN public.profiles owner ON owner.id = s.owner_user_id AND owner.org_id = s.org_id
LEFT JOIN public.shelter_assignments sa
  ON sa.org_id = s.org_id AND sa.event_id = s.event_id AND sa.shelter_id = s.id
LEFT JOIN public.profiles member ON member.id = sa.user_id AND member.org_id = sa.org_id
WHERE s.event_id IS NOT NULL
GROUP BY s.org_id, s.event_id, s.id, s.name, s.shelter_type, s.rv_amperage,
  s.max_occupants, owner.name, owner.id;

REVOKE ALL ON public.event_kitchen_ingredient_needs, public.event_shelter_occupancy FROM PUBLIC, anon, authenticated, rls_client;
GRANT SELECT ON public.event_kitchen_ingredient_needs, public.event_shelter_occupancy TO service_role;

COMMENT ON VIEW public.event_kitchen_ingredient_needs IS
  'Event-scoped menu quantities use only matching event attendance projections; no active year is inferred.';
COMMENT ON VIEW public.event_shelter_occupancy IS
  'Event-scoped shelter occupancy includes only confirmed assignments and same-event member placements.';
