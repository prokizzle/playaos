-- PLA-1000: defence-in-depth for marketplace table grants.
--
-- `20260627151621_marketplace_listings_schema.sql` did REVOKE SELECT then a
-- column GRANT SELECT (omitting reply_email). That left INSERT/UPDATE/DELETE intact.
--
-- Correct form: REVOKE ALL, then re-grant only what each role needs. Authenticated
-- owners still need INSERT/UPDATE/DELETE so the existing write policies can fire;
-- anon gets SELECT only (and never `reply_email`). Sibling tables in the same
-- migration get the same treatment.
--
-- Also adds `scope` / `org_id` (PLA-873) to the listings column SELECT list — those
-- columns were added after the original GRANT and were therefore unreadable via the
-- publishable key.

-- ── listings ────────────────────────────────────────────────────────────────
REVOKE ALL ON public.listings FROM anon, authenticated;
GRANT SELECT (
  id, user_id, category, subcategory, title, body, price, location, status,
  scope, org_id, created_at, updated_at, search_vector
) ON public.listings TO anon, authenticated;
-- Owner writes (RLS still scopes rows to current_supabase_user_id()).
GRANT INSERT, UPDATE, DELETE ON public.listings TO authenticated;

-- ── listing_images ──────────────────────────────────────────────────────────
REVOKE ALL ON public.listing_images FROM anon, authenticated;
GRANT SELECT ON public.listing_images TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.listing_images TO authenticated;

-- ── listing_flags (moderation — authenticated only) ─────────────────────────
REVOKE ALL ON public.listing_flags FROM anon, authenticated;
GRANT SELECT, INSERT ON public.listing_flags TO authenticated;

-- ── listing_replies (contact events — authenticated only) ───────────────────
REVOKE ALL ON public.listing_replies FROM anon, authenticated;
GRANT SELECT, INSERT ON public.listing_replies TO authenticated;
