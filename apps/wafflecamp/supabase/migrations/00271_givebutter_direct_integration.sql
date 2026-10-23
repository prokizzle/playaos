-- Givebutter Direct API Integration - Phase 1 foundation

CREATE TABLE public.givebutter_campaigns (
  id int PRIMARY KEY,
  code text NOT NULL,
  title text NOT NULL,
  type text NOT NULL,
  status text NOT NULL,
  url text,
  raw jsonb NOT NULL,
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER givebutter_campaigns_updated_at
  BEFORE UPDATE ON public.givebutter_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

ALTER TABLE public.givebutter_campaigns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin read" ON public.givebutter_campaigns
  FOR SELECT TO authenticated USING (
    public.is_admin() OR public.current_user_has_role('finance')
  );

CREATE POLICY "Service role full access" ON public.givebutter_campaigns
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE public.givebutter_campaign_items (
  id int NOT NULL,
  campaign_id int NOT NULL REFERENCES public.givebutter_campaigns(id) ON DELETE CASCADE,
  name text NOT NULL,
  price numeric(10, 2) NOT NULL,
  subtype text,
  active boolean NOT NULL,
  raw jsonb NOT NULL,
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign_id, id)
);

CREATE INDEX idx_gb_items_campaign ON public.givebutter_campaign_items(campaign_id);

CREATE TRIGGER givebutter_campaign_items_updated_at
  BEFORE UPDATE ON public.givebutter_campaign_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

ALTER TABLE public.givebutter_campaign_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin read" ON public.givebutter_campaign_items
  FOR SELECT TO authenticated USING (
    public.is_admin() OR public.current_user_has_role('finance')
  );

CREATE POLICY "Service role full access" ON public.givebutter_campaign_items
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE public.givebutter_active_tier (
  tier text PRIMARY KEY
    CHECK (tier IN ('base_dues', 'standard_dues', 'supporter_dues', 'patron_dues', 'rv_30amp', 'rv_50amp')),
  campaign_id int NOT NULL REFERENCES public.givebutter_campaigns(id) ON DELETE CASCADE,
  item_id int NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT givebutter_active_tier_campaign_item_fkey
    FOREIGN KEY (campaign_id, item_id)
    REFERENCES public.givebutter_campaign_items(campaign_id, id)
    ON DELETE CASCADE
);

CREATE INDEX idx_gb_active_tier_campaign ON public.givebutter_active_tier(campaign_id);
CREATE INDEX idx_gb_active_tier_item ON public.givebutter_active_tier(item_id);

CREATE TRIGGER givebutter_active_tier_updated_at
  BEFORE UPDATE ON public.givebutter_active_tier
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

ALTER TABLE public.givebutter_active_tier ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin manage" ON public.givebutter_active_tier
  FOR ALL TO authenticated USING (
    public.is_admin() OR public.current_user_has_role('finance')
  ) WITH CHECK (
    public.is_admin() OR public.current_user_has_role('finance')
  );

CREATE POLICY "Service role full access" ON public.givebutter_active_tier
  FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.scholarships
  ADD COLUMN givebutter_discount_code_id int,
  ADD COLUMN givebutter_active boolean,
  ADD COLUMN givebutter_used int,
  ADD COLUMN givebutter_last_synced_at timestamptz;

CREATE UNIQUE INDEX idx_scholarships_gb_code_id
  ON public.scholarships(givebutter_discount_code_id)
  WHERE givebutter_discount_code_id IS NOT NULL;

ALTER TABLE public.webhook_logs
  ADD COLUMN givebutter_activity_id text;

CREATE UNIQUE INDEX idx_webhook_logs_gb_activity
  ON public.webhook_logs(givebutter_activity_id)
  WHERE givebutter_activity_id IS NOT NULL;

CREATE TABLE public.transaction_reconciliation_skipped (
  transaction_id text PRIMARY KEY,
  reason text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  alert_sent boolean NOT NULL DEFAULT false
);

ALTER TABLE public.transaction_reconciliation_skipped ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin read" ON public.transaction_reconciliation_skipped
  FOR SELECT TO authenticated USING (
    public.is_admin() OR public.current_user_has_role('finance')
  );

