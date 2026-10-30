-- Serialize event-aware signature writes with parent event changes, including
-- calls made under authenticated RLS where signature rows are not visible.
SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.sync_document_signature_event_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  document_event_id uuid;
  application_event_id uuid;
  parent_event_id uuid;
BEGIN
  SELECT event_id INTO document_event_id
  FROM public.documents
  WHERE id = NEW.document_id AND org_id = NEW.org_id
  FOR SHARE;

  IF NEW.application_id IS NOT NULL THEN
    SELECT event_id INTO application_event_id
    FROM public.applications
    WHERE id = NEW.application_id AND org_id = NEW.org_id
    FOR SHARE;
  END IF;

  IF document_event_id IS NOT NULL
     AND application_event_id IS NOT NULL
     AND document_event_id <> application_event_id THEN
    RAISE EXCEPTION 'signature document and application belong to different events'
      USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_parent_events_match_fkey';
  END IF;

  parent_event_id := coalesce(document_event_id, application_event_id);
  IF NEW.event_id IS NULL THEN
    NEW.event_id := parent_event_id;
  ELSIF parent_event_id IS NULL OR NEW.event_id <> parent_event_id THEN
    RAISE EXCEPTION 'signature event must match its canonical parent event'
      USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_parent_events_match_fkey';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_signature_parent_event_mismatch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  signature_record record;
  document_event_id uuid;
  application_event_id uuid;
BEGIN
  FOR signature_record IN
    SELECT id, document_id, application_id, event_id
    FROM public.document_signatures
    WHERE org_id = NEW.org_id
      AND CASE TG_TABLE_NAME
        WHEN 'documents' THEN document_id = NEW.id
        ELSE application_id = NEW.id
      END
    FOR UPDATE
  LOOP
    SELECT event_id INTO document_event_id
    FROM public.documents
    WHERE org_id = NEW.org_id AND id = signature_record.document_id;

    IF signature_record.application_id IS NOT NULL THEN
      SELECT event_id INTO application_event_id
      FROM public.applications
      WHERE org_id = NEW.org_id AND id = signature_record.application_id;
    ELSE
      application_event_id := NULL;
    END IF;

    IF document_event_id IS NOT NULL
       AND application_event_id IS NOT NULL
       AND document_event_id <> application_event_id THEN
      RAISE EXCEPTION 'signature document and application belong to different events'
        USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_parent_events_match_fkey';
    END IF;

    IF signature_record.event_id IS NOT NULL
       AND signature_record.event_id IS DISTINCT FROM coalesce(document_event_id, application_event_id) THEN
      RAISE EXCEPTION 'signature event must match its canonical parent event'
        USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_parent_events_match_fkey';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_document_signature_event_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.prevent_signature_parent_event_mismatch() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_document_signature_event_id() FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_signature_parent_event_mismatch() FROM anon, authenticated;
