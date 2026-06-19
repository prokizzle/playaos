-- Fix ambiguous `org_id` in apply_givebutter_refund (surfaced by `supabase db lint`,
-- sqlState 42702). The function takes an `org_id` parameter, but the WHERE clauses
-- referenced a bare `org_id` that also matches the tables' `org_id` column. Under
-- Postgres' default plpgsql variable_conflict=error this raises
-- "column reference \"org_id\" is ambiguous" at runtime — i.e. the refund RPC
-- (the givebutter-refund pgmq consumer's PostgREST call) errors on every invocation.
-- Qualify each `org_id` column reference with its table so it is unambiguous.
-- Body is otherwise identical to the deployed function (SECURITY DEFINER, search_path '').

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
