-- PLA-394: Add allowed_embed_origins to camp_keys.
-- Restricts which origins can receive embed auth tokens via postMessage.
-- NULL = allowlist not yet configured (MVP gate — tokens will not be issued
-- without an explicit origin allowlist entry).

ALTER TABLE camp_keys
  ADD COLUMN IF NOT EXISTS allowed_embed_origins text[] DEFAULT NULL;
