"use client";

import { createBrowserClient } from "@supabase/ssr";

import { getSupabaseCookieOptions, getSupabasePublishableKey, getSupabaseUrl } from "./env";

export function createBrowserSupabaseClient() {
  return createBrowserClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookieOptions: getSupabaseCookieOptions(),
    // The SSO callback page calls exchangeCodeForSession() explicitly. Leaving
    // detectSessionInUrl on makes the client auto-exchange the ?code= on init,
    // consuming the PKCE verifier before the explicit call runs ("PKCE code
    // verifier not found in storage"). Disable it so the explicit exchange owns it.
    auth: { detectSessionInUrl: false },
  });
}
