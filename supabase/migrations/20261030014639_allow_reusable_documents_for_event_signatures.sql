-- Signatures can reference a reusable (NULL-event) document alongside an
-- event-scoped application, or the inverse. Organization-safe foreign keys
-- remain authoritative; this trigger rejects only conflicting canonical events.
SET lock_timeout = '2s';
SET statement_timeout = '30s';

ALTER TABLE public.document_signatures
  DROP CONSTRAINT document_signatures_document_same_event_fkey,
  DROP CONSTRAINT document_signatures_application_same_event_fkey;

CREATE OR REPLACE FUNCTION public.prevent_signature_parent_event_mismatch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  signature_record record;
  document_event_id uuid;
  application_event_id uuid;
BEGIN
  FOR signature_record IN
    SELECT id, document_id, application_id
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

    UPDATE public.document_signatures
    SET event_id = coalesce(document_event_id, application_event_id)
    WHERE id = signature_record.id
      AND event_id IS DISTINCT FROM coalesce(document_event_id, application_event_id);
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER documents_prevent_signature_event_mismatch
  AFTER UPDATE OF event_id ON public.documents
  FOR EACH ROW
  WHEN (OLD.event_id IS DISTINCT FROM NEW.event_id)
  EXECUTE FUNCTION public.prevent_signature_parent_event_mismatch();

CREATE TRIGGER applications_prevent_signature_event_mismatch
  AFTER UPDATE OF event_id ON public.applications
  FOR EACH ROW
  WHEN (OLD.event_id IS DISTINCT FROM NEW.event_id)
  EXECUTE FUNCTION public.prevent_signature_parent_event_mismatch();
