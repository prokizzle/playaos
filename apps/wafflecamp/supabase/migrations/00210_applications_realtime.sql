-- Enable realtime for applications and audit logs so the detail page
-- can use Supabase Realtime instead of polling (which collides with
-- server actions and causes "unexpected response" errors).
ALTER PUBLICATION supabase_realtime ADD TABLE applications;
ALTER PUBLICATION supabase_realtime ADD TABLE application_audit_logs;
