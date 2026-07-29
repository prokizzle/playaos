-- PLA-977 / ADR-061: start delivering realtime changes for notification_log.
--
-- The `supabase_realtime` publication contained ZERO tables, so every postgres_changes
-- subscription in the portal received nothing. There was no error — the channel
-- subscribes successfully and stays quiet forever, which is why it went unnoticed.
--
-- Only notification_log is published here, deliberately.
--
-- The app subscribes to seven tables. The other six (application_audit_logs,
-- applications, checkin_log, dues_payments, interview_bookings, shift_signups) still have
-- SELECT policies gated on `current_org_id()`, which reads a JWT claim that direct
-- session-mode logins do not carry (ADR-020/ADR-024 — org comes from the request host,
-- and a multi-camp user has no single correct org_id for a session token). For a browser
-- session those policies match nothing, so publishing them would add WAL overhead and
-- deliver exactly nothing. Each needs a `sub`-keyed policy first; see ADR-061.
--
-- notification_log qualifies because PLA-978 rewrote its policy to
-- `user_ids && public.current_profile_ids()`, which derives from `sub` and therefore
-- holds for a browser session.
--
-- REPLICA IDENTITY stays DEFAULT (primary key). The listener reads only the new row's
-- columns; nothing consumes OLD values, so FULL would just widen every WAL record.
set lock_timeout = '2s';
set statement_timeout = '20s';

ALTER PUBLICATION supabase_realtime ADD TABLE public.notification_log;
