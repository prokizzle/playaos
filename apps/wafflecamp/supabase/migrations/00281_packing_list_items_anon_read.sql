-- Allow the `anon` role to read packing_list_items so the MCP
-- search_packing_list tool can operate without elevating to service role
-- credentials. The catalog is intentionally public — admins manage entries
-- via the existing "Admins can manage items" policy; reads via anon stay
-- read-only by definition (FOR SELECT, no write paths added).

CREATE POLICY "Anon can read items"
  ON public.packing_list_items
  FOR SELECT
  TO anon
  USING (true);
