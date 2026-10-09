-- Global deletion crosses Auth, Storage and DB connections. Keep the smallest durable
-- marker so a verified Auth session can retry while ordinary resource writes are denied.
SET lock_timeout = '5s';
SET statement_timeout = '60s';
CREATE TABLE public.account_deletions (
  supabase_user_id uuid PRIMARY KEY,
  profile_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'auth_pending', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
ALTER TABLE public.account_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletions FROM anon, authenticated;
GRANT ALL ON public.account_deletions TO service_role;

CREATE FUNCTION public.guard_deleting_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  account_id uuid;
  retained_account_id uuid;
  old_id uuid;
  new_id uuid;
  old_row jsonb;
  new_row jsonb;
BEGIN
  old_row := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  new_row := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
  old_id := (old_row ->> TG_ARGV[0])::uuid;
  new_id := (new_row ->> TG_ARGV[0])::uuid;
  -- Auth FK detach must not make retained tombstones or their subject resources claimable.
  SELECT d.supabase_user_id INTO retained_account_id FROM public.account_deletions d
    WHERE (TG_TABLE_NAME = 'profiles' AND d.profile_ids && ARRAY[
      (old_row ->> 'id')::uuid, (new_row ->> 'id')::uuid])
      OR (TG_ARGV[1] = 'profile' AND d.profile_ids && ARRAY[old_id, new_id])
    LIMIT 1;
  IF TG_ARGV[1] = 'profile' THEN
    SELECT supabase_user_id INTO account_id FROM public.profiles WHERE id = coalesce(new_id, old_id);
  ELSE
    account_id := coalesce(new_id, old_id);
  END IF;
  -- Checking OLD separately prevents moving a pending person's data to another owner.
  IF TG_ARGV[1] = 'profile' AND old_id IS DISTINCT FROM new_id AND old_id IS NOT NULL THEN
    SELECT supabase_user_id INTO old_id FROM public.profiles WHERE id = old_id;
  ELSIF TG_ARGV[1] <> 'profile' THEN
    old_id := (old_row ->> TG_ARGV[0])::uuid;
  ELSE
    old_id := account_id;
  END IF;
  IF retained_account_id IS NOT NULL
    OR EXISTS (SELECT 1 FROM public.account_deletions WHERE supabase_user_id IN (account_id, old_id)) THEN
    IF current_setting('playaos.deleting_account', true) IN (account_id::text, old_id::text, retained_account_id::text) THEN
      IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
    END IF;
    -- GoTrue's separate connection must be able to execute actual FK actions.
    IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    IF TG_TABLE_NAME = 'profiles' AND TG_OP = 'UPDATE' AND pg_trigger_depth() > 1 AND new_id IS NULL
      AND (old_row - 'supabase_user_id' - 'updated_at' - 'name') = (new_row - 'supabase_user_id' - 'updated_at' - 'name') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Account deletion is pending; resource changes are disabled' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
REVOKE ALL ON FUNCTION public.guard_deleting_account() FROM PUBLIC;

-- Derive account-subject columns from ACTUAL foreign keys, not legacy cascade assumptions.
-- Creator/reviewer attribution is intentionally excluded so another member's resources remain editable.
DO $$
DECLARE r record; trigger_name text;
BEGIN
  FOR r IN
    SELECT DISTINCT c.relname AS table_name, a.attname AS column_name,
      CASE WHEN parent.relname = 'profiles' THEN 'profile' ELSE 'account' END AS identity_kind
    FROM pg_constraint fk
    JOIN pg_class c ON c.oid = fk.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_class parent ON parent.oid = fk.confrelid
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = fk.conkey[1]
    WHERE fk.contype = 'f' AND n.nspname = 'public' AND array_length(fk.conkey, 1) = 1
      AND parent.relname IN ('profiles', 'global_accounts', 'users')
      AND a.attname IN ('supabase_user_id', 'user_id', 'profile_id', 'member_id', 'submitter_id',
        'from_user_id', 'owner_supabase_user_id', 'id')
    UNION SELECT 'global_accounts', 'id', 'account'
    UNION SELECT 'platform_staff', 'supabase_user_id', 'account'
    UNION SELECT unnest(ARRAY['device_tokens', 'push_settings', 'push_queue', 'push_logs', 'admin_google_tokens']), 'user_id', 'profile'
  LOOP
    trigger_name := 'guard_account_deletion_' || r.column_name;
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_deleting_account(%L, %L)',
      trigger_name, r.table_name, r.column_name, r.identity_kind);
  END LOOP;
END $$;

