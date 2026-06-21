-- PLA-824: apply_givebutter_refund must also reverse member_add_ons purchases.
-- The PLA-720 refund RPC reverses payments, dues_payments, bike_rentals, and
-- scholarships, but NOT member_add_ons — so add-on purchases stayed 'purchased'
-- after a refund, which the PLA-674 tier-eligibility engine reads (purchased /
-- any_purchased rules). Add an org-scoped member_add_ons reversal keyed by the
-- Givebutter transaction id (external_transaction_ref), mirroring the deleted
-- root handler. Body is otherwise identical to 20260619000000 (SECURITY DEFINER,
-- search_path '', qualified org_id references).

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
  select id, payment_status, user_id, payment_date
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

  update public.payments
  set payment_status = 'refunded', refunded_at = now()
  where payments.id = payment_row.id;

  update public.dues_payments
  set refunded = true
  where dues_payments.payment_id = payment_row.id
    and dues_payments.org_id = apply_givebutter_refund.org_id;

  update public.bike_rentals
  set status = 'cancelled'
  where bike_rentals.payment_transaction_id = apply_givebutter_refund.transaction_id
    and bike_rentals.org_id = apply_givebutter_refund.org_id;

  if payment_row.user_id is not null and payment_row.payment_date is not null then
    update public.scholarships
    set status = 'assigned', used_at = null
    where scholarships.user_id = payment_row.user_id
      and scholarships.status = 'used'
      and scholarships.year = extract(year from payment_row.payment_date)::int
      and scholarships.org_id = apply_givebutter_refund.org_id;
  end if;

  return jsonb_build_object('success', true, 'payment_id', payment_row.id::text);
end;
$function$;
