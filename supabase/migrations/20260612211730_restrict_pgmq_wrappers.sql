-- Keep queue control RPCs server-only. A prior schema dump re-granted these
-- SECURITY DEFINER wrappers to public roles, which lets clients enqueue,
-- inspect, or delete background jobs by calling PostgREST RPC endpoints.

REVOKE ALL ON FUNCTION public.pgmq_send(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pgmq_send(text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pgmq_send(text, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.pgmq_read(text, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pgmq_read(text, integer, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pgmq_read(text, integer, integer) TO service_role;

REVOKE ALL ON FUNCTION public.pgmq_delete(text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pgmq_delete(text, bigint) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pgmq_delete(text, bigint) TO service_role;

REVOKE ALL ON FUNCTION public.pgmq_metrics(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pgmq_metrics(text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pgmq_metrics(text) TO service_role;

REVOKE ALL ON FUNCTION public.pgmq_metrics_all() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pgmq_metrics_all() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pgmq_metrics_all() TO service_role;
