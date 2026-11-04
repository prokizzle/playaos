-- ADR-128 / playa-0i3qp.11.4.4: scope member-reminder and kitchen-briefing delivery ledgers to events.
-- Two events in the same ISO week (reminders) or covering the same date (briefings) must neither
-- suppress each other nor send twice on retry, so each claim key gains event_id.
--
-- Existing rows predate event scope and keep event_id NULL. They stay valid under a legacy partial
-- unique index that preserves their original identity (same precedent as kitchen_daily_notes in
-- 20261030040000_scope_preparation_records_to_events.sql). The senders only write event rows after
-- this migration, so legacy rows are inert history; they neither block nor satisfy an event claim.
-- Event rows are claim ledgers with no meaning once their event is gone, so they cascade with it
-- (same as the other event-scoped records) instead of blocking event deletion.
-- Composite UNIQUE targets cannot be created concurrently or marked NOT VALID; both tables are
-- small claim ledgers, and lock waits are bounded to 2s.
-- squawk-ignore-file require-concurrent-index-creation,disallowed-unique-constraint,constraint-missing-not-valid,adding-foreign-key-constraint
SET lock_timeout = '2s';
SET statement_timeout = '10min';

ALTER TABLE public.reminder_sends
  ADD COLUMN event_id uuid,
  ADD CONSTRAINT reminder_sends_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT reminder_sends_participant_same_event_fkey
    FOREIGN KEY (org_id, event_id, profile_id)
    REFERENCES public.event_participations(org_id, event_id, profile_id) ON DELETE CASCADE,
  DROP CONSTRAINT reminder_sends_org_type_profile_week_key;
CREATE UNIQUE INDEX reminder_sends_legacy_org_type_profile_week_key
  ON public.reminder_sends (org_id, type, profile_id, iso_week) WHERE event_id IS NULL;
CREATE UNIQUE INDEX reminder_sends_event_type_profile_week_key
  ON public.reminder_sends (org_id, event_id, type, profile_id, iso_week) WHERE event_id IS NOT NULL;

ALTER TABLE public.kitchen_briefing_sends
  ADD COLUMN event_id uuid,
  ADD CONSTRAINT kitchen_briefing_sends_event_same_org_fkey
    FOREIGN KEY (org_id, event_id) REFERENCES public.events(org_id, id) ON DELETE CASCADE,
  DROP CONSTRAINT kitchen_briefing_sends_org_date_key;
CREATE UNIQUE INDEX kitchen_briefing_sends_legacy_org_date_key
  ON public.kitchen_briefing_sends (org_id, briefing_date) WHERE event_id IS NULL;
CREATE UNIQUE INDEX kitchen_briefing_sends_event_date_key
  ON public.kitchen_briefing_sends (org_id, event_id, briefing_date) WHERE event_id IS NOT NULL;

COMMENT ON TABLE public.reminder_sends IS
  'Weekly send ledger for member reminders (PLA-1214). Unique on (org, event, type, profile, ISO week); legacy pre-event rows keep (org, type, profile, ISO week).';
COMMENT ON TABLE public.kitchen_briefing_sends IS
  'Daily claim ledger for kitchen briefings (PLA-1215). Unique on (org, event, event-local date); legacy pre-event rows keep (org, date). claimed_at is claim time before AI, not delivery confirmation.';
COMMENT ON COLUMN public.reminder_sends.event_id IS
  'Event the weekly reminder was claimed for (playa-0i3qp.11.4.4). NULL only on pre-event legacy rows.';
COMMENT ON COLUMN public.kitchen_briefing_sends.event_id IS
  'Event the daily briefing was claimed for (playa-0i3qp.11.4.4). NULL only on pre-event legacy rows.';
