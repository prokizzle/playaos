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

  const baseOptions = { path: "/", sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" };
  if (!baseDomain || baseDomain === "localhost" || baseDomain.endsWith(".localhost")) return baseOptions;
  return { ...baseOptions, domain: `.${baseDomain}` };
}
