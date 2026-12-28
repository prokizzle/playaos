-- playa-pprs5: app_config and suppressed_addresses are admin data, but their SELECT policies were
-- scoped only to the camp (org_id = current_org_id()), so any member could read them through
-- dbRls. suppressed_addresses holds the email addresses that bounced or complained.
--
-- Both now also require current_is_org_admin(org_id), the same admin check the realtime and
-- discount_codes policies use. Every PlayaOS reader of these tables uses dbAdmin, which bypasses
-- RLS, so no page loses access.

SET lock_timeout = '2s';
SET statement_timeout = '30s';

DROP POLICY IF EXISTS app_config_select ON public.app_config;
CREATE POLICY app_config_select ON public.app_config
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id = public.current_org_id() AND public.current_is_org_admin(org_id));

DROP POLICY IF EXISTS suppressed_addresses_read_org ON public.suppressed_addresses;
DROP POLICY IF EXISTS suppressed_addresses_select_admin ON public.suppressed_addresses;
CREATE POLICY suppressed_addresses_select_admin ON public.suppressed_addresses
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (org_id = public.current_org_id() AND public.current_is_org_admin(org_id));
