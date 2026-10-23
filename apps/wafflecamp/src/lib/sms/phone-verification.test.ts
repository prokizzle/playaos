import { afterEach, describe, expect, it, vi } from "vitest";

import { isPhoneVerificationEnabled } from "./phone-verification";

describe("isPhoneVerificationEnabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is disabled unless the public SMS flag is explicitly enabled", () => {
    vi.stubEnv("NEXT_PUBLIC_PHONE_VERIFICATION_ENABLED", "");

    expect(isPhoneVerificationEnabled()).toBe(false);
  });

  it("is enabled when the public SMS flag is true", () => {
    vi.stubEnv("NEXT_PUBLIC_PHONE_VERIFICATION_ENABLED", "true");

    expect(isPhoneVerificationEnabled()).toBe(true);
  });
});
