import "server-only";

import { cookies } from "next/headers";

import { withFetchTimeout } from "@playa-os/shared/supabase-timeout";
import { createServerClient } from "@supabase/ssr";

import { getSupabaseCookieOptions, getSupabasePublishableKey, getSupabaseUrl } from "./supabase-env";

export async function createServerSupabaseClient() {
  const cookieStore = await cookies();

  return createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    global: { fetch: withFetchTimeout() },
    cookieOptions: getSupabaseCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies. Middleware refreshes the
          // session; Server Actions and Route Handlers can write updates.
        }
      },
    },
  });
}
