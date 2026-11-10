import "server-only";

import { cookies } from "next/headers";

import type { SupabaseCacheHeaders } from "@playa-os/shared/supabase-cache-headers";
import { withFetchTimeout } from "@playa-os/shared/supabase-timeout";
import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";

import { getSupabaseCookieOptions, getSupabasePublishableKey, getSupabaseUrl } from "./env";

export interface ServerSupabaseClientOptions {
  /**
   * Receives the cache headers `@supabase/ssr` hands `setAll` (playa-0i3qp.11.92).
   * A Route Handler that builds its own response passes one and applies it to that
   * response; pages and Server Actions leave it out.
   */
  cacheHeaders?: SupabaseCacheHeaders;
}

export async function createServerSupabaseClient(options: ServerSupabaseClientOptions = {}) {
  const cookieStore = await cookies();

  return createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    global: { fetch: withFetchTimeout() },
    cookieOptions: getSupabaseCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet, headers) {
        options.cacheHeaders?.record(headers);
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot write cookies. Server Actions and Route
          // Handlers can; read-only callers still get the current session.
        }
      },
    },
  });
}

export async function getSupabaseUser(): Promise<User | null> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error) return null;
  return user;
}
