import { createClient } from "@supabase/supabase-js";

import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/supabase/env";

/**
 * Creates an **untyped** Supabase client authenticated with the given JWT.
 *
 * The bm_* tables (migration 00234) are not yet in the generated Database type.
 * This helper avoids type errors when querying those tables.  Once `pnpm db:types`
 * regenerates types with the bm_* tables present, callers can switch back to the
 * typed client returned by `getAuthenticatedUser()` and this file can be removed.
 */
export function createBmClient(token: string) {
  const supabaseUrl = getSupabaseUrl();
  const supabaseAnonKey = getSupabasePublishableKey();

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Missing Supabase URL or anon key — cannot create BM client");
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
}
