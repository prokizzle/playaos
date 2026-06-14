import { describe, expect, it } from "vitest";

import { buildGivebutterHeaders, buildGivebutterUrl, getRetryDelayMs } from "./request-options";

describe("buildGivebutterUrl", () => {
  it("prefixes API paths with the Givebutter v1 base URL", () => {
    expect(buildGivebutterUrl("/campaigns")).toBe("https://api.givebutter.com/v1/campaigns");
  });
});

describe("buildGivebutterHeaders", () => {
  it("adds bearer auth and preserves caller headers", () => {
    expect(buildGivebutterHeaders("gb-key", { headers: { "X-Test": "1" } })).toEqual({
      Authorization: "Bearer gb-key",
      "Content-Type": "application/json",
      "X-Test": "1",
    });
  });
});

describe("getRetryDelayMs", () => {
  it("prefers Retry-After seconds when present", () => {
    const response = new Response(null, { headers: { "retry-after": "7" } });
    expect(getRetryDelayMs(response, 2)).toBe(7000);
  });

  it("falls back to exponential backoff", () => {
    expect(getRetryDelayMs(new Response(null), 2)).toBe(4000);
  });
});