CREATE POLICY "Service role full access" ON public.transaction_reconciliation_skipped
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE EXTENSION IF NOT EXISTS pgmq;

DO $$
DECLARE
  q text;
BEGIN
  FOREACH q IN ARRAY ARRAY['gb_webhook_replay', 'gb_refund_apply', 'gb_orphan_code_cleanup'] LOOP
    BEGIN
      PERFORM pgmq.create(q);
    EXCEPTION
      WHEN duplicate_table THEN NULL;
      WHEN unique_violation THEN NULL;
    END;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.sync_givebutter_catalog_txn(
  campaigns_json jsonb,
  items_json jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c jsonb;
  i jsonb;
BEGIN
  IF jsonb_typeof(campaigns_json) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'campaigns_json must be an array';
  END IF;

  IF jsonb_typeof(items_json) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'items_json must be an array';
  END IF;

  FOR c IN SELECT jsonb_array_elements(campaigns_json) LOOP
    IF c->>'id' IS NULL
      OR c->>'code' IS NULL
      OR c->>'title' IS NULL
      OR c->>'type' IS NULL
      OR c->>'status' IS NULL
    THEN
      RAISE EXCEPTION 'Campaign is missing required fields: %', c;
    END IF;

    IF (c->>'id') !~ '^\d+$' OR (c->>'id')::numeric > 2147483647 THEN
      RAISE EXCEPTION 'Campaign id is invalid or exceeds int range: %', c->>'id';
    END IF;

    INSERT INTO public.givebutter_campaigns (id, code, title, type, status, url, raw, last_synced_at, updated_at)
    VALUES (
      (c->>'id')::int,
      c->>'code',
      c->>'title',
      c->>'type',
      c->>'status',
      c->>'url',
      c,
      now(),
      now()
    )
    ON CONFLICT (id) DO UPDATE SET
      code = EXCLUDED.code,
      title = EXCLUDED.title,
      type = EXCLUDED.type,
      status = EXCLUDED.status,
      url = EXCLUDED.url,
      raw = EXCLUDED.raw,
      last_synced_at = now();
  END LOOP;

  FOR i IN SELECT jsonb_array_elements(items_json) LOOP
    IF i->>'id' IS NULL
      OR i->>'campaign_id' IS NULL
      OR i->>'name' IS NULL
      OR i->>'price' IS NULL
      OR i->>'active' IS NULL
    THEN
      RAISE EXCEPTION 'Campaign item is missing required fields: %', i;
    END IF;

    IF (i->>'id') !~ '^\d+$' OR (i->>'id')::numeric > 2147483647 THEN
      RAISE EXCEPTION 'Campaign item id is invalid or exceeds int range: %', i->>'id';
    END IF;

    IF (i->>'campaign_id') !~ '^\d+$' OR (i->>'campaign_id')::numeric > 2147483647 THEN
      RAISE EXCEPTION 'Campaign item campaign_id is invalid or exceeds int range: %', i->>'campaign_id';
    END IF;

    IF (i->>'price') !~ '^\d+(\.\d+)?$' THEN
      RAISE EXCEPTION 'Campaign item price is invalid: %', i->>'price';
    END IF;

    IF jsonb_typeof(i->'active') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Campaign item active must be boolean: %', i->>'active';
    END IF;

    INSERT INTO public.givebutter_campaign_items (
      id,
      campaign_id,
      name,
      price,
      subtype,
      active,
      raw,
      last_synced_at,
      updated_at
    )
    VALUES (
      (i->>'id')::int,
      (i->>'campaign_id')::int,
      i->>'name',
      (i->>'price')::numeric,
      i->>'subtype',
      (i->>'active')::boolean,
      i,
      now(),
      now()
    )
    ON CONFLICT (campaign_id, id) DO UPDATE SET
      name = EXCLUDED.name,
      price = EXCLUDED.price,
      subtype = EXCLUDED.subtype,
      active = EXCLUDED.active,
      raw = EXCLUDED.raw,
      last_synced_at = now();
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_givebutter_catalog_txn(jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_givebutter_catalog_txn(jsonb, jsonb) TO service_role;
