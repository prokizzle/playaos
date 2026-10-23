-- Migration: Remove redundant push notification DB triggers
--
-- These triggers only logged to notification_log but never actually sent
-- push notifications via OneSignal. App-level sendPush() now handles
-- push notifications alongside every transactional email, making these
-- DB triggers redundant and a source of duplicate notification_log entries.
--
-- Preserved: notification_log table, send_push_notification() function
-- (both used by the app-level push utility for logging/audit)

DROP TRIGGER IF EXISTS application_status_notification ON applications;
DROP TRIGGER IF EXISTS new_application_notification ON applications;
DROP FUNCTION IF EXISTS notify_application_status_change();
DROP FUNCTION IF EXISTS notify_new_application();
