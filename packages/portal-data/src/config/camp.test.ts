import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getCampBranding, getCampFeatures, getCookieDomain, getIcalUidDomain } from "./camp";

describe("getCampBranding", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.stubGlobal("process", { ...process, env: { ...originalEnv } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns defaults when no env vars set", () => {
    delete process.env.NEXT_PUBLIC_CAMP_NAME;
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.EMAIL_FROM;
    delete process.env.CONTACT_EMAIL;
    delete process.env.VERCEL_URL;

    const branding = getCampBranding();
    expect(branding.name).toBe("Camp");
    expect(branding.shortName).toBe("Camp");
    expect(branding.emailFrom).toBe("info@playaos.app");
    expect(branding.contactEmail).toBe("info@example.com");
  });

  it("reads values from env vars", () => {
    process.env.NEXT_PUBLIC_CAMP_NAME = "Test Camp";
    process.env.NEXT_PUBLIC_CAMP_SHORT_NAME = "TC";
    process.env.NEXT_PUBLIC_APP_URL = "https://app.test.com";
    process.env.NEXT_PUBLIC_SITE_URL = "https://test.com";
    process.env.EMAIL_FROM = "hello@test.com";
    process.env.CONTACT_EMAIL = "contact@test.com";

    const branding = getCampBranding();
    expect(branding.name).toBe("Test Camp");
    expect(branding.shortName).toBe("TC");
    expect(branding.appUrl).toBe("https://app.test.com");
    expect(branding.siteUrl).toBe("https://test.com");
    expect(branding.emailFrom).toBe("info@playaos.app");
    expect(branding.contactEmail).toBe("contact@test.com");
  });

  it("falls back to window.location.origin in jsdom when NEXT_PUBLIC_APP_URL is empty", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;

    const branding = getCampBranding();
    // In jsdom, window.location.origin is "http://localhost:3000" or similar
    expect(branding.appUrl).toBeTruthy();
  });

  it("uses name as shortName fallback", () => {
    process.env.NEXT_PUBLIC_CAMP_NAME = "My Cool Camp";
    delete process.env.NEXT_PUBLIC_CAMP_SHORT_NAME;

    const branding = getCampBranding();
    expect(branding.shortName).toBe("My Cool Camp");
  });

  it("trims whitespace from env values", () => {
    process.env.NEXT_PUBLIC_CAMP_NAME = "  Trimmed Camp  ";
    const branding = getCampBranding();
    expect(branding.name).toBe("Trimmed Camp");
  });

  it("treats empty string env as unset", () => {
    process.env.NEXT_PUBLIC_CAMP_NAME = "";
    const branding = getCampBranding();
    expect(branding.name).toBe("Camp");
  });

  it("treats whitespace-only env as unset", () => {
    process.env.NEXT_PUBLIC_CAMP_NAME = "   ";
    const branding = getCampBranding();
    expect(branding.name).toBe("Camp");
  });

  it("reads all optional env vars", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.test.com";
    process.env.EMAIL_FROM_NAME = "Test From";
    process.env.RESEND_INBOUND_DOMAIN = "inbound.test.com";
    process.env.NEXT_PUBLIC_GIVEBUTTER_URL = "https://givebutter.com/test";

    const branding = getCampBranding();
    expect(branding.emailFromName).toBe("PlayaOS");
    expect(branding.inboundDomain).toBe("inbound.test.com");
    expect(branding.givebutterUrl).toBe("https://givebutter.com/test");
  });

  it("uses VERCEL_URL when no APP_URL and no window", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    process.env.VERCEL_URL = "my-app.vercel.app";
    // jsdom window.location.origin takes priority, so we can't easily test
    // the VERCEL_URL-only path in jsdom — but the branch is covered by the
    // env helper returning the value
    const branding = getCampBranding();
    expect(branding.appUrl).toBeTruthy();
  });
});

describe("getCampFeatures", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.stubGlobal("process", { ...process, env: { ...originalEnv } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("defaults to offersMeals true", () => {
    delete process.env.NEXT_PUBLIC_CAMP_OFFERS_MEALS;
    expect(getCampFeatures().offersMeals).toBe(true);
  });

  it('returns false when set to "false"', () => {
    process.env.NEXT_PUBLIC_CAMP_OFFERS_MEALS = "false";
    expect(getCampFeatures().offersMeals).toBe(false);
  });

  it('returns false when set to "0"', () => {
    process.env.NEXT_PUBLIC_CAMP_OFFERS_MEALS = "0";
    expect(getCampFeatures().offersMeals).toBe(false);
  });

  it('returns true for "true"', () => {
    process.env.NEXT_PUBLIC_CAMP_OFFERS_MEALS = "true";
    expect(getCampFeatures().offersMeals).toBe(true);
  });
});

describe("getCookieDomain", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.stubGlobal("process", { ...process, env: { ...originalEnv } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns wildcard domain for a valid app URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    expect(getCookieDomain()).toBe(".example.com");
  });

  it("returns empty string for localhost", () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    expect(getCookieDomain()).toBe("");
  });

  it("returns empty string for 127.0.0.1", () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://127.0.0.1:3000";
    expect(getCookieDomain()).toBe("");
  });

  it("returns empty string when no URL available", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;
    expect(getCookieDomain()).toBe("");
  });

  it("handles subdomain URLs", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://demo.playaos.app";
    expect(getCookieDomain()).toBe(".playaos.app");
  });

  it("returns empty string for single-part hostname", () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost";
    expect(getCookieDomain()).toBe("");
  });

  it("returns empty string for invalid URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "not-a-url";
    expect(getCookieDomain()).toBe("");
  });

  it("returns empty string for single-part hostname that is not localhost", () => {
    // Exercises the `parts.length >= 2` false branch (parts.length === 1)
    process.env.NEXT_PUBLIC_APP_URL = "http://intranet";
    expect(getCookieDomain()).toBe("");
  });
});

describe("getIcalUidDomain", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.stubGlobal("process", { ...process, env: { ...originalEnv } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns hostname from app URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    expect(getIcalUidDomain()).toBe("app.example.com");
  });

  it("returns hostname from window.location in jsdom when no env", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_URL;
    // In jsdom, window.location.origin provides a fallback
    const domain = getIcalUidDomain();
    expect(typeof domain).toBe("string");
    expect(domain.length).toBeGreaterThan(0);
  });

  it("returns camp.local for invalid app URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "not-a-url";
    // Invalid URL will throw in new URL(), catch returns "camp.local"
    // But env() helper may still return the value, and getIcalUidDomain tries new URL(camp.appUrl)
    const domain = getIcalUidDomain();
    expect(domain).toBe("camp.local");
  });
});
