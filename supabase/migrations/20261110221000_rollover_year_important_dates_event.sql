-- playa-0i3qp.11.19: rollover_year attaches the dates it clones to the target year's event.
--
-- The previous definition (20261007130004) copied a year's important_dates into the next year
-- without event_id, so every rolled-over date was a legacy year-keyed row. Event views find such a
-- row only through legacy_camp_year_details, so a date rolled into a year whose event has no
-- provenance row was on neither the event path nor the annual path (ADR-132).
--
-- The clone now takes the event a year-only request for p_to_year resolves to (resolveYearOnlyEvent
-- / eventInYear: legacy camp-year provenance, or a start date in that year), when exactly one
-- event matches and it is not archived (ADR-132: archived events are read-only). With no event,
-- several, or an archived one, the rows stay event_id NULL as before: an annual year keeps its
-- annual dates, and an ambiguous year never picks an event for the camp.
--
-- No data changes: existing rows are untouched (prod check 2026-11-10: every important_dates row
-- already carries event_id). Only rollovers run after this migration attach the event.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION "public"."rollover_year"(p_org_id uuid, p_from_year integer, p_to_year integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  from_status text;
  to_event_id uuid;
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

  -- The target year's event, by the year-only rule (eventInYear). Only a single, writable match
  -- is used; anything else leaves the clones annual (event_id NULL).
  SELECT CASE WHEN count(*) = 1 AND bool_and(e.status <> 'archived') THEN min(e.id::text)::uuid END
    INTO to_event_id
    FROM events e
   WHERE e.org_id = p_org_id
     AND (e.start_date BETWEEN make_date(p_to_year, 1, 1) AND make_date(p_to_year, 12, 31)
          OR EXISTS (SELECT 1 FROM legacy_camp_year_details l
                      WHERE l.org_id = e.org_id AND l.event_id = e.id AND l.source_year = p_to_year));

  -- Hold the event FOR SHARE to commit, as assertEventWritable does, so an archive cannot commit
  -- between this check and the insert. An event archived meanwhile leaves the clones annual.
  IF to_event_id IS NOT NULL THEN
    PERFORM 1 FROM events WHERE org_id = p_org_id AND id = to_event_id AND status <> 'archived' FOR SHARE;
    IF NOT FOUND THEN
      to_event_id := NULL;
    END IF;
  END IF;

  -- Important dates shift by the same year offset, so a range keeps its span and a
  -- Feb-29 source auto-clamps to Feb-28 in a non-leap target year (Postgres
  -- normalizes `date + interval`). A range that crossed the boundary keeps its
  -- end in the following year.
  INSERT INTO important_dates (title, description, date, end_date, category, is_visible, year, notify_days_before, slug, is_system, event_id, org_id)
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
         to_event_id,
         p_org_id
    FROM important_dates
   WHERE year = p_from_year AND org_id = p_org_id;
END;
$$;

COMMENT ON FUNCTION "public"."rollover_year"(uuid, integer, integer) IS
  'Clones a camp''s carry-forward config rows (vendors, inventory, important dates) from one year into the next, scoped to one org (PLA-1295). Cloned dates join the target year''s single writable event (playa-0i3qp.11.19). Idempotent.';

REVOKE ALL ON FUNCTION "public"."rollover_year"(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION "public"."rollover_year"(uuid, integer, integer) TO service_role;
