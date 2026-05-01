-- Exposes seed_default_inventory_locations() as a callable function for manual provisioning.
-- The trigger approach is intentionally omitted: seeding Waffles-specific locations for every
-- new org is wrong in a multi-tenant system. New orgs configure their own location catalog
-- via the admin UI.

CREATE OR REPLACE FUNCTION seed_default_inventory_locations(p_org_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO inventory_locations (org_id, name, slug, sort_order)
  VALUES
    (p_org_id, 'Container B1',    'container_b1',  1),
    (p_org_id, 'Container B2',    'container_b2',  2),
    (p_org_id, 'Container B3',    'container_b3',  3),
    (p_org_id, 'Chilly (Kitchen)','chilly',         4),
    (p_org_id, 'Storage Unit',    'storage_unit',  5),
    (p_org_id, 'Personal/Member', 'personal',      6),
    (p_org_id, 'On-site',         'onsite',        7),
    (p_org_id, 'Off-site',        'offsite',       8),
    (p_org_id, 'Unknown',         'unknown',       9)
  ON CONFLICT (org_id, slug) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION seed_default_inventory_locations(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION seed_default_inventory_locations(uuid) TO service_role;
