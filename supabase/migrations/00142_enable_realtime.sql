-- Enable Supabase Realtime on tables used by realtime hooks
-- See: use-realtime-checkin, use-realtime-shifts, use-realtime-payments, shift-roster-tab

ALTER PUBLICATION supabase_realtime ADD TABLE checkin_log;
ALTER PUBLICATION supabase_realtime ADD TABLE shifts;
ALTER PUBLICATION supabase_realtime ADD TABLE payments;
ALTER PUBLICATION supabase_realtime ADD TABLE shift_signups;
ALTER PUBLICATION supabase_realtime ADD TABLE profiles;
