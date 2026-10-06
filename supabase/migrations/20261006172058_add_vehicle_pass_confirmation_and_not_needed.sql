SET lock_timeout = '5s';
SET statement_timeout = '60s';

ALTER TYPE public.vehicle_pass_status ADD VALUE IF NOT EXISTS 'not_needed' AFTER 'have_pass';

ALTER TABLE public.member_camp_years
  ADD COLUMN IF NOT EXISTS vehicle_pass_confirmation text;
