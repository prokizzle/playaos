import type { CookieOptionsWithName } from "@supabase/ssr";

export function getSupabaseUrl(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!value) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required");
  return value;
}

export function getSupabasePublishableKey(): string {
  const value = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!value) {
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY is required");
  }
  return value;
}

function getValidatedBaseDomain(): string | null {
  const rawBaseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN;
  if (!rawBaseDomain) return null;
  const baseDomain = rawBaseDomain.replace(/:\d+$/, "");
  if (!/^[a-z0-9.-]+$/i.test(baseDomain)) {
    throw new Error("NEXT_PUBLIC_BASE_DOMAIN must be a bare hostname");
  }
  return baseDomain;
}

export function getSupabaseCookieOptions(): CookieOptionsWithName {
  const baseOptions = { path: "/", sameSite: "lax" as const };
  const baseDomain = getValidatedBaseDomain();
  if (!baseDomain || baseDomain === "localhost" || baseDomain.endsWith(".localhost")) {
    // Local dev runs over http, where Secure cookies would be dropped.
    return baseOptions;
  }
  // `.local` (RFC 6761) is used for multi-app HTTP e2e/CI without Caddy.
  // Share across subdomains but omit Secure so Chromium keeps the cookie on
  // http://*.playaos.local:<port>. Production HTTPS still uses Secure below.
  if (baseDomain.endsWith(".local")) {
    return { ...baseOptions, domain: `.${baseDomain}` };
  }
  // Production is HTTPS on a real domain. Mark the cookies Secure: browsers
  // drop non-Secure cookies across cross-site redirects (and Safari ITP
  // requires Secure), which loses the PKCE code_verifier on the OAuth round
  // trip (login → provider → /sso-callback) — see PLAYAOS-AUTH-2/3/4/5.
  return { ...baseOptions, domain: `.${baseDomain}`, secure: true };
}
