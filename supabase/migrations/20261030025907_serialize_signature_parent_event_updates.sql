-- A no-op signature-row update is the serialization point for concurrent parent
-- event changes under REPEATABLE READ. It guarantees one updater gets a new row
-- version, causing a concurrent transaction with an older snapshot to abort.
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
  -- The parent guard's no-op UPDATE writes only event_id to create a new row
  -- version; its event check already ran before that write.
  IF TG_OP = 'UPDATE'
     AND pg_trigger_depth() > 1
     AND NEW.org_id = OLD.org_id
     AND NEW.document_id = OLD.document_id
     AND NEW.application_id IS NOT DISTINCT FROM OLD.application_id
     AND NEW.event_id IS NOT DISTINCT FROM OLD.event_id THEN
    RETURN NEW;
  END IF;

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

    -- Force a row-version conflict if another transaction already validated
    -- this signature against an older REPEATABLE READ snapshot.
    UPDATE public.document_signatures
    SET event_id = signature_record.event_id
    WHERE id = signature_record.id;
  END LOOP;

  RETURN NEW;
END;
$$;
