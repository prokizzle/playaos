-- Fix all remaining RLS policies that check role = 'admin' without super_admin
-- Affects 15 policies across 10 tables from migrations 00041-00136

-- 00041: sap_allocations
DROP POLICY IF EXISTS "Admins can manage SAP allocations" ON sap_allocations;
CREATE POLICY "Admins can manage SAP allocations"
  ON sap_allocations
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00041: sap_assignments
DROP POLICY IF EXISTS "Admins can manage SAP assignments" ON sap_assignments;
CREATE POLICY "Admins can manage SAP assignments"
  ON sap_assignments
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00042: vendors
DROP POLICY IF EXISTS "Admins can manage vendors" ON vendors;
CREATE POLICY "Admins can manage vendors"
  ON vendors
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00042: vendor_payments
DROP POLICY IF EXISTS "Admins can manage vendor payments" ON vendor_payments;
CREATE POLICY "Admins can manage vendor payments"
  ON vendor_payments
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00042: budget_items
DROP POLICY IF EXISTS "Admins can manage budget items" ON budget_items;
CREATE POLICY "Admins can manage budget items"
  ON budget_items
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00044: tasks
DROP POLICY IF EXISTS "Admins can manage tasks" ON tasks;
CREATE POLICY "Admins can manage tasks"
  ON tasks
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00046: email_broadcast_recipients
DROP POLICY IF EXISTS "Admins can manage broadcast recipients" ON email_broadcast_recipients;
CREATE POLICY "Admins can manage broadcast recipients"
  ON email_broadcast_recipients
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00046: email_filter_presets (system presets readable by all, custom by admins)
DROP POLICY IF EXISTS "Filter presets access" ON email_filter_presets;
CREATE POLICY "Filter presets access"
  ON email_filter_presets
  FOR ALL
  TO authenticated
  USING (
    is_system = true OR
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00047: chat_groups
DROP POLICY IF EXISTS "Admins can manage chat groups" ON chat_groups;
CREATE POLICY "Admins can manage chat groups"
  ON chat_groups
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00047: phone_verifications
DROP POLICY IF EXISTS "Admins can view phone verifications" ON phone_verifications;
CREATE POLICY "Admins can view phone verifications"
  ON phone_verifications
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00047: chat_group_access_logs
DROP POLICY IF EXISTS "Admins can view access logs" ON chat_group_access_logs;
CREATE POLICY "Admins can view access logs"
  ON chat_group_access_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00048: caravans
DROP POLICY IF EXISTS "Admins can manage caravans" ON caravans;
CREATE POLICY "Admins can manage caravans"
  ON caravans
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00048: caravan_vehicles
DROP POLICY IF EXISTS "Admins can manage caravan vehicles" ON caravan_vehicles;
CREATE POLICY "Admins can manage caravan vehicles"
  ON caravan_vehicles
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00067: chat_group_invitations
DROP POLICY IF EXISTS "admins_manage_invitations" ON chat_group_invitations;
CREATE POLICY "admins_manage_invitations"
  ON chat_group_invitations
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

-- 00136: sap_day_allocations
DROP POLICY IF EXISTS "Admins can manage SAP day allocations" ON sap_day_allocations;
CREATE POLICY "Admins can manage SAP day allocations"
  ON sap_day_allocations
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );
