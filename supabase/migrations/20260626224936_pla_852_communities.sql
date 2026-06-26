-- PLA-852: communities — a regional / theme grouping above organizations, the
-- browse axis for the public camp directory. Public reference data.

set lock_timeout = '2s';
set statement_timeout = '20s';

CREATE TABLE public.communities (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  slug        text NOT NULL,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT communities_slug_key UNIQUE (slug)
);

ALTER TABLE public.communities ENABLE ROW LEVEL SECURITY;

-- Public reference data: any authenticated user may read. The anonymous public
-- directory endpoint reads via the privileged (RLS-bypassing) client.
CREATE POLICY communities_select ON public.communities
  FOR SELECT
  TO authenticated
  USING (true);

-- Auto-maintain updated_at via the moddatetime extension (matches every table).
DROP TRIGGER IF EXISTS handle_updated_at ON public.communities;
CREATE TRIGGER handle_updated_at
  BEFORE UPDATE ON public.communities
  FOR EACH ROW EXECUTE FUNCTION moddatetime(updated_at);
