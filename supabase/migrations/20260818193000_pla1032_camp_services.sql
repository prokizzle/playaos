-- PLA-1032: camp_services is the configurable-services table the settings page
-- already talks to. It was declared in Drizzle with a nullable org_id and never
-- migrated, so create/list silently failed. This creates the table as a real
-- tenant table (org_id NOT NULL), SELECT-only RLS matching shift_types, and
-- optional same-org FKs from shift_types / inventory_items / tasks.
--
-- UNIQUE (org_id, id) exists so those FKs can be composite (org_id, service_id)
-- — a service_id alone does not prove the service belongs to the same org
-- (PLA-1021). UNIQUE (org_id, slug) is per-tenant, not global (PLA-1024).

SET lock_timeout = '5s';
SET statement_timeout = '2min';

CREATE TABLE public.camp_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  slug text NOT NULL,
  name text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  has_shifts boolean NOT NULL DEFAULT false,
  has_inventory boolean NOT NULL DEFAULT false,
  has_planning boolean NOT NULL DEFAULT false,
  has_tasks boolean NOT NULL DEFAULT false,
  nav_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT camp_services_org_id_slug_key UNIQUE (org_id, slug),
  CONSTRAINT camp_services_org_id_id_key UNIQUE (org_id, id)
);

CREATE INDEX idx_camp_services_org ON public.camp_services (org_id);

ALTER TABLE public.camp_services ENABLE ROW LEVEL SECURITY;

CREATE POLICY camp_services_select_org ON public.camp_services
  FOR SELECT
  TO authenticated
  USING (org_id = current_org_id());

DROP TRIGGER IF EXISTS handle_updated_at ON public.camp_services;
CREATE TRIGGER handle_updated_at
  BEFORE UPDATE ON public.camp_services
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);

-- Default privileges grant ALL to anon + authenticated (remote_schema). Wipe
-- those, then restore SELECT for authenticated only (ADR-076).
REVOKE ALL ON TABLE public.camp_services FROM anon, authenticated;
GRANT SELECT ON TABLE public.camp_services TO authenticated;
GRANT ALL ON TABLE public.camp_services TO service_role;

ALTER TABLE public.shift_types
  ADD COLUMN service_id uuid;

ALTER TABLE public.inventory_items
  ADD COLUMN service_id uuid;

ALTER TABLE public.tasks
  ADD COLUMN service_id uuid;

-- No indexes on service_id here: Squawk requires CREATE INDEX CONCURRENTLY,
-- which cannot run inside Supabase's per-file transaction. The column starts
-- all-NULL; add covering indexes later if pickers need them.

-- NOT VALID: existing rows have service_id NULL (new column), so the scan is
-- empty, but ADD CONSTRAINT still takes ACCESS EXCLUSIVE. NOT VALID takes that
-- lock only briefly; VALIDATE runs in the next file (Supabase wraps each
-- migration in one transaction).
--
-- SET NULL (service_id): a bare ON DELETE SET NULL on a composite FK nulls
-- every referencing column, including NOT NULL org_id, so the delete fails.
-- Postgres 15+ column list nulls only the optional service_id.
ALTER TABLE public.shift_types
  ADD CONSTRAINT shift_types_org_id_service_id_fkey
    FOREIGN KEY (org_id, service_id) REFERENCES public.camp_services (org_id, id)
    ON DELETE SET NULL (service_id)
    NOT VALID;

ALTER TABLE public.inventory_items
  ADD CONSTRAINT inventory_items_org_id_service_id_fkey
    FOREIGN KEY (org_id, service_id) REFERENCES public.camp_services (org_id, id)
    ON DELETE SET NULL (service_id)
    NOT VALID;

ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_org_id_service_id_fkey
    FOREIGN KEY (org_id, service_id) REFERENCES public.camp_services (org_id, id)
    ON DELETE SET NULL (service_id)
    NOT VALID;
