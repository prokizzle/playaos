-- PLA-999 follow-up: validate the FK added NOT VALID in 20260801000000.
--
-- Separate migration on purpose. Supabase runs each migration inside a
-- transaction, so doing ADD CONSTRAINT ... NOT VALID and VALIDATE CONSTRAINT in
-- one file would hold both locks for the whole transaction — exactly what the
-- NOT VALID split exists to avoid.
--
-- VALIDATE takes SHARE UPDATE EXCLUSIVE, which readers and writers can work
-- alongside. The scan itself is trivial: every existing payments.dues_collection_id
-- is NULL, since the column has had no FK target since 20260614172605.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- Fail with a diagnosable message instead of a bare FK violation. Any non-NULL
-- dues_collection_id predates dues_collections existing, so it is an orphan by
-- definition and has to be reconciled by hand before this FK can be validated.
DO $$
DECLARE
  orphans bigint;
BEGIN
  SELECT count(*) INTO orphans
  FROM public.payments p
  WHERE p.dues_collection_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.dues_collections d WHERE d.id = p.dues_collection_id);

  IF orphans > 0 THEN
    RAISE EXCEPTION
      'PLA-999: % payments row(s) reference a dues_collection that does not exist. '
      'These predate the dues_collections table and must be reconciled before the FK can be validated.',
      orphans;
  END IF;
END
$$;

ALTER TABLE public.payments
  VALIDATE CONSTRAINT payments_dues_collection_id_fkey;
