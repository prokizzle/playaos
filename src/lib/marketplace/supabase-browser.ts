"use client";

import { type CookieOptionsWithName, createBrowserClient } from "@supabase/ssr";

// Browser Supabase client for the public marketplace post/reply flow. Cookie
// options match the auth app's (apps/auth/src/lib/supabase/env.ts) so the
// `.{BASE_DOMAIN}`-scoped session set by auth.playaos.app is readable here on
// playaos.app (the marketing host).

// Strip any :port and validate to a bare hostname, mirroring the auth app.
function validatedBaseDomain(): string | null {
  const raw = process.env.NEXT_PUBLIC_BASE_DOMAIN;
  if (!raw) return null;
  const baseDomain = raw.replace(/:\d+$/, "");
  if (!/^[a-z0-9.-]+$/i.test(baseDomain)) {
    throw new Error("NEXT_PUBLIC_BASE_DOMAIN must be a bare hostname");
  }
  return baseDomain;
}

function cookieOptions(): CookieOptionsWithName {
  const base = { path: "/", sameSite: "lax" as const };
  const baseDomain = validatedBaseDomain();
  // Local dev runs over http where Secure cookies are dropped; real domains get
  // `.{domain}` + Secure (must match the auth app, or @supabase/ssr writes a
  // conflicting cookie and can't read the shared session).
  if (!baseDomain || baseDomain === "localhost" || baseDomain.endsWith(".localhost")) return base;
  return { ...base, domain: `.${baseDomain}`, secure: true };
}

export function createMarketplaceSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) are required",
    );
  }
  return createBrowserClient(url, key, { cookieOptions: cookieOptions() });
}
