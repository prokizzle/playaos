-- 00243 revoked all authenticated privileges before adding RLS policies,
-- making the policies unreachable. Re-grant SELECT/UPDATE so RLS can evaluate.
-- INSERT remains restricted to service_role (webhook path only).
GRANT SELECT, UPDATE ON refund_events TO authenticated;
