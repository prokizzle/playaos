import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "@/types/database";

import { getSupabasePublishableKey, getSupabaseUrl } from "./env";

const supabaseUrl = getSupabaseUrl();
const supabaseAnonKey = getSupabasePublishableKey();

// Cookie domain for cross-subdomain auth. Set NEXT_PUBLIC_COOKIE_DOMAIN (e.g. ".example.com") when needed.
const cookieDomain = typeof process.env.NEXT_PUBLIC_COOKIE_DOMAIN === "string" && process.env.NEXT_PUBLIC_COOKIE_DOMAIN.trim()
  ? process.env.NEXT_PUBLIC_COOKIE_DOMAIN.trim()
  : undefined;

export function createClient() {
  return createBrowserClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookieOptions:
      cookieDomain ?
        { domain: cookieDomain, sameSite: "none" as const, secure: true }
      : { sameSite: "none" as const, secure: true },
  });
}
