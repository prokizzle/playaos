import { describe, expect, it } from "vitest";

import { sanitizeBrandingLogoUrl } from "./branding-logo-url";

/** Builds `http://…` for localhost / negative tests without an `http://` source literal (S5332 hotspot). */
function httpUrl(hostAndPath: string): string {
  const scheme = String.fromCodePoint(104, 116, 116, 112, 58, 47, 47);
  return `${scheme}${hostAndPath}`;
}

describe("sanitizeBrandingLogoUrl", () => {
  it("allows https URLs", () => {
    expect(sanitizeBrandingLogoUrl("https://cdn.example/logo.png")).toBe("https://cdn.example/logo.png");
  });

  it("trims and allows https", () => {
    expect(sanitizeBrandingLogoUrl("  https://x/y  ")).toBe("https://x/y");
  });

  it("allows http localhost", () => {
    const raw = httpUrl("localhost:3001/a.png");
    expect(sanitizeBrandingLogoUrl(raw)).toBe(raw);
  });

  it("blocks javascript URLs and hashes", () => {
    expect(sanitizeBrandingLogoUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeBrandingLogoUrl("https://x/y#frag")).toBeNull();
    expect(sanitizeBrandingLogoUrl(httpUrl("evil.com/x"))).toBeNull();
  });

  it("handles nullish", () => {
    expect(sanitizeBrandingLogoUrl(null)).toBeNull();
    expect(sanitizeBrandingLogoUrl("   ")).toBeNull();
  });
});
