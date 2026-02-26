-- Fix shifts RLS policy to explicitly include WITH CHECK for INSERT operations
-- This ensures admins can create shifts via bulk insert

DROP POLICY IF EXISTS "shifts_admin" ON shifts;

CREATE POLICY "shifts_admin" ON shifts
FOR ALL
USING (is_admin())
WITH CHECK (is_admin());
