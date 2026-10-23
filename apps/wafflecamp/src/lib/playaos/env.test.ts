// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getPlayaosApiKey,
  getPlayaosApiUrl,
  getPlayaosOAuthConfig,
  getPlayaosPortalUrl,
  getPlayaosSessionSecret,
} from "./env";

const ORIGINAL_KEY = process.env.PLAYAOS_API_KEY;
const ORIGINAL_URL = process.env.PLAYAOS_API_BASE_URL;

afterEach(() => {
  vi.unstubAllEnvs();
  if (ORIGINAL_KEY === undefined) {
    delete process.env.PLAYAOS_API_KEY;
  } else {
    process.env.PLAYAOS_API_KEY = ORIGINAL_KEY;
  }
  if (ORIGINAL_URL === undefined) {
    delete process.env.PLAYAOS_API_BASE_URL;
  } else {
    process.env.PLAYAOS_API_BASE_URL = ORIGINAL_URL;
  }
});

describe("playaos env", () => {
  it("defaults the API URL to production", () => {
    delete process.env.PLAYAOS_API_BASE_URL;
    expect(getPlayaosApiUrl()).toBe("https://api.playaos.app");
  });

  it("uses PLAYAOS_API_BASE_URL when set", () => {
    process.env.PLAYAOS_API_BASE_URL = "http://localhost:3000";
    expect(getPlayaosApiUrl()).toBe("http://localhost:3000");
  });

  it("throws when PLAYAOS_API_KEY is missing", () => {
    delete process.env.PLAYAOS_API_KEY;
    expect(() => getPlayaosApiKey()).toThrow(/PLAYAOS_API_KEY is not set/);
  });

  it("returns the org key when set", () => {
    process.env.PLAYAOS_API_KEY = "pk_live_test";
    expect(getPlayaosApiKey()).toBe("pk_live_test");
  });
});

describe("playaos OAuth env", () => {
  it("reads the client config and trims a trailing slash off the Supabase URL", () => {
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL", "https://auth.playaos.test/");
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID", "client-1");
    vi.stubEnv("PLAYAOS_CLIENT_SECRET", "secret-1");
    vi.stubEnv("PLAYAOS_OAUTH_REDIRECT_URI", "https://wafflecamp.com/auth/playaos/callback");

    expect(getPlayaosOAuthConfig()).toEqual({
      authUrl: "https://auth.playaos.test",
      clientId: "client-1",
      clientSecret: "secret-1",
      redirectUri: "https://wafflecamp.com/auth/playaos/callback",
    });
  });

  it("names the missing variable", () => {
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL", "https://auth.playaos.test");
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID", "");
    expect(() => getPlayaosOAuthConfig()).toThrow(/NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID is not set/);
  });

  it("rejects a short session secret", () => {
    vi.stubEnv("PLAYAOS_SESSION_SECRET", "too-short");
    expect(() => getPlayaosSessionSecret()).toThrow(/at least 32/);
  });
});

describe("getPlayaosPortalUrl", () => {
  it("builds the camp portal URL for a path", () => {
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");
    expect(getPlayaosPortalUrl("/admin/calendar")).toBe("https://wafflecamp.playaos.app/admin/calendar");
    expect(getPlayaosPortalUrl()).toBe("https://wafflecamp.playaos.app/");
  });

  it("throws when the slug is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "");
    expect(() => getPlayaosPortalUrl("/member/payments")).toThrow(/NEXT_PUBLIC_PLAYAOS_ORG_SLUG is not set/);
  });

  it("rejects a slug that is not a single DNS label", () => {
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "evil.example.com/");
    expect(() => getPlayaosPortalUrl("/")).toThrow(/not a valid subdomain/);
  });

  it("rejects relative and protocol-relative paths", () => {
    vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");
    expect(() => getPlayaosPortalUrl("admin")).toThrow(/absolute and same-origin/);
    expect(() => getPlayaosPortalUrl("//evil.example.com")).toThrow(/absolute and same-origin/);
  });
});
