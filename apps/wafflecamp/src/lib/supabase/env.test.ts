import { afterEach, describe, expect, it } from "vitest";

import {
  getSupabaseEdgeFunctionKey,
  getSupabaseProjectUrl,
  getSupabasePublishableKey,
  getSupabaseServiceRoleKey,
  getSupabaseUrl,
} from "./env";

const ENV_KEYS = [
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
];

afterEach(() => {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
});

// ---------------------------------------------------------------------------
// getSupabaseUrl
// ---------------------------------------------------------------------------

describe("getSupabaseUrl", () => {
  it("returns SUPABASE_URL when set", () => {
    process.env.SUPABASE_URL = "https://internal.supabase.co";
    expect(getSupabaseUrl()).toBe("https://internal.supabase.co");
  });

  it("falls back to NEXT_PUBLIC_SUPABASE_URL when SUPABASE_URL is unset", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://public.supabase.co";
    expect(getSupabaseUrl()).toBe("https://public.supabase.co");
  });

  it("returns empty string when neither is set", () => {
    expect(getSupabaseUrl()).toBe("");
  });
});

// ---------------------------------------------------------------------------
// getSupabasePublishableKey
// ---------------------------------------------------------------------------

describe("getSupabasePublishableKey", () => {
  it("prefers NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", () => {
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "pk-primary";
    process.env.SUPABASE_ANON_KEY = "anon-fallback";
    expect(getSupabasePublishableKey()).toBe("pk-primary");
  });

  it("falls back to SUPABASE_PUBLISHABLE_KEY", () => {
    process.env.SUPABASE_PUBLISHABLE_KEY = "pk-secondary";
    expect(getSupabasePublishableKey()).toBe("pk-secondary");
  });

  it("falls back to NEXT_PUBLIC_SUPABASE_ANON_KEY", () => {
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-public";
    expect(getSupabasePublishableKey()).toBe("anon-public");
  });

  it("falls back to SUPABASE_ANON_KEY", () => {
    process.env.SUPABASE_ANON_KEY = "anon-key";
    expect(getSupabasePublishableKey()).toBe("anon-key");
  });

  it("returns empty string when nothing is set", () => {
    expect(getSupabasePublishableKey()).toBe("");
  });
});

// ---------------------------------------------------------------------------
// getSupabaseServiceRoleKey
// ---------------------------------------------------------------------------

describe("getSupabaseServiceRoleKey", () => {
  it("returns SUPABASE_SERVICE_ROLE_KEY when set", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJ.service.role";
    process.env.SUPABASE_SECRET_KEY = "sb_secret_other";
    expect(getSupabaseServiceRoleKey()).toBe("eyJ.service.role");
  });

  it("falls back to SUPABASE_SECRET_KEY when SERVICE_ROLE_KEY is unset", () => {
    process.env.SUPABASE_SECRET_KEY = "sb_secret_abc";
    expect(getSupabaseServiceRoleKey()).toBe("sb_secret_abc");
  });

  it("returns undefined when neither is set", () => {
    expect(getSupabaseServiceRoleKey()).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// getSupabaseProjectUrl
// ---------------------------------------------------------------------------

describe("getSupabaseProjectUrl", () => {
  it("prefers NEXT_PUBLIC_SUPABASE_URL over SUPABASE_URL", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    process.env.SUPABASE_URL = "https://auth.wafflecamp.com";
    expect(getSupabaseProjectUrl()).toBe("https://project.supabase.co");
  });

  it("falls back to SUPABASE_URL when NEXT_PUBLIC_SUPABASE_URL is unset", () => {
    process.env.SUPABASE_URL = "https://auth.wafflecamp.com";
    expect(getSupabaseProjectUrl()).toBe("https://auth.wafflecamp.com");
  });

  it("returns empty string when neither is set", () => {
    expect(getSupabaseProjectUrl()).toBe("");
  });
});

// ---------------------------------------------------------------------------
// getSupabaseEdgeFunctionKey
// ---------------------------------------------------------------------------

describe("getSupabaseEdgeFunctionKey", () => {
  it("returns the key when it starts with eyJ (valid JWT)", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJ.valid.jwt";
    expect(getSupabaseEdgeFunctionKey()).toBe("eyJ.valid.jwt");
  });

  it("returns undefined for sb_secret_* keys (not a JWT)", () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_abc123";
    expect(getSupabaseEdgeFunctionKey()).toBeUndefined();
  });

  it("uses SUPABASE_SECRET_KEY as fallback and accepts it if it is a JWT", () => {
    process.env.SUPABASE_SECRET_KEY = "eyJ.fallback.jwt";
    expect(getSupabaseEdgeFunctionKey()).toBe("eyJ.fallback.jwt");
  });

  it("returns undefined when no key is set", () => {
    expect(getSupabaseEdgeFunctionKey()).toBeUndefined();
  });
});
