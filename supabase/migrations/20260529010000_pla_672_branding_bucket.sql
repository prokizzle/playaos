-- PLA-672: public storage bucket for platform org branding images.
--
-- The org settings branding form now uploads logo / hero / auth-logo images
-- instead of accepting raw URLs. Uploads go to this bucket via the
-- service-role client (bypasses RLS), and the resulting public URL is stored
-- on organizations.logo_url / hero_url / auth_logo_url. Public so getPublicUrl
-- can serve the images on the auth + portal surfaces without signed URLs.

INSERT INTO storage.buckets (id, name, public)
VALUES ('branding', 'branding', true)
ON CONFLICT (id) DO UPDATE SET public = true;
