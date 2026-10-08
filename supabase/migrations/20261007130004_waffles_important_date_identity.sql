-- Preserve Waffles event identity and protected-date semantics during import.
-- Nullable/defaulted additive columns leave existing rows compatible.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

ALTER TABLE public.important_dates
  ADD COLUMN IF NOT EXISTS slug text,
  ADD COLUMN IF NOT EXISTS is_system boolean DEFAULT false;
-- Rollback (before importing source metadata): drop is_system and slug in a new migration.
-- After import, archive these fields before any destructive rollback.

-- Rollover retains the same protected event identity in the following year.
CREATE OR REPLACE FUNCTION "public"."rollover_year"(p_org_id uuid, p_from_year integer, p_to_year integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  from_status text;
BEGIN
  SELECT status INTO from_status
    FROM camp_years
   WHERE year = p_from_year AND org_id = p_org_id;

  IF from_status IS NULL THEN
    RAISE EXCEPTION 'Camp year % does not exist for this organization', p_from_year;
  END IF;
  IF from_status <> 'finalized' THEN
    RAISE EXCEPTION 'Camp year % must be finalized before rollover (current status: %)', p_from_year, from_status;
  END IF;

  -- Idempotent AND atomic: the insert itself resolves a concurrent/repeat
  -- rollover (no TOCTOU between an existence check and the write). If the target
  -- row already existed, nothing was inserted and we return without cloning.
  INSERT INTO camp_years (year, status, started_at, rolled_from_year, org_id)
  VALUES (p_to_year, 'planning', NOW(), p_from_year, p_org_id)
  ON CONFLICT (year, org_id) DO NOTHING;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Vendor catalog/config.
  INSERT INTO vendors (name, contact_name, contact_email, contact_phone, service_type, contract_url, notes, vendor_type, on_playa_address, website, year, org_id)
  SELECT name, contact_name, contact_email, contact_phone, service_type, contract_url, notes, vendor_type, on_playa_address, website, p_to_year, p_org_id
    FROM vendors
   WHERE year = p_from_year AND org_id = p_org_id;

  -- Inventory catalog. Quantities reset; condition/priority carry, while per-year
  -- audit metadata (audited_by) does not. `location_id`/`service_id` reference
  -- org-scoped config rows (not year-scoped), so they carry unchanged.
  INSERT INTO inventory_items (name, description, category, quantity_needed, unit_cost, purchase_url, notes, condition_status, packing_priority, load_last, usage_category, location_id, service_id, year, quantity_on_hand, org_id)
  SELECT name, description, category, quantity_needed, unit_cost, purchase_url, notes, condition_status, packing_priority, load_last, usage_category, location_id, service_id, p_to_year, 0, p_org_id
    FROM inventory_items
   WHERE year = p_from_year AND org_id = p_org_id;

  -- Important dates shift by the same year offset, so a range keeps its span and a
  -- Feb-29 source auto-clamps to Feb-28 in a non-leap target year (Postgres
  -- normalizes `date + interval`). A range that crossed the boundary keeps its
  -- end in the following year.
  INSERT INTO important_dates (title, description, date, end_date, category, is_visible, year, notify_days_before, slug, is_system, org_id)
  SELECT title,
         description,
         (date + make_interval(years => p_to_year - p_from_year))::date,
         CASE
           WHEN end_date IS NULL THEN NULL
           ELSE (end_date + make_interval(years => p_to_year - p_from_year))::date
         END,
         category,
         is_visible,
         p_to_year,
         notify_days_before,
         slug,
         is_system,
         p_org_id
    FROM important_dates
   WHERE year = p_from_year AND org_id = p_org_id;
END;
$$;

COMMENT ON FUNCTION "public"."rollover_year"(uuid, integer, integer) IS
  'Clones a camp''s carry-forward config rows (vendors, inventory, important dates) from one year into the next, scoped to one org (PLA-1295). Idempotent.';

-- ALTER DEFAULT PRIVILEGES (remote_schema) grants EXECUTE on new public functions to anon and
-- authenticated explicitly, so revoking from PUBLIC alone left this SECURITY DEFINER RPC callable
-- through PostgREST for any p_org_id.
REVOKE ALL ON FUNCTION "public"."rollover_year"(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION "public"."rollover_year"(uuid, integer, integer) TO service_role;
