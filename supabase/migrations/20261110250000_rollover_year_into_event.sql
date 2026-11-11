-- playa-0i3qp.11.5.6: rollover_year_into_event takes the target year's event from the caller.
--
-- Live on merge: adds rollover_year_into_event; rollover_year delegates to it.
--
-- rollover_year picks the target year's event by start date or provenance. The camp-year
-- lifecycle (portal-data settings/camp-year-lifecycle.ts) selects that event itself and can refuse
-- one, for example an event dated in the year but with provenance for another year. Under the
-- 3-arg function the rollover then reported the link blocked while the cloned important dates
-- joined the event it had rejected. The lifecycle now calls rollover_year_into_event with its
-- selected target, or NULL to leave the clones annual.
--
-- rollover_year keeps its signature, grants and behaviour: it runs the same year-only selection
-- and passes the result in. App code deployed before this change keeps calling it. No 4th DEFAULT
-- parameter: both overloads would coexist and a 3-arg call would be ambiguous, and a default
-- cannot tell "select for me" from an explicit NULL.
--
-- Both take the org row lock first (20261110240000). The order after it is unchanged: camp_years,
-- the clones, the target event FOR SHARE, then the date inserts
-- (context/knowledge/patterns/event-row-lock-order.md). No data changes.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION "public"."rollover_year_into_event"(p_org_id uuid, p_from_year integer, p_to_year integer, p_event_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  from_status text;
  to_event_id uuid;
BEGIN
  -- Year ownership is decided under the org row (playa-0i3qp.11.81), taken before anything else.
  PERFORM 1 FROM organizations WHERE id = p_org_id FOR NO KEY UPDATE;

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

  -- The caller chose the target year's event (the lifecycle's selection, or rollover_year's
  -- year-only rule). NULL leaves the clones annual (event_id NULL).
  to_event_id := p_event_id;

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

COMMENT ON FUNCTION "public"."rollover_year_into_event"(uuid, integer, integer, uuid) IS
  'Clones a camp''s carry-forward config rows (vendors, inventory, important dates) from one year into the next, scoped to one org. Cloned dates join p_event_id when it is an unarchived event of the org, else stay annual (playa-0i3qp.11.5.6). Takes the org row lock first. Idempotent.';

REVOKE ALL ON FUNCTION "public"."rollover_year_into_event"(uuid, integer, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION "public"."rollover_year_into_event"(uuid, integer, integer, uuid) TO service_role;

CREATE OR REPLACE FUNCTION "public"."rollover_year"(p_org_id uuid, p_from_year integer, p_to_year integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  to_event_id uuid;
BEGIN
  -- Year ownership is decided under the org row (playa-0i3qp.11.81), taken before anything else.
  PERFORM 1 FROM organizations WHERE id = p_org_id FOR NO KEY UPDATE;

  -- The target year's event, by the year-only rule (eventInYear). Only a single, writable match
  -- is used; anything else leaves the clones annual (event_id NULL). rollover_year_into_event
  -- re-checks it FOR SHARE after the clones, as before.
  SELECT CASE WHEN count(*) = 1 AND bool_and(e.status <> 'archived') THEN min(e.id::text)::uuid END
    INTO to_event_id
    FROM events e
   WHERE e.org_id = p_org_id
     AND (e.start_date BETWEEN make_date(p_to_year, 1, 1) AND make_date(p_to_year, 12, 31)
          OR EXISTS (SELECT 1 FROM legacy_camp_year_details l
                      WHERE l.org_id = e.org_id AND l.event_id = e.id AND l.source_year = p_to_year));

  PERFORM public.rollover_year_into_event(p_org_id, p_from_year, p_to_year, to_event_id);
END;
$$;

COMMENT ON FUNCTION "public"."rollover_year"(uuid, integer, integer) IS
  'Clones a camp''s carry-forward config rows (vendors, inventory, important dates) from one year into the next, scoped to one org (PLA-1295). Cloned dates join the target year''s single writable event (playa-0i3qp.11.19), decided under the org row lock (playa-0i3qp.11.81), through rollover_year_into_event (playa-0i3qp.11.5.6). Idempotent.';

REVOKE ALL ON FUNCTION "public"."rollover_year"(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION "public"."rollover_year"(uuid, integer, integer) TO service_role;
