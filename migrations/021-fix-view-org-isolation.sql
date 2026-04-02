-- Migration 021: Fix view org isolation
-- Three views aggregate across all orgs with no org_id filter, leaking cross-tenant data.
-- Fix: add org_id to SELECT + GROUP BY so application layer can filter by orgId.
--
-- daily_headcount: must DROP + recreate because CREATE OR REPLACE VIEW cannot change column order.
-- kitchen_ingredient_needs depends on daily_headcount, so it must be dropped first.

DROP VIEW IF EXISTS kitchen_ingredient_needs;
DROP VIEW IF EXISTS daily_headcount;

CREATE VIEW daily_headcount AS
SELECT
  d.date_value,
  count(DISTINCT p.id) AS total_present,
  count(DISTINCT CASE WHEN 'vegan'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegans,
  count(DISTINCT CASE WHEN 'vegetarian'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS vegetarians,
  count(DISTINCT CASE WHEN 'gluten-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS gluten_free,
  count(DISTINCT CASE WHEN 'dairy-free'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS dairy_free,
  count(DISTINCT CASE WHEN 'nut-allergy'::text = ANY (p.dietary_restrictions) THEN p.id ELSE NULL::uuid END) AS nut_allergies,
  p.org_id
FROM (
  SELECT generate_series(
    make_date(EXTRACT(year FROM CURRENT_DATE)::int, 8, 20)::timestamptz,
    make_date(EXTRACT(year FROM CURRENT_DATE)::int, 9, 8)::timestamptz,
    '1 day'::interval
  )::date AS date_value
) d
CROSS JOIN profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year::numeric = EXTRACT(year FROM CURRENT_DATE)
WHERE (p.role = ANY (ARRAY['member'::text, 'admin'::text]))
  AND (cy.arrival_date IS NULL OR cy.arrival_date <= d.date_value)
  AND (cy.departure_date IS NULL OR cy.departure_date >= d.date_value)
GROUP BY d.date_value, p.org_id
ORDER BY d.date_value;

-- kitchen_ingredient_needs: recreate with org_id in the join to avoid row multiplication
CREATE VIEW kitchen_ingredient_needs AS
SELECT
  m.name AS menu_item,
  m.meal_type,
  m.date,
  h.total_present AS headcount,
  m.per_capita_quantity,
  ceiling(h.total_present::numeric * COALESCE(m.per_capita_quantity, 1::numeric)) AS quantity_needed,
  m.description
FROM menu_items m
LEFT JOIN daily_headcount h ON h.date_value = m.date AND h.org_id = m.org_id
WHERE m.year::numeric = EXTRACT(year FROM CURRENT_DATE)
ORDER BY m.date, m.meal_type;

-- kitchen_allergy_alerts: must DROP + recreate because CREATE OR REPLACE VIEW cannot insert org_id
-- in the middle of existing columns. Move org_id to the end.
DROP VIEW IF EXISTS kitchen_allergy_alerts;

CREATE VIEW kitchen_allergy_alerts AS
SELECT
  cy.arrival_date AS date,
  EXTRACT(year FROM cy.arrival_date) AS year,
  array_agg(DISTINCT restriction.restriction) FILTER (WHERE restriction.restriction IS NOT NULL) AS dietary_restrictions,
  count(DISTINCT p.id) FILTER (WHERE p.has_epipen = true) AS epipen_count,
  count(DISTINCT p.id) AS total_with_restrictions,
  p.org_id
FROM profiles p
JOIN member_camp_years cy ON cy.user_id = p.id AND cy.year::numeric = EXTRACT(year FROM CURRENT_DATE)
CROSS JOIN LATERAL unnest(p.dietary_restrictions) restriction(restriction)
WHERE cy.arrival_date IS NOT NULL
  AND p.dietary_restrictions IS NOT NULL
  AND array_length(p.dietary_restrictions, 1) > 0
GROUP BY cy.arrival_date, EXTRACT(year FROM cy.arrival_date), p.org_id;

-- inventory_shopping_list: org_id already appended at end — safe to use CREATE OR REPLACE VIEW
CREATE OR REPLACE VIEW inventory_shopping_list AS
SELECT
  i.id,
  i.name,
  i.category,
  i.quantity_on_hand,
  i.quantity_needed,
  GREATEST(0, i.quantity_needed - i.quantity_on_hand) AS quantity_to_buy,
  i.unit_cost,
  GREATEST(0, i.quantity_needed - i.quantity_on_hand)::numeric * COALESCE(i.unit_cost, 0::numeric) AS estimated_cost,
  i.purchase_url,
  i.notes,
  i.location,
  al.audited_at AS last_audited_at,
  al.audited_by AS last_audited_by,
  i.org_id
FROM inventory_items i
LEFT JOIN LATERAL (
  SELECT inventory_audit_logs.audited_at, inventory_audit_logs.audited_by
  FROM inventory_audit_logs
  WHERE inventory_audit_logs.item_id = i.id
  ORDER BY inventory_audit_logs.audited_at DESC
  LIMIT 1
) al ON true
WHERE i.quantity_on_hand < i.quantity_needed
ORDER BY i.category, i.name;
