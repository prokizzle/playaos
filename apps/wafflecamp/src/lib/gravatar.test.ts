import { describe, expect, it } from "vitest";

import { getGravatarUrl } from "./gravatar";

describe("getGravatarUrl", () => {
  it("returns null for null email", () => {
    expect(getGravatarUrl(null)).toBeNull();
  });

  it("returns null for undefined email", () => {
    expect(getGravatarUrl(undefined)).toBeNull();
  });

  it("returns null for empty string email", () => {
    expect(getGravatarUrl("")).toBeNull();
  });

  it("returns a gravatar URL for a valid email", () => {
    const url = getGravatarUrl("test@example.com");
    expect(url).not.toBeNull();
    expect(url).toContain("gravatar.com/avatar/");
    expect(url).toContain("s=80");
    expect(url).toContain("d=identicon");
  });

  it("lowercases and trims email before hashing", () => {
    const url1 = getGravatarUrl("Test@Example.com");
    const url2 = getGravatarUrl("  test@example.com  ");
    const url3 = getGravatarUrl("test@example.com");
    // All three should produce the same hash
    expect(url1).toBe(url3);
    expect(url2).toBe(url3);
  });

  it("respects custom size", () => {
    const url = getGravatarUrl("test@example.com", 200);
    expect(url).toContain("s=200");
  });

  it("respects custom default image type", () => {
    const url = getGravatarUrl("test@example.com", 80, "mp");
    expect(url).toContain("d=mp");
  });

  it("produces a stable, known MD5 hash for a known email", () => {
    // MD5 of "test@example.com" is known
    const url = getGravatarUrl("test@example.com");
    // The MD5 of "test@example.com" is "55502f40dc8b7c769880b10874abc9d0"
    expect(url).toContain("55502f40dc8b7c769880b10874abc9d0");
  });
});
