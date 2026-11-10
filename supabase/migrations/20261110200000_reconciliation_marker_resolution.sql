SET lock_timeout = '2s';
SET statement_timeout = '20s';

-- playa-0i3qp.11.69: payment attribution markers become an admin work queue.
--
-- The payment-tied markers (event-attribution:<paymentId>, ticket-activation:<paymentId>,
-- crowded-attribution:<paymentId>) record money that arrived but credited nothing. An admin now
-- lists them at /admin/payments/unattributed, dismisses them, or re-runs the processor after fixing
-- the mapping; the processor resolves a marker itself when a later delivery attributes the payment.
--
--   resolved_at / resolution    when and how the marker closed: 'dismissed' by an admin, or
--                               'auto_resolved' by the processor. Open while resolved_at is NULL.
--   resolved_reason             the marker's reason when it was dismissed. A replay that flags the
--                               same reason leaves a dismissed marker closed; a different reason
--                               reopens it.
--   resolved_by_profile_id      the dismissing admin. No FK: profiles are per-org and deletable,
--                               and the marker outlives them as an audit record.
--   resolution_note             the admin's note.
--
-- All columns are nullable with no default, so adding them rewrites nothing.

ALTER TABLE public.transaction_reconciliation_skipped
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolution text,
  ADD COLUMN IF NOT EXISTS resolved_reason text,
  ADD COLUMN IF NOT EXISTS resolved_by_profile_id uuid,
  ADD COLUMN IF NOT EXISTS resolution_note text;

ALTER TABLE public.transaction_reconciliation_skipped
  ADD CONSTRAINT transaction_reconciliation_skipped_resolution_check
  CHECK (
    (resolved_at IS NULL AND resolution IS NULL)
    OR (resolved_at IS NOT NULL AND resolution IS NOT NULL AND resolution IN ('dismissed', 'auto_resolved'))
  ) NOT VALID;
-- NOT VALID still checks every insert and update. Existing rows hold NULL in the new columns, so
-- they satisfy it; validating would only scan the table under a lock for no gain.
