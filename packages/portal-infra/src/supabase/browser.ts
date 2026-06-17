import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Browser-side Supabase client (anon key).
 *
 * Used for Realtime subscriptions and client-side Storage uploads.
 * Database queries still go through server actions → Drizzle.
 *
 * Memoized as a singleton. Creating a new client per call (e.g. once per
 * mounted realtime hook) spawns multiple GoTrueClient instances that share the
 * `sb-<ref>-auth-token` storage key and contend on the `navigator.locks` auth
 * refresh lock — surfacing as "Multiple GoTrueClient instances detected" plus a
 * console-flooding refresh loop that can lock up the page.
 *
 * Auth persistence is disabled: the user session is owned by the @supabase/ssr
 * cookie client, so this realtime/storage client never needs its own
 * GoTrueClient lock or token-refresh timer.
 */
let browserClient: SupabaseClient | null = null;

export function createBrowserSupabaseClient(): SupabaseClient {
  if (browserClient) return browserClient;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Prefer the publishable key, falling back to the legacy anon key — matches
  // the rest of the repo (e.g. the portal middleware).
  const apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !apiKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) must be set",
    );
  }

  browserClient = createClient(supabaseUrl, apiKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return browserClient;
}
