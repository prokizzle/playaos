import { describe, expect, it } from "vitest";

import { resolveCorsOrigin } from "./cors-origin";

describe("resolveCorsOrigin", () => {
  it("allows missing origins for non-browser requests", () => {
    expect(resolveCorsOrigin(undefined)).toBe("*");
  });

  it.each([
    "https://playaos.app",
    "https://foo.playaos.app",
    "https://playa-os-git-feature-feeling-mindful.vercel.app",
    "http://localhost:3000",
    "https://localhost:3000",
    "http://127.0.0.1:3000",
    "https://127.0.0.1:3000",
  ])("allows %s", (origin) => {
    expect(resolveCorsOrigin(origin)).toBe(origin);
  });

  it.each([
    "https://example.com",
    "https://playaos.app.evil.test",
    "http://localhost.evil.com",
    "https://localhost.evil.com",
  ])("rejects %s", (origin) => {
    expect(resolveCorsOrigin(origin)).toBe("");
  });
});
