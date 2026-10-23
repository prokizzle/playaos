import { afterEach, describe, expect, it } from "vitest";

import { isMarketingSiteEnabled } from "./feature-flag";

describe("isMarketingSiteEnabled", () => {
  const originalValue = process.env.NEXT_PUBLIC_MARKETING_SITE_ENABLED;

  afterEach(() => {
    if (originalValue === undefined) {
      delete process.env.NEXT_PUBLIC_MARKETING_SITE_ENABLED;
    } else {
      process.env.NEXT_PUBLIC_MARKETING_SITE_ENABLED = originalValue;
    }
  });

  it("returns true when env var is 'true'", () => {
    process.env.NEXT_PUBLIC_MARKETING_SITE_ENABLED = "true";
    expect(isMarketingSiteEnabled()).toBe(true);
  });

  it("returns false when env var is 'false'", () => {
    process.env.NEXT_PUBLIC_MARKETING_SITE_ENABLED = "false";
    expect(isMarketingSiteEnabled()).toBe(false);
  });

  it("returns false when env var is unset", () => {
    delete process.env.NEXT_PUBLIC_MARKETING_SITE_ENABLED;
    expect(isMarketingSiteEnabled()).toBe(false);
  });

  it("returns false for any value other than 'true'", () => {
    process.env.NEXT_PUBLIC_MARKETING_SITE_ENABLED = "1";
    expect(isMarketingSiteEnabled()).toBe(false);
  });
});
