import { describe, expect, it } from "vitest";

import { buildFacebookUrl, buildSocialHref, normalizeAtHandle } from "./handles";

describe("normalizeAtHandle", () => {
  it("prefixes bare handles with @", () => {
    expect(normalizeAtHandle("sparkle")).toBe("@sparkle");
  });

  it("preserves an existing @ prefix", () => {
    expect(normalizeAtHandle("@sparkle")).toBe("@sparkle");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeAtHandle("  sparkle  ")).toBe("@sparkle");
  });
});

describe("buildFacebookUrl", () => {
  it("preserves absolute https URLs", () => {
    expect(buildFacebookUrl("https://facebook.com/my-page")).toBe("https://facebook.com/my-page");
  });

  it("preserves absolute http URLs (same https?:// guard as member directory card)", () => {
    expect(buildFacebookUrl("http://evil.example/profile")).toBe("http://evil.example/profile");
  });

  it("builds a facebook.com URL from a bare handle", () => {
    expect(buildFacebookUrl("my-page")).toBe("https://facebook.com/my-page");
  });

  it("encodes unsafe characters in handles", () => {
    expect(buildFacebookUrl("javascript:alert(1)")).toBe("https://facebook.com/javascript%3Aalert(1)");
  });
});

describe("buildSocialHref", () => {
  it("builds platform URLs from handles", () => {
    expect(buildSocialHref("instagram", "sparkle")).toBe("https://instagram.com/sparkle");
    expect(buildSocialHref("twitter", "@sparkle")).toBe("https://x.com/sparkle");
    expect(buildSocialHref("tiktok", "@sparkle")).toBe("https://tiktok.com/@sparkle");
  });

  it("encodes path segments that could break out of the host path", () => {
    expect(buildSocialHref("instagram", "../../evil")).toBe("https://instagram.com/..%2F..%2Fevil");
    expect(buildSocialHref("twitter", "evil.com/?x=1")).toBe("https://x.com/evil.com%2F%3Fx%3D1");
  });
});
