ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS birthday DATE;

UPDATE applications a
SET birthday = p.birthday
FROM profiles p
WHERE a.user_id = p.id
  AND a.birthday IS NULL
  AND p.birthday IS NOT NULL;

COMMENT ON COLUMN applications.birthday IS 'Applicant birthday captured at application time.';
