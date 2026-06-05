-- PLA-698: admin annotations for applications — notes, tags, per-admin scores.

ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS public.application_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id),
  author_id uuid NOT NULL,
  author_name text,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_application_notes_app_org
  ON public.application_notes (application_id, org_id);

CREATE TABLE IF NOT EXISTS public.application_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id),
  admin_id uuid NOT NULL,
  admin_name text,
  value smallint NOT NULL CHECK (value BETWEEN 1 AND 5),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_scores_app_admin_key UNIQUE (application_id, admin_id)
);
CREATE INDEX IF NOT EXISTS idx_application_scores_app_org
  ON public.application_scores (application_id, org_id);

ALTER TABLE public.application_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_scores ENABLE ROW LEVEL SECURITY;

CREATE POLICY application_notes_select_org ON public.application_notes
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
CREATE POLICY application_scores_select_org ON public.application_scores
  FOR SELECT TO authenticated USING (org_id = public.current_org_id());
