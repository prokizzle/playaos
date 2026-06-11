-- PLA-720: Givebutter refund automation — RPC for pgmq consumer
-- The givebutter-refund Deno consumer calls this RPC via PostgREST.
-- Wraps the multi-table refund logic in an atomic PL/pgSQL transaction.

CREATE OR REPLACE FUNCTION public.apply_givebutter_refund(
  transaction_id text,
  org_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  payment_row record;
BEGIN
  -- NOTE: search_path is '' (set above) so every table is schema-qualified
  -- (public.*); otherwise the references fail to resolve at call time.
  -- Built-in functions (now/jsonb_build_object/extract) resolve via pg_catalog,
  -- which is always implicitly on the path.

  -- Find the payment by Givebutter transaction ID, scoped to org.
  -- FOR UPDATE locks the matched row so two concurrent refund messages for the
  -- same transaction can't both pass the not-yet-refunded check and double-apply
  -- the reversals.
  -- ORDER BY + LIMIT 1 keeps SELECT ... INTO deterministic if more than one
  -- payment shares the (org_id, givebutter_transaction_id) — without it,
  -- SELECT INTO raises on multiple rows.
  SELECT id, payment_status, user_id, payment_date
  INTO payment_row
  FROM public.payments
  WHERE givebutter_transaction_id = transaction_id
    AND org_id = apply_givebutter_refund.org_id
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Payment not found for transaction');
  END IF;

  IF payment_row.payment_status = 'refunded' THEN
    RETURN jsonb_build_object('success', true, 'payment_id', payment_row.id::text);
  END IF;

  -- Mark payment as refunded
  UPDATE public.payments
  SET payment_status = 'refunded', refunded_at = now()
  WHERE id = payment_row.id;

  -- Reverse dues payments associated with this payment (org-scoped defense-in-depth)
  UPDATE public.dues_payments
  SET refunded = true
  WHERE payment_id = payment_row.id
    AND org_id = apply_givebutter_refund.org_id;

  -- Reverse bike rentals linked by Givebutter transaction ID. Scope by org_id so
  -- a transaction id can never cancel another org's rental (payment_transaction_id
  -- is not globally unique across orgs).
  UPDATE public.bike_rentals
  SET status = 'cancelled'
  WHERE payment_transaction_id = transaction_id
    AND org_id = apply_givebutter_refund.org_id;

  -- Reverse scholarship usage: set status back to 'assigned' and clear used_at.
  -- Scoped to the payment's year (avoid resetting other years) and org.
  IF payment_row.user_id IS NOT NULL AND payment_row.payment_date IS NOT NULL THEN
    UPDATE public.scholarships
    SET status = 'assigned', used_at = NULL
    WHERE user_id = payment_row.user_id
      AND status = 'used'
      AND year = EXTRACT(YEAR FROM payment_row.payment_date)::int
      AND org_id = apply_givebutter_refund.org_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'payment_id', payment_row.id::text);
END;
$$;

-- This SECURITY DEFINER function mutates payments/dues/rentals/scholarships, so
-- only the trusted service role (the pgmq consumer) may execute it. Revoke the
-- default PUBLIC execute grant and the anon/authenticated API roles.
REVOKE EXECUTE ON FUNCTION public.apply_givebutter_refund(text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.apply_givebutter_refund(text, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_givebutter_refund(text, uuid) TO service_role;
