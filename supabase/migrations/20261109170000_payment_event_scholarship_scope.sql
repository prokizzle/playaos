-- playa-0i3qp.11.4.6: a Givebutter refund resets the scholarship of the ledger the payment paid.
--
-- The PLA-824 body reset the payer's scholarships for extract(year from payment_date). That is
-- wrong twice once a camp runs events:
--   * it reset every same-year scholarship of the payer, including another event's;
--   * it reset the payer's, not the member the dues line covered when someone paid for a friend.
--
-- Each refunded dues line now names the scholarship it used: the line's event scholarship, or,
-- for an annual line, the annual (event_id IS NULL) scholarship of the line's year. A line with
-- neither, and a payment with no dues lines, resets none. The year is never inferred from the
-- payment date. packages/portal-data/src/payments/refund-scholarships.ts applies the same rule
-- for the TS and admin refund paths; change both together.
--
-- Lock order (context/knowledge/patterns/event-row-lock-order.md): the org FOR KEY SHARE, the
-- payment FOR UPDATE, then its dues lines FOR UPDATE in id order. The function never locks a
-- profile. Its only caller is the givebutter_refund queue consumer, which takes no lock first.
-- A redelivery waits on the payment row and then returns at the already-refunded check, so a
-- replay reverses nothing twice.
--
-- No new columns: every column read here already exists in production.

set lock_timeout = '2s';
set statement_timeout = '20s';

create or replace function public.apply_givebutter_refund(transaction_id text, org_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  payment_row record;
begin
  perform 1
  from public.organizations
  where organizations.id = apply_givebutter_refund.org_id
  for key share;

  select id, payment_status
  into payment_row
  from public.payments
  where payments.givebutter_transaction_id = apply_givebutter_refund.transaction_id
    and payments.org_id = apply_givebutter_refund.org_id
  order by payments.created_at desc
  limit 1
  for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Payment not found for transaction');
  end if;

  -- Reverse add-on purchases credited by this transaction (PLA-824) BEFORE the
  -- already-refunded short-circuit, so a replay (or a refund of a payment refunded before
  -- this reversal existed) still converges add-on state. Keyed by the same id as
  -- payments.givebutter_transaction_id, org-scoped, with a status='purchased' guard.
  update public.member_add_ons
  set status = 'refunded', refunded_at = now(), updated_at = now()
  where member_add_ons.external_transaction_ref = apply_givebutter_refund.transaction_id
    and member_add_ons.org_id = apply_givebutter_refund.org_id
    and member_add_ons.status = 'purchased';

  if payment_row.payment_status = 'refunded' then
    return jsonb_build_object('success', true, 'payment_id', payment_row.id::text);
  end if;

  perform 1
  from public.dues_payments
  where dues_payments.payment_id = payment_row.id
    and dues_payments.org_id = apply_givebutter_refund.org_id
  order by dues_payments.id
  for update;

  update public.payments
  set payment_status = 'refunded', refunded_at = now()
  where payments.id = payment_row.id
    and payments.org_id = apply_givebutter_refund.org_id;

  update public.dues_payments
  set refunded = true
  where dues_payments.payment_id = payment_row.id
    and dues_payments.org_id = apply_givebutter_refund.org_id;

  update public.bike_rentals
  set status = 'cancelled'
  where bike_rentals.payment_transaction_id = apply_givebutter_refund.transaction_id
    and bike_rentals.org_id = apply_givebutter_refund.org_id;

  update public.scholarships
  set status = 'assigned', used_at = null
  where scholarships.org_id = apply_givebutter_refund.org_id
    and scholarships.status = 'used'
    and exists (
      select 1
      from public.dues_payments line
      where line.payment_id = payment_row.id
        and line.org_id = apply_givebutter_refund.org_id
        and line.user_id = scholarships.user_id
        and (
          (line.event_id is not null and scholarships.event_id = line.event_id)
          or (
            line.event_id is null
            and line.year is not null
            and scholarships.event_id is null
            and scholarships.year = line.year
          )
        )
    );

  return jsonb_build_object('success', true, 'payment_id', payment_row.id::text);
end;
$function$;
