-- playa-0i3qp.29: the annual payment ledger counts annual rows only.
--
-- get_amount_owed, get_amount_paid and get_payment_status (and user_payment_status, which calls
-- them) filtered fee_assignments and dues_payments by year alone. Since 20261030150000 those tables
-- also hold event rows. The cutover backfill kept year on event rows as provenance, while
-- event-native writes store year NULL, so a year-only total counted old event rows and missed new
-- ones. ADR-132 defines the annual ledger as event_id IS NULL; event balances come from
-- event_user_payment_status.
--
-- Year provenance on backfilled event rows stays: once these reads key on event_id IS NULL, the
-- year on an event row no longer selects it here (ADR-132, playa-0i3qp.29).
--
-- Signatures, volatility and security are unchanged, so CREATE OR REPLACE keeps every grant and
-- the user_payment_status view, which calls these functions, needs no change.

set lock_timeout = '5s';
set statement_timeout = '60s';

-- Amount the member owes for the year: their annual fee assignments on annual fee tiers.
-- NULL when the member has no annual fee assignment (callers COALESCE to 0).
create or replace function public.get_amount_owed(p_user_id uuid, p_year integer)
returns numeric
language sql
stable
set search_path = ''
as $$
  select sum(ft.amount)
  from public.profiles pr
  join public.fee_assignments fa on fa.user_id = pr.id and fa.org_id = pr.org_id
  join public.fee_tiers ft on ft.id = fa.fee_tier_id and ft.org_id = pr.org_id
  where pr.id = p_user_id
    and fa.year = p_year
    and fa.event_id is null
    and ft.event_id is null;
$$;

-- Amount the member has paid for the year over the annual dues ledger. Keyed on the recipient
-- (dp.user_id) and the ledger year; refunds net down as negative lines or drop out by flag.
create or replace function public.get_amount_paid(p_user_id uuid, p_year integer)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(dp.total), 0)
  from public.profiles pr
  join public.dues_payments dp on dp.user_id = pr.id and dp.org_id = pr.org_id
  join public.payments pay on pay.id = dp.payment_id and pay.org_id = pr.org_id
  where pr.id = p_user_id
    and dp.year = p_year
    and dp.event_id is null
    and pay.payment_status = 'succeeded'
    and pay.refunded_at is null
    and dp.refunded = false;
$$;

-- get_payment_status is unchanged: it composes the two functions above, so it now reads the
-- annual ledger only. Restated here so the migration documents the full annual contract.
create or replace function public.get_payment_status(p_user_id uuid, p_year integer)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_owed numeric;
  v_paid numeric;
begin
  v_owed := coalesce(public.get_amount_owed(p_user_id, p_year), 0);
  v_paid := coalesce(public.get_amount_paid(p_user_id, p_year), 0);

  if v_owed = 0 and v_paid = 0 then
    return 'unpaid';
  elsif v_paid >= v_owed then
    return 'paid';
  elsif v_paid > 0 then
    return 'partial';
  else
    return 'unpaid';
  end if;
end;
$$;

comment on function public.get_amount_owed(uuid, integer) is
  'Annual fee owed for a camp year: event_id IS NULL fee assignments and tiers only (ADR-132). Event balances: event_user_payment_status.';
comment on function public.get_amount_paid(uuid, integer) is
  'Annual dues paid for a camp year: event_id IS NULL dues_payments lines only (ADR-132). Event balances: event_user_payment_status.';
comment on function public.get_payment_status(uuid, integer) is
  'Annual paid/partial/unpaid for a camp year over event_id IS NULL rows (ADR-132). Event status: event_user_payment_status.';
