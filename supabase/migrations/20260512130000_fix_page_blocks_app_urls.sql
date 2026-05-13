-- Replace hardcoded prod app URLs in global page_blocks rows with the
-- {APP_URL} placeholder. The marketing app resolves this token at build
-- time using the APP_URL env var, keeping seeded content environment-agnostic.
UPDATE "public"."page_blocks"
SET blocks = replace(blocks::text, 'https://app.playaos.app', '{APP_URL}')::jsonb
WHERE org_id IS NULL
  AND blocks::text LIKE '%https://app.playaos.app%';
