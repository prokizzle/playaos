import { afterEach, describe, expect, it, vi } from "vitest";

const mockGetAppUrl = vi.hoisted(() => vi.fn());

vi.mock("@/lib/app-url", () => ({
  getAppUrl: mockGetAppUrl,
}));

import { getMarketingAppUrl, getMarketingLoginUrl } from "./app-url";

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
});
