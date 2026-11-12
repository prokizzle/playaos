-- squawk-ignore-file disallowed-unique-constraint,adding-foreign-key-constraint,constraint-missing-not-valid,require-concurrent-index-creation
SET lock_timeout = '2s';
SET statement_timeout = '30s';

-- playa-0i3qp.11.106: a member with no application to an event signs its camp year's reusable
-- (event-less) documents through their event participation.
--
-- What goes live on merge: document_signatures.participation_id, a nullable column. A signature
-- takes its event from its parents in order: the document's event, else the application's, else
-- the participation's. A participation signature takes its signer from the participation, and the
-- foreign key ties both the event and the signer to that participation.
--
-- Existing rows and old application code: every existing row has participation_id NULL, so the
-- checks hold trivially, the new unique index starts empty, and no row is rewritten. For a row
-- with no participation the trigger derives the event exactly as before. The migration applies
-- before the app deploys; the deployed app never writes participation_id, so its signing paths
-- are unaffected. The trigger now also fires on UPDATE OF participation_id and user_id. For a
-- row with no participation that runs the same document and application check as before, and no
-- writer rewrites user_id.
--
-- Locks, all bounded by lock_timeout:
-- - ADD CONSTRAINT UNIQUE (event_participations_org_event_id_profile_key, built before the
--   foreign key that references it) takes ACCESS EXCLUSIVE on event_participations for the index
--   build. The prod table is small, so the build is short. lock_timeout 2s bounds the wait for
--   the lock, so a deploy behind member traffic fails fast instead of queueing writers behind it.
-- - ADD FOREIGN KEY takes SHARE ROW EXCLUSIVE on document_signatures and event_participations.
--   The validation scan is trivial: every participation_id is NULL.
-- - ADD CHECK and CREATE UNIQUE INDEX on document_signatures scan a table where the new column
--   is all NULL; the partial index is empty.
-- - CREATE OR REPLACE FUNCTION and DROP/CREATE TRIGGER take brief locks on document_signatures.
--
-- Squawk (ignored for this file; see the first line): the file runs in the migration runner's
-- transaction, so CONCURRENTLY is not available, and NOT VALID plus VALIDATE in the same
-- transaction buys nothing. Both tables are small: document_signatures holds hundreds of rows
-- (around 224 for the largest camp in October 2026) and event_participations is the same order as
-- a camp's members. Every existing row has participation_id NULL, so the foreign key and check
-- validation scans are trivial, and lock_timeout 2s makes a deploy behind traffic fail fast.
--
-- Rollback (a separate, hand-run script; not a migration):
-- 1. Refuse while participation signatures exist. Dropping the column would leave event
--    signatures with no parent, which the old trigger rejects on their next update:
--      DO $$ BEGIN
--        IF EXISTS (SELECT 1 FROM public.document_signatures WHERE participation_id IS NOT NULL) THEN
--          RAISE EXCEPTION 'participation-owned signatures exist; migrate or remove them first';
--        END IF;
--      END $$;
-- 2. DROP TRIGGER document_signatures_sync_event_id ON public.document_signatures;
-- 3. Restore sync_document_signature_event_id() and prevent_signature_parent_event_mismatch()
--    verbatim from 20261030025907_serialize_signature_parent_event_updates.sql.
-- 4. CREATE TRIGGER document_signatures_sync_event_id BEFORE INSERT OR UPDATE OF org_id,
--    event_id, document_id, application_id ON public.document_signatures FOR EACH ROW
--    EXECUTE FUNCTION public.sync_document_signature_event_id();
-- 5. ALTER TABLE public.document_signatures DROP COLUMN participation_id;
--    This drops the foreign key, both checks and the unique index.
-- 6. ALTER TABLE public.event_participations DROP CONSTRAINT event_participations_org_event_id_profile_key;
--
-- RLS: unchanged. document_signatures has one policy, document_signatures_select_org (SELECT,
-- org_id = current_org_id()), and no INSERT or UPDATE policy. Every signature writer uses the
-- privileged client.

ALTER TABLE public.document_signatures ADD COLUMN participation_id uuid;

-- The participation's member, keyed with its event, so a signature's foreign key can pin both.
ALTER TABLE public.event_participations
  ADD CONSTRAINT event_participations_org_event_id_profile_key UNIQUE (org_id, event_id, id, profile_id);

-- The participation must be the signature's own event and its signer's. ON UPDATE NO ACTION
-- refuses moving a signed participation to another event or member, and refuses changing a
-- participation signature's user_id, so neither can drift after the write. CASCADE matches the
-- application parent: a participation is deleted only with its profile today.
ALTER TABLE public.document_signatures
  ADD CONSTRAINT document_signatures_participation_owner_fkey
  FOREIGN KEY (org_id, event_id, participation_id, user_id)
  REFERENCES public.event_participations (org_id, event_id, id, profile_id)
  ON DELETE CASCADE;

