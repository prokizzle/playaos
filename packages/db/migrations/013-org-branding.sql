ALTER TABLE organizations
  ADD COLUMN logo_url text,
  ADD COLUMN hero_url text,
  ADD COLUMN tagline text,
  ADD COLUMN description text;

COMMENT ON COLUMN organizations.logo_url IS 'R2 public URL for camp logo (overrides DEFAULT_CAMP_ASSETS.icon)';
COMMENT ON COLUMN organizations.hero_url IS 'R2 public URL for camp hero image (overrides DEFAULT_CAMP_ASSETS.campPhoto)';
COMMENT ON COLUMN organizations.tagline IS 'Short tagline shown on landing page';
COMMENT ON COLUMN organizations.description IS 'Landing page description paragraph';
