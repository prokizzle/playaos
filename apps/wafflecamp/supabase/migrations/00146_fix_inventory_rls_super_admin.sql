-- Fix inventory RLS policies to include super_admin role
-- (00043 only checked role = 'admin', missing super_admin)

DROP POLICY IF EXISTS "Admins can manage inventory" ON inventory_items;
CREATE POLICY "Admins can manage inventory"
  ON inventory_items
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "Members can view inventory" ON inventory_items;
CREATE POLICY "Members can view inventory"
  ON inventory_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('member', 'admin', 'super_admin')
    )
  );

DROP POLICY IF EXISTS "Admins can manage inventory transactions" ON inventory_transactions;
CREATE POLICY "Admins can manage inventory transactions"
  ON inventory_transactions
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM profiles
      WHERE profiles.id = auth.uid()
      AND profiles.role IN ('admin', 'super_admin')
    )
  );
