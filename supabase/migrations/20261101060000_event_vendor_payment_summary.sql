-- Event-keyed vendor liability reports keep payments to a shared vendor separate by festival.
-- Unattributed legacy payment rows remain available through the annual compatibility view.
SET lock_timeout = '2s';
SET statement_timeout = '20s';

CREATE VIEW public.event_vendor_payment_summary
WITH (security_invoker = true)
AS
SELECT
  vp.org_id,
  vp.event_id,
  vp.vendor_id,
  v.name AS vendor_name,
  v.service_type,
  v.vendor_type,
  count(vp.id) AS total_payments,
  count(vp.id) FILTER (WHERE vp.status = 'paid'::public.payment_status) AS paid_count,
  count(vp.id) FILTER (WHERE vp.status = 'pending'::public.payment_status) AS pending_count,
  count(vp.id) FILTER (WHERE vp.status = 'overdue'::public.payment_status) AS overdue_count,
  sum(vp.amount) AS total_amount,
  sum(CASE WHEN vp.status = 'paid'::public.payment_status THEN vp.amount ELSE 0::numeric END) AS paid_amount,
  sum(CASE
    WHEN vp.status IN ('pending'::public.payment_status, 'overdue'::public.payment_status) THEN vp.amount
    ELSE 0::numeric
  END) AS outstanding_amount
FROM public.vendor_payments vp
JOIN public.vendors v ON v.org_id = vp.org_id AND v.id = vp.vendor_id
WHERE vp.event_id IS NOT NULL
GROUP BY vp.org_id, vp.event_id, vp.vendor_id, v.name, v.service_type, v.vendor_type;

COMMENT ON VIEW public.event_vendor_payment_summary IS
  'Per-event vendor liabilities; events remain separate and payments without event attribution are excluded.';

-- Organizer report reads use org/event-filtered privileged server helpers.
REVOKE ALL ON public.event_vendor_payment_summary FROM anon, authenticated;
GRANT SELECT ON public.event_vendor_payment_summary TO service_role;
