-- ADR-129: store member tier choices by participation and preserve trusted provider attribution.
-- Supabase applies every migration file inside a transaction, so CREATE/DROP INDEX CONCURRENTLY
-- cannot run here. The partial unique indexes are therefore rebuilt transactionally, with lock
-- waits bounded to 2s. This mirrors 20261029224608_canonical_event_shifts_and_meetings.sql and
-- 20261030040000_scope_preparation_records_to_events.sql. New FKs on existing tables are
-- added NOT VALID and validated in 20261102140100_validate_event_dues_scope_fks.sql.
-- squawk-ignore-file require-concurrent-index-creation,require-concurrent-index-deletion
SET lock_timeout = '2s';
SET statement_timeout = '2min';

CREATE TABLE public.event_dues_preferences (
  org_id uuid NOT NULL,
  event_id uuid NOT NULL,
  profile_id uuid NOT NULL,
  fee_tier_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_dues_preferences_pkey PRIMARY KEY (org_id, event_id, profile_id),
  CONSTRAINT event_dues_preferences_participation_same_event_fkey
    FOREIGN KEY (org_id, event_id, profile_id)
    REFERENCES public.event_participations (org_id, event_id, profile_id) ON DELETE CASCADE,
  CONSTRAINT event_dues_preferences_fee_tier_same_event_fkey
    FOREIGN KEY (org_id, event_id, fee_tier_id)
    REFERENCES public.fee_tiers (org_id, event_id, id) ON DELETE RESTRICT
);
CREATE TRIGGER handle_updated_at BEFORE UPDATE ON public.event_dues_preferences
  FOR EACH ROW EXECUTE FUNCTION moddatetime('updated_at');

ALTER TABLE public.event_dues_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_dues_preferences FROM anon, authenticated;
GRANT SELECT ON public.event_dues_preferences TO authenticated;
GRANT ALL ON public.event_dues_preferences TO service_role;
CREATE POLICY event_dues_preferences_select_self_or_admin ON public.event_dues_preferences
  FOR SELECT TO authenticated USING (
    profile_id = ANY(public.current_profile_ids_in_org(org_id))
    OR public.current_is_org_admin(org_id)
  );

ALTER TABLE public.payments ADD COLUMN givebutter_campaign_id text;
CREATE INDEX payments_org_givebutter_campaign_idx
  ON public.payments (org_id, givebutter_campaign_id)
  WHERE givebutter_campaign_id IS NOT NULL;

ALTER TABLE public.add_ons ADD COLUMN event_id uuid;
ALTER TABLE public.add_ons
  ADD CONSTRAINT add_ons_event_same_org_fkey
  FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID;
DROP INDEX public.add_ons_legacy_org_name_year_key;
CREATE UNIQUE INDEX add_ons_legacy_org_name_year_key
  ON public.add_ons (org_id, name, year)
  WHERE event_id IS NULL AND year IS NOT NULL;
DROP INDEX public.add_ons_reusable_org_name_key;
CREATE UNIQUE INDEX add_ons_reusable_org_name_key
  ON public.add_ons (org_id, name)
  WHERE event_id IS NULL AND year IS NULL;
CREATE UNIQUE INDEX add_ons_event_org_name_key
  ON public.add_ons (org_id, event_id, name)
  WHERE event_id IS NOT NULL;

ALTER TABLE public.commitments ADD COLUMN event_id uuid;
ALTER TABLE public.commitments
  ADD CONSTRAINT commitments_event_same_org_fkey
  FOREIGN KEY (org_id, event_id) REFERENCES public.events (org_id, id) NOT VALID;
DROP INDEX public.commitments_legacy_org_name_year_key;
CREATE UNIQUE INDEX commitments_legacy_org_name_year_key
  ON public.commitments (org_id, name, year)
  WHERE event_id IS NULL AND year IS NOT NULL;
DROP INDEX public.commitments_reusable_org_name_key;
CREATE UNIQUE INDEX commitments_reusable_org_name_key
  ON public.commitments (org_id, name)
  WHERE event_id IS NULL AND year IS NULL;
CREATE UNIQUE INDEX commitments_event_org_name_key
  ON public.commitments (org_id, event_id, name)
  WHERE event_id IS NOT NULL;

