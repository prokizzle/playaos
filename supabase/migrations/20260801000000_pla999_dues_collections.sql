-- PLA-999: create the phantom `dues_collections` table.
--
-- Declared in Drizzle (`packages/db/src/schema/schema.ts`) and written by
-- `createDuesCollection()` / `createIntentsForCollection()` in portal-data, but never
-- shipped as a Supabase migration. The legacy sketch lived in
-- `migrations/022-crowded-schema.sql` (outside `supabase/migrations/`) and never ran.
-- `payments.dues_collection_id` already exists (20260614172605) with no FK target.
--
-- Shape matches the Drizzle definition + the CrowdEd design spec. RLS mirrors
-- `payments` (org membership via current_org_id + profile exists). Writes from the
-- portal go through dbAdmin (RLS bypass); policies defend publishable-key access.

-- Bound how long this migration can block. Without these, a lock wait behind a
-- long-running transaction would queue every writer on the affected tables.
SET lock_timeout = '5s';
SET statement_timeout = '30s';

CREATE TABLE public.dues_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  title text NOT NULL,
  camp_year integer NOT NULL,
  crowded_collection_id text,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz DEFAULT now(),
  CONSTRAINT dues_collections_org_id_organizations_id_fk
    FOREIGN KEY (org_id) REFERENCES public.organizations (id),
  CONSTRAINT dues_collections_crowded_collection_id_key UNIQUE (crowded_collection_id),
  CONSTRAINT dues_collections_status_check
    CHECK (status = ANY (ARRAY['draft'::text, 'active'::text, 'closed'::text]))
);

CREATE INDEX idx_dues_collections_org ON public.dues_collections USING btree (org_id);

ALTER TABLE public.dues_collections ENABLE ROW LEVEL SECURITY;

CREATE POLICY dues_collections_select ON public.dues_collections
  FOR SELECT TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_collections.org_id
    )
  );

CREATE POLICY dues_collections_insert ON public.dues_collections
  FOR INSERT TO authenticated
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_collections.org_id
    )
  );

CREATE POLICY dues_collections_update ON public.dues_collections
  FOR UPDATE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_collections.org_id
    )
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_collections.org_id
    )
  );

CREATE POLICY dues_collections_delete ON public.dues_collections
  FOR DELETE TO authenticated
  USING (
    org_id = public.current_org_id()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.supabase_user_id = public.current_supabase_user_id()
        AND p.org_id = dues_collections.org_id
    )
  );

-- Column exists since 20260614172605 with no target. Safe: every existing value is NULL.
--
-- Added NOT VALID then validated separately: a plain ADD CONSTRAINT takes an
-- ACCESS EXCLUSIVE lock on `payments` for the whole verification scan, blocking
-- reads and writes. NOT VALID takes that lock only briefly, and VALIDATE
-- CONSTRAINT then scans under SHARE UPDATE EXCLUSIVE, which readers and writers
-- can work alongside. The scan is trivial here (every value is NULL), but the
-- lock class is what matters on a live table.
ALTER TABLE public.payments
  ADD CONSTRAINT payments_dues_collection_id_fkey
  FOREIGN KEY (dues_collection_id) REFERENCES public.dues_collections (id)
  NOT VALID;

-- VALIDATE runs in the NEXT migration, deliberately. Supabase wraps each
-- migration in a transaction, so validating here would hold the locks for this
-- whole transaction and negate the split. NOT VALID already enforces the FK for
-- every new and updated row — validation only settles the pre-existing ones,
-- all of which are NULL.
