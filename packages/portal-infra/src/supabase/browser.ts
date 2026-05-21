import { createClient } from "@supabase/supabase-js";

/**
 * Browser-side Supabase client (anon key).
 *
 * Used for Realtime subscriptions and client-side Storage uploads.
 * Database queries still go through server actions → Drizzle.
 */
export function createBrowserSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set");
  }

  return createClient(supabaseUrl, anonKey);
}
