-- PLA-490 (Phase 1a, T4): per-camp branding columns for auth.playaos.app.
--
-- These columns drive the login UI at /c/{slug}/login. Logo and primary color
-- map to BrandingProps consumed by the auth-app layout. Custom-domain is a
-- branding-only convenience (it does NOT solve cookie sharing — see ADR-014).
ALTER TABLE organizations ADD COLUMN auth_logo_url text;
ALTER TABLE organizations ADD COLUMN auth_primary_color text;
ALTER TABLE organizations ADD COLUMN auth_legal_copy text;
ALTER TABLE organizations ADD COLUMN auth_custom_domain text UNIQUE;
ALTER TABLE organizations ADD COLUMN auth_show_powered_by boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN organizations.auth_logo_url IS 'Per-camp branding logo for auth.playaos.app login pages.';
COMMENT ON COLUMN organizations.auth_primary_color IS 'Per-camp primary accent for auth.playaos.app login pages (CSS color).';
COMMENT ON COLUMN organizations.auth_legal_copy IS 'Optional per-camp ToS/legal text rendered under the login form.';
COMMENT ON COLUMN organizations.auth_custom_domain IS 'Optional CNAME like auth.example.org. Branding-only; does not solve cookie sharing.';
COMMENT ON COLUMN organizations.auth_show_powered_by IS 'When true, the auth-app footer shows "Powered by PlayaOS".';
