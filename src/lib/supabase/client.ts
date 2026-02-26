import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "@/types/database";

import { getSupabasePublishableKey, getSupabaseUrl } from "./env";

const supabaseUrl = getSupabaseUrl();
const supabaseAnonKey = getSupabasePublishableKey();

// Cookie domain for cross-subdomain auth (e.g., app.wafflecamp.com <-> camp-list.example.com)
const isProduction =
  typeof window !== "undefined" &&
  process.env.NODE_ENV === "production" &&
  window.location.hostname.endsWith(".wafflecamp.com");

export function createClient() {
  return createBrowserClient<Database>(supabaseUrl, supabaseAnonKey, {
    // SameSite=None; Secure so auth works in Storyblok Visual Editor iframe (cross-origin).
    cookieOptions: isProduction
      ? { domain: ".wafflecamp.com", sameSite: "none" as const, secure: true }
      : { sameSite: "none" as const, secure: true },
  });
}
