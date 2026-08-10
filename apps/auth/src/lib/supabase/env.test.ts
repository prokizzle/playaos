// @vitest-environment node

import { afterEach, describe, expect, it, vi } from "vitest";

import { getSupabaseCookieOptions, getSupabasePublishableKey } from "./env";

describe("getSupabasePublishableKey", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("falls back to the Supabase anon key", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined as unknown as string);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");

    expect(getSupabasePublishableKey()).toBe("anon-key");
  });

  it("mentions both supported environment variables when missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined as unknown as string);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", undefined as unknown as string);

    expect(() => getSupabasePublishableKey()).toThrow(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY is required",
    );
  });
});

describe("getSupabaseCookieOptions", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("scopes production auth cookies to the parent domain and marks them Secure", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");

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

  it("scopes .local cookies to the parent domain without Secure (HTTP e2e/CI)", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.local");

    expect(getSupabaseCookieOptions()).toEqual({
      path: "/",
      sameSite: "lax",
      domain: ".playaos.local",
    });
  });

  it("rejects malformed base domains instead of creating broad cookies", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "https://playaos.app");

    expect(() => getSupabaseCookieOptions()).toThrow("NEXT_PUBLIC_BASE_DOMAIN must be a bare hostname");
  });
});
