import { describe, expect, it } from "vitest";

import {
  accentContent,
  parseOrigin,
  readApiConfig,
  readAuthConfig,
  readCampKey,
  readSiteConfig,
  SITE_DEFAULTS,
} from "./config";

const SECRET = "s".repeat(32);

describe("readSiteConfig", () => {
  it("falls back to the Example Camp defaults with no environment", () => {
    expect(readSiteConfig({})).toEqual(SITE_DEFAULTS);
  });

  it("reads valid branding and trims whitespace", () => {
    expect(
      readSiteConfig({
        NEXT_PUBLIC_CAMP_NAME: "  Camp Lantern ",
        NEXT_PUBLIC_CAMP_SLUG: "camp-lantern",
        NEXT_PUBLIC_CAMP_ACCENT: "#1D4ED8",
        NEXT_PUBLIC_SITE_URL: "https://lantern.example.org/",
      }),
    ).toEqual({
      campName: "Camp Lantern",
      campSlug: "camp-lantern",
      accent: "#1D4ED8",
      siteUrl: "https://lantern.example.org",
    });
  });

  it("replaces each invalid value with its default, independently", () => {
    const site = readSiteConfig({
      NEXT_PUBLIC_CAMP_NAME: "Camp Lantern",
      NEXT_PUBLIC_CAMP_SLUG: "Not A Slug",
      NEXT_PUBLIC_CAMP_ACCENT: "red",
      NEXT_PUBLIC_SITE_URL: "http://lantern.example.org",
    });
    expect(site).toEqual({ ...SITE_DEFAULTS, campName: "Camp Lantern" });
  });
});

describe("parseOrigin", () => {
  it.each([
    ["https://camp.example.org", "https://camp.example.org"],
    ["http://localhost:3400", "http://localhost:3400"],
    ["http://127.0.0.1:3400/", "http://127.0.0.1:3400"],
  ])("accepts %s", (raw, origin) => {
    expect(parseOrigin(raw)).toBe(origin);
  });

  it.each([
    undefined,
    "",
    "not a url",
    "http://camp.example.org",
    "https://user:pass@camp.example.org",
    "https://camp.example.org/path",
    "https://camp.example.org/?q=1",
    "javascript:alert(1)",
  ])("rejects %s", (raw) => {
    expect(parseOrigin(raw)).toBeNull();
  });
});

describe("readApiConfig", () => {
  it("defaults the API host and requires the key", () => {
    expect(readApiConfig({})).toEqual({ ok: false, missing: ["PLAYAOS_API_KEY"] });
    expect(readApiConfig({ PLAYAOS_API_KEY: "pk_live_x" })).toEqual({
      ok: true,
      config: { apiUrl: "https://api.playaos.app", apiKey: "pk_live_x" },
    });
  });

  it("reports an unusable API URL as missing rather than calling it", () => {
    expect(readApiConfig({ PLAYAOS_API_URL: "http://api.example.org", PLAYAOS_API_KEY: "k" })).toEqual({
      ok: false,
      missing: ["PLAYAOS_API_URL"],
    });
  });
});

describe("readCampKey", () => {
  it("is null when unset or blank", () => {
    expect(readCampKey({})).toBeNull();
    expect(readCampKey({ NEXT_PUBLIC_PLAYAOS_CAMP_KEY: "  " })).toBeNull();
    expect(readCampKey({ NEXT_PUBLIC_PLAYAOS_CAMP_KEY: "pk_live_camp" })).toBe("pk_live_camp");
  });
});

describe("readAuthConfig", () => {
  const complete = {
    NEXT_PUBLIC_SITE_URL: "https://camp.example.org",
    PLAYAOS_OAUTH_CLIENT_ID: "client-1",
    SESSION_SECRET: SECRET,
  };

  it("lists every missing variable", () => {
    expect(readAuthConfig({})).toEqual({
      ok: false,
      missing: ["NEXT_PUBLIC_SITE_URL", "PLAYAOS_OAUTH_CLIENT_ID", "SESSION_SECRET"],
    });
  });

  it("treats a short session secret as missing", () => {
    expect(readAuthConfig({ ...complete, SESSION_SECRET: "short" })).toEqual({
      ok: false,
      missing: ["SESSION_SECRET"],
    });
  });

  it("builds a public PKCE client with the callback on this site", () => {
    expect(readAuthConfig(complete)).toEqual({
      ok: true,
      config: {
        authUrl: "https://auth.playaos.app",
        clientId: "client-1",
        sessionSecret: SECRET,
        redirectUri: "https://camp.example.org/auth/callback",
      },
    });
  });

  it("includes the client secret only for a confidential client", () => {
    const result = readAuthConfig({ ...complete, PLAYAOS_OAUTH_CLIENT_SECRET: "shh" });
    expect(result.ok && result.config.clientSecret).toBe("shh");
  });
});

describe("accentContent", () => {
  it("picks readable text for light and dark accents", () => {
    expect(accentContent("#fde047")).toBe("#000000");
    expect(accentContent("#1e3a8a")).toBe("#ffffff");
  });
});
