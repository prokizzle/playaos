import { describe, expect, it } from "vitest";

import { buildFacebookUrl, buildSocialHref, normalizeAtHandle } from "./handles";

describe("normalizeAtHandle", () => {
  it("keeps an existing @ prefix", () => {
    expect(normalizeAtHandle("@sparkle")).toBe("@sparkle");
  });

  it("adds an @ prefix when missing", () => {
    expect(normalizeAtHandle("sparkle")).toBe("@sparkle");
  });
});

describe("buildFacebookUrl", () => {
  it("keeps absolute URLs", () => {
    expect(buildFacebookUrl("https://facebook.com/sparkle")).toBe("https://facebook.com/sparkle");
  });

  it("builds a facebook.com URL from a handle", () => {
    expect(buildFacebookUrl("sparkle")).toBe("https://facebook.com/sparkle");
  });
});

describe("buildSocialHref", () => {
  it("builds Instagram URLs without a duplicated @", () => {
    expect(buildSocialHref("instagram", "@sparkle")).toBe("https://instagram.com/sparkle");
  });

  it("builds X/Twitter URLs", () => {
    expect(buildSocialHref("twitter", "sparkle")).toBe("https://x.com/sparkle");
  });

  it("builds TikTok URLs with an @ path segment", () => {
    expect(buildSocialHref("tiktok", "sparkle")).toBe("https://tiktok.com/@sparkle");
  });
});
