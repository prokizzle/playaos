-- PLA-438 / ADR-009: page_blocks table — persistence layer for the
-- block-canvas runtime. Single row per page, blocks stored as a jsonb
-- array. Two row classes:
--   * Global pages  → org_id IS NULL,  page_id = '{slug}'
--   * Org-scoped    → org_id = uuid,   page_id = '{orgId}/{slug}'
--
-- The text PRIMARY KEY (over a composite (org_id, slug)) keeps foreign
-- keys from future tables single-column and lets one URL helper handle
-- both row classes. The check constraint below enforces the namespacing
-- invariant at the DB layer.
--
-- Writes go through the server-side editor route under the service role
-- with application-layer admin checks (see ADR-009 §4). No RLS write
-- policies are defined — anon/authenticated direct writes are denied
-- because no `for insert/update/delete` policy exists.

CREATE TABLE page_blocks (
  page_id     text PRIMARY KEY,
  org_id      uuid REFERENCES organizations(id) ON DELETE CASCADE,
  blocks      jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,

  -- Namespacing invariant: page_id encodes whether the row is global or scoped.
  --   global  →  org_id IS NULL,     page_id has no '/' AND is non-empty (e.g. 'pricing')
  --   scoped  →  org_id IS NOT NULL, page_id starts with '{org_id}/' followed by ≥1 char
  -- The length checks reject empty slugs ('' for global, '{orgId}/' for scoped) which
  -- would otherwise satisfy the prefix tests but represent a degenerate row.
  CONSTRAINT page_blocks_global_or_scoped CHECK (
    (
      org_id IS NULL
      AND page_id !~ '/'
      AND length(page_id) > 0
    )
    OR (
      org_id IS NOT NULL
      AND page_id LIKE (org_id::text || '/%')
      AND length(page_id) > length(org_id::text) + 1
    )
  )
);

-- Partial index: powers admin "list all pages owned by org X" queries.
-- Global pages are looked up by exact page_id via the PK; no index needed.
CREATE INDEX page_blocks_org_id_idx ON page_blocks(org_id) WHERE org_id IS NOT NULL;

ALTER TABLE page_blocks ENABLE ROW LEVEL SECURITY;

-- Read: global pages are public — anonymous + authenticated reads allowed.
CREATE POLICY "page_blocks_read_global" ON page_blocks
  FOR SELECT
  USING (org_id IS NULL);

-- Read: org-scoped pages are visible to any authenticated user with a
-- profile in the matching org. Mirrors the api_keys_select pattern
-- (Clerk JWT → profile lookup → role gate).
CREATE POLICY "page_blocks_read_org" ON page_blocks
  FOR SELECT TO authenticated
  USING (
    org_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.clerk_user_id = (auth.jwt() ->> 'sub'::text)
        AND p.org_id = page_blocks.org_id
    )
  );

-- Writes: NO RLS write policies. Editor route uses the service role to
-- upsert rows after enforcing admin authorization at the application
-- layer. Adding write policies later (e.g. for client-driven realtime
-- co-edit) is a deliberate change, not a default.

-- Convenience trigger: keep updated_at fresh on every UPDATE.
CREATE OR REPLACE FUNCTION page_blocks_set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER page_blocks_updated_at_trigger
BEFORE UPDATE ON page_blocks
FOR EACH ROW EXECUTE FUNCTION page_blocks_set_updated_at();

COMMENT ON TABLE page_blocks IS
  'Persistence for the block-canvas runtime (ADR-009). page_id is text-PK encoding either a global slug (e.g. ''pricing'') or org-scoped path (e.g. ''{orgId}/dashboard''). Writes go through the server-side editor route under the service role; no RLS write policies.';
