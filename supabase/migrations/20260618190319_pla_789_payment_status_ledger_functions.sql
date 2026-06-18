-- PLA-789: payment-status ledger functions + real user_payment_status view.
--
-- get_payment_status(uuid, int) and its helpers get_amount_owed / get_amount_paid
-- were lost in the waffles-admin parity port. Three call sites already invoke
-- get_payment_status — apps/portal admin/payments recordManualPayment (:124) and
-- recordRefund (:287), and services/api trpc payments router (:83) — to recompute
-- paid/partial/unpaid after a payment or refund and to drive the approved<->active
-- profile transition. Because the function does not exist in the database, every
-- one of those `SELECT get_payment_status(...)` calls raises
-- "function get_payment_status(uuid, integer) does not exist", which rolls back
-- the surrounding transaction — so recording a manual payment OR a refund fails.
-- This migration restores the functions over the EXISTING negative-amount
-- immutable ledger (a refund is a separate negative-amount payments row, never a
-- mutation of the original) and rebuilds user_payment_status, which is currently a
-- 0/0/'unknown' stub read by getPaymentSummary for the admin dashboard.
--
-- search_path is '' so every reference is schema-qualified (public.*); built-ins
-- (coalesce/sum/extract) resolve via pg_catalog, which is always implicitly on the
-- path. The functions are STABLE and SECURITY INVOKER and the view is
-- security_invoker, so RLS on payments / fee_assignments is enforced if the view is
-- ever read directly via the data API. Today every consumer (the admin payment
-- actions, the member dashboard/payments API routes, and the trpc payments router)
-- reaches it through the privileged db client, which bypasses RLS as before;
-- per-user/per-org scoping is applied at the query layer.

set lock_timeout = '5s';
set statement_timeout = '60s';

-- Amount the member owes for the year: the sum of their assigned fee-tier amounts.
-- Returns NULL when the member has no fee assignment (callers COALESCE to 0). The
-- joins are scoped to the member's profile org_id (fa.org_id / ft.org_id =
-- pr.org_id), matching the repo's multi-tenancy convention (member_dues_status) —
-- defense-in-depth even though a profile id already implies a single org.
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
    and fa.year = p_year;
$$;

-- Amount the member has paid for the year, summed over the immutable dues ledger.
-- Aggregating over dues_payments (not payments) keys the total on the RECIPIENT
-- (dp.user_id) and the explicit LEDGER year (dp.year) — the same basis as
-- get_amount_owed (fee_assignments.year), the callers' ledgerYear, and the
-- member_dues_status view. Summing payments.amount by payments.user_id /
-- EXTRACT(year FROM payment_date) would (a) miss "pay for someone else" rows,
-- whose payments.user_id is the payer, and (b) bucket by calendar year rather than
-- camp year. The signed sum nets refunds down: a manual refund is a negative-total
-- dues_payments row (refunded=false) under a succeeded payment, so it subtracts;
-- a Givebutter (flag-model) refund flips the original payment to 'refunded' and
-- sets dp.refunded=true, so it drops out of the filter entirely.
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
    and pay.payment_status = 'succeeded'
    and pay.refunded_at is null
    and dp.refunded = false;
$$;

-- Computed dues status for the year: 'unpaid' | 'partial' | 'paid'.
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

-- Rebuild user_payment_status to use the restored functions. It is currently a
-- stub returning 0/0/'unknown'. DROP + CREATE (not CREATE OR REPLACE) because the
-- column expressions change; DROP cascades the prior GRANTs, which are re-applied
-- below. The year is the org's ACTIVE camp year (camp_years), not the server clock
-- (CLAUDE.md: derive year from data) — matching the member_dues_status view.
-- amount_owed/amount_paid are computed ONCE per row in the `amt` LATERAL and reused
-- for the balance, so the dashboard read doesn't re-run the aggregates for every
-- column; the status column keeps calling get_payment_status (the canonical source
-- of the threshold logic, also used by recordRefund/recordManualPayment/trpc).
drop view if exists "public"."user_payment_status";

create view "public"."user_payment_status"
with (security_invoker = true) as
select
  p.id as user_id,
  p.org_id,
  p.name,
  p.email,
  cy.year,
  amt.owed as amount_owed,
  amt.paid as amount_paid,
  coalesce(amt.owed, 0::numeric) - coalesce(amt.paid, 0::numeric) as balance,
  public.get_payment_status(p.id, cy.year) as payment_status
from public.profiles p
left join lateral (
  select c.year
  from public.camp_years c
  where c.org_id = p.org_id
    and c.status = 'active'
  order by c.year desc
  limit 1
) cy on true
left join lateral (
  select
    public.get_amount_owed(p.id, cy.year) as owed,
    public.get_amount_paid(p.id, cy.year) as paid
) amt on true;

-- DROP VIEW cascaded the prior GRANTs to anon/authenticated/service_role; restore
-- them to match the baseline (postgres, the owner, retains its privileges).
grant all on table "public"."user_payment_status" to "anon", "authenticated", "service_role";
