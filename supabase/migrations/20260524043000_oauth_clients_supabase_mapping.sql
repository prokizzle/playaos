ALTER TABLE public.oauth_clients
  ADD COLUMN IF NOT EXISTS supabase_client_id text,
  ADD COLUMN IF NOT EXISTS client_secret_ref text;

CREATE UNIQUE INDEX IF NOT EXISTS oauth_clients_supabase_client_id_key
  ON public.oauth_clients USING btree (supabase_client_id)
  WHERE supabase_client_id IS NOT NULL;

ALTER TABLE public.oauth_clients
  DROP CONSTRAINT IF EXISTS oauth_clients_check;

ALTER TABLE public.oauth_clients
  ADD CONSTRAINT oauth_clients_check CHECK (
    (
      type = 'public'
      AND client_secret_hash IS NULL
      AND client_secret_ref IS NULL
    )
    OR (
      type = 'confidential'
      AND (
        client_secret_hash IS NOT NULL
        OR client_secret_ref IS NOT NULL
      )
    )
  );

COMMENT ON COLUMN public.oauth_clients.supabase_client_id IS
  'Supabase OAuth Server client_id issued by the Supabase OAuth Admin API.';

COMMENT ON COLUMN public.oauth_clients.client_secret_ref IS
  'Reference to the confidential client secret storage location. The raw secret is not stored in this table.';
