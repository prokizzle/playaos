-- Rewrite stale profile_photo_path URLs from the retired custom domain
-- (auth.wafflecamp.com) to the canonical Supabase project host.
-- The custom domain add-on was removed when Supabase Pro was canceled, so
-- TLS handshakes to auth.wafflecamp.com now fail and inline photo previews
-- break. The underlying objects still exist in the photos bucket.

UPDATE profiles
SET profile_photo_path = REPLACE(
    profile_photo_path,
    'https://auth.wafflecamp.com',
    'https://exampleprojectrefbbb.supabase.co'
)
WHERE profile_photo_path LIKE 'https://auth.wafflecamp.com/%';
