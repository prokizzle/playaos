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
    return baseOptions;
  }
  return { ...baseOptions, domain: `.${baseDomain}` };
}
