import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { marketplaceSignInUrl } from "./client";

describe("marketplaceSignInUrl", () => {
  const original = process.env.NEXT_PUBLIC_BASE_DOMAIN;
  beforeEach(() => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "playaos.app";
  });
  afterEach(() => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = original;
  });

  it("builds the auth-app /login URL (no return_to — apex return isn't supported)", () => {
    expect(marketplaceSignInUrl()).toBe("https://auth.playaos.app/login");
  });

  it("uses http for localhost base domains", () => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "localhost:3200";
    expect(marketplaceSignInUrl()).toBe("http://auth.localhost:3200/login");
  });
});
