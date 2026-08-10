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
  const rawBaseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN?.trim();
  let baseDomain: string | undefined;
  if (rawBaseDomain) {
    try {
      baseDomain = new URL(rawBaseDomain.includes("://") ? rawBaseDomain : `https://${rawBaseDomain}`).hostname;
    } catch {
      throw new Error("NEXT_PUBLIC_BASE_DOMAIN must be a valid hostname or URL");
    }
  }
  const baseOptions = { path: "/", sameSite: "lax" as const };
  if (!baseDomain || baseDomain === "localhost" || baseDomain.endsWith(".localhost")) return baseOptions;
  // Match auth: share across subdomains; Secure only on real HTTPS hosts.
  // `.local` HTTP e2e/CI would drop Secure cookies (NODE_ENV=production on `next start`).
  const secure = process.env.NODE_ENV === "production" && !baseDomain.endsWith(".local");
  return { ...baseOptions, domain: `.${baseDomain}`, ...(secure ? { secure: true } : {}) };
}
