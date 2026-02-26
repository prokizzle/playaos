-- WAFW-102 follow-up: allow all authenticated members to read camp year rows.
-- The old profiles.is_attending_this_year was readable by all members in the directory.
-- This policy restores equivalent access so directory filtering works.

DROP POLICY IF EXISTS "Members can view own camp years" ON member_camp_years;

CREATE POLICY "Members can view all camp years"
  ON member_camp_years FOR SELECT TO authenticated
  USING (true);