-- Outstanding signed upload URLs must not repopulate deleted personal folders.
CREATE FUNCTION public.guard_deleting_account_storage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  -- Deletion relinquishes human ownership of retained signed blobs without changing content.
  IF TG_OP = 'UPDATE' AND NEW.bucket_id IN ('signed-pdfs', 'signature-images')
    AND NEW.owner IS NULL AND NEW.owner_id IS NULL
    AND (to_jsonb(OLD) - 'owner' - 'owner_id' - 'updated_at' - 'path_tokens') = (to_jsonb(NEW) - 'owner' - 'owner_id' - 'updated_at' - 'path_tokens') THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.account_deletions d WHERE
      d.supabase_user_id::text = NEW.owner_id OR d.supabase_user_id = NEW.owner
      OR (split_part(NEW.name, '/', 1) = 'marketplace' AND split_part(NEW.name, '/', 2) = d.supabase_user_id::text)
      OR (NEW.bucket_id = 'photos' AND EXISTS (SELECT 1 FROM public.profiles p
        WHERE p.id = ANY(d.profile_ids) AND
          (split_part(NEW.name, '/', 1) = p.id::text
            OR (split_part(NEW.name, '/', 1) = p.org_id::text AND split_part(NEW.name, '/', 2) = 'migration'
              AND split_part(NEW.name, '/', 3) = 'profiles' AND split_part(NEW.name, '/', 4) = p.id::text)
            OR NEW.name IN
            (p.id::text || '.jpg', p.id::text || '.jpeg', p.id::text || '.png', p.id::text || '.webp'))))
      OR (NEW.bucket_id IN ('signed-pdfs', 'signature-images') AND EXISTS (SELECT 1 FROM public.profiles p
        WHERE p.id = ANY(d.profile_ids) AND (
          (split_part(NEW.name, '/', 1) = p.org_id::text AND split_part(NEW.name, '/', 2) = 'signatures'
            AND split_part(NEW.name, '/', 3) = p.id::text)
          OR EXISTS (SELECT 1 FROM public.document_signatures ds WHERE ds.org_id = p.org_id
            AND (ds.user_id = p.id OR ds.application_id IN (SELECT a.id FROM public.applications a WHERE a.user_id = p.id AND a.org_id = p.org_id))
            AND (NEW.name = ds.signed_pdf_path OR NEW.name = ds.signature_image_path
              OR NEW.name = ds.org_id::text || '/' || ds.document_id::text || '/' || ds.id::text || '.pdf')))))) THEN
    RAISE EXCEPTION 'Account deletion is pending; uploads are disabled' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_deleting_account_storage() FROM PUBLIC;
CREATE TRIGGER guard_account_deletion_storage BEFORE INSERT OR UPDATE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.guard_deleting_account_storage();

-- An administrator leaving during cleanup cannot strand a deleting member's camp.
CREATE FUNCTION public.guard_deletion_last_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.role NOT IN ('admin', 'super_admin') OR OLD.status NOT IN ('approved', 'active') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.role IN ('admin', 'super_admin') AND NEW.status IN ('approved', 'active')
    AND NEW.org_id = OLD.org_id AND NEW.supabase_user_id IS NOT DISTINCT FROM OLD.supabase_user_id THEN RETURN NEW; END IF;
  IF current_setting('playaos.deleting_account', true) = OLD.supabase_user_id::text THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  -- Different profile rows must serialize before reading the eligible-admin snapshot.
  PERFORM pg_advisory_xact_lock(hashtextextended('account-deletion-admin:' || OLD.org_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.profiles p JOIN public.account_deletions d ON d.supabase_user_id = p.supabase_user_id
      WHERE p.org_id = OLD.org_id)
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.org_id = OLD.org_id AND p.id <> OLD.id
      AND p.supabase_user_id IS NOT NULL AND p.role IN ('admin', 'super_admin') AND p.status IN ('approved', 'active')
      AND NOT EXISTS (SELECT 1 FROM public.account_deletions d WHERE d.supabase_user_id = p.supabase_user_id)) THEN
    RAISE EXCEPTION 'Account deletion is pending; retain another active administrator' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
REVOKE ALL ON FUNCTION public.guard_deletion_last_admin() FROM PUBLIC;
CREATE TRIGGER guard_deletion_last_admin BEFORE UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_deletion_last_admin();

-- A newly queued ZIP must not capture a pending account after storage enumeration.
CREATE FUNCTION public.guard_deleting_account_photo_export() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.account_deletions d WHERE d.profile_ids && NEW.profile_ids
    AND current_setting('playaos.deleting_account', true) IS DISTINCT FROM d.supabase_user_id::text) THEN
    RAISE EXCEPTION 'Account deletion is pending; photo export is disabled' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_deleting_account_photo_export() FROM PUBLIC;
CREATE TRIGGER guard_deleting_account_photo_export BEFORE INSERT OR UPDATE ON public.member_photo_export_jobs
  FOR EACH ROW EXECUTE FUNCTION public.guard_deleting_account_photo_export();

-- Auth and completion commit together even if its HTTP response or caller is lost.
-- Updating every matching marker also locks a pending row against cleanup-stage publication.
CREATE FUNCTION public.finalize_deleting_account_auth() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.account_deletions SET
    status = CASE WHEN status = 'auth_pending' THEN 'completed' ELSE status END,
    completed_at = CASE WHEN status = 'auth_pending' THEN now() ELSE completed_at END
    WHERE supabase_user_id = OLD.id;
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION public.finalize_deleting_account_auth() FROM PUBLIC;
CREATE TRIGGER finalize_deleting_account_auth AFTER DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.finalize_deleting_account_auth();
