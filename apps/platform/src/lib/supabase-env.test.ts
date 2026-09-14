// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";

import { getSupabaseCookieOptions, getSupabasePublishableKey, getSupabaseUrl } from "./supabase-env";

// Unset through stubEnv so vi.unstubAllEnvs() restores any value the environment already had.
function unsetEnv(...names: string[]) {
  for (const name of names) {
    vi.stubEnv(name, undefined);
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getSupabaseUrl", () => {
  it("returns the configured Supabase URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");

    expect(getSupabaseUrl()).toBe("https://project.supabase.co");
  });

  it("throws when the Supabase URL is missing", () => {
    unsetEnv("NEXT_PUBLIC_SUPABASE_URL");

    expect(() => getSupabaseUrl()).toThrow("NEXT_PUBLIC_SUPABASE_URL is required");
  });
});

describe("getSupabasePublishableKey", () => {
  it("prefers the publishable key over the legacy anon key", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable-key");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");

    expect(getSupabasePublishableKey()).toBe("publishable-key");
  });

  it("falls back to the Supabase anon key", () => {
    unsetEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");

    expect(getSupabasePublishableKey()).toBe("anon-key");
  });

  it("mentions both supported environment variables when missing", () => {
    unsetEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY");

    expect(() => getSupabasePublishableKey()).toThrow(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY is required",
    );
  });
});

describe("getSupabaseCookieOptions", () => {
  it("omits domain and Secure when NEXT_PUBLIC_BASE_DOMAIN is unset", () => {
    unsetEnv("NEXT_PUBLIC_BASE_DOMAIN");

    expect(getSupabaseCookieOptions()).toEqual({ path: "/", sameSite: "lax" });
  });

  it("scopes production cookies to the parent domain and marks them Secure", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    vi.stubEnv("NODE_ENV", "production");

    expect(getSupabaseCookieOptions()).toEqual({
      path: "/",
      sameSite: "lax",
      domain: ".playaos.app",
      secure: true,
    });
  });

  it("accepts a full URL and extracts the hostname", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "https://playaos.app");
    vi.stubEnv("NODE_ENV", "production");

    expect(getSupabaseCookieOptions()).toEqual({
      path: "/",
      sameSite: "lax",
      domain: ".playaos.app",
      secure: true,
    });
  });

  it("does not set a cookie domain for localhost dev", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "localhost:3200");

    expect(getSupabaseCookieOptions()).toEqual({ path: "/", sameSite: "lax" });
  });

  it("scopes .local cookies to the parent domain without Secure for HTTP e2e", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.local");
    vi.stubEnv("NODE_ENV", "production");

    expect(getSupabaseCookieOptions()).toEqual({
      path: "/",
      sameSite: "lax",
      domain: ".playaos.local",
    });
  });

  it("omits Secure in non-production even on a real domain", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    vi.stubEnv("NODE_ENV", "development");

    expect(getSupabaseCookieOptions()).toEqual({
      path: "/",
      sameSite: "lax",
      domain: ".playaos.app",
    });
  });

  it("rejects malformed base domains instead of creating broad cookies", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "not a valid host");

    expect(() => getSupabaseCookieOptions()).toThrow("NEXT_PUBLIC_BASE_DOMAIN must be a valid hostname or URL");
  });
});
