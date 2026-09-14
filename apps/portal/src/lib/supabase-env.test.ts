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
  it("falls back to the Supabase anon key", () => {
    unsetEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");

    expect(getSupabasePublishableKey()).toBe("anon-key");
  });
});

describe("getSupabaseCookieOptions", () => {
  it("defaults to the production parent domain with Secure when unset", () => {
    unsetEnv("NEXT_PUBLIC_BASE_DOMAIN");
    vi.stubEnv("NODE_ENV", "production");

    expect(getSupabaseCookieOptions()).toEqual({
      path: "/",
      sameSite: "lax",
      domain: ".playaos.app",
      secure: true,
    });
  });

  it("does not set a cookie domain for localhost dev", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "localhost");

    expect(getSupabaseCookieOptions()).toEqual({ path: "/", sameSite: "lax" });
  });

  // The dev default carries a port; a cookie domain of ".localhost:3200" is rejected by browsers.
  it("does not set a cookie domain for localhost with a port", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "localhost:3200");

    expect(getSupabaseCookieOptions()).toEqual({ path: "/", sameSite: "lax" });
  });

  it("strips the port from a parent domain before scoping the cookie", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.local:3001");
    vi.stubEnv("NODE_ENV", "production");

    expect(getSupabaseCookieOptions()).toEqual({ path: "/", sameSite: "lax", domain: ".playaos.local" });
  });

  it("accepts a full URL and extracts the hostname", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "https://playaos.app");
    vi.stubEnv("NODE_ENV", "production");

    expect(getSupabaseCookieOptions()).toEqual({ path: "/", sameSite: "lax", domain: ".playaos.app", secure: true });
  });

  it("rejects malformed base domains instead of creating broad cookies", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "https://");

    expect(() => getSupabaseCookieOptions()).toThrow("NEXT_PUBLIC_BASE_DOMAIN must be a valid hostname or URL");
  });

  it("scopes camp portal cookies to the configured parent domain without Secure on .local", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.local");
    vi.stubEnv("NODE_ENV", "production");

    expect(getSupabaseCookieOptions()).toEqual({
      path: "/",
      sameSite: "lax",
      domain: ".playaos.local",
    });
  });
});
