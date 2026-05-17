import { describe, expect, it } from "vitest";

import { sanitizeSessionRelativePath } from "./session-relative-path";

describe("sanitizeSessionRelativePath", () => {
  it("accepts harmless relative URLs on the IdP origin", () => {
    expect(sanitizeSessionRelativePath("/dashboard")).toBe("/dashboard");
    expect(sanitizeSessionRelativePath("/c/pickle/login")).toBe("/c/pickle/login");
    expect(sanitizeSessionRelativePath("/oauth/callback?x=1")).toBe("/oauth/callback?x=1");
  });

  it("rejects absolute and protocol-relative targets", () => {
    expect(sanitizeSessionRelativePath("https://evil.test/")).toBeNull();
    expect(sanitizeSessionRelativePath("//evil.test/foo")).toBeNull();
    expect(sanitizeSessionRelativePath("\\/\\/evil")).toBeNull();
    expect(sanitizeSessionRelativePath("mailto:a@b")).toBeNull();
    expect(sanitizeSessionRelativePath(" javascript:alert(1)")).toBeNull();
  });

  it("rejects control characters", () => {
    expect(sanitizeSessionRelativePath("/x\n/evil")).toBeNull();
    expect(sanitizeSessionRelativePath("/x\x00evil")).toBeNull();
  });
});
