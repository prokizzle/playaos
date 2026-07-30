-- PLA-984: member notification inbox — per-recipient "what's new since I last looked".
--
-- Why a high-water mark and not a notification_reads join table:
--
-- notification_log.user_ids is a uuid[], so per-recipient read state cannot live on the
-- notification row — a shared `read_at` column would be wrong for every recipient but one.
-- The two options were a (notification_id, profile_id) join table or a single timestamp per
-- profile. The inbox asks exactly one question — "what arrived since I last opened this?" —
-- and a high-water mark answers it with one nullable column, no new table, no new RLS policy,
-- and no write path beyond the member's own profile row.
--
-- The trade-off is explicit and accepted: there is no per-item read state, so a member cannot
-- mark one notification read and leave another unread. If that is ever wanted, this column
-- stays valid — a join table can be added alongside it without a data migration, because the
-- mark is derived from created_at rather than stored per notification.
--
-- NULL means "has never opened the inbox", which correctly reads as "everything is unread"
-- via COALESCE(..., '-infinity') at the query site.
--
-- No index needed: the unread count filters notification_log by recipient (already served by
-- idx_notification_log_user_ids, the GIN index added in PLA-978) and compares created_at
-- against this scalar, which is read from the caller's own single profile row by primary key.
set lock_timeout = '2s';
set statement_timeout = '20s';

-- Nullable, no default, no backfill — this is a metadata-only change that does not rewrite
-- the table, so it is safe on a live profiles table.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS notifications_last_seen_at timestamptz;

COMMENT ON COLUMN public.profiles.notifications_last_seen_at IS
  'High-water mark for the member notification inbox (PLA-984). Notifications in notification_log with created_at > this value are unread. NULL = never opened the inbox, i.e. all unread. Deliberately not per-notification read state: user_ids is an array, so per-recipient state cannot live on the notification row.';
