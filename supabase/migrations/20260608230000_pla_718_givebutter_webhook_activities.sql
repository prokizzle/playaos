-- PLA-718: Givebutter webhook activity tracking for idempotency.
-- Stores processed activity IDs to prevent duplicate processing and
-- enables gap detection for missed webhooks.

CREATE TABLE IF NOT EXISTS givebutter_webhook_activities (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  activity_id     TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at    TIMESTAMPTZ,
  status          TEXT NOT NULL DEFAULT 'pending',
  UNIQUE (org_id, activity_id)
);

CREATE INDEX IF NOT EXISTS idx_givebutter_webhook_activities_org
  ON givebutter_webhook_activities USING btree (org_id);

ALTER TABLE givebutter_webhook_activities ENABLE ROW LEVEL SECURITY;

CREATE POLICY givebutter_webhook_activities_read_org ON givebutter_webhook_activities
  FOR SELECT
  TO authenticated
  USING (org_id = public.current_org_id());
