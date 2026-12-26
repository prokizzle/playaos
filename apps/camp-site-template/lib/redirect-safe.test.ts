import { describe, expect, it } from "vitest";

import { safeReturnTo } from "./redirect-safe";

describe("safeReturnTo", () => {
  it.each([
    ["/member", "/member"],
    ["/member?event=a#top", "/member?event=a#top"],
    ["/events/../member", "/member"],
  ])("keeps same-origin path %s", (raw, expected) => {
    expect(safeReturnTo(raw)).toBe(expected);
  });

  it.each([null, undefined, "", "member", "https://evil.example", "//evil.example", "/\\evil.example", "/x/..//evil"])(
    "rejects %s",
    (raw) => {
      expect(safeReturnTo(raw)).toBe("/member");
    },
  );

  it("uses the given fallback", () => {
    expect(safeReturnTo("//evil", "/")).toBe("/");
  });
});
