-- Durable compensation when a provider code was created but its local scholarship failed.
SET lock_timeout = '2s';
SET statement_timeout = '20s';
DO $$ DECLARE q text; BEGIN
  FOREACH q IN ARRAY ARRAY['playaos_givebutter_discount_cleanup_queue','playaos_givebutter_discount_cleanup_dlq'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pgmq.meta WHERE queue_name = q) THEN PERFORM pgmq.create(q); END IF;
  END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.get_givebutter_api_key(p_org_id uuid)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(
    (SELECT ds.decrypted_secret::jsonb ->> 'apiKey' FROM vault.decrypted_secrets ds WHERE ds.id = gi.credentials_vault_id),
    nullif(gi.api_key, '')
  ) FROM public.givebutter_integrations gi WHERE gi.org_id = p_org_id AND gi.is_active = true LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.get_givebutter_api_key(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_givebutter_api_key(uuid) TO service_role;
SELECT cron.unschedule('process-givebutter_discount_cleanup') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname='process-givebutter_discount_cleanup');
SELECT cron.schedule('process-givebutter_discount_cleanup','* * * * *',$$SELECT public._invoke_queue_worker('givebutter_discount_cleanup')$$);
