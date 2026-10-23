// @vitest-environment node
import { describe, expect, it } from "vitest";

import { sanitizeNextPath } from "./next-path";

const APP = "https://wafflecamp.com";

describe("sanitizeNextPath", () => {
  it.each([
    ["/member/dashboard", "/member/dashboard"],
    ["/admin/members?tab=active#top", "/admin/members?tab=active#top"],
    ["https://wafflecamp.com/apply", "/apply"],
    ["member/dashboard", "/member/dashboard"],
  ])("keeps same-origin %s", (next, expected) => {
    expect(sanitizeNextPath(next, APP)).toBe(expected);
  });

  it.each([
    "//evil.example/x",
    "/\\evil.example",
    "\\\\evil.example",
    "https://evil.example/member",
    "https://wafflecamp.com.evil.example/",
    "http://wafflecamp.com/apply",
    "javascript:alert(1)",
    "/member\n/dashboard",
    "/member\u0000",
    "/\tevil",
  ])("rejects %j", (next) => {
    expect(sanitizeNextPath(next, APP)).toBeNull();
  });

  it("treats a missing value as the default destination", () => {
    expect(sanitizeNextPath(null, APP)).toBeNull();
    expect(sanitizeNextPath("", APP)).toBeNull();
  });
});
