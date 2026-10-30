-- Expand the first group of annual operational records onto canonical events.
-- `year` remains historical/reporting metadata until backfill and consumer cutover.
-- Supabase applies each migration transactionally, so index builds here cannot use CONCURRENTLY.
-- The required composite UNIQUE targets for tenant-safe FKs cannot be NOT VALID or built concurrently.
-- squawk-ignore-file require-concurrent-index-creation,constraint-missing-not-valid,disallowed-unique-constraint
SET lock_timeout = '2s';
SET statement_timeout = '30s';

ALTER TABLE public.applications ADD COLUMN event_id uuid;
ALTER TABLE public.public_application_submission_receipts ADD COLUMN event_id uuid;
ALTER TABLE public.documents ADD COLUMN event_id uuid;
ALTER TABLE public.document_signatures ADD COLUMN event_id uuid;
ALTER TABLE public.admin_teams ADD COLUMN event_id uuid;
ALTER TABLE public.important_dates ADD COLUMN event_id uuid;
ALTER TABLE public.email_broadcasts ADD COLUMN event_id uuid;

-- Preserve one legacy application per profile/year while allowing one per event.
ALTER TABLE public.applications DROP CONSTRAINT applications_user_id_year_key;
CREATE UNIQUE INDEX applications_user_year_legacy_key
  ON public.applications (year, user_id) WHERE event_id IS NULL;
CREATE UNIQUE INDEX applications_org_event_user_key
  ON public.applications (org_id, event_id, user_id) WHERE event_id IS NOT NULL;

-- Composite targets support tenant/event-safe child references.
ALTER TABLE public.applications
  ADD CONSTRAINT applications_org_id_id_key UNIQUE (org_id, id),
  ADD CONSTRAINT applications_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT applications_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) NOT VALID;
ALTER TABLE public.documents
  ADD CONSTRAINT documents_org_id_id_key UNIQUE (org_id, id),
  ADD CONSTRAINT documents_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT documents_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) NOT VALID;
ALTER TABLE public.admin_teams
  ADD CONSTRAINT admin_teams_org_id_id_key UNIQUE (org_id, id),
  ADD CONSTRAINT admin_teams_org_event_id_key UNIQUE (org_id, event_id, id),
  ADD CONSTRAINT admin_teams_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) NOT VALID;
ALTER TABLE public.important_dates
  ADD CONSTRAINT important_dates_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) NOT VALID;
ALTER TABLE public.email_broadcasts
  ADD CONSTRAINT email_broadcasts_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) NOT VALID;
ALTER TABLE public.public_application_submission_receipts
  ADD CONSTRAINT public_application_submission_receipts_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) NOT VALID,
  ADD CONSTRAINT public_app_submission_application_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT public_application_submission_receipts_application_event_fkey
    FOREIGN KEY (org_id, event_id, application_id)
    REFERENCES public.applications(org_id, event_id, id) ON DELETE CASCADE NOT VALID;

-- Event-owned children inherit event identity from their parent. The composite
-- references prevent a child from crossing organization or event boundaries.
ALTER TABLE public.application_audit_logs
  ADD CONSTRAINT application_audit_logs_application_same_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.application_notes
  ADD CONSTRAINT application_notes_application_same_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.application_scores
  ADD CONSTRAINT application_scores_application_same_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.application_messages
  ADD CONSTRAINT application_messages_application_same_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.application_workflow_deliveries
  ADD CONSTRAINT application_workflow_deliveries_application_same_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.interview_booking_tokens
  ADD CONSTRAINT interview_booking_tokens_application_same_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.interview_bookings
  ADD CONSTRAINT interview_bookings_application_same_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.document_reminders
  ADD CONSTRAINT document_reminders_document_same_org_fkey
    FOREIGN KEY (org_id, document_id) REFERENCES public.documents(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.admin_team_members
  ADD CONSTRAINT admin_team_members_team_same_org_fkey
    FOREIGN KEY (org_id, team_id) REFERENCES public.admin_teams(org_id, id) ON DELETE CASCADE NOT VALID;
ALTER TABLE public.document_signatures
  ADD CONSTRAINT document_signatures_document_same_org_fkey
    FOREIGN KEY (org_id, document_id) REFERENCES public.documents(org_id, id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT document_signatures_application_same_org_fkey
    FOREIGN KEY (org_id, application_id) REFERENCES public.applications(org_id, id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT document_signatures_document_same_event_fkey
    FOREIGN KEY (org_id, event_id, document_id) REFERENCES public.documents(org_id, event_id, id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT document_signatures_application_same_event_fkey
    FOREIGN KEY (org_id, event_id, application_id) REFERENCES public.applications(org_id, event_id, id) ON DELETE CASCADE NOT VALID;

CREATE INDEX important_dates_org_event_idx
  ON public.important_dates (org_id, event_id) WHERE event_id IS NOT NULL;
CREATE INDEX email_broadcasts_org_event_idx
  ON public.email_broadcasts (org_id, event_id) WHERE event_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.sync_document_signature_event_id()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  document_event_id uuid;
  application_event_id uuid;
  parent_event_id uuid;
BEGIN
  SELECT event_id INTO document_event_id
  FROM public.documents
  WHERE id = NEW.document_id AND org_id = NEW.org_id;

  IF NEW.application_id IS NOT NULL THEN
    SELECT event_id INTO application_event_id
    FROM public.applications
    WHERE id = NEW.application_id AND org_id = NEW.org_id;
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

CREATE TRIGGER document_signatures_sync_event_id
  BEFORE INSERT OR UPDATE OF org_id, event_id, document_id, application_id
  ON public.document_signatures
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_signature_event_id();

COMMENT ON COLUMN public.applications.event_id IS 'Canonical event identity; NULL only for legacy rows pending provenance backfill.';
COMMENT ON COLUMN public.public_application_submission_receipts.event_id IS 'Canonical replay target; NULL only for legacy receipts pending provenance backfill.';
COMMENT ON COLUMN public.documents.event_id IS 'Canonical event identity; NULL only for legacy reusable/global documents or rows pending classification.';
COMMENT ON COLUMN public.admin_teams.event_id IS 'Canonical event identity for this annual team instance; NULL only for legacy rows pending backfill.';
COMMENT ON COLUMN public.important_dates.event_id IS 'Canonical event identity when the date belongs to an event; NULL for legacy or organization-wide dates.';
COMMENT ON COLUMN public.email_broadcasts.event_id IS 'Canonical event identity for event-specific broadcasts; NULL for organization-wide broadcasts or legacy rows.';
