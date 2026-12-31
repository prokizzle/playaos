import { describe, expect, it } from "vitest";

import { isAllowedEmbedOrigin } from "./embed";

describe("isAllowedEmbedOrigin", () => {
  it("matches an exact origin", () => {
    expect(isAllowedEmbedOrigin("https://camp.org", ["https://camp.org"])).toBe(true);
    expect(isAllowedEmbedOrigin("https://camp.org", ["https://other.org"])).toBe(false);
  });

  it("matches a subdomain wildcard but not the apex or a lookalike suffix", () => {
    const list = ["*.camp.org"];
    expect(isAllowedEmbedOrigin("https://www.camp.org", list)).toBe(true);
    expect(isAllowedEmbedOrigin("https://a.b.camp.org", list)).toBe(true);
    expect(isAllowedEmbedOrigin("https://camp.org", list)).toBe(false); // apex needs an exact entry
    expect(isAllowedEmbedOrigin("https://camp.org.evil.com", list)).toBe(false);
  });

  it("does not let a subdomain wildcard admit a plain-http origin", () => {
    expect(isAllowedEmbedOrigin("http://www.camp.org", ["*.camp.org"])).toBe(false);
    // An http origin is still allowed when listed exactly.
    expect(isAllowedEmbedOrigin("http://www.camp.org", ["*.camp.org", "http://www.camp.org"])).toBe(true);
  });

  it("treats a path wildcard as an exact origin — no prefix bypass (PLA-806)", () => {
    const list = ["https://camp.org/*"];
    expect(isAllowedEmbedOrigin("https://camp.org", list)).toBe(true);
    // The bug this fixes: string-prefix matching let a lookalike host through.
    expect(isAllowedEmbedOrigin("https://camp.org.evil.com", list)).toBe(false);
    expect(isAllowedEmbedOrigin("https://camp.organ.io", list)).toBe(false);
  });

  it("rejects an empty allowlist and ignores malformed entries", () => {
    expect(isAllowedEmbedOrigin("https://camp.org", [])).toBe(false);
    expect(isAllowedEmbedOrigin("https://camp.org", ["not a url/*"])).toBe(false);
  });
});
