/**
 * Supabase env vars. Prefer Vercel Supabase integration names:
 * - SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY
 * Legacy/custom names are fallbacks for local .env.
 *
 * NOTE: The Vercel Supabase integration sets SUPABASE_SECRET_KEY to an
 * sb_secret_* format key and SUPABASE_URL to a custom auth domain. These
 * work with the Supabase JS client but NOT for raw edge function fetch calls.
 * Use getSupabaseProjectUrl() and getSupabaseEdgeFunctionKey() for edge functions.
 */

/** URL: integration uses SUPABASE_URL; client bundle only has NEXT_PUBLIC_SUPABASE_URL. */
export function getSupabaseUrl(): string {
  return (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) ?? "";
}

/** Publishable/anon key: integration uses NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY / SUPABASE_PUBLISHABLE_KEY. */
export function getSupabasePublishableKey(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ""
  );
}

/**
 * Service role key for the Supabase JS client.
 * Prefers SUPABASE_SERVICE_ROLE_KEY (JWT) over SUPABASE_SECRET_KEY (integration format).
 * The JS client handles both formats internally.
 */
export function getSupabaseServiceRoleKey(): string | undefined {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
}

/**
 * Supabase project URL for edge function invocation.
 * The Vercel integration's SUPABASE_URL may point to a custom auth domain
 * (e.g., auth.wafflecamp.com) which doesn't serve edge functions.
 * NEXT_PUBLIC_SUPABASE_URL is the actual project URL (*.supabase.co).
 *
 * Note: In Docker/local setups, NEXT_PUBLIC_SUPABASE_URL is the public HTTPS
 * endpoint. Edge function calls use this URL directly (no internal rewrite).
 */
export function getSupabaseProjectUrl(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
}

/**
 * Supabase service role JWT for edge function invocation.
 * Edge functions require a JWT (eyJ*), not the Vercel integration's
 * sb_secret_* key. Returns undefined if no valid JWT is available.
 */
export function getSupabaseEdgeFunctionKey(): string | undefined {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!key) return undefined;
  // Only return keys that look like JWTs — sb_secret_* keys don't work with edge functions
  if (key.startsWith("eyJ")) return key;
  return undefined;
}
