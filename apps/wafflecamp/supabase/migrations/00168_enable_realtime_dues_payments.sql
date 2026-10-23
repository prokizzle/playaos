-- Enable Supabase Realtime on dues_payments for member payment success detection
ALTER PUBLICATION supabase_realtime ADD TABLE dues_payments;
