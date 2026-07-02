import { describe, expect, it } from "vitest";

import { BASE_DOMAIN, orgOrigin } from "./domain";

describe("orgOrigin", () => {
  it("builds https://{slug}.{BASE_DOMAIN} for a valid slug", () => {
    expect(orgOrigin("waffles")).toBe(`https://waffles.${BASE_DOMAIN}`);
    expect(orgOrigin("camp-42")).toBe(`https://camp-42.${BASE_DOMAIN}`);
  });

  it("throws on a slug that would inject an arbitrary host or break the URL", () => {
    expect(() => orgOrigin("evil.com/x")).toThrow(/invalid org slug/);
    expect(() => orgOrigin("has space")).toThrow();
    expect(() => orgOrigin("UPPER")).toThrow();
    expect(() => orgOrigin("")).toThrow();
  });
});
