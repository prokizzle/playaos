"use client";

import { createBrowserClient } from "@supabase/ssr";

import { getSupabaseCookieOptions, getSupabasePublishableKey, getSupabaseUrl } from "./env";

export function createBrowserSupabaseClient() {
  return createBrowserClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookieOptions: getSupabaseCookieOptions(),
  });
}
