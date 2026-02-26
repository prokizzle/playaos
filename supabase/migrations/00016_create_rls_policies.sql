-- Enable RLS on all tables
ALTER TABLE fee_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE pricing_windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE discount_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE pods ENABLE ROW LEVEL SECURITY;
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shelters ENABLE ROW LEVEL SECURITY;
ALTER TABLE shelter_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_signups ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE important_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_broadcasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_logs ENABLE ROW LEVEL SECURITY;

-- Helper function to get current member
CREATE OR REPLACE FUNCTION get_current_member_id()
RETURNS UUID AS $$
  SELECT id FROM members WHERE auth_user_id = auth.uid()
$$ LANGUAGE sql SECURITY DEFINER;

-- Helper function to check if current user is admin
CREATE OR REPLACE FUNCTION is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM members
    WHERE auth_user_id = auth.uid()
    AND role = 'admin'
  )
$$ LANGUAGE sql SECURITY DEFINER;

-- Fee tiers: read-only for all, write for admins
CREATE POLICY "fee_tiers_read" ON fee_tiers FOR SELECT USING (true);
CREATE POLICY "fee_tiers_admin" ON fee_tiers FOR ALL USING (is_admin());

-- Pricing windows: read-only for all, write for admins
CREATE POLICY "pricing_windows_read" ON pricing_windows FOR SELECT USING (true);
CREATE POLICY "pricing_windows_admin" ON pricing_windows FOR ALL USING (is_admin());

-- Discount codes: only admins can see codes
CREATE POLICY "discount_codes_admin" ON discount_codes FOR ALL USING (is_admin());

-- Pods: read for authenticated, write for admins
CREATE POLICY "pods_read" ON pods FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "pods_admin" ON pods FOR ALL USING (is_admin());

-- Members: users can read/update own, admins can do all
CREATE POLICY "members_read_own" ON members FOR SELECT
  USING (auth_user_id = auth.uid() OR is_admin());
CREATE POLICY "members_update_own" ON members FOR UPDATE
  USING (auth_user_id = auth.uid())
  WITH CHECK (auth_user_id = auth.uid());
CREATE POLICY "members_admin" ON members FOR ALL USING (is_admin());
CREATE POLICY "members_insert" ON members FOR INSERT WITH CHECK (true);

-- Applications: users can read/update own, admins can do all
CREATE POLICY "applications_read_own" ON applications FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "applications_insert_own" ON applications FOR INSERT
  WITH CHECK (member_id = get_current_member_id());
CREATE POLICY "applications_admin" ON applications FOR ALL USING (is_admin());

-- Payments: users can read own, admins can do all
CREATE POLICY "payments_read_own" ON payments FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "payments_admin" ON payments FOR ALL USING (is_admin());

-- Shelters: read for authenticated, owners can update own, admins can do all
CREATE POLICY "shelters_read" ON shelters FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shelters_owner" ON shelters FOR UPDATE
  USING (owner_member_id = get_current_member_id());
CREATE POLICY "shelters_insert" ON shelters FOR INSERT
  WITH CHECK (owner_member_id = get_current_member_id() OR is_admin());
CREATE POLICY "shelters_admin" ON shelters FOR ALL USING (is_admin());

-- Shelter assignments: read for authenticated, write for admins and shelter owners
CREATE POLICY "shelter_assignments_read" ON shelter_assignments FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shelter_assignments_admin" ON shelter_assignments FOR ALL USING (is_admin());

-- Shift types: read for all
CREATE POLICY "shift_types_read" ON shift_types FOR SELECT USING (true);
CREATE POLICY "shift_types_admin" ON shift_types FOR ALL USING (is_admin());

-- Shifts: read for authenticated, write for admins
CREATE POLICY "shifts_read" ON shifts FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "shifts_admin" ON shifts FOR ALL USING (is_admin());

-- Shift signups: users can manage own, admins can do all
CREATE POLICY "shift_signups_read" ON shift_signups FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "shift_signups_own" ON shift_signups FOR INSERT
  WITH CHECK (member_id = get_current_member_id());
CREATE POLICY "shift_signups_delete_own" ON shift_signups FOR DELETE
  USING (member_id = get_current_member_id());
CREATE POLICY "shift_signups_admin" ON shift_signups FOR ALL USING (is_admin());

-- Documents: read for authenticated, write for admins
CREATE POLICY "documents_read" ON documents FOR SELECT
  USING (auth.uid() IS NOT NULL);
CREATE POLICY "documents_admin" ON documents FOR ALL USING (is_admin());

-- Document signatures: users can read/create own
CREATE POLICY "document_signatures_read" ON document_signatures FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "document_signatures_insert" ON document_signatures FOR INSERT
  WITH CHECK (member_id = get_current_member_id());
CREATE POLICY "document_signatures_admin" ON document_signatures FOR ALL USING (is_admin());

-- Document reminders: admins only
CREATE POLICY "document_reminders_admin" ON document_reminders FOR ALL USING (is_admin());

-- Important dates: read for authenticated, write for admins
CREATE POLICY "important_dates_read" ON important_dates FOR SELECT
  USING (auth.uid() IS NOT NULL AND is_visible = true);
CREATE POLICY "important_dates_admin" ON important_dates FOR ALL USING (is_admin());

-- Camp history: users can manage own
CREATE POLICY "camp_history_read" ON camp_history FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "camp_history_own" ON camp_history FOR ALL
  USING (member_id = get_current_member_id());
CREATE POLICY "camp_history_admin" ON camp_history FOR ALL USING (is_admin());

-- Email broadcasts: admins only
CREATE POLICY "email_broadcasts_admin" ON email_broadcasts FOR ALL USING (is_admin());

-- Email logs: users can read own, admins can do all
CREATE POLICY "email_logs_read_own" ON email_logs FOR SELECT
  USING (member_id = get_current_member_id() OR is_admin());
CREATE POLICY "email_logs_admin" ON email_logs FOR ALL USING (is_admin());

-- Webhook logs: admins only
CREATE POLICY "webhook_logs_admin" ON webhook_logs FOR ALL USING (is_admin());
