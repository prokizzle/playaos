import "server-only";

import { cookies } from "next/headers";

import { createServerClient } from "@supabase/ssr";

import { getSupabaseCookieOptions, getSupabasePublishableKey, getSupabaseUrl } from "./supabase-env";

export async function createServerSupabaseClient() {
  const cookieStore = await cookies();

  return createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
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
        } catch (error) {
          // Middleware refreshes sessions; Server Components cannot write cookies.
          if (error instanceof Error && error.message.toLowerCase().includes("cookies can only be modified")) {
            return;
          }
          throw error;
        }
      },
    },
  });
}