-- MATCH SIMPLE skips the key above when any column is NULL, so a participation signature must
-- carry its event and signer (the trigger sets both).
ALTER TABLE public.document_signatures
  ADD CONSTRAINT document_signatures_participation_owner_check
  CHECK (participation_id IS NULL OR (event_id IS NOT NULL AND user_id IS NOT NULL));

-- One owning parent: an application signature or a participation signature.
ALTER TABLE public.document_signatures
  ADD CONSTRAINT document_signatures_single_owner_parent_check
  CHECK (application_id IS NULL OR participation_id IS NULL);

-- One signature per document and participation. Leading with participation_id also serves the
-- cascade lookup from event_participations.
CREATE UNIQUE INDEX document_signatures_participation_doc_uq
  ON public.document_signatures (participation_id, document_id)
  WHERE participation_id IS NOT NULL;

COMMENT ON COLUMN public.document_signatures.participation_id IS
  'Owning event participation for a member with no application to the event; the signature takes its event and signer from it (playa-0i3qp.11.106).';

CREATE OR REPLACE FUNCTION public.sync_document_signature_event_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  document_event_id uuid;
  application_event_id uuid;
  participation_event_id uuid;
  participation_profile_id uuid;
  parent_event_id uuid;
BEGIN
  -- The parent guard's no-op UPDATE writes only event_id to create a new row
  -- version; its event check already ran before that write.
  IF TG_OP = 'UPDATE'
     AND pg_trigger_depth() > 1
     AND NEW.org_id = OLD.org_id
     AND NEW.document_id = OLD.document_id
     AND NEW.application_id IS NOT DISTINCT FROM OLD.application_id
     AND NEW.participation_id IS NOT DISTINCT FROM OLD.participation_id
     AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id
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

  IF NEW.participation_id IS NOT NULL THEN
    SELECT event_id, profile_id INTO participation_event_id, participation_profile_id
    FROM public.event_participations
    WHERE id = NEW.participation_id AND org_id = NEW.org_id
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'signature participation does not exist in this organization'
        USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_participation_owner_fkey';
    END IF;

    -- The signer is the participating member. A caller may leave user_id for the trigger to
    -- fill, never name another member.
    IF NEW.user_id IS NULL THEN
      NEW.user_id := participation_profile_id;
    ELSIF NEW.user_id <> participation_profile_id THEN
      RAISE EXCEPTION 'signature signer must be the participation''s member'
        USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_participation_owner_fkey';
    END IF;
  END IF;

  IF document_event_id IS NOT NULL
     AND coalesce(application_event_id, participation_event_id) IS NOT NULL
     AND document_event_id <> coalesce(application_event_id, participation_event_id) THEN
    RAISE EXCEPTION 'signature document and owner belong to different events'
      USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_parent_events_match_fkey';
  END IF;

  parent_event_id := coalesce(document_event_id, application_event_id, participation_event_id);
  IF NEW.event_id IS NULL THEN
    NEW.event_id := parent_event_id;
  ELSIF parent_event_id IS NULL OR NEW.event_id <> parent_event_id THEN
    RAISE EXCEPTION 'signature event must match its canonical parent event'
      USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_parent_events_match_fkey';
  END IF;

  RETURN NEW;
END;
$$;

-- user_id and participation_id join the column list: the trigger now derives and checks the
-- signer of a participation signature.
DROP TRIGGER document_signatures_sync_event_id ON public.document_signatures;
CREATE TRIGGER document_signatures_sync_event_id
  BEFORE INSERT OR UPDATE OF org_id, event_id, document_id, application_id, participation_id, user_id
  ON public.document_signatures
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_document_signature_event_id();

-- A document's event change re-checks its participation signatures too. An application's event
-- change is unaffected: a signature has one owning parent. A participation's event cannot change
-- while a signature references it (the foreign key above), so event_participations needs no guard.
CREATE OR REPLACE FUNCTION public.prevent_signature_parent_event_mismatch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  signature_record record;
  document_event_id uuid;
  owner_event_id uuid;
BEGIN
  FOR signature_record IN
    SELECT id, document_id, application_id, participation_id, event_id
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
      SELECT event_id INTO owner_event_id
      FROM public.applications
      WHERE org_id = NEW.org_id AND id = signature_record.application_id;
    ELSIF signature_record.participation_id IS NOT NULL THEN
      SELECT event_id INTO owner_event_id
      FROM public.event_participations
      WHERE org_id = NEW.org_id AND id = signature_record.participation_id;
    ELSE
      owner_event_id := NULL;
    END IF;

    IF document_event_id IS NOT NULL
       AND owner_event_id IS NOT NULL
       AND document_event_id <> owner_event_id THEN
      RAISE EXCEPTION 'signature document and owner belong to different events'
        USING ERRCODE = '23503', CONSTRAINT = 'document_signatures_parent_events_match_fkey';
    END IF;

    IF signature_record.event_id IS NOT NULL
       AND signature_record.event_id IS DISTINCT FROM coalesce(document_event_id, owner_event_id) THEN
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
