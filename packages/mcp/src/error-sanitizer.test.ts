import { describe, expect, it } from "vitest";

import { isSafeErrorMessage } from "./error-sanitizer";

describe("isSafeErrorMessage", () => {
  it("allows named auth and validation errors", () => {
    const err = new Error("Invalid key");
    err.name = "InvalidApiKeyError";
    expect(isSafeErrorMessage(err)).toBe(true);
  });

  it("allows whitelisted user-facing message prefixes", () => {
    expect(isSafeErrorMessage(new Error("Member not found: p1"))).toBe(true);
  });

  it("rejects internal errors", () => {
    expect(isSafeErrorMessage(new Error('column "foo" does not exist'))).toBe(false);
  });
});
