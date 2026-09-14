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

export function getSupabaseCookieOptions(): CookieOptionsWithName {
  // Reduce the setting to a bare hostname, as platform does. A cookie `domain` may not carry a
  // port or scheme, so the dev default "localhost:3200" must hit the localhost branch below
  // instead of producing ".localhost:3200", which browsers reject.
  const rawBaseDomain = (process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app").trim();
  let baseDomain = "";
  if (rawBaseDomain) {
    try {
      baseDomain = new URL(rawBaseDomain.includes("://") ? rawBaseDomain : `https://${rawBaseDomain}`).hostname;
    } catch {
      throw new Error("NEXT_PUBLIC_BASE_DOMAIN must be a valid hostname or URL");
    }
  }
  const baseOptions = { path: "/", sameSite: "lax" as const };
  if (!baseDomain || baseDomain === "localhost" || baseDomain.endsWith(".localhost")) return baseOptions;
  // Match platform/auth: Secure only on real HTTPS hosts.
  // `.local` HTTP e2e/CI would drop Secure cookies (NODE_ENV=production on `next start`).
  const secure = process.env.NODE_ENV === "production" && !baseDomain.endsWith(".local");
  return { ...baseOptions, domain: `.${baseDomain}`, ...(secure ? { secure: true } : {}) };
}
