-- playa-0i3qp.11.68: one payment per Crowded intent.
--
-- Checkout inserts a pending payment carrying only crowded_intent_id. The success webhook now
-- completes that row in place instead of inserting a second one; this index makes the intent the
-- row's identity, so two deliveries cannot both insert. Global, like
-- payments_crowded_payment_id_key: Crowded intent ids are unique across chapters.
--
-- No data step: prod check 2026-11-10 found no payment with a crowded_intent_id or a
-- crowded_payment_id, so no duplicates exist.
--
-- Supabase applies each migration transactionally, so the index build cannot use CONCURRENTLY.
-- The partial index covers no rows today, so the build's write lock is brief.
-- squawk-ignore-file require-concurrent-index-creation
SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE UNIQUE INDEX IF NOT EXISTS payments_crowded_intent_id_key
  ON public.payments (crowded_intent_id)
  WHERE crowded_intent_id IS NOT NULL;
