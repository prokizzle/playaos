import { describe, expect, it } from "vitest";

import { isPermanentEmailFailure } from "@/lib/email/retry-failures";

describe("isPermanentEmailFailure", () => {
  it("treats Resend 4xx errors except 429 as permanent", () => {
    expect(isPermanentEmailFailure("Resend 400: bad request")).toBe(true);
    expect(isPermanentEmailFailure("Resend 422: invalid recipient")).toBe(true);
    expect(isPermanentEmailFailure("Resend 429: rate limited")).toBe(false);
  });

  it("does not treat transient or missing errors as permanent", () => {
    expect(isPermanentEmailFailure("Resend 500: unavailable")).toBe(false);
    expect(isPermanentEmailFailure("Exceeded max retries: Network error")).toBe(false);
    expect(isPermanentEmailFailure(null)).toBe(false);
  });
});
