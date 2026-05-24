import { afterEach, describe, expect, it, vi } from "vitest";

const mockGetAppUrl = vi.hoisted(() => vi.fn());

vi.mock("@/lib/app-url", () => ({
  getAppUrl: mockGetAppUrl,
}));

import { getMarketingAppUrl } from "./app-url";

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
