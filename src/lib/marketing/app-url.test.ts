import { afterEach, describe, expect, it, vi } from "vitest";

const mockGetAppUrl = vi.hoisted(() => vi.fn());

vi.mock("@/lib/app-url", () => ({
  getAppUrl: mockGetAppUrl,
}));

import { getCampPortalUrl, getMarketingAppUrl, getMarketingLoginUrl, getMarketingSiteUrl } from "./app-url";

describe("getMarketingAppUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    mockGetAppUrl.mockReset();
  });

  it("returns the configured app URL without trailing slashes", () => {
    mockGetAppUrl.mockReturnValue("https://preview.example.com/");

    expect(getMarketingAppUrl()).toBe("https://preview.example.com");
  });

  it("derives the default app URL from NEXT_PUBLIC_BASE_DOMAIN", () => {
    mockGetAppUrl.mockReturnValue("");
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.local");

    expect(getMarketingAppUrl()).toBe("https://app.playaos.local");
  });
});

describe("getMarketingSiteUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns NEXT_PUBLIC_SITE_URL without trailing slashes", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://playaos.app/");
    expect(getMarketingSiteUrl()).toBe("https://playaos.app");
  });

  it("defaults to https://playaos.app when unset", () => {
    // Raw `delete` is not tracked by vi.stubEnv, so restore manually to avoid
    // leaking the unset state into later tests in this file.
    const original = process.env.NEXT_PUBLIC_SITE_URL;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    try {
      expect(getMarketingSiteUrl()).toBe("https://playaos.app");
    } finally {
      if (original === undefined) {
        delete process.env.NEXT_PUBLIC_SITE_URL;
      } else {
        process.env.NEXT_PUBLIC_SITE_URL = original;
      }
    }
  });
});

describe("getCampPortalUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds a camp portal URL from a valid slug", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    expect(getCampPortalUrl("waffles")).toBe("https://waffles.playaos.app");
  });

  it("returns null for slugs that would break host construction", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    expect(getCampPortalUrl("evil.com#")).toBeNull();
    expect(getCampPortalUrl("UPPER")).toBeNull();
    expect(getCampPortalUrl("has space")).toBeNull();
  });

  it("uses http for localhost base domains", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "localhost:3200");
    expect(getCampPortalUrl("demo")).toBe("http://demo.localhost:3200");
  });

  it("strips scheme and path when NEXT_PUBLIC_BASE_DOMAIN is a full URL", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "https://playaos.app/extra/path");
    expect(getCampPortalUrl("waffles")).toBe("https://waffles.playaos.app");
  });
});

describe("getMarketingLoginUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("points at the canonical auth app's /login, independent of the app URL", () => {
    // Stub explicitly so the assertion doesn't depend on the ambient env
    // (vi.unstubAllEnvs only clears stubs, not process.env values).
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    expect(getMarketingLoginUrl()).toBe("https://auth.playaos.app/login");
  });

  it("derives the auth host from NEXT_PUBLIC_BASE_DOMAIN", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "example.com");
    expect(getMarketingLoginUrl()).toBe("https://auth.example.com/login");
  });

  it("uses http for localhost base domains (dev)", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "localhost:3200");
    expect(getMarketingLoginUrl()).toBe("http://auth.localhost:3200/login");
  });

  it("strips scheme and path when NEXT_PUBLIC_BASE_DOMAIN is a full URL", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "https://playaos.app/extra/path");
    expect(getMarketingLoginUrl()).toBe("https://auth.playaos.app/login");
  });
});