-- Event-scoped member selections may reference the event's own definition or a reusable
-- organization definition (event_id IS NULL AND year IS NULL). A composite FK cannot express
-- that OR, so a trigger enforces it; the existing (definition_id, org_id) FKs still guarantee
-- the definition exists in the same org. Annual rows (event_id IS NULL) keep the legacy contract.
-- SECURITY DEFINER so the check sees the definition regardless of the caller's RLS visibility.
-- The check locks the definition row FOR SHARE. That conflicts with the row lock a concurrent
-- scope UPDATE takes, so the selection write and the parent-side guard below cannot interleave.
CREATE FUNCTION public.enforce_member_commitment_definition_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.event_id IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.commitments AS c
  WHERE c.id = NEW.commitment_id
    AND c.org_id = NEW.org_id
    AND (c.event_id = NEW.event_id OR (c.event_id IS NULL AND c.year IS NULL))
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member commitment must reference a commitment owned by its event or a reusable organization commitment'
      USING ERRCODE = '23503', CONSTRAINT = 'member_commitments_commitment_same_event_fkey';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enforce_member_commitment_definition_scope() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_member_commitment_definition_scope() TO service_role;
CREATE TRIGGER member_commitments_enforce_definition_scope
  BEFORE INSERT OR UPDATE OF org_id, event_id, commitment_id ON public.member_commitments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_member_commitment_definition_scope();

CREATE FUNCTION public.enforce_member_add_on_definition_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.event_id IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.add_ons AS a
  WHERE a.id = NEW.add_on_id
    AND a.org_id = NEW.org_id
    AND (a.event_id = NEW.event_id OR (a.event_id IS NULL AND a.year IS NULL))
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Member add-on must reference an add-on owned by its event or a reusable organization add-on'
      USING ERRCODE = '23503', CONSTRAINT = 'member_add_ons_add_on_same_event_fkey';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enforce_member_add_on_definition_scope() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_member_add_on_definition_scope() TO service_role;
CREATE TRIGGER member_add_ons_enforce_definition_scope
  BEFORE INSERT OR UPDATE OF org_id, event_id, add_on_id ON public.member_add_ons
  FOR EACH ROW EXECUTE FUNCTION public.enforce_member_add_on_definition_scope();

-- A definition's scope (event_id, year) is immutable while member selections reference it.
-- Otherwise re-scoping a reusable definition would strand existing event selections on a
-- definition they may no longer use, and it would vanish from member reads. Admin edits never
-- change scope; a re-scope needs a new definition.
CREATE FUNCTION public.enforce_commitment_scope_while_referenced()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.event_id IS NOT DISTINCT FROM OLD.event_id AND NEW.year IS NOT DISTINCT FROM OLD.year THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.member_commitments AS mc WHERE mc.commitment_id = OLD.id) THEN
    RAISE EXCEPTION 'Commitment event or year cannot change while member selections reference it'
      USING ERRCODE = '23503', CONSTRAINT = 'member_commitments_commitment_same_event_fkey';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enforce_commitment_scope_while_referenced() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_commitment_scope_while_referenced() TO service_role;
CREATE TRIGGER commitments_enforce_scope_while_referenced
  BEFORE UPDATE OF event_id, year ON public.commitments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_commitment_scope_while_referenced();

CREATE FUNCTION public.enforce_add_on_scope_while_referenced()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.event_id IS NOT DISTINCT FROM OLD.event_id AND NEW.year IS NOT DISTINCT FROM OLD.year THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.member_add_ons AS ma WHERE ma.add_on_id = OLD.id) THEN
    RAISE EXCEPTION 'Add-on event or year cannot change while member selections reference it'
      USING ERRCODE = '23503', CONSTRAINT = 'member_add_ons_add_on_same_event_fkey';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enforce_add_on_scope_while_referenced() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_add_on_scope_while_referenced() TO service_role;
CREATE TRIGGER add_ons_enforce_scope_while_referenced
  BEFORE UPDATE OF event_id, year ON public.add_ons
  FOR EACH ROW EXECUTE FUNCTION public.enforce_add_on_scope_while_referenced();

ALTER TABLE public.dues_payments
  DROP CONSTRAINT IF EXISTS dues_payments_event_or_legacy_year_check;

COMMENT ON TABLE public.event_dues_preferences IS
  'One selected event fee tier per participating profile; annual tier selection remains on profiles.';
COMMENT ON COLUMN public.payments.givebutter_campaign_id IS
  'Campaign identity from the verified Givebutter transaction; used with configured item mappings for event attribution.';
COMMENT ON COLUMN public.add_ons.event_id IS
  'Event owning this add-on; null identifies an annual or reusable organization add-on.';
