import { describe, expect, it } from "vitest";

import { safeNext } from "./redirect-safe";

describe("safeNext", () => {
  it("keeps same-origin paths", () => {
    expect(safeNext("/member/profile?x=1#top")).toBe("/member/profile?x=1#top");
  });

  it("falls back for missing, absolute, protocol-relative and backslash targets", () => {
    for (const raw of [null, undefined, "", "https://evil.example", "//evil.example", "/\\evil.example", "evil"]) {
      expect(safeNext(raw)).toBe("/admin");
    }
  });

  // TOB-PLAYA-1: dot segments normalize to a protocol-relative "//host" after URL parsing.
  it("falls back when dot-segment normalization yields a protocol-relative path", () => {
    expect(safeNext("/x/..//evil.example/login")).toBe("/admin");
    expect(safeNext("/a/b/../..//evil.example")).toBe("/admin");
    expect(safeNext("/x/../\\evil.example")).toBe("/admin");
  });

  it("never returns a value starting with // or /\\", () => {
    for (const raw of ["/x/..//e.com", "/./\\e.com", "/x/%2e%2e//e.com", "/x/..\\/e.com"]) {
      const out = safeNext(raw);
      expect(out.startsWith("//")).toBe(false);
      expect(out.startsWith("/\\")).toBe(false);
    }
  });
});
