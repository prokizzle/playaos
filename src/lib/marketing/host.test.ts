import { afterEach, describe, expect, it, vi } from "vitest";

import { isMarketingHost } from "./host";

describe("isMarketingHost", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("matches the base domain and www host", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");

    expect(isMarketingHost("playaos.app")).toBe(true);
    expect(isMarketingHost("www.playaos.app")).toBe(true);
    expect(isMarketingHost("app.playaos.app")).toBe(false);
  });

  it("normalizes host casing and strips ports from both sides", () => {
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.local:3000");

    expect(isMarketingHost("PlayaOS.local:3000")).toBe(true);
    expect(isMarketingHost("www.playaos.local:3000")).toBe(true);
    expect(isMarketingHost("app.playaos.local:3000")).toBe(false);
  });
});
