-- camp_settings: switch from a key-only primary key to a composite (org_id, key)
-- so the same setting key (e.g. auth_google_sign_in_enabled) can be stored per-org.
-- Without this, per-org sign-in toggles collide across tenants.

-- Drop the existing key-only primary key.
ALTER TABLE public.camp_settings DROP CONSTRAINT camp_settings_pkey;

-- org_id is already NOT NULL; add the composite primary key.
ALTER TABLE public.camp_settings ADD PRIMARY KEY (org_id, key);
