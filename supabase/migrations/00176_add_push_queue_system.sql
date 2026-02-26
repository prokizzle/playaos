-- Migration: Push Notification Queue System
-- Adds push_queue, push_logs, and Supabase Queue integration for APNs/FCM

-- Enable pgmq extension if not already enabled
CREATE EXTENSION IF NOT EXISTS pgmq;

-- Create queue for push jobs (pgmq.create_queue in newer versions, pgmq.create in older)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'pgmq' AND p.proname = 'create_queue'
  ) THEN
    PERFORM pgmq.create_queue('push_send');
  ELSE
    PERFORM pgmq.create('push_send');
  END IF;
END $$;

-- Push queue table
CREATE TABLE IF NOT EXISTS public.push_queue (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    campaign_id UUID,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
    token TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    data JSONB DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'cancelled')),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    last_error TEXT,
    scheduled_at TIMESTAMPTZ DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Push logs table for tracking
CREATE TABLE IF NOT EXISTS public.push_logs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    push_queue_id UUID,
    campaign_id UUID,
    user_id UUID NOT NULL,
    platform TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    payload JSONB,
    status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'bounced')),
    error_message TEXT,
    apns_id TEXT,
    fcm_message_id TEXT,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Push notification settings per user
CREATE TABLE IF NOT EXISTS public.push_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    push_enabled BOOLEAN DEFAULT true,
    quiet_hours_start TIME DEFAULT '22:00',
    quiet_hours_end TIME DEFAULT '08:00',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for push performance
CREATE INDEX IF NOT EXISTS idx_push_queue_status ON public.push_queue(status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_push_queue_campaign ON public.push_queue(campaign_id);
CREATE INDEX IF NOT EXISTS idx_push_queue_user ON public.push_queue(user_id);
CREATE INDEX IF NOT EXISTS idx_push_queue_platform ON public.push_queue(platform);
CREATE INDEX IF NOT EXISTS idx_push_logs_campaign ON public.push_logs(campaign_id);
CREATE INDEX IF NOT EXISTS idx_push_logs_sent_at ON public.push_logs(sent_at);

-- Enable RLS
ALTER TABLE public.push_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_settings ENABLE ROW LEVEL SECURITY;

-- RLS Policies for push
CREATE POLICY "Service role can manage push queue" ON public.push_queue
    FOR ALL USING (auth.role() = 'service_role');

CREATE POLICY "Admins can read push queue" ON public.push_queue
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
    );

CREATE POLICY "Authenticated users can insert push queue" ON public.push_queue
    FOR INSERT WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

CREATE POLICY "Service role can manage push logs" ON public.push_logs
    FOR ALL USING (auth.role() = 'service_role');

CREATE POLICY "Admins can read push logs" ON public.push_logs
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role IN ('admin', 'super_admin'))
    );

CREATE POLICY "Users can manage own push settings" ON public.push_settings
    FOR ALL USING (auth.uid() = user_id);

-- Function to queue push notifications for active devices
CREATE OR REPLACE FUNCTION public.queue_push_notifications(
    p_user_ids UUID[],
    p_title TEXT,
    p_body TEXT,
    p_data JSONB DEFAULT '{}'::JSONB,
    p_campaign_id UUID DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
    v_count INTEGER := 0;
BEGIN
    INSERT INTO push_queue (campaign_id, user_id, platform, token, title, body, data)
    SELECT 
        p_campaign_id,
        dt.user_id,
        dt.platform,
        dt.token,
        p_title,
        p_body,
        p_data
    FROM device_tokens dt
    LEFT JOIN push_settings ps ON ps.user_id = dt.user_id
    WHERE dt.user_id = ANY(p_user_ids)
    AND dt.is_active = true
    AND COALESCE(ps.push_enabled, true) = true
    ON CONFLICT DO NOTHING;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to queue push for all users with a specific role
CREATE OR REPLACE FUNCTION public.queue_push_by_role(
    p_role TEXT,
    p_title TEXT,
    p_body TEXT,
    p_data JSONB DEFAULT '{}'::JSONB,
    p_campaign_id UUID DEFAULT NULL
)
RETURNS INTEGER AS $$
DECLARE
    v_user_ids UUID[];
BEGIN
    SELECT ARRAY_AGG(id) INTO v_user_ids
    FROM profiles
    WHERE role = p_role;

    IF v_user_ids IS NULL OR array_length(v_user_ids, 1) = 0 THEN
        RETURN 0;
    END IF;

    RETURN queue_push_notifications(v_user_ids, p_title, p_body, p_data, p_campaign_id);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Update trigger for push_queue
CREATE OR REPLACE FUNCTION update_push_queue_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS push_queue_updated_at ON push_queue;
CREATE TRIGGER push_queue_updated_at
    BEFORE UPDATE ON push_queue
    FOR EACH ROW EXECUTE FUNCTION update_push_queue_updated_at();

-- Update trigger for push_settings
CREATE OR REPLACE FUNCTION update_push_settings_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS push_settings_updated_at ON push_settings;
CREATE TRIGGER push_settings_updated_at
    BEFORE UPDATE ON push_settings
    FOR EACH ROW EXECUTE FUNCTION update_push_settings_updated_at();

-- Enable realtime for push_queue
ALTER PUBLICATION supabase_realtime ADD TABLE push_queue;

COMMENT ON TABLE push_queue IS 'Queue for push notifications - worker picks up pending items and sends via APNs/FCM';
COMMENT ON TABLE push_logs IS 'Log of sent push notifications for debugging and analytics';
COMMENT ON TABLE push_settings IS 'Per-user push notification preferences';
