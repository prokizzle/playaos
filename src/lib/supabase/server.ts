import { cookies } from "next/headers";

import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

import { getSupabasePublishableKey, getSupabaseServiceRoleKey, getSupabaseUrl } from "./env";

const supabaseUrl = getSupabaseUrl();
const supabaseAnonKey = getSupabasePublishableKey();

// Cookie domain for cross-subdomain auth (e.g., app.wafflecamp.com <-> camp-list.example.com)
const cookieDomain = process.env.NODE_ENV === "production" ? ".wafflecamp.com" : undefined;

// SameSite=None; Secure so auth works in Storyblok Visual Editor iframe (cross-origin).
const cookieOptionsSameSite = { sameSite: "none" as const, secure: true };

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...options,
              domain: cookieDomain,
              ...cookieOptionsSameSite,
            });
          }
        } catch {
          // Called from Server Component
        }
      },
    },
  });
}

/**
 * Creates a Supabase client with service role privileges.
 * This bypasses RLS and should only be used in trusted server contexts.
 */
export function createServiceClient() {
  const serviceUrl = getSupabaseUrl();
  const serviceRoleKey = getSupabaseServiceRoleKey();

  if (!serviceUrl) throw new Error("SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL is required");
  if (!serviceRoleKey) throw new Error("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required");

  return createSupabaseClient<Database>(serviceUrl, serviceRoleKey);
}
