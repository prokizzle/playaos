-- Create reminder_settings table with per-type toggles
CREATE TABLE public.reminder_settings (
  type       TEXT PRIMARY KEY
    CHECK (type IN (
      'payment',
      'onboarding',
      'documents',
      'logistics_undecided',
      'photo_avatar',
      'photo_fullsize',
      'attendance_nudge'
    )),
  enabled    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed all 7 types (opt-in from zero: all disabled by default)
INSERT INTO public.reminder_settings (type) VALUES
  ('payment'),
  ('onboarding'),
  ('documents'),
  ('logistics_undecided'),
  ('photo_avatar'),
  ('photo_fullsize'),
  ('attendance_nudge');

-- Enable RLS (supabase convention)
ALTER TABLE public.reminder_settings ENABLE ROW LEVEL SECURITY;

-- Authenticated admins can update
CREATE POLICY "admin_update_reminder_settings"
  ON public.reminder_settings
  FOR UPDATE
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND (profiles.admin_roles @> ARRAY['super_admin']::text[] OR profiles.is_developer = true)
  ));

CREATE POLICY "admin_insert_reminder_settings" ON public.reminder_settings FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM profiles
    WHERE profiles.id = auth.uid()
    AND (profiles.admin_roles @> ARRAY['super_admin']::text[] OR profiles.is_developer = true)
  ));

-- Drop old master-toggle key from camp_settings
DELETE FROM public.camp_settings WHERE key = 'cron_reminders_enabled';
