import { cookies } from "next/headers";

import { withFetchTimeout } from "@playa-os/shared/supabase-timeout";
import { type CookieOptionsWithName, createServerClient } from "@supabase/ssr";

// Server-side Supabase client for the authed dashboard (RSC / server actions).
// Cookie options mirror the browser client + the auth app so the
// `.{BASE_DOMAIN}`-scoped session set by auth.playaos.app is readable here.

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
  if (!baseDomain || baseDomain === "localhost" || baseDomain.endsWith(".localhost")) return base;
  return { ...base, domain: `.${baseDomain}`, secure: true };
}

export async function createDashboardSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) are required",
    );
  }

  const cookieStore = await cookies();
  return createServerClient(url, key, {
    global: { fetch: withFetchTimeout() },
    cookieOptions: cookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        // A Server Component can't write cookies; token refresh would need
        // middleware or a route handler. Reading the shared (fresh) session is
        // enough for the dashboard. Only swallow the expected RSC error —
        // rethrow unexpected failures so they surface instead of silently
        // hiding a real cookie/config issue.
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch (err) {
          // Match case-insensitively: Next.js throws "Cookies can only be
          // modified in a Server Action or Route Handler." (capital C), which
          // the previous case-sensitive check missed — leaking the expected
          // RSC error to Sentry (PLA-931).
          const msg = (err instanceof Error ? err.message : "").toLowerCase();
          if (
            msg.includes("cookies can only be modified") ||
            msg.includes("cookies() can only be modified") ||
            msg.includes("static generation store")
          ) {
            // Expected: RSC render can't write cookies. Safe to ignore.
            return;
          }
          // Unexpected: cookie write failed in a Server Action / Route Handler.
          // Re-throw so the caller can handle rather than silently ignore.
          throw err;
        }
      },
    },
  });
}
