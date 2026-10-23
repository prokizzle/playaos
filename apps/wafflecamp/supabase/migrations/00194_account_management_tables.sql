-- Account merge audit log
CREATE TABLE account_merge_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  primary_profile_id uuid NOT NULL REFERENCES profiles(id),
  merged_profile_email text NOT NULL,
  merged_auth_provider text,
  merged_by uuid NOT NULL REFERENCES profiles(id),
  merged_at timestamptz NOT NULL DEFAULT now(),
  details jsonb DEFAULT '{}'::jsonb
);

-- Dismissed duplicate pairs (so admins can hide false positives)
CREATE TABLE dismissed_duplicates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id_a uuid NOT NULL,
  profile_id_b uuid NOT NULL,
  dismissed_by uuid NOT NULL REFERENCES profiles(id),
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(profile_id_a, profile_id_b)
);
-- No FK on profile_id_a/b — one profile may be deleted after merge

-- RLS: only admins can read/write these tables
ALTER TABLE account_merge_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE dismissed_duplicates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage merge logs"
  ON account_merge_logs FOR ALL
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'));

CREATE POLICY "Admins can manage dismissed duplicates"
  ON dismissed_duplicates FOR ALL
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'));
