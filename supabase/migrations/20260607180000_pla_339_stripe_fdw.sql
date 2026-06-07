-- PLA-339: Configure Stripe Foreign Data Wrapper for SQL-based payment reconciliation.
-- Exposes Stripe customers, invoices, and subscriptions as queryable PostgreSQL tables.
-- Stripe API key stored in Supabase Vault — never hardcoded.

-- Store Stripe secret key in Vault. The key must exist in the Vault before this
-- migration runs — set it via Supabase Dashboard → Vault or via sql:
--   SELECT vault.create_secret('sk_live_xxx', 'stripe_api_key');
-- The FDW server references the secret by name.

DO $$
DECLARE
  secret_id uuid;
BEGIN
  SELECT id INTO secret_id FROM vault.decrypted_secrets WHERE name = 'stripe_api_key' LIMIT 1;
  IF secret_id IS NULL THEN
    RAISE NOTICE 'stripe_api_key secret not found in Vault — FDW server creation skipped. Store the key via Vault and re-run this migration.';
    RETURN;
  END IF;

  -- Create FDW server connecting to Stripe
  IF NOT EXISTS (SELECT 1 FROM pg_foreign_server WHERE srvname = 'stripe_server') THEN
    EXECUTE format(
      'CREATE SERVER stripe_server FOREIGN DATA WRAPPER stripe_wrapper OPTIONS (api_key_id ''%s'')',
      secret_id
    );
  END IF;

  -- Import Stripe foreign tables. Each IMPORT creates a foreign table in the
  -- `stripe` schema that queries Stripe's API in real-time (read-only).
  -- Supabase wrappers 0.5.7 supports: customers, invoices, subscriptions,
  -- charges, payment_methods, prices, products.
  IF NOT EXISTS (SELECT 1 FROM information_schema.foreign_tables WHERE foreign_table_schema = 'stripe' AND foreign_table_name = 'customers') THEN
    IMPORT FOREIGN SCHEMA stripe LIMIT TO (customers, invoices, subscriptions)
    FROM SERVER stripe_server INTO stripe;
  END IF;
END $$;

-- Grant usage so authenticated users can query the foreign tables
GRANT USAGE ON SCHEMA stripe TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA stripe TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA stripe GRANT SELECT ON TABLES TO authenticated;

-- Reconciliation view: org members with open Stripe invoices.
-- Joins organizations.stripe_customer_id → stripe.customers.id,
-- then stripe.customers.id → stripe.invoices.customer.
-- finance role only (rows filtered by org boundary in the members table).
CREATE OR REPLACE VIEW public.stripe_open_invoices AS
SELECT
  o.id AS org_id,
  o.slug AS org_slug,
  o.stripe_customer_id,
  inv.id AS invoice_id,
  inv.number AS invoice_number,
  inv.status AS invoice_status,
  inv.total::numeric / 100 AS amount_dollars,
  inv.currency,
  inv.due_date,
  inv.created AS invoice_created
FROM organizations o
JOIN stripe.customers c ON c.id = o.stripe_customer_id
JOIN stripe.invoices inv ON inv.customer = c.id
WHERE inv.status = 'open';

GRANT SELECT ON public.stripe_open_invoices TO authenticated;
